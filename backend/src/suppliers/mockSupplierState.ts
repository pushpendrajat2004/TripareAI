import type { SupplierId } from '../../../shared/types';

interface AttemptEntry {
  count: number;
  updatedAt: number;
}

const ENTRY_TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 2000;

const attemptCounts = new Map<string, AttemptEntry>();

function makeKey(supplier: SupplierId, searchId: string): string {
  return `${supplier}:${searchId}`;
}

function pruneExpired(now: number): void {
  for (const [key, entry] of attemptCounts.entries()) {
    if (now - entry.updatedAt > ENTRY_TTL_MS) {
      attemptCounts.delete(key);
    }
  }
  while (attemptCounts.size > MAX_ENTRIES) {
    const oldestKey = attemptCounts.keys().next().value;
    if (!oldestKey) break;
    attemptCounts.delete(oldestKey);
  }
}

/**
 * Increments and returns the attempt counter for a given supplier + searchId pair.
 * Used to deterministically trigger "fail twice then succeed" behavior.
 */
export function recordSupplierAttempt(supplier: SupplierId, searchId: string): number {
  const now = Date.now();
  if (attemptCounts.size > MAX_ENTRIES / 2) {
    pruneExpired(now);
  }

  const key = makeKey(supplier, searchId);
  const existing = attemptCounts.get(key);
  const isFresh = existing && now - existing.updatedAt <= ENTRY_TTL_MS;
  const nextCount = isFresh ? existing.count + 1 : 1;

  attemptCounts.set(key, { count: nextCount, updatedAt: now });
  return nextCount;
}

export function getSupplierAttemptCount(supplier: SupplierId, searchId: string): number {
  const entry = attemptCounts.get(makeKey(supplier, searchId));
  if (!entry) return 0;
  if (Date.now() - entry.updatedAt > ENTRY_TTL_MS) {
    attemptCounts.delete(makeKey(supplier, searchId));
    return 0;
  }
  return entry.count;
}

export function resetSupplierAttempts(searchId?: string): void {
  if (!searchId) {
    attemptCounts.clear();
    return;
  }
  attemptCounts.delete(makeKey('supplierA', searchId));
  attemptCounts.delete(makeKey('supplierB', searchId));
}
