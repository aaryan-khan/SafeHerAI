package com.safeherai.backend.textcheck;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.safeherai.backend.incident.IncidentCategory;
import java.net.http.HttpClient;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/**
 * Calls the internal AI service (ai-service/). Short timeouts, and any failure simply means
 * "no hints": a report is never blocked or delayed because the AI service is down.
 * The text is never logged here.
 */
@Component
public class AiServiceTextAnalyzer implements TextAnalyzer {

    private static final Logger log = LoggerFactory.getLogger(AiServiceTextAnalyzer.class);

    private final AiServiceProperties props;
    private final RestClient http;

    @Autowired
    public AiServiceTextAnalyzer(AiServiceProperties props) {
        this(props, RestClient.builder()
                .baseUrl(props.baseUrl() == null ? "http://127.0.0.1:8000" : props.baseUrl())
                .requestFactory(requestFactory(props))
                .build());
    }

    /** Used by tests to plug in a fake HTTP server. */
    AiServiceTextAnalyzer(AiServiceProperties props, RestClient http) {
        this.props = props;
        this.http = http;
    }

    private static JdkClientHttpRequestFactory requestFactory(AiServiceProperties props) {
        HttpClient client = HttpClient.newBuilder().connectTimeout(props.connectTimeout()).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(props.readTimeout());
        return factory;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Answer(List<String> personalInfoKinds, Suggestion suggestedCategory, ModelInfo categoryModel) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Suggestion(String category, Double confidence) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record ModelInfo(String version) {
    }

    @Override
    public Optional<TextAnalysis> analyze(String text) {
        if (!props.configured() || text == null || text.isBlank()) {
            return Optional.empty();
        }
        try {
            Answer answer = http.post()
                    .uri("/v1/analyze-text")
                    .header("X-Internal-Token", props.token())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("text", text))
                    .retrieve()
                    .body(Answer.class);
            if (answer == null || answer.categoryModel() == null || answer.categoryModel().version() == null) {
                log.warn("AI service answer was incomplete; no hints this time");
                return Optional.empty();
            }
            Suggestion s = answer.suggestedCategory();
            boolean usable = s != null && isKnownCategory(s.category()) && s.confidence() != null
                    && s.confidence() >= 0 && s.confidence() <= 1;
            return Optional.of(new TextAnalysis(knownKinds(answer.personalInfoKinds()),
                    usable ? s.category() : null, usable ? s.confidence() : null,
                    answer.categoryModel().version()));
        } catch (RuntimeException e) {
            // Down, slow, wrong token or a strange answer. Log only the kind of problem, never the text.
            log.warn("AI service unavailable ({}); carrying on without hints", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }

    /** The kinds of personal details we know how to show. Anything else from the service is dropped. */
    static final List<String> KINDS = List.of("PHONE", "EMAIL", "AADHAAR", "PAN", "VEHICLE", "ADDRESS");

    private static List<String> knownKinds(List<String> kinds) {
        return kinds == null ? List.of() : kinds.stream().filter(KINDS::contains).distinct().toList();
    }

    private static boolean isKnownCategory(String category) {
        if (category == null) return false;
        for (IncidentCategory c : IncidentCategory.values()) {
            if (c.name().equals(category)) return true;
        }
        return false;
    }
}
