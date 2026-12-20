package com.safeherai.backend.security;

import java.time.Duration;
import java.util.List;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Token settings from application.yml (prefix "safeherai.security.jwt").
 *
 * @param secret          HMAC signing key. Comes from JWT_SECRET in .env. At least 32 characters, at least 10
 *                        different characters, and no placeholder words such as "changeme".
 * @param issuer          written into every token and checked on every request
 * @param accessTokenTtl  how long an access token is valid (short)
 * @param refreshTokenTtl how long a refresh token is valid (longer; rotated on every use)
 */
@ConfigurationProperties(prefix = "safeherai.security.jwt")
public record JwtProperties(String secret, String issuer, Duration accessTokenTtl, Duration refreshTokenTtl) {

    public JwtProperties {
        if (secret == null || secret.isBlank() || secret.startsWith("${")) {
            throw new IllegalStateException("JWT_SECRET is not set. Add it to your .env file (see .env.example).");
        }
        if (secret.length() < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters long.");
        }
        String lower = secret.toLowerCase(Locale.ROOT);
        for (String placeholder : PLACEHOLDERS) {
            if (lower.contains(placeholder)) {
                throw new IllegalStateException("JWT_SECRET looks like a placeholder. Generate one with: openssl rand -base64 48");
            }
        }
        if (secret.chars().distinct().count() < 10) {
            throw new IllegalStateException("JWT_SECRET is too simple. Generate one with: openssl rand -base64 48");
        }
    }

    /** Words that show a secret was copied from an example instead of generated. */
    private static final List<String> PLACEHOLDERS =
            List.of("changeme", "change-me", "change_me", "your-secret", "your_secret", "example", "placeholder");
}
