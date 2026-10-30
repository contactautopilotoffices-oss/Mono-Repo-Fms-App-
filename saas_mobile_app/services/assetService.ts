import { serverApi } from '@/lib/serverApi';

export type AssetGrade = 'P1' | 'P2' | 'P3';
export type CoverageState = 'warranty' | 'amc' | 'expired' | 'none';

export interface AssetCheckpoint {
  key: 'installation' | 'coverage' | 'tickets' | 'ppm' | 'lifecycle';
  label: string;
  ok: boolean;
  detail: string;
}

export interface AssetHealth {
  grade: AssetGrade;
  checkpoints: AssetCheckpoint[];
  coverage: CoverageState;
  coverage_ends: string | null;
  age_years: number | null;
  lifecycle_years: number | null;
  life_consumed_pct: number | null;
  nearing_end_of_life: boolean;
  amc_pending: boolean;
  open_tickets: number;
  overdue_ppm: number;
}

export interface AssetCategory {
  id: string;
  name: string;
  code: string;
  color: string | null;
  default_lifecycle_years: number | null;
  amc_required_by_default?: boolean;
  sort_order?: number;
}

export interface AmcSummary {
  id: string;
  system_name: string;
  vendor_name: string;
  contract_start_date: string;
  contract_end_date: string;
  status: string;
  contract_value: number | null;
}

export interface EnrichedAsset {
  id: string;
  organization_id: string;
  property_id: string;
  category_id: string | null;
  asset_code: string;
  qr_token: string;
  name: string;
  asset_type: string | null;
  make: string | null;
  model: string | null;
  serial_number: string | null;
  floor: string | null;
  location: string | null;
  installation_date: string | null;
  purchase_cost: number | null;
  vendor_name: string | null;
  lifecycle_years: number | null;
  warranty_start: string | null;
  warranty_end: string | null;
  amc_required: boolean | null;
  amc_contract_id: string | null;
  status: string;
  notes: string | null;
  custom_fields: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  category?: AssetCategory | null;
  property?: { id: string; name: string; code: string | null } | null;
  health: AssetHealth;
  amc: AmcSummary | null;
  open_tickets: number;
  overdue_ppm: number;
  total_cost: number;
}

export interface AssetEvent {
  id: string;
  event_type: 'registered' | 'updated' | 'status_change' | 'note' | 'cost' | 'amc' | 'warranty' | 'audit' | 'repair' | 'deleted';
  title: string;
  description: string | null;
  amount: number | null;
  cost_head: string | null;
  photo_urls: string[];
  occurred_at: string;
  created_at?: string;
  metadata?: Record<string, unknown>;
  ticket?: {
    id: string;
    ticket_number: string;
    title: string;
    status: string;
  } | null;
  created_by_user?: {
    id: string;
    full_name: string;
  } | null;
}

export interface PpmSchedule {
  id: string;
  planned_date: string;
  completion_date: string | null;
  status: string;
  frequency: string;
  scope: string | null;
  vendor?: {
    id: string;
    company_name: string;
    contact_person: string | null;
    phone: string | null;
  } | null;
}

export interface LinkedTicket {
  id: string;
  ticket_number: string;
  title: string;
  status: string;
  priority?: string;
  created_at: string;
}

export interface AssetListResponse {
  assets: EnrichedAsset[];
  pagination: {
    page: number;
    page_size: number;
    total: number;
    total_pages: number;
  };
}

export interface AssetDetailResponse {
  asset: EnrichedAsset;
  events: AssetEvent[];
  ppmSchedules?: PpmSchedule[];
  tickets?: LinkedTicket[];
}

export const GRADE_META: Record<AssetGrade, { label: string; color: string; bg: string; description: string }> = {
  P1: {
    label: 'P1 • Healthy',
    color: '#10B981',
    bg: 'rgba(16, 185, 129, 0.15)',
    description: 'All checkpoints covered, performing reliably',
  },
  P2: {
    label: 'P2 • Attention',
    color: '#F59E0B',
    bg: 'rgba(245, 158, 11, 0.15)',
    description: 'Minor issues, open tickets, or upcoming renewal',
  },
  P3: {
    label: 'P3 • At Risk',
    color: '#EF4444',
    bg: 'rgba(239, 68, 68, 0.15)',
    description: 'Nearing end of life, AMC missing, or decommissioned',
  },
};

export const STATUS_META: Record<string, { label: string; color: string; bg: string }> = {
  active: { label: 'Active', color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)' },
  under_maintenance: { label: 'Maintenance', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)' },
  standby: { label: 'Standby', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.15)' },
  faulty: { label: 'Faulty', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.15)' },
  decommissioned: { label: 'Decommissioned', color: '#6B7280', bg: 'rgba(107, 114, 128, 0.15)' },
};

export function formatINR(val: number | null | undefined): string {
  if (val === null || val === undefined || isNaN(val)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val);
}

class AssetService {
  async list(params: {
    property_id?: string;
    category_id?: string;
    floor?: string;
    status?: string;
    grade?: string;
    search?: string;
    page?: number;
    page_size?: number;
  } = {}): Promise<AssetListResponse> {
    const q = new URLSearchParams();
    if (params.property_id) q.set('property_id', params.property_id);
    if (params.category_id) q.set('category_id', params.category_id);
    if (params.floor) q.set('floor', params.floor);
    if (params.status) q.set('status', params.status);
    if (params.grade) q.set('grade', params.grade);
    if (params.search) q.set('search', params.search);
    if (params.page) q.set('page', String(params.page));
    if (params.page_size) q.set('page_size', String(params.page_size));

    const res = await serverApi.get<AssetListResponse>(`/api/assets?${q.toString()}`);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to fetch asset register');
    }
    return res.data!;
  }

  async get(id: string): Promise<AssetDetailResponse> {
    const res = await serverApi.get<AssetDetailResponse>(`/api/assets/${id}`);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to load asset details');
    }
    return res.data!;
  }

  async create(payload: {
    property_id: string;
    category_id?: string;
    name: string;
    asset_code?: string;
    asset_type?: string;
    make?: string;
    model?: string;
    serial_number?: string;
    floor?: string;
    location?: string;
    installation_date?: string;
    purchase_cost?: number;
    vendor_name?: string;
    lifecycle_years?: number;
    warranty_start?: string;
    warranty_end?: string;
    amc_required?: boolean;
    amc_contract_id?: string;
    notes?: string;
    custom_fields?: Record<string, unknown>;
  }): Promise<{ asset: EnrichedAsset }> {
    const res = await serverApi.post<{ asset: EnrichedAsset }>('/api/assets', payload);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to create asset');
    }
    return res.data!;
  }

  async update(id: string, payload: Partial<Record<string, unknown>>): Promise<{ asset: EnrichedAsset }> {
    const res = await serverApi.patch<{ asset: EnrichedAsset }>(`/api/assets/${id}`, payload);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to update asset');
    }
    return res.data!;
  }

  async delete(id: string): Promise<{ success: boolean }> {
    const res = await serverApi.delete<{ success: boolean }>(`/api/assets/${id}`);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to delete asset');
    }
    return res.data!;
  }

  async logEvent(id: string, payload: {
    event_type: 'note' | 'cost' | 'amc' | 'warranty' | 'status_change' | 'audit' | 'repair';
    title: string;
    description?: string;
    amount?: number;
    cost_head?: string;
    photo_urls?: string[];
    occurred_at?: string;
    new_status?: string;
  }): Promise<{ event: { id: string } }> {
    const res = await serverApi.post<{ event: { id: string } }>(`/api/assets/${id}/events`, payload);
    if (res.error) {
      throw new Error(res.error.message || 'Failed to log asset work event');
    }
    return res.data!;
  }

  async getCategories(): Promise<{ categories: AssetCategory[] }> {
    const res = await serverApi.get<{ categories: AssetCategory[] }>('/api/assets/categories');
    if (res.error) {
      throw new Error(res.error.message || 'Failed to fetch asset categories');
    }
    return res.data!;
  }

  async scanLookup(token: string): Promise<AssetDetailResponse> {
    const res = await serverApi.get<AssetDetailResponse>(`/api/assets/scan/${encodeURIComponent(token.trim())}`);
    if (res.error) {
      throw new Error(res.error.message || 'Asset not found for scanned code');
    }
    return res.data!;
  }
}

export const assetService = new AssetService();
