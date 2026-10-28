// @ts-nocheck
'use client';
/**
 * Procurement module — mirrors web ProcurementModule.tsx (tabs + role checks) and the
 * procurement-role ProcurementDashboard (Vendor Requests, all-property overview).
 *
 * Not built here (by decision / out of scope): PO Generator, PO schedule / approval,
 * Payment Tracker, Invoice Control (finance); Vendor Discovery (AI agent), Meetings,
 * Mailbox; the Tasks tab (shared task-manager module, no mobile routes); the legacy
 * Property Budgets / Site Pricing tabs (hidden on web: SHOW_LEGACY_PER_PROPERTY_CONTROLS).
 */
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { useGlobalSearchParams } from 'expo-router';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { procurementService, MaterialRequest, ProcurementActivityLog } from '@/services/procurementService';
import SafeBlurView from '@/components/ui/SafeBlurView';
import { useTheme } from '@/context';
import { useAuth } from '@/hooks/useAuth';
import ProcurementOrdersTab from '@/components/procurement/ProcurementOrdersTab';
import VendorRequestsTab from '@/components/procurement/VendorRequestsTab';
import RequisitionsTab from '@/components/procurement/RequisitionsTab';
import CatalogManagerTab from '@/components/procurement/CatalogManagerTab';
import FeedbackTab from '@/components/procurement/FeedbackTab';
import ProcurementSettingsTab from '@/components/procurement/ProcurementSettingsTab';

// Statuses still waiting on procurement / approval (everything before ordered/delivered,
// and not rejected/cancelled).
const PENDING_STATUSES = new Set(['pending', 'pending_quotation', 'pending_approval', 'negotiating', 'quoted', 'approved']);

const EMPTY_REQUESTS: MaterialRequest[] = [];
const EMPTY_LOGS: ProcurementActivityLog[] = [];

type Tab = 'overview' | 'orders' | 'vendor' | 'requisitions' | 'feedback' | 'items' | 'history' | 'settings';

export default function ProcurementDashboard() {
  const { propertyId, tab: tabParam } = useGlobalSearchParams<{ propertyId: string; tab?: string }>();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { membership, user } = useAuth();

  // ---- Roles: same hierarchy as web ProcurementModule.tsx (~93-104) --------------------
  const roles = useMemo(() => {
    const props = membership?.properties || [];
    const hasPropertyAdminMembership = Boolean(
      props.some(p => p.role === 'property_admin' || p.role === 'property_manager')
    );
    const orgRole = String(membership?.org_role || '').toLowerCase();
    const propRole = String(props.find(p => p.id === propertyId)?.role || '').toLowerCase();
    const userRole = String(
      membership?.org_role || (user?.user_metadata?.role as string) || (hasPropertyAdminMembership ? 'property_admin' : '')
    ).toLowerCase();
    const isMasterAdmin = Boolean(membership?.is_master_admin || userRole === 'master_admin');
    const isSuperAdmin = isMasterAdmin || userRole === 'org_super_admin' || userRole === 'owner';
    const isProcurementUser =
      isSuperAdmin || userRole.includes('procurement') || userRole === 'org_admin' || propRole.includes('procurement');
    const canManageCatalogAndPricing = isSuperAdmin || isProcurementUser;

    // Server rules for the order workflow (requests/[id] DELETE, comparatives POST).
    const isOrgSuperAdmin = isMasterAdmin || ['org_super_admin', 'master_admin'].includes(orgRole);
    const isHOAdmin = isOrgSuperAdmin || orgRole === 'procurement';
    // Web canMarkDelivered: site team or admin, but not a pure procurement user.
    const siteRole = [orgRole, propRole].find(r =>
      ['org_super_admin', 'master_admin', 'org_admin', 'property_admin', 'staff', 'mst'].includes(r)
    );
    const isPureProcurement =
      (orgRole.includes('procurement') || propRole.includes('procurement')) &&
      !['org_super_admin', 'master_admin', 'org_admin', 'property_admin'].some(r => r === orgRole || r === propRole);
    const canMarkDelivered = (Boolean(siteRole) || isMasterAdmin) && !isPureProcurement;

    // Web MonthlyRequisitionsTab gets userRole = 'property_admin' when the user has a
    // property-admin membership, otherwise the org role.
    const reqRole = hasPropertyAdminMembership ? 'property_admin' : userRole || 'property_admin';
    const requisitionRoles = {
      isPropertyAdmin: reqRole.includes('property_admin') || reqRole.includes('property_manager') || hasPropertyAdminMembership,
      isProcurementRole:
        reqRole.includes('procurement') || ['org_super_admin', 'ops_super_admin', 'master_admin'].includes(reqRole) || isMasterAdmin,
      isSuperAdmin: ['org_super_admin', 'ops_super_admin', 'master_admin'].includes(reqRole) || isMasterAdmin,
      isOpsSuperAdmin: reqRole === 'ops_super_admin',
    };

    return {
      isSuperAdmin,
      isProcurementUser,
      canManageCatalogAndPricing,
      // HO view (web GET HO path): org_super_admin / master_admin / procurement
      canSeeAllProperties: isHOAdmin,
      orders: { isProcurementUser, isSuperAdmin: isOrgSuperAdmin, isHOAdmin, canMarkDelivered },
      requisitionRoles,
    };
  }, [membership, propertyId, user]);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [scope, setScope] = useState<'property' | 'all'>('property');
  const [refreshing, setRefreshing] = useState(false);

  // Cached per property / scope / org (under the 'procurement' root that
  // invalidations.procurement(propertyId) clears): a revisit paints the last list at once
  // and refreshes it in the background. Two queries, so one failing source never blanks
  // the other; a failed refresh keeps the last good data, as before.
  const hasPropertyId = !!propertyId && propertyId !== 'undefined';
  const pidKey = String(propertyId || '');
  const orgIdForAll = membership?.org_id || '';
  const requestsQuery = useQuery<MaterialRequest[]>({
    queryKey: ['procurement', pidKey, 'requests', scope, scope === 'all' ? orgIdForAll : ''],
    queryFn: () =>
      scope === 'all'
        ? procurementService.fetchRequests('all', orgIdForAll || undefined)
        : procurementService.fetchRequests(pidKey),
    enabled: hasPropertyId,
    staleTime: 0,
    // Switching scope keeps the current list on screen until the new one arrives.
    placeholderData: keepPreviousData,
  });
  const logsQuery = useQuery<ProcurementActivityLog[]>({
    queryKey: ['procurement', pidKey, 'logs'],
    queryFn: () => procurementService.fetchLogs(pidKey),
    enabled: hasPropertyId,
    staleTime: 0,
  });

  const requests = requestsQuery.data ?? EMPTY_REQUESTS;
  const logs = logsQuery.data ?? EMPTY_LOGS;
  // Spinner while there is nothing to show yet (first load, or a scope switch), and during an
  // explicit refresh; background refreshes of cached data stay silent.
  const loading =
    refreshing ||
    requestsQuery.isLoading ||
    logsQuery.isLoading ||
    (requestsQuery.isPlaceholderData && requestsQuery.isFetching);

  useEffect(() => {
    if (requestsQuery.error) console.error(requestsQuery.error);
  }, [requestsQuery.error]);
  useEffect(() => {
    if (logsQuery.error) console.error(logsQuery.error);
  }, [logsQuery.error]);

  const organizationId = membership?.org_id || requests[0]?.organization_id || '';

  const refetchRequests = requestsQuery.refetch;
  const refetchLogs = logsQuery.refetch;
  // Refresh button, pull-to-refresh and the orders tab's onChanged.
  const fetchData = useCallback(async () => {
    if (!hasPropertyId) return;
    setRefreshing(true);
    try {
      await Promise.all([refetchRequests(), refetchLogs()]);
    } finally {
      setRefreshing(false);
    }
  }, [hasPropertyId, refetchRequests, refetchLogs]);

  // Deep links: /procurement?tab=orders (notifications), monthly-requisitions, etc.
  useEffect(() => {
    const t = String(tabParam || '');
    const map: Record<string, Tab> = {
      orders: 'orders',
      requests: 'orders',
      requisitions: 'requisitions',
      'monthly-requisitions': 'requisitions',
      'monthly-feedback': 'feedback',
      catalog: 'items',
      'manage-items': 'items',
      vendor_tickets: 'vendor',
      settings: 'settings',
    };
    if (map[t]) setActiveTab(map[t]);
  }, [tabParam]);

  const TABS = useMemo(
    () =>
      [
        { id: 'overview', label: 'Overview', show: true },
        { id: 'orders', label: 'All Orders', show: true, count: requests.length },
        { id: 'vendor', label: 'Vendor Requests', show: roles.isProcurementUser },
        { id: 'requisitions', label: 'Monthly Requisitions', show: true },
        { id: 'feedback', label: 'Monthly Feedback', show: true },
        { id: 'items', label: 'Manage Items', show: roles.canManageCatalogAndPricing },
        { id: 'history', label: 'History', show: true },
        { id: 'settings', label: 'Settings', show: roles.isSuperAdmin },
      ].filter(t => t.show),
    [roles, requests.length]
  );

  const stats = useMemo(
    () => ({
      total: requests.length,
      pending: requests.filter(r => PENDING_STATUSES.has(r.status)).length,
      pendingQuotation: requests.filter(r => r.status === 'pending_quotation').length,
      ordered: requests.filter(r => r.status === 'ordered').length,
      delivered: requests.filter(r => r.status === 'delivered').length,
    }),
    [requests]
  );

  // HO overview: per-property breakdown when listing all properties.
  const byProperty = useMemo(() => {
    if (scope !== 'all') return [];
    const map = new Map<string, { name: string; total: number; pending: number; ordered: number; delivered: number }>();
    requests.forEach(r => {
      const key = r.property_id || r.property?.id || 'unknown';
      const row = map.get(key) || { name: r.property?.name || 'Property', total: 0, pending: 0, ordered: 0, delivered: 0 };
      row.total += 1;
      if (PENDING_STATUSES.has(r.status)) row.pending += 1;
      if (r.status === 'ordered') row.ordered += 1;
      if (r.status === 'delivered') row.delivered += 1;
      map.set(key, row);
    });
    return Array.from(map.values()).sort((a, b) => b.pending - a.pending);
  }, [requests, scope]);

  const textColor = isDark ? '#F1F5F9' : '#0F172A';
  const subtextColor = isDark ? '#94A3B8' : '#64748B';
  const borderColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)';

  const statCard = (icon: string, color: string, value: number, label: string) => (
    <SafeBlurView key={label} intensity={isDark ? 30 : 60} tint={isDark ? 'dark' : 'light'} style={[styles.card, { borderColor }]}>
      <View style={styles.cardIconBg}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <Text style={[styles.cardValue, { color: textColor }]}>{value}</Text>
      <Text style={[styles.cardLabel, { color: subtextColor }]}>{label}</Text>
    </SafeBlurView>
  );

  const pid = String(propertyId || '');

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0A0D14' : '#F8FAFC' }]}>
      <View style={[styles.header, { borderBottomColor: borderColor, backgroundColor: isDark ? '#0A0D14' : '#FFF' }]}>
        <Text style={[styles.title, { color: textColor }]}>Procurement</Text>
        <TouchableOpacity onPress={fetchData}>
          <Ionicons name="refresh" size={20} color={subtextColor} />
        </TouchableOpacity>
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabContainer}>
          {TABS.map(tab => (
            <TouchableOpacity
              key={tab.id}
              style={[styles.tab, { borderBottomColor: activeTab === tab.id ? '#7CB9A8' : 'transparent' }]}
              onPress={() => setActiveTab(tab.id as Tab)}
            >
              <Text style={[styles.tabText, { color: activeTab === tab.id ? '#7CB9A8' : subtextColor }]}>
                {tab.label.toUpperCase()}
                {tab.count ? ` (${tab.count})` : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {roles.canSeeAllProperties && (activeTab === 'overview' || activeTab === 'orders') && (
        <View style={styles.scopeRow}>
          {(['property', 'all'] as const).map(s => (
            <TouchableOpacity
              key={s}
              onPress={() => setScope(s)}
              style={[styles.scopeBtn, { borderColor, backgroundColor: scope === s ? '#7CB9A8' : 'transparent' }]}
            >
              <Text style={{ color: scope === s ? '#FFF' : subtextColor, fontWeight: '700', fontSize: 12 }}>
                {s === 'property' ? 'This property' : 'All properties'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {activeTab === 'overview' &&
        (loading && requests.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#7CB9A8" />
          </View>
        ) : (
          <ScrollView
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} tintColor="#7CB9A8" />}
          >
            <View style={styles.grid}>
              {statCard('document-text', '#7CB9A8', stats.total, 'TOTAL REQUESTS')}
              {statCard('time', '#F59E0B', stats.pending, 'PENDING')}
              {statCard('cube', '#3B82F6', stats.ordered, 'ORDERED')}
              {statCard('checkmark-circle', '#10B981', stats.delivered, 'DELIVERED')}
            </View>
            {stats.pendingQuotation > 0 && (
              <TouchableOpacity onPress={() => setActiveTab('orders')}>
                <Text style={{ color: '#F59E0B', fontWeight: '700', marginTop: 4 }}>
                  {stats.pendingQuotation} request{stats.pendingQuotation > 1 ? 's' : ''} awaiting quotation →
                </Text>
              </TouchableOpacity>
            )}
            {byProperty.length > 0 && (
              <View style={{ marginTop: 16 }}>
                <Text style={[styles.sectionTitle, { color: textColor }]}>By property</Text>
                {byProperty.map(row => (
                  <View key={row.name} style={[styles.propRow, { borderColor }]}>
                    <Text style={[styles.propName, { color: textColor }]} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={{ color: subtextColor, fontSize: 12 }}>
                      {row.total} total • {row.pending} pending • {row.ordered} ordered • {row.delivered} delivered
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        ))}

      {activeTab === 'orders' && (
        <ProcurementOrdersTab
          requests={requests}
          loading={loading}
          onRefresh={fetchData}
          propertyId={pid}
          userId={user?.id}
          roles={roles.orders}
          isDark={isDark}
          showProperty={scope === 'all'}
        />
      )}

      {activeTab === 'vendor' && roles.isProcurementUser && (
        <VendorRequestsTab
          propertyId={scope === 'all' ? undefined : pid}
          organizationId={membership?.org_id || undefined}
          canArrange={roles.isProcurementUser}
          isDark={isDark}
        />
      )}

      {activeTab === 'requisitions' && (
        <RequisitionsTab
          propertyId={pid}
          organizationId={organizationId}
          userId={user?.id || ''}
          roles={roles.requisitionRoles}
        />
      )}

      {activeTab === 'feedback' && (
        <FeedbackTab organizationId={organizationId} propertyId={pid} isPropertyAdmin={!roles.canManageCatalogAndPricing} />
      )}

      {activeTab === 'items' && roles.canManageCatalogAndPricing && (
        <CatalogManagerTab organizationId={organizationId} propertyId={pid} canManage={roles.canManageCatalogAndPricing} />
      )}

      {activeTab === 'settings' && roles.isSuperAdmin && (
        <ProcurementSettingsTab organizationId={organizationId} propertyId={pid} />
      )}

      {activeTab === 'history' && (
        <ScrollView
          style={styles.content}
          contentContainerStyle={styles.contentContainer}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={fetchData} tintColor="#7CB9A8" />}
        >
          {logs.map(log => (
            <View key={log.id} style={styles.logRow}>
              <Ionicons name="ellipse" size={8} color="#7CB9A8" style={{ marginTop: 6, marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.logAction, { color: textColor }]}>{log.action.replace(/_/g, ' ')}</Text>
                <Text style={[styles.logMeta, { color: subtextColor }]}>
                  {log.user?.full_name || 'System'} • {new Date(log.created_at).toLocaleString()}
                </Text>
              </View>
            </View>
          ))}
          {!loading && logs.length === 0 && (
            <Text style={{ color: subtextColor, textAlign: 'center', marginTop: 20 }}>No history.</Text>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { fontSize: 24, fontWeight: '800' },
  tabContainer: { paddingHorizontal: 20 },
  tab: { paddingVertical: 12, marginRight: 22, borderBottomWidth: 2 },
  tabText: { fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  scopeRow: { flexDirection: 'row', paddingHorizontal: 20, paddingTop: 10, gap: 8 },
  scopeBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { flex: 1 },
  contentContainer: { padding: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  card: { width: '48%', padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 12, overflow: 'hidden' },
  cardIconBg: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.05)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cardValue: { fontSize: 28, fontWeight: '800', marginTop: 12 },
  cardLabel: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5, marginTop: 4 },
  sectionTitle: { fontSize: 13, fontWeight: '800', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.5 },
  propRow: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 8 },
  propName: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  logRow: { flexDirection: 'row', marginBottom: 16 },
  logAction: { fontSize: 14, fontWeight: '700', textTransform: 'capitalize' },
  logMeta: { fontSize: 11, marginTop: 4 },
});
