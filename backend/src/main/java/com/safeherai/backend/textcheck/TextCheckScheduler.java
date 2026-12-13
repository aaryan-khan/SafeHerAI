package com.safeherai.backend.textcheck;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;

/**
 * Every `safeherai.ai.check-every` (15 seconds by default), sends saved reports without hints to the
 * AI service. Switched off in automated tests, which call TextCheckService.checkPending() directly.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "safeherai.ai", name = "check-enabled", havingValue = "true")
public class TextCheckScheduler {

    private static final Logger log = LoggerFactory.getLogger(TextCheckScheduler.class);

    private final TextCheckService service;

    public TextCheckScheduler(TextCheckService service) {
        this.service = service;
    }

    @Scheduled(fixedDelayString = "${safeherai.ai.check-every}", initialDelayString = "${safeherai.ai.check-every}")
    public void checkPendingReports() {
        try {
            service.checkPending();
        } catch (RuntimeException e) {
            log.warn("Checking report texts failed ({}); will retry on the next run", e.getClass().getSimpleName());
        }
    }
}
