import type { RequestDTO } from '../lib/api';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Requested',
  approved: 'Approved',
  queued: 'Up next',
  rejected: 'Rejected',
  played: 'Played',
  skipped: 'Skipped',
};

export function QueueItem({
  request,
  onUpvote,
  showVotes = true,
}: {
  request: RequestDTO;
  onUpvote?: (id: string) => void;
  showVotes?: boolean;
}) {
  const t = request.track;
  return (
    <div className="track">
      {t.albumArtUrl ? <img className="art" src={t.albumArtUrl} alt="" /> : <div className="art" />}
      <div className="meta">
        <div className="title">{t.title}</div>
        <div className="artist">{t.artist}</div>
        <div className="small muted" style={{ marginTop: 2 }}>
          <span className={`badge ${request.status}`}>{STATUS_LABEL[request.status] ?? request.status}</span>{' '}
          · by {request.requestedBy}
        </div>
      </div>
      {showVotes && onUpvote && (
        <div className="votes">
          <button className="vote-btn" aria-label="Upvote" onClick={() => onUpvote(request.id)}>
            ▲
          </button>
          <span className="count">{request.voteCount}</span>
        </div>
      )}
      {showVotes && !onUpvote && (
        <div className="votes">
          <span className="count">{request.voteCount}</span>
          <span className="small muted">votes</span>
        </div>
      )}
    </div>
  );
}
