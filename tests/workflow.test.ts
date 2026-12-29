import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createBackendApp } from '../backend/src/app';
import { resetSupplierAttempts } from '../backend/src/suppliers/mockSupplierState';
import type { SearchHotelsResponse } from '../shared/types';

describe('Hotel Rate Comparator workflow integration tests (all basic & advanced scenarios)', () => {
  let server: Server;
  let baseUrl: string;
  const previousMode = process.env.TEMPORAL_MODE;

  beforeAll(async () => {
    process.env.TEMPORAL_MODE = 'local';
    const app = createBackendApp({
      getSupplierBaseUrl: () => baseUrl,
      timeoutMs: 5000,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    process.env.TEMPORAL_MODE = previousMode;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    resetSupplierAttempts();
  });

  async function search(body: Record<string, unknown>): Promise<{
    status: number;
    data: SearchHotelsResponse;
  }> {
    const response = await fetch(`${baseUrl}/api/search-hotels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as SearchHotelsResponse;
    return { status: response.status, data };
  }

  it('returns Supplier A when A is cheaper', async () => {
    const { status, data } = await search({
      city: 'New York',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'normal', delayMs: 20, forcePrice: 150 },
        supplierB: { mode: 'normal', delayMs: 20, forcePrice: 210 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierA');
    expect(data.price).toBe(150);
  });

  it('returns Supplier B when B is cheaper', async () => {
    const { status, data } = await search({
      city: 'New York',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'normal', delayMs: 20, forcePrice: 240 },
        supplierB: { mode: 'normal', delayMs: 20, forcePrice: 170 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierB');
    expect(data.price).toBe(170);
  });

  it('breaks ties deterministically in favor of Supplier A', async () => {
    const { status, data } = await search({
      city: 'Chicago',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: { preset: 'tie' },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierA');
    expect(data.price).toBe(199);
    expect(data.details.supplierA.bestHotel?.price).toBe(199);
    expect(data.details.supplierB.bestHotel?.price).toBe(199);
  });

  it('returns Supplier B when Supplier A fails', async () => {
    const { status, data } = await search({
      city: 'London',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'error', delayMs: 10 },
        supplierB: { mode: 'normal', delayMs: 20, forcePrice: 205 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierB');
    expect(data.price).toBe(205);
    expect(data.details.supplierA.status).toBe('error');
  });

  it('returns an error when both suppliers fail', async () => {
    const { status, data } = await search({
      city: 'London',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'error', delayMs: 10 },
        supplierB: { mode: 'error', delayMs: 10 },
      },
    });

    expect(status).toBe(502);
    expect(data.status).toBe('error');
    expect(data.message).toMatch(/both suppliers failed/i);
  });

  it('uses the other supplier when one returns empty', async () => {
    const { status, data } = await search({
      city: 'Paris',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'empty', delayMs: 10 },
        supplierB: { mode: 'normal', delayMs: 20, forcePrice: 225 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierB');
    expect(data.details.supplierA.status).toBe('empty');
  });

  it('returns "No hotels found" when both suppliers return empty', async () => {
    const { status, data } = await search({
      city: 'Paris',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      simulate: {
        supplierA: { mode: 'empty', delayMs: 10 },
        supplierB: { mode: 'empty', delayMs: 10 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('empty');
    expect(data.message).toBe('No hotels found');
  });

  it('retries Supplier A when it fails twice and succeeds on attempt 3', async () => {
    const { status, data } = await search({
      city: 'Tokyo',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      searchId: 'retry-success-test',
      simulate: {
        supplierA: { mode: 'failTwice', delayMs: 10, forcePrice: 140 },
        supplierB: { mode: 'normal', delayMs: 20, forcePrice: 220 },
      },
    });

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierA');
    expect(data.price).toBe(140);
    expect(data.details.supplierA.attempts).toBe(3);
    expect(data.details.events.some((event) => event.type === 'supplier_retry')).toBe(true);
  });

  it('cancels/times out a >5s slow supplier and proceeds with the healthy supplier', async () => {
    const started = Date.now();
    const { status, data } = await search({
      city: 'San Francisco',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      searchId: 'slow-supplier-test',
      simulate: {
        supplierA: { mode: 'slow', delayMs: 7000 },
        supplierB: { mode: 'normal', delayMs: 100, forcePrice: 195 },
      },
    });
    const elapsed = Date.now() - started;

    expect(status).toBe(200);
    expect(data.status).toBe('found');
    expect(data.supplier).toBe('supplierB');
    expect(data.price).toBe(195);
    expect(data.details.supplierA.status).toBe('timeout');
    expect(data.details.events.some((event) => event.type === 'supplier_timeout')).toBe(true);
    // Must time out around 5s, NOT wait for the full 7s response
    expect(elapsed).toBeGreaterThanOrEqual(4800);
    expect(elapsed).toBeLessThan(6500);
  });

  it('stops gracefully on mid-flight user cancellation via cancel endpoint', async () => {
    const searchId = 'mid-flight-cancel-test';
    const started = Date.now();

    const searchPromise = search({
      city: 'New York',
      checkIn: '2026-07-01',
      checkOut: '2026-07-04',
      searchId,
      simulate: {
        supplierA: { mode: 'slow', delayMs: 8000 },
        supplierB: { mode: 'slow', delayMs: 8000 },
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 250));

    const cancelRes = await fetch(`${baseUrl}/api/search-hotels/${searchId}/cancel`, {
      method: 'POST',
    });
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as { cancelled: boolean };
    expect(cancelJson.cancelled).toBe(true);

    const { status, data } = await searchPromise;
    const elapsed = Date.now() - started;

    expect(status).toBe(499);
    expect(data.status).toBe('cancelled');
    expect(data.message).toBe('Search cancelled');
    expect(elapsed).toBeLessThan(2000);
  });
});
