package com.safeherai.backend.walk;

import java.time.Clock;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * Checks for overdue Safe Walks every `safeherai.walks.check-every` (30 seconds by default).
 * Switched off in automated tests, which call WalkService.escalateOverdue() directly with a chosen time.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "safeherai.walks", name = "escalation-enabled", havingValue = "true")
public class WalkEscalationScheduler {

    private static final Logger log = LoggerFactory.getLogger(WalkEscalationScheduler.class);

    private final WalkService walks;
    private final Clock clock;

    public WalkEscalationScheduler(WalkService walks, Clock clock) {
        this.walks = walks;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${safeherai.walks.check-every}", initialDelayString = "${safeherai.walks.check-every}")
    public void checkOverdueWalks() {
        try {
            walks.escalateOverdue(clock.instant());
        } catch (RuntimeException e) {
            // Never let one failure stop future checks. The next run tries again.
            log.error("Checking overdue Safe Walks failed; will retry on the next run", e);
        }
    }
}
