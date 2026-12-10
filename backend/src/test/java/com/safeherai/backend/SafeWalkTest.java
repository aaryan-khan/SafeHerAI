package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.safeherai.backend.walk.WalkService;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Safe Walk (Milestone 9). The overdue check is called directly with a chosen time ("now + 1 hour"),
 * so the tests never wait for a real timer.
 */
class SafeWalkTest extends IntegrationTest {

    @Autowired
    WalkService walkService;

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        token = json(register(uniqueEmail()), "$.accessToken");
    }

    @Test
    void walksRequireLogin() throws Exception {
        mockMvc.perform(get("/api/v1/walks/active")).andExpect(status().isUnauthorized());
    }

    @Test
    void startingAWalkSetsTheArrivalTimeAndGracePeriod() throws Exception {
        Instant before = Instant.now();
        String body = start(UUID.randomUUID(), 20).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.testMode").value(true))
                .andExpect(jsonPath("$.destinationLatitude").value(19.027))
                .andExpect(jsonPath("$.sosEventId").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        Instant expected = Instant.parse(json(body, "$.expectedArrivalAt"));
        Instant graceEnds = Instant.parse(json(body, "$.graceEndsAt"));
        assertThat(expected).isBetween(before.plus(Duration.ofMinutes(20)).minusSeconds(5), Instant.now().plus(Duration.ofMinutes(20)));
        assertThat(Duration.between(expected, graceEnds)).isEqualTo(Duration.ofMinutes(10));
        active().andExpect(status().isOk()).andExpect(jsonPath("$.id").value(json(body, "$.id")));
    }

    @Test
    void aRetryOrSecondStartNeverCreatesASecondWalk() throws Exception {
        UUID requestId = UUID.randomUUID();
        String id = json(start(requestId, 20).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        start(requestId, 20).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
        start(UUID.randomUUID(), 45).andExpect(status().isOk()).andExpect(jsonPath("$.id").value(id));
    }

    @Test
    void arrivingEndsTheWalkAndNothingIsEscalated() throws Exception {
        String id = startedId(20);
        walkAction(id, "/arrive").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ARRIVED"));
        walkAction(id, "/arrive").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ARRIVED")); // twice is fine
        active().andExpect(status().isNoContent());

        assertThat(walkService.escalateOverdue(Instant.now().plus(Duration.ofHours(3)))).doesNotContain(UUID.fromString(id));
        sosActive().andExpect(status().isNoContent());
    }

    @Test
    void anOverdueWalkStartsADryRunSosWithTheLastKnownLocation() throws Exception {
        mockMvc.perform(post("/api/v1/contacts").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Asha\",\"phone\":\"9876543210\"}"))
                .andExpect(status().isCreated());
        String id = startedId(20);
        location(id, 19.02, 72.84).andExpect(status().isOk()).andExpect(jsonPath("$.lastLocationAt").exists());

        // Still inside the grace period (20 + 9 minutes): nothing happens.
        assertThat(walkService.escalateOverdue(Instant.now().plus(Duration.ofMinutes(29)))).doesNotContain(UUID.fromString(id));
        sosActive().andExpect(status().isNoContent());

        // Grace period over: the server starts an SOS.
        assertThat(walkService.escalateOverdue(Instant.now().plus(Duration.ofMinutes(31)))).contains(UUID.fromString(id));
        String sos = sosActive().andExpect(status().isOk())
                .andExpect(jsonPath("$.latitude").value(19.02))
                .andExpect(jsonPath("$.longitude").value(72.84))
                .andExpect(jsonPath("$.testMode").value(true))
                .andExpect(jsonPath("$.alerts[0].status").value("NOT_SENT_DRY_RUN"))
                .andReturn().getResponse().getContentAsString();

        // The walk says what happened and links to that SOS.
        mockMvc.perform(post("/api/v1/walks/" + id + "/arrive").header("Authorization", "Bearer " + token))
                .andExpect(jsonPath("$.status").value("ESCALATED"))
                .andExpect(jsonPath("$.sosEventId").value(json(sos, "$.id")));
        Integer sent = jdbc.queryForObject("SELECT count(*) FROM sos_alerts WHERE status = 'SENT'", Integer.class);
        assertThat(sent).isZero();
    }

    @Test
    void aWalkIsEscalatedOnlyOnce() throws Exception {
        String id = startedId(5);
        Instant late = Instant.now().plus(Duration.ofHours(1));
        assertThat(walkService.escalateOverdue(late)).contains(UUID.fromString(id));
        assertThat(walkService.escalateOverdue(late.plusSeconds(60))).doesNotContain(UUID.fromString(id));

        Integer events = jdbc.queryForObject(
                "SELECT count(*) FROM sos_events e JOIN safe_walks w ON w.user_id = e.user_id WHERE w.id = ?::uuid",
                Integer.class, id);
        assertThat(events).isOne();
    }

    @Test
    void extendingGivesMoreTimeButNotForever() throws Exception {
        String body = start(UUID.randomUUID(), 20).andReturn().getResponse().getContentAsString();
        String id = json(body, "$.id");
        Instant before = Instant.parse(json(body, "$.expectedArrivalAt"));

        String extended = extend(id, 15).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(Instant.parse(json(extended, "$.expectedArrivalAt"))).isEqualTo(before.plus(Duration.ofMinutes(15)));

        // The extension moved the deadline, so the old one no longer escalates.
        assertThat(walkService.escalateOverdue(before.plus(Duration.ofMinutes(11)))).doesNotContain(UUID.fromString(id));

        // Never beyond 6 hours in total: 20 + 15 + 5 x 60 = 335 minutes is fine, one more hour is not.
        for (int i = 0; i < 5; i++) extend(id, 60).andExpect(status().isOk());
        extend(id, 60).andExpect(status().isUnprocessableContent()).andExpect(jsonPath("$.title").value("Walk too long"));
    }

    @Test
    void cancellingEndsTheWalkAndEndedWalksCannotChange() throws Exception {
        String id = startedId(20);
        walkAction(id, "/cancel").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CANCELLED"));
        extend(id, 10).andExpect(status().isConflict());
        location(id, 19.0, 72.8).andExpect(status().isConflict());
        assertThat(walkService.escalateOverdue(Instant.now().plus(Duration.ofHours(3)))).doesNotContain(UUID.fromString(id));
    }

    @Test
    void nobodyElseCanSeeOrChangeYourWalk() throws Exception {
        String id = startedId(20);
        String stranger = json(register(uniqueEmail()), "$.accessToken");
        for (String action : List.of("/arrive", "/cancel")) {
            mockMvc.perform(post("/api/v1/walks/" + id + action).header("Authorization", "Bearer " + stranger))
                    .andExpect(status().isNotFound());
        }
        mockMvc.perform(post("/api/v1/walks/" + id + "/location").header("Authorization", "Bearer " + stranger)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"latitude\":1,\"longitude\":1}"))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/walks/active").header("Authorization", "Bearer " + stranger))
                .andExpect(status().isNoContent());
        active().andExpect(jsonPath("$.status").value("ACTIVE"));
    }

    @Test
    void invalidInputIsRejected() throws Exception {
        walk("{\"clientRequestId\":\"" + UUID.randomUUID() + "\"}").andExpect(status().isBadRequest());
        walk("{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"durationMinutes\":2}").andExpect(status().isBadRequest());
        walk("{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"durationMinutes\":300}").andExpect(status().isBadRequest());
        walk("{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"durationMinutes\":20,\"destinationLatitude\":19}")
                .andExpect(status().isBadRequest());
        active().andExpect(status().isNoContent());
        String id = startedId(20);
        extend(id, 0).andExpect(status().isBadRequest());
        extend(id, 120).andExpect(status().isBadRequest());
    }

    // ---------- Helpers ----------

    private ResultActions start(UUID requestId, int minutes) throws Exception {
        return walk("{\"clientRequestId\":\"%s\",\"durationMinutes\":%d,\"destinationLatitude\":19.027,\"destinationLongitude\":72.838}"
                .formatted(requestId, minutes));
    }

    private String startedId(int minutes) throws Exception {
        return json(start(UUID.randomUUID(), minutes).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
    }

    private ResultActions walk(String json) throws Exception {
        return mockMvc.perform(post("/api/v1/walks").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private ResultActions walkAction(String id, String action) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .post("/api/v1/walks/" + id + action).header("Authorization", "Bearer " + token));
    }

    private ResultActions extend(String id, int minutes) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .post("/api/v1/walks/" + id + "/extend").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"minutes\":" + minutes + "}"));
    }

    private ResultActions location(String id, double lat, double lon) throws Exception {
        return mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .post("/api/v1/walks/" + id + "/location").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"latitude\":%s,\"longitude\":%s,\"accuracyMeters\":15}".formatted(lat, lon)));
    }

    private ResultActions active() throws Exception {
        return mockMvc.perform(get("/api/v1/walks/active").header("Authorization", "Bearer " + token));
    }

    private ResultActions sosActive() throws Exception {
        return mockMvc.perform(get("/api/v1/sos/active").header("Authorization", "Bearer " + token));
    }
}
