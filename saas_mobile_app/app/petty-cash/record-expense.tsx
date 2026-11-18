/**
 * Record / correct an expense — mobile counterpart of web components/pettyCash/ExpenseForm.tsx.
 *
 * Params: requestId (required), correctionId (optional: replace the proof of a rejected expense).
 * Same rules as web: amount ≤ request balance (paise-exact), bill mandatory above the property's
 * petty_cash_proof_threshold (default ₹500), otherwise a no-bill reason (≥10 chars) when nothing is attached,
 * or a "No bill" mode (web 7789010e) where a chat / WhatsApp approval screenshot is attached as proof and the reason
 * is kept (has_no_bill: true → pc_expense preserves no_bill_reason even with a document),
 * bill date not before the request date, description ≥ 3 chars, Vision AI OCR prefill, Fraud Guard
 * (exact UTR reuse in this request blocks; same amount/date/vendor only warns), one idempotency key per form.
 * Saves with POST /api/petty-cash/[id]/expenses, or PATCH /expenses/[expenseId] { action: 'correct' }.
 */
import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import IconButton from '@/components/ui/IconButton';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { ChipRow, PcButton, PcCard, PcField, PcLabel, PcNotice } from '@/components/petty-cash/PcBits';
import ProofPicker from '@/components/petty-cash/ProofPicker';
import { PC_KEYS, usePettyCashContext } from '@/components/petty-cash/usePettyCash';
import {
  pettyCashService,
  formatINR,
  pettyCashToday,
  requestDateIst,
  PC_CATEGORIES,
  PC_PAYMENT_MODES,
  type PettyCashExpense,
  type PettyCashOcrData,
  type PettyCashUpload,
} from '@/services/pettyCashService';

// Exact UTR reuse blocks; a same amount/date/vendor match only warns (two auto rides can cost the same). (web)
function findClientDuplicates(
  existingExpenses: PettyCashExpense[] | undefined,
  correction: PettyCashExpense | undefined,
  paymentRef: string,
  paymentMode: string,
  amount: string,
  vendor: string,
  expenseDate: string
): { clientDuplicate: string | null; clientSimilar: string | null } {
  const normRef = paymentRef.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const isNonCash = paymentMode !== 'Cash';
  let similar: string | null = null;
  for (const exp of existingExpenses || []) {
    if (correction && exp.id === correction.id) continue;
    if (exp.review_status === 'rejected' || exp.review_status === 'withdrawn') continue;
    const expNorm = (exp.payment_ref || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (isNonCash && exp.payment_mode !== 'Cash' && normRef && expNorm && normRef === expNorm) {
      return { clientDuplicate: `UTR '${paymentRef}' is already claimed in this request for ₹${exp.amount} (${exp.vendor}).`, clientSimilar: null };
    }
    if (!similar && amount && Number(amount) === Number(exp.amount) && expenseDate === exp.expense_date?.slice(0, 10)) {
      const normVendor = vendor.trim().toLowerCase();
      const expVendor = (exp.vendor || '').trim().toLowerCase();
      if (normVendor && expVendor && (normVendor === expVendor || normVendor.includes(expVendor) || expVendor.includes(normVendor))) {
        similar = `An expense of ₹${amount} for '${exp.vendor}' on ${expenseDate} is already recorded in this request. Save only if this is a separate purchase.`;
      }
    }
  }
  return { clientDuplicate: null, clientSimilar: similar };
}

// Web ExpenseForm "Quick reason" chips for the no-bill mode.
const NO_BILL_QUICK_REASONS = [
  { label: 'Auto / Cab', text: 'Auto / cab fare — unmetered driver gives no printed bill' },
  { label: 'Daily Wage Labor', text: 'Daily wage coolie / loading labor payment' },
  { label: 'Tea & Refreshment', text: 'Tea and pantry refreshments from local tea stall' },
  { label: 'Local Small Vendor', text: 'Emergency local hardware / stationery from unorganized shop' },
];

export default function RecordExpenseScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ requestId: string; correctionId?: string }>();
  const requestId = String(params.requestId || '');
  const ctxQ = usePettyCashContext();
  const context = ctxQ.data;
  const org = context?.organization_id || '';
  const q = useServerQuery(PC_KEYS.detail(org, requestId), () => pettyCashService.getRequest(requestId, org), {
    enabled: !!org && !!requestId,
  });
  const detail = q.data;
  const correction = params.correctionId ? detail?.expenses.find((e) => e.id === params.correctionId) : undefined;

  if ((ctxQ.isLoading && !context) || (q.isLoading && !detail)) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <LoadingState variant="detail" />
      </SafeAreaView>
    );
  }
  if (!context || !detail || (params.correctionId && !correction)) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ErrorState error={q.error || ctxQ.error} fallback="Could not load this request" onRetry={() => q.refetch()} />
      </SafeAreaView>
    );
  }
  const threshold = context.properties.find((p) => p.id === detail.request.property_id)?.petty_cash_proof_threshold ?? 500;
  return (
    <ExpenseForm
      key={correction?.id || 'new'}
      org={org}
      requestId={requestId}
      requestNo={detail.request.request_no}
      balance={detail.balance}
      correction={correction}
      existingExpenses={detail.expenses}
      proofThreshold={threshold}
      requestDate={requestDateIst(detail.request.created_at)}
      onSaved={async () => {
        await queryClient.invalidateQueries({ queryKey: PC_KEYS.all });
        router.back();
      }}
      onClose={() => router.back()}
    />
  );
}

function ExpenseForm({
  org,
  requestId,
  requestNo,
  balance,
  correction,
  existingExpenses,
  proofThreshold,
  requestDate,
  onSaved,
  onClose,
}: {
  org: string;
  requestId: string;
  requestNo: string;
  balance: number;
  correction?: PettyCashExpense;
  existingExpenses?: PettyCashExpense[];
  proofThreshold: number;
  requestDate?: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const [proofs, setProofs] = useState<PettyCashUpload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const [key] = useState(() => Crypto.randomUUID());
  const [amount, setAmount] = useState('');
  const [spendMode, setSpendMode] = useState<'Operation' | 'Client'>(correction?.spend_mode || 'Operation');
  const [selectedCategory, setSelectedCategory] = useState(correction?.category || PC_CATEGORIES[0] || 'Travel');
  const [customCategory, setCustomCategory] = useState('');
  const [vendor, setVendor] = useState(correction?.vendor || '');
  const [expenseDate, setExpenseDate] = useState(correction?.expense_date?.slice(0, 10) || pettyCashToday());
  const [paymentMode, setPaymentMode] = useState(correction?.payment_mode || PC_PAYMENT_MODES[0] || 'Cash');
  const [paymentRef, setPaymentRef] = useState(correction?.payment_ref || '');
  const [description, setDescription] = useState(correction?.description || '');
  const [noBillReason, setNoBillReason] = useState('');
  const [noBillMode, setNoBillMode] = useState(false);
  const [ocrData, setOcrData] = useState<PettyCashOcrData | null>(null);

  const effectiveThreshold = proofThreshold ?? 500;
  const spendAmount = Number(amount) || 0;
  const requiresProof = !correction && spendAmount > effectiveThreshold;
  const missingProof = requiresProof && proofs.length === 0;
  const isNoBillActive = !correction && !requiresProof && noBillMode;
  const needsNoBillReason = !correction && !requiresProof && (noBillMode || proofs.length === 0);
  const missingNoBillReason = needsNoBillReason && noBillReason.trim().length < 10;
  const billBeforeRequest = !correction && !!requestDate && !!expenseDate && expenseDate < requestDate;
  const badDate = !correction && (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) || expenseDate > pettyCashToday());
  const spendCents = Math.round(Number(amount) * 100);
  const validAmount = !!amount && Number.isFinite(spendCents) && Number(amount) === spendCents / 100 && spendCents > 0 && spendCents <= Math.round(balance * 100);
  const remaining = (Math.round(balance * 100) - spendCents) / 100;
  const { clientDuplicate, clientSimilar } = useMemo(
    () => findClientDuplicates(existingExpenses, correction, paymentRef, paymentMode, amount, vendor, expenseDate),
    [existingExpenses, correction, paymentRef, paymentMode, amount, vendor, expenseDate]
  );
  const isBlockedDuplicate = Boolean(ocrData?.is_duplicate_ref || clientDuplicate);
  const duplicateMessage = ocrData?.is_duplicate_ref ? ocrData.duplicate_warning : clientDuplicate;
  const similarWarning = !isBlockedDuplicate ? ocrData?.duplicate_warning || clientSimilar : null;

  const handleOcrExtracted = (ocr: PettyCashOcrData) => {
    setOcrData(ocr);
    setError('');
    if (ocr.amount !== null && ocr.amount > 0) setAmount(String(ocr.amount));
    if (ocr.vendor) setVendor(ocr.vendor);
    if (ocr.payment_mode) setPaymentMode(ocr.payment_mode);
    if (ocr.payment_ref) setPaymentRef(ocr.payment_ref);
    if (ocr.date) setExpenseDate(ocr.date);
    if (ocr.category_hint) {
      const matched = PC_CATEGORIES.find((c) => c.toLowerCase() === ocr.category_hint?.toLowerCase());
      if (matched) setSelectedCategory(matched);
    }
    if (ocr.summary) setDescription(ocr.summary);
  };

  const disabled =
    busy ||
    uploading ||
    (!!correction && !proofs.length) ||
    (!correction && !validAmount) ||
    missingProof ||
    missingNoBillReason ||
    billBeforeRequest ||
    badDate ||
    description.trim().length < 3 ||
    isBlockedDuplicate ||
    (!correction && !vendor.trim()) ||
    (selectedCategory === 'custom' && !customCategory.trim());

  const save = async () => {
    if (disabled || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    const custom = customCategory.trim();
    const category =
      (selectedCategory === 'custom' || selectedCategory === 'Other') && custom ? custom : selectedCategory === 'custom' ? 'Other' : selectedCategory || 'General';
    try {
      if (correction) {
        await pettyCashService.updateExpense(correction.id, { organization_id: org, action: 'correct', documents: proofs, remark: description });
        toast.success('Corrected proof submitted');
      } else {
        const isNoBillSubmit = !correction && !requiresProof && (noBillMode || proofs.length === 0);
        const res = await pettyCashService.recordExpense(requestId, {
          organization_id: org,
          amount,
          description,
          category,
          vendor,
          expense_date: expenseDate,
          payment_mode: paymentMode,
          payment_ref: paymentRef,
          spend_mode: spendMode,
          documents: proofs,
          has_no_bill: isNoBillSubmit,
          ...(isNoBillSubmit || noBillReason.trim() ? { no_bill_reason: noBillReason.trim() } : {}),
          idempotency_key: key,
        });
        if (res.warning) toast.warning('Saved with a Fraud Guard note', res.warning);
        else toast.success(`₹${amount} logged against ${requestNo}`);
      }
      onSaved();
    } catch (e) {
      setError(friendlyError(e, 'Expense failed'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const ocrMatches = ocrData?.amount !== null && ocrData?.amount !== undefined && Number(amount) === ocrData.amount;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <IconButton icon="close" accessibilityLabel="Close" onPress={onClose} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>{correction ? 'Correct rejected proof' : 'Record expense'}</Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>
            {requestNo} • Available: {formatINR(balance)}
          </Text>
        </View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {correction ? (
            <PcNotice text={`₹${correction.amount}: ${correction.description || correction.vendor}. Replacing proof does not deduct cash again.`} />
          ) : (
            <>
              <PcField label="Amount (₹)" required value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
              <PcField
                label="Date (YYYY-MM-DD)"
                required
                value={expenseDate}
                onChangeText={setExpenseDate}
                maxLength={10}
                hint={requestDate ? `Between ${requestDate} and ${pettyCashToday()}` : `Not after ${pettyCashToday()}`}
              />
              {validAmount ? <Text style={[styles.remaining, { color: colors.success }]}>Remaining after this expense: {formatINR(remaining)}</Text> : null}
              <PcLabel required>Spend Mode / Type</PcLabel>
              <ChipRow<'Operation' | 'Client'>
                options={['Operation', 'Client']}
                labels={{ Operation: 'Operational Spend', Client: 'Client Spend' }}
                value={spendMode}
                onChange={setSpendMode}
              />
              <View style={{ height: 12 }} />

              {ocrData ? (
                <PcCard style={{ borderColor: ocrData.status === 'FAILED' ? colors.error : ocrMatches ? colors.success : colors.warning }}>
                  <Text style={[styles.ocrTitle, { color: colors.textPrimary }]}>
                    Vision AI Receipt Extraction ({ocrData.confidence}% confidence) • {ocrData.payment_mode || 'Receipt'}
                  </Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]}>{ocrData.summary}</Text>
                  {ocrData.amount !== null ? (
                    <View style={styles.ocrRow}>
                      <Text style={[styles.meta, { color: colors.textPrimary, flex: 1 }]}>
                        Receipt Value: ₹{ocrData.amount} — {ocrMatches ? 'Matches entered amount' : `Entered: ₹${amount || 0}`}
                      </Text>
                      {!ocrMatches ? <PcButton compact tone="secondary" label={`Apply ₹${ocrData.amount}`} onPress={() => setAmount(String(ocrData.amount))} /> : null}
                    </View>
                  ) : null}
                  {ocrData.status === 'FAILED' ? (
                    <Text style={[styles.meta, { color: colors.error }]}>Warning: This payment screenshot appears to be marked as FAILED or DECLINED.</Text>
                  ) : null}
                  {ocrData.amount !== null && ocrData.amount > balance ? (
                    <Text style={[styles.meta, { color: colors.error }]}>
                      Warning: Receipt amount (₹{ocrData.amount}) exceeds remaining balance (₹{balance}).
                    </Text>
                  ) : null}
                </PcCard>
              ) : null}

              <PcField label="Vendor / payee" required value={vendor} onChangeText={setVendor} maxLength={200} placeholder="e.g. Stationery Mart, Uber, Local Hardware" />
              <PcLabel>Category</PcLabel>
              <ChipRow options={[...PC_CATEGORIES, 'custom']} labels={{ custom: 'Other / Custom…' }} value={selectedCategory} onChange={setSelectedCategory} />
              <View style={{ height: 12 }} />
              {selectedCategory === 'custom' ? (
                <PcField label="Custom category" required value={customCategory} onChangeText={setCustomCategory} placeholder="Type custom category name…" />
              ) : null}
              <PcLabel>Payment mode</PcLabel>
              <ChipRow options={PC_PAYMENT_MODES} value={paymentMode} onChange={setPaymentMode} />
              <View style={{ height: 12 }} />
              <PcField label="Payment reference (required except cash)" value={paymentRef} onChangeText={setPaymentRef} placeholder="UPI Ref / UTR / Txn ID" />
            </>
          )}

          <PcField
            label={correction ? 'Correction note' : 'Description / purpose'}
            required
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={2000}
            placeholder="Brief explanation of the expense..."
          />

          {!correction && spendAmount > 0 ? (
            <PcNotice
              tone={requiresProof ? 'warning' : 'success'}
              text={
                requiresProof
                  ? `Bill / Proof Mandatory (Amount > ₹${effectiveThreshold}). Property rule requires a valid bill/receipt upload for expenses over ₹${effectiveThreshold}.`
                  : `No Bill Required (Amount ≤ ₹${effectiveThreshold}). Property allows bill-free recording up to ₹${effectiveThreshold}. If you have no bill, give the reason below.`
              }
            />
          ) : null}

          {/* Documentation choice when below the threshold (web 7789010e). */}
          {!correction && spendAmount > 0 && !requiresProof ? (
            <>
              <PcLabel>Bill / proof</PcLabel>
              <ChipRow<'bill' | 'no_bill'>
                options={['bill', 'no_bill']}
                labels={{ bill: 'Upload Bill / Receipt', no_bill: 'No Bill (Upload Proof / Reason)' }}
                value={noBillMode ? 'no_bill' : 'bill'}
                disabled={busy}
                onChange={(v) => {
                  if (v === 'no_bill') {
                    setNoBillMode(true);
                    setOcrData(null);
                  } else {
                    setNoBillMode(false);
                  }
                }}
              />
              <View style={{ height: 12 }} />
            </>
          ) : null}

          {isNoBillActive ? (
            <PcCard style={{ borderColor: colors.warning, backgroundColor: `${colors.warning}10` }}>
              <Text style={[styles.ocrTitle, { color: colors.textPrimary }]}>No-Bill Expense (Informal Purchase Proof)</Text>
              <Text style={[styles.meta, { color: colors.textSecondary, marginBottom: 10 }]}>
                If the vendor gave no bill, you can attach a WhatsApp chat approval screenshot, supervisor message, or photo proof. A declared reason is required below.
              </Text>
              <ProofPicker
                org={org}
                requestId={requestId}
                value={proofs}
                onChange={setProofs}
                disabled={busy}
                onBusyChange={setUploading}
                label="Supervisor Chat / WhatsApp Approval Proof (Screenshot or photo — Optional)"
              />
              <PcField
                label="Reason there is no bill"
                required
                value={noBillReason}
                onChangeText={setNoBillReason}
                multiline
                maxLength={500}
                placeholder="e.g. Auto rickshaw fare, driver gives no receipt"
                hint="At least 10 characters"
              />
              <Text style={[styles.meta, { color: colors.textTertiary, marginTop: 0, marginBottom: 6 }]}>Quick reason:</Text>
              <View style={styles.quickRow}>
                {NO_BILL_QUICK_REASONS.map((chip) => (
                  <PcButton key={chip.label} compact tone="warning" label={`+ ${chip.label}`} disabled={busy} onPress={() => setNoBillReason(chip.text)} />
                ))}
              </View>
            </PcCard>
          ) : (
            <>
              <ProofPicker
                org={org}
                requestId={requestId}
                value={proofs}
                onChange={(next) => {
                  setProofs(next);
                  if (next.length === 0) {
                    setOcrData(null);
                    setError('');
                  }
                }}
                disabled={busy}
                onBusyChange={setUploading}
                onOcrExtracted={handleOcrExtracted}
                label={
                  correction
                    ? 'Replacement bills / receipts'
                    : requiresProof
                      ? 'Bills / receipts / payment screenshots (Required)'
                      : 'Bills / receipts / payment screenshots (Optional)'
                }
              />

              {needsNoBillReason ? (
                <PcField
                  label="Reason there is no bill"
                  required
                  value={noBillReason}
                  onChangeText={setNoBillReason}
                  multiline
                  maxLength={500}
                  placeholder="e.g. Auto rickshaw fare, driver gives no receipt"
                  hint="At least 10 characters"
                />
              ) : null}
              {needsNoBillReason ? (
                <Text style={[styles.meta, { color: colors.textSecondary, marginTop: -6, marginBottom: 12 }]}>
                  Tip: If you have a WhatsApp chat or supervisor approval screenshot, tap “No Bill (Upload Proof / Reason)” above to attach it as proof.
                </Text>
              ) : null}
            </>
          )}
          {billBeforeRequest ? <PcNotice tone="error" text={`Bill date cannot be before the request date (${requestDate}).`} /> : null}
          {similarWarning ? <PcNotice tone="warning" text={`Possible duplicate: ${similarWarning} Accounts will see this note.`} /> : null}
          {isBlockedDuplicate ? (
            <PcNotice
              tone="error"
              text={`Fraud Guard: Duplicate Claim Blocked. ${duplicateMessage || ''} Submitting identical or already processed transactions is prohibited.`}
            />
          ) : null}
          {missingProof ? <PcNotice tone="error" text={`Please attach bill/receipt proof before submitting (amount exceeds ₹${effectiveThreshold}).`} /> : null}
          {error ? <PcNotice tone="error" text={error} /> : null}

          <PcButton
            label={busy ? 'Saving…' : correction ? 'Submit corrected proof' : 'Save expense'}
            busy={busy}
            disabled={disabled}
            onPress={save}
            style={{ marginTop: 4, marginBottom: 32 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  title: { fontSize: 19, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  scroll: { paddingHorizontal: 16, paddingBottom: 40 },
  remaining: { fontSize: 12, fontWeight: '700', marginTop: -4, marginBottom: 12 },
  meta: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  ocrTitle: { fontSize: 13, fontWeight: '800' },
  ocrRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
