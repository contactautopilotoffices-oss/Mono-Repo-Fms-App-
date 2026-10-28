import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Monthly requisition helpers, ported from web
 * saas_one/backend/lib/procurement/requisition-approval.mjs (same rules and shapes),
 * plus the role checks the mobile requisition routes share.
 *
 * The requisition's structured data lives as JSON in the `notes` column, as on web.
 */

type AnyRecord = Record<string, any>;
type Admin = ReturnType<typeof createAdminClient>;

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const REQUISITION_BUCKET = "procurement_requisitions";

/** Org roles allowed to submit quotations / send requisitions for approval (web PATCH + bulk-approval). */
export const SUBMITTER_ROLES = [
  "procurement", "purchase_manager", "purchase_executive",
  "org_super_admin", "ops_super_admin", "master_admin",
];

/** Org roles that can be picked as a requisition approver (web approvers route). */
export const APPROVER_ROLES = ["org_super_admin", "ops_super_admin"];

/** Requisition statuses procurement may (re)send for approval (web PATCH + bulk-approval). */
export const ELIGIBLE_FOR_APPROVAL = ["submitted", "uploaded", "acknowledged", "pending_approval", "rejected"];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Same test as web catalogAccess.isMissingSchemaError. */
export function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code || "")) return true;
  return /column .* does not exist|relation .* does not exist|could not find the .* column/i.test(error.message || "");
}

// ── Notes JSON helpers (web requisition-approval.mjs) ─────────────────────────

export function requisitionNotes(record: AnyRecord | null | undefined): AnyRecord {
  if (record?.notes && typeof record.notes === "object" && !Array.isArray(record.notes)) return record.notes;
  try {
    const parsed = JSON.parse(record?.notes || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return { site_notes: record?.notes || "" };
  }
}

export function siteEstimatedAmount(record: AnyRecord): number {
  const notes = requisitionNotes(record);
  const value = notes.total_estimated_amount ?? record?.total_estimated_amount ?? 0;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid site estimated amount");
  return Math.round(amount * 100) / 100;
}

export function siteVendorQuotation(record: AnyRecord): AnyRecord | null {
  const quote = record?.vendor_quotation ?? requisitionNotes(record).vendor_quotation;
  if (!quote) return null;
  if (quote.is_bulk && quote.amount_scope !== "requisition") {
    // Old uploads copied the batch total onto every record. Keep that total
    // as batch metadata; display the site's estimate without rewriting history.
    return {
      ...quote,
      batch_total_amount: quote.batch_total_amount ?? quote.total_quoted_amount,
      total_quoted_amount: siteEstimatedAmount(record),
      amount_scope: "requisition",
      amount_source: "site_estimate",
    };
  }
  return quote;
}

export function prepareBulkApproval(records: AnyRecord[], quote: AnyRecord) {
  return records.map((record) => ({
    id: record.id as string,
    vendor_quotation: {
      ...quote,
      total_quoted_amount: siteEstimatedAmount(record),
      amount_scope: "requisition",
      amount_source: "site_estimate",
      approval_notification_mode: "batch_summary",
      is_bulk: true,
    },
  }));
}

export function approvalBatchSummary(records: AnyRecord[]) {
  const entries = records.map((record) => {
    const floor = record.floor_tag && record.floor_tag !== "All Floors" ? " (" + record.floor_tag + ")" : "";
    return (record.property?.name || "Property") + floor + " — " +
      MONTH_NAMES[record.requisition_month - 1] + " " + record.requisition_year +
      ": ₹" + siteEstimatedAmount(record).toLocaleString("en-IN");
  });
  const total = Math.round(records.reduce((sum, record) => sum + siteEstimatedAmount(record), 0) * 100) / 100;
  const periodMonths = [...new Set(records.map((record) => MONTH_NAMES[record.requisition_month - 1]))];
  const periodYears = [...new Set(records.map((record) => String(record.requisition_year)))];
  return { entries, total, month: periodMonths.join(", "), year: periodYears.join(", ") };
}

/** Web list GET enrichment: notes JSON flattened onto the row. */
export function enrichRequisition(req: AnyRecord): AnyRecord {
  let parsedData: AnyRecord = {};
  try {
    if (req.notes && typeof req.notes === "string" && req.notes.trim().startsWith("{")) {
      parsedData = JSON.parse(req.notes);
    }
  } catch {
    parsedData = {};
  }

  const isOverBudget = req.is_over_budget !== undefined ? req.is_over_budget : (parsedData.is_over_budget || false);
  const budgetLimit = req.budget_limit !== undefined ? req.budget_limit : (parsedData.budget_limit || 0);
  const overBudgetAmount = req.over_budget_amount !== undefined ? req.over_budget_amount : (parsedData.over_budget_amount || 0);

  return {
    ...req,
    floor_tag: req.floor_tag || parsedData.floor_tag || "All Floors",
    items: parsedData.items || [],
    categories: parsedData.categories || [],
    total_estimated_amount: parsedData.total_estimated_amount || req.total_estimated_amount || 0,
    total_items_count: parsedData.items?.length || 0,
    site_notes: parsedData.site_notes || req.notes || "",
    vendor_quotation: siteVendorQuotation({ ...req, vendor_quotation: parsedData.vendor_quotation }),
    approver_info: parsedData.approver_info || null,
    is_over_budget: Boolean(isOverBudget),
    budget_limit: Number(budgetLimit) || 0,
    over_budget_amount: Number(overBudgetAmount) || 0,
    budget_breakdown: parsedData.budget_breakdown || null,
  };
}

// ── Actor / role checks ───────────────────────────────────────────────────────

export interface RequisitionActor {
  userId: string;
  isMasterAdmin: boolean;
  deleted: boolean;
  fullName: string;
  email: string;
  /** Active organization_memberships roles in the given organization (lower-cased). */
  orgRoles: string[];
}

/** Profile + active org roles, read with the admin client (web reads the same tables). */
export async function getRequisitionActor(admin: Admin, userId: string, organizationId: string | null): Promise<RequisitionActor> {
  const [{ data: profile, error: profileError }, membershipsRes] = await Promise.all([
    admin.from("users").select("id, full_name, email, is_master_admin, deleted_at").eq("id", userId).maybeSingle(),
    organizationId
      ? admin.from("organization_memberships").select("role")
          .eq("organization_id", organizationId).eq("user_id", userId).eq("is_active", true)
      : Promise.resolve({ data: [] as { role: string }[], error: null }),
  ]);
  if (profileError) throw profileError;
  if (membershipsRes.error) throw membershipsRes.error;
  return {
    userId,
    isMasterAdmin: Boolean(profile?.is_master_admin),
    deleted: !profile || Boolean(profile.deleted_at),
    fullName: profile?.full_name || "",
    email: profile?.email || "",
    orgRoles: (membershipsRes.data || []).map((m: { role: string }) => String(m.role || "").toLowerCase()),
  };
}

/** Web PATCH / bulk-approval gate: master admin, or an active procurement / admin org role. */
export function isRequisitionSubmitter(actor: RequisitionActor): boolean {
  return actor.isMasterAdmin || actor.orgRoles.some((role) => SUBMITTER_ROLES.includes(role));
}

/** Active property_memberships roles for one property (lower-cased). */
export async function getActivePropertyRoles(admin: Admin, userId: string, propertyId: string): Promise<string[]> {
  const { data, error } = await admin.from("property_memberships").select("role")
    .eq("user_id", userId).eq("property_id", propertyId).eq("is_active", true);
  if (error) throw error;
  return (data || []).map((m: { role: string }) => String(m.role || "").toLowerCase());
}

/** Error JSON shape the mobile routes return for a NextResponse-free helper. */
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String((err as AnyRecord)?.message || "Unknown error");
}
