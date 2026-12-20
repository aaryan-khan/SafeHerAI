package com.safeherai.backend.config;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class ProductionSafetyCheckTest {

    @Test
    void demoDataIsRefusedOnARealServer() {
        assertThatThrownBy(() -> ProductionSafetyCheck.check(true, "http://127.0.0.1:8000"))
                .hasMessageContaining("INCLUDE_DEMO_DATA");
    }

    @Test
    void theAiServiceMustNotBeReachedOverPlainHttpAcrossTheInternet() {
        assertThatThrownBy(() -> ProductionSafetyCheck.check(false, "http://203.0.113.5:8000"))
                .hasMessageContaining("AI_SERVICE_URL");
        assertThatCode(() -> ProductionSafetyCheck.check(false, "http://127.0.0.1:8000")).doesNotThrowAnyException();
        assertThatCode(() -> ProductionSafetyCheck.check(false, "http://ai-service:8000")).doesNotThrowAnyException();
        assertThatCode(() -> ProductionSafetyCheck.check(false, "https://ai.internal.example")).doesNotThrowAnyException();
        assertThatCode(() -> ProductionSafetyCheck.check(false, "")).doesNotThrowAnyException();
    }
}
