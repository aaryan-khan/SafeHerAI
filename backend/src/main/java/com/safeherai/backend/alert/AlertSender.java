package com.safeherai.backend.alert;

/**
 * Sends one SOS alert. The rest of the backend only knows this interface, so a real
 * SMS provider can be added later (with approval and India's DLT registration) without other changes.
 */
public interface AlertSender {

    AlertStatus send(AlertMessage message);

    /** True when nothing is ever really sent (test mode). The app says so to the user. */
    boolean isDryRun();
}
