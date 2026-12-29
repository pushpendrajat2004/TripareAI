import type { SearchHotelsRequest, SearchHotelsResponse } from '../../shared/types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export async function searchHotels(
  payload: SearchHotelsRequest,
  signal: AbortSignal,
): Promise<SearchHotelsResponse> {
  const response = await fetch(`${API_BASE}/api/search-hotels`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  const data = (await response.json()) as SearchHotelsResponse | { message?: string };

  if (response.status === 400) {
    throw new Error(data.message || 'Please check your search inputs and try again.');
  }

  return data as SearchHotelsResponse;
}

export async function cancelHotelSearch(searchId: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/search-hotels/${encodeURIComponent(searchId)}/cancel`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
    });
  } catch {
    // Client AbortController already stops the active request if cancel call races completion
  }
}

export interface HealthResponse {
  status: string;
  temporal: {
    mode: 'auto' | 'temporal' | 'local';
    connected: boolean;
    address: string;
    taskQueue: string;
  };
}

export async function fetchHealth(): Promise<HealthResponse | null> {
  try {
    const response = await fetch(`${API_BASE}/api/health`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as HealthResponse;
  } catch {
    return null;
  }
}
