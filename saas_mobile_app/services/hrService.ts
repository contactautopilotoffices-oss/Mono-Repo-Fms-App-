import { serverApi } from '@/lib/serverApi';

export interface HRCategory {
  id: string;
  category_name: string;
  sub_category_name?: string;
  ticket_type: string;
  l1_sla_days?: number;
  is_confidential?: boolean;
  is_anonymous?: boolean;
}

export interface HRComment {
  id: string;
  ticket_id: string;
  message: string;
  created_at: string;
  sender_user_id?: string;
  sender_name?: string;
  sender?: {
    id: string;
    full_name: string;
    email?: string;
    user_photo_url?: string;
  };
}

export interface HRTicket {
  id: string;
  ticket_number: string;
  ticket_type: string;
  category_id?: string;
  category?: {
    id: string;
    category_name: string;
    sub_category_name?: string;
  };
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'escalated' | 'resolved' | 'closed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  sla_due_at?: string;
  is_confidential?: boolean;
  is_anonymous?: boolean;
  created_at: string;
  updated_at?: string;
  resolved_at?: string;
  resolution_note?: string;
  raised_by_user_id?: string;
  raised_by?: {
    id?: string;
    full_name: string;
    email?: string;
    user_photo_url?: string;
  };
  assigned_to?: {
    id?: string;
    full_name: string;
    email?: string;
    user_photo_url?: string;
  };
  comments?: HRComment[];
  employee_snapshot?: {
    name?: string;
    code?: string;
    department?: string;
    designation?: string;
    location?: string;
    manager_name?: string;
  };
}

export interface HREmployee {
  id: string;
  user_id: string;
  employee_code: string;
  full_name: string;
  email: string;
  phone: string;
  photo_url?: string;
  department: string;
  designation: string;
  location: string;
  reporting_manager_name?: string;
}

export interface CreateHRTicketPayload {
  category_id?: string;
  ticket_type?: 'grievance' | 'hr_query' | 'confidential_feedback' | 'anonymous_feedback';
  subject: string;
  description: string;
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  is_confidential?: boolean;
  is_anonymous?: boolean;
  attachment_urls?: string[];
}

export const hrService = {
  async getCategories(): Promise<HRCategory[]> {
    const res = await serverApi.get<HRCategory[]>('/api/hr/categories');
    return res.data || [];
  },

  async getTickets(params?: {
    scope?: 'all' | 'my_raised' | 'assigned_to_me';
    status?: string;
    priority?: string;
    q?: string;
  }): Promise<{ tickets: HRTicket[]; isHrAdmin: boolean }> {
    const queryParts: string[] = [];
    if (params?.scope) queryParts.push(`scope=${encodeURIComponent(params.scope)}`);
    if (params?.status) queryParts.push(`status=${encodeURIComponent(params.status)}`);
    if (params?.priority) queryParts.push(`priority=${encodeURIComponent(params.priority)}`);
    if (params?.q) queryParts.push(`q=${encodeURIComponent(params.q)}`);

    const queryStr = queryParts.length ? `?${queryParts.join('&')}` : '';
    const raw = (await serverApi.request(`/api/hr/tickets${queryStr}`, 'GET')) as {
      success?: boolean;
      data?: HRTicket[];
      is_hr_admin?: boolean;
    };
    return {
      tickets: raw?.data || [],
      isHrAdmin: Boolean(raw?.is_hr_admin),
    };
  },

  async getTicket(id: string): Promise<{ ticket: HRTicket; canUpdate: boolean }> {
    const raw = (await serverApi.request(`/api/hr/tickets/${id}`, 'GET')) as {
      success?: boolean;
      data: HRTicket;
      can_update?: boolean;
    };
    return {
      ticket: raw?.data,
      canUpdate: Boolean(raw?.can_update),
    };
  },

  async createTicket(payload: CreateHRTicketPayload): Promise<HRTicket> {
    const res = await serverApi.post<HRTicket>('/api/hr/tickets', payload);
    if (!res.data) throw new Error(res.error?.message || 'Failed to create HR ticket');
    return res.data;
  },

  async updateTicket(
    id: string,
    updates: {
      status?: 'open' | 'in_progress' | 'escalated' | 'resolved' | 'closed';
      priority?: 'low' | 'medium' | 'high' | 'urgent';
      resolution_note?: string;
      assigned_to_user_id?: string;
    }
  ): Promise<HRTicket> {
    const res = await serverApi.patch<HRTicket>(`/api/hr/tickets/${id}`, updates);
    if (!res.data) throw new Error(res.error?.message || 'Failed to update ticket');
    return res.data;
  },

  async getComments(ticketId: string): Promise<HRComment[]> {
    const res = await serverApi.get<HRComment[]>(`/api/hr/tickets/${ticketId}/comments`);
    return res.data || [];
  },

  async addComment(ticketId: string, message: string): Promise<HRComment> {
    const res = await serverApi.post<HRComment>(`/api/hr/tickets/${ticketId}/comments`, { message });
    if (!res.data) throw new Error(res.error?.message || 'Failed to add comment');
    return res.data;
  },

  async getEmployees(search?: string, department?: string): Promise<HREmployee[]> {
    const queryParts: string[] = [];
    if (search) queryParts.push(`q=${encodeURIComponent(search)}`);
    if (department && department !== 'all') queryParts.push(`department=${encodeURIComponent(department)}`);

    const queryStr = queryParts.length ? `?${queryParts.join('&')}` : '';
    const res = await serverApi.get<HREmployee[]>(`/api/hr/employees${queryStr}`);
    return res.data || [];
  },
};
