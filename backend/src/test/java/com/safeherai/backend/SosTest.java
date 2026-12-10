package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.safeherai.backend.alert.AlertSender;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** SOS (Milestone 8). Tests run in dry-run mode, the only mode: nothing is ever sent. */
class SosTest extends IntegrationTest {

    @Autowired
    AlertSender alertSender;

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        token = json(register(uniqueEmail()), "$.accessToken");
    }

    @Test
    void sosRequiresLogin() throws Exception {
        mockMvc.perform(post("/api/v1/sos").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientRequestId\":\"" + UUID.randomUUID() + "\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void testsRunInDryRunMode() {
        assertThat(alertSender.isDryRun()).isTrue();
    }

    @Test
    void startingSosRecordsOneAlertPerContactAndSendsNothing() throws Exception {
        addContact("Asha", "9876543210");
        addContact("Meera", "9123456789");

        start(UUID.randomUUID(), 19.018, 72.843, 12.0).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.testMode").value(true))
                .andExpect(jsonPath("$.latitude").value(19.018))
                .andExpect(jsonPath("$.longitude").value(72.843))
                .andExpect(jsonPath("$.accuracyMeters").value(12.0))
                .andExpect(jsonPath("$.alerts.length()").value(2))
                .andExpect(jsonPath("$.alerts[0].contactName").value("Asha"))
                .andExpect(jsonPath("$.alerts[0].phoneLast4").value("3210"))
                .andExpect(jsonPath("$.alerts[0].channel").value("SMS"))
                .andExpect(jsonPath("$.alerts[0].status").value("NOT_SENT_DRY_RUN"))
                .andExpect(jsonPath("$.alerts[1].status").value("NOT_SENT_DRY_RUN"));

        // Nothing anywhere is marked as sent.
        Integer sent = jdbc.queryForObject("SELECT count(*) FROM sos_alerts WHERE status = 'SENT'", Integer.class);
        assertThat(sent).isZero();
    }

    @Test
    void historyNeverContainsFullPhoneNumbers() throws Exception {
        addContact("Asha", "9876543210");
        String body = start(UUID.randomUUID(), null, null, null).andReturn().getResponse().getContentAsString();
        String history = history().andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("987654").doesNotContain("+91");
        assertThat(history).doesNotContain("987654").doesNotContain("+91");
    }

    @Test
    void sosWorksWithoutLocationAndWithoutContacts() throws Exception {
        start(UUID.randomUUID(), null, null, null).andExpect(status().isCreated())
                .andExpect(jsonPath("$.latitude").doesNotExist())
                .andExpect(jsonPath("$.alerts.length()").value(0));
    }

    @Test
    void aRetryOrSecondTapNeverCreatesASecondSos() throws Exception {
        addContact("Asha", "9876543210");
        UUID requestId = UUID.randomUUID();
        String id = json(start(requestId, null, null, null).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");

        // Same request again (a retry after a timeout): the same event, 200 not 201.
        start(requestId, null, null, null).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        // A new request while one is active: still the same event.
        start(UUID.randomUUID(), null, null, null).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));

        Integer events = jdbc.queryForObject("SELECT count(*) FROM sos_events WHERE id = ?::uuid", Integer.class, id);
        Integer alerts = jdbc.queryForObject("SELECT count(*) FROM sos_alerts WHERE sos_event_id = ?::uuid", Integer.class, id);
        assertThat(events).isOne();
        assertThat(alerts).isOne();
    }

    @Test
    void imSafeEndsTheSosAndANewOneCanStart() throws Exception {
        String id = json(start(UUID.randomUUID(), null, null, null).andReturn().getResponse().getContentAsString(), "$.id");
        active().andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));

        resolve(id).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESOLVED"))
                .andExpect(jsonPath("$.resolvedAt").exists());
        resolve(id).andExpect(status().isOk()); // twice is fine
        active().andExpect(status().isNoContent());

        String second = json(start(UUID.randomUUID(), null, null, null).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
        assertThat(second).isNotEqualTo(id);
        history().andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].id").value(second));
    }

    @Test
    void deletingAContactKeepsTheHistoryReadable() throws Exception {
        String contactId = addContact("Asha", "9876543210");
        start(UUID.randomUUID(), null, null, null);
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .delete("/api/v1/contacts/" + contactId).header("Authorization", "Bearer " + token));

        history().andExpect(jsonPath("$.items[0].alerts[0].contactName").value("Asha"))
                .andExpect(jsonPath("$.items[0].alerts[0].phoneLast4").value("3210"));
    }

    @Test
    void nobodyElseCanSeeOrEndYourSos() throws Exception {
        String id = json(start(UUID.randomUUID(), 19.0, 72.8, null).andReturn().getResponse().getContentAsString(), "$.id");
        String stranger = json(register(uniqueEmail()), "$.accessToken");

        mockMvc.perform(post("/api/v1/sos/" + id + "/resolve").header("Authorization", "Bearer " + stranger))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/sos/active").header("Authorization", "Bearer " + stranger))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/v1/sos/history").header("Authorization", "Bearer " + stranger))
                .andExpect(jsonPath("$.items.length()").value(0));
        active().andExpect(jsonPath("$.status").value("ACTIVE"));
    }

    @Test
    void invalidInputIsRejected() throws Exception {
        sos("{}").andExpect(status().isBadRequest());
        sos("{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"latitude\":19.0}").andExpect(status().isBadRequest());
        sos("{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"latitude\":95,\"longitude\":72}").andExpect(status().isBadRequest());
        sos("{\"clientRequestId\":\"not-a-uuid\"}").andExpect(status().isBadRequest());
        active().andExpect(status().isNoContent());
    }

    // ---------- Helpers ----------

    private String addContact(String name, String phone) throws Exception {
        return json(mockMvc.perform(post("/api/v1/contacts").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"%s\",\"phone\":\"%s\"}".formatted(name, phone)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    private ResultActions start(UUID requestId, Double lat, Double lon, Double accuracy) throws Exception {
        String location = lat == null ? "" : ",\"latitude\":%s,\"longitude\":%s".formatted(lat, lon);
        String acc = accuracy == null ? "" : ",\"accuracyMeters\":%s".formatted(accuracy);
        return sos("{\"clientRequestId\":\"" + requestId + "\"" + location + acc + "}");
    }

    private ResultActions sos(String json) throws Exception {
        return mockMvc.perform(post("/api/v1/sos").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions resolve(String id) throws Exception {
        return mockMvc.perform(post("/api/v1/sos/" + id + "/resolve").header("Authorization", "Bearer " + token));
    }

    private ResultActions active() throws Exception {
        return mockMvc.perform(get("/api/v1/sos/active").header("Authorization", "Bearer " + token));
    }

    private ResultActions history() throws Exception {
        return mockMvc.perform(get("/api/v1/sos/history").header("Authorization", "Bearer " + token));
    }
}
