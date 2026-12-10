package com.safeherai.backend.route;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;

/** What the app sends: where the walk starts and where it ends. Neither point is stored. */
public record CompareRoutesRequest(@NotNull @Valid Point start, @NotNull @Valid Point end) {

    public record Point(
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude) {
    }
}
