import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { canManageProperty } from "@/lib/authorization";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const propertyId = searchParams.get("propertyId");

    if (!propertyId || propertyId === 'undefined' || propertyId === 'null') {
      return NextResponse.json({ error: 'propertyId is required' }, { status: 400 });
    }
    const generatorId = searchParams.get("generatorId");
    const fromDate = searchParams.get("fromDate");
    const toDate = searchParams.get("toDate");

    if (!propertyId) {
      return NextResponse.json({ error: "Missing propertyId" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const admin = createAdminClient();
    let query = admin.from("diesel_readings").select("*, user:users(full_name)").eq("property_id", propertyId);

    if (generatorId) query = query.eq("generator_id", generatorId);
    if (fromDate) query = query.gte("reading_date", fromDate);
    if (toDate) query = query.lte("reading_date", toDate);

    query = query.order("reading_date", { ascending: false }).order("created_at", { ascending: false });

    const { data: readings, error } = await query;

    if (error) {
      console.error("[saas-mobile-server] diesel readings GET error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, readings: readings ?? [] });
  } catch (error) {
    console.error("[saas-mobile-server] diesel readings GET error:", error);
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
    const propertyId = body.property_id;

    if (!propertyId || !body.generator_id || !body.reading_date) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const admin = createAdminClient();

    const { data: generator } = await admin
      .from("generators")
      .select("id")
      .eq("id", body.generator_id)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (!generator) {
      return NextResponse.json({ error: "Generator not found in this property" }, { status: 404 });
    }

    // Mirrors computeReadingWithCost in web POST /api/properties/[propertyId]/diesel-readings.
    // computed_run_hours is a generated column, so it is never written.
    const toNum = (v: unknown, fallback: number | null) =>
      v !== "" && v !== null && v !== undefined ? Number(v) : fallback;
    const readingDate = body.reading_date;
    const openingHours = toNum(body.opening_hours, 0);
    const closingHours = toNum(body.closing_hours, null);
    const openingKwh = toNum(body.opening_kwh, 0);
    const closingKwh = toNum(body.closing_kwh, null);
    const openingDiesel = toNum(body.opening_diesel_level, 0) as number;
    const closingDiesel = toNum(body.closing_diesel_level, null);
    const addedLitres = Number(body.diesel_added_litres) || 0;

    if (addedLitres < 0) {
      return NextResponse.json({ error: "diesel_added_litres cannot be negative" }, { status: 400 });
    }
    if (closingDiesel !== null && (!Number.isFinite(closingDiesel) || closingDiesel < 0)) {
      return NextResponse.json({ error: "closing_diesel_level must be a non-negative number" }, { status: 400 });
    }
    // The tank cannot hold more at closing than it had (opening + added)
    if (closingDiesel !== null && closingDiesel > openingDiesel + addedLitres + 1e-9) {
      return NextResponse.json(
        { error: `Closing level (${closingDiesel} L) cannot exceed opening + added (${openingDiesel + addedLitres} L)` },
        { status: 400 },
      );
    }

    // Consumption is never negative (web clamps with Math.max(0, ...))
    const suppliedConsumed = body.computed_consumed_litres !== undefined && body.computed_consumed_litres !== null
      ? Number(body.computed_consumed_litres)
      : NaN;
    const consumedLitres = Number.isFinite(suppliedConsumed)
      ? Math.max(0, suppliedConsumed)
      : (closingDiesel !== null ? Math.max(0, (openingDiesel + addedLitres) - closingDiesel) : 0);

    let tariffRate = 0;
    let tariffId: string | null = null;
    const { data: tariffData } = await admin.rpc("get_active_dg_tariff", {
      p_generator_id: body.generator_id,
      p_date: readingDate,
    });
    if (Array.isArray(tariffData) && tariffData.length > 0) {
      tariffId = tariffData[0].id;
      tariffRate = tariffData[0].cost_per_litre || 0;
    }

    // Cost = units x DG rate (litres consumed, falling back to kWh)
    const consumedKwh = closingKwh !== null && openingKwh !== null ? Math.max(0, closingKwh - openingKwh) : 0;
    const units = consumedLitres > 0 ? consumedLitres : (consumedKwh > 0 ? consumedKwh : 0);

    const readingPayload = {
      property_id: propertyId,
      generator_id: body.generator_id,
      reading_date: readingDate,
      opening_hours: openingHours,
      closing_hours: closingHours,
      opening_kwh: openingKwh,
      closing_kwh: closingKwh,
      opening_diesel_level: openingDiesel,
      closing_diesel_level: closingDiesel,
      diesel_added_litres: addedLitres,
      computed_consumed_litres: consumedLitres,
      notes: body.notes || null,
      alert_status: ["normal", "warning", "critical"].includes(body.alert_status) ? body.alert_status : "normal",
      created_by: auth.user.id,
      tariff_id: tariffId,
      tariff_rate_used: tariffRate,
      computed_cost: units * tariffRate,
    };

    // One reading per generator per day: update the existing one, like web.
    const { data: existing } = await admin
      .from("diesel_readings")
      .select("id")
      .eq("generator_id", body.generator_id)
      .eq("reading_date", readingDate)
      .maybeSingle();

    const { data, error } = existing
      ? await admin.from("diesel_readings").update(readingPayload).eq("id", existing.id).select("*").maybeSingle()
      : await admin.from("diesel_readings").insert(readingPayload).select("*").maybeSingle();

    if (error) {
      console.error("[saas-mobile-server] diesel readings POST error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, reading: data }, { status: 201 });
  } catch (error) {
    console.error("[saas-mobile-server] diesel readings POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
