import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) return NextResponse.json({ error: "Missing ticket id" }, { status: 400 });

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("hr_ticket_comments")
      .select(`
        *,
        sender:users!sender_user_id(id, full_name, email, user_photo_url)
      `)
      .eq("ticket_id", id)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("[saas-mobile-server] hr/tickets/[id]/comments GET error:", error);
      return NextResponse.json({ error: "Failed to fetch comments" }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: data || [] });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets/[id]/comments unexpected GET error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthenticatedUser(request);
    if (auth.response || !auth.user) {
      return auth.response ?? NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!id) return NextResponse.json({ error: "Missing ticket id" }, { status: 400 });

    const body = await request.json();
    const { message, attachment_urls, is_internal } = body;

    if (!message || !message.trim()) {
      return NextResponse.json({ error: "Message cannot be empty" }, { status: 400 });
    }

    const admin = createAdminClient();

    // Verify ticket exists
    const { data: ticket, error: ticketErr } = await admin
      .from("hr_tickets")
      .select("id, is_anonymous, raised_by_user_id")
      .eq("id", id)
      .single();

    if (ticketErr || !ticket) {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }

    const isSubmitter = ticket.raised_by_user_id === auth.user.id;
    const senderName = (ticket.is_anonymous && isSubmitter) ? "Anonymous Employee" : null;

    const { data: newComment, error: insertError } = await admin
      .from("hr_ticket_comments")
      .insert({
        ticket_id: id,
        sender_user_id: auth.user.id,
        message: message.trim(),
        attachment_urls: Array.isArray(attachment_urls) ? attachment_urls : [],
        is_internal: Boolean(is_internal),
        sender_name: senderName,
      })
      .select(`
        *,
        sender:users!sender_user_id(id, full_name, email, user_photo_url)
      `)
      .single();

    if (insertError) {
      console.error("[saas-mobile-server] hr/tickets/[id]/comments POST error:", insertError);
      return NextResponse.json({ error: "Failed to post comment" }, { status: 500 });
    }

    // Update ticket updated_at
    await admin.from("hr_tickets").update({ updated_at: new Date().toISOString() }).eq("id", id);

    return NextResponse.json({ success: true, data: newComment });
  } catch (error) {
    console.error("[saas-mobile-server] hr/tickets/[id]/comments unexpected POST error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
