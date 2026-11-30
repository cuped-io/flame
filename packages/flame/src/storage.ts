import type { CreateEventRequest } from './types';

/**
 * Default maximum number of events to store offline
 *
 * 500 since flame#69, up from 100. Every batch sent by beacon is now stored
 * too, until a fetch is seen to land, so the store fills faster. At about
 * 200-700 bytes an event, 500 is about 100-350 KB of the ~5 MB of
 * localStorage the site's own code shares, and ten full batches of room
 * before an outage starts to drop the oldest.
 */
export const DEFAULT_MAX_OFFLINE_EVENTS = 500;

/**
 * Default TTL for offline events in milliseconds (24 hours)
 */
export const DEFAULT_OFFLINE_TTL_MS = 86400000;

/**
 * Storage key prefix for offline events
 */
const STORAGE_KEY_PREFIX = 'flame_offline_';

/**
 * Stored event with timestamp for TTL filtering
 */
export interface StoredEvent {
  event: CreateEventRequest;
  timestamp: number;
}

/**
 * Simple hash function to create a short key from DSN
 */
function hashDsn(dsn: string): string {
  let hash = 0;
  for (let i = 0; i < dsn.length; i++) {
    const char = dsn.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36);
}

/**
 * Offline storage for events when network requests fail
 *
 * Features:
 * - Storage key namespaced by DSN hash to avoid collisions
 * - Silently fails if localStorage unavailable (SSR, private browsing)
 * - Discards oldest events when over limit (FIFO)
 * - Filters expired events on load
 */
export class OfflineStorage {
  private storageKey: string;
  private maxEvents: number;
  private ttlMs: number;

  constructor(dsn: string, maxEvents = DEFAULT_MAX_OFFLINE_EVENTS, ttlMs = DEFAULT_OFFLINE_TTL_MS) {
    this.storageKey = STORAGE_KEY_PREFIX + hashDsn(dsn);
    this.maxEvents = maxEvents;
    this.ttlMs = ttlMs;
  }

  /**
   * Check if localStorage is available
   */
  isAvailable(): boolean {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      return false;
    }

    try {
      const testKey = '__flame_storage_test__';
      localStorage.setItem(testKey, 'test');
      localStorage.removeItem(testKey);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Save events to localStorage
   *
   * New events are appended to existing ones.
   * If the total exceeds maxEvents, oldest events are discarded (FIFO).
   */
  save(events: CreateEventRequest[]): void {
    if (!this.isAvailable() || events.length === 0) {
      return;
    }

    try {
      const now = Date.now();
      const newStored: StoredEvent[] = events.map((event) => ({
        event,
        timestamp: now,
      }));

      // Load existing events (already filters expired)
      this.write([...this.loadStored(), ...newStored]);
    } catch {
      // Silently fail - localStorage might be full or unavailable
    }
  }

  /**
   * The oldest stored events, at most `limit`, left in place
   *
   * For a send that may take a while: they stay stored until
   * {@link remove}, so a page that closes mid-send loses none of them.
   * Events whose id is in `except` are passed over, though still stored.
   */
  peek(limit: number, except: ReadonlySet<string> = new Set()): StoredEvent[] {
    return this.loadStored()
      .filter((item) => !item.event.id || !except.has(item.event.id))
      .slice(0, limit);
  }

  /**
   * Remove events from {@link peek} once they need no further send
   *
   * Events saved since are kept.
   */
  remove(sent: StoredEvent[]): void {
    if (!this.isAvailable() || sent.length === 0) {
      return;
    }

    try {
      const toRemove = sent.map((item) => JSON.stringify(item));
      this.write(
        this.loadStored().filter((item) => {
          const i = toRemove.indexOf(JSON.stringify(item));
          if (i === -1) return true;
          toRemove.splice(i, 1);
          return false;
        })
      );
    } catch {
      // Silently fail - localStorage might be full or unavailable
    }
  }

  /**
   * Store events, oldest first, keeping the newest maxEvents (FIFO eviction)
   */
  private write(stored: StoredEvent[]): void {
    localStorage.setItem(this.storageKey, JSON.stringify(stored.slice(-this.maxEvents)));
  }

  /**
   * Load events from localStorage
   *
   * Filters out expired events based on TTL.
   */
  load(): CreateEventRequest[] {
    return this.loadStored().map((stored) => stored.event);
  }

  /**
   * Load stored events with timestamps (for internal use)
   */
  private loadStored(): StoredEvent[] {
    if (!this.isAvailable()) {
      return [];
    }

    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) {
        return [];
      }

      const stored: StoredEvent[] = JSON.parse(raw);
      const now = Date.now();

      // Filter expired events
      return stored.filter((item) => now - item.timestamp < this.ttlMs);
    } catch {
      return [];
    }
  }

  /**
   * Clear all stored events
   */
  clear(): void {
    if (!this.isAvailable()) {
      return;
    }

    try {
      localStorage.removeItem(this.storageKey);
    } catch {
      // Silently fail
    }
  }

  /**
   * Get the number of stored events
   */
  count(): number {
    return this.loadStored().length;
  }
}
