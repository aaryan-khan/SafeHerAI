package com.safeherai.backend.user;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Deleting an account needs the password again, so a phone left unlocked isn't enough. */
public record DeleteAccountRequest(@NotBlank @Size(max = 200) String password) {
}
