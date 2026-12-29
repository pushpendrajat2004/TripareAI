import {
  calculateNights,
  isValidIsoDate,
  pickLowestFromSupplier,
  selectBestHotelRate,
} from '../shared/rateSelector';
import type { SupplierAttemptResult } from '../shared/types';

function makeSuccess(
  supplier: 'supplierA' | 'supplierB',
  hotels: Array<{ hotelId: string; name: string; price: number }>,
): SupplierAttemptResult {
  return {
    supplier,
    status: 'success',
    hotels,
    bestHotel: pickLowestFromSupplier(hotels),
    attempts: 1,
    elapsedMs: 120,
  };
}

function makeEmpty(supplier: 'supplierA' | 'supplierB'): SupplierAttemptResult {
  return {
    supplier,
    status: 'empty',
    hotels: [],
    bestHotel: null,
    attempts: 1,
    elapsedMs: 90,
  };
}

function makeError(
  supplier: 'supplierA' | 'supplierB',
  message = 'HTTP 500',
  status: 'error' | 'timeout' = 'error',
): SupplierAttemptResult {
  return {
    supplier,
    status,
    hotels: [],
    bestHotel: null,
    attempts: status === 'timeout' ? 1 : 3,
    elapsedMs: status === 'timeout' ? 5000 : 850,
    errorMessage: message,
  };
}

describe('rateSelector unit tests', () => {
  it('selects Supplier A when Supplier A is cheaper', () => {
    const decision = selectBestHotelRate(
      makeSuccess('supplierA', [
        { hotelId: 'h1', name: 'Mercer Hotel', price: 180 },
        { hotelId: 'h2', name: 'Gramercy Stay', price: 240 },
      ]),
      makeSuccess('supplierB', [{ hotelId: 'h3', name: 'Chelsea Inn', price: 205 }]),
    );

    expect(decision.status).toBe('found');
    expect(decision.winner).toEqual({
      hotelId: 'h1',
      name: 'Mercer Hotel',
      price: 180,
      supplier: 'supplierA',
    });
  });

  it('selects Supplier B when Supplier B is cheaper', () => {
    const decision = selectBestHotelRate(
      makeSuccess('supplierA', [{ hotelId: 'h1', name: 'Mercer Hotel', price: 220 }]),
      makeSuccess('supplierB', [{ hotelId: 'h2', name: 'Chelsea Inn', price: 175 }]),
    );

    expect(decision.status).toBe('found');
    expect(decision.winner).toEqual({
      hotelId: 'h2',
      name: 'Chelsea Inn',
      price: 175,
      supplier: 'supplierB',
    });
  });

  it('breaks exact price ties deterministically in favor of Supplier A', () => {
    const decision = selectBestHotelRate(
      makeSuccess('supplierA', [{ hotelId: 'a1', name: 'Alpha Suites', price: 199 }]),
      makeSuccess('supplierB', [{ hotelId: 'b1', name: 'Beta Plaza', price: 199 }]),
    );

    expect(decision.status).toBe('found');
    expect(decision.winner?.supplier).toBe('supplierA');
    expect(decision.winner?.hotelId).toBe('a1');
    expect(decision.winner?.price).toBe(199);
    expect(decision.selectionReason).toContain('Supplier A');
  });

  it('uses Supplier B when Supplier A fails', () => {
    const decision = selectBestHotelRate(
      makeError('supplierA', 'HTTP 500'),
      makeSuccess('supplierB', [{ hotelId: 'b1', name: 'Harbor Inn', price: 210 }]),
    );

    expect(decision.status).toBe('found');
    expect(decision.winner?.supplier).toBe('supplierB');
    expect(decision.winner?.price).toBe(210);
  });

  it('uses Supplier A when Supplier B fails or times out', () => {
    const decision = selectBestHotelRate(
      makeSuccess('supplierA', [{ hotelId: 'a1', name: 'Central Court', price: 185 }]),
      makeError('supplierB', 'Timed out after 5.0s', 'timeout'),
    );

    expect(decision.status).toBe('found');
    expect(decision.winner?.supplier).toBe('supplierA');
    expect(decision.selectionReason).toContain('timed out');
  });

  it('uses the non-empty supplier when one returns empty', () => {
    const aEmpty = selectBestHotelRate(
      makeEmpty('supplierA'),
      makeSuccess('supplierB', [{ hotelId: 'b2', name: 'Canal House', price: 192 }]),
    );
    expect(aEmpty.status).toBe('found');
    expect(aEmpty.winner?.supplier).toBe('supplierB');

    const bEmpty = selectBestHotelRate(
      makeSuccess('supplierA', [{ hotelId: 'a2', name: 'Park Lodge', price: 165 }]),
      makeEmpty('supplierB'),
    );
    expect(bEmpty.status).toBe('found');
    expect(bEmpty.winner?.supplier).toBe('supplierA');
  });

  it('returns "No hotels found" when both suppliers are empty', () => {
    const decision = selectBestHotelRate(makeEmpty('supplierA'), makeEmpty('supplierB'));
    expect(decision.status).toBe('empty');
    expect(decision.message).toBe('No hotels found');
    expect(decision.winner).toBeUndefined();
  });

  it('returns an error when both suppliers fail', () => {
    const decision = selectBestHotelRate(
      makeError('supplierA', 'HTTP 500'),
      makeError('supplierB', 'Timed out after 5.0s', 'timeout'),
    );
    expect(decision.status).toBe('error');
    expect(decision.winner).toBeUndefined();
    expect(decision.message).toMatch(/both suppliers failed/i);
  });

  it('validates ISO dates and calculates stay nights accurately', () => {
    expect(isValidIsoDate('2026-06-15')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);
    expect(calculateNights('2026-06-15', '2026-06-18')).toBe(3);
  });
});
