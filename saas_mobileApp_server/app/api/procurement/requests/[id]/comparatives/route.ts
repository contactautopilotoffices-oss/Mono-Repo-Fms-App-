import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth";
import { canActOnComparative, getComparativeActor } from "../../../_lib/comparatives";

/**
 * PATCH /api/procurement/requests/[id]/comparatives
 * Port of web PATCH /api/procurement/requests/[id]/comparatives (approve / reject a comparative).
 *
 * Body: { comparative_id, status: 'approved' | 'rejected' | 'negotiating', approver_comment? }
 *
 * The comparative gets the status; the parent request becomes 'approved' when approved and
 * 'negotiating' otherwise; a ticket comment and a ticket activity entry are written.
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: requestId } = await params;
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const user = auth.user;

    const body = await request.json();
    const { comparative_id, status, approver_comment } = body ?? {};
    if (!comparative_id || !status || !["approved", "rejected", "negotiating"].includes(status)) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: comparative } = await admin
      .from("material_request_comparatives")
      .select("id, request_id, total_cost, approver_uid, request:material_requests(id, ticket_id, organization_id, property_id, ticket:tickets(organization_id, property_id))")
      .eq("id", comparative_id)
      .maybeSingle();

    if (!comparative) return NextResponse.json({ error: "Comparative not found" }, { status: 404 });
    // The comparative must belong to the request in the URL, or the wrong request would be updated.
    if (comparative.request_id !== requestId) {
      return NextResponse.json({ error: "Comparative not found" }, { status: 404 });
    }

    const reqObj: any = Array.isArray(comparative.request) ? comparative.request[0] : comparative.request;
    const ticketObj: any = Array.isArray(reqObj?.ticket) ? reqObj.ticket[0] : reqObj?.ticket;
    const ticketId: string | null = reqObj?.ticket_id ?? null;
    const orgId: string | null = ticketObj?.organization_id ?? reqObj?.organization_id ?? null;
    const propId: string | null = ticketObj?.property_id ?? reqObj?.property_id ?? null;

    const [actor, actorRes, assignedApproverRes] = await Promise.all([
      getComparativeActor(user.id, orgId, propId),
      admin.from("users").select("full_name").eq("id", user.id).maybeSingle(),
      comparative.approver_uid
        ? admin.from("users").select("full_name").eq("id", comparative.approver_uid).maybeSingle()
        : Promise.resolve({ data: null as { full_name?: string } | null }),
    ]);
    const actorName = actorRes.data?.full_name || "Admin";
    const assignedApproverName = assignedApproverRes.data?.full_name || null;

    if (!canActOnComparative(user.id, comparative, actor)) {
      return NextResponse.json(
        {
          error: `Only the assigned approver (${assignedApproverName || "Designated Approver"}) or an Org Super Admin can approve or negotiate this comparative.`,
        },
        { status: 403 }
      );
    }

    const isOverride = !!comparative.approver_uid && comparative.approver_uid !== user.id && actor.isOrgAdmin;

    const compUpdate: Record<string, unknown> = {
      status,
      action_by: user.id,
      action_at: new Date().toISOString(),
    };
    if (approver_comment !== undefined) compUpdate.approver_comment = approver_comment;

    const { error: updateError } = await admin
      .from("material_request_comparatives")
      .update(compUpdate)
      .eq("id", comparative_id);
    if (updateError) {
      console.error("[saas-mobile-server] comparative update error:", updateError);
      return NextResponse.json({ error: "Failed to update comparative" }, { status: 500 });
    }

    // Sync status back to the request
    const requestStatus = status === "approved" ? "approved" : "negotiating";
    await admin
      .from("material_requests")
      .update({ status: requestStatus, updated_at: new Date().toISOString() })
      .eq("id", requestId);

    if (ticketId) {
      const actionText = status === "approved" ? "APPROVED" : "REJECTED/NEGOTIATION REQUESTED";
      const costFormatted = comparative.total_cost ? ` (₹${Number(comparative.total_cost).toLocaleString()})` : "";
      const overrideContext = isOverride && assignedApproverName ? ` (Override for assigned approver ${assignedApproverName})` : "";
      const commentNote = approver_comment ? ` | Note: "${approver_comment}"` : "";

      const [{ error: commentError }, { error: logError }] = await Promise.all([
        admin.from("ticket_comments").insert({
          ticket_id: ticketId,
          user_id: user.id,
          comment: `Comparative quote${costFormatted} was ${actionText} by ${actorName}${overrideContext}${commentNote}.`,
          is_internal: false,
        }),
        admin.from("ticket_activity_log").insert({
          ticket_id: ticketId,
          user_id: user.id,
          action: status === "approved" ? "comparative_approved" : "comparative_rejected",
          new_value: `Comparative ${status} by ${actorName}${costFormatted}${overrideContext}${commentNote}`,
        }),
      ]);
      if (commentError) console.error("[saas-mobile-server] comparative comment log error:", commentError.message);
      if (logError) console.error("[saas-mobile-server] comparative activity log error:", logError.message);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[saas-mobile-server] comparatives PATCH error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
