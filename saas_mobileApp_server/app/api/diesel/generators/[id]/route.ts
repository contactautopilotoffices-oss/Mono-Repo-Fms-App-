import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { canManageProperty } from "@/lib/authorization";
import { createAdminClient } from "@/lib/supabase/admin";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: generatorId } = await context.params;
    const body = await request.json();

    const admin = createAdminClient();

    // Verify ownership
    const { data: gen } = await admin
      .from("generators")
      .select("property_id")
      .eq("id", generatorId)
      .single();

    if (!gen) return NextResponse.json({ error: "Generator not found" }, { status: 404 });

    const hasAccess = await canManageProperty(auth.user.id, gen.property_id);
    if (!hasAccess) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    // Web has no generator update route; only allow the fields its config form edits,
    // never property_id / id, and apply the same checks as that form.
    const editable = [
      "name", "make", "capacity_kva", "tank_capacity_litres", "status",
      "initial_kwh_reading", "initial_run_hours", "initial_diesel_level", "effective_from_date",
    ] as const;
    const payload: Record<string, unknown> = {};
    for (const key of editable) {
      if (body[key] !== undefined) payload[key] = body[key];
    }
    if (payload.name !== undefined && !String(payload.name ?? "").trim()) {
      return NextResponse.json({ error: "Generator name is required" }, { status: 400 });
    }
    if (payload.capacity_kva !== undefined && payload.capacity_kva !== null && Number(payload.capacity_kva) <= 0) {
      return NextResponse.json({ error: "Capacity must be greater than 0" }, { status: 400 });
    }
    if (payload.tank_capacity_litres !== undefined && Number(payload.tank_capacity_litres) <= 0) {
      return NextResponse.json({ error: "Tank capacity must be greater than 0" }, { status: 400 });
    }
    if (Object.keys(payload).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const { data, error } = await admin
      .from("generators")
      .update(payload)
      .eq("id", generatorId)
      .select()
      .single();

    if (error) {
      console.error("[saas-mobile-server] generators PATCH error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, generator: data });
  } catch (error) {
    console.error("[saas-mobile-server] generators PATCH error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: generatorId } = await context.params;
    const admin = createAdminClient();

    // Verify ownership
    const { data: gen } = await admin
      .from("generators")
      .select("property_id")
      .eq("id", generatorId)
      .single();

    if (!gen) return NextResponse.json({ error: "Generator not found" }, { status: 404 });

    const hasAccess = await canManageProperty(auth.user.id, gen.property_id);
    if (!hasAccess) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { error } = await admin
      .from("generators")
      .delete()
      .eq("id", generatorId)
      .eq("property_id", gen.property_id);

    if (error) {
      console.error("[saas-mobile-server] generators DELETE error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[saas-mobile-server] generators DELETE error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
