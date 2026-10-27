// ============================================
// User Service — routes through serverApi
// ============================================

import { serverApi } from '@/lib/serverApi';
import { supabase } from '@/utils/supabase/client';
import { ApiResponse, User, UserRole } from '@/types';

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

export default userService;
