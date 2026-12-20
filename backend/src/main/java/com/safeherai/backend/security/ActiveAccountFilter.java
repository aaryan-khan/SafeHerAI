package com.safeherai.backend.security;

import com.safeherai.backend.user.UserRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Runs after the access token has been checked. An access token stays valid for up to 15 minutes,
 * so without this check a deleted or disabled account could keep using the API until it expires.
 * One small database lookup per signed-in request.
 *
 * Not a Spring bean on purpose: it is added to the security chain only (see SecurityConfig).
 */
public class ActiveAccountFilter extends OncePerRequestFilter {

    private final UserRepository users;

    public ActiveAccountFilter(UserRepository users) {
        this.users = users;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth instanceof JwtAuthenticationToken jwt && !isActive(jwt.getToken().getSubject())) {
            SecurityContextHolder.clearContext();
            ProblemResponses.write(response, 401, "Unauthorized", "Your session is no longer valid. Please log in again.");
            return;
        }
        chain.doFilter(request, response);
    }

    private boolean isActive(String subject) {
        try {
            return users.existsByIdAndEnabledTrue(UUID.fromString(subject));
        } catch (IllegalArgumentException notAUuid) {
            return false;
        }
    }
}
