package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** POST /api/v1/places/search, with the fake provider (no network). */
@ExtendWith(OutputCaptureExtension.class)
class PlaceSearchTest extends IntegrationTest {

    private ResultActions search(String token, String body) throws Exception {
        return mockMvc.perform(post("/api/v1/places/search")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    private String newUserToken() throws Exception {
        String email = uniqueEmail();
        register(email);
        return json(login(email), "$.accessToken");
    }

    @Test
    void returnsPlacesAndTheCreditLine() throws Exception {
        String token = newUserToken();
        search(token, """
                {"query":"  andheri   station ","near":{"latitude":19.07,"longitude":72.87}}""")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.places.length()").value(2))
                .andExpect(jsonPath("$.places[0].name").value("Andheri Station (W)"))
                .andExpect(jsonPath("$.places[0].detail").value("Andheri West, Mumbai, Maharashtra"))
                .andExpect(jsonPath("$.places[0].latitude").value(19.1197))
                .andExpect(jsonPath("$.places[0].longitude").value(72.8461))
                .andExpect(jsonPath("$.places[0].kind").value("bus_stop"))
                .andExpect(jsonPath("$.attribution").value("Fake search for tests"));
        // Extra spaces are removed before searching, and the map's middle is passed on.
        assertThat(FakePlaceSearchProvider.lastText).isEqualTo("andheri station");
        assertThat(FakePlaceSearchProvider.lastNear.latitude()).isEqualTo(19.07);
        assertThat(FakePlaceSearchProvider.lastNear.longitude()).isEqualTo(72.87);
        assertThat(FakePlaceSearchProvider.lastLimit).isEqualTo(5);
    }

    @Test
    void worksWithoutAMapPoint() throws Exception {
        search(newUserToken(), """
                {"query":"Connaught Place"}""")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.places.length()").value(2));
        assertThat(FakePlaceSearchProvider.lastNear).isNull();
    }

    @Test
    void needsLogin() throws Exception {
        mockMvc.perform(post("/api/v1/places/search")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"query":"andheri"}"""))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void refusesSearchesThatAreTooShortTooLongOrInvalid() throws Exception {
        String token = newUserToken();
        search(token, """
                {"query":"ab"}""")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Type at least 3 letters to search."));
        // Spaces don't count towards the 3 letters.
        search(token, """
                {"query":"  a    b  "}""")
                .andExpect(status().isBadRequest());
        search(token, """
                {"query":"   "}""")
                .andExpect(status().isBadRequest());
        search(token, "{\"query\":\"" + "x".repeat(101) + "\"}")
                .andExpect(status().isBadRequest());
        search(token, """
                {"query":"andheri","near":{"latitude":91,"longitude":72.87}}""")
                .andExpect(status().isBadRequest());
        search(token, """
                {"query":"andheri","near":{"latitude":19.07}}""")
                .andExpect(status().isBadRequest());
    }

    @Test
    void limitsSearchesPerAccount() throws Exception {
        // The test settings allow 3 searches per hour per account.
        String token = newUserToken();
        for (int i = 0; i < 3; i++) {
            search(token, """
                    {"query":"andheri"}""").andExpect(status().isOk());
        }
        search(token, """
                {"query":"andheri"}""")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.detail").value(containsString("wait a few minutes")));
        // Another account isn't affected.
        search(newUserToken(), """
                {"query":"andheri"}""").andExpect(status().isOk());
    }

    @Test
    void shortSearchesDontUseUpTheAllowance() throws Exception {
        String token = newUserToken();
        for (int i = 0; i < 5; i++) {
            search(token, """
                    {"query":"ab"}""").andExpect(status().isBadRequest());
        }
        search(token, """
                {"query":"andheri"}""").andExpect(status().isOk());
    }

    @Test
    void explainsWhenTheServiceIsDown() throws Exception {
        search(newUserToken(), "{\"query\":\"" + FakePlaceSearchProvider.BUSY_TEXT + "\"}")
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.detail").value("Place search isn't working right now. You can still move the map by hand."));
    }

    @Test
    void neverWritesTheSearchTextToTheLogs(CapturedOutput output) throws Exception {
        String token = newUserToken();
        search(token, """
                {"query":"Very Private Street 42"}""").andExpect(status().isOk());
        search(token, """
                {"query":"Zq"}""").andExpect(status().isBadRequest());
        search(token, """
                {"query":"busy search"}""").andExpect(status().isServiceUnavailable());
        assertThat(output.getAll()).doesNotContain("Very Private Street").doesNotContain("Zq\"")
                .doesNotContain("busy search");
    }
}
