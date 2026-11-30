import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { TrackingManager } from './tracking';
import type { StoredAssignment } from './types';
import type { ApiClient } from './api';

describe('TrackingManager', () => {
  let mockApiClient: ApiClient;

  beforeEach(() => {
    document.body.innerHTML = '';
    mockApiClient = {
      trackEventsBeacon: vi.fn().mockReturnValue(true),
    } as unknown as ApiClient;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('registerAssignment', () => {
    it('should register an assignment', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });
      const assignment: StoredAssignment = {
        experimentId: 'exp-1',
        variantId: 'variant-1',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      };

      manager.registerAssignment(assignment);

      // Assignment is stored internally - verify by checking getExperimentAssignments
      const assignments = manager.getExperimentAssignments();
      expect(assignments).toContainEqual({ experiment_id: 'exp-1', variant_id: 'variant-1' });
    });
  });

  describe('debug mode', () => {
    it('should log when debug is enabled', () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const manager = new TrackingManager(mockApiClient, 'user-123', {
        debug: true,
        enableBatching: false,
      });
      manager.track('test_event');

      expect(consoleSpy).toHaveBeenCalled();
    });
  });

  // ============================================================================
  // Event Tracking Tests
  // ============================================================================

  describe('getExperimentAssignments', () => {
    it('should return empty array when no assignments registered', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      const assignments = manager.getExperimentAssignments();

      expect(assignments).toEqual([]);
    });

    it('should return all registered experiment assignments', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      const assignment1: StoredAssignment = {
        experimentId: 'exp-1',
        variantId: 'variant-1',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      };
      const assignment2: StoredAssignment = {
        experimentId: 'exp-2',
        variantId: 'variant-2',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      };

      manager.registerAssignment(assignment1);
      manager.registerAssignment(assignment2);

      const assignments = manager.getExperimentAssignments();

      expect(assignments).toHaveLength(2);
      expect(assignments).toContainEqual({ experiment_id: 'exp-1', variant_id: 'variant-1' });
      expect(assignments).toContainEqual({ experiment_id: 'exp-2', variant_id: 'variant-2' });
    });
  });

  describe('track', () => {
    it('should track event without assignments', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('pageview');

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'pageview',
          metadata: expect.objectContaining({
            url: expect.any(String),
            path: expect.any(String),
          }),
        }),
      ]);
    });

    it('should include metadata when provided', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('add_to_cart', { product_id: 'prod-123', value: 49.99 });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'add_to_cart',
          metadata: expect.objectContaining({ product_id: 'prod-123', value: 49.99 }),
        }),
      ]);
    });

    it('should include experiment assignments when registered', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      const assignment: StoredAssignment = {
        experimentId: 'exp-1',
        variantId: 'variant-1',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      };
      manager.registerAssignment(assignment);

      manager.track('click', { element: '#button' });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'click',
          metadata: expect.objectContaining({ element: '#button' }),
          experiment_assignments: [{ experiment_id: 'exp-1', variant_id: 'variant-1' }],
        }),
      ]);
    });

    it('should include multiple experiment assignments', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.registerAssignment({
        experimentId: 'exp-1',
        variantId: 'variant-1',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      });
      manager.registerAssignment({
        experimentId: 'exp-2',
        variantId: 'variant-2',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      });

      manager.track('purchase', { order_id: 'order-123' });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'purchase',
          metadata: expect.objectContaining({ order_id: 'order-123' }),
          experiment_assignments: expect.arrayContaining([
            { experiment_id: 'exp-1', variant_id: 'variant-1' },
            { experiment_id: 'exp-2', variant_id: 'variant-2' },
          ]),
        }),
      ]);
    });

    it('should log when debug mode is enabled', () => {
      const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const manager = new TrackingManager(mockApiClient, 'user-123', {
        debug: true,
        enableBatching: false,
      });
      manager.track('pageview');

      expect(consoleSpy).toHaveBeenCalledWith(
        '[Flame] Tracking:',
        expect.objectContaining({
          eventType: 'pageview',
          experimentAssignments: 0,
        })
      );
    });

    it('should auto-enrich with url, path, title, and referrer', () => {
      Object.defineProperty(window, 'location', {
        value: {
          pathname: '/products/widget',
          href: 'https://example.com/products/widget',
        },
        writable: true,
      });
      Object.defineProperty(document, 'title', { value: 'Widget Page', writable: true });
      Object.defineProperty(document, 'referrer', { value: 'https://google.com', writable: true });

      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });
      manager.track('add_to_cart', { product_id: 'widget-123' });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'add_to_cart',
          metadata: expect.objectContaining({
            url: 'https://example.com/products/widget',
            path: '/products/widget',
            title: 'Widget Page',
            referrer: 'https://google.com',
            product_id: 'widget-123',
          }),
        }),
      ]);
    });

    it('should allow user metadata to override auto-enriched values', () => {
      Object.defineProperty(window, 'location', {
        value: {
          pathname: '/products/widget',
          href: 'https://example.com/products/widget',
        },
        writable: true,
      });

      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });
      // User can override the auto-enriched url if needed (e.g., for SPAs with virtual URLs)
      manager.track('checkout', {
        url: 'https://example.com/checkout/step-2',
        cart_id: 'cart-123',
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'checkout',
          metadata: expect.objectContaining({
            url: 'https://example.com/checkout/step-2',
            cart_id: 'cart-123',
          }),
        }),
      ]);
    });
  });

  describe('trackPageview', () => {
    it('should track pageview with path and title', () => {
      // Mock window.location
      Object.defineProperty(window, 'location', {
        value: {
          pathname: '/products/widget',
          href: 'https://example.com/products/widget',
        },
        writable: true,
      });

      // Mock document.title
      Object.defineProperty(document, 'title', {
        value: 'Widget Product Page',
        writable: true,
      });

      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });
      manager.trackPageview();

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'pageview',
          metadata: expect.objectContaining({
            path: '/products/widget',
            url: 'https://example.com/products/widget',
            title: 'Widget Product Page',
          }),
        }),
      ]);
    });

    it('should include experiment assignments in pageview', () => {
      Object.defineProperty(window, 'location', {
        value: {
          pathname: '/checkout',
          href: 'https://example.com/checkout',
        },
        writable: true,
      });

      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });
      manager.registerAssignment({
        experimentId: 'checkout-exp',
        variantId: 'variant-b',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      });

      manager.trackPageview();

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'pageview',
          metadata: expect.objectContaining({ path: '/checkout' }),
          experiment_assignments: [{ experiment_id: 'checkout-exp', variant_id: 'variant-b' }],
        }),
      ]);
    });
  });

  describe('track named events', () => {
    it('should track add_to_cart event', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('add_to_cart', {
        product_id: 'prod-123',
        product_name: 'Widget Pro',
        value: 49.99,
        quantity: 2,
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'add_to_cart',
          metadata: expect.objectContaining({
            product_id: 'prod-123',
            product_name: 'Widget Pro',
            value: 49.99,
            quantity: 2,
          }),
        }),
      ]);
    });

    it('should track purchase event', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('purchase', {
        order_id: 'order-456',
        total: 199.99,
        currency: 'USD',
        items: ['prod-1', 'prod-2'],
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'purchase',
          metadata: expect.objectContaining({
            order_id: 'order-456',
            total: 199.99,
            currency: 'USD',
            items: ['prod-1', 'prod-2'],
          }),
        }),
      ]);
    });

    it('should track checkout event with experiment assignments', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.registerAssignment({
        experimentId: 'checkout-flow',
        variantId: 'simplified',
        userId: 'user-123',
        assignedAt: '2024-01-01T00:00:00Z',
      });

      manager.track('checkout', {
        cart_id: 'cart-789',
        item_count: 3,
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'checkout',
          metadata: expect.objectContaining({ cart_id: 'cart-789', item_count: 3 }),
          experiment_assignments: [{ experiment_id: 'checkout-flow', variant_id: 'simplified' }],
        }),
      ]);
    });

    it('should track view_item event', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('view_item', {
        product_id: 'prod-999',
        category: 'electronics',
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'view_item',
          metadata: expect.objectContaining({ product_id: 'prod-999', category: 'electronics' }),
        }),
      ]);
    });

    it('should track remove_from_cart event', () => {
      const manager = new TrackingManager(mockApiClient, 'user-123', { enableBatching: false });

      manager.track('remove_from_cart', {
        product_id: 'prod-123',
        quantity: 1,
      });

      expect(mockApiClient.trackEventsBeacon).toHaveBeenCalledWith([
        expect.objectContaining({
          user_id: 'user-123',
          event_type: 'remove_from_cart',
          metadata: expect.objectContaining({ product_id: 'prod-123', quantity: 1 }),
        }),
      ]);
    });
  });
});

// ember rejects a whole /events envelope over one malformed $assignment
// (measured on dev, 2026-10-15), pageview included. So flame drops a record
// ember would refuse rather than send it (flame#46).
describe('recordAssignment drops a record ember would refuse', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sendSpy = () => {
    const trackEventsBeacon = vi.fn(() => true);
    const manager = new TrackingManager({ trackEventsBeacon } as unknown as ApiClient, 'user-123', {
      enableBatching: false,
    });
    return { manager, trackEventsBeacon };
  };

  it('sends a well-formed record', () => {
    const { manager, trackEventsBeacon } = sendSpy();
    expect(manager.recordAssignment('exp-1', 'var-1')).toBe(true);
    expect(trackEventsBeacon).toHaveBeenCalledTimes(1);
  });

  it('tells the caller once the browser accepts the record, and not before', () => {
    const trackEventsBeacon = vi.fn(() => true);
    const manager = new TrackingManager({ trackEventsBeacon } as unknown as ApiClient, 'user-123', {
      flushIntervalMs: 60_000,
    });
    const onSent = vi.fn();
    manager.recordAssignment('exp-1', 'var-1', {}, onSent);
    expect(onSent).not.toHaveBeenCalled();
    manager.flush();
    expect(onSent).toHaveBeenCalledOnce();
    manager.discard();
  });

  it('does not tell the caller when the browser refuses an unbatched record', () => {
    const trackEventsBeacon = vi.fn(() => false);
    const manager = new TrackingManager({ trackEventsBeacon } as unknown as ApiClient, 'user-123', {
      enableBatching: false,
    });
    const onSent = vi.fn();
    manager.recordAssignment('exp-1', 'var-1', {}, onSent);
    expect(onSent).not.toHaveBeenCalled();
  });

  it.each([
    ['an empty experiment id', '', 'var-1', {}],
    ['an empty variant id', 'exp-1', '', {}],
    ['metadata over 4 KB', 'exp-1', 'var-1', { context: { blob: 'x'.repeat(5000) } }],
    // ember counts bytes: 2,100 two-byte characters are 4,200 bytes.
    [
      'metadata over 4 KB in bytes but not characters',
      'exp-1',
      'var-1',
      { context: { blob: 'é'.repeat(2100) } },
    ],
  ])('drops a record with %s, with a warning', (_case, experimentId, variantId, extras) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { manager, trackEventsBeacon } = sendSpy();
    expect(manager.recordAssignment(experimentId, variantId, extras)).toBe(false);
    expect(trackEventsBeacon).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });
});

// ember dedupes a resent event by its id (flame#69, ember#446), so the id and
// the time travel with the event from the moment it is made.
describe('every event carries an id and the time it happened', () => {
  const made = new Date('2026-11-29T12:00:00.000Z');
  // The UUIDv7 layout: 48 bits of Unix ms, then version 7, then the variant.
  const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const msOf = (id: string) => parseInt(id.replace(/-/g, '').slice(0, 12), 16);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(made);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['a tracked event', (m: TrackingManager) => m.track('pageview')],
    ['an exposure', (m: TrackingManager) => m.recordAssignment('exp-1', 'var-1')],
  ])('%s gets a UUIDv7 dated when it was made, and occurred_at', (_, make) => {
    const trackEventsBeacon = vi.fn(() => true);
    const manager = new TrackingManager({ trackEventsBeacon } as unknown as ApiClient, 'user-123', {
      enableBatching: false,
    });

    make(manager);
    make(manager);

    const [[[first]], [[second]]] = trackEventsBeacon.mock.calls as unknown as [
      [{ id: string; occurred_at: string }],
    ][];
    expect(first.id).toMatch(UUID_V7);
    expect(msOf(first.id)).toBe(made.getTime());
    expect(first.occurred_at).toBe('2026-11-29T12:00:00.000Z');
    expect(second.id).toMatch(UUID_V7);
    expect(second.id).not.toBe(first.id);
  });
});
