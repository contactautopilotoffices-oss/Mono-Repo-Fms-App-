import { createAdminClient } from "@/lib/supabase/admin";
import { invalidatePattern } from "@/lib/cache";

type AdminClient = ReturnType<typeof createAdminClient>;

/** Today's date (YYYY-MM-DD) in IST. */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Shift a YYYY-MM-DD string by whole days (calendar arithmetic, no timezone drift). */
export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Drop every cached water-analytics payload for a property (all ranges). */
export async function invalidateWaterAnalytics(propertyId: string | null | undefined): Promise<void> {
  if (!propertyId) return;
  await invalidatePattern(`water:analytics:${propertyId}:*`);
}

/**
 * Add a tariff the way the web app does (water/tariffs POST): close every
 * open-ended tariff of the source the day before the new one starts, then insert
 * the new rate. effective_from defaults to today (IST).
 */
export async function createWaterTariff(
  admin: AdminClient,
  params: { sourceId: string; ratePerUnit: number; effectiveFrom?: string | null; userId: string }
) {
  const effectiveFrom = params.effectiveFrom || istToday();

  const { error: closeError } = await admin
    .from("water_tariffs")
    .update({ effective_to: addDays(effectiveFrom, -1) })
    .eq("source_id", params.sourceId)
    .is("effective_to", null);
  if (closeError) return { data: null, error: closeError };

  return admin
    .from("water_tariffs")
    .insert({
      source_id: params.sourceId,
      rate_per_unit: params.ratePerUnit,
      effective_from: effectiveFrom,
      created_by: params.userId,
    })
    .select("*")
    .single();
}
