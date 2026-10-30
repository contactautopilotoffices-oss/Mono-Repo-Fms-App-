import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") || "all"; // 'all' | 'my_raised' | 'assigned_to_me'
    const status = searchParams.get("status");
    const priority = searchParams.get("priority");
    const search = searchParams.get("q")?.toLowerCase().trim();

    const admin = createAdminClient();

    // Check if user has HR or Admin role
    const { data: orgMems } = await admin
      .from("organization_memberships")
      .select("role")
      .eq("user_id", auth.user.id)
      .eq("is_active", true);

    const roles = (orgMems || []).map((m: any) => String(m.role || "").toLowerCase());
    const isHrOrAdmin = roles.some((r) =>
      ["org_super_admin", "master_admin", "super_admin", "hr", "hr_manager", "hr_head", "hr_ops", "hr_admin"].includes(r)
    );

    let query = admin
      .from("hr_tickets")
      .select(`
        id,
        ticket_number,
        ticket_type,
        category_id,
        raised_by_user_id,
        subject,
        description,
        attachment_urls,
        current_level,
        assigned_to_user_id,
        status,
        priority,
        sla_due_at,
        is_confidential,
        is_anonymous,
        created_at,
        updated_at,
        resolved_at,
        resolution_note,
        employee_snapshot,
        category:hr_ticket_categories(id, category_name, sub_category_name),
        raised_by:users!raised_by_user_id(id, full_name, email, user_photo_url),
        assigned_to:users!assigned_to_user_id(id, full_name, email, user_photo_url)
      `)
      .order("created_at", { ascending: false });

    // Scope filter logic
    if (scope === "my_raised") {
      query = query.eq("raised_by_user_id", auth.user.id);
    } else if (scope === "assigned_to_me") {
      query = query.eq("assigned_to_user_id", auth.user.id);
    } else {
      // 'all'
      if (!isHrOrAdmin) {
        // Non-HR users can only see tickets they raised or were assigned to
        query = query.or(`raised_by_user_id.eq.${auth.user.id},assigned_to_user_id.eq.${auth.user.id}`);
      }
    }

    if (status && status !== "all") {
      query = query.eq("status", status);
    }
    if (priority && priority !== "all") {
      query = query.eq("priority", priority);
    }

    const { data, error } = await query;
    if (error) {
      console.error("[saas-mobile-server] hr/tickets GET error:", error);
      return NextResponse.json({ error: "Failed to fetch HR tickets" }, { status: 500 });
    }

    // Sanitize anonymous tickets if not viewed by submitter
    const currentUserId = auth.user.id;
    let sanitized = (data || []).map((t: any) => {
      const isSubmitter = t.raised_by_user_id === currentUserId;
      if (t.is_anonymous && !isSubmitter) {
        return {
          ...t,
          raised_by: { full_name: "Anonymous Employee", email: null, user_photo_url: null },
          raised_by_user_id: null,
          employee_snapshot: { name: "Anonymous Employee", department: "Confidential", location: "Hidden" },
        };
      }
      return t;
    });

    if (search) {
      sanitized = sanitized.filter(
        (t: any) =>
          t.ticket_number?.toLowerCase().includes(search) ||
          t.subject?.toLowerCase().includes(search) ||
          t.description?.toLowerCase().includes(search) ||
          t.category?.category_name?.toLowerCase().includes(search)
      );
    }

    return NextResponse.json({ success: true, data: sanitized, is_hr_admin: isHrOrAdmin });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets unexpected GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { category_id, ticket_type, subject, description, priority, is_confidential, is_anonymous, attachment_urls } = body;

    if (!subject || !description) {
      return NextResponse.json({ error: "Subject and description are required" }, { status: 400 });
    }

    const admin = createAdminClient();

    // 1. Fetch category details
    let category: any = null;
    if (category_id) {
      const { data: cat } = await admin.from("hr_ticket_categories").select("*").eq("id", category_id).maybeSingle();
      category = cat;
    }

    // 2. Fetch submitter employee profile
    const { data: empProfile } = await admin
      .from("employee_profiles")
      .select("*, reporting_manager:users!reporting_manager_id(id, full_name, email)")
      .eq("user_id", auth.user.id)
      .maybeSingle();

    const { data: userRecord } = await admin
      .from("users")
      .select("id, full_name, email")
      .eq("id", auth.user.id)
      .maybeSingle();

    const effectiveOrgId = empProfile?.organization_id || "211e1330-ad83-446d-941f-dcea48396798";
    const empLocation = empProfile?.location || "Head Office";

    // 3. Generate Ticket Number
    let ticketNumber = "";
    try {
      const { data: genNum } = await admin.rpc("generate_hr_ticket_number", {
        p_org_id: effectiveOrgId,
        p_property_id: null,
        p_location: empLocation,
      });
      if (genNum) ticketNumber = genNum;
    } catch {
      // fallback
    }

    if (!ticketNumber) {
      const locInitials = empLocation.split(" ").map((w: string) => w[0]).join("").substring(0, 2).toUpperCase() || "HO";
      const year = new Date().getFullYear();
      const randSeq = Math.floor(10000 + Math.random() * 90000);
      ticketNumber = `HR-${locInitials}-${year}-${randSeq}`;
    }

    // 4. SLA calculation
    const slaDays = category?.l1_sla_days || (priority === "urgent" ? 1 : priority === "high" ? 2 : 3);
    const slaDueAt = new Date(Date.now() + slaDays * 24 * 60 * 60 * 1000).toISOString();

    // 5. Initial Assignee
    const managerUserId = empProfile?.reporting_manager_id || null;
    let initialAssigneeId = managerUserId;
    if (is_anonymous || is_confidential || !initialAssigneeId) {
      initialAssigneeId = category?.default_hr_owner_id || null;
    }

    const employeeSnapshot = {
      code: empProfile?.employee_code || "N/A",
      name: `${empProfile?.first_name || ""} ${empProfile?.last_name || ""}`.trim() || userRecord?.full_name || "Employee",
      department: empProfile?.department || "Operations",
      designation: empProfile?.designation || "Staff",
      location: empLocation,
      manager_name: empProfile?.reporting_manager?.full_name || "Manager",
      manager_user_id: managerUserId,
    };

    let ticketType = ticket_type || category?.ticket_type || "hr_query";
    if (is_anonymous || ticket_type === "anonymous_feedback") ticketType = "anonymous_feedback";
    else if (is_confidential || ticket_type === "confidential_feedback") ticketType = "confidential_feedback";

    const insertPayload = {
      organization_id: effectiveOrgId,
      ticket_number: ticketNumber,
      ticket_type: ticketType,
      category_id: category?.id || null,
      raised_by_user_id: auth.user.id,
      employee_snapshot: employeeSnapshot,
      subject: subject.trim(),
      description: description.trim(),
      attachment_urls: Array.isArray(attachment_urls) ? attachment_urls : [],
      current_level: 1,
      assigned_to_user_id: initialAssigneeId,
      status: "open",
      priority: priority || category?.default_priority || "medium",
      sla_due_at: slaDueAt,
      is_confidential: Boolean(is_confidential),
      is_anonymous: Boolean(is_anonymous),
      manager_user_id: managerUserId,
      assigned_history: initialAssigneeId ? [initialAssigneeId] : [],
    };

    const { data: newTicket, error: insertError } = await admin
      .from("hr_tickets")
      .insert(insertPayload)
      .select(`
        *,
        category:hr_ticket_categories(id, category_name, sub_category_name),
        raised_by:users!raised_by_user_id(id, full_name, email, user_photo_url),
        assigned_to:users!assigned_to_user_id(id, full_name, email, user_photo_url)
      `)
      .single();

    if (insertError) {
      console.error("[saas-mobile-server] hr/tickets POST insert error:", insertError);
      return NextResponse.json({ error: "Failed to create HR ticket" }, { status: 500 });
    }

    // Insert audit log
    await admin.from("hr_ticket_audit_logs").insert({
      ticket_id: newTicket.id,
      actor_user_id: auth.user.id,
      action: "TICKET_CREATED",
      old_values: null,
      new_values: { ticket_number: ticketNumber, status: "open", priority: insertPayload.priority },
    });

    return NextResponse.json({ success: true, data: newTicket });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets unexpected POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
