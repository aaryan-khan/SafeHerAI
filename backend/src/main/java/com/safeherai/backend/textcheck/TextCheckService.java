package com.safeherai.backend.textcheck;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.safeherai.backend.common.ApiException;
import io.github.bucket4j.Bucket;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * AI hints for report text. Two uses:
 *  - checkPending(): saved reports get hints for moderators, in the background, a little later.
 *  - liveCheck(): the app asks while someone types, to show a gentle note. Nothing is stored.
 * If the AI service is off or down, both simply give no hints. Reports are never blocked.
 */
@Service
@EnableConfigurationProperties(AiServiceProperties.class)
public class TextCheckService {

    private static final Logger log = LoggerFactory.getLogger(TextCheckService.class);
    static final int BATCH = 20;

    private final TextAnalyzer analyzer;
    private final TextCheckRepository checks;
    private final AiServiceProperties props;
    private final Cache<UUID, Bucket> buckets = Caffeine.newBuilder()
            .expireAfterAccess(Duration.ofHours(2)).maximumSize(100_000).build();

    public TextCheckService(TextAnalyzer analyzer, TextCheckRepository checks, AiServiceProperties props) {
        this.analyzer = analyzer;
        this.checks = checks;
        this.props = props;
    }

    /** What the app gets back while someone types. available=false means "no hints right now". */
    public record LiveResult(boolean available, java.util.List<String> personalInfoKinds, String suggestedCategory) {

        static LiveResult none() {
            return new LiveResult(false, java.util.List.of(), null);
        }
    }

    /**
     * Checks saved reports that have no hints yet. Stops early if the AI service doesn't answer,
     * and tries again on the next run. Returns how many reports got hints.
     */
    public int checkPending() {
        int saved = 0;
        for (TextCheckRepository.Pending pending : checks.findUnchecked(BATCH)) {
            Optional<TextAnalysis> analysis = analyzer.analyze(pending.description());
            if (analysis.isEmpty()) {
                break; // AI service off or down: no point trying the rest now
            }
            if (checks.save(pending.incidentId(), pending.description(), analysis.get())) {
                saved++;
            }
        }
        if (saved > 0) {
            log.info("AI hints saved for {} report(s)", saved);
        }
        return saved;
    }

    public LiveResult liveCheck(UUID userId, String text) {
        takeAllowance(userId);
        return analyzer.analyze(text)
                .map(a -> new LiveResult(true, a.personalInfoKinds(), a.suggestedCategory()))
                .orElseGet(LiveResult::none);
    }

    private void takeAllowance(UUID userId) {
        AiServiceProperties.PerAccount limit = props.liveCheck();
        Bucket bucket = buckets.get(userId, id -> Bucket.builder()
                .addLimit(l -> l.capacity(limit.capacity()).refillGreedy(limit.capacity(), limit.period()))
                .build());
        if (!bucket.tryConsume(1)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many checks",
                    "Text hints are paused for a while. You can still send your report.");
        }
    }
}
