import express, { type Express } from 'express';
import { createSearchRouter } from './routes/searchRoutes';
import { createMockSupplierRouter } from './suppliers/mockSupplierRoutes';

export interface BackendAppOptions {
  getSupplierBaseUrl: () => string;
  timeoutMs?: number;
}

export function createBackendApp(options: BackendAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.use(createMockSupplierRouter());
  app.use('/api', createSearchRouter(options));

  return app;
}
