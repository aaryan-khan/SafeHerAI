package com.safeherai.backend;

import com.safeherai.backend.textcheck.TextAnalysis;
import com.safeherai.backend.textcheck.TextAnalyzer;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;

/**
 * Replaces the AI service in tests, so tests and CI never need it running.
 * Predictable answers: "98765" in the text = PHONE, "MH 02" = VEHICLE, "follow" = STALKING (0.8).
 * Tests can switch it "down" and count how often it was asked.
 */
public class FakeTextAnalyzer implements TextAnalyzer {

    public static final AtomicInteger CALLS = new AtomicInteger();
    private static volatile boolean down;

    public static void reset() {
        CALLS.set(0);
        down = false;
    }

    public static void setDown(boolean isDown) {
        down = isDown;
    }

    @TestConfiguration(proxyBeanMethods = false)
    public static class Config {
        @Bean
        @Primary
        TextAnalyzer fakeTextAnalyzer() {
            return new FakeTextAnalyzer();
        }
    }

    @Override
    public Optional<TextAnalysis> analyze(String text) {
        CALLS.incrementAndGet();
        if (down) {
            return Optional.empty();
        }
        List<String> kinds = new ArrayList<>();
        if (text.contains("98765")) kinds.add("PHONE");
        if (text.contains("MH 02")) kinds.add("VEHICLE");
        boolean followed = text.toLowerCase().contains("follow");
        return Optional.of(new TextAnalysis(kinds, followed ? "STALKING" : null, followed ? 0.8 : null, "fake-v1"));
    }
}
