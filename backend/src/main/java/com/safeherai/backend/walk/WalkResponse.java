package com.safeherai.backend.walk;

import java.time.Instant;
import java.util.UUID;

/**
 * A Safe Walk as its owner sees it.
 * graceEndsAt: if the walk is still active then, the server starts an SOS.
 * sosEventId: the SOS the server started, if it did.
 */
public record WalkResponse(
        UUID id,
        String status,
        Instant startedAt,
        Instant expectedArrivalAt,
        Instant graceEndsAt,
        Instant endedAt,
        Double destinationLatitude,
        Double destinationLongitude,
        Instant lastLocationAt,
        UUID sosEventId,
        /** True while alerts are dry run: an SOS started for this walk sends nothing. */
        boolean testMode) {
}
