import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { canManageStock } from "@/lib/authorization";
import { getPropertyStockSource, liveItems, REQUISITION_LIST_LOCKED_MESSAGE, toItemSource } from "../_lib/stockSource";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const propertyId = request.nextUrl.searchParams.get("propertyId");
    const search = request.nextUrl.searchParams.get("search");
    const category = request.nextUrl.searchParams.get("category");
    const lowStockOnly = request.nextUrl.searchParams.get("lowStockOnly") === "true";
    const barcode = request.nextUrl.searchParams.get("barcode");
    // ?source=legacy reads the Old Stock list; default is the list the property uses (web stock/items GET).
    const requestedSource = request.nextUrl.searchParams.get("source");

    if (!propertyId) {
      return NextResponse.json({ error: "Missing propertyId" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const source = requestedSource ? toItemSource(requestedSource) : await getPropertyStockSource(propertyId);

    const admin = createAdminClient();
    let query = admin
      .from("stock_items")
      .select("*")
      .eq("property_id", propertyId)
      .order("name", { ascending: true });

    if (search) {
      const term = `%${search}%`;
      query = query.or(`name.ilike.${term},item_code.ilike.${term},barcode.ilike.${term}`);
    }
    if (category) {
      query = query.eq("category", category);
    }
    if (barcode) {
      query = query.or(`barcode.eq.${barcode},item_code.eq.${barcode}`);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ error: "Failed to fetch stock items" }, { status: 500 });
    }

    // Filter low stock if requested
    let filteredItems = liveItems(data || [], source);
    if (lowStockOnly) {
      filteredItems = filteredItems.filter(
        (item) => item.quantity < (item.min_threshold || 10)
      );
    }

    return NextResponse.json({
      success: true,
      item_source: source,
      items: filteredItems,
      total: filteredItems.length,
    });
  } catch (error) {
    console.error("[saas-mobile-server] stock items GET error:", error);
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
    if (!propertyId || !body.name) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    if (!(await canManageStock(auth.user.id, propertyId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    if ((await getPropertyStockSource(propertyId)) === "catalog") {
      return NextResponse.json({ error: REQUISITION_LIST_LOCKED_MESSAGE }, { status: 409 });
    }

    const admin = createAdminClient();

    const { data: property } = await admin
      .from("properties")
      .select("organization_id, code")
      .eq("id", propertyId)
      .single();

    const organizationId = property?.organization_id;
    const quantity = body.quantity ?? 0;

    // Generate item_code if not provided
    const finalItemCode = body.item_code || `ITEM-${Date.now()}`;

    // Same barcode format as web POST /api/properties/[propertyId]/stock/items
    const propCode = property?.code?.toUpperCase() || "PROP";
    const newBarcode = `${propCode}-${finalItemCode}-${Date.now().toString(36).toUpperCase()}`;

    const { data: item, error: insertError } = await admin
      .from("stock_items")
      .insert({
        property_id: propertyId,
        organization_id: organizationId,
        name: body.name,
        item_code: finalItemCode,
        description: body.description ?? null,
        category: body.category ?? null,
        quantity,
        unit: body.unit ?? "units",
        min_threshold: body.min_threshold ?? 10,
        per_unit_cost: body.per_unit_cost ?? 0,
        location: body.location ?? null,
        created_by: auth.user.id,
      })
      .select("*")
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    // Record initial movement
    if (quantity > 0) {
      await admin.from("stock_movements").insert({
        item_id: item.id,
        property_id: propertyId,
        organization_id: item.organization_id,
        action: "initial",
        quantity_change: quantity,
        quantity_before: 0,
        quantity_after: quantity,
        user_id: auth.user.id,
        notes: "Initial stock entry",
      });
    }

    const qrCodeData = {
      item_id: item.id,
      item_code: finalItemCode,
      name: body.name,
      property_id: propertyId,
      barcode: newBarcode,
      generated_at: new Date().toISOString(),
    };

    await admin
      .from("stock_items")
      .update({
        barcode: newBarcode,
        barcode_format: "CODE128",
        qr_code_data: qrCodeData,
        barcode_generated_at: new Date().toISOString(),
      })
      .eq("id", item.id);

    return NextResponse.json(
      {
        success: true,
        item: { ...item, barcode: newBarcode, barcode_format: "CODE128", qr_code_data: qrCodeData },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("[saas-mobile-server] stock items POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * DELETE /api/stock/items
 * Bulk delete stock items.
 *
 * Body:
 *   propertyId: string
 *   itemIds: string[]
 */
export async function DELETE(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { propertyId, itemIds } = body;

    if (!propertyId || !itemIds || !Array.isArray(itemIds) || itemIds.length === 0) {
      return NextResponse.json(
        { error: "propertyId and itemIds array are required" },
        { status: 400 }
      );
    }

    if (!(await canManageStock(auth.user.id, propertyId))) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    if ((await getPropertyStockSource(propertyId)) === "catalog") {
      return NextResponse.json({ error: REQUISITION_LIST_LOCKED_MESSAGE }, { status: 409 });
    }

    const admin = createAdminClient();

    // Verify all items belong to this property
    const { data: existingItems, error: fetchError } = await admin
      .from("stock_items")
      .select("*")
      .eq("property_id", propertyId)
      .in("id", itemIds);

    if (fetchError) {
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    // Only rows on the list in use ('legacy' here, catalog was refused above): the
    // hidden requisition rows stay frozen (web DB guard trigger, skipped by service role).
    const validIds = liveItems(existingItems || [], "legacy").map((i) => i.id);
    if (validIds.length === 0) {
      return NextResponse.json({ error: "No matching items found" }, { status: 404 });
    }

    const { error: deleteError } = await admin
      .from("stock_items")
      .delete()
      .in("id", validIds);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      deletedCount: validIds.length,
    });
  } catch (err) {
    console.error("[saas-mobile-server] stock items DELETE error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
