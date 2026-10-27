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

export function itemSourceOf(item: { item_source?: string | null } | null | undefined): StockItemSource {
  return toItemSource(item?.item_source);
}

/** Rows on the given list (web frontend/lib/stock/itemSource.ts liveItems). */
export function liveItems<T extends { item_source?: string | null }>(items: T[], source: StockItemSource): T[] {
  return items.filter((item) => itemSourceOf(item) === source);
}

/**
 * Movements that belong to the list the property is using. Movements whose item was
 * deleted (item_id null) only show while the property is on its old list.
 */
export function movementsForItems<T extends { item_id?: string | null }>(
  movements: T[],
  liveItemIds: Set<string>,
  source: StockItemSource
): T[] {
  return movements.filter((m) => (m.item_id ? liveItemIds.has(m.item_id) : source === "legacy"));
}

/** Stock item code for a requisition item: stable, and never clashes with old codes. */
export function requisitionStockCode(catalogItem: { id: string; item_code?: string | null }): string {
  const base = catalogItem.item_code || `ITM-${catalogItem.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
  return `REQ-${base}`;
}

const PAGE_SIZE = 1000;

/** Every row of a query, page by page: PostgREST returns at most 1000 rows per request. */
async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

interface CatalogItemForStock {
  id: string;
  name: string;
  item_code?: string | null;
  category?: string | null;
  unit?: string | null;
}

/**
 * Items a property sees on its monthly requisition (web backend/lib/stock/propertyStock.ts
 * getRequisitionCatalog): active, on the standard list, assigned to the property or everyone.
 */
async function getRequisitionCatalog(organizationId: string, propertyId: string): Promise<CatalogItemForStock[]> {
  const admin = createAdminClient();
  type CatalogRow = CatalogItemForStock & { lifecycle?: string; assigned_property_ids?: string[] | null };
  const data = await fetchAllRows<CatalogRow>((from, to) =>
    admin
      .from("procurement_catalog")
      .select("*")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("id")
      .range(from, to)
  );

  return data
    .filter((item) => {
      if (item.lifecycle && item.lifecycle !== "standard") return false;
      const assigned = Array.isArray(item.assigned_property_ids) ? item.assigned_property_ids : [];
      return assigned.length === 0 || assigned.includes("ALL") || assigned.includes(propertyId);
    })
    .map((item) => ({
      id: item.id,
      name: item.name,
      item_code: item.item_code ?? null,
      category: item.category || "HK",
      unit: item.unit || "pcs",
    }));
}

/**
 * Every item the property sees in its monthly requisition gets a requisition-list stock row
 * (item_source 'catalog', quantity 0 when new). Existing rows, old or new, are left as they are.
 * Port of web addMissingRequisitionItems / ensureStockRowsForCatalogItems.
 */
export async function addMissingRequisitionItems(input: {
  organizationId: string;
  propertyId: string;
  propertyCode?: string | null;
  userId?: string | null;
}): Promise<{ added: number; total: number }> {
  const { organizationId, propertyId, propertyCode, userId } = input;
  const catalog = await getRequisitionCatalog(organizationId, propertyId);
  if (catalog.length === 0) return { added: 0, total: 0 };

  const admin = createAdminClient();
  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await fetchAllRows<{ catalog_item_id: string | null }>((from, to) =>
      admin
        .from("stock_items")
        .select("catalog_item_id")
        .eq("property_id", propertyId)
        .eq("item_source", "catalog")
        .order("id")
        .range(from, to)
    );

    const have = new Set(existing.map((i) => i.catalog_item_id).filter((id): id is string => Boolean(id)));
    const missing = catalog.filter((c) => !have.has(c.id));
    if (missing.length === 0) return { added: 0, total: catalog.length };

    const prefix = (propertyCode || "PROP").toUpperCase();
    const now = new Date().toISOString();
    const rows = missing.map((c) => {
      const itemCode = requisitionStockCode(c);
      // Set explicitly: the insert trigger would give every row of one batch the same barcode.
      const barcode = `${prefix}-${itemCode}`;
      return {
        organization_id: organizationId,
        property_id: propertyId,
        catalog_item_id: c.id,
        item_source: "catalog",
        item_code: itemCode,
        name: c.name,
        category: c.category || "General",
        unit: c.unit || "pcs",
        quantity: 0,
        barcode,
        barcode_format: "CODE128",
        barcode_generated_at: now,
        qr_code_data: { item_code: itemCode, name: c.name, property_id: propertyId, barcode },
        created_by: userId || null,
      };
    });

    const { error: insertError } = await admin.from("stock_items").insert(rows as any);
    if (!insertError) return { added: rows.length, total: catalog.length };

    // Someone else added the same items a moment ago: re-read and try once more.
    if (insertError.code !== "23505" || attempt === 1) throw insertError;
  }
  return { added: 0, total: catalog.length };
}
