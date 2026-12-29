import { useEffect, useRef, useState } from 'react';
import { SIMULATION_PRESETS } from '../../shared/rateSelector';
import type { SearchHotelsResponse } from '../../shared/types';
import { cancelHotelSearch, fetchHealth, searchHotels } from './api';
import { ResultPanel } from './components/ResultPanel';
import { SearchForm, type SearchFormValues } from './components/SearchForm';
import { SearchHistory, type HistoryItem } from './components/SearchHistory';

function getFutureDateIso(daysFromNow: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

function createSearchId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `srch-${randomPart}`;
}

const DEFAULT_FORM_VALUES: SearchFormValues = {
  city: 'New York',
  checkIn: getFutureDateIso(14),
  checkOut: getFutureDateIso(17),
  preset: 'default',
};

export default function App() {
  const [formValues, setFormValues] = useState<SearchFormValues>(DEFAULT_FORM_VALUES);
  const [isLoading, setIsLoading] = useState(false);
  const [elapsedLoadingMs, setElapsedLoadingMs] = useState(0);
  const [result, setResult] = useState<SearchHotelsResponse | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(null);
  const [temporalConnected, setTemporalConnected] = useState<boolean | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeSearchIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void fetchHealth().then((health) => {
      if (active && health) {
        setTemporalConnected(health.temporal.connected);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isLoading) {
      setElapsedLoadingMs(0);
      return;
    }
    const intervalId = window.setInterval(() => {
      setElapsedLoadingMs(Date.now() - startedAtRef.current);
    }, 100);
    return () => window.clearInterval(intervalId);
  }, [isLoading]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const runSearch = async () => {
    abortControllerRef.current?.abort();

    const searchId = createSearchId();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    activeSearchIdRef.current = searchId;
    startedAtRef.current = Date.now();

    const preset =
      SIMULATION_PRESETS.find((item) => item.id === formValues.preset) ?? SIMULATION_PRESETS[0];

    setIsLoading(true);
    setRequestError(null);
    setElapsedLoadingMs(0);

    try {
      const response = await searchHotels(
        {
          city: formValues.city.trim(),
          checkIn: formValues.checkIn,
          checkOut: formValues.checkOut,
          searchId,
          simulate: {
            preset: formValues.preset,
          },
        },
        controller.signal,
      );

      if (activeSearchIdRef.current !== searchId) {
        return;
      }

      setResult(response);
      setSelectedHistoryId(response.searchId);
      setHistory((prev) => [
        { id: response.searchId, scenarioLabel: preset.label, response },
        ...prev.slice(0, 19),
      ]);
    } catch (error) {
      if (activeSearchIdRef.current !== searchId) {
        return;
      }

      if (error instanceof DOMException && error.name === 'AbortError') {
        const elapsedMs = Date.now() - startedAtRef.current;
        const cancelledResponse: SearchHotelsResponse = {
          status: 'cancelled',
          searchId,
          city: formValues.city.trim(),
          checkIn: formValues.checkIn,
          checkOut: formValues.checkOut,
          message: 'Search cancelled',
          executionMode: temporalConnected ? 'temporal' : 'local',
          details: {
            supplierA: {
              supplier: 'supplierA',
              status: 'cancelled',
              hotels: [],
              bestHotel: null,
              attempts: 0,
              elapsedMs,
              errorMessage: 'Cancelled by user',
            },
            supplierB: {
              supplier: 'supplierB',
              status: 'cancelled',
              hotels: [],
              bestHotel: null,
              attempts: 0,
              elapsedMs,
              errorMessage: 'Cancelled by user',
            },
            selectionReason: 'User cancelled the search mid-flight before suppliers finished.',
            events: [
              {
                timestampMs: startedAtRef.current,
                elapsedMs: 0,
                type: 'workflow_started',
                message: `Started hotel rate comparison for ${formValues.city.trim()}.`,
              },
              {
                timestampMs: Date.now(),
                elapsedMs,
                type: 'workflow_cancelled',
                message: 'Cancellation signal sent; stopped workflow gracefully.',
              },
            ],
            elapsedMs,
          },
        };

        setResult(cancelledResponse);
        setSelectedHistoryId(searchId);
        setHistory((prev) => [
          { id: searchId, scenarioLabel: preset.label, response: cancelledResponse },
          ...prev.slice(0, 19),
        ]);
      } else {
        setResult(null);
        setRequestError(
          error instanceof Error ? error.message : 'Unable to reach the hotel comparison API.',
        );
      }
    } finally {
      if (activeSearchIdRef.current === searchId) {
        setIsLoading(false);
        activeSearchIdRef.current = null;
        abortControllerRef.current = null;
      }
    }
  };

  const handleCancel = () => {
    const searchId = activeSearchIdRef.current;
    if (searchId) {
      void cancelHotelSearch(searchId);
    }
    abortControllerRef.current?.abort();
  };

  const handleReset = () => {
    if (isLoading) {
      handleCancel();
    }
    setFormValues(DEFAULT_FORM_VALUES);
    setResult(null);
    setRequestError(null);
    setSelectedHistoryId(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-[1160px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            RateCompare
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#search"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Search
            </a>
            <a
              href="#scenarios"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Scenarios
            </a>
            <a
              href="#history"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              History
            </a>
          </nav>

          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            New search
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 w-full max-w-[1160px] mx-auto px-6 py-6 md:py-7">
        <div className="mb-5">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 text-balance">
            Compare hotel rates across suppliers
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-1.5 max-w-[68ch]">
            Dispatches parallel Supplier A and Supplier B requests with automatic retries, a
            5-second slow-supplier timeout, and mid-flight cancellation.
            {temporalConnected !== null && (
              <span className="text-slate-500">
                {' '}
                Engine: {temporalConnected ? 'Temporal Server' : 'Local workflow runner'}.
              </span>
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5">
            <SearchForm
              values={formValues}
              isLoading={isLoading}
              elapsedLoadingMs={elapsedLoadingMs}
              onChange={setFormValues}
              onSubmit={() => void runSearch()}
              onCancel={handleCancel}
            />
          </div>

          <div className="lg:col-span-7">
            <ResultPanel
              result={result}
              requestError={requestError}
              isLoading={isLoading}
              elapsedLoadingMs={elapsedLoadingMs}
              activeCity={formValues.city.trim()}
              onRetry={() => void runSearch()}
              onCancel={handleCancel}
            />
          </div>
        </div>

        <SearchHistory
          items={history}
          selectedId={selectedHistoryId}
          onSelect={(item) => {
            setResult(item.response);
            setRequestError(null);
            setSelectedHistoryId(item.id);
          }}
        />
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1160px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>RateCompare · Temporal Hotel Rate Comparator</span>
          <span>GET /supplierA/hotels · GET /supplierB/hotels · POST /api/search-hotels</span>
        </div>
      </footer>
    </div>
  );
}
