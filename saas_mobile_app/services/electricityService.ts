import { serverApi } from '@/lib/serverApi';

// ---------------------------------------------------------------------------
// Types (aligned with saas_one schema)
// ---------------------------------------------------------------------------

export interface ElectricityMeter {
  id: string;
  property_id: string;
  name: string;
  meter_number?: string | null;
  meter_type: 'main' | 'generator' | 'solar' | 'sub';
  max_load_kw?: number | null;
  status?: string | null;
  last_reading?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface ElectricityReading {
  id: string;
  property_id: string;
  meter_id: string;
  reading_date: string;
  opening_reading: number;
  closing_reading: number;
  computed_units?: number | null;
  final_units?: number | null;
  computed_cost?: number | null;
  multiplier_id?: string | null;
  multiplier_value_used?: number | null;
  tariff_id?: string | null;
  tariff_rate_used?: number | null;
  peak_load_kw?: number | null;
  notes?: string | null;
  alert_status?: string | null;
  photo_url?: string | null;
  ocr_reading?: number | null;
  ocr_confidence?: number | null;
  ocr_status?: string | null;
  created_by?: string | null;
  created_at?: string;
  meter?: ElectricityMeter;
}

export interface GridTariff {
  id: string;
  property_id: string;
  utility_provider?: string | null;
  rate_per_unit: number;
  unit_type?: string | null;
  effective_from: string;
  effective_to?: string | null;
  created_by?: string | null;
  created_at?: string;
}

export interface MeterMultiplier {
  id: string;
  meter_id: string;
  ct_ratio_primary?: number | null;
  ct_ratio_secondary?: number | null;
  pt_ratio_primary?: number | null;
  pt_ratio_secondary?: number | null;
  meter_constant?: number | null;
  multiplier_value?: number | null;
  effective_from: string;
  effective_to?: string | null;
  reason?: string | null;
  created_by?: string | null;
  created_at?: string;
}

export interface ReadingPayload {
  meter_id: string;
  reading_date: string;
  opening_reading: number;
  closing_reading: number;
  notes?: string | null;
  photo_url?: string | null;
  created_by?: string | null;
  /** The multiplier version the user logged against (web sends the selected one). */
  multiplier_id?: string | null;
  multiplier_value_used?: number | null;
  /** 'warning' when units exceed 1.25x the 30-day average (web ElectricityStaffDashboard). */
  alert_status?: 'normal' | 'warning' | 'critical';
}

export interface MultiplierSavePayload {
  meter_id: string;
  property_id?: string;
  ct_ratio_primary: number;
  ct_ratio_secondary: number;
  pt_ratio_primary: number;
  pt_ratio_secondary: number;
  meter_constant: number;
  effective_from: string;
  effective_to?: string | null;
  reason?: string | null;
  /** When set, that version is edited in place (web behaviour). */
  updateExistingId?: string | null;
  retroactivelyUpdate?: boolean;
}

export interface FacilityLayout {
  categories: any[];
  groups: any[];
  meters: any[];
}

// ---------------------------------------------------------------------------
// Business-date helpers (IST). Never toISOString() a local-midnight Date.
// ---------------------------------------------------------------------------

const IST_OFFSET_MS = 5.5 * 3600 * 1000;

/** Today in IST as YYYY-MM-DD. */
export function istToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Add whole days to a YYYY-MM-DD string (pure calendar arithmetic). */
export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** First day of the month `offset` months from the month of `ymd`. */
export function monthStartYmd(ymd: string, offset = 0): string {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
}

/** Last day of the month `offset` months from the month of `ymd`. */
export function monthEndYmd(ymd: string, offset = 0): string {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m + offset, 0)).toISOString().slice(0, 10);
}

/** YYYY-MM-DD of a Date using its local calendar fields (for picker Dates). */
export function ymdFromLocalDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Local-midnight Date for a YYYY-MM-DD string (round-trips with ymdFromLocalDate). */
export function localDateFromYmd(ymd: string): Date {
  return new Date(`${ymd}T00:00:00`);
}

/** Web rule: 'warning' when units exceed 1.25x the meter's 30-day average. */
export function computeAlertStatus(units: number, average: number | null | undefined): 'normal' | 'warning' {
  return average && units && units > average * 1.25 ? 'warning' : 'normal';
}

// ---------------------------------------------------------------------------
// Electricity Service — all operations go through the mobile server API client
// ---------------------------------------------------------------------------

export const electricityService = {
  // ── Fetch Meters ──────────────────────────────────────────────────────────
  async fetchMeters(propertyId: string) {
    const res = await serverApi.get<{ meters: ElectricityMeter[] }>('/api/electricity/meters', { propertyId });
    return { success: !res.error, data: res.data?.meters || [], error: res.error };
  },

  // ── Create Meter ──────────────────────────────────────────────────────────
  async createMeter(payload: Partial<ElectricityMeter> & { initial_multiplier?: Partial<MeterMultiplier> }) {
    const res = await serverApi.post<{ meter: ElectricityMeter }>('/api/electricity/meters', payload);
    return { success: !res.error, data: res.data?.meter ?? null, error: res.error };
  },

  // ── Delete Meter ──────────────────────────────────────────────────────────
  async deleteMeter(meterId: string) {
    const res = await serverApi.delete(`/api/electricity/meters/${meterId}`);
    return { success: !res.error, data: null, error: res.error };
  },

  // ── Update Meter ──────────────────────────────────────────────────────────
  async updateMeter(meterId: string, payload: Partial<ElectricityMeter>) {
    const res = await serverApi.patch<{ meter: ElectricityMeter }>(`/api/electricity/meters/${meterId}`, payload);
    return { success: !res.error, data: res.data?.meter ?? null, error: res.error };
  },

  // ── Fetch Readings ────────────────────────────────────────────────────────
  async fetchReadings(propertyId: string, filters?: { meterId?: string; fromDate?: string; toDate?: string }) {
    const query: Record<string, string> = { propertyId };
    if (filters?.meterId) query.meterId = filters.meterId;
    if (filters?.fromDate) query.fromDate = filters.fromDate;
    if (filters?.toDate) query.toDate = filters.toDate;

    const res = await serverApi.get<{ readings: ElectricityReading[] }>('/api/electricity/readings', query);
    return { success: !res.error, data: res.data?.readings || [], error: res.error };
  },

  // ── Submit Reading ────────────────────────────────────────────────────────
  async submitReading(propertyId: string, payload: ReadingPayload) {
    const res = await serverApi.post<{ reading: ElectricityReading }>('/api/electricity/readings', {
      ...payload,
      property_id: propertyId
    });
    return { success: !res.error, data: res.data?.reading ?? null, error: res.error };
  },

  // ── Delete Reading ────────────────────────────────────────────────────────
  async deleteReading(readingId: string, _meterId: string, propertyId: string) {
    const res = await serverApi.delete(`/api/electricity/readings/${readingId}?propertyId=${propertyId}`);
    return { success: !res.error, data: null, error: res.error };
  },

  // ── Fetch Grid Tariffs ────────────────────────────────────────────────────
  async fetchTariffs(propertyId: string) {
    const res = await serverApi.get<{ tariffs: GridTariff[] }>('/api/electricity/tariffs', { propertyId });
    return { success: !res.error, data: res.data?.tariffs ?? [], error: res.error };
  },

  // ── Create Tariff (closes previous active) ────────────────────────────────
  async createTariff(payload: Partial<GridTariff>) {
    const res = await serverApi.post<{ tariff: GridTariff }>('/api/electricity/tariffs', payload);
    return { success: !res.error, data: res.data?.tariff ?? null, error: res.error };
  },

  // ── Delete Tariff ─────────────────────────────────────────────────────────
  async deleteTariff(tariffId: string, propertyId: string) {
    const res = await serverApi.delete(`/api/electricity/tariffs/${tariffId}`);
    return { success: !res.error, data: null, error: res.error };
  },

  // ── Fetch Meter Multipliers ───────────────────────────────────────────────
  async fetchMultipliers(meterId: string) {
    // serverApi unwraps a top-level `data` key, so res.data is the array itself
    const res = await serverApi.get<MeterMultiplier[]>('/api/electricity/meter-multipliers', { meterId });
    return { success: !res.error, data: Array.isArray(res.data) ? res.data : [], error: res.error };
  },

  // ── Fetch all multipliers for the property's meters (scoped server route) ─
  async fetchPropertyMultipliers(propertyId: string) {
    const res = await serverApi.get<MeterMultiplier[]>('/api/electricity/meter-multipliers', { propertyId });
    return { success: !res.error, data: Array.isArray(res.data) ? res.data : [], error: res.error };
  },

  // ── Facility spreadsheet layout (scoped server route) ─────────────────────
  async fetchFacilityLayout(propertyId: string) {
    const res = await serverApi.get<FacilityLayout>('/api/electricity/facility-meters', { propertyId });
    return {
      success: !res.error,
      data: {
        categories: res.data?.categories ?? [],
        groups: res.data?.groups ?? [],
        meters: res.data?.meters ?? [],
      } as FacilityLayout,
      error: res.error,
    };
  },

  // ── Save Multiplier (edit in place via updateExistingId, else new version) ─
  async createMultiplier(payload: MultiplierSavePayload) {
    const res = await serverApi.post<MeterMultiplier>('/api/electricity/meter-multipliers', payload);
    return { success: !res.error, data: res.data ?? null, error: res.error };
  },
};
