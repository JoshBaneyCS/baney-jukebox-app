import { getPool } from '../db/pool';
import type { RequestDTO, RequestStatus, TrackDTO } from '../types';

interface RequestRow {
  id: string;
  spotify_track_id: string;
  spotify_uri: string;
  title: string;
  artist: string;
  album: string;
  album_art_url: string | null;
  duration_ms: number;
  explicit: boolean;
  requested_by: string;
  requester_ip: string | null;
  status: RequestStatus;
  vote_count: number;
  created_at: Date;
}

function mapRow(r: RequestRow): RequestDTO {
  return {
    id: r.id,
    status: r.status,
    voteCount: r.vote_count,
    requestedBy: r.requested_by,
    createdAt: r.created_at.toISOString(),
    track: {
      id: r.spotify_track_id,
      uri: r.spotify_uri,
      title: r.title,
      artist: r.artist,
      album: r.album,
      albumArtUrl: r.album_art_url,
      durationMs: r.duration_ms,
      explicit: r.explicit,
    },
  };
}

const COLS =
  'id, spotify_track_id, spotify_uri, title, artist, album, album_art_url, duration_ms, explicit, requested_by, requester_ip, status, vote_count, created_at';

/** Active statuses still relevant to the queue (not terminal). */
const ACTIVE: RequestStatus[] = ['pending', 'approved', 'queued'];

export class DuplicateRequestError extends Error {
  constructor(readonly existing: RequestDTO) {
    super('That song is already in the queue.');
    this.name = 'DuplicateRequestError';
  }
}

export async function createRequest(input: {
  track: TrackDTO;
  requestedBy: string;
  requesterIp: string | null;
}): Promise<RequestDTO> {
  const pool = getPool();

  // Dedupe: block a track that already has an active request.
  const dup = await pool.query<RequestRow>(
    `SELECT ${COLS} FROM requests
       WHERE spotify_track_id = $1 AND status = ANY($2::text[])
       ORDER BY created_at ASC LIMIT 1`,
    [input.track.id, ACTIVE],
  );
  if (dup.rows[0]) throw new DuplicateRequestError(mapRow(dup.rows[0]));

  const t = input.track;
  const { rows } = await pool.query<RequestRow>(
    `INSERT INTO requests
       (spotify_track_id, spotify_uri, title, artist, album, album_art_url,
        duration_ms, explicit, requested_by, requester_ip, status, vote_count)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',0)
     RETURNING ${COLS}`,
    [
      t.id,
      t.uri,
      t.title,
      t.artist,
      t.album,
      t.albumArtUrl,
      t.durationMs,
      t.explicit,
      input.requestedBy,
      input.requesterIp,
    ],
  );
  return mapRow(rows[0]);
}

/**
 * Guest-visible queue: active requests, sorted approved/queued first, then by
 * votes (desc) and age (asc) — the classic jukebox ordering.
 */
export async function listVisible(): Promise<RequestDTO[]> {
  const { rows } = await getPool().query<RequestRow>(
    `SELECT ${COLS} FROM requests
       WHERE status = ANY($1::text[])
       ORDER BY
         CASE status WHEN 'queued' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END ASC,
         vote_count DESC,
         created_at ASC`,
    [ACTIVE],
  );
  return rows.map(mapRow);
}

export async function listForAdmin(status?: RequestStatus): Promise<RequestDTO[]> {
  const pool = getPool();
  if (status) {
    const { rows } = await pool.query<RequestRow>(
      `SELECT ${COLS} FROM requests WHERE status = $1
         ORDER BY vote_count DESC, created_at ASC`,
      [status],
    );
    return rows.map(mapRow);
  }
  const { rows } = await pool.query<RequestRow>(
    `SELECT ${COLS} FROM requests
       ORDER BY
         CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 WHEN 'queued' THEN 2 ELSE 3 END ASC,
         vote_count DESC, created_at ASC`,
  );
  return rows.map(mapRow);
}

export async function getById(id: string): Promise<RequestDTO | null> {
  const { rows } = await getPool().query<RequestRow>(
    `SELECT ${COLS} FROM requests WHERE id = $1`,
    [id],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function setStatus(id: string, status: RequestStatus): Promise<RequestDTO | null> {
  const { rows } = await getPool().query<RequestRow>(
    `UPDATE requests SET status = $2, updated_at = now() WHERE id = $1 RETURNING ${COLS}`,
    [id, status],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

/** Register a vote (idempotent per voter) and return the updated request. */
export async function upvote(id: string, voterId: string): Promise<RequestDTO | null> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exists = await client.query('SELECT 1 FROM requests WHERE id = $1', [id]);
    if (exists.rowCount === 0) {
      await client.query('ROLLBACK');
      return null;
    }
    await client.query(
      'INSERT INTO votes (request_id, voter_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [id, voterId],
    );
    const { rows } = await client.query<RequestRow>(
      `UPDATE requests
         SET vote_count = (SELECT count(*) FROM votes WHERE request_id = $1),
             updated_at = now()
         WHERE id = $1
         RETURNING ${COLS}`,
      [id],
    );
    await client.query('COMMIT');
    return rows[0] ? mapRow(rows[0]) : null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Mark 'queued' requests as 'played' once they've left Spotify's live queue
 * (no longer currently playing and not upcoming). Requested songs are
 * user-queued, so they sit at the front of Spotify's queue while still pending
 * playback — safe to reconcile against the (truncated) live queue. A 60s grace
 * avoids marking a just-added request before Spotify reflects it.
 */
export async function reconcilePlayed(activeUris: Set<string>): Promise<number> {
  const { rows } = await getPool().query<{ id: string; spotify_uri: string }>(
    `SELECT id, spotify_uri FROM requests
       WHERE status = 'queued' AND updated_at < now() - interval '60 seconds'`,
  );
  const toMark = rows.filter((r) => !activeUris.has(r.spotify_uri)).map((r) => r.id);
  if (toMark.length > 0) {
    await getPool().query(
      `UPDATE requests SET status = 'played', updated_at = now() WHERE id = ANY($1::uuid[])`,
      [toMark],
    );
  }
  return toMark.length;
}

/** Clear the active queue (admin): mark pending/approved/queued as rejected. */
export async function clearQueue(): Promise<number> {
  const res = await getPool().query(
    `UPDATE requests SET status = 'rejected', updated_at = now()
       WHERE status IN ('pending','approved','queued')`,
  );
  return res.rowCount ?? 0;
}
