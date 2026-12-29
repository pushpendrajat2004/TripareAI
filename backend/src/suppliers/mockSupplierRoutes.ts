import { Router, type Request, type Response } from 'express';
import { getCatalogHotels } from '../../../shared/hotelCatalog';
import { ALLOWED_SIMULATION_MODES, formatSupplierName } from '../../../shared/rateSelector';
import type { SimulationMode, SupplierId } from '../../../shared/types';
import { recordSupplierAttempt } from './mockSupplierState';

const MAX_DELAY_MS = 20_000;
const DEFAULT_SLOW_DELAY_MS = 6_500;
const DEFAULT_TIMEOUT_DELAY_MS = 15_000;
const DEFAULT_NORMAL_DELAY_MS = 120;

function readStringParam(req: Request, queryKey: string, headerKey: string): string | undefined {
  const queryValue = req.query[queryKey];
  if (typeof queryValue === 'string' && queryValue.trim().length > 0) {
    return queryValue.trim();
  }
  const headerValue = req.headers[headerKey];
  if (typeof headerValue === 'string' && headerValue.trim().length > 0) {
    return headerValue.trim();
  }
  return undefined;
}

function parseMode(raw?: string): SimulationMode {
  if (!raw) return 'normal';
  const candidate = raw.trim();
  if ((ALLOWED_SIMULATION_MODES as readonly string[]).includes(candidate)) {
    return candidate as SimulationMode;
  }
  return 'normal';
}

function parseNumberParam(raw: string | undefined, min: number, max: number): number | undefined {
  if (!raw) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.min(max, Math.max(min, parsed));
}

function sleepWithAbort(ms: number, req: Request, res: Response): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(true);

  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve(true);
      }
    }, ms);

    const onClose = () => {
      if (!settled && !res.writableEnded) {
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve(false);
      }
    };

    const cleanup = () => {
      req.off('aborted', onClose);
      res.off('close', onClose);
    };

    req.on('aborted', onClose);
    res.on('close', onClose);
  });
}

function createSupplierHandler(supplier: SupplierId) {
  const supplierLabel = formatSupplierName(supplier);

  return async (req: Request, res: Response): Promise<void> => {
    const city = readStringParam(req, 'city', 'x-city') ?? 'New York';
    const checkIn = readStringParam(req, 'checkIn', 'x-check-in');
    const searchId = readStringParam(req, 'searchId', 'x-search-id') ?? 'default-request';
    const mode = parseMode(readStringParam(req, 'mode', 'x-simulate-mode'));
    const explicitDelay = parseNumberParam(
      readStringParam(req, 'delayMs', 'x-simulate-delay-ms'),
      0,
      MAX_DELAY_MS,
    );
    const priceOffset =
      parseNumberParam(readStringParam(req, 'priceOffset', 'x-simulate-price-offset'), -200, 500) ??
      0;
    const forcePrice = parseNumberParam(
      readStringParam(req, 'forcePrice', 'x-simulate-force-price'),
      1,
      50_000,
    );

    const attempt = recordSupplierAttempt(supplier, searchId);
    res.setHeader('x-supplier-id', supplier);
    res.setHeader('x-supplier-attempts', String(attempt));

    const delayMs =
      explicitDelay ??
      (mode === 'slow'
        ? DEFAULT_SLOW_DELAY_MS
        : mode === 'timeout'
          ? DEFAULT_TIMEOUT_DELAY_MS
          : DEFAULT_NORMAL_DELAY_MS);

    const completed = await sleepWithAbort(delayMs, req, res);
    if (!completed || res.writableEnded || res.headersSent) {
      return;
    }

    if (mode === 'error') {
      res.status(500).json({
        error: `${supplierLabel} encountered an internal server error.`,
        supplier,
        attempt,
      });
      return;
    }

    if (mode === 'failTwice' && attempt <= 2) {
      res.status(503).json({
        error: `${supplierLabel} temporarily unavailable (attempt ${attempt} of 2 before recovery).`,
        supplier,
        attempt,
      });
      return;
    }

    if (mode === 'empty') {
      res.status(200).json([]);
      return;
    }

    const hotels = getCatalogHotels(supplier, city, checkIn, priceOffset, forcePrice);
    res.status(200).json(hotels);
  };
}

export function createMockSupplierRouter(): Router {
  const router = Router();
  router.get('/supplierA/hotels', createSupplierHandler('supplierA'));
  router.get('/supplierB/hotels', createSupplierHandler('supplierB'));
  return router;
}
