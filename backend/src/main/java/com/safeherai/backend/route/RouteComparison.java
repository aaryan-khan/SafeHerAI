package com.safeherai.backend.route;

import com.safeherai.backend.area.DataLevel;
import com.safeherai.backend.incident.IncidentCategory;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Up to 3 routes, side by side, ordered by distance (shortest first), for one way of travelling.
 * Deliberately facts only: there is no "recommended", "best", "safe" or score field.
 * Durations are openrouteservice's estimates without live traffic.
 */
public record RouteComparison(
        TravelMode mode,
        List<RouteOption> routes,
        int corridorMeters,
        int windowDays,
        Instant from,
        Instant to,
        boolean includesDemo,
        String attribution) {

    /**
     * @param line      the route as [longitude, latitude] pairs (GeoJSON order)
     * @param reports   visible reports within {@code corridorMeters} of the line in the window
     */
    public record RouteOption(
            int number,
            double distanceMeters,
            double durationSeconds,
            List<double[]> line,
            Reports reports) {
    }

    public record Reports(
            int total,
            int verified,
            boolean includesDemo,
            Map<IncidentCategory, Integer> byCategory,
            DataLevel dataLevel) {
    }
}
