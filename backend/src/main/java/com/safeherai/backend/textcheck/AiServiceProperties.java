package com.safeherai.backend.textcheck;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under "safeherai.ai" in application.yml. */
@ConfigurationProperties(prefix = "safeherai.ai")
public record AiServiceProperties(
        /** Where the internal AI service listens (ai-service/run.sh starts it on 127.0.0.1:8000). */
        String baseUrl,
        /** Shared secret from AI_SERVICE_TOKEN in the root .env. Empty = AI hints are switched off. */
        String token,
        Duration connectTimeout,
        Duration readTimeout,
        /** How often saved reports without hints are sent to the AI service. */
        Duration checkEvery,
        boolean checkEnabled,
        /** Per-account limit for the "check while typing" endpoint. */
        PerAccount liveCheck) {

    public boolean configured() {
        return token != null && !token.isBlank() && baseUrl != null && !baseUrl.isBlank();
    }

    public record PerAccount(int capacity, Duration period) {
    }
}
