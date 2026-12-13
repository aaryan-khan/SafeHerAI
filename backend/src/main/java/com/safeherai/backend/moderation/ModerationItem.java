package com.safeherai.backend.moderation;

import com.safeherai.backend.incident.IncidentCategory;
import com.safeherai.backend.incident.ModerationStatus;
import com.safeherai.backend.incident.OwnIncidentResponse;
import com.safeherai.backend.incident.VerificationStatus;
import com.safeherai.backend.textcheck.TextCheck;
import java.time.Instant;
import java.util.UUID;

/**
 * A report in the moderators' queue, with the AI service's hints about its text.
 * textCheck is null until the text has been checked (or when the AI service is off).
 * The hints only help the moderator decide; they never change the report by themselves.
 */
public record ModerationItem(
        UUID id,
        IncidentCategory category,
        String description,
        boolean descriptionApproved,
        double latitude,
        double longitude,
        Instant occurredAt,
        VerificationStatus verificationStatus,
        ModerationStatus moderationStatus,
        Instant createdAt,
        TextCheck textCheck) {

    static ModerationItem of(OwnIncidentResponse r, TextCheck check) {
        return new ModerationItem(r.id(), r.category(), r.description(), r.descriptionApproved(), r.latitude(),
                r.longitude(), r.occurredAt(), r.verificationStatus(), r.moderationStatus(), r.createdAt(), check);
    }
}
