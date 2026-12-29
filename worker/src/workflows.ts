import {
  ActivityCancellationType,
  CancellationScope,
  defineSignal,
  isCancellation,
  proxyActivities,
  setHandler,
  sleep,
} from '@temporalio/workflow';
import {
  pickLowestFromSupplier,
  selectBestHotelRate,
  SUPPLIER_MAX_ATTEMPTS,
  SUPPLIER_TIMEOUT_MS,
} from '../../shared/rateSelector';
import type {
  ExecutionEvent,
  SearchHotelsResponse,
  SupplierAttemptResult,
  SupplierId,
  SupplierSimulationConfig,
  WorkflowSearchInput,
} from '../../shared/types';
import type * as activities from './activities';

export const cancelSearchSignal = defineSignal('cancelSearch');

const { fetchSupplierAHotels, fetchSupplierBHotels } = proxyActivities<typeof activities>({
  startToCloseTimeout: '5 seconds',
  scheduleToCloseTimeout: '5 seconds',
  cancellationType: ActivityCancellationType.TRY_CANCEL,
  retry: {
    maximumAttempts: SUPPLIER_MAX_ATTEMPTS,
    initialInterval: '250ms',
    backoffCoefficient: 2,
    maximumInterval: '2s',
  },
});

interface RunSupplierParams {
  supplier: SupplierId;
  input: WorkflowSearchInput;
  simulation?: SupplierSimulationConfig;
  timeoutMs: number;
  workflowScope: CancellationScope;
  isUserCancelled: () => boolean;
  pushEvent: (event: Omit<ExecutionEvent, 'timestampMs' | 'elapsedMs'>) => void;
}

async function runSupplierWithTimeout(params: RunSupplierParams): Promise<SupplierAttemptResult> {
  const { supplier, input, simulation, timeoutMs, workflowScope, isUserCancelled, pushEvent } =
    params;
  const label = supplier === 'supplierA' ? 'Supplier A' : 'Supplier B';
  const startedAt = Date.now();
  let timedOut = false;

  const activityScope = new CancellationScope();
  const timerScope = new CancellationScope();

  pushEvent({
    supplier,
    type: 'supplier_started',
    message: `Querying ${label} (${simulation?.mode ?? 'normal'} mode).`,
  });

  const activityCall = activityScope.run(() => {
    const payload = {
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      searchId: input.searchId,
      supplierBaseUrl: input.supplierBaseUrl,
      simulation,
    };
    return supplier === 'supplierA'
      ? fetchSupplierAHotels(payload)
      : fetchSupplierBHotels(payload);
  });

  const timeoutGuard = timerScope
    .run(async () => {
      await sleep(timeoutMs);
      timedOut = true;
      activityScope.cancel();
    })
    .catch((err) => {
      if (!isCancellation(err)) {
        throw err;
      }
    });

  // Forward parent/user cancellation into both scopes
  void workflowScope.cancelRequested
    .then(() => {
      timerScope.cancel();
      activityScope.cancel();
    })
    .catch(() => {});

  try {
    const output = await activityCall;
    timerScope.cancel();
    await timeoutGuard;

    const bestHotel = pickLowestFromSupplier(output.hotels);
    if (!bestHotel) {
      pushEvent({
        supplier,
        type: 'supplier_empty',
        message: `${label} returned no hotels (attempt ${output.attempts}).`,
      });
      return {
        supplier,
        status: 'empty',
        hotels: [],
        bestHotel: null,
        attempts: output.attempts,
        elapsedMs: Date.now() - startedAt,
      };
    }

    pushEvent({
      supplier,
      type: 'supplier_succeeded',
      message: `${label} returned ${output.hotels.length} hotel${output.hotels.length === 1 ? '' : 's'} on attempt ${output.attempts}; lowest $${bestHotel.price.toFixed(2)}.`,
    });

    return {
      supplier,
      status: 'success',
      hotels: output.hotels,
      bestHotel,
      attempts: output.attempts,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    timerScope.cancel();
    await timeoutGuard;

    if (isUserCancelled()) {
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
        attempts: 1,
        elapsedMs: Date.now() - startedAt,
        errorMessage: 'Cancelled by user',
      };
    }

    if (timedOut || isCancellation(err)) {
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
        attempts: 1,
        elapsedMs: Date.now() - startedAt,
        errorMessage: `Timed out after ${(timeoutMs / 1000).toFixed(1)}s`,
      };
    }

    const message = err instanceof Error ? err.message : 'Supplier failed';
    pushEvent({
      supplier,
      type: 'supplier_failed',
      message: `${label} failed: ${message}.`,
    });
    return {
      supplier,
      status: 'error',
      hotels: [],
      bestHotel: null,
      attempts: SUPPLIER_MAX_ATTEMPTS,
      elapsedMs: Date.now() - startedAt,
      errorMessage: message,
    };
  }
}

export async function hotelRateComparatorWorkflow(
  input: WorkflowSearchInput,
): Promise<SearchHotelsResponse> {
  const workflowStartMs = Date.now();
  const timeoutMs = input.timeoutMs ?? SUPPLIER_TIMEOUT_MS;
  const events: ExecutionEvent[] = [];
  let signalCancelled = false;

  const workflowScope = new CancellationScope();

  const isUserCancelled = () => signalCancelled || workflowScope.consideredCancelled;

  setHandler(cancelSearchSignal, () => {
    signalCancelled = true;
    workflowScope.cancel();
  });

  // Propagate external Temporal workflow cancellation handle.cancel() into workflowScope
  void CancellationScope.current()
    .cancelRequested.then(() => {
      signalCancelled = true;
      workflowScope.cancel();
    })
    .catch(() => {});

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
    message: `Started Temporal workflow for ${input.city} (${input.checkIn} to ${input.checkOut}).`,
  });

  const [resultA, resultB] = await Promise.all([
    runSupplierWithTimeout({
      supplier: 'supplierA',
      input,
      simulation: input.simulate?.supplierA,
      timeoutMs,
      workflowScope,
      isUserCancelled,
      pushEvent,
    }),
    runSupplierWithTimeout({
      supplier: 'supplierB',
      input,
      simulation: input.simulate?.supplierB,
      timeoutMs,
      workflowScope,
      isUserCancelled,
      pushEvent,
    }),
  ]);

  if (isUserCancelled()) {
    pushEvent({
      type: 'workflow_cancelled',
      message: 'Workflow stopped gracefully after user cancellation.',
    });
    return {
      status: 'cancelled',
      searchId: input.searchId,
      city: input.city,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      message: 'Search cancelled',
      executionMode: 'temporal',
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
      executionMode: 'temporal',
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
      executionMode: 'temporal',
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
    executionMode: 'temporal',
    details: {
      supplierA: resultA,
      supplierB: resultB,
      selectionReason: decision.selectionReason,
      events,
      elapsedMs: Date.now() - workflowStartMs,
    },
  };
}
