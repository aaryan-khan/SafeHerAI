package com.safeherai.backend.place;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.safeherai.backend.common.ApiException;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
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
 * Place search with Photon (https://github.com/komoot/photon), hosted by HeiGIT, using OpenStreetMap data.
 * Checked against the real service from the server: the key goes in the Authorization header,
 * countrycode=IN works, and the free plan allows 3,000 searches a day for the whole server.
 *
 * Privacy: HeiGIT receives what the user typed and, if given, the middle of their map. We never log or
 * store either here. The key stays on the server and is never sent to the app.
 */
@Component
public class PhotonPlaceSearchProvider implements PlaceSearchProvider {

    private static final Logger log = LoggerFactory.getLogger(PhotonPlaceSearchProvider.class);
    static final String COUNTRY = "IN";

    private final PlacesProperties settings;
    private final RestClient http;

    @Autowired
    public PhotonPlaceSearchProvider(PlacesProperties settings) {
        this(settings, RestClient.builder()
                .baseUrl(settings.baseUrl())
                .requestFactory(requestFactory(settings))
                .build());
    }

    /** Used by tests to plug in a fake HTTP server. */
    PhotonPlaceSearchProvider(PlacesProperties settings, RestClient http) {
        this.settings = settings;
        this.http = http;
    }

    private static JdkClientHttpRequestFactory requestFactory(PlacesProperties settings) {
        HttpClient client = HttpClient.newBuilder().connectTimeout(settings.connectTimeout()).build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(settings.readTimeout());
        return factory;
    }

    // ----- The parts of Photon's GeoJSON answer we use. Unknown fields are ignored. -----

    @JsonIgnoreProperties(ignoreUnknown = true)
    record PhotonResponse(List<Feature> features) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Feature(Geometry geometry, Properties properties) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Geometry(List<Double> coordinates) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Properties(String name, String street, String locality, String district, String city,
            String county, String state, String countrycode, @JsonProperty("osm_value") String osmValue) {
    }

    @Override
    public List<Place> search(String text, Near near, int limit) {
        if (!settings.configured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Search not set up",
                    "Place search isn't set up on this server yet.");
        }
        PhotonResponse response;
        try {
            response = http.get()
                    .uri(b -> {
                        b.path("/api")
                                .queryParam("q", text)
                                .queryParam("limit", limit)
                                .queryParam("lang", "en")
                                .queryParam("countrycode", COUNTRY);
                        if (near != null) {
                            b.queryParam("lat", near.latitude()).queryParam("lon", near.longitude());
                        }
                        return b.build();
                    })
                    .header("Authorization", settings.apiKey())
                    .accept(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(PhotonResponse.class);
        } catch (RestClientResponseException e) {
            throw translate(e);
        } catch (ResourceAccessException e) {
            // Timeout or no connection. Log the kind of problem only, never the search text or the key.
            log.warn("Place search unreachable: {}", e.getClass().getSimpleName());
            throw unavailable();
        } catch (RestClientException e) {
            log.warn("Place search answer could not be read: {}", e.getClass().getSimpleName());
            throw unavailable();
        }
        return toPlaces(response, limit);
    }

    static List<Place> toPlaces(PhotonResponse response, int limit) {
        List<Place> places = new ArrayList<>();
        if (response == null || response.features() == null) {
            return places;
        }
        Set<String> seen = new LinkedHashSet<>();
        for (Feature f : response.features()) {
            if (places.size() == limit) break;
            if (f == null || f.properties() == null || f.geometry() == null) continue;
            Properties p = f.properties();
            List<Double> c = f.geometry().coordinates();
            // Photon gives [longitude, latitude]. Keep only usable points inside India.
            if (c == null || c.size() < 2 || c.get(0) == null || c.get(1) == null) continue;
            if (!COUNTRY.equalsIgnoreCase(p.countrycode())) continue;
            String name = clean(p.name()) != null ? clean(p.name()) : clean(p.street());
            if (name == null) continue;
            String detail = detail(name, p);
            // The same name and area twice (e.g. a road split into pieces) is shown once.
            if (!seen.add((name + "|" + detail).toLowerCase(Locale.ROOT))) continue;
            places.add(new Place(name, detail, c.get(1), c.get(0), clean(p.osmValue())));
        }
        return places;
    }

    /** "Andheri West, Mumbai, Maharashtra": the area parts, without repeating the name. */
    private static String detail(String name, Properties p) {
        Set<String> parts = new LinkedHashSet<>();
        for (String part : new String[] {p.street(), p.locality(), p.district(), p.city(), p.county(), p.state()}) {
            String v = clean(part);
            if (v != null && !v.equalsIgnoreCase(name)) parts.add(v);
            if (parts.size() == 3) break;
        }
        return String.join(", ", parts);
    }

    private static String clean(String s) {
        if (s == null) return null;
        String t = s.strip();
        return t.isEmpty() ? null : t;
    }

    private ApiException translate(RestClientResponseException e) {
        int status = e.getStatusCode().value();
        if (status == 429) {
            log.warn("Place search rate limit reached (HTTP 429)");
            return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Search busy",
                    "Place search is busy right now. Please try again in a minute.");
        }
        if (status == 401 || status == 403) {
            // A wrong key, or the shared daily quota is used up. Tell the server log, not the user.
            log.error("Place search refused (HTTP {}): check ORS_API_KEY, or the daily quota may be used up.", status);
            return unavailable();
        }
        log.warn("Place search error: HTTP {}", status);
        return unavailable();
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Search unavailable",
                "Place search isn't working right now. You can still move the map by hand.");
    }

    @Override
    public String attribution() {
        return "Search by HeiGIT (Photon) · Map data © OpenStreetMap contributors";
    }
}
