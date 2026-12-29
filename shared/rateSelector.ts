import type {
  HotelRate,
  SearchHotelsRequest,
  SimulationMode,
  SimulationPresetDefinition,
  SimulationPresetId,
  SupplierAttemptResult,
  SupplierId,
  SupplierSimulationConfig,
} from './types';

export const SUPPLIER_TIMEOUT_MS = 5000;
export const SUPPLIER_MAX_ATTEMPTS = 3;

export const ALLOWED_SIMULATION_MODES: readonly SimulationMode[] = [
  'normal',
  'slow',
  'timeout',
  'empty',
  'error',
  'failTwice',
];

export const SIMULATION_PRESETS: readonly SimulationPresetDefinition[] = [
  {
    id: 'default',
    label: 'Best available rate',
    description: 'Queries both suppliers in parallel and returns the lower price.',
    supplierA: { mode: 'normal', delayMs: 280 },
    supplierB: { mode: 'normal', delayMs: 360 },
  },
  {
    id: 'a_cheaper',
    label: 'Supplier A cheaper',
    description: 'Forces Supplier A to quote below Supplier B.',
    supplierA: { mode: 'normal', delayMs: 240, priceOffset: -35 },
    supplierB: { mode: 'normal', delayMs: 320, priceOffset: 25 },
  },
  {
    id: 'b_cheaper',
    label: 'Supplier B cheaper',
    description: 'Forces Supplier B to quote below Supplier A.',
    supplierA: { mode: 'normal', delayMs: 240, priceOffset: 40 },
    supplierB: { mode: 'normal', delayMs: 320, priceOffset: -30 },
  },
  {
    id: 'tie',
    label: 'Exact price tie',
    description: 'Both suppliers match price; deterministic rule selects Supplier A.',
    supplierA: { mode: 'normal', delayMs: 260, forcePrice: 199 },
    supplierB: { mode: 'normal', delayMs: 310, forcePrice: 199 },
  },
  {
    id: 'a_slow_timeout',
    label: 'Supplier A slow (>5s)',
    description: 'Supplier A delays 6.5s, times out at 5s, and proceeds with Supplier B.',
    supplierA: { mode: 'slow', delayMs: 6500 },
    supplierB: { mode: 'normal', delayMs: 420 },
  },
  {
    id: 'a_fail_twice',
    label: 'Supplier A fails 2x then succeeds',
    description: 'Returns HTTP 503 twice for this search ID, then succeeds on retry 3.',
    supplierA: { mode: 'failTwice', delayMs: 180 },
    supplierB: { mode: 'normal', delayMs: 350 },
  },
  {
    id: 'a_fails_b_succeeds',
    label: 'Supplier A fails, B succeeds',
    description: 'Supplier A returns HTTP 500; workflow falls back to Supplier B.',
    supplierA: { mode: 'error', delayMs: 200 },
    supplierB: { mode: 'normal', delayMs: 320 },
  },
  {
    id: 'a_empty',
    label: 'Supplier A returns empty',
    description: 'Supplier A has no inventory; workflow uses Supplier B.',
    supplierA: { mode: 'empty', delayMs: 180 },
    supplierB: { mode: 'normal', delayMs: 300 },
  },
  {
    id: 'both_empty',
    label: 'Both suppliers empty',
    description: 'Neither supplier returns rooms; workflow returns "No hotels found".',
    supplierA: { mode: 'empty', delayMs: 220 },
    supplierB: { mode: 'empty', delayMs: 260 },
  },
  {
    id: 'both_fail',
    label: 'Both suppliers fail',
    description: 'Both suppliers return HTTP 500; workflow returns a clear error.',
    supplierA: { mode: 'error', delayMs: 200 },
    supplierB: { mode: 'error', delayMs: 240 },
  },
];

export function getPresetConfig(
  presetId?: SimulationPresetId,
): SimulationPresetDefinition | undefined {
  if (!presetId) return undefined;
  return SIMULATION_PRESETS.find((preset) => preset.id === presetId);
}

/**
 * Picks the lowest-priced hotel within a single supplier's response array.
 * Ties inside the same supplier are broken deterministically by hotelId.
 */
export function pickLowestFromSupplier(hotels: readonly HotelRate[]): HotelRate | null {
  if (!Array.isArray(hotels) || hotels.length === 0) {
    return null;
  }

  let best: HotelRate | null = null;
  for (const hotel of hotels) {
    if (
      !hotel ||
      typeof hotel.hotelId !== 'string' ||
      typeof hotel.name !== 'string' ||
      typeof hotel.price !== 'number' ||
      !Number.isFinite(hotel.price) ||
      hotel.price < 0
    ) {
      continue;
    }

    if (
      best === null ||
      hotel.price < best.price ||
      (hotel.price === best.price && hotel.hotelId.localeCompare(best.hotelId) < 0)
    ) {
      best = {
        hotelId: hotel.hotelId,
        name: hotel.name,
        price: hotel.price,
      };
    }
  }

  return best;
}

export interface RateSelectionDecision {
  status: 'found' | 'empty' | 'error';
  winner?: {
    hotelId: string;
    name: string;
    price: number;
    supplier: SupplierId;
  };
  message: string;
  selectionReason: string;
}

function isFailureStatus(status: SupplierAttemptResult['status']): boolean {
  return status === 'error' || status === 'timeout' || status === 'cancelled';
}

/**
 * Applies the deterministic Hotel Rate Comparator selection rules:
 *  - Lower price wins
 *  - Tie -> deterministic Supplier A
 *  - One fails or empty -> use the other
 *  - Both empty -> return "No hotels found"
 *  - Both fail -> return error
 *  - One empty and one failed -> return "No hotels found" (noting the failed supplier)
 */
export function selectBestHotelRate(
  resultA: SupplierAttemptResult,
  resultB: SupplierAttemptResult,
): RateSelectionDecision {
  const bestA = resultA.status === 'success' ? (resultA.bestHotel ?? pickLowestFromSupplier(resultA.hotels)) : null;
  const bestB = resultB.status === 'success' ? (resultB.bestHotel ?? pickLowestFromSupplier(resultB.hotels)) : null;

  const hasA = bestA !== null;
  const hasB = bestB !== null;

  if (hasA && hasB) {
    if (bestA.price < bestB.price) {
      return {
        status: 'found',
        winner: { ...bestA, supplier: 'supplierA' },
        message: `Best rate found from Supplier A ($${bestA.price.toFixed(2)})`,
        selectionReason: `Supplier A ($${bestA.price.toFixed(2)}) beat Supplier B ($${bestB.price.toFixed(2)}) by $${(bestB.price - bestA.price).toFixed(2)}.`,
      };
    }

    if (bestB.price < bestA.price) {
      return {
        status: 'found',
        winner: { ...bestB, supplier: 'supplierB' },
        message: `Best rate found from Supplier B ($${bestB.price.toFixed(2)})`,
        selectionReason: `Supplier B ($${bestB.price.toFixed(2)}) beat Supplier A ($${bestA.price.toFixed(2)}) by $${(bestA.price - bestB.price).toFixed(2)}.`,
      };
    }

    return {
      status: 'found',
      winner: { ...bestA, supplier: 'supplierA' },
      message: `Tie at $${bestA.price.toFixed(2)}; selected Supplier A`,
      selectionReason: `Both suppliers quoted $${bestA.price.toFixed(2)}. Deterministic tie-breaker selected Supplier A.`,
    };
  }

  if (hasA) {
    const reasonB =
      resultB.status === 'timeout'
        ? 'timed out (>5s)'
        : resultB.status === 'empty'
          ? 'returned no hotels'
          : resultB.status === 'error'
            ? `failed (${resultB.errorMessage || 'supplier error'})`
            : 'was unavailable';

    return {
      status: 'found',
      winner: { ...bestA, supplier: 'supplierA' },
      message: `Best rate found from Supplier A ($${bestA.price.toFixed(2)})`,
      selectionReason: `Used Supplier A because Supplier B ${reasonB}.`,
    };
  }

  if (hasB) {
    const reasonA =
      resultA.status === 'timeout'
        ? 'timed out (>5s)'
        : resultA.status === 'empty'
          ? 'returned no hotels'
          : resultA.status === 'error'
            ? `failed (${resultA.errorMessage || 'supplier error'})`
            : 'was unavailable';

    return {
      status: 'found',
      winner: { ...bestB, supplier: 'supplierB' },
      message: `Best rate found from Supplier B ($${bestB.price.toFixed(2)})`,
      selectionReason: `Used Supplier B because Supplier A ${reasonA}.`,
    };
  }

  const failedA = isFailureStatus(resultA.status);
  const failedB = isFailureStatus(resultB.status);

  if (failedA && failedB) {
    const detailA = resultA.errorMessage || resultA.status;
    const detailB = resultB.errorMessage || resultB.status;
    return {
      status: 'error',
      message: 'Both suppliers failed to return hotel rates.',
      selectionReason: `Supplier A ${detailA}; Supplier B ${detailB}.`,
    };
  }

  if (failedA || failedB) {
    const failedLabel = failedA ? 'Supplier A' : 'Supplier B';
    const emptyLabel = failedA ? 'Supplier B' : 'Supplier A';
    return {
      status: 'empty',
      message: 'No hotels found',
      selectionReason: `${emptyLabel} returned no hotels and ${failedLabel} could not complete.`,
    };
  }

  return {
    status: 'empty',
    message: 'No hotels found',
    selectionReason: 'Both Supplier A and Supplier B returned empty results.',
  };
}

export function resolveSimulationConfigs(
  simulate?: SearchHotelsRequest['simulate'],
): {
  supplierA: SupplierSimulationConfig;
  supplierB: SupplierSimulationConfig;
} {
  const preset = getPresetConfig(simulate?.preset);
  return {
    supplierA: {
      mode: simulate?.supplierA?.mode ?? preset?.supplierA.mode ?? 'normal',
      delayMs: simulate?.supplierA?.delayMs ?? preset?.supplierA.delayMs,
      priceOffset: simulate?.supplierA?.priceOffset ?? preset?.supplierA.priceOffset,
      forcePrice: simulate?.supplierA?.forcePrice ?? preset?.supplierA.forcePrice,
    },
    supplierB: {
      mode: simulate?.supplierB?.mode ?? preset?.supplierB.mode ?? 'normal',
      delayMs: simulate?.supplierB?.delayMs ?? preset?.supplierB.delayMs,
      priceOffset: simulate?.supplierB?.priceOffset ?? preset?.supplierB.priceOffset,
      forcePrice: simulate?.supplierB?.forcePrice ?? preset?.supplierB.forcePrice,
    },
  };
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function calculateNights(checkIn: string, checkOut: string): number {
  if (!isValidIsoDate(checkIn) || !isValidIsoDate(checkOut)) return 0;
  const start = Date.parse(`${checkIn}T00:00:00Z`);
  const end = Date.parse(`${checkOut}T00:00:00Z`);
  return Math.max(0, Math.round((end - start) / (1000 * 60 * 60 * 24)));
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatSupplierName(supplier: SupplierId): string {
  return supplier === 'supplierA' ? 'Supplier A' : 'Supplier B';
}
