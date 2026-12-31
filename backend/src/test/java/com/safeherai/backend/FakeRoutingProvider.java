package com.safeherai.backend;

import com.safeherai.backend.common.ApiException;
import com.safeherai.backend.route.RoutingProvider;
import com.safeherai.backend.route.TravelMode;
import java.util.List;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;

/**
 * Replaces OpenRouteService in tests, so tests and CI never call the real service or need a key.
 *
 * For any start and end it returns three predictable routes, deliberately NOT in distance order:
 *  - "west": via a point 0.008 degrees west of the midpoint (longest)
 *  - "straight": the direct line (shortest)
 *  - "east": via a point 0.004 degrees east of the midpoint
 * Special starting latitudes trigger failures: -60.0 = no route found, -61.0 = service busy.
 * Times use a typical speed for each mode, so tests can tell the modes apart. The last call is remembered.
 */
public class FakeRoutingProvider implements RoutingProvider {

    public static final double NO_ROUTE_LAT = -60.0;
    public static final double BUSY_LAT = -61.0;

    @TestConfiguration(proxyBeanMethods = false)
    public static class Config {
        @Bean
        @Primary
        RoutingProvider fakeRoutingProvider() {
            return new FakeRoutingProvider();
        }
    }

    public static volatile TravelMode lastMode;
    public static volatile int lastMaxRoutes;

    @Override
    public List<Route> routes(TravelMode mode, LonLat start, LonLat end, int maxRoutes) {
        lastMode = mode;
        lastMaxRoutes = maxRoutes;
        double speed = switch (mode) {
            case CAR -> 8.0;
            case CYCLE -> 4.0;
            default -> 1.3;
        };
        if (start.lat() == NO_ROUTE_LAT) {
            return List.of();
        }
        if (start.lat() == BUSY_LAT) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Route service busy",
                    "The route service is busy right now. Please try again in a few minutes.");
        }
        LonLat mid = new LonLat((start.lon() + end.lon()) / 2, (start.lat() + end.lat()) / 2);
        List<LonLat> straight = List.of(start, end);
        List<LonLat> east = List.of(start, new LonLat(mid.lon() + 0.004, mid.lat()), end);
        List<LonLat> west = List.of(start, new LonLat(mid.lon() - 0.008, mid.lat()), end);
        return List.of(route(west, speed), route(straight, speed), route(east, speed)).subList(0, Math.min(3, maxRoutes));
    }

    private static Route route(List<LonLat> line, double speed) {
        double metres = 0;
        for (int i = 1; i < line.size(); i++) {
            metres += 111_000 * Math.hypot(line.get(i).lat() - line.get(i - 1).lat(),
                    (line.get(i).lon() - line.get(i - 1).lon()) * Math.cos(Math.toRadians(line.get(i).lat())));
        }
        return new Route(line, metres, metres / speed); // metres per second: walk 1.3, cycle 4, car 8
    }

    @Override
    public String attribution() {
        return "Fake routes for tests";
    }
}
