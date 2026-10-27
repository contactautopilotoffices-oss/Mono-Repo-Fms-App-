/**
 * Ticket push + in-app notifications, ported from the web app's
 * backend/services/NotificationService.ts (afterTicket* methods) so a change made
 * from mobile notifies the same people with the same text as the same change on web.
 *
 * WhatsApp and email are NOT sent here: the tickets outbox trigger
 * (trg_tickets_outbox → event_outbox) already covers those for every status /
 * assignee change, whichever app made it. Web's send() likewise only writes the
 * notifications row and pushes to push_tokens.
 *
 * All functions swallow errors — a failed notification must never fail the action.
 */
import { createAdminClient } from '@/lib/supabase/admin';
import { sendPushNotification } from '@/lib/notificationService';

// Same link format as web; the mobile app routes any deep link containing /tickets/<id>
const ticketLink = (ticketId: string) => `/tickets/${ticketId}?from=requests`;

async function loadTicket(ticketId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from('tickets')
    .select('id, title, property_id, organization_id, raised_by, assigned_to, properties(name), assignee:users!assigned_to(full_name)')
    .eq('id', ticketId)
    .single();
  return data as any;
}

// Web getRelevantRecipientsWithRoles: property team; tenants only if they raised the ticket
async function teamRecipients(propertyId: string, creatorId: string | null): Promise<string[]> {
  const admin = createAdminClient();
  const { data: members, error } = await admin
    .from('property_memberships')
    .select('user_id, role')
    .eq('property_id', propertyId)
    .in('role', ['mst', 'property_admin', 'security', 'staff', 'tenant']);
  if (error) console.error('[ticketNotifications] recipients query error:', error);
  return (members || [])
    .filter((m: any) => String(m.role).toUpperCase() !== 'TENANT' || String(m.user_id) === creatorId)
    .map((m: any) => String(m.user_id));
}

async function notify(userIds: string[], ticket: any, type: string, title: string, message: string) {
  const unique = Array.from(new Set(userIds));
  if (unique.length === 0) return;
  await sendPushNotification({
    userIds: unique,
    ticketId: ticket.id,
    propertyId: ticket.property_id,
    organizationId: ticket.organization_id,
    type,
    title,
    message,
    deepLink: ticketLink(ticket.id),
  });
}

export async function afterTicketAssigned(ticketId: string, isAutoAssigned = false) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket?.assigned_to) return;
    const assigneeId = String(ticket.assigned_to);
    const assigneeName = ticket.assignee?.full_name || 'a team member';
    const creatorId = ticket.raised_by ? String(ticket.raised_by) : null;

    await notify(
      [assigneeId],
      ticket,
      'TICKET_ASSIGNED',
      'Ticket Assigned to You',
      isAutoAssigned
        ? `A new ticket "${ticket.title}" has been created and auto-assigned to you.`
        : `Ticket "${ticket.title}" has been assigned to you.`,
    );

    const others = (await teamRecipients(ticket.property_id, creatorId)).filter((id) => id !== assigneeId);
    await notify(others, ticket, 'TICKET_ASSIGNED', 'Ticket Assigned', `Ticket "${ticket.title}" has been assigned to ${assigneeName}.`);
  } catch (error) {
    console.error('[ticketNotifications] afterTicketAssigned error:', error);
  }
}

// Manual reassignment: only the new assignee is told
export async function afterTicketReassigned(ticketId: string) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket?.assigned_to) return;
    await notify(
      [String(ticket.assigned_to)],
      ticket,
      'TICKET_ASSIGNED',
      'Ticket Reassigned to You',
      `Ticket "${ticket.title}" has been reassigned to you.`,
    );
  } catch (error) {
    console.error('[ticketNotifications] afterTicketReassigned error:', error);
  }
}

export async function afterTicketWaitlisted(ticketId: string) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket) return;
    const recipients = await teamRecipients(ticket.property_id, ticket.raised_by ? String(ticket.raised_by) : null);
    await notify(
      recipients,
      ticket,
      'TICKET_WAITLISTED',
      'Ticket Waitlisted ⏳',
      `Ticket "${ticket.title}" has been added to the waitlist at ${ticket.properties?.name}.`,
    );
  } catch (error) {
    console.error('[ticketNotifications] afterTicketWaitlisted error:', error);
  }
}

export async function afterTicketCompleted(ticketId: string) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket) return;
    const recipients = await teamRecipients(ticket.property_id, ticket.raised_by ? String(ticket.raised_by) : null);
    await notify(recipients, ticket, 'TICKET_COMPLETED', 'Ticket Completed ✅', `Ticket "${ticket.title}" has been marked as completed.`);
  } catch (error) {
    console.error('[ticketNotifications] afterTicketCompleted error:', error);
  }
}

// MST completed a tenant ticket: ask the tenant who raised it to validate
export async function afterTicketPendingValidation(ticketId: string) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket?.raised_by) return;
    const admin = createAdminClient();
    const { data: creatorMembership } = await admin
      .from('property_memberships')
      .select('role')
      .eq('property_id', ticket.property_id)
      .eq('user_id', ticket.raised_by)
      .maybeSingle();
    if (creatorMembership?.role?.toUpperCase() !== 'TENANT') return;
    await notify(
      [String(ticket.raised_by)],
      ticket,
      'TICKET_PENDING_VALIDATION',
      'Request Completed — Your Approval Needed',
      `Your request "${ticket.title}" has been resolved. Please review and confirm.`,
    );
  } catch (error) {
    console.error('[ticketNotifications] afterTicketPendingValidation error:', error);
  }
}

// Tenant approved or rejected: tell property admins and the assignee
export async function afterTicketValidated(ticketId: string, approved: boolean) {
  try {
    const ticket = await loadTicket(ticketId);
    if (!ticket) return;
    const admin = createAdminClient();
    const { data: team } = await admin.from('property_memberships').select('user_id, role').eq('property_id', ticket.property_id);
    const recipients = (team || [])
      .filter((t: any) => t.role?.toLowerCase() === 'property_admin')
      .map((t: any) => String(t.user_id));
    if (ticket.assigned_to) recipients.push(String(ticket.assigned_to));

    await notify(
      recipients,
      ticket,
      approved ? 'TICKET_VALIDATED' : 'TICKET_REJECTED',
      approved ? 'Ticket Validated by Client' : 'Ticket Rejected by Client',
      approved
        ? `Ticket "${ticket.title}" has been approved and marked as resolved by the client.`
        : `Ticket "${ticket.title}" was rejected by the client and has been reopened.`,
    );
  } catch (error) {
    console.error('[ticketNotifications] afterTicketValidated error:', error);
  }
}

/**
 * Same dispatch rules as the end of web PATCH /api/tickets/[id]:
 * call after any ticket write with the updates that were applied.
 */
export function notifyAfterTicketUpdate(
  ticketId: string,
  updates: { assigned_to?: string | null; status?: string },
  validation?: { approved: boolean },
) {
  const jobs: Promise<void>[] = [];
  if (updates.assigned_to) jobs.push(afterTicketAssigned(ticketId));
  if (updates.status === 'waitlist') jobs.push(afterTicketWaitlisted(ticketId));
  if (updates.status === 'pending_validation') jobs.push(afterTicketPendingValidation(ticketId));
  if (updates.status === 'closed' || updates.status === 'resolved') jobs.push(afterTicketCompleted(ticketId));
  if (validation) jobs.push(afterTicketValidated(ticketId, validation.approved));
  return Promise.all(jobs).then(() => undefined);
}
