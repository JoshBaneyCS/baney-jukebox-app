/** Shared DTOs — kept in sync with web/src/lib/api.ts. */

export type RequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'queued'
  | 'played'
  | 'skipped';

export interface TrackDTO {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  albumArtUrl: string | null;
  durationMs: number;
  explicit: boolean;
}

export interface RequestDTO {
  id: string;
  status: RequestStatus;
  voteCount: number;
  requestedBy: string;
  track: TrackDTO;
  createdAt: string;
}

export interface NowPlayingDTO {
  track: TrackDTO | null;
  isPlaying: boolean;
  progressMs: number;
  deviceName: string | null;
}

export interface PublicConfigDTO {
  eventName: string;
  eventFullName: string;
  guestDomain: string;
  allowExplicit: boolean;
  requireMusicTos: boolean;
  requestsLocked: boolean;
  /** Whether this client is on an admin-capable host+subnet (controls UI hints). */
  adminCapable: boolean;
}
