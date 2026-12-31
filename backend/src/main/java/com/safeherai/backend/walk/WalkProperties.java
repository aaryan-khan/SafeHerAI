package com.safeherai.backend.walk;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Safe Walk settings.
 * graceMinutes: how long after the expected arrival the server waits before starting an SOS.
 * maxTotalMinutes: a walk can be extended, but never beyond this in total.
 * checkEvery: how often the server looks for overdue walks.
 * locationUpdates: how many position updates one account may send per period (the app sends about one a minute).
 */
@ConfigurationProperties(prefix = "safeherai.walks")
public record WalkProperties(int graceMinutes, int maxTotalMinutes, Duration checkEvery, boolean escalationEnabled,
        PerAccount locationUpdates) {

    public record PerAccount(int capacity, Duration period) {
    }
}
