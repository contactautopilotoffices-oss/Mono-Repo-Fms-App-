/**
 * RequestQueue — the request tabs of web PettyCashDashboard (My Wallet & Requests, To Allocate, To Approve,
 * Assigned, To Pay, Reconciliation, All Requests) with the same row actions and bulk bar.
 *
 * Row rules mirror web `rowCan` (the database still decides):
 *   allocate: v2, submitted, assigned allocator is me, not my own request
 *   approve:  v2, pending_approval, assigned approver is me, not my own request
 *   pay:      'To Pay' tab, canDisburse, approved, not mine, and I neither allocated nor approved it
 * Every action sends `expected_version: request.version`.
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import PressableScale from '@/components/ui/PressableScale';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { ChipRow, PcButton, PcCard, PcField, PcNotice, StatusPill } from './PcBits';
import { useReasonPrompt } from './ReasonSheet';
import { PC_KEYS } from './usePettyCash';
import {
  pettyCashService,
  formatINR,
  pettyCashDate,
  pettyCashToday,
  PC_PAYMENT_MODES,
  PC_STATUS_META,
  type PettyCashContext,
  type PettyCashRequest,
  type PettyCashTab,
} from '@/services/pettyCashService';

const DONE: Record<string, string> = { allocate: 'allocated', approve: 'approved', pay: 'marked paid', send_back: 'sent back', reject: 'rejected' };

export default function RequestQueue({
  context,
  tab,
  onOpen,
  onChanged,
}: {
  context: PettyCashContext;
  tab: PettyCashTab;
  onOpen: (id: string) => void;
  onChanged: () => void;
}) {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const org = context.organization_id;
  const me = context.user_id;
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [bulkRemark, setBulkRemark] = useState('');
  const [payMode, setPayMode] = useState('Cash');
  const [payDate, setPayDate] = useState(pettyCashToday());
  const [message, setMessage] = useState('');
  const reason = useReasonPrompt();

  const q = useServerQuery(PC_KEYS.list(org, tab, page), () => pettyCashService.getRequests(tab, { orgId: org, page }), {
    staleTime: 15 * 1000,
  });
  const requests = q.data?.requests || [];
  const pages = Math.max(1, q.data?.pagination?.total_pages || 1);

  const isBulk = tab === 'allocations' || tab === 'approvals' || tab === 'disbursements';
  const bulkAction = tab === 'allocations' ? 'allocate' : tab === 'approvals' ? 'approve' : 'pay';

  const rowCan = useCallback(
    (r: PettyCashRequest) => ({
      allocate: r.workflow_version === 2 && r.status === 'submitted' && r.assigned_allocator_id === me && r.requester_id !== me,
      approve: r.workflow_version === 2 && r.status === 'pending_approval' && r.assigned_approver_id === me && r.requester_id !== me,
      pay:
        tab === 'disbursements' &&
        !!context.caps.canDisburse &&
        r.status === 'approved' &&
        r.requester_id !== me &&
        r.allocated_by !== me &&
        r.approver_id !== me,
    }),
    [me, tab, context.caps.canDisburse]
  );
  const allocationOf = (r: PettyCashRequest) => amounts[r.id] || String(r.amount_requested);
  const payableOf = (r: PettyCashRequest) => Number(r.approved_amount ?? r.amount_requested);
  const missingRefs = (rows: PettyCashRequest[]) => (payMode === 'Cash' ? [] : rows.filter((r) => !(refs[r.id] || '').trim()).map((r) => r.request_no));

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: PC_KEYS.all });
    onChanged();
  }, [queryClient, onChanged]);

  const actOnRow = async (r: PettyCashRequest, action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setMessage('');
    try {
      await pettyCashService.applyAction(r, action, extra);
      toast.success(`${r.request_no} ${DONE[action] || 'updated'}.`);
      setSelected((prev) => prev.filter((id) => id !== r.id));
      await refresh();
    } catch (e) {
      toast.error(`${r.request_no}: ${friendlyError(e, 'Action failed')}`);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const confirm = (title: string, onYes: () => void) =>
    Alert.alert(title, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', onPress: onYes },
    ]);

  const askReason = (r: PettyCashRequest, action: 'send_back' | 'reject') =>
    reason.ask(
      {
        title: `${action === 'reject' ? 'Reject' : 'Send back'} ${r.request_no}`,
        label: action === 'reject' ? 'Reason for rejecting (required)' : 'Reason for sending back (required)',
        confirmLabel: action === 'reject' ? 'Reject' : 'Send back',
        danger: action === 'reject',
      },
      (text) => void actOnRow(r, action, { remark: text })
    );

  const runBulk = () => {
    const rows = requests.filter((r) => selected.includes(r.id));
    if (bulkAction === 'pay') {
      const missing = missingRefs(rows);
      if (missing.length) {
        toast.error(`Enter the ${payMode} reference for ${missing.join(', ')}`);
        return;
      }
    }
    const total = rows.reduce(
      (sum, r) => sum + Number(bulkAction === 'allocate' ? allocationOf(r) : bulkAction === 'approve' ? r.allocated_amount || r.amount_requested : payableOf(r)),
      0
    );
    const verb = bulkAction === 'allocate' ? 'Allocate' : bulkAction === 'approve' ? 'Approve' : `Pay (${payMode})`;
    confirm(`${verb} ${rows.length} requests totalling ${formatINR(total)}?`, async () => {
      setBusy(true);
      setMessage('');
      try {
        const data = await pettyCashService.bulk({
          organization_id: org,
          action: bulkAction,
          remark: bulkRemark,
          ...(bulkAction === 'pay' ? { paid_mode: payMode, payment_date: payDate } : {}),
          items: rows.map((r) => ({
            id: r.id,
            expected_version: r.version,
            ...(bulkAction === 'allocate' ? { allocated_amount: allocationOf(r) } : {}),
            ...(bulkAction === 'pay' ? { payment_ref: (refs[r.id] || '').trim() } : {}),
          })),
        });
        const numberOf = (id: string) => rows.find((r) => r.id === id)?.request_no || id;
        const failed = data.results.filter((r) => !r.ok);
        setSelected(failed.map((r) => r.id));
        setMessage(
          `${data.results.length - failed.length} of ${data.results.length} ${DONE[bulkAction]}.${
            failed.length ? ` Not done: ${failed.map((r) => `${numberOf(r.id)} (${r.error})`).join('; ')}` : ''
          }`
        );
        await refresh();
      } catch (e) {
        toast.error(friendlyError(e, 'Bulk action failed'));
      } finally {
        setBusy(false);
      }
    });
  };

  const selectableIds = useMemo(
    () => requests.filter((r) => !(tab === 'disbursements' && !rowCan(r).pay)).map((r) => r.id),
    [requests, tab, rowCan]
  );

  if (q.isLoading && !q.data) return <LoadingState variant="list" count={4} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <View>
      {isBulk ? (
        <PcCard>
          <PcField
            label="Remarks (optional, saved on each request you process)"
            value={bulkRemark}
            onChangeText={setBulkRemark}
            maxLength={500}
            editable={!busy}
            placeholder={tab === 'disbursements' ? 'e.g. Paid from site cash box' : 'e.g. Within monthly norm'}
          />
          {tab === 'disbursements' ? (
            <>
              <Text style={[styles.smallLabel, { color: colors.textSecondary }]}>PAYMENT MODE</Text>
              <ChipRow options={PC_PAYMENT_MODES} value={payMode} onChange={setPayMode} disabled={busy} />
              <View style={{ height: 10 }} />
              <PcField label="Payment date (YYYY-MM-DD)" value={payDate} onChangeText={setPayDate} editable={!busy} maxLength={10} />
            </>
          ) : null}
          <View style={styles.bulkRow}>
            <PcButton
              compact
              tone="secondary"
              label={selectableIds.length && selectableIds.every((id) => selected.includes(id)) ? 'Clear selection' : 'Select all'}
              disabled={busy || !selectableIds.length}
              onPress={() => setSelected(selectableIds.every((id) => selected.includes(id)) ? [] : selectableIds)}
              style={{ flex: 1 }}
            />
            <PcButton
              compact
              label={`${bulkAction === 'allocate' ? 'Allocate' : bulkAction === 'approve' ? 'Approve' : 'Pay'} selected (${selected.length})`}
              disabled={busy || q.isFetching || !selected.length}
              onPress={runBulk}
              style={{ flex: 1.4 }}
            />
          </View>
          <Text style={[styles.help, { color: colors.textTertiary }]}>
            {tab === 'allocations'
              ? 'Allocation amounts can be edited in each row.'
              : tab === 'disbursements'
                ? 'Payment proof is optional; add a reference (UTR) in each row for non-cash payments. You cannot pay a request you allocated or approved.'
                : 'Approves the allocated amount; to change it, send the request back.'}{' '}
            Each row also has its own buttons.
          </Text>
        </PcCard>
      ) : null}

      {message ? <PcNotice tone="success" text={message} /> : null}

      {!requests.length ? (
        <EmptyState
          icon="file-tray-outline"
          title="No requests in this queue"
          message={
            tab === 'mine'
              ? 'Your petty cash requests will appear here. Create a request to get started.'
              : 'Requests will appear here when they reach this stage.'
          }
        />
      ) : (
        requests.map((r) => {
          const can = rowCan(r);
          const isPaidStage = ['paid', 'settlement_submitted', 'settled'].includes(r.status);
          const advancePaid = Number(r.paid_amount ?? r.allocated_amount ?? 0);
          const spentAmt = Number(r.actual_spent ?? 0);
          const returnedAmt = Number(r.amount_returned ?? 0);
          const availAmt = isPaidStage ? Math.max(0, advancePaid - spentAmt - returnedAmt) : 0;
          const percentSpent = advancePaid > 0 ? Math.min(100, Math.round((spentAmt / advancePaid) * 100)) : 0;
          const statusLabel =
            r.request_type === 'reimbursement'
              ? 'Historical reimbursement'
              : r.workflow_version === 1 && r.status === 'submitted'
                ? 'Needs routing reassignment'
                : PC_STATUS_META[r.status]?.label || r.status;
          const step =
            r.status === 'submitted'
              ? 'Step 1/4: With Allocator'
              : r.status === 'pending_approval'
                ? 'Step 2/4: With Approver'
                : r.status === 'approved'
                  ? 'Step 3/4: Ready for Payment'
                  : r.status === 'paid'
                    ? 'Step 4/4: Cash Active'
                    : r.status === 'settlement_submitted'
                      ? 'Reviewing Bills'
                      : r.status === 'closed'
                        ? 'Settled & Closed'
                        : '';
          const actionBy =
            r.status === 'submitted'
              ? `Allocator: ${r.assigned_allocator?.full_name || 'Assigned Allocator'}`
              : r.status === 'pending_approval'
                ? `Approver: ${r.assigned_approver?.full_name || 'Assigned Approver'}`
                : r.status === 'approved'
                  ? 'Disbursement: Treasury / Finance'
                  : r.status === 'paid'
                    ? `Custodian: ${r.requester?.full_name || 'Requester'}`
                    : r.assigned_approver?.full_name || r.assigned_approver?.email || '';
          const isSelected = selected.includes(r.id);
          const selectable = isBulk && !(tab === 'disbursements' && !can.pay);
          return (
            <PcCard key={r.id} style={isSelected ? { borderColor: colors.primary, borderWidth: 2 } : undefined}>
              <View style={styles.rowHead}>
                {isBulk ? (
                  <PressableScale
                    haptic="select"
                    disabled={busy || !selectable}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected, disabled: !selectable }}
                    accessibilityLabel={`Select ${r.request_no}`}
                    onPress={() => setSelected((prev) => (isSelected ? prev.filter((id) => id !== r.id) : [...prev, r.id]))}
                    style={styles.check}
                  >
                    <Ionicons
                      name={isSelected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={selectable ? colors.primary : colors.textTertiary}
                    />
                  </PressableScale>
                ) : null}
                <PressableScale haptic="select" style={{ flex: 1 }} onPress={() => onOpen(r.id)} accessibilityLabel={`Open ${r.request_no}`}>
                  <Text style={[styles.reqNo, { color: colors.primary }]}>{r.request_no}</Text>
                  <Text style={[styles.purpose, { color: colors.textPrimary }]} numberOfLines={2}>
                    {r.purpose || 'No description provided'}
                  </Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {r.property?.name || '—'} • {r.requester?.full_name || r.requester?.email || '—'} • {pettyCashDate(r.created_at)}
                  </Text>
                </PressableScale>
                <StatusPill status={r.status} label={statusLabel} />
              </View>
              {step ? <Text style={[styles.step, { color: colors.textSecondary }]}>● {step}</Text> : null}
              <View style={styles.amounts}>
                <View style={styles.amountCell}>
                  <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>Requested</Text>
                  <Text style={[styles.amountValue, { color: colors.textPrimary }]}>{formatINR(r.amount_requested)}</Text>
                </View>
                <View style={styles.amountCell}>
                  <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>Allocated</Text>
                  {tab === 'allocations' && can.allocate ? (
                    <TextInput
                      accessibilityLabel={`Allocated amount ${r.request_no}`}
                      value={amounts[r.id] ?? String(r.amount_requested)}
                      onChangeText={(v) => setAmounts((prev) => ({ ...prev, [r.id]: v }))}
                      keyboardType="decimal-pad"
                      editable={!busy}
                      style={[styles.inlineInput, { color: colors.textPrimary, borderColor: colors.border }]}
                    />
                  ) : (
                    <Text style={[styles.amountValue, { color: colors.textPrimary }]}>
                      {formatINR(r.allocated_amount || (isPaidStage ? r.paid_amount : null) || r.amount_requested)}
                    </Text>
                  )}
                </View>
                <View style={styles.amountCell}>
                  <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>Available</Text>
                  <Text style={[styles.amountValue, { color: isPaidStage && availAmt > 0 ? colors.success : colors.textSecondary }]}>
                    {isPaidStage ? formatINR(availAmt) : '—'}
                  </Text>
                  {isPaidStage && advancePaid > 0 ? (
                    <Text style={[styles.amountLabel, { color: colors.textTertiary }]}>Spent {percentSpent}%</Text>
                  ) : null}
                </View>
              </View>
              {actionBy ? <Text style={[styles.meta, { color: colors.textSecondary }]}>Action by — {actionBy}</Text> : null}

              {can.pay ? (
                <TextInput
                  accessibilityLabel={`Payment reference ${r.request_no}`}
                  placeholder={payMode === 'Cash' ? 'Ref (optional)' : `${payMode} ref / UTR`}
                  placeholderTextColor={colors.textTertiary}
                  value={refs[r.id] || ''}
                  maxLength={100}
                  editable={!busy}
                  onChangeText={(v) => setRefs((prev) => ({ ...prev, [r.id]: v }))}
                  style={[styles.refInput, { color: colors.textPrimary, borderColor: colors.border }]}
                />
              ) : null}
              <View style={styles.actions}>
                {can.allocate ? (
                  <PcButton
                    compact
                    icon="checkmark"
                    label="Allocate"
                    disabled={busy}
                    onPress={() =>
                      confirm(`Allocate ${formatINR(Number(allocationOf(r)))} to ${r.request_no}?`, () =>
                        void actOnRow(r, 'allocate', { allocated_amount: allocationOf(r), remark: bulkRemark })
                      )
                    }
                  />
                ) : null}
                {can.approve ? (
                  <PcButton
                    compact
                    icon="checkmark"
                    label="Approve"
                    disabled={busy}
                    onPress={() =>
                      confirm(`Approve ${formatINR(r.allocated_amount || r.amount_requested)} for ${r.request_no}?`, () =>
                        void actOnRow(r, 'approve', { remark: bulkRemark })
                      )
                    }
                  />
                ) : null}
                {can.pay ? (
                  <PcButton
                    compact
                    icon="cash-outline"
                    label="Pay"
                    disabled={busy}
                    onPress={() => {
                      if (missingRefs([r]).length) {
                        toast.error(`Enter the ${payMode} reference for ${r.request_no}`);
                        return;
                      }
                      confirm(`Pay ${formatINR(payableOf(r))} to ${r.requester?.full_name || r.request_no} by ${payMode}?`, () =>
                        void actOnRow(r, 'pay', {
                          paid_mode: payMode,
                          payment_ref: (refs[r.id] || '').trim(),
                          payment_date: payDate,
                          remark: bulkRemark,
                          documents: [],
                        })
                      );
                    }}
                  />
                ) : null}
                {can.allocate || can.approve ? (
                  <>
                    <PcButton compact tone="warning" icon="arrow-undo-outline" label="Send back" disabled={busy} onPress={() => askReason(r, 'send_back')} />
                    <PcButton compact tone="danger" icon="close" label="Reject" disabled={busy} onPress={() => askReason(r, 'reject')} />
                  </>
                ) : null}
                <PcButton compact tone="secondary" icon="eye-outline" label="Track" onPress={() => onOpen(r.id)} />
              </View>
            </PcCard>
          );
        })
      )}

      {busy ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 8 }} /> : null}
      <View style={styles.pager}>
        <PcButton compact tone="secondary" icon="chevron-back" label="Previous" disabled={q.isFetching || page <= 1} onPress={() => { setPage((p) => p - 1); setSelected([]); }} />
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          Page {page} of {pages}
        </Text>
        <PcButton compact tone="secondary" icon="chevron-forward" label="Next" disabled={q.isFetching || page >= pages} onPress={() => { setPage((p) => p + 1); setSelected([]); }} />
      </View>
      {reason.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  smallLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4, marginBottom: 6 },
  bulkRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  help: { fontSize: 11, marginTop: 8, lineHeight: 16 },
  rowHead: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  check: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  reqNo: { fontSize: 14, fontWeight: '800' },
  purpose: { fontSize: 14, marginTop: 2 },
  meta: { fontSize: 12, marginTop: 4 },
  step: { fontSize: 11, fontWeight: '700', marginTop: 8 },
  amounts: { flexDirection: 'row', gap: 10, marginTop: 10 },
  amountCell: { flex: 1 },
  amountLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  amountValue: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  inlineInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, fontSize: 14, fontWeight: '700', marginTop: 2 },
  refInput: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, marginTop: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 24 },
});
