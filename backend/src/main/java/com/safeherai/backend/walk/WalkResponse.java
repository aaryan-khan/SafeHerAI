package com.safeherai.backend.walk;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * A Safe Journey (Safe Walk) as its owner sees it.
 * graceEndsAt: if the journey is still active then, the server starts an SOS.
 * sosEventId: the SOS the server started, if it did.
 * mode: WALK, CAR, CYCLE or TRANSIT.
 * route: the route chosen when starting, or null (bus/metro/train, no route chosen, or the journey ended).
 * vehicleNumber: optional, cab/auto/car journeys only; null once the journey has ended normally.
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
        /** True while alerts are dry run: an SOS started for this journey sends nothing. */
        boolean testMode,
        String mode,
        Route route,
        String vehicleNumber) {

    /** @param line [longitude, latitude] pairs. durationSeconds is an estimate without live traffic. */
    public record Route(List<double[]> line, double distanceMeters, double durationSeconds) {
    }
}
