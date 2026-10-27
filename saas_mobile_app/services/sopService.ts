import { serverApi } from '@/lib/serverApi';
import { ApiResponse } from '@/types';
import { getCurrentUserId } from '@/utils/api/mobileApi';
import type { SOP, SOPStep, SOPChecklistRun, StepResult } from '@/types';

// ---------------------------------------------------------------------------
// Row → domain mapper helpers
// ---------------------------------------------------------------------------

function rowToSOP(row: Record<string, unknown>, steps: SOPStep[] = []): SOP {
  return {
    id: row.id as string,
    propertyId: row.property_id as string,
    organizationId: row.organization_id as string,
    title: row.title as string,
    description: row.description as string | undefined,
    category: row.category as string,
    frequency: row.frequency as SOP['frequency'],
    assignedRoles: (row.assigned_to ?? []) as string[],
    isActive: row.is_active as boolean,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    steps,
  };
}

function rowToRun(row: Record<string, unknown>): SOPChecklistRun {
  return {
    id: row.id as string,
    sopId: row.template_id as string,
    propertyId: row.property_id as string,
    startedBy: undefined as any,
    startedAt: undefined as any,
    completedAt: row.completed_at as string | undefined,
    status: row.status as SOPChecklistRun['status'],
    createdAt: row.created_at as string | undefined,
  };
}

export const sopService = {
  // ---------------------------------------------------------------------------
  // SOP Templates
  // ---------------------------------------------------------------------------

  async getSOPs(filters?: { propertyId?: string; search?: string; category?: string }): Promise<ApiResponse<SOP[]>> {
    try {
      const queryFilters: any[] = [];
      if (filters?.propertyId) queryFilters.push({ op: 'eq', column: 'property_id', value: filters.propertyId });
      if (filters?.category) queryFilters.push({ op: 'eq', column: 'category', value: filters.category });
      if (filters?.search) queryFilters.push({ op: 'ilike', column: 'title', value: `%${filters.search}%` });

      const { data, error } = await serverApi.query({
        table: 'sop_templates',
        action: 'select',
        select: '*',
        orders: [{ column: 'created_at', ascending: false }],
        filters: queryFilters,
      });
      if (error) throw new Error(error.message);

      const sops: SOP[] = ((data as any[]) ?? []).map((row: any) => rowToSOP(row));
      return { data: sops, error: null };
    } catch (err) {
      console.error('sopService.getSOPs error:', err);
      return { data: [], error: err as Error | string | null };
    }
  },

  async getSOP(id: string): Promise<ApiResponse<SOP>> {
    try {
      const [{ data: template, error: tErr }, { data: stepsRaw, error: sErr }] = await Promise.all([
        serverApi.query({
          table: 'sop_templates',
          action: 'select',
          select: '*',
          filters: [{ op: 'eq', column: 'id', value: id }],
          single: true,
        }),
        serverApi.query({
          table: 'sop_checklist_items',
          action: 'select',
          select: '*',
          filters: [{ op: 'eq', column: 'template_id', value: id }],
          orders: [{ column: 'order_index', ascending: true }],
        }),
      ]);

      if (tErr) throw new Error(tErr.message);
      if (sErr) throw new Error(sErr.message);

      const steps: SOPStep[] = ((stepsRaw as any[]) ?? []).map((row: any) => ({
        id: row.id as string,
        sopId: row.template_id as string,
        order: row.order_index as number,
        title: row.title as string,
        description: row.description as string | undefined,
        requiresPhoto: row.requires_photo as boolean,
        requiresSignature: false,
        requiresNote: false,
        section: undefined,
      }));

      return { data: rowToSOP(template as Record<string, unknown>, steps), error: null };
    } catch (err) {
      console.error('sopService.getSOP error:', err);
      return { data: null, error: err as Error | string | null };
    }
  },

  // ---------------------------------------------------------------------------
  // Checklist Runs
  // ---------------------------------------------------------------------------

  async completeStep(_runId: string, _stepId: string, _result: StepResult): Promise<ApiResponse<StepResult>> {
    return { data: null, error: 'sop_step_results table does not exist' };
  },

  async getChecklistRunHistory(templateId: string): Promise<ApiResponse<SOPChecklistRun[]>> {
    try {
      const { data, error } = await serverApi.query({
        table: 'sop_runs',
        action: 'select',
        select: '*',
        filters: [{ op: 'eq', column: 'template_id', value: templateId }],
        orders: [{ column: 'created_at', ascending: false }],
      });

      if (error) throw new Error(error.message);

      const runs: SOPChecklistRun[] = ((data as any[]) ?? []).map((row: any) => rowToRun(row as Record<string, unknown>));
      return { data: runs, error: null };
    } catch (err) {
      console.error('sopService.getChecklistRunHistory error:', err);
      return { data: [], error: err as Error | string | null };
    }
  },
};
