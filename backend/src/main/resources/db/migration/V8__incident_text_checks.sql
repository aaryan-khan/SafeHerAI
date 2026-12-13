-- V8: Hints from the AI service about a report's TEXT (Milestone 10).
-- Only the KINDS of personal details found are stored, never the details themselves.
-- These are hints for moderators. They decide nothing on their own.

CREATE TABLE incident_text_checks (
    incident_id          UUID PRIMARY KEY REFERENCES incidents (id) ON DELETE CASCADE,
    -- e.g. {PHONE,VEHICLE}; empty when nothing was found
    personal_info_kinds  TEXT[] NOT NULL,
    suggested_category   TEXT NULL CHECK (suggested_category IN
                             ('HARASSMENT', 'STALKING', 'POOR_LIGHTING', 'UNSAFE_CROWD', 'OTHER')),
    confidence           NUMERIC(3, 2) NULL CHECK (confidence BETWEEN 0 AND 1),
    model_version        TEXT NOT NULL,
    checked_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
