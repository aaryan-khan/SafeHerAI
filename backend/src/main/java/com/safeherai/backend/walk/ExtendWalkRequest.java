package com.safeherai.backend.walk;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/** "I need more time": adds minutes to the expected arrival. */
public record ExtendWalkRequest(@NotNull @Min(5) @Max(60) Integer minutes) {
}
