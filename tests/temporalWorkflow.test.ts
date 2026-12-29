const mockFetchSupplierAHotels = jest.fn();
const mockFetchSupplierBHotels = jest.fn();
let capturedProxyOptions: Record<string, unknown> | undefined;
let registeredCancelHandler: (() => void) | undefined;

class MockCancellationError extends Error {
  constructor(message = 'Cancelled') {
    super(message);
    this.name = 'CancelledFailure';
  }
}

class MockCancellationScope {
  cancelled = false;
  consideredCancelled = false;
  private resolveCancel!: () => void;
  cancelRequested: Promise<void>;

  constructor() {
    this.cancelRequested = new Promise((resolve) => {
      this.resolveCancel = resolve;
    });
  }

  static current() {
    return new MockCancellationScope();
  }

  run<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }

  cancel() {
    if (!this.cancelled) {
      this.cancelled = true;
      this.consideredCancelled = true;
      this.resolveCancel();
    }
  }
}

jest.mock('@temporalio/workflow', () => ({
  ActivityCancellationType: { TRY_CANCEL: 'TRY_CANCEL' },
  CancellationScope: MockCancellationScope,
  defineSignal: (name: string) => ({ name }),
  isCancellation: (err: unknown) => err instanceof MockCancellationError,
  setHandler: (_signal: unknown, handler: () => void) => {
    registeredCancelHandler = handler;
  },
  sleep: (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    }),
  proxyActivities: (options: Record<string, unknown>) => {
    capturedProxyOptions = options;
    return {
      fetchSupplierAHotels: (...args: unknown[]) => mockFetchSupplierAHotels(...args),
      fetchSupplierBHotels: (...args: unknown[]) => mockFetchSupplierBHotels(...args),
    };
  },
}));

// Load after jest.mock so esbuild does not hoist the import above the mock factory.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { hotelRateComparatorWorkflow } = require('../worker/src/workflows') as typeof import('../worker/src/workflows');

describe('Temporal hotelRateComparatorWorkflow unit verification', () => {
  beforeEach(() => {
    mockFetchSupplierAHotels.mockReset();
    mockFetchSupplierBHotels.mockReset();
    registeredCancelHandler = undefined;
  });

  it('configures Temporal retry policy and 5s activity timeout', () => {
    expect(capturedProxyOptions).toBeDefined();
    expect(capturedProxyOptions?.startToCloseTimeout).toBe('5 seconds');
    expect(capturedProxyOptions?.scheduleToCloseTimeout).toBe('5 seconds');
    expect(capturedProxyOptions?.retry).toEqual(
      expect.objectContaining({
        maximumAttempts: 3,
      }),
    );
  });

  it('executes Supplier A and B in parallel and selects the lower price', async () => {
    mockFetchSupplierAHotels.mockResolvedValue({
      supplier: 'supplierA',
      hotels: [{ hotelId: 'a1', name: 'Park Hotel', price: 210 }],
      attempts: 1,
    });
    mockFetchSupplierBHotels.mockResolvedValue({
      supplier: 'supplierB',
      hotels: [{ hotelId: 'b1', name: 'River Hotel', price: 185 }],
      attempts: 1,
    });

    const result = await hotelRateComparatorWorkflow({
      city: 'New York',
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      searchId: 'wf-1',
      supplierBaseUrl: 'http://127.0.0.1:4000',
    });

    expect(result.status).toBe('found');
    expect(result.supplier).toBe('supplierB');
    expect(result.price).toBe(185);
    expect(result.executionMode).toBe('temporal');
    expect(typeof registeredCancelHandler).toBe('function');
  });

  it('handles tie deterministically by selecting Supplier A', async () => {
    mockFetchSupplierAHotels.mockResolvedValue({
      supplier: 'supplierA',
      hotels: [{ hotelId: 'a1', name: 'Grand A', price: 200 }],
      attempts: 1,
    });
    mockFetchSupplierBHotels.mockResolvedValue({
      supplier: 'supplierB',
      hotels: [{ hotelId: 'b1', name: 'Grand B', price: 200 }],
      attempts: 1,
    });

    const result = await hotelRateComparatorWorkflow({
      city: 'Chicago',
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      searchId: 'wf-tie',
      supplierBaseUrl: 'http://127.0.0.1:4000',
    });

    expect(result.status).toBe('found');
    expect(result.supplier).toBe('supplierA');
    expect(result.price).toBe(200);
  });

  it('returns empty and error outcomes accurately', async () => {
    mockFetchSupplierAHotels.mockResolvedValue({ supplier: 'supplierA', hotels: [], attempts: 1 });
    mockFetchSupplierBHotels.mockResolvedValue({ supplier: 'supplierB', hotels: [], attempts: 1 });

    const emptyResult = await hotelRateComparatorWorkflow({
      city: 'Rome',
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      searchId: 'wf-empty',
      supplierBaseUrl: 'http://127.0.0.1:4000',
    });
    expect(emptyResult.status).toBe('empty');
    expect(emptyResult.message).toBe('No hotels found');

    mockFetchSupplierAHotels.mockRejectedValue(new Error('HTTP 500'));
    mockFetchSupplierBHotels.mockRejectedValue(new Error('HTTP 503'));

    const errResult = await hotelRateComparatorWorkflow({
      city: 'Rome',
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      searchId: 'wf-err',
      supplierBaseUrl: 'http://127.0.0.1:4000',
    });
    expect(errResult.status).toBe('error');
  });

  it('stops gracefully when cancelSearch signal is received mid-flight', async () => {
    mockFetchSupplierAHotels.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new MockCancellationError()), 30);
        }),
    );
    mockFetchSupplierBHotels.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new MockCancellationError()), 30);
        }),
    );

    const workflowPromise = hotelRateComparatorWorkflow({
      city: 'Berlin',
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      searchId: 'wf-cancel',
      supplierBaseUrl: 'http://127.0.0.1:4000',
    });

    registeredCancelHandler?.();
    const result = await workflowPromise;

    expect(result.status).toBe('cancelled');
    expect(result.message).toBe('Search cancelled');
  });
});
