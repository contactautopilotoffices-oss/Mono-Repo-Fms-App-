/**
 * Petty Cash Service — Client API for Wallet & Expense Claims
 */
import { serverApi } from '@/lib/serverApi';
import * as FileSystem from 'expo-file-system/legacy';
import { getSupabaseToken } from '@/utils/supabase/mobile-auth';

export const PC_STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  draft: { label: 'Draft', color: '#6B7280', bg: 'rgba(107, 114, 128, 0.15)' },
  submitted: { label: 'Pending Allocation', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)' },
  pending_approval: { label: 'Pending Approval', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)' },
  approved: { label: 'Approved (Ready to Disburse)', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.15)' },
  rejected: { label: 'Rejected', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.15)' },
  sent_back: { label: 'Sent Back', color: '#F97316', bg: 'rgba(249, 115, 22, 0.15)' },
  paid: { label: 'Paid / Disbursed', color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)' },
  settlement_submitted: { label: 'Settlement Submitted', color: '#0EA5E9', bg: 'rgba(14, 165, 233, 0.15)' },
  closed: { label: 'Closed & Settled', color: '#059669', bg: 'rgba(5, 150, 105, 0.15)' },
  cancelled: { label: 'Cancelled', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.15)' },
};

export const PC_CATEGORIES = [
  'Travel',
  'Food & Beverages',
  'Office Supplies',
  'Repairs & Maintenance',
  'Housekeeping',
  'Fuel',
  'Courier',
  'Printing & Stationery',
  'Utilities',
  'Miscellaneous',
];

export const PC_PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Company Card', 'Other'];
export const PC_DEPARTMENTS = ['Operations', 'Admin', 'Projects', 'HR', 'IT', 'Finance', 'Sales', 'Security'];

export interface PettyCashRequest {
  id: string;
  request_no: string;
  organization_id: string;
  property_id: string;
  requester_id: string;
  request_type: string;
  department?: string | null;
  category?: string | null;
  amount_requested: number;
  purpose: string;
  payment_mode?: string | null;
  expected_date?: string | null;
  vendor_name?: string | null;
  recipient_name?: string | null;
  recipient_phone?: string | null;
  assigned_allocator_id?: string | null;
  allocated_amount?: number | null;
  assigned_approver_id?: string | null;
  status: string;
  approved_amount?: number | null;
  approved_at?: string | null;
  approval_remarks?: string | null;
  paid_amount?: number | null;
  paid_mode?: string | null;
  payment_ref?: string | null;
  paid_at?: string | null;
  actual_spent?: number | null;
  amount_returned?: number | null;
  settlement_remarks?: string | null;
  settled_at?: string | null;
  closed_at?: string | null;
  created_at: string;
  requester?: { id: string; full_name?: string; email?: string } | null;
  assigned_allocator?: { id: string; full_name?: string; email?: string } | null;
  assigned_approver?: { id: string; full_name?: string; email?: string } | null;
  property?: { id: string; name?: string; code?: string } | null;
}

export interface PettyCashExpense {
  id: string;
  request_id: string;
  organization_id: string;
  property_id: string;
  expense_date: string;
  amount: number;
  vendor: string;
  category: string;
  payment_mode: string;
  payment_ref?: string | null;
  remarks?: string | null;
  review_status?: string | null;
  created_at: string;
  documents?: PettyCashDocument[];
  request?: { id: string; request_no: string };
  property?: { id: string; name: string };
}

export interface PettyCashDocument {
  id: string;
  request_id: string;
  expense_id?: string | null;
  upload_id?: string | null;
  file_name?: string | null;
  file_type?: string | null;
  file_url?: string | null;
  created_at?: string;
}

export interface PettyCashActivity {
  id: string;
  action: string;
  from_status?: string | null;
  to_status?: string | null;
  remark?: string | null;
  created_at: string;
  actor?: { id: string; full_name?: string } | null;
}

export interface PettyCashWallet {
  received: number;
  spent: number;
  returned: number;
  balance: number;
  total_disbursed?: number;
  total_accounted?: number;
  unaccounted?: number;
  open_advances_count?: number;
}

export interface PettyCashDetailResponse {
  request: PettyCashRequest;
  documents: PettyCashDocument[];
  activity: PettyCashActivity[];
  expenses: PettyCashExpense[];
  balance: number;
  wallet: PettyCashWallet;
  reconciliation?: any;
}

export function formatINR(val: number | null | undefined): string {
  const n = Number(val || 0);
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

class PettyCashService {
  /**
   * Fetch current user's wallet metrics and balances
   */
  async getWallet(orgId?: string): Promise<{ wallet: PettyCashWallet }> {
    const qs = orgId ? `?org_id=${encodeURIComponent(orgId)}` : '';
    const res = await serverApi.get<{ wallet: PettyCashWallet }>(`/api/petty-cash/wallet${qs}`);
    if (res.error) throw new Error(res.error.message || 'Failed to load wallet');
    return res.data || { wallet: { received: 0, spent: 0, returned: 0, balance: 0 } };
  }

  /**
   * List requests by tab (my, allocations, approvals, disbursements, all)
   */
  async getRequests(
    tab: 'my' | 'allocations' | 'approvals' | 'disbursements' | 'all' = 'my',
    options?: { propertyId?: string; status?: string; search?: string; page?: number; orgId?: string }
  ): Promise<{ requests: PettyCashRequest[]; pagination: { total: number; total_pages: number } }> {
    const params = new URLSearchParams();
    if (tab !== 'my') params.set('tab', tab);
    if (options?.propertyId) params.set('property_id', options.propertyId);
    if (options?.status) params.set('status', options.status);
    if (options?.search) params.set('search', options.search);
    if (options?.page) params.set('page', String(options.page));
    if (options?.orgId) params.set('org_id', options.orgId);

    const query = params.toString() ? `?${params.toString()}` : '';
    const res = await serverApi.get<{
      requests: PettyCashRequest[];
      pagination: { total: number; total_pages: number };
    }>(`/api/petty-cash${query}`);

    if (res.error) throw new Error(res.error.message || 'Failed to load requests');
    return res.data || { requests: [], pagination: { total: 0, total_pages: 1 } };
  }

  /**
   * Get single request details
   */
  async getRequest(id: string, orgId?: string): Promise<PettyCashDetailResponse> {
    const qs = orgId ? `?org_id=${encodeURIComponent(orgId)}` : '';
    const res = await serverApi.get<PettyCashDetailResponse>(`/api/petty-cash/${id}${qs}`);
    if (res.error) throw new Error(res.error.message || 'Failed to load request details');
    if (!res.data) throw new Error('No data returned');
    return res.data;
  }

  /**
   * Create a new cash advance / reimbursement claim
   */
  async createRequest(payload: {
    property_id: string;
    amount_requested: number;
    purpose: string;
    category?: string;
    department?: string;
    payment_mode?: string;
    recipient_name?: string;
    recipient_phone?: string;
    expected_date?: string;
    organization_id?: string;
    documents?: { upload_id?: string; file_name?: string; file_url?: string }[];
  }): Promise<{ request: PettyCashRequest }> {
    const res = await serverApi.post<{ request: PettyCashRequest }>('/api/petty-cash', payload);
    if (res.error) throw new Error(res.error.message || 'Failed to create request');
    return res.data!;
  }

  /**
   * Apply lifecycle action (allocate, approve, pay, submit settlement, reject)
   */
  async applyAction(
    id: string,
    action: string,
    body: Record<string, unknown> = {}
  ): Promise<{ request: PettyCashRequest }> {
    const res = await serverApi.patch<{ request: PettyCashRequest }>(`/api/petty-cash/${id}`, {
      action,
      ...body,
    });
    if (res.error) throw new Error(res.error.message || 'Failed to apply action');
    return res.data!;
  }

  /**
   * Record expense against a request
   */
  async recordExpense(
    requestId: string,
    body: {
      amount: number;
      vendor: string;
      category: string;
      expense_date: string;
      payment_mode: string;
      payment_ref?: string;
      spend_mode?: 'Operation' | 'Client';
      no_bill_reason?: string;
      remarks?: string;
      documents?: { upload_id?: string; file_name?: string; file_url?: string }[];
      organization_id?: string;
    }
  ): Promise<{ expense: PettyCashExpense }> {
    const res = await serverApi.post<{ expense: PettyCashExpense }>(
      `/api/petty-cash/${requestId}/expenses`,
      body
    );
    if (res.error) throw new Error(res.error.message || 'Failed to record expense');
    return res.data!;
  }

  /**
   * Upload receipt/bill image
   */
  async uploadReceipt(
    uri: string,
    fileName = 'receipt.jpg',
    mimeType = 'image/jpeg'
  ): Promise<{ upload_id: string; file_name: string; file_url?: string }> {
    const serverUrl = process.env.EXPO_PUBLIC_MOBILE_SERVER_URL || 'http://192.168.31.236:3000';
    const token = await getSupabaseToken();

    const uploadRes = await FileSystem.uploadAsync(`${serverUrl}/api/petty-cash/upload`, uri, {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    if (uploadRes.status >= 400) {
      let errMsg = 'Could not upload receipt image';
      try {
        const parsed = JSON.parse(uploadRes.body);
        if (parsed.error) errMsg = parsed.error;
      } catch {}
      throw new Error(errMsg);
    }

    return JSON.parse(uploadRes.body);
  }
}

export const pettyCashService = new PettyCashService();
export default pettyCashService;
