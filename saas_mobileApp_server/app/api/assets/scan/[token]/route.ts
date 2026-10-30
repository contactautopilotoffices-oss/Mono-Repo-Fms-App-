import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ASSET_SELECT, enrichAssets, AssetRow } from '@/lib/assets/enrich';

/**
 * GET /api/assets/scan/[token] — lookup asset by qr_token or asset_code.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const admin = createAdminClient();

  // Try matching qr_token first, then asset_code
  let { data: asset, error } = await admin
    .from('assets')
    .select(ASSET_SELECT)
    .eq('qr_token', token)
    .is('deleted_at', null)
    .maybeSingle();

  if (!asset) {
    const fallback = await admin
      .from('assets')
      .select(ASSET_SELECT)
      .eq('asset_code', token)
      .is('deleted_at', null)
      .maybeSingle();
    asset = fallback.data;
    error = fallback.error;
  }

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!asset) {
    return NextResponse.json({ error: 'This QR code or asset code does not match any registered asset' }, { status: 404 });
  }

  const typedAsset = asset as unknown as AssetRow;
  const [enriched] = await enrichAssets([typedAsset]);
  const assetId = typedAsset.id;

  const [{ data: events }, { data: ppmRows }, { data: ticketLinks }] = await Promise.all([
    admin
      .from('asset_events')
      .select(`
        id, event_type, title, description, amount, cost_head, occurred_at,
        ticket:tickets(id, ticket_number, title, status),
        created_by_user:users!asset_events_created_by_fkey(id, full_name)
      `)
      .eq('asset_id', assetId)
      .order('occurred_at', { ascending: false })
      .limit(50),
    admin
      .from('ppm_schedules')
      .select(`
        id, planned_date, completion_date, status, frequency, scope,
        vendor:maintenance_vendors(id, company_name, contact_person, phone)
      `)
      .eq('asset_id', assetId)
      .order('planned_date', { ascending: false })
      .limit(50),
    admin
      .from('asset_events')
      .select(`
        id, occurred_at,
        ticket:tickets!asset_events_ticket_id_fkey(id, ticket_number, title, status, priority, created_at)
      `)
      .eq('asset_id', assetId)
      .not('ticket_id', 'is', null)
      .order('occurred_at', { ascending: false })
      .limit(50),
  ]);

  return NextResponse.json({
    asset: enriched,
    events: events || [],
    ppmSchedules: ppmRows || [],
    tickets: (ticketLinks || []).map((tl: any) => tl.ticket).filter(Boolean),
  });
}
