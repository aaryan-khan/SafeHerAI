package com.safeherai.backend.place;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * What the app sends. Neither the text nor the point is stored or logged.
 *
 * @param query what the user typed
 * @param near  optional: where to prefer results, usually the middle of the map
 */
public record PlaceSearchRequest(
        @NotBlank @Size(max = PlaceSearchService.MAX_QUERY_LENGTH) String query,
        @Valid Point near) {

    public record Point(
            @NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
            @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude) {
    }
}
