package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** "Delete my account" (Milestone 11): needs the password, removes personal data, keeps reports anonymised. */
class AccountDeletionTest extends IntegrationTest {

    @Test
    void deletingRemovesPersonalDataAndAnonymisesReports() throws Exception {
        String email = uniqueEmail();
        String body = register(email);
        String token = json(body, "$.accessToken");
        String refresh = json(body, "$.refreshToken");
        UUID userId = UUID.fromString(json(body, "$.user.id"));

        authed(post("/api/v1/contacts"), token, "{\"name\":\"Test Contact\",\"phone\":\"9876543210\"}")
                .andExpect(status().isCreated());
        String reportId = json(authed(post("/api/v1/incidents"), token, """
                {"category":"POOR_LIGHTING","description":"Streetlights out on this lane","latitude":19.07,"longitude":72.87,"occurredAt":"%s"}
                """.formatted(Instant.now().minus(1, ChronoUnit.HOURS))).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");
        String sosId = json(authed(post("/api/v1/sos"), token, "{\"clientRequestId\":\"" + UUID.randomUUID() + "\"}")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        authed(post("/api/v1/sos/" + sosId + "/resolve"), token, "{}").andExpect(status().isOk());

        delete(token, PASSWORD).andExpect(status().isNoContent());

        assertThat(count("SELECT count(*) FROM users WHERE id = ?", userId)).isZero();
        assertThat(count("SELECT count(*) FROM trusted_contacts WHERE owner_id = ?", userId)).isZero();
        assertThat(count("SELECT count(*) FROM sos_events WHERE user_id = ?", userId)).isZero();
        assertThat(count("SELECT count(*) FROM refresh_tokens WHERE user_id = ?", userId)).isZero();
        // The report stays (the map stays accurate) but nothing links it to the person any more.
        assertThat(jdbc.queryForObject("SELECT reported_by FROM incidents WHERE id = ?", UUID.class, UUID.fromString(reportId)))
                .isNull();

        // Its text still waits for a moderator, so it must stay in the review queue without a sender.
        String moderatorEmail = uniqueEmail();
        register(moderatorEmail);
        jdbc.update("UPDATE users SET role = 'MODERATOR' WHERE email = ?", moderatorEmail);
        String moderator = json(login(moderatorEmail), "$.accessToken");
        mockMvc.perform(get("/api/v1/moderation/incidents").header("Authorization", "Bearer " + moderator))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[?(@.id == '" + reportId + "')].description").value("Streetlights out on this lane"));

        // Locked out at once: the access token, the refresh token and the password all stop working.
        mockMvc.perform(get("/api/v1/contacts").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/auth/refresh").with(uniqueIp()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"refreshToken\":\"" + refresh + "\"}")).andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/auth/login").with(uniqueIp()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}")).andExpect(status().isUnauthorized());
    }

    @Test
    void demoReportsNeverReachTheModeratorsQueue() throws Exception {
        UUID demo = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO incidents (id, category, description, location, occurred_at, is_demo)
                VALUES (?, 'OTHER', 'Made-up demo text', ST_SetSRID(ST_MakePoint(72.8, 19.0), 4326), now(), true)
                """, demo);
        String moderatorEmail = uniqueEmail();
        register(moderatorEmail);
        jdbc.update("UPDATE users SET role = 'MODERATOR' WHERE email = ?", moderatorEmail);
        String body = mockMvc.perform(get("/api/v1/moderation/incidents")
                        .header("Authorization", "Bearer " + json(login(moderatorEmail), "$.accessToken")))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain(demo.toString());
    }

    @Test
    void wrongPasswordDeletesNothingAndDoesNotLookLikeAnExpiredSession() throws Exception {
        String body = register(uniqueEmail());
        String token = json(body, "$.accessToken");
        delete(token, "not-my-password").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Wrong password"));
        assertThat(count("SELECT count(*) FROM users WHERE id = ?", UUID.fromString(json(body, "$.user.id")))).isOne();
    }

    @Test
    void neverDeletesDuringAnActiveSosOrSafeWalk() throws Exception {
        String token = json(register(uniqueEmail()), "$.accessToken");
        authed(post("/api/v1/sos"), token, "{\"clientRequestId\":\"" + UUID.randomUUID() + "\"}").andExpect(status().isCreated());
        delete(token, PASSWORD).andExpect(status().isConflict()).andExpect(jsonPath("$.title").value("SOS is active"));

        String walker = json(register(uniqueEmail()), "$.accessToken");
        authed(post("/api/v1/walks"), walker, "{\"clientRequestId\":\"" + UUID.randomUUID() + "\",\"durationMinutes\":20}")
                .andExpect(status().isCreated());
        delete(walker, PASSWORD).andExpect(status().isConflict()).andExpect(jsonPath("$.title").value("Safe Walk is active"));
    }

    @Test
    void needsLoginAndAPassword() throws Exception {
        mockMvc.perform(post("/api/v1/users/me/delete").with(uniqueIp()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\":\"x\"}")).andExpect(status().isUnauthorized());
        String token = json(register(uniqueEmail()), "$.accessToken");
        delete(token, "").andExpect(status().isBadRequest());
    }

    @Test
    void passwordGuessingIsRateLimited() throws Exception {
        String token = json(register(uniqueEmail()), "$.accessToken");
        // Same network address for every try. The test login limit is 5 per minute.
        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/v1/users/me/delete").with(r -> { r.setRemoteAddr("10.99.0.1"); return r; })
                    .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"password\":\"guess-" + i + "\"}")).andExpect(status().isBadRequest());
        }
        mockMvc.perform(post("/api/v1/users/me/delete").with(r -> { r.setRemoteAddr("10.99.0.1"); return r; })
                .header("Authorization", "Bearer " + token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\":\"guess-6\"}")).andExpect(status().isTooManyRequests());
    }

    private ResultActions delete(String token, String password) throws Exception {
        return mockMvc.perform(post("/api/v1/users/me/delete").with(uniqueIp()).header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"password\":\"" + password + "\"}"));
    }

    private ResultActions authed(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request,
            String token, String json) throws Exception {
        return mockMvc.perform(request.header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private int count(String sql, UUID id) {
        return jdbc.queryForObject(sql, Integer.class, id);
    }
}
