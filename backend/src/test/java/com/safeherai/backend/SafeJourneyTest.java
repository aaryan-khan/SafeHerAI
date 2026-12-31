package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.safeherai.backend.walk.WalkService;
import java.time.Duration;
import java.time.Instant;
import java.util.StringJoiner;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** Safe Journey (Milestone 14): travel modes, the chosen route and a cab's vehicle number. */
class SafeJourneyTest extends IntegrationTest {

    private static final String ROUTE = """
            "route":{"line":[[72.84,19.02],[72.8421234567,19.024],[72.838,19.027]],"distanceMeters":5200,"durationSeconds":660}""";
    private static final String DESTINATION = "\"destinationLatitude\":19.027,\"destinationLongitude\":72.838";

    @Autowired
    WalkService walkService;

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        token = json(register(uniqueEmail()), "$.accessToken");
    }

    @Test
    void aCabJourneyKeepsItsRouteAndVehicleNumberWhileTravelling() throws Exception {
        String body = journey("\"mode\":\"CAR\"," + DESTINATION + "," + ROUTE + ",\"vehicleNumber\":\"  mh 01   ab 1234 \"")
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.mode").value("CAR"))
                .andExpect(jsonPath("$.vehicleNumber").value("MH 01 AB 1234"))
                .andExpect(jsonPath("$.route.distanceMeters").value(5200.0))
                .andExpect(jsonPath("$.route.durationSeconds").value(660.0))
                .andExpect(jsonPath("$.route.line.length()").value(3))
                .andExpect(jsonPath("$.route.line[0][0]").value(72.84))
                .andExpect(jsonPath("$.route.line[0][1]").value(19.02))
                // Stored to 6 decimals (about 10 cm).
                .andExpect(jsonPath("$.route.line[1][0]").value(72.842123))
                .andReturn().getResponse().getContentAsString();
        // The app can pick the journey up again after a restart, route included.
        active().andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(json(body, "$.id")))
                .andExpect(jsonPath("$.route.line.length()").value(3))
                .andExpect(jsonPath("$.vehicleNumber").value("MH 01 AB 1234"));
    }

    @Test
    void olderAppVersionsStillStartAPlainWalk() throws Exception {
        journey(DESTINATION).andExpect(status().isCreated())
                .andExpect(jsonPath("$.mode").value("WALK"))
                .andExpect(jsonPath("$.route").doesNotExist())
                .andExpect(jsonPath("$.vehicleNumber").doesNotExist());
    }

    @Test
    void busMetroAndTrainJourneysAreATimerWithoutARoute() throws Exception {
        journey("\"mode\":\"TRANSIT\"," + DESTINATION).andExpect(status().isCreated())
                .andExpect(jsonPath("$.mode").value("TRANSIT"))
                .andExpect(jsonPath("$.route").doesNotExist());
    }

    @Test
    void arrivingRemovesTheRouteAndVehicleNumber() throws Exception {
        String id = json(journey("\"mode\":\"CAR\"," + DESTINATION + "," + ROUTE + ",\"vehicleNumber\":\"MH01AB1234\"")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        action(id, "/arrive").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARRIVED"))
                .andExpect(jsonPath("$.mode").value("CAR"))
                .andExpect(jsonPath("$.route").doesNotExist())
                .andExpect(jsonPath("$.vehicleNumber").doesNotExist());
        Integer kept = jdbc.queryForObject(
                "SELECT count(*) FROM safe_walks WHERE id = ?::uuid AND (route IS NOT NULL OR vehicle_number IS NOT NULL)",
                Integer.class, id);
        assertThat(kept).isZero();
    }

    @Test
    void cancellingAlsoRemovesThem() throws Exception {
        String id = json(journey("\"mode\":\"CYCLE\"," + DESTINATION + "," + ROUTE)
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        action(id, "/cancel").andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"))
                .andExpect(jsonPath("$.route").doesNotExist());
    }

    @Test
    void anOverdueCabJourneyStartsADryRunSosAndKeepsTheVehicleNumber() throws Exception {
        String id = json(journey("\"mode\":\"CAR\"," + DESTINATION + "," + ROUTE + ",\"vehicleNumber\":\"MH01AB1234\"")
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        assertThat(walkService.escalateOverdue(Instant.now().plus(Duration.ofMinutes(31)))).contains(UUID.fromString(id));
        mockMvc.perform(get("/api/v1/sos/active").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.testMode").value(true));
        active().andExpect(status().isNoContent());
        // Kept after an SOS, because it may matter to whoever helps.
        String vehicle = jdbc.queryForObject("SELECT vehicle_number FROM safe_walks WHERE id = ?::uuid", String.class, id);
        assertThat(vehicle).isEqualTo("MH01AB1234");
    }

    @Test
    void invalidJourneysAreRefused() throws Exception {
        // A route needs a destination.
        journey("\"mode\":\"WALK\"," + ROUTE).andExpect(status().isBadRequest());
        // Bus, metro and train have no route.
        journey("\"mode\":\"TRANSIT\"," + DESTINATION + "," + ROUTE).andExpect(status().isBadRequest());
        // Vehicle numbers are for cab, auto and car journeys only, and only letters, digits, spaces and hyphens.
        journey("\"mode\":\"WALK\"," + DESTINATION + ",\"vehicleNumber\":\"MH01AB1234\"").andExpect(status().isBadRequest());
        journey("\"mode\":\"CAR\"," + DESTINATION + ",\"vehicleNumber\":\"MH01<script>\"").andExpect(status().isBadRequest());
        journey("\"mode\":\"CAR\"," + DESTINATION + ",\"vehicleNumber\":\"" + "A".repeat(21) + "\"").andExpect(status().isBadRequest());
        // Unknown mode, broken points, too many points, negative numbers.
        journey("\"mode\":\"PLANE\"," + DESTINATION).andExpect(status().isBadRequest());
        journey(DESTINATION + ",\"route\":{\"line\":[[72.84,19.02],[72.84]],\"distanceMeters\":10,\"durationSeconds\":10}")
                .andExpect(status().isBadRequest());
        journey(DESTINATION + ",\"route\":{\"line\":[[72.84,19.02],[200,19.02]],\"distanceMeters\":10,\"durationSeconds\":10}")
                .andExpect(status().isBadRequest());
        journey(DESTINATION + ",\"route\":{\"line\":" + line(1001) + ",\"distanceMeters\":10,\"durationSeconds\":10}")
                .andExpect(status().isBadRequest());
        journey(DESTINATION + ",\"route\":{\"line\":[[72.84,19.02],[72.85,19.03]],\"distanceMeters\":-1,\"durationSeconds\":10}")
                .andExpect(status().isBadRequest());
        active().andExpect(status().isNoContent());
        // The largest allowed route is fine.
        journey(DESTINATION + ",\"route\":{\"line\":" + line(1000) + ",\"distanceMeters\":10,\"durationSeconds\":10}")
                .andExpect(status().isCreated());
    }

    @Test
    void positionUpdatesArePerAccountLimited() throws Exception {
        String id = json(journey(DESTINATION).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString(), "$.id");
        for (int i = 0; i < 10; i++) {
            location(id).andExpect(status().isOk());
        }
        location(id).andExpect(status().isTooManyRequests());
    }

    // ---------- Helpers ----------

    private static String line(int points) {
        StringJoiner joiner = new StringJoiner(",", "[", "]");
        for (int i = 0; i < points; i++) {
            joiner.add("[%s,%s]".formatted(72.84 + i * 0.00001, 19.02 + i * 0.00001));
        }
        return joiner.toString();
    }

    private ResultActions journey(String fields) throws Exception {
        return mockMvc.perform(post("/api/v1/walks").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"clientRequestId\":\"%s\",\"durationMinutes\":20,%s}".formatted(UUID.randomUUID(), fields)));
    }

    private ResultActions action(String id, String action) throws Exception {
        return mockMvc.perform(post("/api/v1/walks/" + id + action).header("Authorization", "Bearer " + token));
    }

    private ResultActions location(String id) throws Exception {
        return mockMvc.perform(post("/api/v1/walks/" + id + "/location").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content("{\"latitude\":19.02,\"longitude\":72.84,\"accuracyMeters\":15}"));
    }

    private ResultActions active() throws Exception {
        return mockMvc.perform(get("/api/v1/walks/active").header("Authorization", "Bearer " + token));
    }
}
