-- Baney Family Jukebox — initial schema.
-- Applied once on boot (idempotent; guarded by a pg advisory lock). Safe to
-- re-run: every statement uses IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS requests (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    spotify_track_id TEXT        NOT NULL,
    spotify_uri      TEXT        NOT NULL,
    title            TEXT        NOT NULL,
    artist           TEXT        NOT NULL,
    album            TEXT        NOT NULL DEFAULT '',
    album_art_url    TEXT,
    duration_ms      INTEGER     NOT NULL DEFAULT 0,
    explicit         BOOLEAN     NOT NULL DEFAULT FALSE,
    requested_by     TEXT        NOT NULL DEFAULT 'Guest',
    requester_ip     TEXT,
    status           TEXT        NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','approved','rejected','queued','played','skipped')),
    vote_count       INTEGER     NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_requests_status     ON requests (status);
CREATE INDEX IF NOT EXISTS idx_requests_created_at ON requests (created_at);
CREATE INDEX IF NOT EXISTS idx_requests_track      ON requests (spotify_track_id);

-- One vote per voter per request. voter_id is a stable per-browser id (cookie).
CREATE TABLE IF NOT EXISTS votes (
    request_id UUID        NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
    voter_id   TEXT        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (request_id, voter_id)
);

-- Single-row table holding mutable global state (request lock, etc.).
CREATE TABLE IF NOT EXISTS settings (
    id               SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    requests_locked  BOOLEAN  NOT NULL DEFAULT FALSE,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO settings (id, requests_locked)
VALUES (1, FALSE)
ON CONFLICT (id) DO NOTHING;
