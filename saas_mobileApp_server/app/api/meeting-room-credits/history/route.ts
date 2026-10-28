import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { canManageMeetingRoomCredits } from "@/lib/authorization";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/meeting-room-credits/history?propertyId=&companyId=|userId=
 * Credit log for a company or a tenant (port of saas_one meeting-room-credits/history).
 *
 * Same shape and limit as web (50 newest rows, with performed_by_user). Access is tighter than web:
 * the caller must be able to read the property; credit admins may read any company/tenant of the
 * property; everyone else only their own userId or a company they belong to. Rows are scoped to the
 * credit records of this property, so another property's log never leaks through a shared id.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const searchParams = request.nextUrl.searchParams;
    const propertyId = searchParams.get("propertyId");
    const companyId = searchParams.get("companyId");
    const userId = searchParams.get("userId");

    if (!propertyId || propertyId === "undefined" || propertyId === "null") {
      return NextResponse.json({ error: "propertyId required" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const admin = createAdminClient();
    const isAdmin = await canManageMeetingRoomCredits(auth.user.id, propertyId);

    if (!isAdmin) {
      if (companyId) {
        const { data: member } = await admin
          .from("company_members")
          .select("id")
          .eq("company_id", companyId)
          .eq("user_id", auth.user.id)
          .maybeSingle();
        if (!member) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      } else if (!userId || userId !== auth.user.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
    }

    if (companyId) {
      const { data: company } = await admin.from("companies").select("property_id").eq("id", companyId).maybeSingle();
      if (!company || company.property_id !== propertyId) {
        return NextResponse.json({ error: "Company not found for this property" }, { status: 404 });
      }
    }

    const { data: credits, error: creditsError } = await admin
      .from("meeting_room_credits")
      .select("id")
      .eq("property_id", propertyId);
    if (creditsError) {
      return NextResponse.json({ error: creditsError.message }, { status: 500 });
    }

    const creditIds = (credits ?? []).map((c: any) => c.id);
    if (creditIds.length === 0) {
      return NextResponse.json({ logs: [] });
    }

    let query = admin
      .from("meeting_room_credit_log")
      .select("*, performed_by_user:users!performed_by(full_name)")
      .in("credit_id", creditIds)
      .order("created_at", { ascending: false });

    if (companyId) query = query.eq("company_id", companyId);
    else if (userId) query = query.eq("user_id", userId);

    const { data: logs, error } = await query.limit(50);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ logs: logs ?? [] });
  } catch (error) {
    console.error("[saas-mobile-server] meeting-room-credits/history GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
