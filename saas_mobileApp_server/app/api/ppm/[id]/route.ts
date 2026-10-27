import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth";
import { applyPpmScheduleUpdate, checkPpmWriteAccess } from "../_lib/ppmShared";

/**
 * PATCH /api/ppm/[id]
 * Update a PPM schedule entry — aligned with saas_one PATCH /api/ppm/schedules/[id].
 *
 * Body fields (all optional):
 *   status, done_date, remark, verification_status,
 *   vendor_id, vendor_name, vendor_phone, vendor_contact_person
 */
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
    const body = await request.json().catch(() => ({}));

    const admin = createAdminClient();
    const { data: existing, error: fetchError } = await admin
      .from("ppm_schedules")
      .select("*")
      .eq("id", id)
      .single();

    if (fetchError || !existing) {
      return NextResponse.json({ error: "PPM schedule not found" }, { status: 404 });
    }

    // Property access + read-only (tenant) role gate
    const denied = await checkPpmWriteAccess(auth.user.id, existing.property_id);
    if (denied) return denied;

    const result = await applyPpmScheduleUpdate(
      existing,
      {
        status: body.status,
        done_date: body.done_date,
        remark: body.remark,
        verification_status: body.verification_status,
        vendor_id: body.vendor_id,
        vendor_name: body.vendor_name,
        vendor_phone: body.vendor_phone,
        vendor_contact_person: body.vendor_contact_person,
      },
      auth.user.id
    );

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, schedule: result.schedule });
  } catch (error) {
    console.error("[saas-mobile-server] ppm PATCH error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * DELETE /api/ppm/[id]
 * Delete a PPM schedule entry.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const admin = createAdminClient();

    const { data: existing } = await admin
      .from("ppm_schedules")
      .select("property_id")
      .eq("id", id)
      .single();

    if (!existing) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const denied = await checkPpmWriteAccess(auth.user.id, existing.property_id);
    if (denied) return denied;

    const { error } = await admin.from("ppm_schedules").delete().eq("id", id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[saas-mobile-server] ppm DELETE error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
