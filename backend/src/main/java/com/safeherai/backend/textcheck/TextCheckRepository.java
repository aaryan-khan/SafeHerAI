package com.safeherai.backend.textcheck;

import java.math.BigDecimal;
import java.sql.Array;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class TextCheckRepository {

    private final JdbcTemplate jdbc;

    public TextCheckRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** A saved report whose text has not been checked yet. */
    public record Pending(UUID incidentId, String description) {
    }

    /** Oldest first: user reports with text and no hints yet (demo data and deleted reports are skipped). */
    public List<Pending> findUnchecked(int limit) {
        return jdbc.query("""
                SELECT i.id, i.description
                  FROM incidents i
                 WHERE i.description IS NOT NULL AND i.deleted_at IS NULL AND NOT i.is_demo
                   AND NOT EXISTS (SELECT 1 FROM incident_text_checks c WHERE c.incident_id = i.id)
                 ORDER BY i.created_at
                 LIMIT ?
                """, (rs, n) -> new Pending(rs.getObject("id", UUID.class), rs.getString("description")), limit);
    }

    /**
     * Stores the hints, unless the text changed meanwhile (deleted, or removed by a moderator):
     * then nothing is stored. A second check of the same report is ignored.
     */
    public boolean save(UUID incidentId, String checkedText, TextAnalysis analysis) {
        return jdbc.update("""
                INSERT INTO incident_text_checks (incident_id, personal_info_kinds, suggested_category, confidence, model_version)
                SELECT i.id, ?::text[], ?, ?, ?
                  FROM incidents i
                 WHERE i.id = ? AND i.deleted_at IS NULL AND i.description = ?
                ON CONFLICT (incident_id) DO NOTHING
                """,
                toArrayLiteral(analysis.personalInfoKinds()), analysis.suggestedCategory(),
                analysis.confidence() == null ? null : BigDecimal.valueOf(analysis.confidence()),
                analysis.modelVersion(), incidentId, checkedText) == 1;
    }

    /** Forgets the hints when the text they describe is gone. */
    public void deleteFor(UUID incidentId) {
        jdbc.update("DELETE FROM incident_text_checks WHERE incident_id = ?", incidentId);
    }

    public Optional<TextCheck> find(UUID incidentId) {
        return findAll(List.of(incidentId)).values().stream().findFirst();
    }

    /** Hints for several reports at once, by report id. Reports without hints are left out. */
    public Map<UUID, TextCheck> findAll(List<UUID> incidentIds) {
        if (incidentIds.isEmpty()) return Map.of();
        return jdbc.query("""
                SELECT incident_id, personal_info_kinds, suggested_category, confidence, model_version, checked_at
                  FROM incident_text_checks
                 WHERE incident_id = ANY (?::uuid[])
                """, (rs, n) -> {
                    Array kinds = rs.getArray("personal_info_kinds");
                    BigDecimal confidence = rs.getBigDecimal("confidence");
                    return Map.entry(rs.getObject("incident_id", UUID.class), new TextCheck(
                            Arrays.asList((String[]) kinds.getArray()),
                            rs.getString("suggested_category"),
                            confidence == null ? null : confidence.doubleValue(),
                            rs.getString("model_version"),
                            rs.getTimestamp("checked_at").toInstant()));
                }, toArrayLiteral(incidentIds.stream().map(UUID::toString).toList()))
                .stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
    }

    /** A Postgres array literal like {PHONE,VEHICLE}. Values are fixed codes or UUIDs, never free text. */
    private static String toArrayLiteral(List<String> values) {
        for (String v : values) {
            if (!v.matches("[A-Za-z0-9_-]+")) throw new IllegalArgumentException("Unexpected value in array");
        }
        return "{" + String.join(",", values) + "}";
    }
}
