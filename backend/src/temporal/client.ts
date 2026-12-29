import { Client, Connection } from '@temporalio/client';
import type { SearchHotelsResponse, WorkflowSearchInput } from '../../../shared/types';

export interface TemporalConfig {
  mode: 'auto' | 'temporal' | 'local';
  address: string;
  namespace: string;
  taskQueue: string;
}

export function getTemporalConfig(): TemporalConfig {
  const rawMode = (process.env.TEMPORAL_MODE ?? 'auto').trim().toLowerCase();
  const mode: TemporalConfig['mode'] =
    rawMode === 'temporal' || rawMode === 'local' ? rawMode : 'auto';
  return {
    mode,
    address: process.env.TEMPORAL_ADDRESS?.trim() || 'localhost:7233',
    namespace: process.env.TEMPORAL_NAMESPACE?.trim() || 'default',
    taskQueue: process.env.TEMPORAL_TASK_QUEUE?.trim() || 'hotel-rate-comparator',
  };
}

let cachedClient: Client | null = null;
let lastFailureAt = 0;
const FAILURE_CACHE_MS = 15_000;

export async function getTemporalClient(): Promise<Client | null> {
  const config = getTemporalConfig();
  if (config.mode === 'local') {
    return null;
  }

  if (cachedClient) {
    return cachedClient;
  }

  if (config.mode === 'auto' && Date.now() - lastFailureAt < FAILURE_CACHE_MS) {
    return null;
  }

  try {
    const connection = await Connection.connect({
      address: config.address,
      connectTimeout: '800ms',
    });
    cachedClient = new Client({
      connection,
      namespace: config.namespace,
    });
    return cachedClient;
  } catch (error) {
    lastFailureAt = Date.now();
    if (config.mode === 'temporal') {
      throw new Error(
        `Unable to connect to Temporal Server at ${config.address}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return null;
  }
}

export async function checkTemporalHealth(): Promise<{
  mode: TemporalConfig['mode'];
  connected: boolean;
  address: string;
  taskQueue: string;
}> {
  const config = getTemporalConfig();
  if (config.mode === 'local') {
    return {
      mode: config.mode,
      connected: false,
      address: config.address,
      taskQueue: config.taskQueue,
    };
  }

  try {
    const client = await getTemporalClient();
    return {
      mode: config.mode,
      connected: Boolean(client),
      address: config.address,
      taskQueue: config.taskQueue,
    };
  } catch {
    return {
      mode: config.mode,
      connected: false,
      address: config.address,
      taskQueue: config.taskQueue,
    };
  }
}

export async function executeViaTemporal(
  client: Client,
  input: WorkflowSearchInput,
  cancelSignal: AbortSignal,
): Promise<SearchHotelsResponse> {
  const config = getTemporalConfig();
  const workflowId = `hotel-search-${input.searchId}`;

  const handle = await client.workflow.start('hotelRateComparatorWorkflow', {
    taskQueue: config.taskQueue,
    workflowId,
    args: [input],
    workflowExecutionTimeout: '30s',
  });

  const onAbort = () => {
    void handle.signal('cancelSearch').catch(() => {});
    void handle.cancel().catch(() => {});
  };

  if (cancelSignal.aborted) {
    onAbort();
  } else {
    cancelSignal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const result = (await handle.result()) as SearchHotelsResponse;
    return {
      ...result,
      executionMode: 'temporal',
    };
  } catch (err) {
    if (cancelSignal.aborted) {
      const now = Date.now();
      return {
        status: 'cancelled',
        searchId: input.searchId,
        city: input.city,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        message: 'Search cancelled',
        executionMode: 'temporal',
        details: {
          supplierA: {
            supplier: 'supplierA',
            status: 'cancelled',
            hotels: [],
            bestHotel: null,
            attempts: 0,
            elapsedMs: 0,
            errorMessage: 'Cancelled by user',
          },
          supplierB: {
            supplier: 'supplierB',
            status: 'cancelled',
            hotels: [],
            bestHotel: null,
            attempts: 0,
            elapsedMs: 0,
            errorMessage: 'Cancelled by user',
          },
          selectionReason: 'Temporal workflow was cancelled by the user.',
          events: [
            {
              timestampMs: now,
              elapsedMs: 0,
              type: 'workflow_cancelled',
              message: 'Temporal workflow cancellation completed.',
            },
          ],
          elapsedMs: 0,
        },
      };
    }
    throw err;
  } finally {
    cancelSignal.removeEventListener('abort', onAbort);
  }
}
