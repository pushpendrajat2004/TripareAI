import { ApplicationFailure, Context } from '@temporalio/activity';
import type { HotelRate, SupplierId, SupplierSimulationConfig, WorkflowSearchInput } from '../../shared/types';

export interface SupplierActivityInput {
  supplier: SupplierId;
  city: string;
  checkIn: string;
  checkOut: string;
  searchId: string;
  supplierBaseUrl: string;
  simulation?: SupplierSimulationConfig;
}

export interface SupplierActivityOutput {
  supplier: SupplierId;
  hotels: HotelRate[];
  attempts: number;
}

function buildSupplierUrl(input: SupplierActivityInput): string {
  const url = new URL(`/${input.supplier}/hotels`, input.supplierBaseUrl);
  url.searchParams.set('city', input.city);
  url.searchParams.set('checkIn', input.checkIn);
  url.searchParams.set('checkOut', input.checkOut);
  url.searchParams.set('searchId', input.searchId);

  if (input.simulation?.mode) {
    url.searchParams.set('mode', input.simulation.mode);
  }
  if (typeof input.simulation?.delayMs === 'number') {
    url.searchParams.set('delayMs', String(input.simulation.delayMs));
  }
  if (typeof input.simulation?.priceOffset === 'number') {
    url.searchParams.set('priceOffset', String(input.simulation.priceOffset));
  }
  if (typeof input.simulation?.forcePrice === 'number') {
    url.searchParams.set('forcePrice', String(input.simulation.forcePrice));
  }
  return url.toString();
}

function validateHotelList(payload: unknown): HotelRate[] {
  if (!Array.isArray(payload)) {
    throw ApplicationFailure.nonRetryable('Invalid supplier response format: expected array.');
  }
  return payload.filter(
    (entry): entry is HotelRate =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as HotelRate).hotelId === 'string' &&
      typeof (entry as HotelRate).name === 'string' &&
      typeof (entry as HotelRate).price === 'number' &&
      Number.isFinite((entry as HotelRate).price),
  );
}

async function fetchSupplierHotels(
  input: SupplierActivityInput,
): Promise<SupplierActivityOutput> {
  const ctx = Context.current();
  const attempt = ctx.info.attempt;
  const label = input.supplier === 'supplierA' ? 'Supplier A' : 'Supplier B';
  const url = buildSupplierUrl(input);

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-search-id': input.searchId,
      ...(input.simulation?.mode ? { 'x-simulate-mode': input.simulation.mode } : {}),
      ...(typeof input.simulation?.delayMs === 'number'
        ? { 'x-simulate-delay-ms': String(input.simulation.delayMs) }
        : {}),
    },
    signal: ctx.cancellationSignal,
  });

  if (!response.ok) {
    let errorMessage = `${label} returned HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) {
        errorMessage = body.error;
      }
    } catch {
      // Preserve default message if error body is non-JSON
    }

    if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
      throw ApplicationFailure.nonRetryable(errorMessage, 'SupplierClientError');
    }

    throw ApplicationFailure.retryable(errorMessage, 'SupplierTransientError');
  }

  const data = await response.json();
  const hotels = validateHotelList(data);
  return {
    supplier: input.supplier,
    hotels,
    attempts: attempt,
  };
}

export async function fetchSupplierAHotels(
  input: Omit<WorkflowSearchInput, 'simulate'> & { simulation?: SupplierSimulationConfig },
): Promise<SupplierActivityOutput> {
  return fetchSupplierHotels({
    supplier: 'supplierA',
    city: input.city,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    searchId: input.searchId,
    supplierBaseUrl: input.supplierBaseUrl,
    simulation: input.simulation,
  });
}

export async function fetchSupplierBHotels(
  input: Omit<WorkflowSearchInput, 'simulate'> & { simulation?: SupplierSimulationConfig },
): Promise<SupplierActivityOutput> {
  return fetchSupplierHotels({
    supplier: 'supplierB',
    city: input.city,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    searchId: input.searchId,
    supplierBaseUrl: input.supplierBaseUrl,
    simulation: input.simulation,
  });
}
