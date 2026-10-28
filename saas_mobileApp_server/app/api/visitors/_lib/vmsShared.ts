import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Shared VMS helpers for app/api/visitors/** (not a route: `_lib` is a private folder).
 *
 * The approval rule is a port of web isUserHost() (VMSAdminDashboard.tsx:42-76,
 * VMSOrgVisitorDashboard.tsx:47-80). Web only applies it in the UI; here it is also
 * enforced by PATCH /api/visitors/:visitorId/approval and surfaced on every GET row
 * as `can_approve`, so the app shows Approve / Reject only where the server allows it.
 */

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Web: roles that may override a host's approval (membership.org_role). */
const ELEVATED_APPROVER_ROLES = new Set(["ops_super_admin", "org_super_admin", "master_admin", "org_admin", "property_admin"]);

/** Web: whom_to_meet values treated as a general (untagged) visit. */
const GENERAL_VISIT_HOSTS = new Set(["general", "general visit", "none", "n/a", "na", "delivery", "courier"]);

export interface ApproverContext {
  userId: string;
  email: string;
  fullName: string;
  isMasterAdmin: boolean;
  /** Org role per organization id (lowercased). */
  orgRoles: Map<string, string>;
  /** Property role per property id (lowercased). */
  propertyRoles: Map<string, string>;
}

/**
 * Load what the approval rule needs about the caller: profile (email, name, master
 * admin flag), the org role for the given organizations and the property roles for
 * the given properties. Two to three queries, run in parallel.
 */
export async function getApproverContext(
  userId: string,
  authEmail: string | undefined,
  scope: { organizationIds: string[]; propertyIds: string[] }
): Promise<ApproverContext> {
  const admin = createAdminClient();
  const orgIds = Array.from(new Set(scope.organizationIds.filter(Boolean)));
  const propIds = Array.from(new Set(scope.propertyIds.filter(Boolean)));

  const [profileRes, orgRes, propRes] = await Promise.all([
    admin.from("users").select("id, full_name, email, is_master_admin").eq("id", userId).maybeSingle(),
    orgIds.length
      ? admin
          .from("organization_memberships")
          .select("organization_id, role")
          .eq("user_id", userId)
          .in("organization_id", orgIds)
          .or("is_active.eq.true,is_active.is.null")
      : Promise.resolve({ data: [] as any[] }),
    propIds.length
      ? admin
          .from("property_memberships")
          .select("property_id, role")
          .eq("user_id", userId)
          .in("property_id", propIds)
          .or("is_active.eq.true,is_active.is.null")
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const profile: any = (profileRes as any).data;
  const orgRoles = new Map<string, string>();
  for (const m of ((orgRes as any).data ?? []) as any[]) {
    if (m?.organization_id && m?.role) orgRoles.set(m.organization_id, String(m.role).toLowerCase());
  }
  const propertyRoles = new Map<string, string>();
  for (const m of ((propRes as any).data ?? []) as any[]) {
    if (m?.property_id && m?.role) propertyRoles.set(m.property_id, String(m.role).toLowerCase());
  }

  return {
    userId,
    email: String(profile?.email || authEmail || "").trim().toLowerCase(),
    fullName: String(profile?.full_name || "").trim().toLowerCase(),
    isMasterAdmin: !!profile?.is_master_admin,
    orgRoles,
    propertyRoles,
  };
}

/**
 * Port of web isUserHost(visitor):
 *  1. the tagged host (host_id / whom_to_meet_uid) may approve;
 *  2. a specific host named in whom_to_meet matching the caller's email or full name may approve;
 *  3. elevated admins may override; on general / untagged visits security may approve too.
 *
 * Web reads the role from membership.org_role only. Here the caller's org role for the
 * visitor's organization and property role for the visitor's property are both checked
 * (property_admin and security are property-level roles in practice), plus is_master_admin.
 */
export function canApproveVisitor(visitor: any, ctx: ApproverContext): boolean {
  if (!visitor) return false;
  const uid = String(ctx.userId);

  if (visitor.host_id && String(visitor.host_id) === uid) return true;
  if (visitor.whom_to_meet_uid && String(visitor.whom_to_meet_uid) === uid) return true;

  const wtm = String(visitor.whom_to_meet || "").trim().toLowerCase();
  const isGeneralVisit = !wtm || GENERAL_VISIT_HOSTS.has(wtm);

  if (!isGeneralVisit) {
    if (ctx.email && wtm.includes(ctx.email)) return true;
    if (ctx.fullName && ctx.fullName.length >= 3 && (wtm === ctx.fullName || wtm.includes(ctx.fullName))) return true;
  }

  const roles: string[] = [];
  if (ctx.isMasterAdmin) roles.push("master_admin");
  const orgRole = visitor.organization_id ? ctx.orgRoles.get(visitor.organization_id) : undefined;
  if (orgRole) roles.push(orgRole);
  const propRole = visitor.property_id ? ctx.propertyRoles.get(visitor.property_id) : undefined;
  if (propRole) roles.push(propRole);

  const isElevatedAdmin = roles.some((r) => ELEVATED_APPROVER_ROLES.has(r));

  if (!visitor.host_id && !visitor.whom_to_meet_uid && isGeneralVisit) {
    // General / untagged visits: security or an elevated admin
    return isElevatedAdmin || roles.includes("security");
  }
  // Specific host requested: only an elevated admin can override
  return isElevatedAdmin;
}

/** Web GET enrichment: attach creator { id, full_name, email } from created_by. */
export async function attachCreators(rows: any[]): Promise<void> {
  if (!rows?.length) return;
  const creatorIds = Array.from(new Set(rows.map((v) => v?.created_by).filter(Boolean)));
  if (!creatorIds.length) return;
  const admin = createAdminClient();
  const { data: creatorUsers } = await admin.from("users").select("id, full_name, email").in("id", creatorIds);
  const creatorMap = new Map<string, any>((creatorUsers || []).map((u: any) => [u.id, u]));
  for (const v of rows) {
    if (v?.created_by && creatorMap.has(v.created_by)) v.creator = creatorMap.get(v.created_by);
  }
}

/** Strip characters that would break a PostgREST `or=(...)` filter string. */
export const sanitizeOrTerm = (value: string) => value.replace(/[,()]/g, " ").trim();
