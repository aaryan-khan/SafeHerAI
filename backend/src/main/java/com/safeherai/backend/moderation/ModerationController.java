package com.safeherai.backend.moderation;

import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.incident.IncidentRepository;
import com.safeherai.backend.incident.ModerateIncidentRequest;
import com.safeherai.backend.incident.OwnIncidentResponse;
import com.safeherai.backend.textcheck.TextCheck;
import com.safeherai.backend.textcheck.TextCheckRepository;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Moderator tools. Access is enforced in SecurityConfig: /api/v1/moderation/** needs ROLE_MODERATOR or ROLE_ADMIN.
 * The moderator role can only be granted directly in the database.
 */
@RestController
@RequestMapping("/api/v1/moderation/incidents")
public class ModerationController {

    private final IncidentRepository incidents;
    private final TextCheckRepository textChecks;

    public ModerationController(IncidentRepository incidents, TextCheckRepository textChecks) {
        this.incidents = incidents;
        this.textChecks = textChecks;
    }

    public record ReviewQueue(List<ModerationItem> items) {
    }

    /** Oldest first: reports still unverified, or with text nobody has approved yet, with any AI hints. */
    @GetMapping
    public ReviewQueue queue() {
        List<OwnIncidentResponse> reports = incidents.findNeedingReview(100);
        Map<java.util.UUID, TextCheck> hints = textChecks.findAll(reports.stream().map(OwnIncidentResponse::id).toList());
        return new ReviewQueue(reports.stream().map(r -> ModerationItem.of(r, hints.get(r.id()))).toList());
    }

    @PatchMapping("/{id}")
    @Transactional
    public OwnIncidentResponse moderate(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestBody ModerateIncidentRequest request) {
        if (!incidents.moderate(id, UUID.fromString(jwt.getSubject()), request)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Not found", "This report doesn't exist.");
        }
        return incidents.findOwn(id).orElseThrow();
    }
}
