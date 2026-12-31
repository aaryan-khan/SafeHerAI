package com.safeherai.backend.route;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Compare walking, driving or cycling routes between two points. Logged-in users only (SecurityConfig denies by default).
 * POST, not GET, so the start and end points don't end up in web server or proxy access logs.
 */
@RestController
@RequestMapping("/api/v1/routes")
public class RouteController {

    private final RouteComparisonService service;

    public RouteController(RouteComparisonService service) {
        this.service = service;
    }

    @PostMapping("/compare")
    public RouteComparison compare(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CompareRoutesRequest request) {
        return service.compare(UUID.fromString(jwt.getSubject()), request);
    }
}
