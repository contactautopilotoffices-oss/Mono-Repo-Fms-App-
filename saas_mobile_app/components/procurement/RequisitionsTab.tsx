// @ts-nocheck
/**
 * Monthly Requisitions tab — mobile port of web saas_one
 * frontend/components/procurement/MonthlyRequisitionsTab.tsx for one property.
 *
 * Gated like web:
 *  - Create requisition: anyone shown this tab for the property (web canCreateRequisition).
 *  - Upload Quote & Approver / Multi-Site quote: procurement role (status 'submitted' for single).
 *  - Review & Approve: designated approver or org super admin / master admin, while pending_approval.
 *  - Delivery Challan: property admin or ops super admin, once approved / ordered.
 *  - Delete: owner, super admin or procurement.
 *  - Export .xlsx: everyone.
 * Issue PO is not on mobile. Site Prices / Budgets admin / Export Master stay hidden
 * (web SHOW_LEGACY_PER_PROPERTY_CONTROLS = false).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, TouchableOpacity, RefreshControl, ActivityIndicator, Alert, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import {
  MONTH_NAMES,
  deleteRequisition,
  downloadRequisitionExcel,
  fetchRequisitionApprovers,
  listRequisitions,
  type MonthlyRequisition,
  type RequisitionApprover,
} from '@/services/procurementRequisitionsService';
import { ACCENT, Btn, Chip, StatusBadge, XLSX_MIME, formatINR, shareFile, siteEstimate, ui, usePalette } from './RequisitionUi';
import RequisitionSheet from './RequisitionSheet';
import RequisitionDetailModal from './RequisitionDetailModal';
import RequisitionQuoteModal from './RequisitionQuoteModal';
import DeliveryChallanModal from './DeliveryChallanModal';

export interface RequisitionsTabProps {
  propertyId: string;
  organizationId: string;
  userId: string;
  roles: { isPropertyAdmin: boolean; isProcurementRole: boolean; isSuperAdmin: boolean; isOpsSuperAdmin: boolean };
}

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'submitted', label: 'Submitted' },
  { id: 'pending_approval', label: 'Pending Approval' },
  { id: 'approved', label: 'Approved' },
  { id: 'ordered', label: 'PO Issued' },
  { id: 'rejected', label: 'Rejected' },
];

export default function RequisitionsTab({ propertyId, organizationId, userId, roles }: RequisitionsTabProps) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const palette = usePalette(isDark);
  const { isPropertyAdmin, isProcurementRole, isSuperAdmin, isOpsSuperAdmin } = roles || {};

  const [requisitions, setRequisitions] = useState<MonthlyRequisition[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [monthFilter, setMonthFilter] = useState<number | 'all'>('all');
  const [yearFilter, setYearFilter] = useState<number | 'all'>('all');
  const [search, setSearch] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [approvers, setApprovers] = useState<RequisitionApprover[]>([]);
  const [approversLoading, setApproversLoading] = useState(false);
  const [approversError, setApproversError] = useState('');
  const approverReq = useRef(0);

  const [showSheet, setShowSheet] = useState(false);
  const [detailReq, setDetailReq] = useState<MonthlyRequisition | null>(null);
  const [quoteReq, setQuoteReq] = useState<MonthlyRequisition | null>(null);
  const [showBulk, setShowBulk] = useState(false);
  const [challanReq, setChallanReq] = useState<MonthlyRequisition | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canCreateRequisition = true; // web: isPropertyAdmin || isSuperAdmin || isProcurementRole || has a property
  const canQuote = Boolean(isProcurementRole);
  // Web ApproverRequisitionModal / approve API: org super admin or master admin (not ops) or designated approver.
  const isApprovalSuperAdmin = Boolean(isSuperAdmin && !isOpsSuperAdmin);

  const fetchRequisitions = useCallback(async (mode: 'initial' | 'refresh' | 'silent' = 'silent') => {
    if (!propertyId) return;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const list = await listRequisitions({
        organizationId,
        propertyId,
        status: statusFilter === 'all' ? 'all' : statusFilter,
        month: monthFilter,
        year: yearFilter,
      });
      setRequisitions(list);
      setLoadError(null);
    } catch (e) {
      setLoadError(e?.message || 'Could not load requisitions');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [propertyId, organizationId, statusFilter, monthFilter, yearFilter]);

  const fetchApprovers = useCallback(async () => {
    const id = ++approverReq.current;
    setApprovers([]);
    setApproversError('');
    if (!organizationId) {
      setApproversError('Select an organization to load approvers.');
      return;
    }
    setApproversLoading(true);
    try {
      const list = await fetchRequisitionApprovers(organizationId);
      if (id === approverReq.current) setApprovers(list);
    } catch (e) {
      if (id === approverReq.current) setApproversError(e?.message || 'Could not load approvers. Please retry.');
    } finally {
      if (id === approverReq.current) setApproversLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    fetchRequisitions(requisitions.length ? 'silent' : 'initial');
  }, [fetchRequisitions]);

  useEffect(() => {
    if (canQuote) fetchApprovers();
  }, [canQuote, fetchApprovers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return requisitions;
    return requisitions.filter((r) =>
      (r.property?.name || '').toLowerCase().includes(q) ||
      (r.uploader?.full_name || '').toLowerCase().includes(q) ||
      (r.file_name || '').toLowerCase().includes(q) ||
      (r.floor_tag || '').toLowerCase().includes(q)
    );
  }, [requisitions, search]);

  const canApproveReq = (r: MonthlyRequisition) => {
    const target = r.approver_info?.id || r.approver_info?.approver_id || (r as any).target_approver_id;
    const isDesignated = Boolean(target && userId === target);
    return (isApprovalSuperAdmin || isDesignated) && r.status === 'pending_approval';
  };
  const canDeleteReq = (r: MonthlyRequisition) =>
    Boolean(userId && (userId === r.uploaded_by || userId === r.uploader?.id)) || Boolean(isSuperAdmin) || Boolean(isProcurementRole);
  const canChallan = (r: MonthlyRequisition) => (isPropertyAdmin || isOpsSuperAdmin) && (r.status === 'approved' || r.status === 'ordered');

  const handleExport = async (r: MonthlyRequisition) => {
    setExportingId(r.id);
    try {
      const uri = await downloadRequisitionExcel(r);
      const monthName = MONTH_NAMES[(r.requisition_month || 1) - 1];
      await shareFile(uri, XLSX_MIME, `${r.property?.name || 'Requisition'} ${monthName} ${r.requisition_year}.xlsx`);
    } catch (e) {
      Alert.alert('Export failed', e?.message || 'Could not download the Excel sheet.');
    } finally {
      setExportingId(null);
    }
  };

  const handleDelete = (r: MonthlyRequisition) => {
    const monthName = MONTH_NAMES[(r.requisition_month || 1) - 1];
    Alert.alert(
      'Delete requisition?',
      `Delete the monthly requisition for ${r.property?.name || 'this property'} (${monthName} ${r.requisition_year})? This deletes the requisition sheet and cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeletingId(r.id);
            try {
              await deleteRequisition(r.id);
              setRequisitions((prev) => prev.filter((x) => x.id !== r.id));
              fetchRequisitions('silent');
            } catch (e) {
              Alert.alert('Error', e?.message || 'Failed to delete requisition');
            } finally {
              setDeletingId(null);
            }
          },
        },
      ]
    );
  };

  const now = new Date();
  const years = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];
  const propertyName = requisitions[0]?.property?.name || '';

  const renderItem = ({ item: r }: { item: MonthlyRequisition }) => {
    const monthName = MONTH_NAMES[(r.requisition_month || 1) - 1];
    const approvable = canApproveReq(r);
    const items = r.items || [];
    const requested = items.filter((i) => (Number(i.requested_qty) || 0) > 0).length;
    return (
      <TouchableOpacity activeOpacity={0.85} onPress={() => setDetailReq(r)} style={[styles.card, { backgroundColor: palette.card, borderColor: palette.border }]}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={{ color: palette.text, fontWeight: '800', fontSize: 15 }}>{monthName} {r.requisition_year}</Text>
            <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
              {r.floor_tag || 'All Floors'} · {r.uploader?.full_name || r.uploader?.email || 'Site Admin'} · {new Date(r.created_at).toLocaleDateString('en-GB')}
            </Text>
          </View>
          <StatusBadge status={r.status} />
        </View>

        <View style={[ui.row, { justifyContent: 'space-between', marginTop: 10 }]}>
          <Text style={{ color: palette.subtext, fontSize: 12 }}>{requested} requested of {items.length} items</Text>
          <Text style={{ color: palette.text, fontSize: 15, fontWeight: '800' }}>{formatINR(siteEstimate(r))}</Text>
        </View>

        {r.is_over_budget ? (
          <Text style={{ color: '#F43F5E', fontSize: 11, fontWeight: '700', marginTop: 4 }}>Over budget +{formatINR(r.over_budget_amount)}</Text>
        ) : null}
        {r.status === 'pending_approval' && r.approver_info?.name ? (
          <Text style={{ color: palette.subtext, fontSize: 11, marginTop: 4 }}>Approver: <Text style={{ fontWeight: '700', color: palette.text }}>{r.approver_info.name}</Text></Text>
        ) : null}
        {r.status === 'rejected' && r.approver_info?.remarks ? (
          <Text style={{ color: '#F43F5E', fontSize: 11, marginTop: 4 }} numberOfLines={2}>Rejected: {r.approver_info.remarks}</Text>
        ) : null}
        {r.status === 'ordered' && r.po_info?.po_number ? (
          <Text style={{ color: palette.subtext, fontSize: 11, marginTop: 4 }}>PO #{r.po_info.po_number}</Text>
        ) : null}
        {r.vendor_quotation?.file_url ? (
          <Text style={{ color: palette.subtext, fontSize: 11, marginTop: 4 }}>Vendor quote attached</Text>
        ) : null}
        {r.delivery ? (
          <View style={[ui.row, { marginTop: 4 }]}>
            <Ionicons name={r.delivery.state === 'delivered' ? 'checkmark-done-circle' : 'car-outline'} size={14} color={r.delivery.state === 'delivered' ? '#10B981' : '#F59E0B'} />
            <Text style={{ color: r.delivery.state === 'delivered' ? '#10B981' : '#F59E0B', fontSize: 11, fontWeight: '700', marginLeft: 4 }}>
              {r.delivery.state === 'delivered' ? 'Delivered' : `Partly delivered · ${r.delivery.items_complete} of ${r.delivery.items_ordered} items`}
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Btn small outline icon="download-outline" label="Excel" onPress={() => handleExport(r)} loading={exportingId === r.id} />
          {canQuote && r.status === 'submitted' ? (
            <Btn small icon="cloud-upload-outline" label="Quote & Approver" color="#0EA5E9" onPress={() => setQuoteReq(r)} />
          ) : null}
          {canChallan(r) ? (
            <Btn small icon="car-outline" label="Delivery Challan" color="#F59E0B" onPress={() => setChallanReq(r)} />
          ) : null}
          <Btn
            small
            icon={approvable ? 'shield-checkmark' : 'eye-outline'}
            label={approvable ? 'Review & Approve' : 'View'}
            color={approvable ? '#10B981' : (isDark ? '#475569' : '#334155')}
            onPress={() => setDetailReq(r)}
          />
          {canDeleteReq(r) ? (
            <Btn small outline icon="trash-outline" color="#F43F5E" onPress={() => handleDelete(r)} loading={deletingId === r.id} />
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  const header = (
    <View>
      <View style={[ui.row, { justifyContent: 'space-between', marginBottom: 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.text, fontSize: 17, fontWeight: '800' }}>Monthly Requisitions</Text>
          <Text style={{ color: palette.subtext, fontSize: 12 }}>Site sheets, vendor quotes, approvals and deliveries.</Text>
        </View>
      </View>
      <View style={[ui.row, { flexWrap: 'wrap', gap: 8, marginBottom: 12 }]}>
        {canCreateRequisition ? <Btn icon="add" label="Create Requisition" onPress={() => setShowSheet(true)} /> : null}
        {canQuote ? <Btn icon="cloud-upload-outline" label="Quote (Multi)" outline color="#0EA5E9" onPress={() => setShowBulk(true)} /> : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
        {STATUS_TABS.map((s) => (
          <Chip key={s.id} label={s.label} active={statusFilter === s.id} onPress={() => setStatusFilter(s.id)} palette={palette} />
        ))}
      </ScrollView>

      <View style={[ui.row, { marginBottom: 10 }]}>
        <View style={[ui.row, ui.input, { flex: 1, backgroundColor: palette.input }]}>
          <Ionicons name="search" size={16} color={palette.subtext} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search uploader, floor, file..."
            placeholderTextColor={palette.subtext}
            style={{ flex: 1, marginLeft: 8, color: palette.text, padding: 0 }}
          />
        </View>
        <TouchableOpacity onPress={() => setShowFilters((v) => !v)} style={[styles.filterBtn, { borderColor: showFilters || monthFilter !== 'all' || yearFilter !== 'all' ? ACCENT : palette.border }]}>
          <Ionicons name="options-outline" size={18} color={showFilters || monthFilter !== 'all' || yearFilter !== 'all' ? ACCENT : palette.subtext} />
        </TouchableOpacity>
      </View>

      {showFilters ? (
        <View style={{ marginBottom: 10 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            <Chip label="All months" active={monthFilter === 'all'} onPress={() => setMonthFilter('all')} palette={palette} />
            {MONTH_NAMES.map((m, i) => (
              <Chip key={m} label={m.slice(0, 3)} active={monthFilter === i + 1} onPress={() => setMonthFilter(i + 1)} palette={palette} />
            ))}
          </ScrollView>
          <View style={ui.row}>
            <Chip label="All years" active={yearFilter === 'all'} onPress={() => setYearFilter('all')} palette={palette} />
            {years.map((y) => <Chip key={y} label={String(y)} active={yearFilter === y} onPress={() => setYearFilter(y)} palette={palette} />)}
          </View>
        </View>
      ) : null}

      {loadError ? <View style={ui.errorBox}><Text style={ui.errorText}>{loadError}</Text></View> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={loading ? [] : filtered}
        keyExtractor={(r) => r.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchRequisitions('refresh')} tintColor={ACCENT} colors={[ACCENT]} />}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={ACCENT} size="large" style={{ marginTop: 40 }} />
          ) : (
            <View style={{ alignItems: 'center', marginTop: 40, paddingHorizontal: 20 }}>
              <Ionicons name="document-text-outline" size={42} color={palette.subtext} />
              <Text style={{ color: palette.text, fontWeight: '800', marginTop: 10 }}>No Monthly Requisitions Found</Text>
              <Text style={{ color: palette.subtext, fontSize: 12, marginTop: 4, textAlign: 'center' }}>
                Create this month's requisition sheet. Procurement attaches the vendor quote and sends it for approval.
              </Text>
            </View>
          )
        }
      />

      <RequisitionSheet
        visible={showSheet}
        organizationId={organizationId}
        propertyId={propertyId}
        propertyName={propertyName}
        palette={palette}
        onClose={() => setShowSheet(false)}
        onSubmitted={() => {
          setShowSheet(false);
          fetchRequisitions('silent');
        }}
      />

      <RequisitionDetailModal
        visible={!!detailReq}
        requisition={detailReq}
        canApprove={detailReq ? canApproveReq(detailReq) : false}
        palette={palette}
        onClose={() => setDetailReq(null)}
        onChanged={() => fetchRequisitions('silent')}
        onExport={handleExport}
        exporting={!!detailReq && exportingId === detailReq.id}
      />

      <RequisitionQuoteModal
        visible={!!quoteReq}
        mode="single"
        requisition={quoteReq}
        organizationId={organizationId}
        approvers={approvers}
        approversLoading={approversLoading}
        approversError={approversError}
        onRetryApprovers={fetchApprovers}
        palette={palette}
        onClose={() => setQuoteReq(null)}
        onDone={() => fetchRequisitions('silent')}
      />

      <RequisitionQuoteModal
        visible={showBulk}
        mode="bulk"
        requisitions={requisitions}
        organizationId={organizationId}
        approvers={approvers}
        approversLoading={approversLoading}
        approversError={approversError}
        onRetryApprovers={fetchApprovers}
        palette={palette}
        onClose={() => setShowBulk(false)}
        onDone={() => fetchRequisitions('silent')}
      />

      <DeliveryChallanModal
        visible={!!challanReq}
        requisitionId={challanReq?.id}
        title={challanReq ? `${challanReq.property?.name || 'Property'} · ${MONTH_NAMES[(challanReq.requisition_month || 1) - 1]} ${challanReq.requisition_year}` : ''}
        palette={palette}
        onClose={() => setChallanReq(null)}
        onConfirmed={() => fetchRequisitions('silent')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  filterBtn: { marginLeft: 8, width: 42, height: 42, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
