/**
 * New petty cash request — mobile counterpart of web components/pettyCash/NewRequestModal.tsx.
 *
 * Properties, routing (allocator / approver) and the wallet gate come from GET /api/petty-cash/context:
 *   - Submit needs a property whose allocator AND approver are configured, and wallet.can_request;
 *   - Save draft only needs a property (web "Prepare draft").
 * Payload as web: category 'Multi-purpose', payment_mode 'Cash', documents (optional quotation), save_draft.
 * The custodian fields are the mobile app's existing optional extras (sent only when filled).
 */
import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import IconButton from '@/components/ui/IconButton';
import DropdownPicker from '@/components/ui/DropdownPicker';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { ChipRow, PcButton, PcCard, PcField, PcLabel, PcNotice } from '@/components/petty-cash/PcBits';
import ProofPicker from '@/components/petty-cash/ProofPicker';
import { PC_KEYS, usePettyCashContext } from '@/components/petty-cash/usePettyCash';
import { pettyCashService, PC_DEPARTMENTS, type PettyCashUpload } from '@/services/pettyCashService';

export default function NewPettyCashRequestScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const ctxQ = usePettyCashContext();
  const context = ctxQ.data;
  const properties = context?.properties || [];
  const [property, setProperty] = useState('');
  const effectiveProperty = property || (properties.length === 1 ? properties[0].id : '');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [department, setDepartment] = useState(PC_DEPARTMENTS[0]);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [proofs, setProofs] = useState<PettyCashUpload[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');

  if (ctxQ.isLoading && !context) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <LoadingState variant="detail" />
      </SafeAreaView>
    );
  }
  if (!context) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
        <ErrorState error={ctxQ.error} fallback="Could not load wallet and permissions" onRetry={() => ctxQ.refetch()} />
      </SafeAreaView>
    );
  }

  const actors = context.routes.filter((r) => r.property_id === effectiveProperty);
  const configured = actors.some((r) => r.kind === 'allocator') && actors.some((r) => r.kind === 'approver');
  const validAmount = Number(amount) >= 0.01;
  const validPurpose = purpose.trim().length > 0;

  const save = async (saveDraft: boolean) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const { request } = await pettyCashService.createRequest({
        organization_id: context.organization_id,
        property_id: effectiveProperty,
        amount_requested: amount,
        purpose,
        department,
        category: 'Multi-purpose',
        payment_mode: 'Cash',
        documents: proofs,
        save_draft: saveDraft,
        ...(recipientName.trim() ? { recipient_name: recipientName.trim() } : {}),
        ...(recipientPhone.trim() ? { recipient_phone: recipientPhone.trim() } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: PC_KEYS.all });
      toast.success(saveDraft ? 'Draft saved' : 'Request submitted', request?.request_no);
      if (request?.id) router.replace({ pathname: '/petty-cash/[id]', params: { id: request.id } } as any);
      else router.back();
    } catch (e) {
      setError(friendlyError(e, 'Request failed'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <IconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} />
        <Text style={[styles.title, { color: colors.textPrimary }]}>Request Petty Cash</Text>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {!properties.length ? (
            <PcNotice tone="error" text="An active property assignment is needed to request cash." />
          ) : properties.length === 1 ? (
            <Text style={[styles.meta, { color: colors.textSecondary }]}>
              Property: <Text style={{ fontWeight: '700', color: colors.textPrimary }}>{properties[0].name}</Text>
            </Text>
          ) : (
            <View style={{ marginBottom: 12 }}>
              <PcLabel required>Property</PcLabel>
              <DropdownPicker
                value={property}
                options={properties.map((p) => ({ id: p.id, name: p.name, subtitle: p.code }))}
                onSelect={setProperty}
                placeholder="Select assigned property"
                modalTitle="Property"
              />
            </View>
          )}
          {effectiveProperty ? (
            <PcCard>
              {actors.map((r) => (
                <Text key={r.kind} style={[styles.meta, { color: colors.textSecondary }]}>
                  {r.kind === 'allocator' ? 'Allocator' : 'Approver'}: {r.user?.full_name || r.user?.email}
                </Text>
              ))}
              {!configured ? <Text style={[styles.meta, { color: colors.error }]}>Ask an org or ops super admin to configure routing for this property.</Text> : null}
            </PcCard>
          ) : null}

          <PcField label="Amount (₹)" required value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
          <PcField label="Purpose" required value={purpose} onChangeText={setPurpose} multiline maxLength={2000} />
          <PcLabel>Department</PcLabel>
          <ChipRow options={PC_DEPARTMENTS} value={department} onChange={setDepartment} />
          <View style={{ height: 12 }} />
          <PcField label="Cash custodian (optional)" value={recipientName} onChangeText={setRecipientName} placeholder="Who physically receives the cash" />
          <PcField label="Custodian phone (optional)" value={recipientPhone} onChangeText={setRecipientPhone} keyboardType="phone-pad" />

          <PcCard>
            <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>Supporting Quotation / Estimate (Optional)</Text>
            <Text style={[styles.meta, { color: colors.textSecondary, marginBottom: 10 }]}>
              Receipts and bills are not required when requesting cash. You will submit spend receipts during settlement after cash is used. You may
              optionally attach a vendor quotation or estimate here if available.
            </Text>
            <ProofPicker org={context.organization_id} value={proofs} onChange={setProofs} disabled={busy} onBusyChange={setUploading} label="Attach Quotation / Estimate (Optional)" />
          </PcCard>

          {error ? <PcNotice tone="error" text={error} /> : null}
          {context.wallet.blocker ? <PcNotice tone="warning" text={`Submission unavailable: ${context.wallet.blocker}. You can save a draft.`} /> : null}

          <PcButton
            label={busy ? 'Saving…' : 'Submit request'}
            busy={busy}
            disabled={busy || uploading || !effectiveProperty || !configured || !context.wallet.can_request || !validAmount || !validPurpose}
            onPress={() => void save(false)}
          />
          <PcButton
            tone="secondary"
            label="Save draft"
            disabled={busy || uploading || !effectiveProperty || !validAmount || !validPurpose}
            onPress={() => void save(true)}
            style={{ marginTop: 10, marginBottom: 32 }}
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
  scroll: { paddingHorizontal: 16, paddingBottom: 40 },
  meta: { fontSize: 13, marginBottom: 6, lineHeight: 18 },
  cardTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
});
