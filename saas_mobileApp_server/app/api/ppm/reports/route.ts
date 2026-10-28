import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET /api/ppm/reports?propertyId=&from_date=YYYY-MM-DD&to_date=YYYY-MM-DD
 * Port of web GET /api/ppm/reports (used by PPMReports and PPMCompliance):
 * summary counts, by-system and by-month breakdowns, and the raw tasks.
 * Property-scoped: the caller must have access to the property.
 */

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const pct = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 1000) / 10 : 0);

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = request.nextUrl;
    const propertyId = searchParams.get("propertyId") || searchParams.get("property_id");
    const fromDate = searchParams.get("from_date");
    const toDate = searchParams.get("to_date");

    if (!propertyId || !fromDate || !toDate) {
      return NextResponse.json({ error: "propertyId, from_date, to_date are required" }, { status: 400 });
    }
    if (!DATE_RE.test(fromDate) || !DATE_RE.test(toDate)) {
      return NextResponse.json({ error: "Dates must be YYYY-MM-DD" }, { status: 400 });
    }

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const admin = createAdminClient();
    const { data: tasks, error } = await admin
      .from("ppm_schedules")
      .select("*")
      .eq("property_id", propertyId)
      .gte("planned_date", fromDate)
      .lte("planned_date", toDate)
      .order("planned_date", { ascending: true });

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const allTasks = (tasks || []) as any[];
    const total = allTasks.length;
    const done = allTasks.filter((t) => t.status === "done").length;
    const pending = allTasks.filter((t) => t.status === "pending").length;
    const postponed = allTasks.filter((t) => t.status === "postponed").length;
    const skipped = allTasks.filter((t) => t.status === "skipped").length;

    // By system
    const systemMap = new Map<string, { total: number; done: number; pending: number; postponed: number; skipped: number }>();
    for (const t of allTasks) {
      const sys = t.system_name || "Unknown";
      if (!systemMap.has(sys)) systemMap.set(sys, { total: 0, done: 0, pending: 0, postponed: 0, skipped: 0 });
      const entry = systemMap.get(sys)!;
      entry.total++;
      if (t.status === "done") entry.done++;
      else if (t.status === "pending") entry.pending++;
      else if (t.status === "postponed") entry.postponed++;
      else if (t.status === "skipped") entry.skipped++;
    }
    const by_system = Array.from(systemMap.entries())
      .map(([system_name, counts]) => ({ system_name, ...counts, compliance_pct: pct(counts.done, counts.total) }))
      .sort((a, b) => b.total - a.total);

    // By month — same "Mar 2026" labels as web (en-US short month + year),
    // built from the DATE string so there is no timezone involved.
    const monthMap = new Map<string, { month: string; total: number; done: number; pending: number }>();
    for (const t of allTasks) {
      const key = String(t.planned_date || "").slice(0, 7); // YYYY-MM
      if (!/^\d{4}-\d{2}$/.test(key)) continue;
      if (!monthMap.has(key)) {
        const [y, m] = key.split("-").map(Number);
        monthMap.set(key, { month: `${MONTH_SHORT[m - 1]} ${y}`, total: 0, done: 0, pending: 0 });
      }
      const entry = monthMap.get(key)!;
      entry.total++;
      if (t.status === "done") entry.done++;
      else entry.pending++;
    }
    const by_month = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);

    return NextResponse.json({
      summary: { total, done, pending, postponed, skipped, compliance_pct: pct(done, total) },
      by_system,
      by_month,
      tasks: allTasks,
    });
  } catch (err) {
    console.error("[saas-mobile-server] ppm reports error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
