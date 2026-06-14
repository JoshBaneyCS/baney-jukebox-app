import { getPool } from '../db/pool';

export interface Settings {
  requestsLocked: boolean;
}

export async function getSettings(): Promise<Settings> {
  const { rows } = await getPool().query<{ requests_locked: boolean }>(
    'SELECT requests_locked FROM settings WHERE id = 1',
  );
  return { requestsLocked: rows[0]?.requests_locked ?? false };
}

export async function setRequestsLocked(locked: boolean): Promise<Settings> {
  await getPool().query(
    'UPDATE settings SET requests_locked = $1, updated_at = now() WHERE id = 1',
    [locked],
  );
  return { requestsLocked: locked };
}
