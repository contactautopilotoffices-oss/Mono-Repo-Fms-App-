/**
 * Petty Cash request detail — mobile counterpart of web components/pettyCash/WorkflowRequestDetail.tsx.
 *
 * Same action rules as web (the database decides; these only decide which buttons to offer):
 *   allocate / approve      assigned allocator / approver of a v2 request, not the requester
 *   send_back / reject      same people, reason required
 *   pay                     accounts (canDisburse, not the requester), status approved
 *   close                   accounts, status settlement_submitted
 *   return                  accounts, paid / settlement_submitted with balance (v2) or unaccounted (v1) > 0
 *   resubmit / submit       requester, sent_back / draft (submit also offers Save Draft → save_draft)
 *   settle                  requester, paid / settlement_submitted, wallet credit present, no pending cancel,
 *                           and zero balance (v2) — v1 settles with bills
 *   cancel                  requester before payment; or v2 paid with nothing spent (accounts then confirms the cash)
 *   reassign                routing admins, submitted / pending_approval / sent_back
 * Historical reimbursements show no actions. Every PATCH sends `expected_version: request.version`.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import IconButton from '@/components/ui/IconButton';
import AppSheet from '@/components/ui/AppSheet';
import DropdownPicker from '@/components/ui/DropdownPicker';
import PressableScale from '@/components/ui/PressableScale';
import ThemedRefreshControl from '@/components/ui/ThemedRefreshControl';
import { ErrorState, LoadingState, EmptyState } from '@/components/ui/StateViews';
import { ChipRow, PcButton, PcCard, PcField, PcLabel, PcNotice, StatusPill } from '@/components/petty-cash/PcBits';
import ProofPicker from '@/components/petty-cash/ProofPicker';
import ExpenseCard from '@/components/petty-cash/ExpenseCard';
import { useReasonPrompt } from '@/components/petty-cash/ReasonSheet';
import { PC_KEYS, openPettyCashDocument, usePettyCashContext } from '@/components/petty-cash/usePettyCash';
import {
  pettyCashService,
  formatINR,
  pettyCashDate,
  pettyCashToday,
  PC_PAYMENT_MODES,
  PC_STATUS_META,
  type PettyCashAssignment,
  type PettyCashExpense,
  type PettyCashUpload,
} from '@/services/pettyCashService';

type ActionDef = { key: string; label: string; primary?: boolean; danger?: boolean };

export default function PettyCashDetailScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const requestId = String(id || '');
  const ctxQ = usePettyCashContext();
  const context = ctxQ.data;
  const org = context?.organization_id || '';

  const q = useServerQuery(PC_KEYS.detail(org, requestId), () => pettyCashService.getRequest(requestId, org), {
    enabled: !!org && !!requestId,
    staleTime: 10 * 1000,
  });
  const detail = q.data;

  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [action, setAction] = useState('');
  const [proofs, setProofs] = useState<PettyCashUpload[]>([]);
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [remark, setRemark] = useState('');
  const [paidMode, setPaidMode] = useState(PC_PAYMENT_MODES[0]);
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentDate, setPaymentDate] = useState(pettyCashToday());
  const [billDate, setBillDate] = useState('');
  const [vendor, setVendor] = useState('');
  const [legacyAmounts, setLegacyAmounts] = useState<Record<string, string>>({});
  const [replaces, setReplaces] = useState<Record<string, string>>({});
  const [routing, setRouting] = useState<PettyCashAssignment[] | null>(null);
  const [routingError, setRoutingError] = useState('');
  const [reAllocator, setReAllocator] = useState('');
  const [reApprover, setReApprover] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'Operation' | 'Client'>('all');
  const [showVision, setShowVision] = useState(false);
  const reason = useReasonPrompt();

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: PC_KEYS.all });
  };
  const { refreshing, onRefresh } = usePullToRefresh(refresh);

  const r = detail?.request;
  const me = context?.user_id;
  const owner = !!r && r.requester_id === me;
  const canAllocate = r?.workflow_version === 2 && r.status === 'submitted' && r.assigned_allocator_id === me && !owner;
  const canApprove = r?.workflow_version === 2 && r.status === 'pending_approval' && r.assigned_approver_id === me && !owner;
  const finance = !!context?.caps.canDisburse && !!r && !owner;
  const funded = !!r && ['paid', 'settlement_submitted', 'closed'].includes(r.status);
  const missingCredit = !!(r?.workflow_version === 2 && funded && Number(r.paid_amount) > 0 && detail?.wallet && detail.wallet.received === 0);
  const cancelPending = !!(r?.cancel_requested_at && r.status === 'paid');
  const nothingSpent = !(detail?.expenses || []).some((e) => e.review_status !== 'withdrawn');

  const actions: ActionDef[] = [];
  if (r && context) {
    if (canAllocate) actions.push({ key: 'allocate', label: 'Allocate Cash', primary: true });
    if (canApprove) actions.push({ key: 'approve', label: 'Approve Allocation', primary: true });
    if (canAllocate || canApprove) actions.push({ key: 'send_back', label: 'Send Back' }, { key: 'reject', label: 'Reject', danger: true });
    if (finance && r.status === 'approved') actions.push({ key: 'pay', label: 'Mark Disbursed / Paid', primary: true });
    if (finance && r.status === 'settlement_submitted') actions.push({ key: 'close', label: 'Review and Close', primary: true });
    if (
      finance &&
      ['paid', 'settlement_submitted'].includes(r.status) &&
      (r.workflow_version === 2 ? detail?.balance || 0 : detail?.reconciliation?.unaccounted || 0) > 0
    ) {
      actions.push({ key: 'return', label: 'Confirm Returned Cash' });
    }
    if (owner && r.status === 'sent_back') actions.push({ key: 'resubmit', label: 'Correct and Resubmit', primary: true });
    if (owner && r.status === 'draft') actions.push({ key: 'submit', label: 'Edit or Submit Draft', primary: true });
    if (owner && !missingCredit && !cancelPending && ['paid', 'settlement_submitted'].includes(r.status) && (!detail?.balance || r.workflow_version === 1)) {
      actions.push({ key: 'settle', label: 'Submit Reconciliation', primary: true });
    }
    if (owner && ['draft', 'submitted', 'pending_approval', 'sent_back', 'approved'].includes(r.status)) {
      actions.push({ key: 'cancel', label: 'Cancel Request', danger: true });
    }
    if (owner && r.workflow_version === 2 && r.status === 'paid' && !cancelPending && !missingCredit && nothingSpent) {
      actions.push({ key: 'cancel', label: 'Cancel Request (return cash)', danger: true });
    }
    if (context.caps.canManageRouting && ['submitted', 'pending_approval', 'sent_back'].includes(r.status)) {
      actions.push({ key: 'reassign', label: 'Reassign Routing' });
    }
    if (r.request_type === 'reimbursement') actions.length = 0;
  }

  const requestedAmt = r ? Number(r.amount_requested) : 0;
  const approvedAmt = r ? Number(r.approved_amount || r.allocated_amount || 0) : 0;
  const paidAmt = r ? Number(r.paid_amount || detail?.wallet?.received || 0) : 0;
  const currentBalance = detail?.balance ?? paidAmt - Number(r?.actual_spent || 0);
  const spentAmt = detail?.wallet?.spent ?? Number(r?.actual_spent || 0);
  const percentSpent = paidAmt > 0 ? Math.min(100, Math.round((spentAmt / paidAmt) * 100)) : 0;
  const status = r?.status || 'draft';
  const canRecordExpense = owner && r?.workflow_version === 2 && ['paid', 'settlement_submitted'].includes(status) && !cancelPending;

  const stages = r
    ? [
        { id: 'requested', title: '1. Submitted', actor: r.requester?.full_name || 'Requester', meta: pettyCashDate(r.created_at), done: status !== 'draft', active: status === 'draft', failed: status === 'cancelled' },
        {
          id: 'allocated',
          title: '2. Allocated',
          actor: r.assigned_allocator?.full_name || 'Allocator',
          meta: r.allocated_amount ? formatINR(r.allocated_amount) : 'Pending',
          done: ['pending_approval', 'approved', 'paid', 'settlement_submitted', 'closed'].includes(status),
          active: status === 'submitted',
          failed: status === 'rejected' || (status === 'sent_back' && !r.allocated_amount),
        },
        {
          id: 'approved',
          title: '3. Approved',
          actor: r.assigned_approver?.full_name || 'Approver',
          meta: r.approved_amount ? formatINR(r.approved_amount) : 'Pending',
          done: ['approved', 'paid', 'settlement_submitted', 'closed'].includes(status),
          active: status === 'pending_approval',
          failed: status === 'rejected',
        },
        {
          id: 'disbursed',
          title: '4. Disbursed',
          actor: 'Treasury / Finance',
          meta: r.payment_date ? pettyCashDate(r.payment_date) : r.paid_mode || 'Pending',
          done: ['paid', 'settlement_submitted', 'closed'].includes(status),
          active: status === 'approved',
          failed: false,
        },
        {
          id: 'settled',
          title: '5. Reconciled',
          actor: 'Audit & Close',
          meta: status === 'closed' ? 'Closed' : currentBalance > 0 ? `${formatINR(currentBalance)} left` : 'Audit pending',
          done: status === 'closed',
          active: ['paid', 'settlement_submitted'].includes(status),
          failed: false,
        },
      ]
    : [];

  const visionScans = useMemo(() => (detail?.activity || []).filter((a) => a.action === 'vision_ocr_scan'), [detail?.activity]);
  const visionUsage = useMemo(() => {
    if (!visionScans.length) return null;
    const sum = (k: string) => visionScans.reduce((s, a) => s + Number(a.metadata?.[k] || 0), 0);
    const totalTokens = sum('total_tokens');
    return {
      count: visionScans.length,
      totalTokens,
      promptTokens: sum('prompt_tokens'),
      completionTokens: sum('completion_tokens'),
      model: visionScans[0]?.metadata?.model || 'glm-5.3-flash',
      costInr: (totalTokens / 1000) * 0.04,
    };
  }, [visionScans]);

  const openAction = (key: string) => {
    if (!r) return;
    setAction(key);
    setProofs([]);
    setRemark('');
    setAmount(String(r.amount_requested ?? ''));
    setPurpose(r.purpose || '');
    setPropertyId(context?.properties.some((p) => p.id === r.property_id) ? r.property_id : context?.properties.length === 1 ? context.properties[0].id : '');
    setPaidMode(PC_PAYMENT_MODES[0]);
    setPaymentRef('');
    setPaymentDate(pettyCashToday());
    setBillDate('');
    setVendor('');
    setLegacyAmounts({});
    setReplaces({});
    if (key === 'reassign') {
      setRouting(null);
      setRoutingError('');
      pettyCashService
        .getAssignments(org)
        .then((data) => {
          const rows = data.assignments.filter((row) => row.property_id === r.property_id && row.is_primary && row.user_id !== r.requester_id);
          setRouting(rows);
          setReAllocator(rows.find((row) => row.kind === 'allocator')?.user_id || '');
          setReApprover(rows.find((row) => row.kind === 'approver')?.user_id || '');
        })
        .catch((e) => {
          setRouting([]);
          setRoutingError(friendlyError(e, 'Could not load routing'));
        });
    }
  };

  const remarkRequired = ['send_back', 'reject', 'return'].includes(action) || (action === 'cancel' && r?.status === 'paid');
  const amountMax =
    action === 'allocate'
      ? Number(r?.amount_requested)
      : action === 'return'
        ? Number(r?.workflow_version === 2 ? detail?.balance : detail?.reconciliation?.unaccounted)
        : undefined;
  const legacySettle = action === 'settle' && r?.workflow_version === 1;
  const amountNeeded = ['allocate', 'return', 'resubmit', 'submit'].includes(action);
  const formValid =
    (!remarkRequired || remark.trim().length > 0) &&
    (!amountNeeded || (Number(amount) >= 0.01 && (amountMax === undefined || Number(amount) <= amountMax))) &&
    (!['resubmit', 'submit'].includes(action) || (purpose.trim().length > 0 && (context?.properties.length === 1 || !!propertyId))) &&
    (action !== 'pay' || /^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) &&
    (action !== 'reassign' || (!!reAllocator && !!reApprover)) &&
    (!legacySettle || !proofs.length || (!!billDate && !!vendor.trim() && proofs.every((p) => Number(legacyAmounts[p.upload_id]) >= 0.01)));

  const submitAction = async (draft = false) => {
    if (!r || !context) return;
    setBusy(true);
    const body: Record<string, unknown> = { remark: remark.trim(), documents: proofs };
    const finalAction = action === 'submit' && draft ? 'save_draft' : action;
    if (action === 'allocate') body.allocated_amount = amount;
    if (action === 'pay') {
      body.paid_mode = paidMode;
      body.payment_ref = paymentRef;
      body.payment_date = paymentDate;
    }
    if (action === 'return') body.amount_returned = amount;
    if (action === 'resubmit' || action === 'submit') {
      body.amount_requested = amount;
      body.purpose = purpose;
      body.property_id = propertyId || context.properties[0]?.id;
    }
    if (action === 'reassign') {
      body.reassign_allocator_id = reAllocator;
      body.reassign_approver_id = reApprover;
    }
    if (legacySettle) {
      body.documents = proofs.map((p) => ({
        ...p,
        amount: legacyAmounts[p.upload_id],
        bill_date: billDate,
        vendor,
        replaces_document_id: replaces[p.upload_id] || undefined,
      }));
    }
    try {
      await pettyCashService.applyAction(r, finalAction, body);
      toast.success(`${r.request_no} updated`);
      setAction('');
      setProofs([]);
      await refresh();
    } catch (e) {
      toast.error(friendlyError(e, 'Action failed'));
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const withdrawExpense = (entry: PettyCashExpense) =>
    reason.ask(
      {
        title: `Withdraw ${formatINR(entry.amount)} expense`,
        subtitle: `"${entry.description || entry.vendor}" — its amount goes back to the wallet and must be returned to accounts.`,
        label: 'Reason',
        confirmLabel: 'Withdraw',
        danger: true,
      },
      async (text) => {
        setBusy(true);
        try {
          await pettyCashService.updateExpense(entry.id, { organization_id: org, action: 'withdraw', remark: text });
          toast.success('Expense withdrawn');
          await refresh();
        } catch (e) {
          toast.error(friendlyError(e, 'Withdraw failed'));
        } finally {
          setBusy(false);
        }
      }
    );

  const reviewExpense = async (expenseId: string, reviewStatus: 'accepted' | 'rejected', text?: string) => {
    setBusy(true);
    try {
      await pettyCashService.updateExpense(expenseId, { organization_id: org, review_status: reviewStatus, ...(text ? { remark: text } : {}) });
      toast.success(reviewStatus === 'accepted' ? 'Accepted' : 'Rejected');
      await refresh();
    } catch (e) {
      toast.error(friendlyError(e, 'Review failed'));
    } finally {
      setBusy(false);
    }
  };

  const goRecordExpense = (correctionId?: string) =>
    router.push({ pathname: '/petty-cash/record-expense', params: { requestId, ...(correctionId ? { correctionId } : {}) } } as any);

  // ---------------------------------------------------------------- render
  const header = (
    <View style={styles.header}>
      <IconButton icon="arrow-back" accessibilityLabel="Back" onPress={() => router.back()} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{r?.request_no || 'Petty cash request'}</Text>
        {r ? (
          <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={1}>
            {r.property?.name || 'Assigned Property'} • {pettyCashDate(r.created_at)}
          </Text>
        ) : null}
      </View>
      {r ? <StatusPill status={r.status} /> : null}
    </View>
  );

  if ((ctxQ.isLoading && !context) || (q.isLoading && !detail)) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        {header}
        <LoadingState variant="detail" />
      </SafeAreaView>
    );
  }
  if (!context || !detail || !r) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        {header}
        <ErrorState error={q.error || ctxQ.error} fallback="Could not load request" onRetry={() => (context ? q.refetch() : ctxQ.refetch())} />
      </SafeAreaView>
    );
  }

  const reqExpenses = detail.expenses || [];
  const opTotal = reqExpenses.filter((e) => (e.spend_mode || 'Operation') === 'Operation').reduce((s, e) => s + Number(e.amount || 0), 0);
  const clientTotal = reqExpenses.filter((e) => e.spend_mode === 'Client').reduce((s, e) => s + Number(e.amount || 0), 0);
  const filteredExpenses = reqExpenses
    .filter((e) => modeFilter === 'all' || (e.spend_mode || 'Operation') === modeFilter)
    .map((e) => ({ ...e, documents: e.documents && e.documents.length ? e.documents : (detail.documents || []).filter((d) => d.expense_id === e.id).map((d) => ({ id: d.id, file_name: d.file_name || 'Bill', file_type: d.file_type, superseded_by: d.superseded_by })) }));
  const standaloneDocs = (detail.documents || []).filter((d) => !d.expense_id);
  const activity = detail.activity.filter((a) => a.action !== 'vision_ocr_scan' || context.caps.isAdmin);
  const actionLabel = actions.find((a) => a.key === action)?.label || action;
  const rejectedBills = detail.documents.filter((d) => d.stage === 'settlement' && d.review_status === 'rejected' && !d.superseded_by);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      {header}
      <ScrollView contentContainerStyle={styles.scroll} refreshControl={<ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <PcCard>
          <Text style={[styles.meta, { color: colors.textSecondary }]}>
            Requested by <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{r.requester?.full_name || r.requester?.email}</Text>
            {r.property?.code ? ` • ${r.property.code}` : ''}
          </Text>
          {r.workflow_version === 1 ? <Text style={[styles.legacy, { color: colors.warning }]}>Legacy v1</Text> : null}
        </PcCard>

        {/* Lifecycle pipeline */}
        <PcCard>
          <Text style={[styles.section, { color: colors.textSecondary }]}>LIFECYCLE PIPELINE</Text>
          {stages.map((s, i) => {
            const c = s.done ? colors.success : s.active ? colors.primary : s.failed ? colors.error : colors.textTertiary;
            return (
              <View key={s.id} style={styles.stageRow}>
                <View style={styles.stageRail}>
                  <Ionicons name={s.done ? 'checkmark-circle' : s.failed ? 'close-circle' : s.active ? 'radio-button-on' : 'ellipse-outline'} size={20} color={c} />
                  {i < stages.length - 1 ? <View style={[styles.stageLine, { backgroundColor: colors.border }]} /> : null}
                </View>
                <View style={{ flex: 1, paddingBottom: 10 }}>
                  <Text style={[styles.stageTitle, { color: colors.textPrimary }]}>
                    {s.title}
                    {s.active ? <Text style={{ color: colors.primary }}>  • Active</Text> : null}
                  </Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>
                    {s.actor} • {s.meta}
                  </Text>
                </View>
              </View>
            );
          })}
          <View style={[styles.guide, { backgroundColor: colors.background, borderColor: status === 'rejected' || status === 'sent_back' ? colors.error : colors.border }]}>
            <Text style={[styles.guideTitle, { color: colors.textPrimary }]}>
              {status === 'submitted' && `Waiting for ${r.assigned_allocator?.full_name || 'Allocator'} to assign limit`}
              {status === 'pending_approval' && `Waiting for ${r.assigned_approver?.full_name || 'Approver'} to approve ${formatINR(r.allocated_amount)}`}
              {status === 'approved' && 'Sanctioned · Waiting for Disbursal'}
              {status === 'paid' && currentBalance > 0 && `${formatINR(currentBalance)} Remaining to Spend`}
              {status === 'paid' && currentBalance <= 0 && 'Float Fully Spent · Ready for Reconciliation'}
              {status === 'settlement_submitted' && 'Settlement Submitted · In Audit'}
              {status === 'closed' && 'Settled & Closed'}
              {status === 'sent_back' && 'Action Required: Revision Requested'}
              {status === 'rejected' && 'Request Declined'}
              {status === 'draft' && 'Draft — not yet submitted'}
              {status === 'cancelled' && 'Cancelled'}
            </Text>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {status === 'submitted' && `Request submitted for ${formatINR(requestedAmt)}. Allocator will review and assign approved budget limit.`}
              {status === 'pending_approval' && `Allocated at ${formatINR(r.allocated_amount)}. Awaiting final approval before funds can be released.`}
              {status === 'approved' && `Sanctioned for ${formatINR(approvedAmt || requestedAmt)}. Treasury / Accounts team must record payment and disburse funds.`}
              {status === 'paid' && currentBalance > 0 && `Advance disbursed in ${r.paid_mode || 'Cash'} on ${pettyCashDate(r.payment_date || r.paid_at)}. Requester can record daily expenses and upload receipts below.`}
              {status === 'paid' && currentBalance <= 0 && 'All allocated funds have been spent. Requester can now submit reconciliation for finance audit review.'}
              {status === 'settlement_submitted' && 'Requester has submitted expense reconciliation. Finance team must audit the bills and close the request.'}
              {status === 'closed' && 'All expenses have been reviewed, receipts audited, and the request lifecycle is complete.'}
              {status === 'sent_back' && `Remarks: “${r.approval_remarks || r.remarks || 'Please revise purpose/amount'}”`}
              {status === 'rejected' && `Remarks: “${r.approval_remarks || r.remarks || 'Declined'}”`}
            </Text>
          </View>
        </PcCard>

        {/* KPIs */}
        <View style={styles.kpis}>
          {[
            { label: 'Requested', value: requestedAmt, sub: 'Initial estimate' },
            { label: 'Sanctioned', value: approvedAmt || requestedAmt, sub: r.approved_amount ? 'Approved limit' : r.allocated_amount ? 'Allocated limit' : 'Under review' },
            { label: 'Disbursed', value: paidAmt, sub: r.paid_mode ? `${r.paid_mode} • ${pettyCashDate(r.payment_date || r.paid_at)}` : 'Pending payment' },
            { label: 'Remaining Float', value: currentBalance, sub: paidAmt > 0 ? `Spent ${formatINR(spentAmt)} (${percentSpent}%)` : '—' },
          ].map((k) => (
            <View key={k.label} style={[styles.kpi, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.kpiLabel, { color: colors.textTertiary }]}>{k.label}</Text>
              <Text style={[styles.kpiValue, { color: k.label === 'Remaining Float' && currentBalance > 0 ? colors.success : colors.textPrimary }]}>{formatINR(k.value)}</Text>
              <Text style={[styles.kpiSub, { color: colors.textTertiary }]} numberOfLines={2}>
                {k.sub}
              </Text>
            </View>
          ))}
        </View>

        <PcCard>
          <Text style={[styles.section, { color: colors.textSecondary }]}>PURPOSE & JUSTIFICATION</Text>
          <Text style={[styles.body, { color: colors.textPrimary }]}>{r.purpose || 'No purpose description provided.'}</Text>
          <Text style={[styles.meta, { color: colors.textSecondary }]}>
            {[r.category && `Category: ${r.category}`, r.department && `Dept: ${r.department}`, r.payment_ref && `Payment Ref: ${r.payment_ref}`, r.recipient_name && `Custodian: ${r.recipient_name}`]
              .filter(Boolean)
              .join(' • ')}
          </Text>
        </PcCard>

        {missingCredit ? (
          <PcNotice tone="error" text="This request is marked Paid, but its wallet credit is missing. Accounts must verify the payment record before you can record spending." />
        ) : null}
        {cancelPending ? (
          <PcNotice
            tone="warning"
            text={`Cancellation pending${r.cancel_reason ? ` (${r.cancel_reason})` : ''}. ${
              owner
                ? `Return ${formatINR(detail.balance || 0)} to accounts. The request is cancelled once accounts confirms the cash.`
                : `Collect ${formatINR(detail.balance || 0)} from the requester and use Confirm Returned Cash; the request is then cancelled.`
            }`}
          />
        ) : null}

        {/* Actions */}
        {actions.length || canRecordExpense ? (
          <View style={styles.actions}>
            {actions.map((a) => (
              <PcButton key={`${a.key}-${a.label}`} label={a.label} tone={a.primary ? 'primary' : a.danger ? 'danger' : 'secondary'} disabled={busy} onPress={() => openAction(a.key)} />
            ))}
            {canRecordExpense ? (
              <PcButton
                tone="secondary"
                icon="sparkles-outline"
                label="Record Expense (AI OCR)"
                disabled={busy || missingCredit || currentBalance <= 0}
                onPress={() => goRecordExpense()}
              />
            ) : null}
          </View>
        ) : null}

        {/* Vision AI usage (org admins) */}
        {context.caps.isAdmin && visionUsage ? (
          <PcCard>
            <PressableScale haptic="select" onPress={() => setShowVision((v) => !v)} style={styles.visionHead}>
              <Ionicons name="sparkles" size={16} color={colors.primary} />
              <Text style={[styles.section, { color: colors.textSecondary, flex: 1, marginBottom: 0 }]}>VISION MODEL USAGE • {visionUsage.model}</Text>
              <Ionicons name={showVision ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
            </PressableScale>
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              {visionUsage.count} scans • {visionUsage.totalTokens.toLocaleString()} tokens (prompt {visionUsage.promptTokens.toLocaleString()}, completion{' '}
              {visionUsage.completionTokens.toLocaleString()}) • Est. ₹{visionUsage.costInr.toFixed(3)}
            </Text>
            {showVision
              ? visionScans.map((s, i) => (
                  <Text key={s.id || i} style={[styles.meta, { color: colors.textSecondary }]}>
                    {s.metadata?.file_name || 'Receipt Image'}
                    {s.metadata?.extracted_amount ? ` • ₹${s.metadata.extracted_amount}` : ''} • {s.metadata?.total_tokens || 0} tokens • {s.metadata?.confidence || 80}% conf
                  </Text>
                ))
              : null}
          </PcCard>
        ) : null}

        {/* Expenses */}
        <Text style={[styles.section, { color: colors.textSecondary }]}>EXPENSES & RECEIPT AUDITS</Text>
        <Text style={[styles.meta, { color: colors.textSecondary, marginBottom: 8 }]}>
          {reqExpenses.length} {reqExpenses.length === 1 ? 'expense' : 'expenses'} recorded
          {reqExpenses.length ? ` (Op: ${formatINR(opTotal)} · Client: ${formatINR(clientTotal)})` : ''}
        </Text>
        {reqExpenses.length ? (
          <>
            <ChipRow<'all' | 'Operation' | 'Client'> options={['all', 'Operation', 'Client']} labels={{ all: 'All', Operation: 'Op', Client: 'Client' }} value={modeFilter} onChange={setModeFilter} />
            <View style={{ height: 10 }} />
          </>
        ) : null}
        {!filteredExpenses.length ? (
          <EmptyState compact icon="receipt-outline" title="No expenses recorded" message="Record any amount up to the remaining cash. Add bills or receipts if available." />
        ) : (
          filteredExpenses.map((e) => (
            <ExpenseCard
              key={e.id}
              expense={e}
              org={org}
              busy={busy}
              onCorrect={owner ? (entry) => goRecordExpense(entry.id) : undefined}
              onWithdraw={(owner || finance) && r.status !== 'closed' ? withdrawExpense : undefined}
              onReview={
                finance && r.status !== 'closed'
                  ? (expenseId, reviewStatus) => {
                      if (reviewStatus === 'rejected') {
                        reason.ask({ title: 'Reject proof', label: 'Reason for rejecting proof', confirmLabel: 'Reject', danger: true }, (text) =>
                          void reviewExpense(expenseId, 'rejected', text)
                        );
                      } else {
                        void reviewExpense(expenseId, 'accepted');
                      }
                    }
                  : undefined
              }
            />
          ))
        )}

        {standaloneDocs.length ? (
          <PcCard>
            <Text style={[styles.section, { color: colors.textSecondary }]}>ATTACHED DOCUMENTS & DISBURSAL PROOFS</Text>
            {standaloneDocs.map((d) => (
              <View key={d.id} style={{ marginBottom: 6 }}>
                <PressableScale haptic="select" style={styles.docRow} onPress={() => openPettyCashDocument(org, d.id, d.file_name)}>
                  <Ionicons name="open-outline" size={15} color={colors.primary} />
                  <Text style={[styles.docText, { color: colors.primary }]} numberOfLines={1}>
                    {d.stage} proof: {d.file_name}
                  </Text>
                </PressableScale>
                {r.workflow_version === 1 && d.stage === 'settlement' ? (
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>
                    {formatINR(d.amount)} • {d.superseded_by ? 'Superseded' : d.review_status} {d.review_remarks || ''}
                  </Text>
                ) : null}
              </View>
            ))}
          </PcCard>
        ) : null}

        {/* Timeline */}
        <Text style={[styles.section, { color: colors.textSecondary, marginTop: 8 }]}>LIFECYCLE AUDIT TRAIL</Text>
        {activity.map((a, idx) => {
          const amt =
            a.action === 'allocate'
              ? a.metadata?.after?.allocated_amount
              : a.action === 'approve'
                ? a.metadata?.after?.approved_amount
                : a.action === 'pay'
                  ? a.metadata?.after?.paid_amount
                  : undefined;
          return (
            <View key={a.id || idx} style={styles.tlRow}>
              <View style={styles.stageRail}>
                <View style={[styles.tlDot, { backgroundColor: a.action === 'vision_ocr_scan' ? '#6366F1' : colors.primary }]} />
                {idx < activity.length - 1 ? <View style={[styles.stageLine, { backgroundColor: colors.border }]} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: 12 }}>
                <Text style={[styles.tlTitle, { color: colors.textPrimary }]}>
                  {a.action === 'vision_ocr_scan' ? 'Vision AI Receipt OCR' : a.action.replace(/_/g, ' ')}
                  {amt != null ? `  ${formatINR(amt)}` : ''}
                  {a.action === 'vision_ocr_scan' ? `  • ${a.metadata?.total_tokens || 0} tokens` : ''}
                </Text>
                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                  By {a.actor?.full_name || 'System'} •{' '}
                  {new Date(a.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}
                </Text>
                {a.remark ? <Text style={[styles.meta, { color: colors.textPrimary }]}>“{a.remark}”</Text> : null}
              </View>
            </View>
          );
        })}
      </ScrollView>

      {/* Action form */}
      <AppSheet
        visible={!!action}
        onClose={() => !busy && !uploading && setAction('')}
        dismissible={!busy && !uploading}
        title={actionLabel}
        subtitle={r.request_no}
        footer={
          <View style={styles.footer}>
            <PcButton tone="secondary" label="Cancel" disabled={busy} onPress={() => setAction('')} style={{ flex: 1 }} />
            {action === 'submit' ? (
              <PcButton tone="secondary" label="Save Draft" disabled={busy || uploading} onPress={() => void submitAction(true)} style={{ flex: 1 }} />
            ) : null}
            <PcButton
              tone={['reject', 'cancel'].includes(action) ? 'danger' : 'primary'}
              label={busy ? 'Processing…' : 'Confirm Action'}
              busy={busy}
              disabled={busy || uploading || !formValid || (action === 'submit' && !context.wallet.can_request)}
              onPress={() => {
                if (action === 'reject' || action === 'cancel') {
                  Alert.alert(`${actionLabel}?`, r.request_no, [
                    { text: 'Back', style: 'cancel' },
                    { text: actionLabel, style: 'destructive', onPress: () => void submitAction() },
                  ]);
                } else {
                  void submitAction();
                }
              }}
              style={{ flex: 1.3 }}
            />
          </View>
        }
      >
        {amountNeeded ? (
          <PcField
            label="Amount (₹)"
            required
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            hint={amountMax !== undefined ? `Up to ${formatINR(amountMax)}` : undefined}
          />
        ) : null}
        {action === 'resubmit' || action === 'submit' ? (
          <>
            <PcField label="Purpose" required value={purpose} onChangeText={setPurpose} multiline maxLength={2000} />
            {context.properties.length === 1 ? (
              <Text style={[styles.meta, { color: colors.textSecondary, marginBottom: 12 }]}>
                Property: <Text style={{ fontWeight: '700' }}>{context.properties[0].name}</Text>
              </Text>
            ) : (
              <View style={{ marginBottom: 12 }}>
                <PcLabel required>Property</PcLabel>
                <DropdownPicker value={propertyId} options={context.properties.map((p) => ({ id: p.id, name: p.name }))} onSelect={setPropertyId} placeholder="Select assigned property" modalTitle="Property" />
              </View>
            )}
            <ProofPicker org={org} value={proofs} onChange={setProofs} disabled={busy} onBusyChange={setUploading} />
            {action === 'submit' && context.wallet.blocker ? <PcNotice tone="warning" text={`Submission unavailable: ${context.wallet.blocker}. You can save a draft.`} /> : null}
          </>
        ) : null}
        {action === 'reassign' ? (
          routing === null ? (
            <Text style={[styles.meta, { color: colors.textSecondary }]}>Loading configured actors…</Text>
          ) : (
            <>
              <Text style={[styles.meta, { color: colors.textSecondary, marginBottom: 10 }]}>
                Assign the configured allocator and approver. This restarts allocation and preserves earlier decisions in the timeline.
              </Text>
              {routingError ? <PcNotice tone="error" text={routingError} /> : null}
              <PcLabel required>Assigned allocator</PcLabel>
              <DropdownPicker
                value={reAllocator}
                options={routing.filter((x) => x.kind === 'allocator').map((x) => ({ id: x.user_id, name: x.user?.full_name || x.user?.email || x.user_id }))}
                onSelect={setReAllocator}
                placeholder="Select configured allocator"
                modalTitle="Allocator"
              />
              <View style={{ height: 12 }} />
              <PcLabel required>Assigned approver</PcLabel>
              <DropdownPicker
                value={reApprover}
                options={routing.filter((x) => x.kind === 'approver').map((x) => ({ id: x.user_id, name: x.user?.full_name || x.user?.email || x.user_id }))}
                onSelect={setReApprover}
                placeholder="Select configured approver"
                modalTitle="Approver"
              />
              <View style={{ height: 12 }} />
            </>
          )
        ) : null}
        {action === 'approve' ? (
          <PcNotice
            text={`Approve allocation of ${formatINR(r.workflow_version === 2 ? r.allocated_amount : r.amount_requested)}. To alter the sanctioned amount, choose "Send Back" to request changes from the allocator.`}
          />
        ) : null}
        {action === 'pay' ? (
          <>
            <PcNotice text={`Confirm that payment of ${formatINR(r.approved_amount)} has already been disbursed. This credits the requester's float wallet.`} />
            <PcField label="Payment Date (YYYY-MM-DD)" required value={paymentDate} onChangeText={setPaymentDate} maxLength={10} hint={`Not after ${pettyCashToday()}`} />
            <PcLabel>Payment Mode</PcLabel>
            <ChipRow options={PC_PAYMENT_MODES} value={paidMode} onChange={setPaidMode} />
            <View style={{ height: 12 }} />
            <PcField label="Payment Reference / UTR" value={paymentRef} onChangeText={setPaymentRef} placeholder="e.g. UPI Ref / Cheque No / Voucher ID" />
            <ProofPicker org={org} value={proofs} onChange={setProofs} disabled={busy} onBusyChange={setUploading} label="Payment Receipt / Proof (optional)" />
          </>
        ) : null}
        {legacySettle ? (
          <>
            <PcField label="Bill Date (YYYY-MM-DD)" required={!!proofs.length} value={billDate} onChangeText={setBillDate} maxLength={10} />
            <PcField label="Vendor" required={!!proofs.length} value={vendor} onChangeText={setVendor} />
            <ProofPicker org={org} value={proofs} onChange={setProofs} disabled={busy} onBusyChange={setUploading} />
            {proofs.map((p) => (
              <View key={p.upload_id}>
                <PcField
                  label={`${p.file_name}: Bill amount (₹)`}
                  required
                  value={legacyAmounts[p.upload_id] || ''}
                  onChangeText={(v) => setLegacyAmounts((prev) => ({ ...prev, [p.upload_id]: v }))}
                  keyboardType="decimal-pad"
                />
                {rejectedBills.length ? (
                  <View style={{ marginBottom: 12 }}>
                    <PcLabel>Replaces rejected bill (optional)</PcLabel>
                    <DropdownPicker
                      value={replaces[p.upload_id] || ''}
                      options={rejectedBills.map((d) => ({ id: d.id, name: `${d.file_name} — ${formatINR(d.amount)}` }))}
                      onSelect={(v) => setReplaces((prev) => ({ ...prev, [p.upload_id]: v }))}
                      allOptionLabel="New bill"
                      allOptionValue=""
                      modalTitle="Replaces"
                    />
                  </View>
                ) : null}
              </View>
            ))}
          </>
        ) : null}
        <PcField
          label="Remarks"
          required={remarkRequired}
          value={remark}
          onChangeText={setRemark}
          multiline
          maxLength={2000}
          placeholder="Add any notes or justification..."
        />
      </AppSheet>
      {reason.sheet}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  title: { fontSize: 19, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  scroll: { paddingHorizontal: 16, paddingBottom: 48 },
  section: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 8 },
  meta: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  body: { fontSize: 14, lineHeight: 20 },
  legacy: { fontSize: 11, fontWeight: '800', marginTop: 6 },
  stageRow: { flexDirection: 'row', gap: 10 },
  stageRail: { width: 20, alignItems: 'center' },
  stageLine: { width: 2, flex: 1, marginTop: 2 },
  stageTitle: { fontSize: 14, fontWeight: '700' },
  guide: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 6 },
  guideTitle: { fontSize: 13, fontWeight: '800' },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  kpi: { width: '48.5%', borderWidth: 1, borderRadius: 16, padding: 12 },
  kpiLabel: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  kpiValue: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  kpiSub: { fontSize: 11, marginTop: 2 },
  actions: { gap: 8, marginBottom: 14 },
  visionHead: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  docRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  docText: { fontSize: 13, flex: 1, textTransform: 'capitalize' },
  tlRow: { flexDirection: 'row', gap: 10 },
  tlDot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  tlTitle: { fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  footer: { flexDirection: 'row', gap: 8 },
});
