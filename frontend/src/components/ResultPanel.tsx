import { AlertCircle, Ban, CheckCircle2, SearchX } from 'lucide-react';
import {
  calculateNights,
  formatCurrency,
  formatSupplierName,
} from '../../../shared/rateSelector';
import type { SearchHotelsResponse, SupplierAttemptResult } from '../../../shared/types';

interface ResultPanelProps {
  result: SearchHotelsResponse | null;
  requestError: string | null;
  isLoading: boolean;
  elapsedLoadingMs: number;
  activeCity: string;
  onRetry: () => void;
  onCancel: () => void;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatSupplierStatusLabel(
  attempt: SupplierAttemptResult,
  winningSupplier?: string,
): { label: string; className: string } {
  if (attempt.status === 'success') {
    if (winningSupplier === attempt.supplier) {
      return { label: 'Selected', className: 'text-teal-700 font-semibold' };
    }
    return { label: 'Higher or tied', className: 'text-slate-600' };
  }
  if (attempt.status === 'timeout') {
    return { label: 'Timed out (>5s)', className: 'text-amber-700 font-medium' };
  }
  if (attempt.status === 'empty') {
    return { label: 'Empty', className: 'text-slate-500' };
  }
  if (attempt.status === 'cancelled') {
    return { label: 'Cancelled', className: 'text-slate-600' };
  }
  return { label: 'Failed', className: 'text-red-700 font-medium' };
}

export function ResultPanel({
  result,
  requestError,
  isLoading,
  elapsedLoadingMs,
  activeCity,
  onRetry,
  onCancel,
}: ResultPanelProps) {
  if (isLoading) {
    return (
      <section
        aria-label="Search in progress"
        className="bg-white border border-slate-200 rounded-xl p-5"
      >
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-teal-700">Comparing rates</p>
            <h2 className="text-xl font-semibold text-slate-900 mt-1">
              Querying suppliers for {activeCity || 'destination'}
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Supplier A and Supplier B run in parallel. Slow requests time out after 5.0 seconds.
            </p>
          </div>
          <span className="text-sm font-mono tabular-nums text-slate-600 shrink-0">
            {(elapsedLoadingMs / 1000).toFixed(1)}s
          </span>
        </div>

        <div className="overflow-x-auto mt-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                <th className="py-2.5 pr-4">Supplier</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5 text-right">Policy</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="h-11">
                <td className="py-2.5 pr-4 font-medium text-slate-900">Supplier A</td>
                <td className="py-2.5 pr-4 text-slate-500">Waiting for response</td>
                <td className="py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                  Up to 3 attempts · 5.0s cap
                </td>
              </tr>
              <tr className="h-11">
                <td className="py-2.5 pr-4 font-medium text-slate-900">Supplier B</td>
                <td className="py-2.5 pr-4 text-slate-500">Waiting for response</td>
                <td className="py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                  Up to 3 attempts · 5.0s cap
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            You can stop the active search workflow at any time.
          </p>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-semibold text-red-700 hover:underline underline-offset-2 whitespace-nowrap cursor-pointer"
          >
            Cancel search
          </button>
        </div>
      </section>
    );
  }

  if (requestError && !result) {
    return (
      <section
        role="alert"
        className="bg-white border border-red-200 rounded-xl p-5"
      >
        <div className="flex items-start gap-3">
          <AlertCircle aria-hidden="true" className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Unable to complete search</h2>
            <p className="text-sm text-slate-600 mt-1">{requestError}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-4 px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Try again
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!result) {
    return (
      <section
        aria-label="Comparison ready"
        className="bg-white border border-slate-200 rounded-xl p-5"
      >
        <h2 className="text-lg font-semibold text-slate-900">Ready to compare</h2>
        <p className="text-sm text-slate-600 mt-1.5 max-w-[60ch] leading-relaxed">
          Submit a destination and travel dates to run the parallel rate comparison workflow across
          Supplier A and Supplier B.
        </p>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 mt-6 pt-5 border-t border-slate-200 text-sm">
          <div>
            <dt className="font-medium text-slate-900">Lowest price wins</dt>
            <dd className="text-slate-500 mt-0.5">
              Compares each supplier&apos;s best room rate; exact ties deterministically pick Supplier A.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Automatic retries</dt>
            <dd className="text-slate-500 mt-0.5">
              Transient errors retry up to 3 attempts with exponential backoff before failing over.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">5-second timeout</dt>
            <dd className="text-slate-500 mt-0.5">
              A slow supplier exceeding 5 seconds is cancelled so the other supplier&apos;s rate returns.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-slate-900">Graceful cancellation</dt>
            <dd className="text-slate-500 mt-0.5">
              Use Cancel mid-flight to abort supplier requests and stop the workflow cleanly.
            </dd>
          </div>
        </dl>
      </section>
    );
  }

  const nights = calculateNights(result.checkIn, result.checkOut);
  const attempts = [result.details.supplierA, result.details.supplierB];
  const engineLabel =
    result.executionMode === 'temporal' ? 'Temporal Server' : 'Local workflow runner';

  return (
    <section
      aria-label="Comparison result"
      data-testid="search-result-panel"
      data-status={result.status}
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      {result.status === 'found' && result.price !== undefined && result.supplier && (
        <div className="pb-5 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium text-teal-700">
              <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5" />
              Best rate selected
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatSupplierName(result.supplier)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDuration(result.details.elapsedMs)}</span>
            <span aria-hidden="true">·</span>
            <span>{engineLabel}</span>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-3 mt-3">
            <div>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
                {result.name}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {result.city}{' '}
                <span aria-hidden="true" className="mx-1 text-slate-300">
                  ·
                </span>{' '}
                <span className="font-mono text-xs tabular-nums">
                  {result.checkIn} to {result.checkOut}
                </span>{' '}
                <span aria-hidden="true" className="mx-1 text-slate-300">
                  ·
                </span>{' '}
                <span className="font-mono text-xs text-slate-500">{result.hotelId}</span>
              </p>
            </div>
            <div className="sm:text-right shrink-0">
              <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900">
                {formatCurrency(result.price)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                per night
                {nights > 1 ? ` · ${formatCurrency(result.price * nights)} total` : ''}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 mt-4 leading-relaxed">
            {result.details.selectionReason}
          </p>
        </div>
      )}

      {result.status === 'empty' && (
        <div className="pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <SearchX aria-hidden="true" className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold text-slate-900">No hotels found</h2>
              <p className="text-sm text-slate-600 mt-1">{result.details.selectionReason}</p>
              <p className="text-xs text-slate-500 mt-2 tabular-nums">
                {result.city} · {formatDuration(result.details.elapsedMs)} · {engineLabel}
              </p>
            </div>
          </div>
        </div>
      )}

      {result.status === 'cancelled' && (
        <div className="pb-5 border-b border-slate-200">
          <div className="flex items-start gap-3">
            <Ban aria-hidden="true" className="w-5 h-5 text-slate-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold text-slate-900">Search cancelled</h2>
              <p className="text-sm text-slate-600 mt-1">
                {result.details.selectionReason}
              </p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 text-sm font-medium text-teal-700 hover:underline underline-offset-2 cursor-pointer"
              >
                Run search again
              </button>
            </div>
          </div>
        </div>
      )}

      {result.status === 'error' && (
        <div className="pb-5 border-b border-slate-200" role="alert">
          <div className="flex items-start gap-3">
            <AlertCircle aria-hidden="true" className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-xl font-semibold text-slate-900">{result.message}</h2>
              <p className="text-sm text-slate-600 mt-1">{result.details.selectionReason}</p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                Retry search
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-5">
        <h3 className="text-xs font-semibold text-slate-700 mb-2">Supplier comparison</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3">Supplier</th>
                <th className="py-2 pr-3">Outcome</th>
                <th className="py-2 pr-3">Lowest quote</th>
                <th className="py-2 pr-3 text-right">Attempts</th>
                <th className="py-2 text-right">Elapsed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attempts.map((attempt) => {
                const statusInfo = formatSupplierStatusLabel(attempt, result.supplier);
                return (
                  <tr key={attempt.supplier} className="h-11">
                    <td className="py-2 pr-3 font-medium text-slate-900 whitespace-nowrap">
                      {formatSupplierName(attempt.supplier)}
                    </td>
                    <td className={`py-2 pr-3 whitespace-nowrap ${statusInfo.className}`}>
                      {statusInfo.label}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {attempt.bestHotel
                        ? `${formatCurrency(attempt.bestHotel.price)} — ${attempt.bestHotel.name}`
                        : attempt.errorMessage || 'No rooms'}
                    </td>
                    <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-600">
                      {attempt.attempts}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatDuration(attempt.elapsedMs)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {result.details.events.length > 0 && (
        <div className="mt-6 pt-5 border-t border-slate-200">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-semibold text-slate-700">Workflow timeline</h3>
            <span className="text-xs font-mono text-slate-400">{result.searchId}</span>
          </div>
          <ol className="space-y-1.5 text-xs">
            {result.details.events.map((event, index) => (
              <li
                key={`${event.type}-${index}`}
                className="flex items-baseline gap-3 text-slate-600 leading-relaxed"
              >
                <span className="font-mono tabular-nums text-slate-400 w-16 shrink-0 text-right">
                  +{event.elapsedMs}ms
                </span>
                <span
                  className={
                    event.type === 'supplier_timeout' || event.type === 'supplier_retry'
                      ? 'text-amber-700'
                      : event.type === 'supplier_failed' || event.type === 'workflow_failed'
                        ? 'text-red-700'
                        : event.type === 'rate_selected'
                          ? 'text-teal-700 font-medium'
                          : 'text-slate-700'
                  }
                >
                  {event.message}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
