package com.safeherai.backend.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.safeherai.backend.common.ApiException;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/**
 * The OpenRouteService client, tested against a fake HTTP server (no network, no real key).
 * The JSON below follows the shape of ORS's documented GeoJSON answer, trimmed to what we read.
 */
class OrsRoutingProviderTest {

    private static final String KEY = "test-key-not-real";
    private static final RoutingProvider.LonLat START = new RoutingProvider.LonLat(72.8400, 19.0200);
    private static final RoutingProvider.LonLat END = new RoutingProvider.LonLat(72.8450, 19.0280);

    private MockRestServiceServer server;
    private OrsRoutingProvider provider;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://ors.example");
        server = MockRestServiceServer.bindTo(builder).build();
        provider = new OrsRoutingProvider(settings(KEY), builder.build());
    }

    private static RoutingProperties.Ors settings(String key) {
        return new RoutingProperties.Ors(key, "https://ors.example", Duration.ofSeconds(5), Duration.ofSeconds(15));
    }

    @Test
    void readsRoutesFromTheGeoJsonAnswer() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("Authorization", KEY))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                // ORS wants [longitude, latitude]
                .andExpect(jsonPath("$.coordinates[0][0]").value(72.84))
                .andExpect(jsonPath("$.coordinates[0][1]").value(19.02))
                .andExpect(jsonPath("$.coordinates[1][1]").value(19.028))
                .andExpect(jsonPath("$.alternative_routes.target_count").value(3))
                .andRespond(withSuccess("""
                        {"type":"FeatureCollection","bbox":[72.84,19.02,72.846,19.028],
                         "features":[
                          {"type":"Feature","bbox":[72.84,19.02,72.845,19.028],
                           "properties":{"segments":[{"distance":1010.2,"duration":727.3}],
                                         "summary":{"distance":1010.2,"duration":727.3},"way_points":[0,2]},
                           "geometry":{"type":"LineString","coordinates":[[72.84,19.02],[72.842,19.024],[72.845,19.028]]}},
                          {"type":"Feature",
                           "properties":{"summary":{"distance":1250.0,"duration":900.0}},
                           "geometry":{"type":"LineString","coordinates":[[72.84,19.02],[72.846,19.023],[72.845,19.028]]}}
                         ],
                         "metadata":{"attribution":"openrouteservice.org | OpenStreetMap contributors","service":"routing"}}
                        """, MediaType.parseMediaType("application/geo+json")));

        List<RoutingProvider.Route> routes = provider.routes(TravelMode.WALK, START, END, 3);

        assertThat(routes).hasSize(2);
        assertThat(routes.get(0).distanceMeters()).isEqualTo(1010.2);
        assertThat(routes.get(0).durationSeconds()).isEqualTo(727.3);
        assertThat(routes.get(0).line()).hasSize(3);
        assertThat(routes.get(0).line().get(1)).isEqualTo(new RoutingProvider.LonLat(72.842, 19.024));
        assertThat(routes.get(1).distanceMeters()).isEqualTo(1250.0);
        server.verify();
    }

    private static final String ONE_ROUTE = """
            {"type":"FeatureCollection","features":[
              {"type":"Feature","properties":{"summary":{"distance":5200.0,"duration":610.0}},
               "geometry":{"type":"LineString","coordinates":[[72.84,19.02],[72.845,19.028]]}}]}
            """;

    @Test
    void asksForDrivingAndCyclingRoutesWithTheRightProfile() {
        server.expect(requestTo("https://ors.example/v2/directions/driving-car/geojson"))
                .andExpect(jsonPath("$.alternative_routes.target_count").value(3))
                .andRespond(withSuccess(ONE_ROUTE, MediaType.APPLICATION_JSON));
        assertThat(provider.routes(TravelMode.CAR, START, END, 3).get(0).durationSeconds()).isEqualTo(610.0);
        server.verify();

        server.reset();
        server.expect(requestTo("https://ors.example/v2/directions/cycling-regular/geojson"))
                .andRespond(withSuccess(ONE_ROUTE, MediaType.APPLICATION_JSON));
        assertThat(provider.routes(TravelMode.CYCLE, START, END, 3)).hasSize(1);
        server.verify();
    }

    @Test
    void asksForNoAlternativesWhenOneRouteIsWanted() {
        server.expect(requestTo("https://ors.example/v2/directions/driving-car/geojson"))
                .andExpect(jsonPath("$.alternative_routes").doesNotExist())
                .andExpect(jsonPath("$.instructions").value(false))
                .andRespond(withSuccess(ONE_ROUTE, MediaType.APPLICATION_JSON));
        assertThat(provider.routes(TravelMode.CAR, START, END, 1)).hasSize(1);
        server.verify();
    }

    @Test
    void neverCallsTheServiceForBusMetroOrTrain() {
        assertThatThrownBy(() -> provider.routes(TravelMode.TRANSIT, START, END, 3))
                .isInstanceOf(IllegalArgumentException.class);
        server.verify(); // no request was made
    }

    @Test
    void errorMessagesNameTheWayOfTravelling() {
        server.expect(requestTo("https://ors.example/v2/directions/driving-car/geojson"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":2009,\"message\":\"Route could not be found\"}}"));
        assertThatThrownBy(() -> provider.routes(TravelMode.CAR, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getTitle()).isEqualTo("No driving route"));
    }

    @Test
    void aTripTooLongForTheServiceBecomesAFriendlyMessage() {
        server.expect(requestTo("https://ors.example/v2/directions/driving-car/geojson"))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":{\"code\":2004,\"message\":\"Request parameters exceed the server configuration limits. 72.84 19.02\"}}"));
        assertThatThrownBy(() -> provider.routes(TravelMode.CAR, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
                    assertThat(e.getMessage()).contains("too long").doesNotContain("72.84");
                });
    }

    @Test
    void noRoadNearAPointBecomesAFriendlyMessage() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andRespond(withStatus(HttpStatus.NOT_FOUND).contentType(MediaType.APPLICATION_JSON).body("""
                        {"error":{"code":2010,"message":"Could not find routable point within a radius of 350.0 meters of specified coordinate 1: 72.8450000 19.0280000."},
                         "info":{"engine":{"version":"9.0.0"}}}
                        """));

        assertThatThrownBy(() -> provider.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.UNPROCESSABLE_CONTENT);
                    assertThat(e.getTitle()).isEqualTo("No walking route");
                    // ORS's own message contains the coordinates: it must not reach the user.
                    assertThat(e.getMessage()).doesNotContain("19.028");
                });
    }

    @Test
    void quotaReachedSaysBusy() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));

        assertThatThrownBy(() -> provider.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                    assertThat(e.getTitle()).isEqualTo("Route service busy");
                });
    }

    @Test
    void wrongKeyIsNotExplainedToTheUser() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andRespond(withStatus(HttpStatus.FORBIDDEN).contentType(MediaType.APPLICATION_JSON)
                        .body("{\"error\":\"Access to this API has been disallowed\"}"));

        assertThatThrownBy(() -> provider.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                    assertThat(e.getTitle()).isEqualTo("Route service unavailable");
                    assertThat(e.getMessage()).doesNotContainIgnoringCase("key");
                });
    }

    @Test
    void timeoutSaysUnavailable() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andRespond(withException(new SocketTimeoutException("read timed out")));

        assertThatThrownBy(() -> provider.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.getTitle()).isEqualTo("Route service unavailable"));
    }

    @Test
    void brokenAnswerSaysUnavailable() {
        server.expect(requestTo("https://ors.example/v2/directions/foot-walking/geojson"))
                .andRespond(withSuccess("this is not json", MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> provider.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.getTitle()).isEqualTo("Route service unavailable"));
    }

    @Test
    void withoutAKeyNothingIsSent() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://ors.example");
        MockRestServiceServer noCalls = MockRestServiceServer.bindTo(builder).build();
        OrsRoutingProvider unconfigured = new OrsRoutingProvider(settings(""), builder.build());

        assertThatThrownBy(() -> unconfigured.routes(TravelMode.WALK, START, END, 3))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                    assertThat(e.getTitle()).isEqualTo("Routes not set up");
                });
        noCalls.verify(); // no request was made
    }

    @Test
    void wktIsBuiltFromNumbersInGeoJsonOrder() {
        assertThat(RouteReportRepository.toWkt(List.of(START, END)))
                .isEqualTo("LINESTRING(72.8400000 19.0200000, 72.8450000 19.0280000)");
    }
}
