-- V6: Trusted contacts and SOS events (Milestone 8).
-- Alerts are recorded but NOT sent while ALERTS_MODE=dry_run (the only mode in M8).

-- People a user wants alerted in an emergency. They don't need a SafeHerAI account.
CREATE TABLE trusted_contacts (
    id          UUID PRIMARY KEY,
    owner_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name        VARCHAR(50) NOT NULL,
    -- Always stored as +91 followed by 10 digits (see PhoneNumbers.java).
    phone       VARCHAR(13) NOT NULL CHECK (phone ~ '^\+91[6-9][0-9]{9}$'),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_id, phone)
);
CREATE INDEX trusted_contacts_owner_idx ON trusted_contacts (owner_id);

-- One row each time someone starts SOS.
CREATE TABLE sos_events (
    id                   UUID PRIMARY KEY,
    user_id              UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Made by the phone when the countdown starts, so a double tap or a retry can't create two events.
    client_request_id    UUID NOT NULL,
    status               VARCHAR(16) NOT NULL CHECK (status IN ('ACTIVE', 'RESOLVED')),
    -- Where the phone was when SOS started, if it could tell. SOS works without it.
    location             geometry(Point, 4326),
    location_accuracy_m  REAL,
    started_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at          TIMESTAMPTZ,
    UNIQUE (user_id, client_request_id)
);
-- At most one active SOS per person.
CREATE UNIQUE INDEX sos_events_one_active_idx ON sos_events (user_id) WHERE status = 'ACTIVE';
CREATE INDEX sos_events_user_started_idx ON sos_events (user_id, started_at DESC);

-- One row per contact per SOS: what happened to that alert.
-- Only the contact's name and the last 4 digits are kept here, so deleting a contact
-- doesn't leave their full number behind in the history.
CREATE TABLE sos_alerts (
    id             UUID PRIMARY KEY,
    sos_event_id   UUID NOT NULL REFERENCES sos_events (id) ON DELETE CASCADE,
    contact_name   VARCHAR(50) NOT NULL,
    phone_last4    VARCHAR(4) NOT NULL,
    channel        VARCHAR(16) NOT NULL CHECK (channel IN ('SMS')),
    status         VARCHAR(24) NOT NULL CHECK (status IN ('NOT_SENT_DRY_RUN', 'SENT', 'FAILED')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sos_alerts_event_idx ON sos_alerts (sos_event_id);
