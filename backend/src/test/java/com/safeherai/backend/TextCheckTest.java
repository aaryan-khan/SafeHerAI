package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.safeherai.backend.textcheck.TextCheckService;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * AI hints about report text (Milestone 10). The AI service is replaced by FakeTextAnalyzer.
 * The background job is off in tests, so checkPending() is called directly.
 */
class TextCheckTest extends IntegrationTest {

    @Autowired
    TextCheckService textChecks;

    @BeforeEach
    @AfterEach
    void resetFake() {
        FakeTextAnalyzer.reset();
    }

    @Test
    void savedReportGetsHintsForModeratorsOnly() throws Exception {
        String reporter = userToken();
        String id = reportId(reporter, "STALKING", "A man in MH 02 AB 1234 followed me, number 98765 43210");

        checkAll();

        Map<String, Object> item = queueItem(moderatorToken(), id);
        @SuppressWarnings("unchecked")
        Map<String, Object> hints = (Map<String, Object>) item.get("textCheck");
        assertThat(hints.get("personalInfoKinds")).isEqualTo(List.of("PHONE", "VEHICLE"));
        assertThat(hints.get("suggestedCategory")).isEqualTo("STALKING");
        assertThat(hints.get("confidence")).isEqualTo(0.8);
        assertThat(hints.get("modelVersion")).isEqualTo("fake-v1");

        // The reporter's own view and the public map never include the hints.
        mockMvc.perform(get("/api/v1/incidents/mine").header("Authorization", "Bearer " + reporter))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].textCheck").doesNotExist());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM incident_text_checks WHERE incident_id = ?::uuid",
                Integer.class, id)).isEqualTo(1);
    }

    @Test
    void onlyTheKindsAreStoredNeverTheDetails() throws Exception {
        String id = reportId(userToken(), "STALKING", "He followed me, his number is 98765 43210");
        checkAll();
        String stored = jdbc.queryForObject("""
                SELECT row_to_json(c)::text FROM incident_text_checks c WHERE incident_id = ?::uuid
                """, String.class, id);
        assertThat(stored).contains("PHONE").doesNotContain("98765");
    }

    @Test
    void aReportIsSavedEvenWhenTheAiServiceIsDownAndGetsHintsLater() throws Exception {
        FakeTextAnalyzer.setDown(true);
        String id = reportId(userToken(), "STALKING", "Someone followed me home");
        assertThat(textChecks.checkPending()).isZero();
        assertThat(hintCount(id)).isZero();

        FakeTextAnalyzer.setDown(false);
        checkAll();
        assertThat(hintCount(id)).isEqualTo(1);
    }

    @Test
    void reportsWithoutTextAreNeverSentToTheAiService() throws Exception {
        checkAll(); // clear anything left by other tests
        FakeTextAnalyzer.reset();
        reportId(userToken(), "POOR_LIGHTING", null);
        assertThat(textChecks.checkPending()).isZero();
        assertThat(FakeTextAnalyzer.CALLS.get()).isZero();
    }

    @Test
    void hintsAreForgottenWhenTheTextIsDeletedOrRemoved() throws Exception {
        String reporter = userToken();
        String deletedId = reportId(reporter, "STALKING", "A man followed me near the gate");
        String removedId = reportId(userToken(), "STALKING", "Someone followed me, call 98765 43210");
        checkAll();
        assertThat(hintCount(deletedId) + hintCount(removedId)).isEqualTo(2);

        mockMvc.perform(delete("/api/v1/incidents/" + deletedId).header("Authorization", "Bearer " + reporter))
                .andExpect(status().isNoContent());
        mockMvc.perform(patch("/api/v1/moderation/incidents/" + removedId)
                        .header("Authorization", "Bearer " + moderatorToken())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"removeDescription\":true}"))
                .andExpect(status().isOk());

        assertThat(hintCount(deletedId)).isZero();
        assertThat(hintCount(removedId)).isZero();
        checkAll();
        assertThat(hintCount(deletedId) + hintCount(removedId)).isZero(); // and they are not checked again
    }

    @Test
    void demoReportsAreNeverSent() throws Exception {
        checkAll();
        Integer unchecked = jdbc.queryForObject("""
                SELECT count(*) FROM incidents i WHERE i.is_demo AND i.description IS NOT NULL
                   AND EXISTS (SELECT 1 FROM incident_text_checks c WHERE c.incident_id = i.id)
                """, Integer.class);
        assertThat(unchecked).isZero();
    }

    // ----- Check while typing -----

    @Test
    void liveCheckNeedsLogin() throws Exception {
        mockMvc.perform(post("/api/v1/text-check").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"hi there\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void liveCheckReturnsKindsAndSuggestionButStoresNothing() throws Exception {
        Integer before = jdbc.queryForObject("SELECT count(*) FROM incident_text_checks", Integer.class);
        liveCheck(userToken(), "He followed me, number 98765 43210")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.personalInfoKinds[0]").value("PHONE"))
                .andExpect(jsonPath("$.suggestedCategory").value("STALKING"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM incident_text_checks", Integer.class)).isEqualTo(before);
    }

    @Test
    void liveCheckSaysNotAvailableWhenTheAiServiceIsDown() throws Exception {
        FakeTextAnalyzer.setDown(true);
        liveCheck(userToken(), "He followed me")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.available").value(false))
                .andExpect(jsonPath("$.personalInfoKinds").isEmpty())
                .andExpect(jsonPath("$.suggestedCategory").doesNotExist());
    }

    @Test
    void liveCheckRejectsEmptyOrTooLongText() throws Exception {
        String token = userToken();
        liveCheck(token, "   ").andExpect(status().isBadRequest());
        liveCheck(token, "a".repeat(501)).andExpect(status().isBadRequest());
    }

    @Test
    void liveCheckIsLimitedPerAccount() throws Exception {
        String token = userToken(); // tests allow 3 per minute
        for (int i = 0; i < 3; i++) {
            liveCheck(token, "check number " + i).andExpect(status().isOk());
        }
        liveCheck(token, "one too many").andExpect(status().isTooManyRequests());
        liveCheck(userToken(), "another account is not affected").andExpect(status().isOk());
    }

    // ----- helpers -----

    private void checkAll() {
        for (int i = 0; i < 50 && textChecks.checkPending() > 0; i++) {
            // keep going until nothing is left
        }
    }

    private int hintCount(String id) {
        return jdbc.queryForObject("SELECT count(*) FROM incident_text_checks WHERE incident_id = ?::uuid", Integer.class, id);
    }

    private String userToken() throws Exception {
        return json(register(uniqueEmail()), "$.accessToken");
    }

    private String moderatorToken() throws Exception {
        String email = uniqueEmail();
        register(email);
        jdbc.update("UPDATE users SET role = 'MODERATOR' WHERE email = ?", email);
        return json(login(email), "$.accessToken");
    }

    private String reportId(String token, String category, String description) throws Exception {
        String body = """
                {"category":"%s","description":%s,"latitude":19.1,"longitude":72.9,"occurredAt":"%s"}
                """.formatted(category, description == null ? "null" : "\"" + description + "\"",
                Instant.now().minus(1, ChronoUnit.HOURS));
        return json(mockMvc.perform(post("/api/v1/incidents").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
    }

    private Map<String, Object> queueItem(String moderator, String id) throws Exception {
        String queue = mockMvc.perform(get("/api/v1/moderation/incidents").header("Authorization", "Bearer " + moderator))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<Map<String, Object>> items = JsonPath.read(queue, "$.items[?(@.id == '" + id + "')]");
        assertThat(items).hasSize(1);
        return items.get(0);
    }

    private ResultActions liveCheck(String token, String text) throws Exception {
        return mockMvc.perform(post("/api/v1/text-check").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"text\":\"" + text + "\"}"));
    }
}
