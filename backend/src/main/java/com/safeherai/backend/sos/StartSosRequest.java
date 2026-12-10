package com.safeherai.backend.sos;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import java.util.UUID;

/**
 * Starting SOS. The location is optional: SOS must work even when the phone can't find it.
 * clientRequestId is made by the phone when the countdown starts, so retries can't start SOS twice.
 */
public record StartSosRequest(
        @NotNull UUID clientRequestId,
        @DecimalMin("-90") @DecimalMax("90") Double latitude,
        @DecimalMin("-180") @DecimalMax("180") Double longitude,
        @PositiveOrZero Double accuracyMeters) {

    @AssertTrue(message = "latitude and longitude must be given together")
    public boolean isLocationComplete() {
        return (latitude == null) == (longitude == null);
    }

    public boolean hasLocation() {
        return latitude != null && longitude != null;
    }
}
