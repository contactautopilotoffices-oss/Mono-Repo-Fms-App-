/**
 * Admin gate for destructive PPM operations (52-week Excel import, clear data).
 *
 * Web shows "Upload Excel" / "Clear data" only outside the read-only (tenant)
 * view; mobile restricts them further to property managers: the caller must
 * pass canManageProperty (property admin / manager, org admin, MST, master
 * admin) AND not be on a read-only PPM role.
 *
 * `_lib` is a private folder, so nothing here is routed.
 */

import { NextResponse } from "next/server";
import { canManageProperty } from "@/lib/authorization";
import { checkPpmWriteAccess } from "./ppmShared";

export async function checkPpmAdminAccess(
  userId: string,
  propertyId: string | null | undefined
): Promise<NextResponse | null> {
  const denied = await checkPpmWriteAccess(userId, propertyId);
  if (denied) return denied;
  if (!(await canManageProperty(userId, propertyId as string))) {
    return NextResponse.json(
      { error: "Only property or organization admins can do this" },
      { status: 403 }
    );
  }
  return null;
}
