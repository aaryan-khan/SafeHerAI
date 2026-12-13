package com.safeherai.backend.textcheck;

import java.util.List;

/**
 * What the AI service said about a piece of text: the KINDS of personal details it seems to
 * contain (never the details themselves), and a suggested category if it was sure enough.
 */
public record TextAnalysis(List<String> personalInfoKinds, String suggestedCategory, Double confidence,
        String modelVersion) {

    public TextAnalysis {
        personalInfoKinds = personalInfoKinds == null ? List.of() : List.copyOf(personalInfoKinds);
    }
}
