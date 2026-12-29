const MAX_ACTIVE_SEARCHES = 500;

type CancelCallback = () => Promise<void> | void;

const activeSearches = new Map<string, CancelCallback>();

export function registerActiveSearch(searchId: string, onCancel: CancelCallback): void {
  if (activeSearches.size >= MAX_ACTIVE_SEARCHES) {
    const oldest = activeSearches.keys().next().value;
    if (oldest) activeSearches.delete(oldest);
  }
  activeSearches.set(searchId, onCancel);
}

export function unregisterActiveSearch(searchId: string): void {
  activeSearches.delete(searchId);
}

export async function cancelActiveSearch(searchId: string): Promise<boolean> {
  const cancelFn = activeSearches.get(searchId);
  if (!cancelFn) {
    return false;
  }
  await cancelFn();
  return true;
}

export function hasActiveSearch(searchId: string): boolean {
  return activeSearches.has(searchId);
}
