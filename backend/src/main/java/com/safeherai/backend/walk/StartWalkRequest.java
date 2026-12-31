package com.safeherai.backend.walk;

import com.safeherai.backend.route.TravelMode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

/**
 * Starting a Safe Journey (Safe Walk before Milestone 14): how long it should take, and optionally
 * where to, where from, how the person travels, the route they chose and a cab's vehicle number.
 * clientRequestId is made by the phone, so a retry returns the same journey.
 * Older app versions send none of the new fields: that's a walk with no route, as before.
 */
public record StartWalkRequest(
        @NotNull UUID clientRequestId,
        @NotNull @Min(5) @Max(240) Integer durationMinutes,
        @DecimalMin("-90") @DecimalMax("90") Double destinationLatitude,
        @DecimalMin("-180") @DecimalMax("180") Double destinationLongitude,
        @DecimalMin("-90") @DecimalMax("90") Double latitude,
        @DecimalMin("-180") @DecimalMax("180") Double longitude,
        @PositiveOrZero Double accuracyMeters,
        TravelMode mode,
        @Valid Route route,
        @Size(max = 20) @Pattern(regexp = "[A-Za-z0-9 -]*", message = "use letters, digits, spaces and hyphens only")
        String vehicleNumber) {

    /** Most points a route may have. The app simplifies longer lines before sending (the server limits body size). */
    public static final int MAX_ROUTE_POINTS = 1000;

    /**
     * The route the person chose, as returned by route comparison.
     * @param line [longitude, latitude] pairs
     */
    public record Route(
            @NotNull @Size(min = 2, max = MAX_ROUTE_POINTS) List<List<Double>> line,
            @NotNull @PositiveOrZero Double distanceMeters,
            @NotNull @PositiveOrZero Double durationSeconds) {

        @AssertTrue(message = "each point must be [longitude, latitude] with valid values")
        public boolean isLineValid() {
            if (line == null) return true; // @NotNull reports this
            for (List<Double> p : line) {
                if (p == null || p.size() != 2 || p.get(0) == null || p.get(1) == null) return false;
                double lon = p.get(0);
                double lat = p.get(1);
                if (!(lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90)) return false;
            }
            return true;
        }
    }

    public TravelMode modeOrWalk() {
        return mode == null ? TravelMode.WALK : mode;
    }

    /** "mh 01 ab 1234 " -> "MH 01 AB 1234"; blank -> null. */
    public String cleanVehicleNumber() {
        if (vehicleNumber == null) return null;
        String v = vehicleNumber.trim().replaceAll("\\s+", " ").toUpperCase(java.util.Locale.ROOT);
        return v.isEmpty() ? null : v;
    }

    @AssertTrue(message = "destination latitude and longitude must be given together")
    public boolean isDestinationComplete() {
        return (destinationLatitude == null) == (destinationLongitude == null);
    }

    @AssertTrue(message = "latitude and longitude must be given together")
    public boolean isLocationComplete() {
        return (latitude == null) == (longitude == null);
    }

    @AssertTrue(message = "a route needs a destination, and bus, metro and train journeys have no route")
    public boolean isRouteAllowed() {
        return route == null || (destinationLatitude != null && modeOrWalk().hasRoutes());
    }

    @AssertTrue(message = "a vehicle number can only be given for a cab, auto or car journey")
    public boolean isVehicleNumberAllowed() {
        return cleanVehicleNumber() == null || modeOrWalk() == TravelMode.CAR;
    }
}
