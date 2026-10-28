import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getPropertyOrganizationId } from "@/lib/authorization";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkPpmAdminAccess } from "../_lib/ppmAdmin";

/**
 * DELETE /api/ppm/clear
 * Port of web DELETE /api/ppm/clear: removes every PPM schedule of a property.
 * Body: { property_id }
 *
 * Mobile is always property-scoped (web can clear a whole organization when
 * no property is given) and admin only; organization_id comes from the
 * property, never from the client.
 */
export async function DELETE(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const propertyId: string | null = body?.property_id || body?.propertyId || null;
    if (!propertyId) {
      return NextResponse.json({ error: "property_id is required" }, { status: 400 });
    }

    const denied = await checkPpmAdminAccess(auth.user.id, propertyId);
    if (denied) return denied;

    const organizationId = await getPropertyOrganizationId(propertyId);
    if (!organizationId) {
      return NextResponse.json({ error: "Property has no organization" }, { status: 400 });
    }

    const admin = createAdminClient();
    const { error, count } = await admin
      .from("ppm_schedules")
      .delete({ count: "exact" })
      .eq("organization_id", organizationId)
      .eq("property_id", propertyId);

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    return NextResponse.json({ success: true, deleted: count ?? "all" });
  } catch (err) {
    console.error("[saas-mobile-server] ppm clear error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
