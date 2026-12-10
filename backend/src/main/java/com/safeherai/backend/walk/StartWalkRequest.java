package com.safeherai.backend.walk;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.UUID;

/**
 * Starting a Safe Walk: how long it should take, and optionally where to and where from.
 * clientRequestId is made by the phone, so a retry returns the same walk.
 */
public record StartWalkRequest(
        @NotNull UUID clientRequestId,
        @NotNull @Min(5) @Max(240) Integer durationMinutes,
        @DecimalMin("-90") @DecimalMax("90") Double destinationLatitude,
        @DecimalMin("-180") @DecimalMax("180") Double destinationLongitude,
        @DecimalMin("-90") @DecimalMax("90") Double latitude,
        @DecimalMin("-180") @DecimalMax("180") Double longitude,
        @PositiveOrZero Double accuracyMeters) {

    @AssertTrue(message = "destination latitude and longitude must be given together")
    public boolean isDestinationComplete() {
        return (destinationLatitude == null) == (destinationLongitude == null);
    }

    @AssertTrue(message = "latitude and longitude must be given together")
    public boolean isLocationComplete() {
        return (latitude == null) == (longitude == null);
    }
}
