import 'dotenv/config';
import { createBackendApp } from './app';

const port = Number(process.env.API_PORT || process.env.PORT || 4000);
const app = createBackendApp({
  getSupplierBaseUrl: () => process.env.SUPPLIER_BASE_URL?.trim() || `http://127.0.0.1:${port}`,
});

app.listen(port, '0.0.0.0', () => {
  console.log(`Backend API & mock suppliers listening on http://localhost:${port}`);
});
