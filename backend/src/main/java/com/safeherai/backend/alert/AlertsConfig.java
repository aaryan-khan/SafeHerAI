package com.safeherai.backend.alert;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Chooses how SOS alerts are delivered, from ALERTS_MODE in .env.
 * In this version "dry_run" is the ONLY mode: any other value stops the backend from starting,
 * so real alerts can never be switched on by accident.
 */
@Configuration
public class AlertsConfig {

    public static final String DRY_RUN = "dry_run";

    @Bean
    AlertSender alertSender(@Value("${safeherai.alerts.mode:dry_run}") String mode) {
        return create(mode);
    }

    static AlertSender create(String mode) {
        if (DRY_RUN.equals(mode)) {
            return new DryRunAlertSender();
        }
        throw new IllegalStateException("ALERTS_MODE=" + mode + " is not supported. This version only has "
                + "ALERTS_MODE=dry_run; sending real alerts needs a separate, approved setup.");
    }
}
