package com.safeherai.backend;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

/** Milestone 11: security headers, no CORS, and disabled or deleted accounts locked out at once. */
class SecurityHardeningTest extends IntegrationTest {

    @Test
    void responsesCarrySecurityHeaders() throws Exception {
        String token = json(register(uniqueEmail()), "$.accessToken");
        for (var request : new org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder[] {
                get("/actuator/health"), get("/api/v1/users/me").header("Authorization", "Bearer " + token)}) {
            mockMvc.perform(request)
                    .andExpect(header().string("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"))
                    .andExpect(header().string("X-Frame-Options", "DENY"))
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andExpect(header().string("Referrer-Policy", "no-referrer"));
        }
    }

    @Test
    void otherWebsitesAreNotAllowedToCallTheApi() throws Exception {
        String token = json(register(uniqueEmail()), "$.accessToken");
        mockMvc.perform(options("/api/v1/users/me").header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "GET"))
                .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
        mockMvc.perform(get("/api/v1/users/me").header("Origin", "https://evil.example")
                        .header("Authorization", "Bearer " + token))
                .andExpect(header().doesNotExist("Access-Control-Allow-Origin"));
    }

    @Test
    void aDisabledAccountIsLockedOutBeforeItsTokenExpires() throws Exception {
        String email = uniqueEmail();
        String token = json(register(email), "$.accessToken");
        mockMvc.perform(get("/api/v1/contacts").header("Authorization", "Bearer " + token)).andExpect(status().isOk());

        jdbc.update("UPDATE users SET enabled = false WHERE email = ?", email);
        // Contacts never looked the user up before Milestone 11: this endpoint proves the new filter works.
        mockMvc.perform(get("/api/v1/contacts").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/sos/active").header("Authorization", "Bearer " + token))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void publicEndpointsStillWorkWithoutAnAccount() throws Exception {
        mockMvc.perform(get("/actuator/health")).andExpect(status().isOk());
    }
}
