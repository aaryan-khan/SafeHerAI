package com.safeherai.backend.place;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.safeherai.backend.common.ApiException;
import io.github.bucket4j.Bucket;
import java.time.Duration;
import java.util.UUID;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Searches for places in India by name, preferring ones near the user's map.
 * A helper for moving the map: it never says anything about how safe a place is.
 * The search text is used for this one request and never stored or logged.
 */
@Service
@EnableConfigurationProperties(PlacesProperties.class)
public class PlaceSearchService {

    static final int MIN_QUERY_LENGTH = 3;
    static final int MAX_QUERY_LENGTH = 100;

    private final PlaceSearchProvider provider;
    private final PlacesProperties props;

    /** One bucket per account, to protect the shared daily search quota. Kept in memory. */
    private final Cache<UUID, Bucket> buckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(2))
            .maximumSize(100_000)
            .build();

    public PlaceSearchService(PlaceSearchProvider provider, PlacesProperties props) {
        this.provider = provider;
        this.props = props;
    }

    public PlaceSearchResponse search(UUID userId, PlaceSearchRequest request) {
        // Tidy the spaces ("  andheri   station " becomes "andheri station"), and count only the letters
        // and digits towards the minimum, so "a b" is too short.
        String text = request.query().strip().replaceAll("\\s+", " ");
        if (text.replace(" ", "").length() < MIN_QUERY_LENGTH) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Search too short",
                    "Type at least %d letters to search.".formatted(MIN_QUERY_LENGTH));
        }
        takeAllowance(userId);
        PlaceSearchProvider.Near near = request.near() == null ? null
                : new PlaceSearchProvider.Near(request.near().latitude(), request.near().longitude());
        return new PlaceSearchResponse(provider.search(text, near, props.maxResults()), provider.attribution());
    }

    private void takeAllowance(UUID userId) {
        PlacesProperties.PerAccount limit = props.perAccount();
        Bucket bucket = buckets.get(userId, id -> Bucket.builder()
                .addLimit(l -> l.capacity(limit.capacity()).refillGreedy(limit.capacity(), limit.period()))
                .build());
        if (!bucket.tryConsume(1)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many searches",
                    "You've searched a lot in a short time. Please wait a few minutes and try again.");
        }
    }
}
