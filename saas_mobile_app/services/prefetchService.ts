/**
 * Prefetch Service — Critical Screen Data Loader
 *
 * SOURCE OF TRUTH: React Query
 *
 * Provides fetchers that warm React Query cache on login,
 * so dashboard/tickets appear instantly without network delay.
 *
 * This service writes ONLY to React Query cache.
 * UI state should use Zustand only for ephemeral state.
 *
 * Tier 1 (Critical — prefetched immediately on login):
 *   - Full dashboard data (via useDashboardQuery's fetchDashboardData)
 *
 * (The former Tier 2 "important" prefetch was removed — see bottom of file.)
 */

import { queryClient } from '@/utils/queryClient';
import { queryKeys } from '@/utils/queryKeys';
import { fetchDashboardData, type DashboardData } from '@/hooks/useDashboardQuery';

// ---------------------------------------------------------------------------
// Helper: Check if error is an access-denied error
// ---------------------------------------------------------------------------

function isAccessDeniedError(error: any): boolean {
  if (!error) return false;
  const msg = error?.message || '';
  return msg.includes('403') || msg.includes('Access Denied') || msg.includes('Forbidden');
}

// ---------------------------------------------------------------------------
// Dashboard Prefetch (uses unified fetchDashboardData)
// ---------------------------------------------------------------------------

/**
 * Prefetch full dashboard data into React Query cache.
 * This replaces individual fetchers and writes directly to RQ.
 * Handles 403 errors gracefully - some users may not have access to all properties.
 */
export async function prefetchDashboard(propertyId: string): Promise<void> {
  if (!propertyId || propertyId === 'all') return;

  console.log('[prefetchService] Prefetching dashboard for:', propertyId);

  try {
    await queryClient.prefetchQuery({
      queryKey: queryKeys.property.dashboard(propertyId),
      queryFn: () => fetchDashboardData(propertyId),
      staleTime: 5 * 60 * 1000,
    });
    console.log('[prefetchService] Dashboard prefetch complete');
  } catch (error: any) {
    if (isAccessDeniedError(error)) {
      console.log('[prefetchService] Skipping dashboard prefetch - no access to property');
    } else {
      console.error('[prefetchService] Dashboard prefetch error:', error);
    }
  }
}

// ---------------------------------------------------------------------------
// Critical Prefetch (runs on login)
// ---------------------------------------------------------------------------

export async function prefetchCriticalOnLogin(
  propertyId: string,
  _options?: { signal?: AbortSignal }
): Promise<void> {
  if (!propertyId || propertyId === 'all') return;

  // Short delay to let the Supabase session token settle after sign-in. Was
  // 1500ms, which simply postponed the dashboard prefetch by a second and a half
  // on every login. serverApi now force-refreshes the token and retries once on a
  // 401, so a token that is not quite ready self-heals instead of needing to be
  // waited out.
  await new Promise((resolve) => setTimeout(resolve, 300));

  // Prefetch dashboard data - this is the main critical prefetch
  await prefetchDashboard(propertyId);

  // NOTE: a tickets prefetch used to live here. It was dead code in two ways:
  // it wrote a bare array while the list screen caches
  // `{ tickets, hasMore }`, and it hardcoded the query key
  // `['tickets', propertyId, 'all', 'all', 'false', '20']`, which never matched
  // the key the screen actually registers (that key also carries the category,
  // raisedBy, assignedTo, sort and search filters). So it spent a request on
  // every login and populated an entry nothing ever read. The dashboard prefetch
  // above already warms what the first screen needs.
}

// ---------------------------------------------------------------------------
// Important Prefetch — removed
// ---------------------------------------------------------------------------
//
// `prefetchImportantOnLogin` used to warm checklist, diesel, electricity, users
// and stock (plus a tickets list). Every one of those wrote the raw
// `serverApi` `{ data, error }` envelope under the screens' live query keys and
// marked it fresh for 5 minutes, while the screens cache entirely different
// shapes (checklist `{ templates, ... }`, users an array, stock
// `{ items, movements }`, ...). The result was empty screens for up to five
// minutes after login. The tickets entry used a key no screen reads. None of
// them reused the screen's own fetcher, so they were removed; each screen
// fetches its own data on first visit.
