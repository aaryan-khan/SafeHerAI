package com.safeherai.backend.walk;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/** Safe Walks and Safe Journeys. Every user-facing query is limited to the walk's owner. */
@Repository
public class WalkRepository {

    public record WalkRow(UUID id, UUID userId, String status, Instant startedAt, Instant expectedArrivalAt,
            int graceMinutes, Instant endedAt, Double destinationLatitude, Double destinationLongitude,
            Double lastLatitude, Double lastLongitude, Double lastAccuracyMeters, Instant lastLocationAt,
            UUID sosEventId, String mode, List<double[]> routeLine, Double routeDistanceMeters,
            Double routeDurationSeconds, String vehicleNumber) {

        public Instant graceEndsAt() {
            return expectedArrivalAt.plusSeconds(graceMinutes * 60L);
        }
    }

    private static final String COLUMNS = """
            SELECT id, user_id, status, started_at, expected_arrival_at, grace_minutes, ended_at,
                   ST_Y(destination) AS dest_lat, ST_X(destination) AS dest_lon,
                   ST_Y(last_location) AS last_lat, ST_X(last_location) AS last_lon,
                   last_location_accuracy_m, last_location_at, sos_event_id,
                   mode, ST_AsText(route) AS route_wkt, route_distance_m, route_duration_s, vehicle_number
            FROM safe_walks
            """;

    private final JdbcTemplate jdbc;

    public WalkRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp t = rs.getTimestamp(column);
        return t == null ? null : t.toInstant();
    }

    private static WalkRow row(ResultSet rs, int n) throws SQLException {
        return new WalkRow(rs.getObject("id", UUID.class), rs.getObject("user_id", UUID.class), rs.getString("status"),
                instant(rs, "started_at"), instant(rs, "expected_arrival_at"), rs.getInt("grace_minutes"),
                instant(rs, "ended_at"), (Double) rs.getObject("dest_lat"), (Double) rs.getObject("dest_lon"),
                (Double) rs.getObject("last_lat"), (Double) rs.getObject("last_lon"),
                rs.getObject("last_location_accuracy_m") == null ? null : rs.getDouble("last_location_accuracy_m"),
                instant(rs, "last_location_at"), rs.getObject("sos_event_id", UUID.class),
                rs.getString("mode"), parseLine(rs.getString("route_wkt")),
                rs.getObject("route_distance_m") == null ? null : rs.getDouble("route_distance_m"),
                rs.getObject("route_duration_s") == null ? null : rs.getDouble("route_duration_s"),
                rs.getString("vehicle_number"));
    }

    /** "LINESTRING(72.84 19.02,72.842 19.024)" -> [[72.84, 19.02], [72.842, 19.024]]. */
    static List<double[]> parseLine(String wkt) {
        if (wkt == null) return null;
        int open = wkt.indexOf('(');
        int close = wkt.lastIndexOf(')');
        List<double[]> points = new ArrayList<>();
        for (String pair : wkt.substring(open + 1, close).split(",")) {
            String[] xy = pair.trim().split("\\s+");
            points.add(new double[] {Double.parseDouble(xy[0]), Double.parseDouble(xy[1])});
        }
        return points;
    }

    /** [[lon, lat], ...] -> "LINESTRING(lon lat,...)", rounded to 6 decimals (about 10 cm). */
    static String toWkt(List<List<Double>> line) {
        StringBuilder sb = new StringBuilder("LINESTRING(");
        for (int i = 0; i < line.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(String.format(Locale.ROOT, "%.6f %.6f", line.get(i).get(0), line.get(i).get(1)));
        }
        return sb.append(')').toString();
    }

    /** Serialises changes to one person's walks, so two quick taps can't start two. */
    public void lockUser(UUID user) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended('walk:' || ?::text, 0))", rs -> null, user);
    }

    public Optional<WalkRow> find(UUID user, UUID id) {
        return jdbc.query(COLUMNS + " WHERE user_id = ? AND id = ?", WalkRepository::row, user, id).stream().findFirst();
    }

    public Optional<WalkRow> findByClientRequest(UUID user, UUID clientRequestId) {
        return jdbc.query(COLUMNS + " WHERE user_id = ? AND client_request_id = ?", WalkRepository::row, user, clientRequestId)
                .stream().findFirst();
    }

    public Optional<WalkRow> findActive(UUID user) {
        return jdbc.query(COLUMNS + " WHERE user_id = ? AND status = 'ACTIVE'", WalkRepository::row, user).stream().findFirst();
    }

    public void insert(UUID id, UUID user, StartWalkRequest r, Instant startedAt, Instant expectedArrival, int graceMinutes) {
        StartWalkRequest.Route route = r.route();
        jdbc.update("""
                INSERT INTO safe_walks (id, user_id, client_request_id, status, destination, started_at,
                                        expected_arrival_at, grace_minutes, last_location, last_location_accuracy_m, last_location_at,
                                        mode, route, route_distance_m, route_duration_s, vehicle_number)
                VALUES (?, ?, ?, 'ACTIVE',
                        CASE WHEN ?::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(?::float8, ?::float8), 4326) END,
                        ?, ?, ?,
                        CASE WHEN ?::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(?::float8, ?::float8), 4326) END,
                        ?, CASE WHEN ?::float8 IS NULL THEN NULL ELSE ?::timestamptz END,
                        ?, CASE WHEN ?::text IS NULL THEN NULL ELSE ST_GeomFromText(?::text, 4326) END, ?, ?, ?)
                """, id, user, r.clientRequestId(),
                r.destinationLongitude(), r.destinationLongitude(), r.destinationLatitude(),
                Timestamp.from(startedAt), Timestamp.from(expectedArrival), graceMinutes,
                r.longitude(), r.longitude(), r.latitude(),
                r.accuracyMeters(), r.longitude(), Timestamp.from(startedAt),
                r.modeOrWalk().name(),
                route == null ? null : toWkt(route.line()), route == null ? null : toWkt(route.line()),
                route == null ? null : route.distanceMeters(), route == null ? null : route.durationSeconds(),
                r.cleanVehicleNumber());
    }

    /** Only active walks can change. Returns false if the walk isn't active any more. */
    public boolean updateLocation(UUID user, UUID id, WalkLocationRequest r, Instant at) {
        return jdbc.update("""
                UPDATE safe_walks SET last_location = ST_SetSRID(ST_MakePoint(?, ?), 4326),
                       last_location_accuracy_m = ?, last_location_at = ?
                WHERE user_id = ? AND id = ? AND status = 'ACTIVE'
                """, r.longitude(), r.latitude(), r.accuracyMeters(), Timestamp.from(at), user, id) == 1;
    }

    public boolean setExpectedArrival(UUID user, UUID id, Instant expectedArrival) {
        return jdbc.update("UPDATE safe_walks SET expected_arrival_at = ? WHERE user_id = ? AND id = ? AND status = 'ACTIVE'",
                Timestamp.from(expectedArrival), user, id) == 1;
    }

    /**
     * Ends an active journey normally (ARRIVED or CANCELLED). The chosen route and vehicle number are
     * removed then: they were only needed while travelling. (An overdue journey keeps them; see markEscalated.)
     */
    public boolean end(UUID user, UUID id, String status, Instant at) {
        return jdbc.update("""
                UPDATE safe_walks SET status = ?, ended_at = ?, route = NULL, vehicle_number = NULL
                WHERE user_id = ? AND id = ? AND status = 'ACTIVE'
                """, status, Timestamp.from(at), user, id) == 1;
    }

    /**
     * Active walks whose grace period has ended, locked so that two servers (or two runs) can never
     * escalate the same walk. Must be called inside a transaction.
     */
    public List<WalkRow> lockOverdue(Instant now, int limit) {
        return jdbc.query(COLUMNS + """
                 WHERE status = 'ACTIVE' AND expected_arrival_at + make_interval(mins => grace_minutes) <= ?
                 ORDER BY expected_arrival_at LIMIT ? FOR UPDATE SKIP LOCKED
                """, WalkRepository::row, Timestamp.from(now), limit);
    }

    public void markEscalated(UUID id, UUID sosEventId, Instant at) {
        jdbc.update("UPDATE safe_walks SET status = 'ESCALATED', ended_at = ?, sos_event_id = ? WHERE id = ? AND status = 'ACTIVE'",
                Timestamp.from(at), sosEventId, id);
    }
}
