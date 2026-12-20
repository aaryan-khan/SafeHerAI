package com.safeherai.backend.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * Extra start-up checks that apply only on a real server (Spring profile "prod").
 * If one fails, the backend refuses to start, with a message that says what to change.
 */
@Component
@Profile("prod")
public class ProductionSafetyCheck {

    public ProductionSafetyCheck(
            @Value("${safeherai.map.include-demo-data:false}") boolean includeDemoData,
            @Value("${safeherai.ai.base-url:}") String aiBaseUrl) {
        check(includeDemoData, aiBaseUrl);
    }

    static void check(boolean includeDemoData, String aiBaseUrl) {
        if (includeDemoData) {
            throw new IllegalStateException(
                    "INCLUDE_DEMO_DATA must be false on a real server: made-up reports must never reach real users.");
        }
        // The AI service has no HTTPS of its own: it must run next to the backend, never across the internet.
        if (aiBaseUrl != null && !aiBaseUrl.isBlank() && aiBaseUrl.startsWith("http://")
                && !aiBaseUrl.startsWith("http://127.0.0.1") && !aiBaseUrl.startsWith("http://localhost")
                && !aiBaseUrl.startsWith("http://ai-service")) {
            throw new IllegalStateException(
                    "AI_SERVICE_URL uses plain http to another machine. Run the AI service on the same server "
                            + "(http://127.0.0.1:8000) or in the same Docker network (http://ai-service:8000).");
        }
    }
}
