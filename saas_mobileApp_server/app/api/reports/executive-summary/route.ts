import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, getPropertyAccess } from "@/lib/auth";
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

    const access = await getPropertyAccess(auth.user.id, propertyId);
    if (!access.authorized) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const admin = createAdminClient();

    const { data: tickets, error: ticketsError } = await admin
      .from("tickets")
      .select("id, category, status, created_at, resolved_at, internal, issue_category:category_id(name)")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false });

    if (ticketsError) {
      console.error("[saas-mobile-server] executive summary tickets error:", ticketsError);
      return NextResponse.json({ error: "Failed to fetch tickets" }, { status: 500 });
    }

    const { data: property } = await admin
      .from("properties")
      .select("id, name, code")
      .eq("id", propertyId)
      .single();

    // Web excludes internal tickets in JS (`!t.internal`), so NULL counts as not internal
    const normalised = (tickets || []).filter((t: any) => !t.internal).map((t: any) => ({
      id: t.id,
      category: t.issue_category?.name || t.category || "Other",
      status: t.status,
      created_at: t.created_at,
      resolved_at: t.resolved_at ?? null,
    }));

    const now = new Date();
    const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const currMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const fmtMonth = (d: Date) => d.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    // Same rules as web ExecutiveSummaryPanel: pending_validation counts as closed (and is
    // reported as pending); open is every other non-closed status.
    const getStats = (arr: typeof normalised) => {
      const total = arr.length;
      const isClosed = (s: string) => s === "resolved" || s === "closed" || s === "pending_validation";
      const closed = arr.filter(t => isClosed(t.status)).length;
      const pending = arr.filter(t => t.status === "pending_validation").length;
      const open = arr.filter(t => !isClosed(t.status)).length;
      const rate = total > 0 ? Math.round((closed / total) * 100) : 0;
      return { total, closed, open, pending, closureRate: rate };
    };

    // Web filters months with UTC getters; do the same so both apps agree
    const inMonth = (iso: string, month: Date) => {
      const d = new Date(iso);
      return d.getUTCMonth() === month.getMonth() && d.getUTCFullYear() === month.getFullYear();
    };
    const prevTickets = normalised.filter(t => inMonth(t.created_at, prevMonthStart));
    const currTickets = normalised.filter(t => inMonth(t.created_at, currMonthStart));

    const prevStats = getStats(prevTickets);
    const currStats = getStats(currTickets);

    // Top categories over the reporting period (both months), like web's period view
    const cats: Record<string, number> = {};
    [...prevTickets, ...currTickets].forEach(t => { const c = t.category || "Other"; cats[c] = (cats[c] || 0) + 1; });
    const topCategories = Object.entries(cats).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5);

    // One slot per calendar day of the month (was a fixed 30, which dropped the 31st)
    const daysInMonth = (m: Date) => new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const getDailyTrend = (arr: typeof normalised, start: Date, days: number) => {
      const trend = new Array(days).fill(0);
      arr.forEach(t => {
        const day = new Date(t.created_at).getUTCDate();
        if (day >= 1 && day <= days) trend[day - 1]++;
      });
      return trend;
    };

    return NextResponse.json({
      property: property || { id: propertyId, name: "Property", code: "N/A" },
      allTimeTotal: normalised.length,
      prevMonth: { label: fmtMonth(prevMonthStart), ...prevStats },
      currMonth: { label: fmtMonth(currMonthStart), ...currStats },
      topCategories,
      trends: {
        prev: getDailyTrend(prevTickets, prevMonthStart, daysInMonth(prevMonthStart)),
        curr: getDailyTrend(currTickets, currMonthStart, daysInMonth(currMonthStart)),
      },
    });
  } catch (error) {
    console.error("[saas-mobile-server] executive summary API error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
