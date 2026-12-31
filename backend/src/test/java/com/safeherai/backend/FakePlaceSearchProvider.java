package com.safeherai.backend;

import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.place.Place;
import com.safeherai.backend.place.PlaceSearchProvider;
import java.util.List;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;

/**
 * Replaces HeiGIT's place search in tests, so tests and CI never call the real service or need a key.
 * For any text it returns two predictable places. The text "busy search" makes it fail as if the
 * service were unavailable. It remembers the last call so tests can check what was passed on.
 */
public class FakePlaceSearchProvider implements PlaceSearchProvider {

    public static final String BUSY_TEXT = "busy search";

    public static volatile String lastText;
    public static volatile Near lastNear;
    public static volatile int lastLimit;

    @TestConfiguration(proxyBeanMethods = false)
    public static class Config {
        @Bean
        @Primary
        PlaceSearchProvider fakePlaceSearchProvider() {
            return new FakePlaceSearchProvider();
        }
    }

    @Override
    public List<Place> search(String text, Near near, int limit) {
        lastText = text;
        lastNear = near;
        lastLimit = limit;
        if (BUSY_TEXT.equals(text)) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Search unavailable",
                    "Place search isn't working right now. You can still move the map by hand.");
        }
        return List.of(
                new Place("Andheri Station (W)", "Andheri West, Mumbai, Maharashtra", 19.1197, 72.8461, "bus_stop"),
                new Place("Andheri Station Road", "Mumbai, Maharashtra", 19.1205, 72.8480, "secondary"));
    }

    @Override
    public String attribution() {
        return "Fake search for tests";
    }
}
