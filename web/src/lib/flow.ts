import type { PublicConfig, SessionState } from './api';

/** Decide the next step of the request flow based on config + session. */
export function nextRequestStep(
  config: PublicConfig | null,
  session: SessionState | null,
): string {
  if (config?.requireMusicTos && !session?.tosAccepted) return '/rules';
  if (!session?.nickname) return '/name';
  return '/search';
}
