package com.safeherai.backend.place;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Search for a place by name. Logged-in users only (SecurityConfig denies by default).
 * POST, not GET, so what people search for never ends up in web server or proxy access logs.
 */
@RestController
@RequestMapping("/api/v1/places")
public class PlaceController {

    private final PlaceSearchService service;

    public PlaceController(PlaceSearchService service) {
        this.service = service;
    }

    @PostMapping("/search")
    public PlaceSearchResponse search(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PlaceSearchRequest request) {
        return service.search(UUID.fromString(jwt.getSubject()), request);
    }
}
