package com.safeherai.backend.alert;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** Test mode: records that an alert WOULD have been sent, and sends nothing. */
public class DryRunAlertSender implements AlertSender {

    private static final Logger log = LoggerFactory.getLogger(DryRunAlertSender.class);

    @Override
    public AlertStatus send(AlertMessage message) {
        // No name, number or text in the log: only the fact that test mode skipped one alert.
        log.info("SOS alert NOT sent: ALERTS_MODE=dry_run");
        return AlertStatus.NOT_SENT_DRY_RUN;
    }

    @Override
    public boolean isDryRun() {
        return true;
    }
}
