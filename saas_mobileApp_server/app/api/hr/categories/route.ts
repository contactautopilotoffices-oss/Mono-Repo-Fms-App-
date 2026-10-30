import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

let cachedCategories: any[] | null = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 60 * 1000; // 1 minute in-memory cache

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const now = Date.now();
    if (cachedCategories && now - lastCacheTime < CACHE_TTL_MS) {
      return NextResponse.json(
        { success: true, data: cachedCategories },
        { headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" } }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("hr_ticket_categories")
      .select("id, category_name, sub_category_name, ticket_type, default_hr_owner_id, l1_sla_days, is_confidential, is_anonymous")
      .eq("is_active", true)
      .order("category_name", { ascending: true });

    if (error) {
      console.error("[saas-mobile-server] hr/categories error:", error);
      return NextResponse.json({ error: "Failed to fetch categories" }, { status: 500 });
    }

    cachedCategories = data || [];
    lastCacheTime = now;

    return NextResponse.json(
      { success: true, data: cachedCategories },
      { headers: { "Cache-Control": "private, max-age=60, stale-while-revalidate=120" } }
    );
  } catch (error) {
    console.error("[saas-mobile-server] hr/categories unexpected error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
