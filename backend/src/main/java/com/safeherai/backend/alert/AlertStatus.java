package com.safeherai.backend.alert;

/** What really happened to one alert. The app shows this as-is: it never says "sent" unless it was. */
public enum AlertStatus {
    /** Test mode (ALERTS_MODE=dry_run): recorded, but nothing was sent to anyone. */
    NOT_SENT_DRY_RUN,
    /** The provider confirmed it accepted the message. (No provider exists yet.) */
    SENT,
    /** The provider refused it or couldn't be reached. */
    FAILED
}
