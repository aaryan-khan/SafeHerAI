package com.safeherai.backend.route;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

/**
 * What the app sends: where the trip starts and ends, and how the person travels.
 * mode is optional (older app versions don't send it) and means WALK when left out. Neither point is stored.
 */
public record CompareRoutesRequest(@NotNull @Valid Point start, @NotNull @Valid Point end, TravelMode mode) {

    public TravelMode modeOrWalk() {
        return mode == null ? TravelMode.WALK : mode;
    }

    public record Point(
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude) {
    }
}
