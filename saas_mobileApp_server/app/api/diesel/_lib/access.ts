import { getPropertyAccess } from "@/lib/auth";
import { canManageProperty, getPropertyRole } from "@/lib/authorization";

/**
 * Property roles whose web dashboard renders the diesel logger (web DieselStaffDashboard,
 * which shows Import CSV, Fuel Costs, Add Generator and the register's inline edit / delete
 * with no role check): StaffDashboard (staff, employee), MstDashboard (mst, maintenance) and
 * SecurityDashboard (security, security_guard) — UnifiedDashboard.tsx. Admin dashboards are
 * covered by canManageProperty. Tenants, vendors and other roles never see these tools on web.
 */
const DIESEL_STAFF_ROLES = new Set(["staff", "employee", "mst", "maintenance", "security", "security_guard"]);

/**
 * Who may run diesel manage actions (generators, fuel costs, reading deletes) on a property:
 * property/org managers (canManageProperty), or a member of the property (getPropertyAccess)
 * whose property role is one of DIESEL_STAFF_ROLES.
 */
export async function canManageDiesel(userId: string, propertyId: string): Promise<boolean> {
  if (await canManageProperty(userId, propertyId)) return true;
  const access = await getPropertyAccess(userId, propertyId);
  if (!access.authorized) return false;
  const role = await getPropertyRole(userId, propertyId);
  return !!role && DIESEL_STAFF_ROLES.has(role.toLowerCase());
}
