import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth";
import { canManageProperty } from "@/lib/authorization";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const generatorId = request.nextUrl.searchParams.get("generatorId");
    if (!generatorId) return NextResponse.json({ error: "Missing generatorId" }, { status: 400 });

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("dg_tariffs")
      .select("*")
      .eq("generator_id", generatorId)
      .order("effective_from", { ascending: false });

    if (error) return NextResponse.json({ error: "Failed to fetch tariffs" }, { status: 500 });
    return NextResponse.json({ tariffs: data ?? [] });
  } catch (error) {
    console.error("[saas-mobile-server] diesel tariffs GET error:", error);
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
    if (!body.generator_id || !body.effective_from || !body.cost_per_litre) {
      return NextResponse.json({ error: "generator_id, cost_per_litre, and effective_from are required" }, { status: 400 });
    }

    const admin = createAdminClient();

    // Generator must exist (and belong to property_id when the client sends it, like web)
    let generatorQuery = admin.from("generators").select("id, property_id").eq("id", body.generator_id);
    if (body.property_id) generatorQuery = generatorQuery.eq("property_id", body.property_id);
    const { data: generator } = await generatorQuery.maybeSingle();
    if (!generator) {
      return NextResponse.json({ error: "Generator not found in this property" }, { status: 404 });
    }
    if (!(await canManageProperty(auth.user.id, generator.property_id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Close any existing active tariff that started before this one
    const dayBefore = new Date(body.effective_from);
    dayBefore.setDate(dayBefore.getDate() - 1);
    await admin
      .from("dg_tariffs")
      .update({ effective_to: dayBefore.toISOString().split("T")[0] })
      .eq("generator_id", body.generator_id)
      .is("effective_to", null)
      .lt("effective_from", body.effective_from);

    // Insert new tariff version
    const { data, error } = await admin
      .from("dg_tariffs")
      .insert({
        generator_id: body.generator_id,
        cost_per_litre: body.cost_per_litre,
        effective_from: body.effective_from,
        effective_to: body.effective_to || null,
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true, tariff: data }, { status: 201 });
  } catch (error) {
    console.error("[saas-mobile-server] diesel tariffs POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
