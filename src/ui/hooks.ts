import { useEffect, useState } from 'react';

/** Re-render periodically for growth countdowns and offline-derived status. */
export function useNow(intervalMs = 500): number {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export type DayPhase = 'day' | 'dawn' | 'dusk' | 'night';

export function getDayPhase(date: Date): DayPhase {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour >= 21 || hour < 5) return 'night';
  if (hour >= 5 && hour < 7.5) return 'dawn';
  if (hour >= 17.5 && hour < 21) return 'dusk';
  return 'day';
}

/** Purely visual ambience; gameplay growth always uses real timestamps. */
export function useDayPhase(enabled: boolean): DayPhase {
  const now = useNow(60_000);
  if (!enabled) return 'day';
  return getDayPhase(new Date(now));
}

export function formatLastSaved(lastSavedAt: number | null, now: number): string {
  if (lastSavedAt === null) return 'Not saved yet';
  const seconds = Math.max(0, Math.floor((now - lastSavedAt) / 1000));
  if (seconds < 8) return 'Saved just now';
  if (seconds < 60) return `Saved ${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Saved ${minutes}m ago`;
  return `Saved at ${new Date(lastSavedAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}
