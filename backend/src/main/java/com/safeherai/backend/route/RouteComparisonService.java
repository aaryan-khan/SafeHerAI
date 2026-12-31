package com.safeherai.backend.route;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.safeherai.backend.area.DataLevel;
import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.incident.IncidentCategory;
import io.github.bucket4j.Bucket;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Compares routes (walking, driving or cycling) by the reports near each one. Facts only: no route is picked or highlighted.
 * The start and end points are used for this one request and never stored or logged.
 */
@Service
@EnableConfigurationProperties(RoutingProperties.class)
public class RouteComparisonService {

    static final int MAX_ROUTES = 3;
    static final int WINDOW_DAYS = 90;
    static final int MIN_DISTANCE_METERS = 50;

    private final RoutingProvider provider;
    private final RouteReportRepository reports;
    private final RoutingProperties props;
    private final Clock clock;
    private final boolean includeDemo;

    /** One bucket per account, to protect the routing service's daily quota. Kept in memory. */
    private final Cache<UUID, Bucket> buckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(2))
            .maximumSize(100_000)
            .build();

    public RouteComparisonService(RoutingProvider provider, RouteReportRepository reports, RoutingProperties props,
            Clock clock, @Value("${safeherai.map.include-demo-data:false}") boolean includeDemo) {
        this.provider = provider;
        this.reports = reports;
        this.props = props;
        this.clock = clock;
        this.includeDemo = includeDemo;
    }

    public RouteComparison compare(UUID userId, CompareRoutesRequest request) {
        RoutingProvider.LonLat start = new RoutingProvider.LonLat(request.start().longitude(), request.start().latitude());
        RoutingProvider.LonLat end = new RoutingProvider.LonLat(request.end().longitude(), request.end().latitude());

        TravelMode mode = request.modeOrWalk();
        if (!mode.hasRoutes()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "No routes for this mode",
                    "SafeHerAI can't plan bus, metro or train routes. Start a Safe Journey with a timer instead.");
        }

        double straight = metresBetween(start, end);
        if (straight < MIN_DISTANCE_METERS) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Too close",
                    "The start and destination are too close together to compare routes.");
        }
        int maxDistance = props.maxDistanceFor(mode);
        if (straight > maxDistance) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Too far",
                    "Pick a destination within %d km to compare %s routes.".formatted(maxDistance / 1000, mode.word()));
        }
        takeAllowance(userId);

        int wanted = straight <= props.alternativesMaxDistanceMeters() ? MAX_ROUTES : 1;
        List<RoutingProvider.Route> found = new ArrayList<>(provider.routes(mode, start, end, wanted));
        if (found.isEmpty()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "No %s route".formatted(mode.word()),
                    "No %s route was found. Move the pins closer to a road or path and try again.".formatted(mode.word()));
        }
        // Ordered by distance only, so the order never suggests one route is "better" in any other way.
        found.sort(Comparator.comparingDouble(RoutingProvider.Route::distanceMeters));

        Instant now = clock.instant();
        Instant from = now.minus(Duration.ofDays(WINDOW_DAYS));
        List<RouteComparison.RouteOption> options = new ArrayList<>();
        boolean anyDemo = false;
        for (int i = 0; i < found.size() && i < MAX_ROUTES; i++) {
            RoutingProvider.Route route = found.get(i);
            RouteComparison.Reports counted = count(route.line(), from);
            anyDemo |= counted.includesDemo();
            options.add(new RouteComparison.RouteOption(i + 1, Math.round(route.distanceMeters()),
                    Math.round(route.durationSeconds()), toPairs(route.line()), counted));
        }
        return new RouteComparison(mode, options, props.corridorMeters(), WINDOW_DAYS, from, now, anyDemo,
                provider.attribution());
    }

    private RouteComparison.Reports count(List<RoutingProvider.LonLat> line, Instant from) {
        Map<IncidentCategory, Integer> byCategory = new EnumMap<>(IncidentCategory.class);
        for (IncidentCategory c : IncidentCategory.values()) byCategory.put(c, 0);
        int total = 0;
        int verified = 0;
        boolean demo = false;
        for (RouteReportRepository.Group g : reports.groupsNear(line, props.corridorMeters(), includeDemo, from)) {
            total += g.count();
            if (g.verified()) verified += g.count();
            if (g.demo()) demo = true;
            byCategory.merge(IncidentCategory.valueOf(g.category()), g.count(), Integer::sum);
        }
        return new RouteComparison.Reports(total, verified, demo, byCategory, DataLevel.of(total));
    }

    private void takeAllowance(UUID userId) {
        RoutingProperties.PerAccount limit = props.perAccount();
        Bucket bucket = buckets.get(userId, id -> Bucket.builder()
                .addLimit(l -> l.capacity(limit.capacity()).refillGreedy(limit.capacity(), limit.period()))
                .build());
        if (!bucket.tryConsume(1)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many route requests",
                    "You've compared a lot of routes recently. Please wait a while and try again.");
        }
    }

    /** [longitude, latitude] pairs rounded to 6 decimals (about 10 cm), which is plenty for drawing. */
    private static List<double[]> toPairs(List<RoutingProvider.LonLat> line) {
        List<double[]> pairs = new ArrayList<>(line.size());
        for (RoutingProvider.LonLat p : line) {
            pairs.add(new double[] {round6(p.lon()), round6(p.lat())});
        }
        return pairs;
    }

    private static double round6(double v) {
        return Math.round(v * 1_000_000d) / 1_000_000d;
    }

    /** Straight-line distance on the Earth's surface (haversine), in metres. */
    static double metresBetween(RoutingProvider.LonLat a, RoutingProvider.LonLat b) {
        double r = 6_371_000;
        double dLat = Math.toRadians(b.lat() - a.lat());
        double dLon = Math.toRadians(b.lon() - a.lon());
        double h = Math.pow(Math.sin(dLat / 2), 2)
                + Math.cos(Math.toRadians(a.lat())) * Math.cos(Math.toRadians(b.lat())) * Math.pow(Math.sin(dLon / 2), 2);
        return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
    }
}
