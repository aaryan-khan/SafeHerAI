package com.safeherai.backend.walk;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** What an overdue journey adds to the (dry-run) SOS message. */
class JourneyNoteTest {

    private static WalkRepository.WalkRow journey(String mode, String vehicle) {
        Instant now = Instant.now();
        return new WalkRepository.WalkRow(UUID.randomUUID(), UUID.randomUUID(), "ACTIVE", now, now.plusSeconds(600), 10,
                null, 19.0, 72.8, null, null, null, null, null, mode, null, null, null, vehicle);
    }

    @Test
    void saysHowTheyWereTravellingAndACabsNumber() {
        assertThat(WalkService.overdueNote(journey("CAR", "MH 01 AB 1234")))
                .isEqualTo("This SOS was started automatically: they were travelling by cab, auto or car (vehicle MH 01 AB 1234)"
                        + " on a Safe Journey and didn't check in on time.");
        assertThat(WalkService.overdueNote(journey("CAR", null))).contains("by cab, auto or car on a Safe Journey");
        assertThat(WalkService.overdueNote(journey("WALK", null))).contains("they were walking on a Safe Journey");
        assertThat(WalkService.overdueNote(journey("CYCLE", null))).contains("they were cycling");
        assertThat(WalkService.overdueNote(journey("TRANSIT", null))).contains("by bus, metro or train");
    }

    @Test
    void readsAndWritesRouteLines() {
        String wkt = WalkRepository.toWkt(java.util.List.of(java.util.List.of(72.84, 19.02), java.util.List.of(72.8421234567, 19.024)));
        assertThat(wkt).isEqualTo("LINESTRING(72.840000 19.020000,72.842123 19.024000)");
        assertThat(WalkRepository.parseLine("LINESTRING(72.84 19.02,72.842123 19.024)"))
                .containsExactly(new double[] {72.84, 19.02}, new double[] {72.842123, 19.024});
        assertThat(WalkRepository.parseLine(null)).isNull();
    }
}
