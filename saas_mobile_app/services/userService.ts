// ============================================
// User Service — routes through serverApi
// ============================================

import { serverApi } from '@/lib/serverApi';
import { supabase } from '@/utils/supabase/client';
import { ApiResponse, User, UserRole } from '@/types';
import type { ApprovalStatus } from '@/types/membership';

export interface CreateUserData {
  email: string;
  fullName: string;
  role: UserRole;
  organizationId?: string;
  propertyId?: string;
  phone?: string;
}

export interface UpdateUserData {
  fullName?: string;
  role?: UserRole;
  organizationId?: string;
  propertyId?: string;
  phone?: string;
  isActive?: boolean;
}

export interface UserFilters {
  organizationId?: string;
  propertyId?: string;
  role?: UserRole | UserRole[];
  isActive?: boolean;
  search?: string;
}

export const userService = {
  // Get all users
  async getUsers(filters?: UserFilters): Promise<ApiResponse<User[]>> {
    try {
      const queryFilters: any[] = [];
      if (filters?.organizationId) queryFilters.push({ op: 'eq', column: 'organization_id', value: filters.organizationId });
      if (filters?.propertyId) queryFilters.push({ op: 'eq', column: 'property_id', value: filters.propertyId });
      if (filters?.isActive !== undefined) queryFilters.push({ op: 'eq', column: 'is_active', value: filters.isActive });
      if (filters?.search) {
        const s = `%${filters.search}%`;
        queryFilters.push({ op: 'or', expression: `full_name.ilike.${s},email.ilike.${s}` });
      }
      if (filters?.role) {
        if (Array.isArray(filters.role)) {
          queryFilters.push({ op: 'in', column: 'role', values: filters.role });
        } else {
          queryFilters.push({ op: 'eq', column: 'role', value: filters.role });
        }
      }

      const res = await serverApi.query<User[]>({
        table: 'users',
        action: 'select',
        select: '*',
        filters: queryFilters,
      });
      if (res.error) throw new Error(res.error.message ?? 'Failed to fetch users');
      return { data: res.data ?? [], error: null, status: 200 };
    } catch (error) {
      return { data: null, error: error as Error, status: 500 };
    }
  },

  // Get single user
  async getUser(id: string): Promise<ApiResponse<User>> {
    try {
      const res = await serverApi.query<User>({
        table: 'users',
        action: 'select',
        select: '*',
        filters: [{ op: 'eq', column: 'id', value: id }],
        single: true,
      });
      if (res.error) throw new Error(res.error.message ?? 'Failed to fetch user');
      return { data: res.data ?? null, error: null, status: 200 };
    } catch (error) {
      return { data: null, error: error as Error, status: 500 };
    }
  },

  // Get user statistics
  async getUserStats(organizationId?: string): Promise<ApiResponse<any>> {
    try {
      const res = await serverApi.query<any[]>({
        table: 'users',
        action: 'select',
        select: '*, property_memberships!property_memberships_user_id_fkey(role, is_active)',
      });
      if (res.error) throw new Error(res.error?.message ?? 'Failed to fetch stats');
      const rows = res.data ?? [];
      return {
        data: { total: rows.length, byRole: {}, active: 0, inactive: 0 },
        error: null,
        status: 200,
      };
    } catch (error) {
      return { data: null, error: error as Error, status: 500 };
    }
  },

  // Invite user by email
  async inviteUser(email: string, role: UserRole, organizationId?: string, propertyId?: string): Promise<ApiResponse<void>> {
    try {
      const { error } = await supabase.functions.invoke('invite-user', {
        body: { email, role, organizationId, propertyId },
      });
      return { data: undefined, error, status: error ? 400 : 200 };
    } catch (error) {
      return { data: null, error: error as Error, status: 500 };
    }
  },
};

// ─── Property user directory (Users screen) ─────────────────────────────────
// All writes go through mobile-server routes that mirror the web user-management APIs.

export interface DirectoryUser {
  id: string;
  full_name: string;
  email: string;
  user_photo_url?: string | null;
  phone?: string | null;
  propertyRole?: string;
  orgRole?: string;
  designation?: string | null;
  propertyId?: string;
  organizationId?: string;
  is_active: boolean;
  joined_at?: string;
  is_approved?: boolean;
  approval_status?: string | null;
  rejection_reason?: string | null;
}

export interface UserActionResult {
  success: boolean;
  message?: string;
  error?: string;
  status?: number;
}

/** serverApi errors read "Server error <status>: <json body>"; surface the route's own message. */
function readServerError(message: string): { message: string; status?: number } {
  const statusMatch = message.match(/Server error (\d{3})/);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;
  const jsonStart = message.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart));
      if (parsed?.error) return { message: parsed.error, status };
    } catch { /* keep raw */ }
  }
  return { message, status };
}

export function isPendingApproval(user: Pick<DirectoryUser, "is_active" | "approval_status">): boolean {
  return !user.is_active && (user.approval_status === "pending" || user.approval_status === "pending_approval");
}

/** Web GET /api/users/list?propertyId= — active + pending members; managers only. */
export async function fetchPropertyDirectory(propertyId: string): Promise<{ users: DirectoryUser[]; error?: string; status?: number }> {
  const res = await serverApi.get<{ users?: DirectoryUser[] }>("/api/users/list", { propertyId });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { users: [], error: message, status };
  }
  const users = (res.data?.users ?? []).filter((u) => !!u?.id);
  return { users };
}

/** Web POST /api/users/remove-membership (soft remove + audit log). */
export async function removePropertyMember(userId: string, propertyId: string): Promise<UserActionResult> {
  const res = await serverApi.post<{ success?: boolean; message?: string }>("/api/users/remove-membership", { userId, propertyId });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  return { success: true, message: res.data?.message };
}

/** Deactivate a property membership (soft, audited). Activation goes through approval on web. */
export async function deactivatePropertyMember(userId: string, propertyId: string): Promise<UserActionResult> {
  const res = await serverApi.patch<{ success?: boolean }>("/api/property-memberships", { userId, propertyId, is_active: false });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  return { success: true };
}

/** Add an existing user to the property (POST /api/members/add). 404 = no account for that email. */
export async function addExistingMember(params: {
  email: string;
  propertyId: string;
  organizationId: string;
  role: string;
}): Promise<UserActionResult> {
  const res = await serverApi.post<{ success?: boolean; message?: string; error?: string }>("/api/members/add", {
    email: params.email.toLowerCase().trim(),
    property_id: params.propertyId,
    organization_id: params.organizationId,
    role: params.role,
  });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  if (res.data && res.data.success === false) {
    return { success: false, error: res.data.error || "Failed to add member" };
  }
  return { success: true, message: res.data?.message };
}

/** Web POST /api/users/invite — email invitation to the organization (role member). */
export async function inviteOrganizationMember(email: string, organizationId: string): Promise<UserActionResult> {
  const res = await serverApi.post<{ success?: boolean; message?: string }>("/api/users/invite", {
    email: email.toLowerCase().trim(),
    organization_id: organizationId,
    role: "member",
  });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  return { success: true, message: res.data?.message };
}

// ─── Registration approval (web /api/users/approve + /waiting-approval) ─────

/** Caller's own approval state (GET /api/users/approval-status). Null when it could not be read. */
export async function fetchApprovalStatus(): Promise<ApprovalStatus | null> {
  const res = await serverApi.get<ApprovalStatus>("/api/users/approval-status");
  if (res.error || !res.data) return null;
  return res.data;
}

/**
 * Web UserDirectory approve-button rule (server re-checks): master admin, an active organization
 * user approver (org_super_admin, ops_super_admin, admin, owner, bd_super_admin), or the
 * property_admin of the property being managed.
 */
export function canApproveRegistrations(params: {
  isMasterAdmin?: boolean;
  orgRole?: string | null;
  propertyRole?: string | null;
}): boolean {
  if (params.isMasterAdmin) return true;
  if (params.orgRole && ["org_super_admin", "ops_super_admin", "admin", "owner", "bd_super_admin"].includes(params.orgRole)) return true;
  return params.propertyRole === "property_admin";
}

/** Web POST /api/users/approve { action: 'approve' } scoped to the property (and its organization). */
export async function approveRegistration(params: {
  userId: string;
  propertyId?: string;
  organizationId?: string | null;
}): Promise<UserActionResult & { approvedBy?: string; approvedAt?: string }> {
  const res = await serverApi.post<{ success?: boolean; message?: string; approvedBy?: string; approvedAt?: string }>("/api/users/approve", {
    userId: params.userId,
    action: "approve",
    organizationId: params.organizationId || undefined,
    propertyId: params.propertyId,
  });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  return { success: true, message: res.data?.message, approvedBy: res.data?.approvedBy, approvedAt: res.data?.approvedAt };
}

/** Web POST /api/users/approve { action: 'reject', reason }. Server defaults an empty reason. */
export async function rejectRegistration(params: {
  userId: string;
  propertyId?: string;
  organizationId?: string | null;
  reason?: string;
}): Promise<UserActionResult> {
  const res = await serverApi.post<{ success?: boolean; message?: string }>("/api/users/approve", {
    userId: params.userId,
    action: "reject",
    organizationId: params.organizationId || undefined,
    reason: params.reason?.trim() || undefined,
    propertyId: params.propertyId,
  });
  if (res.error) {
    const { message, status } = readServerError(res.error.message);
    return { success: false, error: message, status };
  }
  return { success: true, message: res.data?.message };
}

export default userService;
