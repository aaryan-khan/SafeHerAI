package com.safeherai.backend.textcheck;

import java.time.Instant;
import java.util.List;

/** The AI hints stored for one report, as shown to moderators. */
public record TextCheck(List<String> personalInfoKinds, String suggestedCategory, Double confidence,
        String modelVersion, Instant checkedAt) {
}
