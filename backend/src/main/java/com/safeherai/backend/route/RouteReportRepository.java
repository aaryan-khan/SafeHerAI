package com.safeherai.backend.route;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * Counts reports close to a route line, measured in real metres with PostGIS geography.
 * Same visibility rules as the map: no hidden or deleted reports; demo reports only if switched on.
 */
@Repository
public class RouteReportRepository {

    /** One row per (category, verified, demo) combination near the line. */
    public record Group(String category, boolean verified, boolean demo, int count) {
    }

    private final JdbcTemplate jdbc;

    public RouteReportRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Group> groupsNear(List<RoutingProvider.LonLat> line, int corridorMeters, boolean includeDemo,
            Instant from) {
        return jdbc.query("""
                SELECT category, verification_status = 'VERIFIED' AS verified, is_demo, count(*)::int AS n
                FROM incidents
                WHERE ST_DWithin(location::geography, ST_GeomFromText(?, 4326)::geography, ?)
                  AND moderation_status = 'VISIBLE'
                  AND deleted_at IS NULL
                  AND (? OR NOT is_demo)
                  AND occurred_at >= ?
                GROUP BY 1, 2, 3
                """,
                (rs, row) -> new Group(rs.getString("category"), rs.getBoolean("verified"), rs.getBoolean("is_demo"),
                        rs.getInt("n")),
                toWkt(line), corridorMeters, includeDemo, Timestamp.from(from));
    }

    /** "LINESTRING(lon lat, lon lat, ...)". Built from numbers only, so nothing can be injected. */
    static String toWkt(List<RoutingProvider.LonLat> line) {
        StringBuilder wkt = new StringBuilder("LINESTRING(");
        for (int i = 0; i < line.size(); i++) {
            if (i > 0) wkt.append(", ");
            RoutingProvider.LonLat p = line.get(i);
            wkt.append(String.format(Locale.ROOT, "%.7f %.7f", p.lon(), p.lat()));
        }
        return wkt.append(')').toString();
    }
}
