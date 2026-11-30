import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { ApiClient, REFUSAL_RETRIES } from './api';
import refusals from './contracts/sdk-refusals.contract.json';

// jsdom's Blob has no .text(); read it via FileReader instead.
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('ApiClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('constructor', () => {
    it('should prepend API key to path', () => {
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      fetchMock.mockResolvedValueOnce({ ok: true, text: () => Promise.resolve('{}') });

      client.getRules();

      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.cuped.io/pk_live_abc123/rules',
        expect.any(Object)
      );
    });
  });

  describe('getRules', () => {
    it('fetches the rules file with a plain GET, which needs no CORS preflight', async () => {
      const rules = { version: 1, experiments: [], holdout: null, promoted: [] };
      fetchMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify(rules)),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = await client.getRules();

      expect(result).toEqual(rules);
      expect(fetchMock).toHaveBeenCalledWith('https://api.cuped.io/pk_live_abc123/rules', {
        method: 'GET',
        headers: undefined,
        body: undefined,
        signal: expect.any(AbortSignal),
      });
    });

    it('should throw error on failed request', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve('Internal Server Error'),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.getRules()).rejects.toThrow(
        'API request failed: 500 Internal Server Error'
      );
    });
  });

  describe('linkIdentity', () => {
    it('sends JSON with its Content-Type and no X-API-Key header', async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, text: () => Promise.resolve('{}') });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      await client.linkIdentity('user-123', 'device-456', 'device');

      expect(fetchMock).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ headers: { 'Content-Type': 'application/json' } })
      );
    });
  });

  describe('debug mode', () => {
    it('should log requests when debug is enabled', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      fetchMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ experiments: [] })),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io', true);
      await client.getRules();

      expect(consoleSpy).toHaveBeenCalled();
    });

    it('should not log when debug is disabled', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      fetchMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ experiments: [] })),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io', false);
      await client.getRules();

      expect(consoleSpy).not.toHaveBeenCalled();
    });
  });

  describe('empty response handling', () => {
    it('should handle empty response body', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(''),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = await client.linkIdentity('user-123', 'device-456', 'device');

      // Should return empty object for empty response
      expect(result).toEqual({});
    });
  });

  describe('trackEventsBeacon', () => {
    it('should send events to /events using sendBeacon', () => {
      const sendBeaconMock = vi.fn().mockReturnValue(true);
      Object.defineProperty(navigator, 'sendBeacon', {
        value: sendBeaconMock,
        writable: true,
        configurable: true,
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = client.trackEventsBeacon([{ user_id: 'user-123', event_type: 'pageview' }]);

      expect(result).toBe(true);
      expect(sendBeaconMock).toHaveBeenCalledWith(
        'https://api.cuped.io/pk_live_abc123/events',
        expect.any(Blob)
      );
    });

    it('should POST the { events: [...] } array envelope', async () => {
      let capturedBlob: Blob | undefined;
      const sendBeaconMock = vi.fn((_url: string, blob: Blob) => {
        capturedBlob = blob;
        return true;
      });
      Object.defineProperty(navigator, 'sendBeacon', {
        value: sendBeaconMock,
        writable: true,
        configurable: true,
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const events = [
        { user_id: 'user-123', event_type: 'add_to_cart', metadata: { value: 49.99 } },
        { user_id: 'user-123', event_type: 'pageview' },
      ];
      client.trackEventsBeacon(events);

      expect(capturedBlob?.type).toBe('text/plain');
      const body = JSON.parse(await readBlob(capturedBlob!));
      expect(body).toEqual({ events });
    });

    it('should wrap a single event as an array of one', async () => {
      let capturedBlob: Blob | undefined;
      const sendBeaconMock = vi.fn((_url: string, blob: Blob) => {
        capturedBlob = blob;
        return true;
      });
      Object.defineProperty(navigator, 'sendBeacon', {
        value: sendBeaconMock,
        writable: true,
        configurable: true,
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const assignments = [{ experiment_id: 'exp-1', variant_id: 'variant-1' }];
      client.trackEventsBeacon([
        { user_id: 'user-123', event_type: 'purchase', experiment_assignments: assignments },
      ]);

      const body = JSON.parse(await readBlob(capturedBlob!));
      expect(body.events).toHaveLength(1);
      expect(body.events[0].experiment_assignments).toEqual(assignments);
    });

    it('should not send when given an empty array', () => {
      const sendBeaconMock = vi.fn().mockReturnValue(true);
      Object.defineProperty(navigator, 'sendBeacon', {
        value: sendBeaconMock,
        writable: true,
        configurable: true,
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = client.trackEventsBeacon([]);

      expect(result).toBe(true);
      expect(sendBeaconMock).not.toHaveBeenCalled();
    });

    it('should fall back to fetch when sendBeacon is not available', () => {
      // @ts-expect-error - intentionally testing missing sendBeacon
      delete navigator.sendBeacon;

      fetchMock.mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve(''),
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = client.trackEventsBeacon([{ user_id: 'user-123', event_type: 'pageview' }]);

      expect(result).toBe(true);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.cuped.io/pk_live_abc123/events',
        expect.objectContaining({
          method: 'POST',
          keepalive: true,
        })
      );
    });

    it('should return false when sendBeacon fails', () => {
      const sendBeaconMock = vi.fn().mockReturnValue(false);
      Object.defineProperty(navigator, 'sendBeacon', {
        value: sendBeaconMock,
        writable: true,
        configurable: true,
      });

      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');
      const result = client.trackEventsBeacon([{ user_id: 'user-123', event_type: 'pageview' }]);

      expect(result).toBe(false);
    });
  });

  // flame#40: a beacon never sees ember's answer; a keepalive fetch does.
  describe('sendEvents', () => {
    const events = [{ user_id: 'user-123', event_type: 'pageview' }];

    it('POSTs the envelope as a keepalive text/plain request and reports a 2xx as sent', async () => {
      fetchMock.mockResolvedValueOnce({ ok: true, status: 204, text: () => Promise.resolve('') });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'sent' });

      expect(fetchMock).toHaveBeenCalledWith('https://api.cuped.io/pk_live_abc123/events', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ events }),
        keepalive: true,
        signal: expect.any(AbortSignal),
      });
    });

    it.each([500, 503, 408, 429])('reports a %i as worth retrying', async (status) => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status,
        headers: new Headers(),
        text: () => Promise.resolve(''),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'retry' });
    });

    // flame#69: after an outage, browsers that wait as ember asks do not all come back at once.
    it.each([
      ['seconds', '120', 120_000],
      ['an HTTP date', 'Sun, 29 Nov 2026 12:00:30 GMT', 30_000],
      ['a date already past', 'Sun, 29 Nov 2026 11:59:00 GMT', 0],
    ])('reports how long ember asks it to wait, given in %s', async (_, retryAfter, ms) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-29T12:00:00Z'));
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers({ 'Retry-After': retryAfter }),
        text: () => Promise.resolve('{"code":"ingest_unavailable"}'),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({
        delivery: 'retry',
        retryAfterMs: ms,
      });
    });

    it.each(['', 'soon', '-5'])('ignores a Retry-After of %j', async (retryAfter) => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 503,
        headers: new Headers({ 'Retry-After': retryAfter }),
        text: () => Promise.resolve(''),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'retry' });
    });

    it('reports a network error as worth retrying', async () => {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'retry' });
    });

    it('reports a request ember never answers as worth retrying, once the limit passes', async () => {
      // Like a real fetch: pending until its signal aborts.
      fetchMock.mockImplementationOnce(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          })
      );
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io', false, 20);

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'retry' });
    });

    it.each([
      [400, '{"error":"invalid event"}'],
      [401, '{"error":"invalid api key"}'],
      [402, '{"error":"quota_exceeded","code":"quota_exceeded"}'],
      [403, '{"error":"origin_not_allowed","code":"origin_not_allowed"}'],
    ])('reports a %i as refused, and says why in debug mode', async (status, body) => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status,
        headers: new Headers(),
        text: () => Promise.resolve(body),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io', true);

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'refused' });

      expect(consoleSpy).toHaveBeenCalledWith(
        '[Flame]',
        `ember refused 1 event (${status}), dropping:`,
        body
      );
    });

    // `contracts/sdk-refusals.contract.json` is a byte-identical copy of
    // ember's `crates/ember-core/tests/contracts/sdk_refusals.json` (ember#364),
    // which ember checks in `sdk_refusals_match_the_flame_contract`.
    it('knows every refusal code ember lists, and which are worth retrying', () => {
      const listed = Object.fromEntries(refusals.refusals.map((r) => [r.code, r.retry]));
      expect(REFUSAL_RETRIES).toEqual(listed);
      expect(REFUSAL_RETRIES.rate_limited).toBe(true);
      expect(REFUSAL_RETRIES.ingest_unavailable).toBe(true);
    });

    it.each(refusals.refusals)(
      'reports a $status $code as retry: $retry',
      async ({ code, status, retry }) => {
        fetchMock.mockResolvedValueOnce({
          ok: false,
          status,
          headers: new Headers(),
          text: () => Promise.resolve(JSON.stringify({ error: 'any prose', code })),
        });
        const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

        await expect(client.sendEvents(events)).resolves.toEqual({
          delivery: retry ? 'retry' : 'refused',
        });
      }
    );

    it('goes by the code, not the status, when ember sends one', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: () => Promise.resolve('{"error":"no","code":"invalid_api_key"}'),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'refused' });
    });

    it('says nothing about a refusal outside debug mode', async () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 402,
        text: () => Promise.resolve('{"error":"quota_exceeded"}'),
      });
      const client = new ApiClient('pk_live_abc123', 'https://api.cuped.io');

      await expect(client.sendEvents(events)).resolves.toEqual({ delivery: 'refused' });

      expect(consoleSpy).not.toHaveBeenCalled();
    });
  });
});
