import { formatCurrency, formatSupplierName } from '../../../shared/rateSelector';
import type { SearchHotelsResponse } from '../../../shared/types';

export interface HistoryItem {
  id: string;
  scenarioLabel: string;
  response: SearchHotelsResponse;
}

interface SearchHistoryProps {
  items: HistoryItem[];
  selectedId: string | null;
  onSelect: (item: HistoryItem) => void;
}

export function SearchHistory({ items, selectedId, onSelect }: SearchHistoryProps) {
  return (
    <section
      id="history"
      aria-labelledby="history-heading"
      className="bg-white border border-slate-200 rounded-xl p-5 mt-5"
    >
      <div className="flex items-baseline justify-between gap-4 mb-4">
        <h2 id="history-heading" className="text-base font-semibold text-slate-900">
          Recent searches
        </h2>
        <span className="text-xs text-slate-500 tabular-nums">
          {items.length} {items.length === 1 ? 'run' : 'runs'} this session
        </span>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-slate-500 py-4 border-t border-slate-100">
          Completed, cancelled, and failed comparisons will appear here so you can inspect any run.
        </p>
      ) : (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-slate-500 border-b border-slate-200">
                <th className="py-2.5 pr-4">City</th>
                <th className="py-2.5 pr-4">Scenario</th>
                <th className="py-2.5 pr-4">Outcome</th>
                <th className="py-2.5 pr-4">Supplier</th>
                <th className="py-2.5 pr-4 text-right">Price</th>
                <th className="py-2.5 text-right">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => {
                const { response } = item;
                const isSelected = selectedId === item.id;
                const outcomeText =
                  response.status === 'found'
                    ? response.name
                    : response.status === 'empty'
                      ? 'No hotels found'
                      : response.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Error';
                const outcomeTone =
                  response.status === 'error'
                    ? 'text-red-700'
                    : response.status === 'empty' || response.status === 'cancelled'
                      ? 'text-slate-500'
                      : 'text-slate-900';

                return (
                  <tr
                    key={item.id}
                    className={`h-11 transition-colors ${
                      isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 pr-4 font-medium text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelect(item)}
                        className="text-left hover:text-teal-700 hover:underline underline-offset-2 focus-visible:outline-none focus-visible:underline cursor-pointer"
                      >
                        {response.city}
                      </button>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 whitespace-nowrap">
                      {item.scenarioLabel}
                    </td>
                    <td className={`py-2.5 pr-4 whitespace-nowrap ${outcomeTone}`}>
                      {outcomeText}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 whitespace-nowrap">
                      {response.supplier ? formatSupplierName(response.supplier) : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {response.price !== undefined ? formatCurrency(response.price) : '—'}
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {response.details.elapsedMs} ms
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
