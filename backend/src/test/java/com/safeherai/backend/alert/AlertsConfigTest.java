package com.safeherai.backend.alert;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Real alerts must be impossible to switch on by accident in this version. */
class AlertsConfigTest {

    @Test
    void dryRunSendsNothing() {
        AlertSender sender = AlertsConfig.create("dry_run");
        assertThat(sender.isDryRun()).isTrue();
        assertThat(sender.send(new AlertMessage("Asha", "+919876543210", "test"))).isEqualTo(AlertStatus.NOT_SENT_DRY_RUN);
    }

    @ParameterizedTest
    @ValueSource(strings = {"live", "sms", "DRY_RUN", "", "dry-run"})
    void anyOtherModeStopsTheBackendFromStarting(String mode) {
        assertThatThrownBy(() -> AlertsConfig.create(mode))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("only has ALERTS_MODE=dry_run");
    }

    @Test
    void messagesNeverPrintTheirContents() {
        assertThat(new AlertMessage("Asha", "+919876543210", "secret").toString())
                .doesNotContain("Asha").doesNotContain("9876543210").doesNotContain("secret");
    }
}
