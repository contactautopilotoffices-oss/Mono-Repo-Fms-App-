import { serverApi } from '@/lib/serverApi';

/**
 * Flow Map (lanes view) data + assignment.
 * Server routes are ports of web /api/tickets/flow and /api/tickets/batch-assign.
 */

export interface FlowMst {
  id: string;
  full_name: string | null;
  user_photo_url?: string | null;
  online_status?: 'online' | 'offline' | 'busy' | string | null;
  last_seen_at?: string | null;
  team?: string | null;
  is_checked_in?: boolean;
  is_available?: boolean;
  skill_group_id?: string | null;
  skill_group_name?: string | null;
}

export interface FlowTicket {
  id: string;
  ticket_number?: string | null;
  title: string;
  description?: string | null;
  status: string;
  priority?: string | null;
  skill_group_id?: string | null;
  assigned_to?: string | null;
  assigned_at?: string | null;
  accepted_at?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at?: string | null;
  skill_group?: { id: string; name: string; code: string } | null;
  mst?: FlowMst | null;
}

export interface FlowMstGroup {
  mst: FlowMst;
  tickets: FlowTicket[];
}

export interface FlowStats {
  totalActive: number;
  waitlistCount: number;
  onlineMsts: number;
  checkedInMsts: number;
  resolvedToday: number;
}

export interface FlowData {
  waitlist: FlowTicket[];
  mstGroups: FlowMstGroup[];
  stats: FlowStats;
  date: string;
  propertyName: string;
  viewer: { id: string; role: string; canAssign: boolean };
  timestamp?: string;
}

export interface BatchAssignResult {
  success: boolean;
  updated_count: number;
  failures?: { ticket_id: string; error: string }[];
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today's date (YYYY-MM-DD) in IST, the day the server uses by default. */
export function istToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Query key for the lanes view (kept local: utils/queryKeys is shared with other modules). */
export function flowLanesKey(propertyId: string, date: string) {
  return ['flow-lanes', propertyId, date] as const;
}

/** Pull the server's `{ error }` text out of a "Server error 400: {...}" message. */
export function serverErrorText(message: string | undefined, fallback: string): string {
  const raw = message || '';
  const jsonStart = raw.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart));
      if (parsed?.error) return String(parsed.error);
    } catch {
      // not JSON
    }
  }
  return raw || fallback;
}

export const flowMapService = {
  async fetchFlow(propertyId: string, date: string): Promise<FlowData> {
    const res = await serverApi.get<FlowData>('/api/tickets/flow', { property_id: propertyId, date });
    if (res.error || !res.data) {
      throw new Error(serverErrorText(res.error?.message, 'Could not load the flow map.'));
    }
    const d = res.data;
    return {
      waitlist: d.waitlist ?? [],
      mstGroups: d.mstGroups ?? [],
      stats: d.stats ?? { totalActive: 0, waitlistCount: 0, onlineMsts: 0, checkedInMsts: 0, resolvedToday: 0 },
      date: d.date ?? date,
      propertyName: d.propertyName ?? 'Property',
      viewer: d.viewer ?? { id: '', role: '', canAssign: false },
      timestamp: d.timestamp,
    };
  },

  /** assignedTo null sends the ticket back to the waitlist. */
  async assign(ticketId: string, assignedTo: string | null): Promise<BatchAssignResult> {
    const res = await serverApi.post<BatchAssignResult>('/api/tickets/batch-assign', {
      assignments: [{ ticket_id: ticketId, assigned_to: assignedTo }],
    });
    if (res.error) {
      throw new Error(serverErrorText(res.error.message, 'Failed to save assignment.'));
    }
    const data = res.data ?? { success: false, updated_count: 0 };
    if (!data.updated_count) {
      throw new Error(data.failures?.[0]?.error || 'Failed to save assignment.');
    }
    return data;
  },
};

export default flowMapService;
