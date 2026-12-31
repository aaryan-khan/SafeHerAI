package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.safeherai.backend.route.TravelMode;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * Comparing walking routes (Milestone 7). Uses FakeRoutingProvider, never the real OpenRouteService.
 * The fake gives three routes between start and end: straight, a detour east and a longer detour west.
 * Every test uses its own spot far from real places, so tests never count each other's reports.
 */
class RouteComparisonTest extends IntegrationTest {

    private static final AtomicInteger SPOT = new AtomicInteger();
    private static final double METRES_PER_DEGREE_LAT = 111_000;

    private String token;
    private double startLat;
    private double lon;
    /** About 1.1 km north of the start. */
    private double endLat;

    @BeforeEach
    void setUp() throws Exception {
        token = json(register(uniqueEmail()), "$.accessToken");
        startLat = -35.0;                         // southern Atlantic: nothing real is here
        lon = 0.0 + SPOT.incrementAndGet() * 0.5; // spots 50 km apart
        endLat = startLat + 0.01;
    }

    // ---------- Access and input ----------

    @Test
    void comparingRequiresLogin() throws Exception {
        mockMvc.perform(post("/api/v1/routes/compare").with(uniqueIp())
                        .contentType(MediaType.APPLICATION_JSON).content(body(startLat, lon, endLat, lon)))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void invalidInputIsRejected() throws Exception {
        compare(body(95, lon, endLat, lon)).andExpect(status().isBadRequest());
        compare(body(startLat, 200, endLat, lon)).andExpect(status().isBadRequest());
        compare("{\"start\":{\"latitude\":-35,\"longitude\":1}}").andExpect(status().isBadRequest());
        compare("{}").andExpect(status().isBadRequest());
    }

    @Test
    void startAndEndMustBeAReasonableWalkApart() throws Exception {
        // About 20 m apart
        compare(body(startLat, lon, startLat + 0.0002, lon)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Too close"));
        // About 11 km apart
        compare(body(startLat, lon, startLat + 0.1, lon)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Too far"))
                .andExpect(jsonPath("$.detail").value("Pick a destination within 10 km to compare walking routes."));
    }

    // ---------- Ways of travelling (Safe Journey) ----------

    private String bodyWithMode(double endLatitude, String mode) {
        return "{\"start\":{\"latitude\":%s,\"longitude\":%s},\"end\":{\"latitude\":%s,\"longitude\":%s},\"mode\":\"%s\"}"
                .formatted(startLat, lon, endLatitude, lon, mode);
    }

    @Test
    void walkingIsTheDefaultForOlderAppVersions() throws Exception {
        compare().andExpect(status().isOk()).andExpect(jsonPath("$.mode").value("WALK"));
        assertThat(FakeRoutingProvider.lastMode).isEqualTo(TravelMode.WALK);
    }

    @Test
    void drivingAndCyclingUseTheirOwnRoutesAndLongerLimits() throws Exception {
        // About 11 km: too far to walk, fine by car or cycle.
        String car = compare(bodyWithMode(startLat + 0.1, "CAR")).andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("CAR"))
                .andExpect(jsonPath("$.routes.length()").value(3))
                .andReturn().getResponse().getContentAsString();
        assertThat(FakeRoutingProvider.lastMode).isEqualTo(TravelMode.CAR);
        String cycle = compare(bodyWithMode(startLat + 0.1, "CYCLE")).andExpect(status().isOk())
                .andExpect(jsonPath("$.mode").value("CYCLE"))
                .andReturn().getResponse().getContentAsString();
        assertThat(FakeRoutingProvider.lastMode).isEqualTo(TravelMode.CYCLE);
        // Same route, different estimated time for each mode.
        assertThat(Double.parseDouble(json(car, "$.routes[0].durationSeconds")))
                .isLessThan(Double.parseDouble(json(cycle, "$.routes[0].durationSeconds")));

        // About 33 km: too far to cycle; about 89 km: too far to drive.
        compare(bodyWithMode(startLat + 0.3, "CYCLE")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Pick a destination within 30 km to compare cycling routes."));
        compare(bodyWithMode(startLat + 0.8, "CAR")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("Pick a destination within 80 km to compare driving routes."));
    }

    @Test
    void longTripsGetOneRouteBecauseAlternativesArentOffered() throws Exception {
        // About 55 km by car.
        compare(bodyWithMode(startLat + 0.5, "CAR")).andExpect(status().isOk())
                .andExpect(jsonPath("$.routes.length()").value(1));
        assertThat(FakeRoutingProvider.lastMaxRoutes).isEqualTo(1);
    }

    @Test
    void busMetroAndTrainHaveNoRoutes() throws Exception {
        compare(bodyWithMode(endLat, "TRANSIT")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("SafeHerAI can't plan bus, metro or train routes. Start a Safe Journey with a timer instead."));
        compare(bodyWithMode(endLat, "PLANE")).andExpect(status().isBadRequest());
    }

    // ---------- Routes ----------

    @Test
    void routesAreOrderedByDistanceAndNumbered() throws Exception {
        compare().andExpect(status().isOk())
                .andExpect(jsonPath("$.routes.length()").value(3))
                .andExpect(jsonPath("$.routes[0].number").value(1))
                .andExpect(jsonPath("$.routes[2].number").value(3))
                // The fake returns west, straight, east. Shortest first means straight, east, west.
                .andExpect(jsonPath("$.routes[0].line.length()").value(2))
                .andExpect(jsonPath("$.routes[1].line[1][0]").value(lon + 0.004))
                .andExpect(jsonPath("$.routes[2].line[1][0]").value(lon - 0.008))
                .andExpect(jsonPath("$.routes[0].line[0][0]").value(lon))
                .andExpect(jsonPath("$.routes[0].line[0][1]").value(startLat))
                .andExpect(jsonPath("$.corridorMeters").value(50))
                .andExpect(jsonPath("$.windowDays").value(90))
                .andExpect(jsonPath("$.attribution").value("Fake routes for tests"));

        String body = compare().andReturn().getResponse().getContentAsString();
        double first = Double.parseDouble(json(body, "$.routes[0].distanceMeters"));
        double second = Double.parseDouble(json(body, "$.routes[1].distanceMeters"));
        double third = Double.parseDouble(json(body, "$.routes[2].distanceMeters"));
        assertThat(first).isLessThan(second);
        assertThat(second).isLessThan(third);
    }

    @Test
    void noRouteIsRecommendedOrScored() throws Exception {
        String body = compare().andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContainPattern("(?i)\"[a-z]*(safe|score|recommend|best)[a-z]*\"\\s*:");
    }

    // ---------- Counting reports near each route ----------

    @Test
    void countsReportsWithin50MetresOfEachRoute() throws Exception {
        double midLat = (startLat + endLat) / 2;
        // 20 m east of the straight route's middle: counts for "straight" only.
        insert(midLat, lon + metresEast(20, midLat), "HARASSMENT", false, daysAgo(2));
        // 120 m east of the straight route: too far from every route.
        insert(midLat, lon + metresEast(120, midLat), "STALKING", false, daysAgo(2));
        // On the west detour's corner: counts for "west" only.
        insert(midLat, lon - 0.008, "POOR_LIGHTING", false, daysAgo(2));

        compare().andExpect(status().isOk())
                // straight
                .andExpect(jsonPath("$.routes[0].reports.total").value(1))
                .andExpect(jsonPath("$.routes[0].reports.byCategory.HARASSMENT").value(1))
                .andExpect(jsonPath("$.routes[0].reports.byCategory.STALKING").value(0))
                .andExpect(jsonPath("$.routes[0].reports.dataLevel").value("LIMITED"))
                // east
                .andExpect(jsonPath("$.routes[1].reports.total").value(0))
                .andExpect(jsonPath("$.routes[1].reports.dataLevel").value("NONE"))
                // west
                .andExpect(jsonPath("$.routes[2].reports.total").value(1))
                .andExpect(jsonPath("$.routes[2].reports.byCategory.POOR_LIGHTING").value(1));
    }

    @Test
    void sameVisibilityRulesAsTheMap() throws Exception {
        double midLat = (startLat + endLat) / 2;
        UUID verified = insert(midLat, lon, "HARASSMENT", false, daysAgo(1));
        jdbc.update("UPDATE incidents SET verification_status = 'VERIFIED' WHERE id = ?", verified);
        insert(midLat, lon, "HARASSMENT", false, daysAgo(1));
        UUID hidden = insert(midLat, lon, "HARASSMENT", false, daysAgo(1));
        jdbc.update("UPDATE incidents SET moderation_status = 'HIDDEN' WHERE id = ?", hidden);
        UUID deleted = insert(midLat, lon, "HARASSMENT", false, daysAgo(1));
        jdbc.update("UPDATE incidents SET deleted_at = now() WHERE id = ?", deleted);
        insert(midLat, lon, "HARASSMENT", false, daysAgo(120)); // older than 90 days

        compare().andExpect(jsonPath("$.routes[0].reports.total").value(2))
                .andExpect(jsonPath("$.routes[0].reports.verified").value(1))
                .andExpect(jsonPath("$.routes[0].reports.includesDemo").value(false))
                .andExpect(jsonPath("$.includesDemo").value(false));
    }

    @Test
    void demoReportsAreLabelled() throws Exception {
        insert((startLat + endLat) / 2, lon, "OTHER", true, daysAgo(1));

        compare().andExpect(jsonPath("$.routes[0].reports.includesDemo").value(true))
                .andExpect(jsonPath("$.routes[1].reports.includesDemo").value(false))
                .andExpect(jsonPath("$.includesDemo").value(true));
    }

    @Test
    void reportDetailsAreNeverIncluded() throws Exception {
        UUID id = insert((startLat + endLat) / 2, lon, "OTHER", false, daysAgo(1));
        jdbc.update("UPDATE incidents SET description = 'secret words', description_approved = TRUE WHERE id = ?", id);

        String body = compare().andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain(id.toString()).doesNotContain("secret words");
    }

    // ---------- Limits and failures ----------

    @Test
    void tooManyComparisonsFromOneAccountAreBlocked() throws Exception {
        // The test profile allows 3 per minute per account.
        for (int i = 0; i < 3; i++) compare().andExpect(status().isOk());
        compare().andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.title").value("Too many route requests"));

        // A different account is not affected.
        token = json(register(uniqueEmail()), "$.accessToken");
        compare().andExpect(status().isOk());
    }

    @Test
    void routeServiceProblemsGiveClearMessages() throws Exception {
        compare(body(FakeRoutingProvider.NO_ROUTE_LAT, lon, FakeRoutingProvider.NO_ROUTE_LAT + 0.01, lon))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.title").value("No walking route"));
        compare(body(FakeRoutingProvider.BUSY_LAT, lon, FakeRoutingProvider.BUSY_LAT + 0.01, lon))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.title").value("Route service busy"));
    }

    // ---------- Helpers ----------

    private ResultActions compare() throws Exception {
        return compare(body(startLat, lon, endLat, lon));
    }

    private ResultActions compare(String json) throws Exception {
        return mockMvc.perform(post("/api/v1/routes/compare").with(uniqueIp())
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String body(double startLat, double startLon, double endLat, double endLon) {
        return String.format(Locale.ROOT,
                "{\"start\":{\"latitude\":%s,\"longitude\":%s},\"end\":{\"latitude\":%s,\"longitude\":%s}}",
                startLat, startLon, endLat, endLon);
    }

    private static double metresEast(double metres, double atLat) {
        return metres / (METRES_PER_DEGREE_LAT * Math.cos(Math.toRadians(atLat)));
    }

    private UUID insert(double lat, double lon, String category, boolean demo, Instant occurredAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO incidents (id, category, location, occurred_at, is_demo)
                VALUES (?, ?, ST_SetSRID(ST_MakePoint(?, ?), 4326), ?, ?)
                """, id, category, lon, lat, Timestamp.from(occurredAt), demo);
        return id;
    }

    private static Instant daysAgo(int days) {
        return Instant.now().minus(days, ChronoUnit.DAYS);
    }
}
