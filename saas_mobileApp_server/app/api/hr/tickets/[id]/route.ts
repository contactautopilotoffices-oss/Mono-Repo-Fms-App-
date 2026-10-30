import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) return NextResponse.json({ error: "Missing ticket id" }, { status: 400 });

    const admin = createAdminClient();
    const { data: ticket, error } = await admin
      .from("hr_tickets")
      .select(`
        *,
        category:hr_ticket_categories(*),
        raised_by:users!raised_by_user_id(id, email, full_name, phone, user_photo_url),
        assigned_to:users!assigned_to_user_id(id, email, full_name, phone, user_photo_url),
        resolved_by:users!resolved_by_user_id(id, email, full_name, phone, user_photo_url),
        comments:hr_ticket_comments(
          *,
          sender:users!sender_user_id(id, full_name, email, user_photo_url)
        ),
        audit_logs:hr_ticket_audit_logs(
          *,
          actor:users!actor_user_id(id, email, full_name, phone, user_photo_url)
        )
      `)
      .eq("id", id)
      .single();

    if (error || !ticket) {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }

    // Check if user is HR / Admin
    const { data: orgMems } = await admin
      .from("organization_memberships")
      .select("role")
      .eq("user_id", auth.user.id)
      .eq("is_active", true);

    const roles = (orgMems || []).map((m: any) => String(m.role || "").toLowerCase());
    const isHrOrAdmin = roles.some((r) =>
      ["org_super_admin", "master_admin", "super_admin", "hr", "hr_manager", "hr_head", "hr_ops", "hr_admin"].includes(r)
    );

    const isSubmitter = ticket.raised_by_user_id === auth.user.id;
    const isAssigned = ticket.assigned_to_user_id === auth.user.id;

    if (!isHrOrAdmin && !isSubmitter && !isAssigned) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    // Mask anonymous submitter if viewer is not the submitter
    if (ticket.is_anonymous && !isSubmitter) {
      ticket.raised_by = { full_name: "Anonymous Employee", email: null, phone: null, user_photo_url: null };
      ticket.raised_by_user_id = null;
      ticket.employee_snapshot = { name: "Anonymous Employee", department: "Confidential", location: "Hidden" };
    }

    return NextResponse.json({
      success: true,
      data: ticket,
      can_update: isHrOrAdmin || isAssigned,
    });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets/[id] GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) return NextResponse.json({ error: "Missing ticket id" }, { status: 400 });

    const body = await request.json();
    const { status, resolution_note, priority, assigned_to_user_id } = body;

    const admin = createAdminClient();
    const { data: existing, error: fetchErr } = await admin.from("hr_tickets").select("*").eq("id", id).single();
    if (fetchErr || !existing) {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }

    const now = new Date().toISOString();
    const updates: Record<string, any> = { updated_at: now };

    if (status && status !== existing.status) {
      updates.status = status;
      if (status === "resolved" || status === "closed") {
        updates.resolved_at = now;
        updates.resolved_by_user_id = auth.user.id;
        if (resolution_note) updates.resolution_note = resolution_note;
      }
    }

    if (priority) updates.priority = priority;
    if (assigned_to_user_id) updates.assigned_to_user_id = assigned_to_user_id;
    if (resolution_note && !updates.resolution_note) updates.resolution_note = resolution_note;

    const { data: updatedTicket, error: updateError } = await admin
      .from("hr_tickets")
      .update(updates)
      .eq("id", id)
      .select()
      .single();

    if (updateError) {
      console.error("[saas-mobile-server] hr/tickets/[id] PATCH error:", updateError);
      return NextResponse.json({ error: "Failed to update ticket" }, { status: 500 });
    }

    // Log action to audit logs
    await admin.from("hr_ticket_audit_logs").insert({
      ticket_id: id,
      actor_user_id: auth.user.id,
      action: status ? `STATUS_${status.toUpperCase()}` : "TICKET_UPDATED",
      old_values: { status: existing.status, priority: existing.priority },
      new_values: updates,
    });

    return NextResponse.json({ success: true, data: updatedTicket });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets/[id] unexpected PATCH error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
