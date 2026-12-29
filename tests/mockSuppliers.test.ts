import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import request from 'supertest';
import { createBackendApp } from '../backend/src/app';
import { resetSupplierAttempts } from '../backend/src/suppliers/mockSupplierState';

describe('Mock Supplier APIs', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createBackendApp({
      getSupplierBaseUrl: () => baseUrl,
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
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    resetSupplierAttempts();
  });

  it('returns [{ hotelId, name, price }] for Supplier A and Supplier B', async () => {
    const resA = await request(server).get('/supplierA/hotels?city=New%20York&delayMs=0');
    const resB = await request(server).get('/supplierB/hotels?city=New%20York&delayMs=0');

    expect(resA.status).toBe(200);
    expect(Array.isArray(resA.body)).toBe(true);
    expect(resA.body.length).toBeGreaterThan(0);
    expect(resA.body[0]).toEqual(
      expect.objectContaining({
        hotelId: expect.any(String),
        name: expect.any(String),
        price: expect.any(Number),
      }),
    );

    expect(resB.status).toBe(200);
    expect(Array.isArray(resB.body)).toBe(true);
    expect(resB.body.length).toBeGreaterThan(0);
  });

  it('supports header-based empty and error simulation triggers', async () => {
    const emptyRes = await request(server)
      .get('/supplierA/hotels?city=London')
      .set('x-simulate-mode', 'empty')
      .set('x-simulate-delay-ms', '0');

    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual([]);

    const errorRes = await request(server)
      .get('/supplierB/hotels?city=London')
      .set('x-simulate-mode', 'error')
      .set('x-simulate-delay-ms', '0');

    expect(errorRes.status).toBe(500);
    expect(errorRes.body.error).toMatch(/Supplier B/i);
  });

  it('supports failTwice keyed by x-search-id (fails 1st & 2nd, succeeds on 3rd)', async () => {
    const searchId = 'test-fail-twice-key';

    const attempt1 = await request(server)
      .get('/supplierA/hotels?city=Tokyo')
      .set('x-search-id', searchId)
      .set('x-simulate-mode', 'failTwice')
      .set('x-simulate-delay-ms', '0');
    expect(attempt1.status).toBe(503);
    expect(attempt1.headers['x-supplier-attempts']).toBe('1');

    const attempt2 = await request(server)
      .get('/supplierA/hotels?city=Tokyo')
      .set('x-search-id', searchId)
      .set('x-simulate-mode', 'failTwice')
      .set('x-simulate-delay-ms', '0');
    expect(attempt2.status).toBe(503);
    expect(attempt2.headers['x-supplier-attempts']).toBe('2');

    const attempt3 = await request(server)
      .get('/supplierA/hotels?city=Tokyo')
      .set('x-search-id', searchId)
      .set('x-simulate-mode', 'failTwice')
      .set('x-simulate-delay-ms', '0');
    expect(attempt3.status).toBe(200);
    expect(attempt3.headers['x-supplier-attempts']).toBe('3');
    expect(Array.isArray(attempt3.body)).toBe(true);
    expect(attempt3.body.length).toBeGreaterThan(0);
  });

  it('rejects invalid /api/search-hotels inputs cleanly with HTTP 400', async () => {
    const res = await request(server).post('/api/search-hotels').send({
      city: '',
      checkIn: '2026-08-10',
      checkOut: '2026-08-05',
    });

    expect(res.status).toBe(400);
    expect(res.body.status).toBe('error');
  });
});
