package com.safeherai.backend.contact;

import com.safeherai.backend.user.ValidationRules;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Adding or changing a trusted contact. The phone number is checked in ContactService. */
public record ContactRequest(
        @NotBlank @Size(max = ValidationRules.DISPLAY_NAME_MAX)
        @Pattern(regexp = ValidationRules.DISPLAY_NAME_PATTERN, message = "may only contain letters, numbers, spaces and . ' _ -")
        String name,
        @NotBlank @Size(max = 20) String phone) {
}
