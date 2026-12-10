package com.safeherai.backend.walk;

import jakarta.validation.Valid;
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

/** The logged-in user's own Safe Walks. */
@RestController
@RequestMapping("/api/v1/walks")
public class WalkController {

    private final WalkService service;

    public WalkController(WalkService service) {
        this.service = service;
    }

    /** 201 with a new walk, or 200 with the one already active (or already made by this request). */
    @PostMapping
    public ResponseEntity<WalkResponse> start(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody StartWalkRequest request) {
        WalkService.Started started = service.start(user(jwt), request);
        return ResponseEntity.status(started.created() ? HttpStatus.CREATED : HttpStatus.OK).body(started.walk());
    }

    /** The active walk, or 204 No Content if there is none. */
    @GetMapping("/active")
    public ResponseEntity<WalkResponse> active(@AuthenticationPrincipal Jwt jwt) {
        return service.active(user(jwt)).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PostMapping("/{id}/location")
    public WalkResponse location(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody WalkLocationRequest request) {
        return service.updateLocation(user(jwt), id, request);
    }

    @PostMapping("/{id}/extend")
    public WalkResponse extend(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody ExtendWalkRequest request) {
        return service.extend(user(jwt), id, request);
    }

    @PostMapping("/{id}/arrive")
    public WalkResponse arrive(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.arrive(user(jwt), id);
    }

    @PostMapping("/{id}/cancel")
    public WalkResponse cancel(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.cancel(user(jwt), id);
    }

    private static UUID user(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
