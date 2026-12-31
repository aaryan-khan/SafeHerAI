package com.safeherai.backend.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings under "safeherai.places" in application.yml. */
@ConfigurationProperties(prefix = "safeherai.places")
public record PlacesProperties(
        /** The same openrouteservice key as routes (ORS_API_KEY). Empty = place search is switched off. */
        String apiKey,
        /** HeiGIT's hosted Photon geocoder. */
        String baseUrl,
        Duration connectTimeout,
        Duration readTimeout,
        /** How many places one search returns at most. */
        int maxResults,
        /** How many searches one account may make per period, to protect the shared daily quota. */
        PerAccount perAccount) {

    public boolean configured() {
        return apiKey != null && !apiKey.isBlank();
    }

    public record PerAccount(int capacity, Duration period) {
    }
}
