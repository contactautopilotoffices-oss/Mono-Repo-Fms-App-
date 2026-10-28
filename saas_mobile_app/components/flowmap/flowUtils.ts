import type { FlowMstGroup, FlowTicket } from '@/services/flowMapService';

/**
 * Shared Flow Map (lanes view) helpers. Buckets, team lanes and load states follow
 * web components/ops/TicketFlowMap.tsx, MstGroup.tsx and TicketNode.tsx.
 */

export type Zone = 'A' | 'W' | 'C';

/** Web's three department lanes, plus a catch-all so no MST is hidden. */
export const TEAM_CONFIG: { id: string; label: string; color: string }[] = [
  { id: 'technical', label: 'Technical', color: '#2997FF' },
  { id: 'plumbing', label: 'Plumbing', color: '#34C759' },
  { id: 'housekeeping', label: 'Housekeeping', color: '#FF3B30' },
  { id: 'other', label: 'Other Teams', color: '#94A3B8' },
];

/** Which lane an MST belongs to (web: technical|empty, plumbing|vendor, housekeeping|soft_services). */
export function teamLaneOf(team: string | null | undefined): string {
  const t = (team || '').toLowerCase();
  if (!t || t === 'technical') return 'technical';
  if (t === 'plumbing' || t === 'vendor') return 'plumbing';
  if (t === 'housekeeping' || t === 'soft_services') return 'housekeeping';
  return 'other';
}

/** A = assigned/in_progress, W = waitlist (and open, the other waitlist-lane status), C = done. */
export function zoneOf(status: string | null | undefined): Zone | null {
  const s = (status || '').toLowerCase();
  if (s === 'assigned' || s === 'in_progress') return 'A';
  if (s === 'waitlist' || s === 'open') return 'W';
  if (s === 'completed' || s === 'resolved' || s === 'closed') return 'C';
  return null;
}

export function countZones(tickets: FlowTicket[]): Record<Zone, number> {
  const counts: Record<Zone, number> = { A: 0, W: 0, C: 0 };
  tickets.forEach((t) => {
    const z = zoneOf(t.status);
    if (z) counts[z] += 1;
  });
  return counts;
}

export const ZONE_COLORS: Record<Zone, { bg: string; text: string }> = {
  A: { bg: '#fbbf24', text: '#000000' },
  W: { bg: '#ef4444', text: '#ffffff' },
  C: { bg: '#10b981', text: '#ffffff' },
};

/** Web MstGroup load indicator (PRD 4.4). */
export function loadStateOf(ticketCount: number): { label: string; color: string } {
  if (ticketCount === 0) return { label: 'Idle', color: '#94A3B8' };
  if (ticketCount <= 2) return { label: 'Available', color: '#34C759' };
  if (ticketCount <= 4) return { label: 'Busy', color: '#FF9F0A' };
  return { label: 'Overloaded', color: '#FF3B30' };
}

/** Web TicketNode: last 4 characters of the ticket number (or id). */
export function shortTicketId(ticket: Pick<FlowTicket, 'id' | 'ticket_number'>): string {
  const raw = String(ticket.ticket_number || ticket.id || '');
  return raw.replace('T-', '').slice(-4).toUpperCase();
}

export function initialsOf(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Pending...';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Pending...';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

/** "1h 20m" between two timestamps, or null. */
export function durationBetween(from: string | null | undefined, to: string | null | undefined): string | null {
  if (!from || !to) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Apply optimistic moves (ticketId → mstId | null) to the server groups, like web's
 * pendingAssignments: unassigned tickets go to the waitlist, assigned ones to the
 * MST's group as 'assigned'.
 */
export function applyPendingAssignments(
  waitlist: FlowTicket[],
  mstGroups: FlowMstGroup[],
  pending: Record<string, string | null>
): { waitlist: FlowTicket[]; mstGroups: FlowMstGroup[] } {
  const entries = Object.entries(pending);
  if (entries.length === 0) return { waitlist, mstGroups };

  const all = [...waitlist, ...mstGroups.flatMap((g) => g.tickets)];
  let nextWaitlist = [...waitlist];
  const nextGroups = mstGroups.map((g) => ({ ...g, tickets: [...g.tickets] }));

  entries.forEach(([ticketId, mstId]) => {
    const ticket = all.find((t) => t.id === ticketId);
    if (!ticket) return;
    nextWaitlist = nextWaitlist.filter((t) => t.id !== ticketId);
    nextGroups.forEach((g) => {
      g.tickets = g.tickets.filter((t) => t.id !== ticketId);
    });
    if (mstId === null) {
      nextWaitlist.push({ ...ticket, status: 'open', assigned_to: null });
    } else {
      const group = nextGroups.find((g) => g.mst.id === mstId);
      if (group) group.tickets.push({ ...ticket, status: 'assigned', assigned_to: mstId, mst: group.mst });
    }
  });

  return { waitlist: nextWaitlist, mstGroups: nextGroups };
}
