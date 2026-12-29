# Hotel Rate Comparator using Temporal Workflows:

**Candidate:** Pushpendra Singh (Roll No: 23126041)  
**Stack:** TypeScript · Node.js · Express · Temporal SDK · React · Vite · Tailwind CSS · Jest

**Live** https://tripare-ai.vercel.app/

A full-stack TypeScript monorepo that compares hotel rates across two mock suppliers (**Supplier A** and **Supplier B**) in parallel using **Temporal Workflows**, with retries for transient failures, a 5-second slow-supplier timeout, deterministic tie-breaking, and graceful mid-flight cancellation.

## At a Glance (For Reviewers):

- **Requirement Coverage:** Implements all 7 basic scenarios and all 3 advanced scenarios (`>5s` timeout cancellation, `failTwice` retry recovery, and mid-flight user cancellation), verified by Jest test suites in `tests/`.
- **Resilient Runtime:** Connects to a real Temporal Server and Worker when available, and automatically falls back to an in-process local workflow runner (`TEMPORAL_MODE=auto`) when the Temporal CLI/server is absent.
- **Zero External Dependencies:** Includes deterministic mock supplier endpoints (`/supplierA/hotels`, `/supplierB/hotels`) and requires no external hotel API keys or database for evaluation.

## Architecture:

```text
React UI (frontend/)
   │  POST /api/search-hotels  |  POST /api/search-hotels/:searchId/cancel
   ▼
Express API & Mock Suppliers (backend/ + server.ts)
   │  Starts / signals workflow (TEMPORAL_MODE: auto | temporal | local)
   ▼
Temporal Server + Worker (worker/)  ──►  Parallel Activities  ──►  Rate Selector (shared/)
```

Quick Start
Prerequisites
Node.js 20+ (tested on Node 22)

npm 10+

Temporal CLI (optional for local Temporal Server mode):

macOS: brew install temporal

Linux / others: see Temporal CLI installation

1. Install dependencies:
```
npm install
```

2. Option A: Single-Command Dev Server (Fastest Check):
```
npm run dev
```
Starts Express (/api/*, /supplierA/hotels, /supplierB/hotels) and Vite middleware together on http://localhost:3000. When TEMPORAL_MODE=auto and no Temporal Server is reachable on localhost:7233, the backend runs the identical orchestration semantics via backend/src/temporal/localRunner.ts.

3. Option B: Full Distributed Temporal Setup (4 Terminals):
```
# Terminal 1: Start local Temporal dev server (Web UI at http://localhost:8233)
temporal server start-dev

# Terminal 2: Start Express API + Mock Suppliers (http://localhost:4000)
SUPPLIER_BASE_URL=[http://127.0.0.1:4000](http://127.0.0.1:4000) npm run dev:api

# Terminal 3: Start Temporal Worker
npm run dev:worker

# Terminal 4: Start React Frontend (http://localhost:3000, proxying /api and /supplier* to :4000)
npm run dev:web
```

For Windows PowerShell, use this in Terminal 2 instead:
```
$env:SUPPLIER_BASE_URL = "[http://127.0.0.1:4000](http://127.0.0.1:4000)"
npm run dev:api
```
4. Run Tests:
```
npm test
```

Runs the full Jest suite (tests/):

tests/rateSelector.test.ts — Pure rate selection & date validation tests

tests/mockSuppliers.test.ts — Mock supplier API endpoints, header triggers, failTwice counter, and HTTP 400 validation

tests/workflow.test.ts — End-to-end integration tests for all 7 basic scenarios and all 3 advanced scenarios (>5s timeout cancellation, failTwice retry recovery, mid-flight user cancellation)

tests/temporalWorkflow.test.ts — Direct verification of worker/src/workflows.ts retry policy, 5s timeout, parallel execution, deterministic tie-breaking, and cancelSearch signal handling

Rate Selection Rules:

Lower price wins (compares the lowest room rate returned by each supplier).

Exact price tie deterministically selects Supplier A.

One supplier fails, times out (>5s), or returns empty → proceeds with the other supplier's result.

Both suppliers return empty → returns "No hotels found".

Both suppliers fail → returns a clear error (HTTP 502).

Reference Details:

Repository Layout
```
.
├── frontend/          # React + TypeScript UI (Vite + Tailwind CSS)
│   └── src/
│       ├── components/  # SearchForm, ResultPanel, SearchHistory
│       ├── api.ts       # Fetch client for /api/search-hotels & cancel endpoint
│       └── App.tsx
├── backend/           # Node.js + Express + TypeScript API & mock suppliers
│   └── src/
│       ├── routes/      # POST /api/search-hotels, POST /api/search-hotels/:searchId/cancel, GET /api/health
│       ├── suppliers/   # GET /supplierA/hotels & GET /supplierB/hotels + failTwice state
│       └── temporal/    # Temporal SDK client + auto-fallback local workflow runner
├── worker/            # Temporal TypeScript Worker, Workflow & Activities
│   └── src/
│       ├── workflows.ts   # hotelRateComparatorWorkflow (parallel, retries, 5s timeout, cancelSearch signal)
│       ├── activities.ts  # fetchSupplierAHotels & fetchSupplierBHotels with AbortSignal propagation
│       └── index.ts       # Worker entrypoint
├── shared/            # Shared TypeScript types, deterministic rate selector, and hotel catalog
├── tests/             # Jest unit, mock API, Temporal workflow, and integration test suites
├── server.ts          # Unified dev/prod server serving Express + Vite on port 3000
└── .env.example       # Documented environment variables
```

Environment Variables:

Copy .env.example to .env if running services standalone
```
Variable	Default	Description
PORT	3000	Unified server port (server.ts)
API_PORT	4000	Standalone backend API port (npm run dev:api)
SUPPLIER_BASE_URL	Unified server: http://127.0.0.1:3000; standalone API: http://127.0.0.1:4000	Base URL called by the Temporal worker / local runner for /supplierA/hotels and /supplierB/hotels
TEMPORAL_MODE	auto	auto (use Temporal if reachable, else local runner), temporal (strict), or local
TEMPORAL_ADDRESS	localhost:7233	Temporal gRPC server address
TEMPORAL_NAMESPACE	default	Temporal namespace
TEMPORAL_TASK_QUEUE	hotel-rate-comparator	Task queue shared by backend client and worker
SUPPLIER_TIMEOUT_MS	5000	Per-supplier activity timeout before cancellation
VITE_API_BASE_URL	""	Optional API origin override for standalone frontend
```

Mock Supplier API Triggers:

Both GET /supplierA/hotels and GET /supplierB/hotels return [{ hotelId, name, price }] and accept triggers via query parameters or HTTP headers
```
Query ParamHeaderValues / Behaviorcityx-cityDestination city name (default New York)searchIdx-search-idKey for tracking failTwice attemptsmodex-simulate-modenormal, slow (6.5s delay), timeout (15s delay), empty ([]), error (HTTP 500), failTwice (HTTP 503 twice per searchId, then 200)delayMsx-simulate-delay-msCustom delay in ms (0–20000)priceOffsetx-simulate-price-offsetAdjusts returned prices for testingforcePricex-simulate-force-pricePins the lowest hotel price (used by exact tie tests)
```

Assumptions, Security & Known Limitations:

No external hotel APIs: Supplier A and Supplier B are deterministic mock Express endpoints returning curated data for six major cities and deterministic generated hotels for any other city.

In-memory state (no database): failTwice attempt counters and active search cancellation handles live in server memory with TTL and size bounds; restarting the backend clears them.

Container / free-tier hosting fallback: In environments without the temporal CLI binary, TEMPORAL_MODE=auto transparently uses the in-process local workflow runner and surfaces the active engine in the UI and API response (executionMode field).

Input & request safety: API routes validate city names, calendar YYYY-MM-DD date ranges, searchId formats, simulation modes, and bounded delays; supplier requests always target the server-configured SUPPLIER_BASE_URL rather than user-supplied URLs.

Single-winner output: Per specification, POST /api/search-hotels returns the single winning { hotelId, name, price, supplier } offer alongside supplier comparison metadata and execution timeline events.
