package com.safeherai.backend.contact;

import java.util.Optional;

/**
 * Indian mobile numbers. Accepts what people usually type ("98765 43210", "+91-98765-43210",
 * "098765 43210", "919876543210") and stores one form: +91 followed by 10 digits starting 6-9.
 */
public final class PhoneNumbers {

    private PhoneNumbers() {
    }

    /** The number in +91XXXXXXXXXX form, or empty if it isn't an Indian mobile number. */
    public static Optional<String> normalizeIndianMobile(String input) {
        if (input == null) return Optional.empty();
        String trimmed = input.strip();
        // Only digits, spaces, dashes, dots, brackets and one leading + are allowed at all.
        if (!trimmed.matches("^\\+?[0-9 ()\\-.]{10,20}$")) return Optional.empty();
        String digits = trimmed.replaceAll("[^0-9]", "");
        if (digits.length() == 12 && digits.startsWith("91")) {
            digits = digits.substring(2);
        } else if (digits.length() == 11 && digits.startsWith("0")) {
            digits = digits.substring(1);
        } else if (trimmed.startsWith("+")) {
            return Optional.empty(); // a "+" number that isn't +91
        }
        if (!digits.matches("^[6-9][0-9]{9}$")) return Optional.empty();
        return Optional.of("+91" + digits);
    }

    /** The last 4 digits, which is all the SOS history keeps. */
    public static String last4(String normalized) {
        return normalized.substring(normalized.length() - 4);
    }
}
