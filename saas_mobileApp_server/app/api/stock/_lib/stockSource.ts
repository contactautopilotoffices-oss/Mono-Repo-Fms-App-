import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Per-property stock list switch, mirrored from the web app
 * (saas_one/backend/lib/stock/propertyStock.ts + frontend/lib/stock/itemSource.ts).
 *
 * 'legacy'  - the property's own item list.
 * 'catalog' - one row per monthly-requisition item; added/deleted only via the requisition list.
 */
export type StockItemSource = "legacy" | "catalog";

export const OLD_ITEM_LOCKED_MESSAGE =
  "This is an old stock item. This property now uses its monthly requisition items. Print the new QR codes from the Stock tab.";

export const REQUISITION_LIST_LOCKED_MESSAGE =
  "Items on this stock list come from the monthly requisition list and cannot be added or deleted here.";

export function toItemSource(value: unknown): StockItemSource {
  return value === "catalog" ? "catalog" : "legacy";
}

function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code || "")) return true;
  return /column .* does not exist|relation .* does not exist|could not find the .* column/i.test(error.message || "");
}

export async function getPropertyStockSource(propertyId: string): Promise<StockItemSource> {
  const { data, error } = await createAdminClient()
    .from("property_stock_settings")
    .select("item_source")
    .eq("property_id", propertyId)
    .maybeSingle();

  // Missing table/row means the property is on its old list. Any other error must not be
  // guessed at: guessing 'legacy' would unlock deleting a switched property's requisition items.
  if (error && !isMissingSchemaError(error)) throw error;
  if (!data) return "legacy";
  return toItemSource(data.item_source);
}

/** Is this row on the list the property is currently using? */
export async function isLiveStockItem(propertyId: string, item: { item_source?: string | null }): Promise<boolean> {
  return toItemSource(item?.item_source) === (await getPropertyStockSource(propertyId));
}
