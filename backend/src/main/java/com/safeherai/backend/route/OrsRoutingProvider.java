package com.safeherai.backend.route;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.safeherai.backend.common.ApiException;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * Walking, driving and cycling routes from OpenRouteService (https://openrouteservice.org), which uses OpenStreetMap data.
 *
 * Privacy: ORS receives the start and end points of each request (that is how routing works).
 * We never log or store them here. The API key stays on the server and is never sent to the app.
 */
@Component
public class OrsRoutingProvider implements RoutingProvider {

    private static final Logger log = LoggerFactory.getLogger(OrsRoutingProvider.class);

    /** ORS's own error code for "no road or path near one of the points". */
    private static final int ORS_NO_ROUTABLE_POINT = 2010;
    /** ORS's own error code for "no route found between the points". */
    private static final int ORS_ROUTE_NOT_FOUND = 2009;
    /** The trip is longer than openrouteservice allows (for example alternatives over 100 km). */
    private static final int ORS_LIMITS_EXCEEDED = 2004;

    private final RoutingProperties.Ors settings;
    private final RestClient http;

    @Autowired
    public OrsRoutingProvider(RoutingProperties props) {
        this(props.ors(), RestClient.builder()
                .baseUrl(props.ors().baseUrl())
                .requestFactory(requestFactory(props.ors()))
                .build());
    }

    /** Used by tests to plug in a fake HTTP server. */
    OrsRoutingProvider(RoutingProperties.Ors settings, RestClient http) {
        this.settings = settings;
        this.http = http;
    }

    private static JdkClientHttpRequestFactory requestFactory(RoutingProperties.Ors settings) {
        HttpClient client = HttpClient.newBuilder().connectTimeout(settings.connectTimeout()).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(settings.readTimeout());
        return factory;
    }

    // ----- The parts of the ORS GeoJSON answer we use. Unknown fields are ignored. -----

    @JsonIgnoreProperties(ignoreUnknown = true)
    record OrsResponse(List<Feature> features) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Feature(Geometry geometry, Properties properties) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Geometry(List<List<Double>> coordinates) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Properties(Summary summary) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Summary(Double distance, Double duration) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record OrsError(ErrorBody error) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record ErrorBody(Integer code) {
    }

    @Override
    public List<Route> routes(TravelMode mode, LonLat start, LonLat end, int maxRoutes) {
        if (!mode.hasRoutes()) {
            throw new IllegalArgumentException("No routes for " + mode);
        }
        if (!settings.configured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Routes not set up",
                    "Route comparison isn't set up on this server yet.");
        }
        Map<String, Object> body = new java.util.LinkedHashMap<>();
        body.put("coordinates", List.of(List.of(start.lon(), start.lat()), List.of(end.lon(), end.lat())));
        if (maxRoutes > 1) {
            // openrouteservice only offers alternatives for shorter trips; the service asks for 1 route otherwise.
            body.put("alternative_routes", Map.of("target_count", maxRoutes, "share_factor", 0.6, "weight_factor", 1.4));
        }
        body.put("instructions", false);
        OrsResponse response;
        try {
            response = http.post()
                    .uri("/v2/directions/{profile}/geojson", mode.orsProfile())
                    .header("Authorization", settings.apiKey())
                    .contentType(MediaType.APPLICATION_JSON)
                    .accept(MediaType.parseMediaType("application/geo+json"), MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(OrsResponse.class);
        } catch (RestClientResponseException e) {
            throw translate(e, mode);
        } catch (ResourceAccessException e) {
            // Timeout or no connection. Log the kind of problem only, never coordinates or the key.
            log.warn("OpenRouteService unreachable: {}", e.getClass().getSimpleName());
            throw unavailable();
        } catch (RestClientException e) {
            log.warn("OpenRouteService answer could not be read: {}", e.getClass().getSimpleName());
            throw unavailable();
        }
        return toRoutes(response, maxRoutes);
    }

    private static List<Route> toRoutes(OrsResponse response, int maxRoutes) {
        List<Route> routes = new ArrayList<>();
        if (response == null || response.features() == null) {
            return routes;
        }
        for (Feature f : response.features()) {
            if (routes.size() == maxRoutes) break;
            if (f == null || f.geometry() == null || f.geometry().coordinates() == null
                    || f.geometry().coordinates().size() < 2) {
                continue;
            }
            List<LonLat> line = new ArrayList<>();
            for (List<Double> c : f.geometry().coordinates()) {
                if (c != null && c.size() >= 2 && c.get(0) != null && c.get(1) != null) {
                    line.add(new LonLat(c.get(0), c.get(1)));
                }
            }
            if (line.size() < 2) continue;
            Summary s = f.properties() == null ? null : f.properties().summary();
            double distance = s == null || s.distance() == null ? 0 : s.distance();
            double duration = s == null || s.duration() == null ? 0 : s.duration();
            routes.add(new Route(List.copyOf(line), distance, duration));
        }
        return routes;
    }

    private ApiException translate(RestClientResponseException e, TravelMode mode) {
        int status = e.getStatusCode().value();
        Integer code = null;
        try {
            OrsError err = e.getResponseBodyAs(OrsError.class);
            code = err == null || err.error() == null ? null : err.error().code();
        } catch (RuntimeException ignored) {
            // Body wasn't the usual ORS error JSON; the status code is enough.
        }
        if (code != null && (code == ORS_NO_ROUTABLE_POINT || code == ORS_ROUTE_NOT_FOUND)) {
            return new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "No %s route".formatted(mode.word()),
                    "No %s route was found. Move the pins closer to a road or path and try again.".formatted(mode.word()));
        }
        if (code != null && code == ORS_LIMITS_EXCEEDED) {
            return new ApiException(HttpStatus.BAD_REQUEST, "Too far",
                    "That trip is too long for the route service. Pick a closer destination.");
        }
        if (status == 429) {
            log.warn("OpenRouteService quota or rate limit reached (HTTP 429)");
            return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Route service busy",
                    "The route service is busy right now. Please try again in a few minutes.");
        }
        if (status == 401 || status == 403) {
            // Almost always a wrong or missing key. Tell the server log, not the user.
            log.error("OpenRouteService rejected the API key (HTTP {}). Check ORS_API_KEY in .env.", status);
            return unavailable();
        }
        log.warn("OpenRouteService error: HTTP {}, ORS code {}", status, code);
        return unavailable();
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Route service unavailable",
                "Routes can't be calculated right now. Please try again later.");
    }

    @Override
    public String attribution() {
        return "Routes © openrouteservice.org by HeiGIT · Map data © OpenStreetMap contributors";
    }
}
