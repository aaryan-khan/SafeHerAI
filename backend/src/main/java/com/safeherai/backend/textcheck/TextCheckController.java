package com.safeherai.backend.textcheck;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * POST /api/v1/text-check: hints while someone types a report description.
 * The text is passed to our own internal AI service only. It is not stored or logged.
 */
@RestController
@RequestMapping("/api/v1/text-check")
public class TextCheckController {

    private final TextCheckService service;

    public TextCheckController(TextCheckService service) {
        this.service = service;
    }

    public record TextCheckRequest(@NotBlank @Size(max = 500) String text) {
    }

    @PostMapping
    public TextCheckService.LiveResult check(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody TextCheckRequest request) {
        return service.liveCheck(UUID.fromString(jwt.getSubject()), request.text());
    }
}
