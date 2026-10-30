import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

interface CacheEntry {
  data: any[];
  timestamp: number;
}
let employeesCache: CacheEntry | null = null;
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const department = searchParams.get("department");
    const search = searchParams.get("q")?.toLowerCase().trim();

    const now = Date.now();
    let rawEmployees: any[] = [];

    if (employeesCache && now - employeesCache.timestamp < CACHE_TTL_MS) {
      rawEmployees = employeesCache.data;
    } else {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("employee_profiles")
        .select(`
          id,
          user_id,
          employee_code,
          first_name,
          last_name,
          email,
          phone,
          department,
          designation,
          location,
          is_active,
          user:users!user_id(id, email, full_name, phone, user_photo_url),
          reporting_manager:users!reporting_manager_id(id, full_name, email)
        `)
        .or("is_active.eq.true,is_active.is.null")
        .order("first_name", { ascending: true });

      if (error) {
        console.error("[saas-mobile-server] hr/employees error:", error);
        return NextResponse.json({ error: "Failed to fetch employee directory" }, { status: 500 });
      }

      rawEmployees = (data || []).map((emp: any) => {
        const fullName = `${emp.first_name || ""} ${emp.last_name || ""}`.trim() || emp.user?.full_name || emp.email;
        return {
          id: emp.id,
          user_id: emp.user_id,
          employee_code: emp.employee_code || "N/A",
          full_name: fullName,
          email: emp.email || emp.user?.email || "",
          phone: emp.phone || emp.user?.phone || "",
          photo_url: emp.user?.user_photo_url || null,
          department: emp.department || "General",
          designation: emp.designation || "Staff",
          location: emp.location || "Office",
          reporting_manager_name: emp.reporting_manager?.full_name || null,
        };
      });

      employeesCache = { data: rawEmployees, timestamp: now };
    }

    let filtered = rawEmployees;
    if (department && department !== "all") {
      filtered = filtered.filter((e) => e.department?.toLowerCase() === department.toLowerCase());
    }
    if (search) {
      filtered = filtered.filter(
        (e) =>
          e.full_name?.toLowerCase().includes(search) ||
          e.department?.toLowerCase().includes(search) ||
          e.designation?.toLowerCase().includes(search) ||
          e.employee_code?.toLowerCase().includes(search)
      );
    }

    return NextResponse.json(
      { success: true, data: filtered },
      { headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=60" } }
    );
  } catch (error) {
    console.error("[saas-mobile-server] hr/employees unexpected error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
