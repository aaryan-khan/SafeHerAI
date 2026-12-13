package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.safeherai.backend.walk.WalkService;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

/**
 * Safety rule from the architecture: emergency features never depend on the AI service.
 * Checked two ways: the code of those features never refers to it, and using them never calls it.
 */
class TextCheckIsolationTest extends IntegrationTest {

    /** Packages that must work even if the AI service is broken or switched off. */
    private static final List<String> EMERGENCY_PACKAGES = List.of("sos", "walk", "alert", "contact");

    @Autowired
    WalkService walkService;

    @BeforeEach
    @AfterEach
    void resetFake() {
        FakeTextAnalyzer.reset();
    }

    @Test
    void emergencyCodeNeverRefersToTheAiService() throws IOException {
        Path root = Path.of("src/main/java/com/safeherai/backend");
        for (String pkg : EMERGENCY_PACKAGES) {
            try (Stream<Path> files = Files.walk(root.resolve(pkg))) {
                for (Path file : files.filter(f -> f.toString().endsWith(".java")).toList()) {
                    String code = Files.readString(file);
                    assertThat(code).as(file.toString())
                            .doesNotContain("textcheck")
                            .doesNotContain("TextAnalyzer")
                            .doesNotContain("TextCheck");
                }
            }
        }
    }

    @Test
    void sosAndSafeWalkWorkWithTheAiServiceDownAndNeverCallIt() throws Exception {
        FakeTextAnalyzer.setDown(true);
        String token = json(register(uniqueEmail()), "$.accessToken");

        mockMvc.perform(post("/api/v1/contacts").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Asha\",\"phone\":\"9876543210\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/api/v1/sos").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientRequestId\":\"%s\",\"latitude\":19.0,\"longitude\":72.8}".formatted(UUID.randomUUID())))
                .andExpect(status().isCreated());

        String walkToken = json(register(uniqueEmail()), "$.accessToken");
        mockMvc.perform(post("/api/v1/walks").header("Authorization", "Bearer " + walkToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientRequestId\":\"%s\",\"durationMinutes\":5}".formatted(UUID.randomUUID())))
                .andExpect(status().isCreated());
        walkService.escalateOverdue(Instant.now().plus(Duration.ofHours(1)));

        assertThat(FakeTextAnalyzer.CALLS.get()).isZero();
    }
}
