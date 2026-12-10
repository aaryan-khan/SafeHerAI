package com.safeherai.backend.contact;

import java.time.Instant;
import java.util.UUID;

/** A trusted contact, shown only to its owner. */
public record ContactResponse(UUID id, String name, String phone, Instant createdAt) {
}
