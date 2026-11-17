import { NextRequest, NextResponse } from "next/server";
import { createAnonClient } from "@/lib/supabase/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { classifyTicketEnhanced, logClassification, resolveClassification } from "@/lib/ticketing";
import { deleteCache } from "@/lib/cache";
import { processIntelligentAssignment } from "@/lib/ticketing/assignment";
import { afterCriticalTicketCreated, afterTicketCreated } from "@/lib/ticketing/notifications";
import { generateNextTicketNumber } from "@/lib/ticketing/ticketNumber";
import { cannotCreateInternalTicket, isTicketStaff, loadTicketCaller } from "@/lib/ticketing/staffAccess";

function extractFloorNumber(description: string): number | null {
  const lowerDesc = description.toLowerCase();
  if (
    lowerDesc.includes("ground floor") ||
    lowerDesc.includes("grourd floor") ||
    lowerDesc.includes("groud floor") ||
    lowerDesc.includes("floor 0") ||
    lowerDesc.includes("level 0")
  ) {
    return 0;
  }
  if (lowerDesc.includes("basement") || lowerDesc.includes("b1")) return -1;
  if (lowerDesc.includes("b2")) return -2;

  const floorPatterns = [/(\d+)(?:st|nd|rd|th)\s*floor/i, /floor\s*(\d+)/i, /(\d+)\s*floor/i, /level\s*(\d+)/i];
  for (const pattern of floorPatterns) {
    const match = description.match(pattern);
    if (match) return parseInt(match[1], 10);
  }
  return null;
}

function extractLocation(description: string): string | null {
  const locations: Record<string, string[]> = {
    Cafeteria: ["cafeteria", "canteen", "pantry", "kitchen", "mess"],
    Reception: ["lobby", "reception", "front desk", "entrance"],
    Parking: ["parking", "basement", "garage"],
    Terrace: ["terrace", "roof", "rooftop"],
    Washroom: ["washroom", "restroom", "toilet", "bathroom", "loo"],
    "Conference Room": ["conference", "meeting room", "board room"],
    Cabin: ["cabin", "cubicle", "desk", "workstation"],
    "Server Room": ["server room", "data center", "hub room"],
    "Electrical Room": ["electrical room", "ups room", "dg room"]
  };

  const lowerDesc = description.toLowerCase();
  for (const [location, keywords] of Object.entries(locations)) {
    for (const keyword of keywords) {
      const regex = new RegExp(`\\b${keyword}\\b`, "i");
      if (regex.test(lowerDesc)) return location;
    }
  }
  return null;
}

export async function GET(request: NextRequest) {
  const auth = await getAuthenticatedUser(request);
  if (auth.response || !auth.user || !auth.token) {
    return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAnonClient(auth.token);
  const searchParams = request.nextUrl.searchParams;
  const propertyId = searchParams.get("propertyId") || searchParams.get("property_id");
  const organizationId = searchParams.get("organizationId") || searchParams.get("organization_id");
  const status = searchParams.get("status");
  const assignedTo = searchParams.get("assignedTo");
  const raisedBy = searchParams.get("raisedBy") || searchParams.get("raised_by");
  const userId = searchParams.get("userId") || searchParams.get("user_id");
  const limitParam = searchParams.get("limit");
  const offsetParam = searchParams.get("offset");
  const internalOnly = searchParams.get("internalOnly") === "true";
  const excludeInternal = searchParams.get("excludeInternal") === "true";
  const materialsRequired = searchParams.get("materialsRequired") === "true";
  const slaBreached = searchParams.get("slaBreached");
  const dateFrom = searchParams.get("dateFrom");
  const dateTo = searchParams.get("dateTo");
  const search = searchParams.get("search");
  const raisedByRole = searchParams.get("raisedByRole");

  let query = supabase
    .from("tickets")
    .select(
      `
      id, ticket_number, title, description, status, priority, created_at, internal, raised_by, assigned_to,
      resolved_at, property_id, organization_id, photo_before_url, photo_after_url,
      category:issue_categories(id, code, name),
      skill_group:skill_groups(id, code, name),
      creator:users!raised_by(id, full_name, email, user_photo_url, property_memberships!property_memberships_user_id_fkey(role, property_id)),
      assignee:users!assigned_to(id, full_name, email, user_photo_url),
      property:properties(id, name, code),
      ticket_escalation_logs(from_level, to_level, escalated_at, from_employee:users!from_employee_id(full_name, user_photo_url), to_employee:users!to_employee_id(full_name, user_photo_url))
      `,
      { count: "exact" }
    )
    .order("created_at", { ascending: false })
    .range(
      offsetParam ? parseInt(offsetParam, 10) : 0,
      (offsetParam ? parseInt(offsetParam, 10) : 0) + (limitParam ? parseInt(limitParam, 10) : 100) - 1
    );

  if (propertyId) query = query.eq("property_id", propertyId);
  if (organizationId) query = query.eq("organization_id", organizationId);
  if (status) query = status.includes(",") ? query.in("status", status.split(",").map((value) => value.trim())) : query.eq("status", status);
  if (assignedTo) query = query.eq("assigned_to", assignedTo);
  if (raisedBy) query = query.eq("raised_by", raisedBy);
  if (userId) query = query.or(`assigned_to.eq.${userId},raised_by.eq.${userId}`);
  if (internalOnly) query = query.eq("internal", true);
  if (excludeInternal) query = query.neq("internal", true);
  
  if (slaBreached === 'true') {
    query = query
      .or(`sla_deadline.lt.${new Date().toISOString()},sla_breached.eq.true`)
      .not('status', 'in', '("resolved","closed")');
  } else if (slaBreached === 'false') {
    query = query.or(`sla_deadline.gte.${new Date().toISOString()},sla_deadline.is.null,status.in.("resolved","closed")`);
  }

  if (dateFrom) {
    const fromStr = dateFrom.includes('T') ? dateFrom : `${dateFrom}T00:00:00+05:30`;
    query = query.gte('created_at', fromStr);
  }
  if (dateTo) {
    const toStr = dateTo.includes('T') ? dateTo : `${dateTo}T23:59:59+05:30`;
    query = query.lte('created_at', toStr);
  }

  if (search) {
    query = query.or(`ticket_number.ilike.%${search}%,title.ilike.%${search}%`);
  }

  if (raisedByRole) {
    let membershipQuery;
    if (propertyId) {
      membershipQuery = supabase
        .from('property_memberships')
        .select('user_id')
        .eq('property_id', propertyId)
        .eq('role', raisedByRole)
        .or('is_active.eq.true,is_active.is.null');
    } else if (organizationId) {
      membershipQuery = supabase
        .from('property_memberships')
        .select('user_id, properties!inner(organization_id)')
        .eq('properties.organization_id', organizationId)
        .eq('role', raisedByRole)
        .or('is_active.eq.true,is_active.is.null');
    } else {
      membershipQuery = supabase
        .from('property_memberships')
        .select('user_id')
        .eq('role', raisedByRole)
        .or('is_active.eq.true,is_active.is.null');
    }

    const { data: members, error: memberError } = await membershipQuery;
    if (memberError) {
      console.error('[saas-mobile-server] Error fetching members by role:', memberError);
    } else if (members && members.length > 0) {
      const userIds = [...new Set(members.map((m: any) => m.user_id))];
      query = query.in('raised_by', userIds);
    } else {
      return NextResponse.json({ tickets: [], total: 0 });
    }
  }

  const { data, error, count } = await query;
  if (error) {
    console.error("[saas-mobile-server] ticket list error:", error);
    return NextResponse.json({ error: "Failed to fetch tickets" }, { status: 500 });
  }

  return NextResponse.json({
    tickets: data ?? [],
    total: typeof count === "number" ? count : (data?.length ?? 0)
  });
}

export async function POST(request: NextRequest) {
  const auth = await getAuthenticatedUser(request);
  if (auth.response || !auth.user || !auth.token) {
    return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAnonClient(auth.token);
  const admin = createAdminClient();
  const body = await request.json();
  const description = body.description;
  const title = body.title;
  const propertyId = body.property_id || body.propertyId;
  const organizationId = body.organization_id || body.organizationId;
  const isInternal = body.is_internal ?? body.isInternal ?? false;
  const explicitPriority = body.priority ?? null;
  const assignedTo = body.assignedTo ?? body.assigned_to ?? null;

  if (!description || !propertyId || !organizationId) {
    return NextResponse.json(
      { error: "Missing required fields: description, propertyId, organizationId" },
      { status: 400 }
    );
  }

  const access = await getPropertyAccess(auth.user.id, propertyId);
  if (!access.authorized) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Same as web (PR #208): tenants / super tenants / clients can never create internal tickets
  const effectiveInternal = (await cannotCreateInternalTicket(auth.user.id, propertyId, organizationId))
    ? false
    : Boolean(isInternal);

  const preClassification = classifyTicketEnhanced(title || description);
  let categoryId: string | null = null;
  let skillGroupId: string | null = null;
  let priority = explicitPriority || "medium";
  let slaHours = 24;

  if (preClassification.issue_code) {
    const { data: preCategory } = await admin
      .from("issue_categories")
      .select("id, skill_group_id, priority, sla_hours")
      .eq("code", preClassification.issue_code)
      .limit(1)
      .maybeSingle();

    if (preCategory) {
      categoryId = preCategory.id;
      skillGroupId = preCategory.skill_group_id;
      priority = explicitPriority || preCategory.priority || "medium";
      slaHours = preCategory.sla_hours || 24;
    }
  }

  const resolution = await resolveClassification(title || description, priority);
  if (resolution.issue_code && resolution.issue_code !== preClassification.issue_code) {
    const { data: category } = await admin
      .from("issue_categories")
      .select("id, skill_group_id, priority, sla_hours")
      .eq("code", resolution.issue_code)
      .limit(1)
      .maybeSingle();

    if (category) {
      categoryId = category.id;
      skillGroupId = category.skill_group_id;
      priority = explicitPriority || category.priority || priority;
      slaHours = category.sla_hours || slaHours;
    }
  }

  if (!skillGroupId) {
    const { data: fallbackSkillGroup } = await admin
      .from("skill_groups")
      .select("id, code")
      .eq("code", resolution.skill_group)
      .limit(1)
      .maybeSingle();

    if (fallbackSkillGroup) {
      skillGroupId = fallbackSkillGroup.id;
    }
  }

  const floorNumber = extractFloorNumber(description);
  const location = extractLocation(description);

  // Ticket number ORG-PROP-NNN, computed exactly like web (lib/ticketing/ticketNumber.ts).
  // Read with the admin client so the property's full ticket history is visible.
  const ticketNumber = await generateNextTicketNumber(admin, propertyId, organizationId);

  const slaHoursVal = slaHours || 24;

  // Priority rank for comparison - both 'urgent' (from LLM) and 'critical' (from user) are valid
  const priorityRank: Record<string, number> = { low: 0, medium: 1, high: 2, urgent: 3, critical: 3 };
  const groqPriority = resolution.priority?.toLowerCase() || '';
  const explicitP = explicitPriority?.toLowerCase() || '';
  // Use explicit priority if provided, otherwise compare groq vs rule-based
  const finalPriority = explicitPriority
    ? explicitPriority
    : (priorityRank[groqPriority] ?? -1) > (priorityRank[priority] ?? -1)
      ? groqPriority
      : priority;

  // is_vague based on zone C (very low confidence)
  const isVague = resolution.zone === 'C' || resolution.confidence === 'low';

  // Confidence score - EXACTLY matching web app: 90 if LLM used, 100 otherwise
  const confidenceScore = resolution.llmUsed ? 90 : 100;

  const insertPayload = {
    ticket_number: ticketNumber,
    property_id: propertyId,
    organization_id: organizationId,
    title: title || description.slice(0, 100),
    description,
    category_id: categoryId,
    skill_group_id: skillGroupId,
    priority: finalPriority,
    status: assignedTo ? 'assigned' : 'open',
    assigned_to: assignedTo || undefined,
    raised_by: auth.user.id,
    internal: effectiveInternal,
    is_internal: effectiveInternal,
    is_vague: isVague,
    sla_hours: slaHoursVal,
    floor_number: floorNumber ?? undefined,
    location: location ?? undefined,
    issue_code: resolution.issue_code,
    skill_group_code: resolution.skill_group,
    confidence: resolution.confidence,
    secondary_category_code: resolution.secondary_category_code ?? undefined,
    risk_flag: resolution.risk_flag ?? undefined,
    llm_reasoning: resolution.llm_reasoning ?? undefined,
    classification_source: resolution.decisionSource,
    confidence_score: confidenceScore,
  };

  const { data: ticket, error } = await supabase.from("tickets").insert(insertPayload).select("*").single();
  if (error || !ticket) {
    console.error("[saas-mobile-server] ticket create error:", error);
    return NextResponse.json({ error: error?.message || "Failed to create ticket" }, { status: 500 });
  }

  // ── Same post-create steps as web POST /api/tickets ──
  // 1. Attach the default escalation hierarchy (property-specific first, then org-wide)
  let { data: defaultHierarchy } = await admin
    .from("escalation_hierarchies")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("property_id", propertyId)
    .eq("is_default", true)
    .eq("is_active", true)
    .maybeSingle();
  if (!defaultHierarchy) {
    const { data: orgWideHierarchy } = await admin
      .from("escalation_hierarchies")
      .select("id")
      .eq("organization_id", organizationId)
      .is("property_id", null)
      .eq("is_default", true)
      .eq("is_active", true)
      .maybeSingle();
    defaultHierarchy = orgWideHierarchy;
  }
  if (defaultHierarchy) {
    await admin
      .from("tickets")
      .update({
        hierarchy_id: defaultHierarchy.id,
        current_escalation_level: 0,
        escalation_last_action_at: new Date().toISOString(),
      })
      .eq("id", ticket.id);
  }

  // Re-fetch for trigger updates
  const { data: updatedTicket } = await admin.from("tickets").select("*").eq("id", ticket.id).single();
  const finalTicket = updatedTicket || ticket;

  // 2. Auto-assign to a resolver if nobody was picked
  if (!assignedTo && finalTicket.status === "open") {
    try {
      await processIntelligentAssignment(
        admin,
        [{ id: finalTicket.id, property_id: propertyId, skill_group_code: resolution.skill_group, title: finalTicket.title, description: finalTicket.description }],
        propertyId,
      );
      const { data: assignedTicket } = await admin.from("tickets").select("*").eq("id", ticket.id).single();
      if (assignedTicket) Object.assign(finalTicket, assignedTicket);
    } catch (assignErr) {
      console.error("[saas-mobile-server] ticket auto-assignment error:", assignErr);
    }
  }

  await logClassification(ticket.id, resolution);

  // 3. Push + in-app, same as web (WhatsApp/email go via the tickets outbox trigger)
  await afterTicketCreated(finalTicket.id);
  if (finalTicket.priority === "critical") await afterCriticalTicketCreated(finalTicket.id);

  // Invalidate cache for dashboard
  await deleteCache(`dashboard:${propertyId}:${auth.user.id}`);

  return NextResponse.json(
    {
      success: true,
      ticket: finalTicket,
      classification: {
        issue_code: resolution.issue_code,
        skill_group: resolution.skill_group,
        confidence: resolution.confidence,
        confidence_score: confidenceScore,
        decision_source: resolution.decisionSource,
        priority: finalPriority,
        risk_flag: resolution.risk_flag ?? null,
        reasoning: resolution.llm_reasoning ?? null,
        is_vague: isVague,
        secondary_category_code: resolution.secondary_category_code ?? null,
        floor_number: floorNumber,
        location,
        // The stored number (a DB trigger could still rewrite it), not the one we computed
        ticket_number: finalTicket.ticket_number ?? ticketNumber,
        sla_hours: slaHoursVal,
      }
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const auth = await getAuthenticatedUser(request);
  if (auth.response || !auth.user || !auth.token) {
    return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAnonClient(auth.token);
  const body = await request.json();
  const ticketIds = body.ticketIds;
  const assignedTo = body.assignedTo;

  if (!ticketIds || !Array.isArray(ticketIds) || ticketIds.length === 0 || !assignedTo) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  // Changing the assignee is staff work (web PR #191): the caller must be staff at every
  // ticket's property / organisation.
  const { data: targetTickets } = await createAdminClient()
    .from("tickets")
    .select("id, property_id, organization_id")
    .in("id", ticketIds);
  const caller = await loadTicketCaller(auth.user.id);
  const notStaff = (targetTickets || []).some(
    (t: any) => !isTicketStaff(caller, t.property_id, t.organization_id ?? null)
  );
  if (notStaff) {
    return NextResponse.json({ error: "Only staff can change a ticket's status, assignee or priority" }, { status: 403 });
  }

  const { error } = await supabase
    .from("tickets")
    .update({ assigned_to: assignedTo, updated_at: new Date().toISOString() })
    .in("id", ticketIds);

  if (error) {
    console.error("[saas-mobile-server] ticket bulk update error:", error);
    return NextResponse.json({ error: "Failed to bulk update tickets" }, { status: 500 });
  }

  return NextResponse.json({ success: true }, { status: 200 });
}
