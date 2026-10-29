// @ts-nocheck
/**
 * Requisition sheet view + in-app review (web ApproverRequisitionModal).
 * Shows status, approver, budget audit, vendor quotation, delivery progress and the
 * item lines. The designated approver / org super admin can approve or reject with
 * remarks (PATCH /requisitions/[id]/approve; rejection needs remarks).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { openDocumentUrl } from '@/components/ppm/mobile/pickDocument';
import { MONTH_NAMES, decideRequisition } from '@/services/procurementRequisitionsService';
import { ACCENT, Btn, Chip, SheetModal, StatusBadge, formatINR, siteEstimate, ui } from './RequisitionUi';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import { toneText } from './CatalogUi';

export default function RequisitionDetailModal({ visible, requisition: requisitionProp, canApprove, palette, onClose, onChanged, onExport, exporting }) {
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'requested' | 'all'>('requested');
  const [search, setSearch] = useState('');
  // Keep the last requisition while the sheet slides out (callers clear it on close).
  const lastRequisition = useRef(requisitionProp);
  if (requisitionProp) lastRequisition.current = requisitionProp;
  const requisition = requisitionProp || lastRequisition.current;
  const busyRef = useRef(false);

  useEffect(() => {
    if (visible) {
      setRemarks('');
      setError(null);
      setSearch('');
      setFilterMode('requested');
    }
  }, [visible, requisition?.id]);

  const items = requisition?.items || [];
  const requestedCount = items.filter((i) => (Number(i.requested_qty) || 0) > 0).length;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filterMode === 'requested' && !((Number(item.requested_qty) || 0) > 0)) return false;
      if (!q) return true;
      return `${item.name || ''} ${item.brand || ''} ${item.details || ''} ${item.category || ''}`.toLowerCase().includes(q);
    });
  }, [items, filterMode, search]);

  if (!requisition) return null; // never opened yet

  const monthName = MONTH_NAMES[(requisition.requisition_month || 1) - 1] || 'Month';
  const quote = requisition.vendor_quotation;
  const approver = requisition.approver_info;
  const floor = requisition.floor_tag && requisition.floor_tag !== 'All Floors' ? ` (${requisition.floor_tag})` : '';

  const decide = async (action: 'approve' | 'reject') => {
    setError(null);
    if (action === 'reject' && !remarks.trim()) {
      setError('Please enter a rejection reason or revision notes.');
      return;
    }
    const go = async () => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(action);
      try {
        await decideRequisition(requisition.id, action, remarks);
        toast.success('Done', `Requisition for ${requisition.property?.name || 'Property'} ${action === 'approve' ? 'approved' : 'rejected'}.`);
        onChanged?.();
        onClose();
      } catch (e) {
        setError(friendlyError(e, 'Something went wrong.'));
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    };
    Alert.alert(
      action === 'approve' ? 'Approve requisition?' : 'Reject requisition?',
      `${requisition.property?.name || 'Property'}${floor} · ${monthName} ${requisition.year || requisition.requisition_year} · ${formatINR(siteEstimate(requisition))}`,
      [{ text: 'Cancel', style: 'cancel' }, { text: action === 'approve' ? 'Approve' : 'Reject', style: action === 'reject' ? 'destructive' : 'default', onPress: go }]
    );
  };

  const InfoRow = ({ label, value, bold }: any) => (
    <View style={[ui.row, { justifyContent: 'space-between', marginTop: 6 }]}>
      <Text style={{ color: palette.subtext, fontSize: 12 }}>{label}</Text>
      <Text style={{ color: palette.text, fontSize: 13, fontWeight: bold ? '800' : '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 }}>{value}</Text>
    </View>
  );

  return (
    <SheetModal
      visible={!!visible && !!requisitionProp}
      title={`${requisition.property?.name || 'Property'}${floor}`}
      subtitle={`${monthName} ${requisition.requisition_year} · Monthly Requisition`}
      onClose={onClose}
      palette={palette}
      footer={canApprove ? (
        <>
          <Btn label="Reject" icon="close-circle" color="#F43F5E" outline onPress={() => decide('reject')} loading={busy === 'reject'} disabled={!!busy} />
          <Btn label="Approve" icon="checkmark-circle" color="#10B981" onPress={() => decide('approve')} loading={busy === 'approve'} disabled={!!busy} />
        </>
      ) : null}
    >
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {error ? <View style={ui.errorBox}><Text style={[ui.errorText, palette?.isDark === false && ui.errorTextLight]}>{error}</Text></View> : null}

        <View style={[ui.card, { borderColor: palette.border, backgroundColor: palette.card }]}>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <StatusBadge status={requisition.status} />
            <Btn small outline label="Export .xlsx" icon="download-outline" onPress={() => onExport?.(requisition)} loading={exporting} />
          </View>
          <InfoRow label="Requested by" value={requisition.uploader?.full_name || requisition.uploader?.email || 'Site Team'} />
          <InfoRow label="Submitted" value={requisition.created_at ? new Date(requisition.created_at).toLocaleDateString('en-GB') : '—'} />
          <InfoRow label="Total estimated amount" value={formatINR(siteEstimate(requisition))} bold />
          <InfoRow label="Line items" value={`${items.length} (${requestedCount} with requested qty)`} />
          {approver?.name ? (
            <InfoRow label="Approver" value={`${approver.name}${approver.status ? ` · ${approver.status}` : ''}`} />
          ) : null}
          {approver?.remarks ? <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 6, fontStyle: 'italic' }}>"{approver.remarks}"</Text> : null}
          {requisition.delivery ? (
            <InfoRow
              label="Delivery"
              value={requisition.delivery.state === 'delivered'
                ? 'Delivered'
                : `Partly delivered · ${requisition.delivery.items_complete} of ${requisition.delivery.items_ordered} items`}
            />
          ) : null}
          {requisition.site_notes && typeof requisition.site_notes === 'string' && !requisition.site_notes.trim().startsWith('{') ? (
            <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 8 }}>Site notes: {requisition.site_notes}</Text>
          ) : null}
        </View>

        {/* Budget audit */}
        <View style={[ui.card, { borderColor: requisition.is_over_budget ? '#F43F5E66' : palette.border, backgroundColor: requisition.is_over_budget ? 'rgba(244,63,94,0.08)' : palette.card }]}>
          <View style={ui.row}>
            <Ionicons name={requisition.is_over_budget ? 'alert-circle' : 'checkmark-circle'} size={18} color={requisition.is_over_budget ? '#F43F5E' : '#10B981'} />
            <Text style={{ color: palette.text, fontWeight: '800', marginLeft: 6 }}>
              {requisition.is_over_budget ? `Over Budget (+${formatINR(requisition.over_budget_amount)})` : 'Within Budget'}
            </Text>
          </View>
          <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 6 }}>
            Allocated limit: {requisition.budget_limit > 0 ? formatINR(requisition.budget_limit) : 'No fixed limit set'}
            {requisition.budget_breakdown?.hk_spent !== undefined ? ` · HK ${formatINR(requisition.budget_breakdown.hk_spent)}` : ''}
            {requisition.budget_breakdown?.beverage_spent !== undefined ? ` · Beverage ${formatINR(requisition.budget_breakdown.beverage_spent)}` : ''}
          </Text>
        </View>

        {quote ? (
          <View style={[ui.card, { borderColor: palette.border, backgroundColor: palette.card }]}>
            <Text style={{ color: palette.text, fontWeight: '800' }}>Vendor Quotation</Text>
            <InfoRow label="Reference" value={quote.vendor_name || 'Vendor Quote'} />
            <InfoRow label={quote.amount_source === 'site_estimate' ? 'Site amount (estimated)' : 'Site quoted amount'} value={formatINR(quote.total_quoted_amount)} />
            {quote.file_url ? (
              <TouchableOpacity onPress={() => openDocumentUrl(quote.file_url)} style={[ui.row, { marginTop: 8 }]}>
                <Ionicons name="document-attach-outline" size={16} color={ACCENT} />
                <Text style={{ color: toneText(ACCENT, palette.isDark), fontWeight: '700', marginLeft: 6 }} numberOfLines={1}>{quote.file_name || 'View quotation document'}</Text>
              </TouchableOpacity>
            ) : <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 6 }}>No file attached</Text>}
            {quote.notes ? <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 6, fontStyle: 'italic' }}>"{quote.notes}"</Text> : null}
          </View>
        ) : null}

        {requisition.po_info?.po_number ? (
          <View style={[ui.card, { borderColor: palette.border, backgroundColor: palette.card }]}>
            <Text style={{ color: palette.text, fontWeight: '800' }}>Purchase Order</Text>
            <InfoRow label="PO number" value={`#${requisition.po_info.po_number}`} />
            <InfoRow label="Vendor" value={requisition.po_info.vendor_name || 'N/A'} />
            <InfoRow label="PO value" value={formatINR(requisition.po_info.total_po_amount)} />
          </View>
        ) : null}

        {/* Items */}
        <Text style={[ui.label, { color: palette.text, fontSize: 14 }]}>Items</Text>
        <View style={[ui.row, { marginBottom: 8 }]}>
          <Chip label={`Requested (${requestedCount})`} active={filterMode === 'requested'} onPress={() => setFilterMode('requested')} palette={palette} />
          <Chip label={`All (${items.length})`} active={filterMode === 'all'} onPress={() => setFilterMode('all')} palette={palette} />
        </View>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search item..."
          placeholderTextColor={palette.subtext}
          style={[ui.input, { backgroundColor: palette.input, color: palette.text, marginBottom: 8 }]}
        />
        {shown.length === 0 ? <Text style={{ color: palette.subtext, fontSize: 13 }}>No items to show.</Text> : null}
        {shown.map((item, idx) => {
          const qty = Number(item.requested_qty) || 0;
          const price = item.unit_price !== undefined && item.unit_price !== null ? Number(item.unit_price) || 0 : null;
          return (
            <View key={`${item.id || idx}`} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: palette.border }}>
              <View style={[ui.row, { justifyContent: 'space-between' }]}>
                <Text style={{ color: palette.text, fontWeight: '700', fontSize: 13, flex: 1, paddingRight: 8 }}>{item.name}</Text>
                <Text style={{ color: qty > 0 ? ACCENT : palette.subtext, fontWeight: '800', fontSize: 13 }}>{qty} {item.unit || 'pcs'}</Text>
              </View>
              <Text style={{ color: palette.subtext, fontSize: 11, marginTop: 2 }}>
                {item.category || 'HK'}{item.brand && item.brand !== 'NA' ? ` · ${item.brand}` : ''}{item.details ? ` · ${item.details}` : ''}
                {` · Avail. ${Number(item.available_stock_qty) || 0}`}
              </Text>
              {price !== null ? (
                <Text style={{ color: palette.subtext, fontSize: 11, marginTop: 2 }}>
                  {formatINR(price)} / {item.unit || 'pcs'}{qty > 0 ? ` · Line ${formatINR(qty * price)}` : ''}
                </Text>
              ) : null}
            </View>
          );
        })}

        {canApprove ? (
          <>
            <Text style={[ui.label, { color: palette.text, marginTop: 18 }]}>Approver remarks (required to reject)</Text>
            <TextInput
              value={remarks}
              onChangeText={setRemarks}
              multiline
              placeholder="Remarks / revision notes"
              placeholderTextColor={palette.subtext}
              style={[ui.input, { backgroundColor: palette.input, color: palette.text, minHeight: 80, textAlignVertical: 'top' }]}
            />
          </>
        ) : null}
      </ScrollView>
    </SheetModal>
  );
}
