package com.safeherai.backend.contact;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

/** Every query is limited to one owner, so nobody can read or change someone else's contacts. */
@Repository
public class ContactRepository {

    private static final RowMapper<ContactResponse> ROW = (rs, n) -> new ContactResponse(
            rs.getObject("id", UUID.class), rs.getString("name"), rs.getString("phone"),
            rs.getTimestamp("created_at").toInstant());

    private final JdbcTemplate jdbc;

    public ContactRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<ContactResponse> findByOwner(UUID owner) {
        return jdbc.query("SELECT id, name, phone, created_at FROM trusted_contacts WHERE owner_id = ? ORDER BY created_at, id",
                ROW, owner);
    }

    public Optional<ContactResponse> find(UUID owner, UUID id) {
        return jdbc.query("SELECT id, name, phone, created_at FROM trusted_contacts WHERE owner_id = ? AND id = ?",
                ROW, owner, id).stream().findFirst();
    }

    public int count(UUID owner) {
        Integer n = jdbc.queryForObject("SELECT count(*)::int FROM trusted_contacts WHERE owner_id = ?", Integer.class, owner);
        return n == null ? 0 : n;
    }

    public boolean phoneTaken(UUID owner, String phone, UUID exceptId) {
        Integer n = jdbc.queryForObject("""
                SELECT count(*)::int FROM trusted_contacts
                WHERE owner_id = ? AND phone = ? AND (?::uuid IS NULL OR id <> ?::uuid)
                """, Integer.class, owner, phone, exceptId, exceptId);
        return n != null && n > 0;
    }

    public void insert(UUID id, UUID owner, String name, String phone) {
        jdbc.update("INSERT INTO trusted_contacts (id, owner_id, name, phone) VALUES (?, ?, ?, ?)", id, owner, name, phone);
    }

    public boolean update(UUID owner, UUID id, String name, String phone) {
        return jdbc.update("UPDATE trusted_contacts SET name = ?, phone = ?, updated_at = now() WHERE owner_id = ? AND id = ?",
                name, phone, owner, id) == 1;
    }

    public boolean delete(UUID owner, UUID id) {
        return jdbc.update("DELETE FROM trusted_contacts WHERE owner_id = ? AND id = ?", owner, id) == 1;
    }

    /** Serialises changes to one person's contacts, so two quick "add"s can't exceed the limit. */
    public void lockOwner(UUID owner) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtextextended('contacts:' || ?::text, 0))", rs -> null, owner);
    }
}
