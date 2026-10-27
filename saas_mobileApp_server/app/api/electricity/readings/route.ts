import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { ensureFacilityMeter } from "../_lib/facility";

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
    const meterId = searchParams.get("meterId");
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
    let query = admin
      .from("electricity_readings")
      .select("*, meter:electricity_meters(*), user:users(full_name)")
      .eq("property_id", propertyId);

    if (meterId) query = query.eq("meter_id", meterId);
    if (fromDate) query = query.gte("reading_date", fromDate);
    if (toDate) query = query.lte("reading_date", toDate);

    query = query.order("reading_date", { ascending: false });

    const { data: readings, error } = await query;

    if (error) {
      console.error("[saas-mobile-server] electricity readings GET error:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, readings: readings ?? [] });
  } catch (error) {
    console.error("[saas-mobile-server] electricity readings GET error:", error);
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
    const propertyId = body.propertyId || body.property_id;
    if (!propertyId || !body.meter_id || !body.reading_date) {
      return NextResponse.json({ error: "Missing reading fields" }, { status: 400 });
    }
    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const admin = createAdminClient();

    // The meter must belong to this property
    const { data: meterRow } = await admin
      .from("electricity_meters")
      .select("id, name")
      .eq("id", body.meter_id)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (!meterRow) return NextResponse.json({ error: "Meter not found in this property" }, { status: 404 });
    if (!Number.isFinite(Number(body.closing_reading))) {
      return NextResponse.json({ error: "closing_reading must be a number" }, { status: 400 });
    }

    // 1. Multiplier: honour the picked one like web electricity-readings computeReadingWithCost
    let multiplierValue = 1;
    let multiplierId: string | null = body.multiplier_id || null;
    if (body.multiplier_value_used !== undefined && body.multiplier_value_used !== null && Number.isFinite(Number(body.multiplier_value_used))) {
      multiplierValue = Number(body.multiplier_value_used);
      if (multiplierId) {
        const { data: owned } = await admin
          .from("meter_multipliers")
          .select("id")
          .eq("id", multiplierId)
          .eq("meter_id", body.meter_id)
          .maybeSingle();
        if (!owned) multiplierId = null;
      }
    } else if (multiplierId) {
      const { data: mult } = await admin
        .from("meter_multipliers")
        .select("id, multiplier_value")
        .eq("id", multiplierId)
        .eq("meter_id", body.meter_id)
        .maybeSingle();
      if (mult) {
        multiplierValue = Number(mult.multiplier_value) || 1;
      } else {
        multiplierId = null;
      }
    }
    if (!multiplierId && (body.multiplier_value_used === undefined || body.multiplier_value_used === null)) {
      const { data: multData } = await admin.rpc("get_active_multiplier", { p_meter_id: body.meter_id, p_date: body.reading_date });
      const active = (multData as any[] | null)?.[0];
      if (active) {
        multiplierId = active.id;
        multiplierValue = Number(active.multiplier_value) || 1;
      }
    }

    const { data: tariffData } = await admin.rpc("get_active_grid_tariff", { p_property_id: propertyId, p_date: body.reading_date });
    const tariffRate = Number((tariffData as any)?.[0]?.rate_per_unit) || 0;
    const tariffId = (tariffData as any)?.[0]?.id ?? null;

    // 2. Compute values
    const rawUnits = Number(body.closing_reading) - Number(body.opening_reading || 0);
    const finalUnits = rawUnits * multiplierValue;
    const computedCost = finalUnits * tariffRate;

    // 3. Check for existing reading on same date
    const { data: existing } = await admin
      .from("electricity_readings")
      .select("id")
      .eq("meter_id", body.meter_id)
      .eq("reading_date", body.reading_date)
      .maybeSingle();

    const insertPayload = {
      property_id: propertyId,
      meter_id: body.meter_id,
      reading_date: body.reading_date,
      opening_reading: Number(body.opening_reading || 0),
      closing_reading: Number(body.closing_reading),
      final_units: finalUnits,
      computed_cost: computedCost,
      multiplier_id: multiplierId,
      multiplier_value_used: multiplierValue,
      tariff_rate_used: tariffRate,
      tariff_id: tariffId,
      notes: body.notes ?? null,
      photo_url: body.photo_url ?? null,
      created_by: auth.user.id,
      alert_status: ["normal", "warning", "critical"].includes(body.alert_status) ? body.alert_status : "normal",
    };

    let result;
    if (existing?.id) {
      const { data, error } = await admin
        .from("electricity_readings")
        .update(insertPayload)
        .eq("id", existing.id)
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: "Failed to update electricity reading" }, { status: 500 });
      result = data;
    } else {
      const { data, error } = await admin
        .from("electricity_readings")
        .insert(insertPayload)
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: "Failed to create electricity reading" }, { status: 500 });
      result = data;
    }

    // 4. Dual write to facility_meter_readings
    // Heal a missing facility_meters row (same shape as the web dual-write) so the FK holds
    const { data: existingFacilityMeter } = await admin
      .from("facility_meters")
      .select("id")
      .eq("id", body.meter_id)
      .maybeSingle();

    if (!existingFacilityMeter) {
      await ensureFacilityMeter(admin, propertyId, { id: meterRow.id, name: meterRow.name }, multiplierValue);
    }

    const { error: fwError } = await admin.from("facility_meter_readings").upsert({
      meter_id: body.meter_id,
      reading_date: body.reading_date,
      initial_reading: body.opening_reading,
      final_reading: body.closing_reading,
      consumption: finalUnits,
      meter_constant_used: multiplierValue,
      is_rollover: false,
      created_by: auth.user.id,
      updated_at: new Date().toISOString(),
    }, {
      onConflict: "meter_id,reading_date"
    });
    
    if (fwError) {
      console.warn("[saas-mobile-server] Dual write to facility_meter_readings failed:", fwError);
    }

    // 5. Update meter last_reading chronologically
    const { data: latestReading } = await admin
      .from("electricity_readings")
      .select("closing_reading")
      .eq("meter_id", body.meter_id)
      .eq("property_id", propertyId)
      .order("reading_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    await admin.from("electricity_meters").update({ last_reading: latestReading?.closing_reading ?? body.closing_reading }).eq("id", body.meter_id);

    return NextResponse.json({ success: true, reading: result }, { status: existing?.id ? 200 : 201 });
  } catch (error) {
    console.error("[saas-mobile-server] electricity readings POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
