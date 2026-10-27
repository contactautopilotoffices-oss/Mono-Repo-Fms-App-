import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/electricity/facility-meters?propertyId=
 *
 * Property-scoped read of the spreadsheet layout (categories -> groups -> meters),
 * like saas_one /api/properties/[propertyId]/facility-meters. Groups and meters
 * have no property_id column, so they are reached only through this property's
 * categories (the old unfiltered /api/query reads returned every org's rows).
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const propertyId = request.nextUrl.searchParams.get("propertyId");
    if (!propertyId || propertyId === "undefined" || propertyId === "null") {
      return NextResponse.json({ error: "propertyId is required" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const admin = createAdminClient();

    const { data: categories, error: catError } = await admin
      .from("facility_meter_categories")
      .select("*")
      .eq("property_id", propertyId)
      .order("order_index", { ascending: true });
    if (catError) return NextResponse.json({ error: catError.message }, { status: 500 });

    const categoryIds = (categories ?? []).map((c: { id: string }) => c.id);
    if (categoryIds.length === 0) {
      return NextResponse.json({ success: true, categories: [], groups: [], meters: [] });
    }

    const { data: groups, error: grpError } = await admin
      .from("facility_meter_groups")
      .select("*")
      .in("category_id", categoryIds)
      .order("order_index", { ascending: true });
    if (grpError) return NextResponse.json({ error: grpError.message }, { status: 500 });

    const groupIds = (groups ?? []).map((g: { id: string }) => g.id);
    let meters: unknown[] = [];
    if (groupIds.length > 0) {
      const { data: mData, error: mError } = await admin
        .from("facility_meters")
        .select("*")
        .in("group_id", groupIds)
        .order("order_index", { ascending: true });
      if (mError) return NextResponse.json({ error: mError.message }, { status: 500 });
      meters = mData ?? [];
    }

    return NextResponse.json({ success: true, categories: categories ?? [], groups: groups ?? [], meters });
  } catch (error) {
    console.error("[saas-mobile-server] electricity facility-meters GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
