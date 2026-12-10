package com.safeherai.backend.contact;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class PhoneNumbersTest {

    @ParameterizedTest
    @ValueSource(strings = {"9876543210", "98765 43210", "+91 98765 43210", "+91-98765-43210", "919876543210",
            "09876543210", "+91 98765.43210", "(98765) 43210", "  9876543210  "})
    void acceptsTheUsualWaysOfWritingAnIndianMobile(String input) {
        assertThat(PhoneNumbers.normalizeIndianMobile(input)).contains("+919876543210");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "12345", "5876543210", "98765432101", "+44 7911 123456", "+1 202 555 0143",
            "98765abc10", "9876543210; DROP TABLE users", "0222 345 6789"})
    void rejectsAnythingElse(String input) {
        assertThat(PhoneNumbers.normalizeIndianMobile(input)).isEmpty();
    }

    @Test
    void nullIsRejected() {
        assertThat(PhoneNumbers.normalizeIndianMobile(null)).isEmpty();
    }

    @Test
    void last4() {
        assertThat(PhoneNumbers.last4("+919876543210")).isEqualTo("3210");
    }
}
