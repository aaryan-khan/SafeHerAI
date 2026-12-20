package com.safeherai.backend.security;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import org.junit.jupiter.api.Test;

class JwtPropertiesTest {

    private static JwtProperties with(String secret) {
        return new JwtProperties(secret, "safeherai-backend", Duration.ofMinutes(15), Duration.ofDays(14));
    }

    @Test
    void acceptsAGeneratedSecret() {
        assertThatCode(() -> with("q8Zr1pV7xKc2Lm9Tb4Ws6Hn0Yd3Fg5Je+Ua/Io8Rt1Pv")).doesNotThrowAnyException();
    }

    @Test
    void rejectsMissingShortPlaceholderAndSimpleSecrets() {
        assertThatThrownBy(() -> with(null)).hasMessageContaining("not set");
        assertThatThrownBy(() -> with("${JWT_SECRET}")).hasMessageContaining("not set");
        assertThatThrownBy(() -> with("short-secret")).hasMessageContaining("32 characters");
        assertThatThrownBy(() -> with("changeme-changeme-changeme-changeme-123")).hasMessageContaining("placeholder");
        assertThatThrownBy(() -> with("this-is-an-EXAMPLE-secret-for-the-docs-1234")).hasMessageContaining("placeholder");
        assertThatThrownBy(() -> with("abababababababababababababababab12")).hasMessageContaining("too simple");
    }
}
