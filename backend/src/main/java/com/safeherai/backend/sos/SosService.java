package com.safeherai.backend.sos;

import com.safeherai.backend.alert.AlertMessage;
import com.safeherai.backend.alert.AlertSender;
import com.safeherai.backend.alert.AlertStatus;
import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.contact.ContactRepository;
import com.safeherai.backend.contact.ContactResponse;
import com.safeherai.backend.contact.PhoneNumbers;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Starting and ending SOS. Nothing here depends on the AI service or on outside data.
 * There is deliberately NO rate limit on starting SOS: an emergency must never be refused.
 * Duplicates are prevented instead: one active SOS per person, and a retry returns the same event.
 */
@Service
public class SosService {

    static final int HISTORY_LIMIT = 20;
    private static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("h:mm a, d MMM", Locale.ENGLISH);

    /** Whether start() made a new event or returned an existing one. */
    public record Started(SosEventResponse event, boolean created) {
    }

    private final SosRepository sos;
    private final ContactRepository contacts;
    private final AlertSender sender;

    public SosService(SosRepository sos, ContactRepository contacts, AlertSender sender) {
        this.sos = sos;
        this.contacts = contacts;
        this.sender = sender;
    }

    @Transactional
    public Started start(UUID user, StartSosRequest request) {
        return start(user, request, null);
    }

    /**
     * Starts an SOS. extraNote is added to the message, e.g. why an overdue Safe Journey started it.
     * It is only used for the message, not stored.
     */
    @Transactional
    public Started start(UUID user, StartSosRequest request, String extraNote) {
        sos.lockUser(user);
        Optional<SosRepository.EventRow> existing = sos.findByClientRequest(user, request.clientRequestId())
                .or(() -> sos.findActive(user));
        if (existing.isPresent()) {
            return new Started(toResponse(existing.get()), false);
        }

        UUID id = UUID.randomUUID();
        sos.insertEvent(id, user, request);
        SosRepository.EventRow event = sos.find(user, id).orElseThrow();

        // Note for when a real provider exists: send after the transaction commits (and retry),
        // so a slow provider never delays or undoes recording the SOS itself.
        String text = messageText(sos.displayName(user), event, extraNote);
        for (ContactResponse contact : contacts.findByOwner(user)) {
            AlertStatus status = sender.send(new AlertMessage(contact.name(), contact.phone(), text));
            sos.insertAlert(id, contact.name(), PhoneNumbers.last4(contact.phone()), status);
        }
        return new Started(toResponse(event), true);
    }

    @Transactional
    public SosEventResponse resolve(UUID user, UUID id) {
        if (sos.find(user, id).isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Not found", "That SOS doesn't exist.");
        }
        sos.resolve(user, id); // already resolved is fine: "I'm safe" twice is not an error
        return toResponse(sos.find(user, id).orElseThrow());
    }

    public Optional<SosEventResponse> active(UUID user) {
        return sos.findActive(user).map(this::toResponse);
    }

    public List<SosEventResponse> history(UUID user) {
        return sos.history(user, HISTORY_LIMIT).stream().map(this::toResponse).toList();
    }

    private SosEventResponse toResponse(SosRepository.EventRow e) {
        return new SosEventResponse(e.id(), e.status(), e.startedAt(), e.resolvedAt(), e.latitude(), e.longitude(),
                e.accuracyMeters(), sender.isDryRun(), sos.alerts(e.id()));
    }

    /** The text a contact would receive. Short, plain, with a map link when the location is known. */
    static String messageText(String displayName, SosRepository.EventRow event) {
        return messageText(displayName, event, null);
    }

    static String messageText(String displayName, SosRepository.EventRow event, String extraNote) {
        String when = TIME.format(event.startedAt().atZone(INDIA));
        String where = event.latitude() == null
                ? "Location not available."
                : String.format(Locale.ROOT, "Location: https://www.openstreetmap.org/?mlat=%.5f&mlon=%.5f#map=17/%.5f/%.5f",
                        event.latitude(), event.longitude(), event.latitude(), event.longitude());
        return "SafeHerAI SOS: " + displayName + " asked for help at " + when + " (IST). " + where
                + (extraNote == null ? "" : " " + extraNote)
                + " Please call them. In an emergency, call 112.";
    }
}
