/**
 * Stock Service - Complete stock/inventory management
 *
 * Features:
 * - CRUD for stock items
 * - Stock movements (add/remove/adjust)
 * - Barcode & QR code support (cross-platform compatible)
 * - Bulk import/export
 */

import { serverApi } from '@/lib/serverApi';
import { ApiResponse } from '@/types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StockItem {
  id: string;
  property_id: string;
  organization_id?: string;
  item_code: string;
  name: string;
  description?: string | null;
  category?: string | null;
  quantity: number;
  unit?: string | null;
  min_threshold: number;
  per_unit_cost: number;
  location?: string | null;
  barcode?: string | null;
  barcode_format?: string | null;
  qr_code_data?: QRCodeData | null;
  barcode_generated_at?: string | null;
  created_by?: string;
  created_at: string;
  updated_at: string;
  /** 'legacy' | 'catalog' (stock_items.item_source; generated DB types are stale here). */
  item_source?: string | null;
  catalog_item_id?: string | null;
}

/** Which stock list a property uses (property_stock_settings.item_source), like web. */
export type StockItemSource = 'legacy' | 'catalog';

export interface QRCodeData {
  id: string;
  item_code: string;
  name: string;
  category?: string;
}

export interface StockMovement {
  id: string;
  item_id: string;
  property_id: string;
  organization_id?: string;
  action: 'add' | 'remove' | 'adjust' | 'initial';
  quantity_change: number;
  quantity_before: number;
  quantity_after: number;
  notes?: string | null;
  user_id?: string | null;
  created_at: string;
  stock_items?: { name: string; item_code: string; unit?: string } | null;
  users?: { full_name: string } | null;
}

export interface StockStats {
  totalItems: number;
  lowStock: number;
  outOfStock: number;
  totalValue: number;
}

export interface CreateItemPayload {
  property_id: string;
  name: string;
  category?: string;
  unit?: string;
  quantity?: number;
  min_threshold?: number;
  per_unit_cost?: number;
  location?: string;
  description?: string;
  item_code?: string;
}

export interface MovementPayload {
  property_id: string;
  item_id: string;
  action: 'add' | 'remove' | 'adjust';
  quantity_change: number;
  notes?: string;
}

// Category options (matches web app)
export const CATEGORY_OPTIONS = [
  'HK Material Equipment',
  'HK Chemical',
  'Mineral Water Expenses Sources',
  'Tea and Coffee Expenses',
  'Tissue Paper Expenses',
  'Supplies',
  'Safety',
  'Other',
];

// Unit options (matches web app)
export const UNIT_OPTIONS = [
  'units', 'kg', 'g', 'litre', 'ml',
  'pieces', 'boxes', 'rolls', 'packs',
  'bottles', 'sheets'
];

// ---------------------------------------------------------------------------
// Stock Service
// ---------------------------------------------------------------------------

export const stockService = {
  // ── Fetch all items ──────────────────────────────────────────────────────
  // GET /api/stock/items returns only the list the property currently uses
  // (web GET /api/properties/[id]/stock/items: liveItems by item_source).
  async getItems(propertyId: string, filters?: {
    category?: string;
    lowStockOnly?: boolean;
    search?: string;
  }): Promise<ApiResponse<StockItem[]> & { itemSource?: StockItemSource }> {
    try {
      const res = await serverApi.get<{ items: StockItem[]; item_source?: StockItemSource }>('/api/stock/items', {
        propertyId,
        category: filters?.category || undefined,
        search: filters?.search || undefined,
        lowStockOnly: filters?.lowStockOnly ? 'true' : undefined,
      });

      if (res.error) throw new Error(res.error.message);

      const items = res.data?.items ?? [];
      const itemSource: StockItemSource = res.data?.item_source === 'catalog' ? 'catalog' : 'legacy';
      return { success: true, data: items, status: 200, itemSource };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Requisition items → stock ─────────────────────────────────────────────
  // Like web StockDashboard: when a requisition-list property opens stock, add a
  // quantity-0 row for any requisition item procurement added since the last visit.
  async syncRequisitionItems(propertyId: string): Promise<ApiResponse<{ added: number; total: number }>> {
    try {
      const res = await serverApi.post<{ success: boolean; added: number; total: number }>(
        '/api/stock/requisition-items',
        { propertyId }
      );
      if (res.error) throw new Error(res.error.message);
      return { success: true, data: { added: res.data?.added ?? 0, total: res.data?.total ?? 0 }, status: 200 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Fetch single item by barcode/item_code ─────────────────────────────────
  // Uses the dedicated server endpoint which has the correct Supabase .or() call,
  // matching the web app's lookup at /api/properties/[propertyId]/stock/items?barcode=X
  async getItemByBarcode(propertyId: string, barcode: string): Promise<ApiResponse<StockItem>> {
    try {
      // GET /api/stock/items/by-barcode?propertyId=X&code=Y
      // Server responds: { item: StockItem | null }
      const res = await serverApi.get<{ item: StockItem | null }>('/api/stock/items/by-barcode', {
        propertyId,
        code: barcode,
      });

      if (res.error) throw new Error(res.error.message);

      // serverApi.get passes the response as res.data = { item: StockItem | null }
      const responseData = res.data as any;
      const item = responseData?.item ?? null;

      if (!item) {
        return { success: false, data: null, error: 'Item not found', status: 404 };
      }

      return { success: true, data: item as StockItem, status: 200 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Create item ───────────────────────────────────────────────────────────
  // POST /api/stock/items mirrors web: item_code/barcode/QR data, initial movement, requisition-list lock.
  async createItem(payload: CreateItemPayload): Promise<ApiResponse<StockItem>> {
    try {
      const res = await serverApi.post<{ success: boolean; item: StockItem }>('/api/stock/items', {
        property_id: payload.property_id,
        name: payload.name,
        item_code: payload.item_code,
        category: payload.category ?? null,
        unit: payload.unit ?? 'units',
        quantity: payload.quantity ?? 0,
        min_threshold: payload.min_threshold ?? 10,
        per_unit_cost: payload.per_unit_cost ?? 0,
        location: payload.location ?? null,
        description: payload.description ?? null,
      });

      if (res.error) throw new Error(res.error.message);
      return { success: true, data: res.data?.item ?? null, status: 201 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Update item ───────────────────────────────────────────────────────────
  // Like web PUT, only name/category/unit/min_threshold/location/description are editable;
  // quantity changes go through recordMovement so they are logged.
  async updateItem(itemId: string, propertyId: string, payload: Partial<StockItem>): Promise<ApiResponse<StockItem>> {
    try {
      const res = await serverApi.patch<{ success: boolean; item: StockItem }>(
        `/api/stock/items/${itemId}?propertyId=${propertyId}`,
        payload
      );

      if (res.error) throw new Error(res.error.message);
      return { success: true, data: res.data?.item ?? null, status: 200 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Fetch movements ────────────────────────────────────────────────────────
  // GET /api/stock/movements returns only movements of the list the property uses
  // (web StockDashboard movementsForItems), with item name/code/unit and who made it.
  async getMovements(
    propertyId: string,
    limit = 50,
    range?: { startDate?: string; endDate?: string; itemId?: string }
  ): Promise<ApiResponse<StockMovement[]>> {
    try {
      const res = await serverApi.get<{ movements: StockMovement[] }>('/api/stock/movements', {
        propertyId,
        limit,
        itemId: range?.itemId,
        startDate: range?.startDate,
        endDate: range?.endDate,
      });

      if (res.error) throw new Error(res.error.message);
      return { success: true, data: res.data?.movements ?? [], status: 200 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Bulk Import ───────────────────────────────────────────────────────────
  // POST /api/stock/items/bulk-import (port of web items/bulk-import): validated and
  // inserted server-side, all-or-nothing on duplicate item codes.
  async bulkImport(
    propertyId: string,
    items: (Omit<CreateItemPayload, 'property_id'> & { property_id?: string })[]
  ): Promise<ApiResponse<{ imported: number; skipped: number; errors: string[] }>> {
    try {
      const res = await serverApi.post<{
        success: boolean;
        imported?: number;
        skipped?: number;
        errors?: { row: number; field: string; message: string }[];
        error?: string;
      }>('/api/stock/items/bulk-import', {
        propertyId,
        items: items.map(({ property_id: _p, ...rest }) => rest),
      });

      if (res.error) throw new Error(res.error.message);
      const errors = (res.data?.errors ?? []).map(e => `Row ${e.row} ${e.field}: ${e.message}`);
      return {
        success: true,
        data: { imported: res.data?.imported ?? 0, skipped: res.data?.skipped ?? 0, errors },
        status: 200,
      };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Get QR Code Data ─────────────────────────────────────────────────────
  getQRCodeData(item: StockItem): QRCodeData {
    return {
      id: item.id,
      item_code: item.item_code,
      name: item.name,
      category: item.category ?? undefined,
    };
  },

  // ── Parse scanned QR/Barcode ─────────────────────────────────────────────
  parseScannedCode(scannedValue: string): { type: 'id' | 'item_code' | 'barcode'; value: string } | null {
    if (!scannedValue) return null;

    // Try to parse as JSON (QR code data from web or mobile app)
    try {
      const data = JSON.parse(scannedValue);
      // Web app qr_code_data format: { item_id, item_code, name, property_id, barcode }
      if (data.item_id) {
        return { type: 'id', value: data.item_id };
      }
      // Mobile app QRCodeData format: { id, item_code, name, category }
      if (data.id) {
        return { type: 'id', value: data.id };
      }
      // Fallback: try barcode field from web qr_code_data
      if (data.barcode) {
        return { type: 'barcode', value: data.barcode };
      }
      if (data.item_code) {
        return { type: 'item_code', value: data.item_code };
      }
    } catch {
      // Not JSON, continue with plain text parsing
    }

    // Check if it's a barcode format (PROPERTYCODE-ITEMCODE-TIMESTAMP)
    if (scannedValue.includes('-')) {
      return { type: 'barcode', value: scannedValue };
    }

    // Treat as item_code
    return { type: 'item_code', value: scannedValue };
  },

  // ── Scan barcode (for stock scan screen) ─────────────────────────────────
  async scanBarcode(propertyId: string, barcode: string): Promise<ApiResponse<{ item: StockItem }>> {
    try {
      // Try to find by barcode, item_code, or parsed QR data
      let item: StockItem | null = null;

      // First try direct barcode lookup
      const byBarcode = await this.getItemByBarcode(propertyId, barcode);
      if (byBarcode.success && byBarcode.data) {
        item = byBarcode.data;
      }

      // If not found, try parsing QR code data (handles JSON QR and plain barcode strings)
      if (!item) {
        const parsed = this.parseScannedCode(barcode);
        if (parsed) {
          if (parsed.type === 'id') {
            const res = await serverApi.query<StockItem[]>({
              table: 'stock_items',
              action: 'select',
              filters: [
                { op: 'eq', column: 'id', value: parsed.value },
                { op: 'eq', column: 'property_id', value: propertyId },
              ],
              limit: 1,
            });
            if (res.data && res.data.length > 0) {
              item = res.data[0];
            }
          } else if (parsed.type === 'item_code') {
            const res = await serverApi.query<StockItem[]>({
              table: 'stock_items',
              action: 'select',
              filters: [
                { op: 'eq', column: 'item_code', value: parsed.value },
                { op: 'eq', column: 'property_id', value: propertyId },
              ],
              limit: 1,
            });
            if (res.data && res.data.length > 0) {
              item = res.data[0];
            }
          } else if (parsed.type === 'barcode') {
            // Retry barcode/item_code lookup with parsed value (safety net)
            const res = await serverApi.query<StockItem[]>({
              table: 'stock_items',
              action: 'select',
              filters: [
                { op: 'eq', column: 'property_id', value: propertyId },
                { op: 'or', expression: `barcode.eq.${parsed.value},item_code.eq.${parsed.value}` },
              ],
              limit: 1,
            });
            if (res.data && res.data.length > 0) {
              item = res.data[0];
            }
          }
        }
      }

      if (!item) {
        return { success: false, data: null, error: 'Item not found', status: 404 };
      }

      return { success: true, data: { item }, status: 200 };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Record movement (for stock scan screen) ──────────────────────────────
  async recordMovement(params: {
    propertyId: string;
    itemId: string;
    action: 'add' | 'remove' | 'adjust';
    quantityChange: number;
    quantityBefore: number;
    quantityAfter: number;
    notes?: string;
    userId?: string;
  }): Promise<ApiResponse<{ quantityAfter: number }>> {
    try {
      // Record movement via the dedicated server endpoint, which properly updates stock_items quantity
      const res = await serverApi.post<{ success: boolean; movement: any; item: { quantity: number } }>('/api/stock/movements', {
        propertyId: params.propertyId,
        itemId: params.itemId,
        action: params.action,
        quantity: Math.abs(params.quantityChange), // the backend infers sign from action
        notes: params.notes,
      });

      if (res.error) throw new Error(res.error.message);

      // Backend returns { success, movement, item } — item.quantity is the new total
      const newQty = res.data?.item?.quantity ?? params.quantityAfter;

      return {
        success: true,
        data: { quantityAfter: newQty },
        status: 200,
      };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Generate item code ──────────────────────────────────────────────────
  generateItemCode(propertyCode: string): string {
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `${propertyCode}-${timestamp}${random}`;
  },

  // ── Get barcode info for an item ─────────────────────────────────────────
  async getBarcode(itemId: string): Promise<ApiResponse<{
    barcode: string;
    barcode_format: string | null;
    qr_code_data: QRCodeData | null;
    item_name: string;
    item_code: string;
  }>> {
    try {
      const res = await serverApi.query<StockItem[]>({
        table: 'stock_items',
        action: 'select',
        select: 'id, name, item_code, barcode, barcode_format, qr_code_data',
        filters: [{ op: 'eq', column: 'id', value: itemId }],
        limit: 1,
      });

      if (res.error) throw new Error(res.error.message);
      if (!res.data || res.data.length === 0) {
        return { success: false, data: null, error: 'Item not found', status: 404 };
      }

      const item = res.data[0];
      return {
        success: true,
        data: {
          barcode: item.barcode || item.item_code || item.id,
          barcode_format: item.barcode_format,
          qr_code_data: item.qr_code_data,
          item_name: item.name,
          item_code: item.item_code,
        },
        status: 200,
      };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },

  // ── Regenerate barcode for an item ──────────────────────────────────────
  async regenerateBarcode(itemId: string): Promise<ApiResponse<{
    barcode: string;
    barcode_format: string | null;
    qr_code_data: QRCodeData | null;
    item_name: string;
    item_code: string;
  }>> {
    try {
      const res = await serverApi.post<{
        barcode: string;
        barcode_format?: string | null;
        qr_code_data: QRCodeData | null;
        item_name: string;
        item_code: string;
      }>(`/api/stock/items/${itemId}/barcode`);

      if (res.error) throw new Error(res.error.message);
      if (!res.data?.barcode) throw new Error('Failed to regenerate barcode');

      return {
        success: true,
        data: {
          barcode: res.data.barcode,
          barcode_format: res.data.barcode_format ?? 'CODE128',
          qr_code_data: res.data.qr_code_data ?? null,
          item_name: res.data.item_name,
          item_code: res.data.item_code,
        },
        status: 200,
      };
    } catch (err: any) {
      return { success: false, data: null, error: err.message, status: 500 };
    }
  },
};

export default stockService;
