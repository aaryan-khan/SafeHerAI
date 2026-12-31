package com.safeherai.backend.walk;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.safeherai.backend.alert.AlertSender;
import com.safeherai.backend.route.TravelMode;
import io.github.bucket4j.Bucket;
import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.sos.SosService;
import com.safeherai.backend.sos.StartSosRequest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Safe Journey (called Safe Walk before Milestone 14). The important part is escalateOverdue(): it runs on the SERVER, so a walk that isn't
 * checked in still leads to an SOS even if the phone is off, out of battery or has no signal.
 * Like SOS, nothing here depends on the AI service.
 */
@Service
@EnableConfigurationProperties(WalkProperties.class)
public class WalkService {

    private static final Logger log = LoggerFactory.getLogger(WalkService.class);
    /** At most this many overdue walks are handled per run; the rest wait for the next run. */
    static final int ESCALATION_BATCH = 50;

    /** Whether start() made a new walk or returned an existing one. */
    public record Started(WalkResponse walk, boolean created) {
    }

    private final WalkRepository walks;
    private final SosService sos;
    private final AlertSender sender;
    private final WalkProperties props;
    private final Clock clock;

    /** One bucket per account for position updates. Kept in memory. */
    private final Cache<UUID, Bucket> locationBuckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(2))
            .maximumSize(100_000)
            .build();

    public WalkService(WalkRepository walks, SosService sos, AlertSender sender, WalkProperties props, Clock clock) {
        this.walks = walks;
        this.sos = sos;
        this.sender = sender;
        this.props = props;
        this.clock = clock;
    }

    @Transactional
    public Started start(UUID user, StartWalkRequest request) {
        walks.lockUser(user);
        Optional<WalkRepository.WalkRow> existing = walks.findByClientRequest(user, request.clientRequestId())
                .or(() -> walks.findActive(user));
        if (existing.isPresent()) {
            return new Started(toResponse(existing.get()), false);
        }
        Instant now = clock.instant();
        UUID id = UUID.randomUUID();
        walks.insert(id, user, request, now, now.plus(Duration.ofMinutes(request.durationMinutes())), props.graceMinutes());
        return new Started(toResponse(walks.find(user, id).orElseThrow()), true);
    }

    public Optional<WalkResponse> active(UUID user) {
        return walks.findActive(user).map(this::toResponse);
    }

    /**
     * The latest position: while the app is open, and during a journey also with the screen off
     * (the app shows a notification then). Only the latest one is kept, never a trail.
     */
    @Transactional
    public WalkResponse updateLocation(UUID user, UUID id, WalkLocationRequest request) {
        WalkRepository.WalkRow walk = activeWalk(user, id);
        WalkProperties.PerAccount limit = props.locationUpdates();
        Bucket bucket = locationBuckets.get(user, key -> Bucket.builder()
                .addLimit(l -> l.capacity(limit.capacity()).refillGreedy(limit.capacity(), limit.period()))
                .build());
        if (!bucket.tryConsume(1)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many location updates",
                    "Your position was updated very recently. The next update will go through.");
        }
        walks.updateLocation(user, id, request, clock.instant());
        return toResponse(walks.find(user, walk.id()).orElseThrow());
    }

    /**
     * "I need more time." Adds minutes from the later of now and the current expected arrival,
     * so extending an overdue walk always gives real extra time. Never beyond maxTotalMinutes.
     */
    @Transactional
    public WalkResponse extend(UUID user, UUID id, ExtendWalkRequest request) {
        walks.lockUser(user);
        WalkRepository.WalkRow walk = activeWalk(user, id);
        Instant now = clock.instant();
        Instant base = walk.expectedArrivalAt().isAfter(now) ? walk.expectedArrivalAt() : now;
        Instant next = base.plus(Duration.ofMinutes(request.minutes()));
        Instant latest = walk.startedAt().plus(Duration.ofMinutes(props.maxTotalMinutes()));
        if (next.isAfter(latest)) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "Walk too long",
                    "A Safe Journey can last at most %d hours. End this one and start a new one if you need to."
                            .formatted(props.maxTotalMinutes() / 60));
        }
        walks.setExpectedArrival(user, id, next);
        return toResponse(walks.find(user, id).orElseThrow());
    }

    /** "I've arrived safely." */
    @Transactional
    public WalkResponse arrive(UUID user, UUID id) {
        return end(user, id, "ARRIVED");
    }

    /** Ends the walk without arriving, e.g. plans changed. */
    @Transactional
    public WalkResponse cancel(UUID user, UUID id) {
        return end(user, id, "CANCELLED");
    }

    private WalkResponse end(UUID user, UUID id, String status) {
        WalkRepository.WalkRow walk = walks.find(user, id).orElseThrow(WalkService::notFound);
        if ("ACTIVE".equals(walk.status())) {
            walks.end(user, id, status, clock.instant());
        }
        // Already ended (arrived, cancelled, or escalated to SOS): answer with how it ended. Not an error.
        return toResponse(walks.find(user, id).orElseThrow());
    }

    /**
     * Starts an SOS for every active walk whose grace period is over. Each walk is escalated at most
     * once: the walk's own id is used as the SOS request id, and the walk is marked ESCALATED in the
     * same transaction. Returns the ids of the walks it escalated.
     */
    @Transactional
    public List<UUID> escalateOverdue(Instant now) {
        List<UUID> escalated = new ArrayList<>();
        for (WalkRepository.WalkRow walk : walks.lockOverdue(now, ESCALATION_BATCH)) {
            StartSosRequest request = new StartSosRequest(walk.id(), walk.lastLatitude(), walk.lastLongitude(),
                    walk.lastAccuracyMeters());
            SosService.Started started = sos.start(walk.userId(), request, overdueNote(walk));
            walks.markEscalated(walk.id(), started.event().id(), now);
            escalated.add(walk.id());
            // No names, numbers or places in the log.
            log.warn("Safe Walk {} overdue: SOS {} (new: {})", walk.id(), started.event().id(), started.created());
        }
        return escalated;
    }

    /** Added to the SOS message for an overdue journey. Says how they were travelling, and a cab's number. */
    static String overdueNote(WalkRepository.WalkRow walk) {
        String how = switch (TravelMode.valueOf(walk.mode())) {
            case WALK -> "walking";
            case CAR -> "travelling by cab, auto or car" + (walk.vehicleNumber() == null ? "" : " (vehicle " + walk.vehicleNumber() + ")");
            case CYCLE -> "cycling";
            case TRANSIT -> "travelling by bus, metro or train";
        };
        return "This SOS was started automatically: they were " + how + " on a Safe Journey and didn't check in on time.";
    }

    private WalkRepository.WalkRow activeWalk(UUID user, UUID id) {
        WalkRepository.WalkRow walk = walks.find(user, id).orElseThrow(WalkService::notFound);
        if (!"ACTIVE".equals(walk.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "Walk has ended", "This Safe Walk has already ended.");
        }
        return walk;
    }

    private WalkResponse toResponse(WalkRepository.WalkRow w) {
        WalkResponse.Route route = w.routeLine() == null ? null
                : new WalkResponse.Route(w.routeLine(), nz(w.routeDistanceMeters()), nz(w.routeDurationSeconds()));
        return new WalkResponse(w.id(), w.status(), w.startedAt(), w.expectedArrivalAt(), w.graceEndsAt(), w.endedAt(),
                w.destinationLatitude(), w.destinationLongitude(), w.lastLocationAt(), w.sosEventId(), sender.isDryRun(),
                w.mode(), route, w.vehicleNumber());
    }

    private static double nz(Double v) {
        return v == null ? 0 : v;
    }

    /** Same answer for "doesn't exist" and "belongs to someone else", so ids can't be probed. */
    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Not found", "That Safe Walk doesn't exist.");
    }
}
