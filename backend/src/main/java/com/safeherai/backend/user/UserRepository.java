package com.safeherai.backend.user;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, UUID> {

    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    /** True if the account still exists and is not disabled. Checked on every signed-in request. */
    boolean existsByIdAndEnabledTrue(UUID id);
}
