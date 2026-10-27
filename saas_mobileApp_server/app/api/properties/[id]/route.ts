import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth";
import { canManageProperty } from "@/lib/authorization";

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const params = await props.params;
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    
    const admin = createAdminClient();
    const { data: property, error } = await admin
      .from("properties")
      .select("id, organization_id, code, name, created_at")
      .eq("id", params.id)
      .single();

    if (error || !property) {
      console.error("[GET /api/properties/:id] error:", error);
      return NextResponse.json(
        { error: error?.code === "PGRST116" ? "Property not found" : "Failed to fetch property" },
        { status: error?.code === "PGRST116" ? 404 : 500 }
      );
    }
    return NextResponse.json({ property }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const params = await props.params;
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    
    if (!(await canManageProperty(auth.user.id, params.id))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    // Web PATCH passes the body straight through; only the editable property fields are
    // accepted here so a caller cannot move the property to another org or rewrite its code.
    const body = await request.json();
    const EDITABLE_FIELDS = ["name", "status", "image_url", "address", "city", "capacity", "is_active"];
    const patch: Record<string, unknown> = {};
    for (const field of EDITABLE_FIELDS) {
      if (body?.[field] !== undefined) patch[field] = body[field];
    }
    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "No updatable fields supplied" }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: property, error } = await admin
      .from("properties")
      .update(patch)
      .eq("id", params.id)
      .select()
      .single();

    if (error) return NextResponse.json({ error: "Failed to update property" }, { status: 500 });
    return NextResponse.json({ success: true, property }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  try {
    const params = await props.params;
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    
    const admin = createAdminClient();
    const { error } = await admin.from("properties").delete().eq("id", params.id);

    if (error) return NextResponse.json({ error: "Failed to delete property" }, { status: 500 });
    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
