-- V7: Safe Walk (Milestone 9).
-- Someone walking somewhere says when they expect to arrive. If they don't check in by then
-- (plus a grace period), the server starts an SOS for them. In this version that SOS is dry run:
-- it is recorded, and nothing is sent to anyone.
CREATE TABLE safe_walks (
    id                    UUID PRIMARY KEY,
    user_id               UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Made by the phone, so a retry can't start two walks.
    client_request_id     UUID NOT NULL,
    status                VARCHAR(16) NOT NULL CHECK (status IN ('ACTIVE', 'ARRIVED', 'CANCELLED', 'ESCALATED')),
    -- Optional: where they are going.
    destination           geometry(Point, 4326),
    started_at            TIMESTAMPTZ NOT NULL,
    expected_arrival_at   TIMESTAMPTZ NOT NULL,
    grace_minutes         SMALLINT NOT NULL CHECK (grace_minutes BETWEEN 0 AND 60),
    -- Only the LATEST position is kept (no trail), and only while the app is open.
    last_location         geometry(Point, 4326),
    last_location_accuracy_m REAL,
    last_location_at      TIMESTAMPTZ,
    ended_at              TIMESTAMPTZ,
    -- The SOS the server started when the walk was overdue.
    sos_event_id          UUID REFERENCES sos_events (id) ON DELETE SET NULL,
    UNIQUE (user_id, client_request_id),
    CHECK (expected_arrival_at > started_at)
);
-- At most one active walk per person.
CREATE UNIQUE INDEX safe_walks_one_active_idx ON safe_walks (user_id) WHERE status = 'ACTIVE';
-- The overdue check only looks at active walks, by deadline.
CREATE INDEX safe_walks_active_deadline_idx ON safe_walks (expected_arrival_at) WHERE status = 'ACTIVE';
