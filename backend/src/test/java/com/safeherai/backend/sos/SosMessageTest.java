package com.safeherai.backend.sos;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The SOS message text (sent nowhere while alerts are dry run). */
class SosMessageTest {

    private static final SosRepository.EventRow EVENT = new SosRepository.EventRow(UUID.randomUUID(), "ACTIVE",
            Instant.parse("2026-12-31T10:00:00Z"), null, 19.02, 72.84, 15.0);

    @Test
    void addsTheJourneyNoteBeforeTheCallToAction() {
        String text = SosService.messageText("Priya", EVENT, "They were travelling by cab (vehicle MH 01 AB 1234).");
        assertThat(text).startsWith("SafeHerAI SOS: Priya asked for help at 3:30 PM, 31 Dec (IST). Location: https://www.openstreetmap.org/")
                .contains(" They were travelling by cab (vehicle MH 01 AB 1234). Please call them.")
                .endsWith("In an emergency, call 112.");
    }

    @Test
    void isUnchangedWithoutANote() {
        assertThat(SosService.messageText("Priya", EVENT)).isEqualTo(SosService.messageText("Priya", EVENT, null))
                .doesNotContain("null").contains("19.02000");
    }
}
