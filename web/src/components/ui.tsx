import { useCallback, useState, type ReactNode } from 'react';

export function Spinner() {
  return <div className="spinner" role="status" aria-label="Loading" />;
}

export function Notice({ kind = 'info', children }: { kind?: 'error' | 'ok' | 'info'; children: ReactNode }) {
  return <div className={`notice ${kind}`}>{children}</div>;
}

/** Decorative fireworks dots for hero/landing. */
export function Fireworks({ count = 14 }: { count?: number }) {
  const colors = ['#F5C542', '#B31942', '#005ED9', '#ffffff'];
  const dots = Array.from({ length: count }, (_, i) => {
    const top = (i * 37) % 90;
    const left = (i * 53) % 96;
    const delay = (i % 7) * 0.35;
    const color = colors[i % colors.length];
    return (
      <span
        key={i}
        style={{ top: `${top}%`, left: `${left}%`, background: color, animationDelay: `${delay}s` }}
      />
    );
  });
  return <div className="fireworks" aria-hidden>{dots}</div>;
}

export function useToast(): { node: ReactNode; show: (msg: string) => void } {
  const [msg, setMsg] = useState<string | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout((show as any)._t);
    (show as any)._t = window.setTimeout(() => setMsg(null), 2600);
  }, []);
  const node = msg ? <div className="toast">{msg}</div> : null;
  return { node, show };
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
