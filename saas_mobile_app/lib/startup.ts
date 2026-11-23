/**
 * "The app is showing" signal (speed work 2026-11-23). Set once when the splash is gone (or on a warm
 * resume). Work that is not needed for the first screen — push registration, live-ticket sync, offline
 * photo upload, unread count — waits for it, so the JS thread spends start-up drawing the home.
 */
import { useEffect, useState } from 'react';

let done = false;
const listeners = new Set<() => void>();

export function markStartupDone() {
  if (done) return;
  done = true;
  for (const l of [...listeners]) l();
  listeners.clear();
}

export function isStartupDone() {
  return done;
}

/** Run `fn` once the app is showing, `delayMs` later. Returns a cancel function. */
export function afterStartup(fn: () => void, delayMs = 0): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    timer = setTimeout(() => !cancelled && fn(), delayMs);
  };
  if (done) run();
  else listeners.add(run);
  return () => {
    cancelled = true;
    listeners.delete(run);
    if (timer) clearTimeout(timer);
  };
}

/**
 * true once the app is showing (plus `delayMs`). A component mounted after start-up is ready at once —
 * the delay only spaces out work during start-up itself.
 */
export function useStartupDone(delayMs = 0): boolean {
  const [ready, setReady] = useState(done);
  useEffect(() => {
    if (ready) return;
    return afterStartup(() => setReady(true), delayMs);
  }, [ready, delayMs]);
  return ready;
}
