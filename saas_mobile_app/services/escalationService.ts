/**
 * Escalation Service
 *
 * Handles escalation_hierarchies and escalation_levels CRUD.
 * DB schema (saas_one):
 *   escalation_hierarchies: id, organization_id, property_id, name, description, is_active, is_default,
 *                           trigger_after_minutes, created_by
 *   escalation_levels: id, hierarchy_id, level_number, employee_id, escalation_time_minutes, notification_channels
 *
 * All reads go through the property-scoped mobile server route (/api/escalation),
 * which joins each level's employee like the web hierarchies GET.
 */

import { serverApi } from '@/lib/serverApi';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface EscalationLevel {
  id?: string;
  hierarchy_id?: string;
  level_number?: number;
  level?: number;
  employee_id?: string | null;
  escalation_time_minutes: number;
  response_time_minutes?: number;
  notification_channels?: string[];
  role?: string;
  user_id?: string;
  user_name?: string;
  employee?: { id: string; full_name: string; email: string; phone?: string; role?: string } | null;
}

/** Channels the web builder offers per level. */
export const NOTIFICATION_CHANNELS = ['push', 'email'] as const;
export const DEFAULT_NOTIFICATION_CHANNELS: string[] = ['push', 'email'];

export interface EscalationEmployee {
  id: string;
  full_name: string;
  email: string;
  phone?: string;
  membership_role?: string | null;
  property_id?: string | null;
  department?: string | null;
}

export interface EscalationLevelInput {
  employee_id?: string | null;
  escalation_time_minutes: number;
  notification_channels?: string[];
}

export interface EscalationHierarchy {
  id: string;
  organization_id?: string | null;
  property_id?: string | null;
  name: string;
  description?: string | null;
  is_active?: boolean;
  is_default?: boolean;
  trigger_after_minutes?: number | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  levels?: EscalationLevel[];
}

// ---------------------------------------------------------------------------
// Fetch all hierarchies for a property (with levels)
// ---------------------------------------------------------------------------

export async function fetchEscalationHierarchies(
  propertyId: string,
  _organizationId?: string | null
): Promise<{ hierarchies?: EscalationHierarchy[]; users?: EscalationEmployee[]; canManage?: boolean; error?: string }> {
  try {
    // Scoped server route: hierarchies + levels + level employee, the employee pool
    // (web /api/escalation/employees rules) and the server's manage permission.
    const { data, error } = await serverApi.get<{
      hierarchies?: EscalationHierarchy[];
      users?: EscalationEmployee[];
      canManage?: boolean;
    }>('/api/escalation', { propertyId, includeUsers: 'true' });

    if (error) throw new Error(routeErrorMessage(error));

    const hierarchies = (data?.hierarchies ?? []).map((h) => ({
      ...h,
      levels: (h.levels ?? []).slice().sort((a, b) => (a.level_number ?? 0) - (b.level_number ?? 0)),
    }));
    return { hierarchies, users: data?.users ?? [], canManage: !!data?.canManage };
  } catch (err: any) {
    console.error('[escalationService] fetchEscalationHierarchies:', err);
    return { error: err.message };
  }
}

// ---------------------------------------------------------------------------
// Employee pool (web /api/escalation/employees rules)
// ---------------------------------------------------------------------------

export async function fetchEscalationEmployees(
  propertyId: string
): Promise<{ employees?: EscalationEmployee[]; error?: string }> {
  try {
    const { data, error } = await serverApi.get<{ employees?: EscalationEmployee[] }>('/api/escalation/employees', { propertyId });
    if (error) throw new Error(routeErrorMessage(error));
    return { employees: data?.employees ?? [] };
  } catch (err: any) {
    console.error('[escalationService] fetchEscalationEmployees:', err);
    return { error: err.message };
  }
}

/** Keep a level's channels exactly as stored; only fall back to the web default when none were ever set. */
function levelChannels(l: EscalationLevelInput): string[] {
  return Array.isArray(l.notification_channels) ? l.notification_channels : DEFAULT_NOTIFICATION_CHANNELS;
}

// serverApi surfaces non-2xx responses as "Server error <status>: <body>"; pull out the route's `error` text.
function routeErrorMessage(error: { message: string }): string {
  const match = /^Server error \d+: ([\s\S]*)$/.exec(error.message);
  if (match) {
    try {
      const body = JSON.parse(match[1]);
      if (body?.error) return String(body.error);
    } catch {
      // body was not JSON; fall through to the raw message
    }
  }
  return error.message;
}

// ---------------------------------------------------------------------------
// Create hierarchy + levels
// ---------------------------------------------------------------------------

export async function createEscalationHierarchy(payload: {
  propertyId: string;
  organizationId: string;
  name: string;
  description?: string | null;
  trigger_after_minutes?: number;
  is_default?: boolean;
  levels: EscalationLevelInput[];
}): Promise<{ hierarchy?: EscalationHierarchy; error?: string }> {
  try {
    const { data, error } = await serverApi.post<{ hierarchy?: EscalationHierarchy }>('/api/escalation', {
      propertyId: payload.propertyId,
      organizationId: payload.organizationId || undefined,
      name: payload.name,
      description: payload.description ?? null,
      trigger_after_minutes: payload.trigger_after_minutes ?? 30,
      is_default: payload.is_default ?? false,
      levels: payload.levels.map((l, idx) => ({
        level_number: idx + 1,
        employee_id: l.employee_id ?? null,
        escalation_time_minutes: l.escalation_time_minutes,
        notification_channels: levelChannels(l),
      })),
    });

    if (error) throw new Error(routeErrorMessage(error));
    if (!data?.hierarchy) throw new Error('Failed to create hierarchy');

    const hierarchy = data.hierarchy;
    const levels = (hierarchy.levels ?? []).slice().sort((a, b) => (a.level_number ?? 0) - (b.level_number ?? 0));
    return { hierarchy: { ...hierarchy, levels } };
  } catch (err: any) {
    console.error('[escalationService] createEscalationHierarchy:', err);
    return { error: err.message };
  }
}

// ---------------------------------------------------------------------------
// Update hierarchy + levels
// ---------------------------------------------------------------------------

export async function updateEscalationHierarchy(payload: {
  hierarchyId: string;
  propertyId: string;
  name: string;
  description?: string | null;
  trigger_after_minutes?: number;
  is_default?: boolean;
  levels: EscalationLevelInput[];
}): Promise<{ error?: string }> {
  try {
    const { error } = await serverApi.patch(`/api/escalation/${payload.hierarchyId}`, {
      name: payload.name,
      description: payload.description ?? null,
      ...(payload.trigger_after_minutes !== undefined ? { trigger_after_minutes: payload.trigger_after_minutes } : {}),
      ...(payload.is_default !== undefined ? { is_default: payload.is_default } : {}),
      levels: payload.levels.map((l, idx) => ({
        level_number: idx + 1,
        employee_id: l.employee_id ?? null,
        escalation_time_minutes: l.escalation_time_minutes,
        notification_channels: levelChannels(l),
      })),
    });

    if (error) throw new Error(routeErrorMessage(error));
    return {};
  } catch (err: any) {
    console.error('[escalationService] updateEscalationHierarchy:', err);
    return { error: err.message };
  }
}

// ---------------------------------------------------------------------------
// Delete hierarchy (cascades to levels)
// ---------------------------------------------------------------------------

export async function deleteEscalationHierarchy(
  hierarchyId: string,
  _propertyId: string
): Promise<{ error?: string }> {
  try {
    // The route resolves the hierarchy's property itself and checks permission on it.
    const { error } = await serverApi.delete(`/api/escalation/${hierarchyId}`);

    if (error) throw new Error(routeErrorMessage(error));
    return {};
  } catch (err: any) {
    console.error('[escalationService] deleteEscalationHierarchy:', err);
    return { error: err.message };
  }
}
