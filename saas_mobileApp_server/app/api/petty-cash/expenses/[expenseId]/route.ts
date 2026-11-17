import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolvePettyCashAccess, isPettyCashAccessError, readOrgId } from '@/lib/pettyCash/access';
import { pcRequest, pcError, isUuid } from '@/lib/pettyCash/api';

// Port of web app/api/petty-cash/expenses/[expenseId]/route.ts:
//   action 'correct'  -> pc_correct_expense (requester replaces a rejected proof)
//   action 'withdraw' -> pc_withdraw_expense (requester or accounts withdraws a rejected expense)
//   otherwise         -> pc_review_expense (accounts accepts / rejects)
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ expenseId: string }> }) {
  const body = await request.json().catch(() => null);
  const access = await resolvePettyCashAccess(request, readOrgId(request, body));
  if (isPettyCashAccessError(access)) return access;
  const { expenseId } = await params;
  if (!isUuid(expenseId) || !body) return NextResponse.json({ error: 'Invalid expense' }, { status: 400 });
  const admin = createAdminClient();
  const { data: expense } = await admin
    .from('petty_cash_expenses')
    .select('request_id')
    .eq('id', expenseId)
    .eq('organization_id', access.organizationId)
    .maybeSingle();
  const req = expense && (await pcRequest(access, expense.request_id));
  if (!req) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const result =
    body.action === 'correct'
      ? await admin.rpc('pc_correct_expense', { actor: access.user.id, eid: expenseId, body })
      : body.action === 'withdraw'
        ? await admin.rpc('pc_withdraw_expense', { actor: access.user.id, eid: expenseId, remark: body.remark || '' })
        : await admin.rpc('pc_review_expense', {
            actor: access.user.id,
            eid: expenseId,
            result: body.review_status,
            remark: body.remark || '',
          });
  if (result.error) return pcError(result.error);
  return NextResponse.json({ expense: result.data });
}
