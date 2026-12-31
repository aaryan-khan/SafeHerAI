package com.safeherai.backend.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.safeherai.backend.common.ApiException;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.List;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/**
 * The Photon client, tested against a fake HTTP server (no network, no real key).
 * The JSON follows the shape of Photon's documented GeoJSON answer, and the first two features
 * are what the real service returned for "andheri station" when checked from the server.
 */
class PhotonPlaceSearchProviderTest {

    private static final String KEY = "test-key-not-real";
    private static final PlaceSearchProvider.Near NEAR = new PlaceSearchProvider.Near(19.07, 72.87);

    private MockRestServiceServer server;
    private PhotonPlaceSearchProvider provider;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://photon.example/photon/v1");
        server = MockRestServiceServer.bindTo(builder).build();
        provider = new PhotonPlaceSearchProvider(settings(KEY), builder.build());
    }

    private static PlacesProperties settings(String key) {
        return new PlacesProperties(key, "https://photon.example/photon/v1", Duration.ofSeconds(5),
                Duration.ofSeconds(8), 5, new PlacesProperties.PerAccount(60, Duration.ofMinutes(10)));
    }

    private static final String ANSWER = """
            {"type":"FeatureCollection","features":[
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.8480199,19.120534]},
               "properties":{"name":"Andheri Station Road","city":"Mumbai","state":"Maharashtra","country":"India",
                 "countrycode":"IN","osm_key":"highway","osm_value":"secondary"}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.846081,19.1197053]},
               "properties":{"name":"Andheri Station (W)","district":"Andheri West","city":"Mumbai","state":"Maharashtra",
                 "countrycode":"IN","osm_key":"highway","osm_value":"bus_stop","extra":{"ref":"X"}}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.85,19.12]},
               "properties":{"name":"Andheri Station Road","city":"Mumbai","state":"Maharashtra","countrycode":"IN",
                 "osm_value":"secondary"}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[90.4,23.8]},
               "properties":{"name":"Andheri","city":"Dhaka","countrycode":"BD","osm_value":"village"}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.9]},
               "properties":{"name":"Broken point","countrycode":"IN"}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.86,19.13]},
               "properties":{"street":"Veera Desai Road","city":"Mumbai","countrycode":"IN","osm_value":"house"}},
              {"type":"Feature","geometry":{"type":"Point","coordinates":[72.87,19.14]},
               "properties":{"countrycode":"IN"}}
            ]}""";

    @Test
    void asksPhotonWithTheKeyIndiaFilterAndMapPoint() {
        server.expect(requestTo(Matchers.startsWith("https://photon.example/photon/v1/api?")))
                .andExpect(method(HttpMethod.GET))
                .andExpect(header("Authorization", KEY))
                .andExpect(queryParam("q", "andheri%20station"))
                .andExpect(queryParam("limit", "5"))
                .andExpect(queryParam("lang", "en"))
                .andExpect(queryParam("countrycode", "IN"))
                .andExpect(queryParam("lat", "19.07"))
                .andExpect(queryParam("lon", "72.87"))
                .andRespond(withSuccess(ANSWER, MediaType.APPLICATION_JSON));

        List<Place> places = provider.search("andheri station", NEAR, 5);

        server.verify();
        assertThat(places).extracting(Place::name)
                // The duplicate road, the place in Bangladesh, the broken point and the nameless one are left out.
                .containsExactly("Andheri Station Road", "Andheri Station (W)", "Veera Desai Road");
        Place station = places.get(1);
        assertThat(station.detail()).isEqualTo("Andheri West, Mumbai, Maharashtra");
        assertThat(station.latitude()).isEqualTo(19.1197053); // [lon, lat] turned the right way round
        assertThat(station.longitude()).isEqualTo(72.846081);
        assertThat(station.kind()).isEqualTo("bus_stop");
        // A place with no name uses its street, without repeating it in the detail.
        assertThat(places.get(2).detail()).isEqualTo("Mumbai");
    }

    @Test
    void leavesOutTheMapPointWhenThereIsNone() {
        server.expect(requestTo(Matchers.not(Matchers.containsString("lat="))))
                .andRespond(withSuccess("{\"features\":[]}", MediaType.APPLICATION_JSON));
        assertThat(provider.search("andheri", null, 5)).isEmpty();
        server.verify();
    }

    @Test
    void encodesSpecialCharactersInTheSearchText() {
        server.expect(queryParam("q", "a%26b%3Dc%20%23d"))
                .andRespond(withSuccess("{\"features\":[]}", MediaType.APPLICATION_JSON));
        provider.search("a&b=c #d", null, 5);
        server.verify();
    }

    @Test
    void returnsNoMoreThanTheLimit() {
        server.expect(requestTo(Matchers.containsString("limit=1")))
                .andRespond(withSuccess(ANSWER, MediaType.APPLICATION_JSON));
        assertThat(provider.search("andheri station", NEAR, 1)).hasSize(1);
    }

    @Test
    void copesWithAnEmptyOrOddAnswer() {
        server.expect(requestTo(Matchers.anything())).andRespond(withSuccess("{}", MediaType.APPLICATION_JSON));
        assertThat(provider.search("andheri", null, 5)).isEmpty();
    }

    @Test
    void isSwitchedOffWithoutAKey() {
        PhotonPlaceSearchProvider off = new PhotonPlaceSearchProvider(settings(""), RestClient.create());
        assertThatThrownBy(() -> off.search("andheri", null, 5))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("isn't set up");
    }

    @Test
    void aRefusedKeyOrUsedUpQuotaBecomesAFriendlyMessage() {
        for (HttpStatus refused : new HttpStatus[] {HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN}) {
            server.reset();
            server.expect(requestTo(Matchers.anything())).andRespond(withStatus(refused));
            assertThatThrownBy(() -> provider.search("andheri", null, 5))
                    .isInstanceOfSatisfying(ApiException.class, e -> {
                        assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
                        assertThat(e.getMessage()).doesNotContain(KEY);
                    })
                    .hasMessageContaining("move the map by hand");
        }
    }

    @Test
    void aBusyServiceSaysTryAgainSoon() {
        server.expect(requestTo(Matchers.anything())).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS));
        assertThatThrownBy(() -> provider.search("andheri", null, 5))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("try again in a minute");
    }

    @Test
    void timeoutsAndServerErrorsBecomeAFriendlyMessage() {
        server.expect(requestTo(Matchers.anything())).andRespond(withException(new SocketTimeoutException("slow")));
        assertThatThrownBy(() -> provider.search("andheri", null, 5))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("isn't working right now");
        server.reset();
        server.expect(requestTo(Matchers.anything())).andRespond(withStatus(HttpStatus.BAD_GATEWAY));
        assertThatThrownBy(() -> provider.search("andheri", null, 5))
                .isInstanceOf(ApiException.class)
                .hasMessageContaining("isn't working right now");
    }
}
