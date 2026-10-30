import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveAssetAccess, isAssetAccessError, readOrgId } from '@/lib/assets/access';

/**
 * GET /api/assets/categories — org-specific rows plus global defaults.
 */
export async function GET(request: NextRequest) {
  const access = await resolveAssetAccess(request, readOrgId(request));
  if (isAssetAccessError(access)) return access;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('asset_categories')
    .select(
      'id, organization_id, name, code, color, default_lifecycle_years, amc_required_by_default, sort_order, is_active'
    )
    .or(`organization_id.eq.${access.organizationId},organization_id.is.null`)
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const byCode = new Map<string, any>();
  for (const row of (data || []).sort(
    (a, b) => (a.organization_id ? 1 : 0) - (b.organization_id ? 1 : 0)
  )) {
    byCode.set(row.code.toUpperCase(), row);
  }

  return NextResponse.json({
    categories: [...byCode.values()].sort((a, b) => a.sort_order - b.sort_order),
  });
}
