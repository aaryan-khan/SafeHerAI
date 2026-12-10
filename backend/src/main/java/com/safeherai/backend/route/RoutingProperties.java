package com.safeherai.backend.route;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under "safeherai.routing" in application.yml. */
@ConfigurationProperties(prefix = "safeherai.routing")
public record RoutingProperties(
        Ors ors,
        /** Longest allowed straight-line distance between start and destination. */
        int maxDistanceMeters,
        /** Reports this close to a route line are counted for that route. */
        int corridorMeters,
        /** How many route comparisons one account may request per period. */
        PerAccount perAccount) {

    /** OpenRouteService. The key comes from ORS_API_KEY in the repo-root .env file, never from the repo. */
    public record Ors(String apiKey, String baseUrl, Duration connectTimeout, Duration readTimeout) {

        public boolean configured() {
            return apiKey != null && !apiKey.isBlank();
        }
    }

    public record PerAccount(int capacity, Duration period) {
    }
}
