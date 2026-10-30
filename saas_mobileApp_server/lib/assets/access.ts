import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthenticatedUser } from '@/lib/auth';

const TENANT_LIKE_ROLES = ['tenant', 'tenant_user', 'super_tenant', 'vendor'];
const ORG_ADMIN_ROLES = ['org_super_admin', 'org_admin', 'master_admin', 'ops_super_admin', 'owner', 'it'];
const MANAGER_ROLES = [
  ...ORG_ADMIN_ROLES,
  'property_admin',
  'manager_executive',
  'soft_service_manager',
  'soft_service_supervisor',
  'accounts',
];

export interface AssetAccess {
  user: { id: string; email?: string };
  isMasterAdmin: boolean;
  organizationId: string;
  isAdmin: boolean;
  canManage: boolean;
  propertyIds: string[];
  roles: string[];
}

type Membership = { organization_id: string | null; property_id?: string | null; role: string | null };

export function isAssetAccessError(x: AssetAccess | NextResponse): x is NextResponse {
  return x instanceof NextResponse;
}

export function readOrgId(request: NextRequest, body?: Record<string, unknown>): string | null {
  const sp = new URL(request.url).searchParams;
  return (
    sp.get('org_id') ||
    sp.get('organization_id') ||
    sp.get('orgId') ||
    (body?.organization_id as string) ||
    (body?.org_id as string) ||
    null
  );
}

export async function resolveAssetAccess(
  request: NextRequest,
  requestedOrgId?: string | null
): Promise<AssetAccess | NextResponse> {
  const { user, response } = await getAuthenticatedUser(request);
  if (!user || response) {
    return response || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return resolveAssetAccessForUser({ id: user.id, email: user.email }, requestedOrgId);
}

export async function resolveAssetAccessForUser(
  user: { id: string; email?: string },
  requestedOrgId?: string | null
): Promise<AssetAccess | NextResponse> {
  const admin = createAdminClient();

  const [profileRes, propRes, orgRes] = await Promise.all([
    admin.from('users').select('is_master_admin').eq('id', user.id).maybeSingle(),
    admin
      .from('property_memberships')
      .select('organization_id, property_id, role')
      .eq('user_id', user.id)
      .eq('is_active', true),
    admin
      .from('organization_memberships')
      .select('organization_id, role')
      .eq('user_id', user.id)
      .eq('is_active', true),
  ]);

  const isMasterAdmin = !!profileRes.data?.is_master_admin;
  const propMemberships: Membership[] = propRes.data || [];
  const memberships: Membership[] = [...propMemberships, ...(orgRes.data || [])];
  const participant = memberships.filter((m) => m.role && !TENANT_LIKE_ROLES.includes(m.role));

  const orgIds = [...new Set(participant.map((m) => m.organization_id).filter(Boolean))] as string[];
  let organizationId: string | null = requestedOrgId || null;

  if (organizationId) {
    if (!(isMasterAdmin || orgIds.includes(organizationId))) {
      return NextResponse.json({ error: 'Forbidden: no access to this organization' }, { status: 403 });
    }
  } else if (orgIds.length === 1) {
    organizationId = orgIds[0];
  } else if (orgIds.length > 1) {
    return NextResponse.json({ error: 'organization_id is required (multiple organizations)' }, { status: 400 });
  } else if (isMasterAdmin) {
    return NextResponse.json({ error: 'organization_id is required' }, { status: 400 });
  } else {
    return NextResponse.json({ error: 'Forbidden: asset management is not available for this account' }, { status: 403 });
  }

  const roles = [...new Set(participant.filter((m) => m.organization_id === organizationId).map((m) => m.role as string))];
  const propertyIds = [
    ...new Set(
      propMemberships
        .filter((m) => m.organization_id === organizationId && m.property_id && m.role && !TENANT_LIKE_ROLES.includes(m.role))
        .map((m) => m.property_id as string)
    ),
  ];

  const isAdmin = isMasterAdmin || roles.some((r) => ORG_ADMIN_ROLES.includes(r));
  const canManage = isAdmin || roles.some((r) => MANAGER_ROLES.includes(r));

  return { user, isMasterAdmin, organizationId, isAdmin, canManage, propertyIds, roles };
}

export function canAccessProperty(access: AssetAccess, propertyId: string | null | undefined): boolean {
  if (!propertyId) return access.isAdmin;
  return access.isAdmin || access.propertyIds.includes(propertyId);
}

export function scopedPropertyIds(access: AssetAccess, requested?: string | null): string[] | null {
  if (requested) return canAccessProperty(access, requested) ? [requested] : [];
  return access.isAdmin ? null : access.propertyIds;
}
