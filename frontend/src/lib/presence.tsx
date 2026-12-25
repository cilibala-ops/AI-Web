import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { api, type PingEvent } from './api';

interface Snapshot {
  onlineCount: number;
  locations: { label: string; count: number }[];
}

const empty: Snapshot = { onlineCount: 0, locations: [] };
const Presence = createContext<
  Snapshot & {
    connected: boolean;
    lastPing: PingEvent | null;
    sendPing: typeof api.sendPresencePing;
  }
>({ ...empty, connected: false, lastPing: null, sendPing: api.sendPresencePing });

export const usePresence = () => useContext(Presence);

export function PresenceProvider({ children }: { children: ReactNode }) {
  const admin = useLocation().pathname.startsWith('/admin');
  const [snapshot, setSnapshot] = useState(empty);
  const [connected, setConnected] = useState(false);
  const [lastPing, setLastPing] = useState<PingEvent | null>(null);

  useEffect(() => {
    if (admin || typeof EventSource === 'undefined') return;
    let stream: EventSource | undefined;
    let retry: number | undefined;
    let pause: number | undefined;
    let deferTimer: number | undefined;
    let idleHandle: number | undefined;
    let delay = 1000;

    function cancelDeferredConnect() {
      if (deferTimer !== undefined) {
        clearTimeout(deferTimer);
        deferTimer = undefined;
      }
      if (idleHandle !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleHandle);
        idleHandle = undefined;
      }
    }

    function close() {
      cancelDeferredConnect();
      clearTimeout(retry);
      stream?.close();
      stream = undefined;
      setConnected(false);
      setSnapshot(empty);
    }

    function connect() {
      cancelDeferredConnect();
      if (stream || document.hidden) return;
      clearTimeout(retry);
      const source = new EventSource('/api/presence/stream');
      stream = source;
      source.addEventListener('presence', (event) => {
        if (source !== stream) return;
        try {
          const parsed = JSON.parse(event.data) as Snapshot;
          if (parsed && typeof parsed.onlineCount === 'number' && Array.isArray(parsed.locations)) {
            setSnapshot(parsed);
            setConnected(true);
            delay = 1000;
          }
        } catch {
          // Ignore malformed SSE payloads.
        }
      });
      source.addEventListener('ping', (event) => {
        if (source !== stream || document.hidden) return;
        try {
          const parsed = JSON.parse(event.data) as PingEvent;
          if (parsed && typeof parsed.id === 'string') {
            setLastPing(parsed);
          }
        } catch {
          // Ignore malformed SSE payloads.
        }
      });
      source.onerror = () => {
        if (source !== stream) return;
        close();
        if (!document.hidden) {
          retry = window.setTimeout(connect, delay + Math.random() * 500);
          delay = Math.min(30000, delay * 2);
        }
      };
    }

    function visibility() {
      clearTimeout(pause);
      if (document.hidden) pause = window.setTimeout(close, 30000);
      else connect();
    }

    // Defer initial SSE connection until after first paint / critical route data load.
    if (!document.hidden) {
      if (typeof window.requestIdleCallback === 'function') {
        idleHandle = window.requestIdleCallback(
          () => {
            idleHandle = undefined;
            connect();
          },
          { timeout: 900 }
        );
      } else {
        deferTimer = window.setTimeout(() => {
          deferTimer = undefined;
          connect();
        }, 600);
      }
    }

    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', close);
    window.addEventListener('pageshow', visibility);
    return () => {
      clearTimeout(pause);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', close);
      window.removeEventListener('pageshow', visibility);
      close();
      setLastPing(null);
    };
  }, [admin]);

  const contextValue = useMemo(
    () => ({
      ...snapshot,
      connected,
      lastPing,
      sendPing: api.sendPresencePing,
    }),
    [snapshot, connected, lastPing]
  );

  return (
    <Presence.Provider value={contextValue}>
      {children}
      {!admin && lastPing && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[45] overflow-hidden motion-reduce:hidden"
        >
          <span
            key={lastPing.id}
            className="starlight-wave absolute rounded-full border border-accent"
            style={{ left: lastPing.x * 100 + '%', top: lastPing.y * 100 + '%' }}
          />
        </div>
      )}
    </Presence.Provider>
  );
}
