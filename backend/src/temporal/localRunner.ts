import { pickLowestFromSupplier, selectBestHotelRate, SUPPLIER_MAX_ATTEMPTS, SUPPLIER_TIMEOUT_MS } from '../../../shared/rateSelector';
import type {
  ExecutionEvent,
  HotelRate,
  SearchHotelsResponse,
  SupplierAttemptResult,
  SupplierId,
  SupplierSimulationConfig,
  WorkflowSearchInput,
} from '../../../shared/types';

function delayWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError('Cancelled'));
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(createAbortError('Cancelled'));
    };

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function createAbortError(message: string): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function buildSupplierUrl(
  baseUrl: string,
  supplier: SupplierId,
  input: WorkflowSearchInput,
  config?: SupplierSimulationConfig,
): string {
  const url = new URL(`/${supplier}/hotels`, baseUrl);
  url.searchParams.set('city', input.city);
  url.searchParams.set('checkIn', input.checkIn);
  url.searchParams.set('checkOut', input.checkOut);
  url.searchParams.set('searchId', input.searchId);
  if (config?.mode) url.searchParams.set('mode', config.mode);
  if (typeof config?.delayMs === 'number') url.searchParams.set('delayMs', String(config.delayMs));
  if (typeof config?.priceOffset === 'number') {
    url.searchParams.set('priceOffset', String(config.priceOffset));
  }
  if (typeof config?.forcePrice === 'number') {
    url.searchParams.set('forcePrice', String(config.forcePrice));
  }
  return url.toString();
}

function parseHotelArray(payload: unknown): HotelRate[] {
  if (!Array.isArray(payload)) {
    throw new Error('Supplier returned an invalid hotel list payload.');
  }
  return payload.filter(
    (item): item is HotelRate =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as HotelRate).hotelId === 'string' &&
      typeof (item as HotelRate).name === 'string' &&
      typeof (item as HotelRate).price === 'number' &&
      Number.isFinite((item as HotelRate).price),
  );
}

interface ActivityRunOptions {
  supplier: SupplierId;
  input: WorkflowSearchInput;
  config?: SupplierSimulationConfig;
  timeoutMs: number;
  maxAttempts: number;
  workflowStartMs: number;
  userAbortSignal: AbortSignal;
  pushEvent: (event: Omit<ExecutionEvent, 'timestampMs' | 'elapsedMs'>) => void;
}

async function runSupplierWithPolicy(options: ActivityRunOptions): Promise<SupplierAttemptResult> {
  const { supplier, input, config, timeoutMs, maxAttempts, userAbortSignal, pushEvent } = options;
  const label = supplier === 'supplierA' ? 'Supplier A' : 'Supplier B';
  const startMs = Date.now();
  const timeoutController = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort(new Error(`${label} exceeded ${timeoutMs}ms timeout`));
  }, timeoutMs);

  const combinedAbortController = new AbortController();
  const forwardUserAbort = () => combinedAbortController.abort(createAbortError('User cancelled'));
  const forwardTimeoutAbort = () =>
    combinedAbortController.abort(createAbortError('Supplier timeout'));

  if (userAbortSignal.aborted) forwardUserAbort();
  if (timeoutController.signal.aborted) forwardTimeoutAbort();
  userAbortSignal.addEventListener('abort', forwardUserAbort, { once: true });
  timeoutController.signal.addEventListener('abort', forwardTimeoutAbort, { once: true });

  pushEvent({
    supplier,
    type: 'supplier_started',
    message: `Querying ${label} (${config?.mode ?? 'normal'} mode).`,
  });

  let attempts = 0;
  let lastError = 'Unknown supplier failure';

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (userAbortSignal.aborted) {
        pushEvent({
          supplier,
          type: 'supplier_cancelled',
          message: `${label} cancelled by user.`,
        });
        return {
          supplier,
          status: 'cancelled',
          hotels: [],
          bestHotel: null,
          attempts,
          elapsedMs: Date.now() - startMs,
          errorMessage: 'Cancelled by user',
        };
      }

      if (timedOut) {
        pushEvent({
          supplier,
          type: 'supplier_timeout',
          message: `${label} timed out after ${(timeoutMs / 1000).toFixed(1)}s and was cancelled.`,
        });
        return {
          supplier,
          status: 'timeout',
          hotels: [],
          bestHotel: null,
          attempts,
          elapsedMs: Date.now() - startMs,
          errorMessage: `Timed out after ${(timeoutMs / 1000).toFixed(1)}s`,
        };
      }

      attempts = attempt;
      try {
        const url = buildSupplierUrl(input.supplierBaseUrl, supplier, input, config);
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-search-id': input.searchId,
            ...(config?.mode ? { 'x-simulate-mode': config.mode } : {}),
            ...(typeof config?.delayMs === 'number'
              ? { 'x-simulate-delay-ms': String(config.delayMs) }
              : {}),
          },
          signal: combinedAbortController.signal,
        });

        if (!response.ok) {
          let serverError = `HTTP ${response.status}`;
          try {
            const errorBody = (await response.json()) as { error?: string };
            if (errorBody?.error) {
              serverError = errorBody.error;
            }
          } catch {
            // Keep default HTTP status message
          }
          throw new Error(serverError);
        }

        const data = await response.json();
        const hotels = parseHotelArray(data);
        const bestHotel = pickLowestFromSupplier(hotels);

        if (!bestHotel) {
          pushEvent({
            supplier,
            type: 'supplier_empty',
            message: `${label} returned no hotels (attempt ${attempt}).`,
          });
          return {
            supplier,
            status: 'empty',
            hotels: [],
            bestHotel: null,
            attempts,
            elapsedMs: Date.now() - startMs,
          };
        }

        pushEvent({
          supplier,
          type: 'supplier_succeeded',
          message: `${label} returned ${hotels.length} hotel${hotels.length === 1 ? '' : 's'} on attempt ${attempt}; lowest $${bestHotel.price.toFixed(2)}.`,
        });
        return {
          supplier,
          status: 'success',
          hotels,
          bestHotel,
          attempts,
          elapsedMs: Date.now() - startMs,
        };
      } catch (err) {
        if (userAbortSignal.aborted) {
          pushEvent({
            supplier,
            type: 'supplier_cancelled',
            message: `${label} cancelled by user during attempt ${attempt}.`,
          });
          return {
            supplier,
            status: 'cancelled',
            hotels: [],
            bestHotel: null,
            attempts,
            elapsedMs: Date.now() - startMs,
            errorMessage: 'Cancelled by user',
          };
        }

        if (timedOut) {
          pushEvent({
            supplier,
            type: 'supplier_timeout',
            message: `${label} timed out after ${(timeoutMs / 1000).toFixed(1)}s and was cancelled.`,
          });
          return {
            supplier,
            status: 'timeout',
            hotels: [],
            bestHotel: null,
            attempts,
            elapsedMs: Date.now() - startMs,
            errorMessage: `Timed out after ${(timeoutMs / 1000).toFixed(1)}s`,
          };
        }

        lastError = err instanceof Error ? err.message : 'Supplier request failed';

        if (attempt < maxAttempts) {
          const backoffMs = Math.min(2000, 250 * 2 ** (attempt - 1));
          pushEvent({
            supplier,
            type: 'supplier_retry',
            message: `${label} failed on attempt ${attempt} (${lastError}). Retrying in ${backoffMs}ms.`,
          });
          try {
            await delayWithSignal(backoffMs, combinedAbortController.signal);
          } catch {
            if (userAbortSignal.aborted) {
              return {
                supplier,
                status: 'cancelled',
                hotels: [],
                bestHotel: null,
                attempts,
                elapsedMs: Date.now() - startMs,
                errorMessage: 'Cancelled by user',
              };
            }
            return {
              supplier,
              status: 'timeout',
              hotels: [],
              bestHotel: null,
              attempts,
              elapsedMs: Date.now() - startMs,
              errorMessage: `Timed out after ${(timeoutMs / 1000).toFixed(1)}s`,
            };
          }
        }
      }
    }

    pushEvent({
      supplier,
      type: 'supplier_failed',
      message: `${label} failed after ${attempts} attempts: ${lastError}.`,
    });
    return {
      supplier,
      status: 'error',
      hotels: [],
      bestHotel: null,
      attempts,
      elapsedMs: Date.now() - startMs,
      errorMessage: lastError,
    };
  } finally {
    clearTimeout(timer);
    userAbortSignal.removeEventListener('abort', forwardUserAbort);
    timeoutController.signal.removeEventListener('abort', forwardTimeoutAbort);
  }
}

/**
 * In-process workflow runner mirroring the Temporal workflow semantics
 * (parallel calls, retry policy with exponential backoff, 5s timeout cancellation,
 * and mid-flight cancellation) when a Temporal Server daemon is not running locally.
 */
export async function executeLocalWorkflow(
  input: WorkflowSearchInput,
  userAbortSignal: AbortSignal,
): Promise<SearchHotelsResponse> {
  const workflowStartMs = Date.now();
  const timeoutMs = input.timeoutMs ?? SUPPLIER_TIMEOUT_MS;
  const events: ExecutionEvent[] = [];

  const pushEvent = (event: Omit<ExecutionEvent, 'timestampMs' | 'elapsedMs'>) => {
    const now = Date.now();
    events.push({
      ...event,
      timestampMs: now,
      elapsedMs: now - workflowStartMs,
    });
  };

  pushEvent({
    type: 'workflow_started',
    message: `Started hotel rate comparison for ${input.city} (${input.checkIn} to ${input.checkOut}).`,
  });

  const [resultA, resultB] = await Promise.all([
    runSupplierWithPolicy({
      supplier: 'supplierA',
      input,
      config: input.simulate?.supplierA,
      timeoutMs,
      maxAttempts: SUPPLIER_MAX_ATTEMPTS,
      workflowStartMs,
      userAbortSignal,
      pushEvent,
    }),
    runSupplierWithPolicy({
      supplier: 'supplierB',
      input,
      config: input.simulate?.supplierB,
      timeoutMs,
      maxAttempts: SUPPLIER_MAX_ATTEMPTS,
      workflowStartMs,
      userAbortSignal,
      pushEvent,
    }),
  ]);

  if (userAbortSignal.aborted) {
    pushEvent({
      type: 'workflow_cancelled',
      message: 'Search workflow stopped gracefully after user cancellation.',
    });
    return {
      status: 'cancelled',
      searchId: input.searchId,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      message: 'Search cancelled',
      executionMode: 'local',
      details: {
        supplierA: resultA,
        supplierB: resultB,
        selectionReason: 'Workflow cancelled before final rate selection completed.',
        events,
        elapsedMs: Date.now() - workflowStartMs,
      },
    };
  }

  const decision = selectBestHotelRate(resultA, resultB);

  if (decision.status === 'found' && decision.winner) {
    pushEvent({
      supplier: decision.winner.supplier,
      type: 'rate_selected',
      message: decision.selectionReason,
    });
    return {
      status: 'found',
      searchId: input.searchId,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      hotelId: decision.winner.hotelId,
      name: decision.winner.name,
      price: decision.winner.price,
      supplier: decision.winner.supplier,
      message: decision.message,
      executionMode: 'local',
      details: {
        supplierA: resultA,
        supplierB: resultB,
        selectionReason: decision.selectionReason,
        events,
        elapsedMs: Date.now() - workflowStartMs,
      },
    };
  }

  if (decision.status === 'empty') {
    pushEvent({
      type: 'workflow_empty',
      message: decision.selectionReason,
    });
    return {
      status: 'empty',
      searchId: input.searchId,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      message: 'No hotels found',
      executionMode: 'local',
      details: {
        supplierA: resultA,
        supplierB: resultB,
        selectionReason: decision.selectionReason,
        events,
        elapsedMs: Date.now() - workflowStartMs,
      },
    };
  }

  pushEvent({
    type: 'workflow_failed',
    message: decision.selectionReason,
  });
  return {
    status: 'error',
    searchId: input.searchId,
    city: input.city,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    message: decision.message,
    executionMode: 'local',
    details: {
      supplierA: resultA,
      supplierB: resultB,
      selectionReason: decision.selectionReason,
      events,
      elapsedMs: Date.now() - workflowStartMs,
    },
  };
}
