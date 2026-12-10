package com.safeherai.backend.route;

import java.util.List;

/**
 * Something that can calculate walking routes between two points.
 * The rest of the app only knows this interface, so the provider can be swapped later
 * (for example a self-hosted OSRM server) without touching the controller or the phone app.
 */
public interface RoutingProvider {

    /** A point as longitude/latitude, the order GeoJSON and routing services use. */
    record LonLat(double lon, double lat) {
    }

    /** One calculated route: its line, length in metres and estimated walking time in seconds. */
    record Route(List<LonLat> line, double distanceMeters, double durationSeconds) {
    }

    /**
     * Up to {@code maxRoutes} different walking routes from start to end.
     * Throws {@link com.safeherai.backend.common.ApiException} with a user-friendly message when it can't.
     * Implementations must never log or store the coordinates.
     */
    List<Route> walkingRoutes(LonLat start, LonLat end, int maxRoutes);

    /** Short credit text the app must show next to the routes. */
    String attribution();
}
