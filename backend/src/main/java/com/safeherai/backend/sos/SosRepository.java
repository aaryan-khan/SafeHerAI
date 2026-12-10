package com.safeherai.backend.sos;

import com.safeherai.backend.alert.AlertStatus;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** SOS events and their alerts. Every query is limited to the event's owner. */
@Repository
public class SosRepository {

    /** An event without its alerts. */
    public record EventRow(UUID id, String status, java.time.Instant startedAt, java.time.Instant resolvedAt,
            Double latitude, Double longitude, Double accuracyMeters) {
    }

    private static final String EVENT_COLUMNS = """
            SELECT id, status, started_at, resolved_at,
                   ST_Y(location) AS lat, ST_X(location) AS lon, location_accuracy_m
            FROM sos_events
            """;

    private final JdbcTemplate jdbc;

    public SosRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static EventRow row(java.sql.ResultSet rs) throws java.sql.SQLException {
        java.sql.Timestamp resolved = rs.getTimestamp("resolved_at");
        return new EventRow(rs.getObject("id", UUID.class), rs.getString("status"),
                rs.getTimestamp("started_at").toInstant(), resolved == null ? null : resolved.toInstant(),
                (Double) rs.getObject("lat"), (Double) rs.getObject("lon"),
                rs.getObject("location_accuracy_m") == null ? null : rs.getDouble("location_accuracy_m"));
    }

    /** Serialises SOS starts for one person, so two quick taps can't both create an event. */
    public void lockUser(UUID user) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended('sos:' || ?::text, 0))", rs -> null, user);
    }

    public Optional<EventRow> findByClientRequest(UUID user, UUID clientRequestId) {
        return jdbc.query(EVENT_COLUMNS + " WHERE user_id = ? AND client_request_id = ?",
                (rs, n) -> row(rs), user, clientRequestId).stream().findFirst();
    }

    public Optional<EventRow> findActive(UUID user) {
        return jdbc.query(EVENT_COLUMNS + " WHERE user_id = ? AND status = 'ACTIVE'", (rs, n) -> row(rs), user)
                .stream().findFirst();
    }

    public Optional<EventRow> find(UUID user, UUID id) {
        return jdbc.query(EVENT_COLUMNS + " WHERE user_id = ? AND id = ?", (rs, n) -> row(rs), user, id)
                .stream().findFirst();
    }

    public List<EventRow> history(UUID user, int limit) {
        return jdbc.query(EVENT_COLUMNS + " WHERE user_id = ? ORDER BY started_at DESC LIMIT ?",
                (rs, n) -> row(rs), user, limit);
    }

    public void insertEvent(UUID id, UUID user, StartSosRequest request) {
        jdbc.update("""
                INSERT INTO sos_events (id, user_id, client_request_id, status, location, location_accuracy_m)
                VALUES (?, ?, ?, 'ACTIVE',
                        CASE WHEN ?::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(?::float8, ?::float8), 4326) END,
                        ?)
                """, id, user, request.clientRequestId(), request.longitude(), request.longitude(), request.latitude(),
                request.accuracyMeters());
    }

    /** Ends an active event. Returns false if it was already resolved. */
    public boolean resolve(UUID user, UUID id) {
        return jdbc.update("UPDATE sos_events SET status = 'RESOLVED', resolved_at = now() WHERE user_id = ? AND id = ? AND status = 'ACTIVE'",
                user, id) == 1;
    }

    public void insertAlert(UUID eventId, String contactName, String phoneLast4, AlertStatus status) {
        jdbc.update("""
                INSERT INTO sos_alerts (id, sos_event_id, contact_name, phone_last4, channel, status)
                VALUES (?, ?, ?, ?, 'SMS', ?)
                """, UUID.randomUUID(), eventId, contactName, phoneLast4, status.name());
    }

    public List<SosEventResponse.Alert> alerts(UUID eventId) {
        return jdbc.query("""
                SELECT contact_name, phone_last4, channel, status FROM sos_alerts
                WHERE sos_event_id = ? ORDER BY created_at, contact_name
                """, (rs, n) -> new SosEventResponse.Alert(rs.getString("contact_name"), rs.getString("phone_last4"),
                rs.getString("channel"), AlertStatus.valueOf(rs.getString("status"))), eventId);
    }

    public String displayName(UUID user) {
        return jdbc.queryForObject("SELECT display_name FROM users WHERE id = ?", String.class, user);
    }
}
