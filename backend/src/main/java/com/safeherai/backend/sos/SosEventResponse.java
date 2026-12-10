package com.safeherai.backend.sos;

import com.safeherai.backend.alert.AlertStatus;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * An SOS event as its owner sees it. testMode = true means no alert was really sent,
 * and the app must say so.
 */
public record SosEventResponse(
        UUID id,
        String status,
        Instant startedAt,
        Instant resolvedAt,
        Double latitude,
        Double longitude,
        Double accuracyMeters,
        boolean testMode,
        List<Alert> alerts) {

    /** One contact's alert. Only the last 4 digits of the number are kept. */
    public record Alert(String contactName, String phoneLast4, String channel, AlertStatus status) {
    }
}
