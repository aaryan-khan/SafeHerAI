package com.safeherai.backend.user;

import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.sos.SosRepository;
import com.safeherai.backend.walk.WalkRepository;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "Delete my account" (required by Google Play for apps with accounts).
 *
 * Deleting the users row lets the database do the rest (see the migrations):
 * - DELETED with the account: login sessions, trusted contacts, SOS history and its alerts, Safe Walks.
 * - KEPT but ANONYMISED: the person's incident reports. reported_by becomes NULL, so nobody, not even
 *   moderators, can tell who sent them, and the map stays accurate for everyone else.
 */
@Service
public class AccountDeletionService {

    private static final Logger log = LoggerFactory.getLogger(AccountDeletionService.class);

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final SosRepository sos;
    private final WalkRepository walks;
    private final JdbcTemplate jdbc;

    public AccountDeletionService(UserRepository users, PasswordEncoder passwordEncoder, SosRepository sos,
            WalkRepository walks, JdbcTemplate jdbc) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.sos = sos;
        this.walks = walks;
        this.jdbc = jdbc;
    }

    @Transactional
    public void delete(UUID userId, String password) {
        User user = users.findById(userId).filter(User::isEnabled)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "Unauthorized",
                        "Your session is no longer valid. Please log in again."));
        // 400, not 401: a wrong password must not look like an expired session to the app.
        if (!passwordEncoder.matches(password, user.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Wrong password", "That password isn't right.");
        }
        // Never delete an account in the middle of an emergency: end the SOS or walk first.
        if (sos.findActive(userId).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "SOS is active", "End your SOS (I'm safe) before deleting your account.");
        }
        if (walks.findActive(userId).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "Safe Walk is active", "End your Safe Walk before deleting your account.");
        }
        int anonymised = jdbc.queryForObject("SELECT count(*) FROM incidents WHERE reported_by = ?", Integer.class, userId);
        jdbc.update("DELETE FROM users WHERE id = ?", userId);
        // No id, email or name in the log.
        log.info("An account was deleted; {} report(s) kept without a link to it", anonymised);
    }
}
