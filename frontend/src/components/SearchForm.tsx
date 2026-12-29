import { useState } from 'react';
import { CalendarDays, MapPin, Loader2, X } from 'lucide-react';
import { SUGGESTED_CITIES } from '../../../shared/hotelCatalog';
import {
  calculateNights,
  isValidIsoDate,
  SIMULATION_PRESETS,
} from '../../../shared/rateSelector';
import type { SimulationPresetId } from '../../../shared/types';

export interface SearchFormValues {
  city: string;
  checkIn: string;
  checkOut: string;
  preset: SimulationPresetId;
}

interface SearchFormProps {
  values: SearchFormValues;
  isLoading: boolean;
  elapsedLoadingMs: number;
  onChange: (next: SearchFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

interface FieldErrors {
  city?: string;
  checkIn?: string;
  checkOut?: string;
}

export function SearchForm({
  values,
  isLoading,
  elapsedLoadingMs,
  onChange,
  onSubmit,
  onCancel,
}: SearchFormProps) {
  const [errors, setErrors] = useState<FieldErrors>({});

  const selectedPreset =
    SIMULATION_PRESETS.find((preset) => preset.id === values.preset) ?? SIMULATION_PRESETS[0];
  const nights = calculateNights(values.checkIn, values.checkOut);

  const validate = (): boolean => {
    const nextErrors: FieldErrors = {};
    if (!values.city.trim()) {
      nextErrors.city = 'Enter a destination city.';
    }
    if (!values.checkIn || !isValidIsoDate(values.checkIn)) {
      nextErrors.checkIn = 'Choose a valid check-in date.';
    }
    if (!values.checkOut || !isValidIsoDate(values.checkOut)) {
      nextErrors.checkOut = 'Choose a valid check-out date.';
    } else if (isValidIsoDate(values.checkIn) && values.checkOut <= values.checkIn) {
      nextErrors.checkOut = 'Check-out must be after check-in.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;
    if (!validate()) return;
    onSubmit();
  };

  return (
    <section
      id="search"
      aria-labelledby="search-form-heading"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="mb-4">
        <h2 id="search-form-heading" className="text-base font-semibold text-slate-900">
          Search parameters
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Enter stay details to query both hotel suppliers in parallel.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="city-input" className="block text-sm font-medium text-slate-700 mb-1.5">
            City
          </label>
          <div className="relative">
            <MapPin
              aria-hidden="true"
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              id="city-input"
              name="city"
              type="text"
              autoComplete="address-level2"
              placeholder="e.g. New York"
              value={values.city}
              disabled={isLoading}
              aria-invalid={Boolean(errors.city)}
              aria-describedby={errors.city ? 'city-error' : 'city-suggestions'}
              onChange={(event) => {
                onChange({ ...values, city: event.target.value });
                if (errors.city) setErrors((prev) => ({ ...prev, city: undefined }));
              }}
              className={`w-full pl-9 pr-3 py-2.5 text-sm bg-white border rounded-lg text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30 focus-visible:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500 ${
                errors.city ? 'border-red-400' : 'border-slate-300'
              }`}
            />
          </div>
          {errors.city ? (
            <p id="city-error" role="alert" className="text-xs text-red-700 mt-1.5">
              {errors.city}
            </p>
          ) : (
            <div
              id="city-suggestions"
              className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-2 text-xs text-slate-500"
            >
              {SUGGESTED_CITIES.map((city, idx) => (
                <span key={city} className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      onChange({ ...values, city });
                      if (errors.city) setErrors((prev) => ({ ...prev, city: undefined }));
                    }}
                    className={`underline-offset-2 transition-colors hover:text-teal-700 hover:underline disabled:opacity-50 whitespace-nowrap cursor-pointer ${
                      values.city.trim().toLowerCase() === city.toLowerCase()
                        ? 'text-teal-700 font-medium underline'
                        : 'text-slate-600'
                    }`}
                  >
                    {city}
                  </button>
                  {idx < SUGGESTED_CITIES.length - 1 && (
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="checkin-input"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Check-in date
            </label>
            <div className="relative">
              <CalendarDays
                aria-hidden="true"
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                id="checkin-input"
                name="checkIn"
                type="date"
                value={values.checkIn}
                disabled={isLoading}
                aria-invalid={Boolean(errors.checkIn)}
                aria-describedby={errors.checkIn ? 'checkin-error' : undefined}
                onChange={(event) => {
                  onChange({ ...values, checkIn: event.target.value });
                  if (errors.checkIn) setErrors((prev) => ({ ...prev, checkIn: undefined }));
                }}
                className={`w-full pl-9 pr-3 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30 focus-visible:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500 ${
                  errors.checkIn ? 'border-red-400' : 'border-slate-300'
                }`}
              />
            </div>
            {errors.checkIn && (
              <p id="checkin-error" role="alert" className="text-xs text-red-700 mt-1.5">
                {errors.checkIn}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="checkout-input"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Check-out date
            </label>
            <div className="relative">
              <CalendarDays
                aria-hidden="true"
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                id="checkout-input"
                name="checkOut"
                type="date"
                value={values.checkOut}
                disabled={isLoading}
                aria-invalid={Boolean(errors.checkOut)}
                aria-describedby={errors.checkOut ? 'checkout-error' : undefined}
                onChange={(event) => {
                  onChange({ ...values, checkOut: event.target.value });
                  if (errors.checkOut) setErrors((prev) => ({ ...prev, checkOut: undefined }));
                }}
                className={`w-full pl-9 pr-3 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30 focus-visible:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500 ${
                  errors.checkOut ? 'border-red-400' : 'border-slate-300'
                }`}
              />
            </div>
            {errors.checkOut && (
              <p id="checkout-error" role="alert" className="text-xs text-red-700 mt-1.5">
                {errors.checkOut}
              </p>
            )}
          </div>
        </div>

        {nights > 0 && !errors.checkOut && (
          <p className="text-xs text-slate-500 tabular-nums -mt-2">
            Stay length: {nights} night{nights === 1 ? '' : 's'}
          </p>
        )}

        <div id="scenarios" className="pt-4 border-t border-slate-200">
          <label
            htmlFor="scenario-select"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Workflow scenario
          </label>
          <select
            id="scenario-select"
            name="preset"
            value={values.preset}
            disabled={isLoading}
            onChange={(event) =>
              onChange({ ...values, preset: event.target.value as SimulationPresetId })
            }
            className="w-full px-3 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700/30 focus-visible:border-teal-700 disabled:bg-slate-50 disabled:text-slate-500"
          >
            {SIMULATION_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            {selectedPreset.description}
          </p>
        </div>

        <div className="pt-2">
          {!isLoading ? (
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2 whitespace-nowrap cursor-pointer"
            >
              Compare rates
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <div
                role="status"
                aria-live="polite"
                className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-teal-700" />
                <span className="tabular-nums">
                  Searching {(elapsedLoadingMs / 1000).toFixed(1)}s
                </span>
              </div>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 py-2.5 text-sm font-semibold text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-lg transition-colors inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X aria-hidden="true" className="w-4 h-4" />
                Cancel
              </button>
            </div>
          )}
        </div>
      </form>
    </section>
  );
}
