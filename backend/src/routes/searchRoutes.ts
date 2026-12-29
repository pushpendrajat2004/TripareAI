import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  ALLOWED_SIMULATION_MODES,
  isValidIsoDate,
  resolveSimulationConfigs,
  SUPPLIER_TIMEOUT_MS,
} from '../../../shared/rateSelector';
import type { SimulationMode, SimulationPresetId, WorkflowSearchInput } from '../../../shared/types';
import {
  cancelActiveSearch,
  registerActiveSearch,
  unregisterActiveSearch,
} from '../temporal/activeSearches';
import { checkTemporalHealth, executeViaTemporal, getTemporalClient } from '../temporal/client';
import { executeLocalWorkflow } from '../temporal/localRunner';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{3,80}$/;

const SIMULATION_PRESET_IDS = [
  'default',
  'a_cheaper',
  'b_cheaper',
  'tie',
  'a_slow_timeout',
  'b_slow_timeout',
  'a_fail_twice',
  'a_fails_b_succeeds',
  'b_fails_a_succeeds',
  'a_empty',
  'both_empty',
  'both_fail',
] as const;

const supplierConfigSchema = z
  .object({
    mode: z.enum(ALLOWED_SIMULATION_MODES as [SimulationMode, ...SimulationMode[]]).optional(),
    delayMs: z.number().finite().min(0).max(20_000).optional(),
    priceOffset: z.number().finite().min(-200).max(500).optional(),
    forcePrice: z.number().finite().positive().max(50_000).optional(),
  })
  .strict();

const searchHotelsSchema = z
  .object({
    city: z.string().trim().min(1, 'City is required.').max(100, 'City name is too long.'),
    checkIn: z.string().trim().refine(isValidIsoDate, 'Check-in must be a valid YYYY-MM-DD date.'),
    checkOut: z
      .string()
      .trim()
      .refine(isValidIsoDate, 'Check-out must be a valid YYYY-MM-DD date.'),
    searchId: z
      .string()
      .trim()
      .regex(SAFE_ID_PATTERN, 'searchId must contain only letters, numbers, hyphens, or underscores.')
      .optional(),
    simulate: z
      .object({
        preset: z.enum(SIMULATION_PRESET_IDS as readonly [SimulationPresetId, ...SimulationPresetId[]]).optional(),
        supplierA: supplierConfigSchema.optional(),
        supplierB: supplierConfigSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (isValidIsoDate(data.checkIn) && isValidIsoDate(data.checkOut)) {
      if (data.checkOut <= data.checkIn) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checkOut'],
          message: 'Check-out date must be after check-in date.',
        });
      }
    }
  });

export interface SearchRouterOptions {
  getSupplierBaseUrl: () => string;
  timeoutMs?: number;
}

export function createSearchRouter(options: SearchRouterOptions): Router {
  const router = Router();

  router.get('/health', async (_req: Request, res: Response) => {
    const temporal = await checkTemporalHealth();
    res.status(200).json({
      status: 'ok',
      temporal,
    });
  });

  router.post('/search-hotels', async (req: Request, res: Response) => {
    const parsed = searchHotelsSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      res.status(400).json({
        status: 'error',
        message: firstIssue?.message || 'Invalid search request.',
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    const searchId = parsed.data.searchId ?? `srch-${crypto.randomUUID().slice(0, 12)}`;
    const resolvedSimulate = resolveSimulationConfigs(parsed.data.simulate);

    const workflowInput: WorkflowSearchInput = {
      city: parsed.data.city,
      checkIn: parsed.data.checkIn,
      checkOut: parsed.data.checkOut,
      searchId,
      supplierBaseUrl: options.getSupplierBaseUrl(),
      timeoutMs: options.timeoutMs ?? Number(process.env.SUPPLIER_TIMEOUT_MS || SUPPLIER_TIMEOUT_MS),
      simulate: resolvedSimulate,
    };

    const abortController = new AbortController();
    registerActiveSearch(searchId, () => {
      abortController.abort();
    });

    const handleDisconnect = () => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        abortController.abort();
      }
    };
    req.on('aborted', handleDisconnect);
    res.on('close', handleDisconnect);

    try {
      const temporalClient = await getTemporalClient();
      const result = temporalClient
        ? await executeViaTemporal(temporalClient, workflowInput, abortController.signal)
        : await executeLocalWorkflow(workflowInput, abortController.signal);

      if (res.writableEnded || res.headersSent) {
        return;
      }

      const statusCode =
        result.status === 'cancelled'
          ? 499
          : result.status === 'error'
            ? 502
            : 200;

      res.status(statusCode).json(result);
    } catch (error) {
      if (res.writableEnded || res.headersSent) {
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Unexpected workflow execution error.';
      res.status(502).json({
        status: 'error',
        searchId,
        city: parsed.data.city,
        checkIn: parsed.data.checkIn,
        checkOut: parsed.data.checkOut,
        message,
        executionMode: 'local',
      });
    } finally {
      req.off('aborted', handleDisconnect);
      res.off('close', handleDisconnect);
      unregisterActiveSearch(searchId);
    }
  });

  router.post('/search-hotels/:searchId/cancel', async (req: Request, res: Response) => {
    const searchId = String(req.params.searchId ?? '');
    if (!SAFE_ID_PATTERN.test(searchId)) {
      res.status(400).json({ error: 'Invalid searchId format.' });
      return;
    }

    const cancelledLocal = await cancelActiveSearch(searchId);
    let cancelledTemporal = false;

    try {
      const client = await getTemporalClient();
      if (client) {
        const handle = client.workflow.getHandle(`hotel-search-${searchId}`);
        await handle.signal('cancelSearch').catch(() => {});
        await handle.cancel().catch(() => {});
        cancelledTemporal = true;
      }
    } catch {
      // Ignore if workflow was not running on Temporal Server
    }

    if (!cancelledLocal && !cancelledTemporal) {
      res.status(404).json({
        cancelled: false,
        searchId,
        message: 'No active search found with that ID.',
      });
      return;
    }

    res.status(200).json({
      cancelled: true,
      searchId,
      message: 'Cancellation signal sent.',
    });
  });

  return router;
}
