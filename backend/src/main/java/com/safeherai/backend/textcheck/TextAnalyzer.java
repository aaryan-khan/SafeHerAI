package com.safeherai.backend.textcheck;

import java.util.Optional;

/**
 * Reads report text and returns hints. Implementations NEVER throw: if the AI service is not set up,
 * down or slow, they return Optional.empty() and the caller carries on without hints.
 *
 * Safety rule: SOS, Safe Walk, contacts and alerts must never use this (see TextCheckIsolationTest).
 */
public interface TextAnalyzer {

    Optional<TextAnalysis> analyze(String text);
}
