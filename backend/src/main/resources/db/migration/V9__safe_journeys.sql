-- V9: Safe Journey (Milestone 14). A Safe Walk can now be any way of travelling.
-- mode: WALK, CAR (cab, auto or own car), CYCLE, or TRANSIT (bus, metro or train: a timer only).
-- route: the route the person chose (walk, car and cycle only), so the app can show time left.
--        It is removed when the journey ends normally (arrived or cancelled).
-- vehicle_number: optional, for cab and auto journeys only. Also removed when the journey ends normally.
-- Existing walks become WALK journeys with no route.
ALTER TABLE safe_walks
    ADD COLUMN mode VARCHAR(16) NOT NULL DEFAULT 'WALK' CHECK (mode IN ('WALK', 'CAR', 'CYCLE', 'TRANSIT')),
    ADD COLUMN route geometry(LineString, 4326),
    ADD COLUMN route_distance_m REAL CHECK (route_distance_m IS NULL OR route_distance_m >= 0),
    ADD COLUMN route_duration_s REAL CHECK (route_duration_s IS NULL OR route_duration_s >= 0),
    ADD COLUMN vehicle_number VARCHAR(20),
    ADD CONSTRAINT safe_walks_vehicle_only_for_car CHECK (vehicle_number IS NULL OR mode = 'CAR'),
    ADD CONSTRAINT safe_walks_no_route_for_transit CHECK (route IS NULL OR mode <> 'TRANSIT');
