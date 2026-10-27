import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth";
import { canManageOrganization, canManageProperty, getOrganizationRole, getPropertyRole } from "@/lib/authorization";
import { sendPushNotification } from "@/lib/notificationService";
import { afterMaterialRequestEscalated } from "../../_lib/notifications";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const status = body.status;
    const notes = body.notes;
    if (!status) return NextResponse.json({ error: "Missing status" }, { status: 400 });

    const admin = createAdminClient();
    const { data: current, error: fetchError } = await admin
      .from("material_requests")
      .select("id, property_id, organization_id, ticket_id, requested_by")
      .eq("id", id)
      .maybeSingle();

    if (fetchError || !current) return NextResponse.json({ error: "Request not found" }, { status: 404 });

    const canManage =
      (current.property_id ? await canManageProperty(auth.user.id, current.property_id) : false) ||
      (current.organization_id ? await canManageOrganization(auth.user.id, current.organization_id) : false);
    // Web's ticket page lets admins, procurement users and the requester mark an order received
    const isProcurementUser =
      (current.property_id && (await getPropertyRole(auth.user.id, current.property_id))?.toLowerCase() === "procurement") ||
      (current.organization_id && (await getOrganizationRole(auth.user.id, current.organization_id))?.toLowerCase() === "procurement");
    const canDeliver = status === "delivered" && (isProcurementUser || current.requested_by === auth.user.id);
    if (!canManage && !canDeliver) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (notes !== undefined) patch.notes = notes;
    if (Array.isArray(body.delivery_photos)) patch.delivery_photos = body.delivery_photos;
    if (status === "delivered") {
      patch.delivered_at = new Date().toISOString();
      patch.delivered_by = auth.user.id;
    }
    if (status === "approved") {
      patch.approved_by = auth.user.id;
      patch.approved_at = new Date().toISOString();
    } else if (status === "rejected") {
      patch.rejected_by = auth.user.id;
      patch.rejected_at = new Date().toISOString();
    } else if (status === "escalated") {
      patch.escalated_by = auth.user.id;
      patch.escalated_at = new Date().toISOString();
    }

    const { data, error } = await admin.from("material_requests").update(patch).eq("id", id).select("*").single();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    // Trace log on the parent ticket, as web PATCH /api/procurement/requests/[id] does.
    if (current.ticket_id) {
      const { error: logError } = await admin.from("ticket_activity_log").insert({
        ticket_id: current.ticket_id,
        user_id: auth.user.id,
        action: `procurement_${status}`,
        new_value: notes || `${status} the procurement request.`,
      });
      if (logError) console.error("[saas-mobile-server] procurement activity log failed:", logError);
    }

    // Push + in-app, same as web NotificationService.afterMaterialRequestStatusChanged:
    // requester + assignee; for ordered/delivered also property admins and procurement users.
    // Non-blocking — a notification failure must never fail the status update.
    try {
      if (status === "escalated") {
        // Web: NotificationService.afterMaterialRequestEscalated (target approvers, property
        // admins/procurement, org procurement; the requester is told separately).
        await afterMaterialRequestEscalated(id);
      } else {
        const recipientIds = new Set<string>();
        if (data?.requested_by) recipientIds.add(String(data.requested_by));
        if (data?.assignee_uid) recipientIds.add(String(data.assignee_uid));
        if (["ordered", "delivered"].includes(status)) {
          const { data: propMembers } = await admin
            .from("property_memberships")
            .select("user_id")
            .eq("property_id", data.property_id)
            .in("role", ["property_admin", "procurement"]);
          (propMembers ?? []).forEach((m: any) => recipientIds.add(String(m.user_id)));
          if (data.organization_id) {
            const { data: orgMembers } = await admin
              .from("organization_memberships")
              .select("user_id")
              .eq("organization_id", data.organization_id)
              .eq("role", "procurement");
            (orgMembers ?? []).forEach((m: any) => recipientIds.add(String(m.user_id)));
          }
        }
        const statusMap: Record<string, string> = {
          pending_quotation: "Pending Quotation ⏳",
          quoted: "Quoted & Budget Deducted ✅",
          approved: "Approved ✅",
          rejected: "Rejected ❌",
          ordered: "Ordered 📦",
          delivered: "Delivered/Received 🚚",
          cancelled: "Cancelled 🚫",
        };
        const statusLabel = statusMap[status] || String(status).replace("_", " ");
        const { data: prop } = await admin.from("properties").select("name").eq("id", data.property_id).maybeSingle();
        if (recipientIds.size > 0) {
          await sendPushNotification({
            userIds: Array.from(recipientIds),
            ticketId: data.ticket_id ?? undefined,
            propertyId: data.property_id ?? undefined,
            organizationId: data.organization_id ?? undefined,
            type: "MATERIAL_REQUEST_STATUS_CHANGE",
            title: `Material Request ${statusLabel}`,
            message: `Material request for ${prop?.name || "the property"} has been marked as ${statusLabel}.`,
            deepLink: "/procurement?tab=orders",
          });
        }
      }
    } catch (notifErr) {
      console.error("[Notifications] material request status push failed:", notifErr);
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("[saas-mobile-server] procurement requests PATCH error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
