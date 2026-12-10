package com.safeherai.backend.sos;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** The logged-in user's own SOS events. Logged-in users only (SecurityConfig denies by default). */
@RestController
@RequestMapping("/api/v1/sos")
public class SosController {

    private final SosService service;

    public SosController(SosService service) {
        this.service = service;
    }

    public record SosHistory(List<SosEventResponse> items) {
    }

    /** 201 with a new event, or 200 with the one that was already active (or already made by this request). */
    @PostMapping
    public ResponseEntity<SosEventResponse> start(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody StartSosRequest request) {
        SosService.Started started = service.start(user(jwt), request);
        return ResponseEntity.status(started.created() ? HttpStatus.CREATED : HttpStatus.OK).body(started.event());
    }

    /** The active SOS, or 204 No Content if there is none. */
    @GetMapping("/active")
    public ResponseEntity<SosEventResponse> active(@AuthenticationPrincipal Jwt jwt) {
        return service.active(user(jwt)).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** "I'm safe": ends the SOS. Doing it twice is fine. */
    @PostMapping("/{id}/resolve")
    public SosEventResponse resolve(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.resolve(user(jwt), id);
    }

    @GetMapping("/history")
    public SosHistory history(@AuthenticationPrincipal Jwt jwt) {
        return new SosHistory(service.history(user(jwt)));
    }

    private static UUID user(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
