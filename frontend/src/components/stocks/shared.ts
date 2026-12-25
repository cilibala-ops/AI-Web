import { useEffect, useRef, useState } from 'react';

export function usd(value: number) {
  const units = ['', 'K', 'M', 'B', 'T'];
  let index = 0;
  while (value >= 1000 && index < units.length - 1) {
    value /= 1000;
    index++;
  }
  return '$' + value.toFixed(index ? 1 : 0) + units[index];
}

export function quarter(date: string) {
  if (!date) return '待同步';
  return date.slice(0, 4) + ' Q' + Math.ceil(Number(date.slice(5, 7)) / 3);
}

export function percent(value: number | null, signed = true, unit = '%') {
  return value == null ? '—' : (signed && value > 0 ? '+' : '') + value.toFixed(2) + unit;
}

export function tone(value: number | null) {
  return !value ? 'text-ink-muted' : value > 0 ? 'text-gain' : 'text-loss';
}

// Use the prefetch snapshot immediately. Poll only while the server is warming up.
export function useSnapshot<T>(
  read: () => T | null,
  get: (options?: { silent?: boolean; force?: boolean }) => Promise<T>,
  pending: (value: T) => boolean
) {
  const [data, setData] = useState<T | null>(read);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  function replace(next: T) {
    generation.current++;
    setData(next);
    setFailed(false);
  }
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    async function load(force: boolean) {
      const request = generation.current;
      try {
        const next = await get({ silent: true, force });
        if (!alive) return;
        if (request === generation.current) {
          setData(next);
          setFailed(false);
        }
        if (pending(next)) timer = window.setTimeout(() => load(true), 15000);
      } catch {
        if (alive && request === generation.current) setFailed(true);
      }
    }
    void load(revision > 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [get, pending, revision]);
  return { data, replace, failed, retry: () => setRevision((n) => n + 1) };
}
