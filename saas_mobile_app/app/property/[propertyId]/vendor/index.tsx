// @ts-nocheck
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ScrollView,
  StatusBar,
  Modal,
} from 'react-native';
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import { useGlobalSearchParams, useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context';
import { useAuth } from '@/hooks/useAuth';
import { Colors } from '@/constants/Colors';
import { serverApi } from '@/lib/serverApi';
import { LinearGradient } from 'expo-linear-gradient';
import SafeBlurView from '@/components/ui/SafeBlurView';
import {
  ChevronLeft,
  Store,
  Wallet,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertCircle,
  Calendar,
  DollarSign,
  ChevronRight,
  X
} from 'lucide-react-native';
import { format } from 'date-fns';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { queryKeys } from '@/utils/queryKeys';

// Real vendors columns (database.types.ts): shop_name / vendor_name, no name / service_type.
interface Vendor {
  id: string;
  property_id: string;
  organization_id?: string;
  shop_name: string;
  vendor_name?: string;
  user_id?: string;
  commission_rate?: number;
  status: string | null;
  created_at?: string | null;
}

interface CommissionCycle {
  id: string;
  vendor_id: string;
  cycle_number: number;
  cycle_start: string;
  cycle_end: string;
  commission_rate: number;
  total_revenue: number;
  /** Web reads and writes commission_due (= total_revenue x rate / 100). */
  commission_due?: number | null;
  commission_amount?: number | null;
  status: 'in_progress' | 'payable' | 'paid' | 'overdue';
  paid_at?: string;
}

export default function VendorRevenueScreen() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const insets = useSafeAreaInsets();
  const isDark = theme === 'dark';
  const { membership } = useAuth();

  const [selectedVendor, setSelectedVendor] = useState<Vendor | null>(null);
  const [vendorCycles, setVendorCycles] = useState<CommissionCycle[]>([]);
  const [currentCycle, setCurrentCycle] = useState<CommissionCycle | null>(null);
  const [dailyBreakdown, setDailyBreakdown] = useState<any[]>([]);
  const [isVendorLoading, setIsVendorLoading] = useState(false);

  const isAdmin = useMemo(() => {
    if (!membership || !propertyId) return false;
    const prop = membership.properties.find((p) => p.id === propertyId);
    return prop ? ['property_admin', 'org_admin', 'org_super_admin', 'master_admin'].includes(prop.role.toLowerCase()) : false;
  }, [membership, propertyId]);

  // All vendors of the property (web includes inactive ones), ordered by shop_name.
  // Errors are surfaced to the query instead of being swallowed into an empty list.
  const fetchVendors = useCallback(async () => {
    if (!propertyId) return [];
    const { data, error } = await serverApi.get<{ vendors: Vendor[] }>(`/api/vendors?propertyId=${propertyId}`);
    if (error) throw new Error(error.message || 'Failed to fetch vendors');
    return data?.vendors ?? [];
  }, [propertyId]);

  // Cycles are read through the vendor endpoint, which checks property access
  // (the generic /api/query read let any user read any vendor's cycles).
  const fetchVendorData = async (vendorId: string) => {
    setIsVendorLoading(true);
    setVendorCycles([]);
    setCurrentCycle(null);
    setDailyBreakdown([]);
    try {
      const { data, error } = await serverApi.get<{
        cycles: CommissionCycle[];
        current_cycle: CommissionCycle | null;
        daily_breakdown: any[];
      }>(`/api/vendors/${vendorId}/commission-cycles`);

      if (error) throw new Error(error.message || 'Failed to fetch vendor data');

      const allCycles = (data?.cycles || []) as CommissionCycle[];
      setVendorCycles(allCycles);
      setCurrentCycle(data?.current_cycle ?? null);
      setDailyBreakdown(data?.daily_breakdown ?? []);
    } catch (err) {
      console.error('Error fetching vendor data:', err);
    } finally {
      setIsVendorLoading(false);
    }
  };

  const { data: vendors = [], isLoading, isFetching, refetch, error: vendorsError } = useServerQuery<Vendor[]>(
    queryKeys.property.vendor(propertyId),
    fetchVendors,
    { staleTime: 1000 * 60 * 5 }
  );

  // Pull-to-refresh spinner is driven by the gesture, not by isFetching:
  // bound to isFetching, every background revalidation looked like a full reload.
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(refetch);

  const cycleCommission = (cycle: CommissionCycle) =>
    Number(cycle.commission_due ?? cycle.commission_amount ?? 0) || 0;

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(amount);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid': return '#10B981';
      case 'payable': return '#6366F1';
      case 'in_progress': return '#F59E0B';
      case 'overdue': return '#F43F5E';
      default: return colors.textSecondary;
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'paid': return 'Paid';
      case 'payable': return 'Ready for Payout';
      case 'in_progress': return 'In Progress';
      case 'overdue': return 'Overdue';
      default: return status;
    }
  };

  const openVendorDetails = (vendor: Vendor) => {
    setSelectedVendor(vendor);
    fetchVendorData(vendor.id);
  };

  if (isLoading && vendors.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={{ flex: 1, paddingHorizontal: 16 }}>
          <SkeletonLoader type="list" count={5} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusBar barStyle="light-content" />
      <LinearGradient colors={isDark ? ['#0f172a', '#1e1b4b', '#0f172a'] : ['#eef2f6', '#f8fafc', '#ffffff']} style={StyleSheet.absoluteFillObject} />

      <SafeBlurView intensity={80} tint={isDark ? 'dark' : 'light'} style={[styles.header, { paddingTop: insets.top + 16, borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)' }]}>
        <View style={[StyleSheet.absoluteFillObject, { backgroundColor: isDark ? 'rgba(22,27,40,0.65)' : 'rgba(255,255,255,0.7)' }]} />
        <View style={styles.headerTop}>
          <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
            <ChevronLeft size={24} color={isDark ? '#FFFFFF' : '#0f172a'} />
          </TouchableOpacity>
          <View style={styles.headerTitleWrap}>
            <Text style={[styles.headerTitle, { color: isDark ? '#FFFFFF' : '#0f172a' }]}>Vendor Revenue</Text>
            <Text style={[styles.headerSubtitle, { color: isDark ? 'rgba(255,255,255,0.5)' : '#64748B' }]}>{vendors.length} Vendors</Text>
          </View>
        </View>
      </SafeBlurView>

      <FlatList
        data={vendors}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} tintColor={colors.primary} />}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Store size={48} color={colors.textTertiary} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {vendorsError ? `Could not load vendors: ${vendorsError.message}` : 'No vendors found'}
            </Text>
          </View>
        }
        renderItem={({ item: vendor }) => (
          <TouchableOpacity 
            style={[styles.vendorCard, { backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#FFFFFF', borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]} 
            onPress={() => openVendorDetails(vendor)}
          >
            <View style={styles.vendorHeader}>
              <View style={[styles.vendorIconWrap, { backgroundColor: colors.primary + '20' }]}>
                <Store size={20} color={colors.primary} />
              </View>
              <View style={styles.vendorInfo}>
                <Text style={[styles.vendorName, { color: colors.text }]}>{vendor.shop_name}</Text>
                <Text style={[styles.vendorType, { color: colors.textSecondary }]}>{vendor.vendor_name || 'Vendor'}</Text>
              </View>
              <ChevronRight size={20} color={colors.textTertiary} />
            </View>
            
            <View style={[styles.vendorStats, { borderTopColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)' }]}>
              <View style={styles.statItem}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>COMMISSION</Text>
                <Text style={[styles.statValue, { color: colors.text }]}>{vendor.commission_rate || 0}%</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={[styles.statLabel, { color: colors.textSecondary }]}>STATUS</Text>
                <Text style={[styles.statValue, { color: colors.text, textTransform: 'capitalize' }]}>{vendor.status || '-'}</Text>
              </View>
            </View>
          </TouchableOpacity>
        )}
      />

      <Modal visible={!!selectedVendor} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>{selectedVendor?.shop_name}</Text>
                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>Revenue Dashboard</Text>
              </View>
              <TouchableOpacity style={[styles.closeBtn, { backgroundColor: colors.surface }]} onPress={() => setSelectedVendor(null)}>
                <X size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            {isVendorLoading ? (
              <View style={{ padding: 16 }}>
                <SkeletonLoader type="list" count={3} />
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalScroll}>
                {currentCycle ? (
                  <View style={[styles.activeCycleCard, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '30' }]}>
                    <View style={styles.cycleHeaderRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <TrendingUp size={16} color={colors.primary} />
                        <Text style={[styles.cycleCardTitle, { color: colors.primary }]}>Current Cycle (C{currentCycle.cycle_number})</Text>
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: getStatusColor(currentCycle.status) + '20' }]}>
                        <Text style={[styles.statusText, { color: getStatusColor(currentCycle.status) }]}>{getStatusLabel(currentCycle.status)}</Text>
                      </View>
                    </View>
                    <View style={styles.cycleDates}>
                      <Calendar size={14} color={colors.textSecondary} />
                      <Text style={[styles.cycleDateText, { color: colors.textSecondary }]}>
                        {format(new Date(currentCycle.cycle_start), 'MMM d, yyyy')} - {format(new Date(currentCycle.cycle_end), 'MMM d, yyyy')}
                      </Text>
                    </View>
                    
                    <View style={styles.cycleMoneyRow}>
                      <View style={styles.moneyBox}>
                        <Text style={[styles.moneyLabel, { color: colors.textSecondary }]}>TOTAL REVENUE</Text>
                        <Text style={[styles.moneyValue, { color: colors.text }]}>{formatCurrency(currentCycle.total_revenue || 0)}</Text>
                      </View>
                      <View style={[styles.moneyDivider, { backgroundColor: colors.border }]} />
                      <View style={styles.moneyBox}>
                        <Text style={[styles.moneyLabel, { color: colors.textSecondary }]}>OUR COMMISSION ({currentCycle.commission_rate}%)</Text>
                        <Text style={[styles.moneyValue, { color: colors.primary }]}>{formatCurrency(cycleCommission(currentCycle))}</Text>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={[styles.noCycleCard, { backgroundColor: colors.surface }]}>
                    <Text style={[styles.noCycleText, { color: colors.textSecondary }]}>No active commission cycle</Text>
                  </View>
                )}

                <Text style={[styles.sectionTitle, { color: colors.text }]}>Cycle History</Text>
                {vendorCycles.filter(c => c.id !== currentCycle?.id).length > 0 ? (
                  vendorCycles.filter(c => c.id !== currentCycle?.id).map((cycle) => (
                    <View key={cycle.id} style={[styles.historyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                      <View style={styles.historyTop}>
                        <Text style={[styles.historyCycleNum, { color: colors.text }]}>Cycle {cycle.cycle_number}</Text>
                        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(cycle.status) + '20' }]}>
                          <Text style={[styles.statusText, { color: getStatusColor(cycle.status) }]}>{getStatusLabel(cycle.status)}</Text>
                        </View>
                      </View>
                      <Text style={[styles.historyDates, { color: colors.textSecondary }]}>
                        {format(new Date(cycle.cycle_start), 'MMM d')} - {format(new Date(cycle.cycle_end), 'MMM d, yyyy')}
                      </Text>
                      <View style={styles.historyMoneyRow}>
                        <Text style={[styles.historyRevenue, { color: colors.textSecondary }]}>Rev: {formatCurrency(cycle.total_revenue || 0)}</Text>
                        <Text style={[styles.historyCommission, { color: colors.text }]}>Fee: {formatCurrency(cycleCommission(cycle))}</Text>
                      </View>
                    </View>
                  ))
                ) : (
                  <Text style={[styles.emptyText, { color: colors.textTertiary }]}>No previous cycles found.</Text>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 20, paddingBottom: 18, borderBottomWidth: 1, zIndex: 10 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  headerTitleWrap: { flex: 1 },
  headerTitle: { fontSize: 22, fontFamily: 'Poppins-Bold', letterSpacing: -0.5 },
  headerSubtitle: { fontSize: 12, fontFamily: 'Urbanist-Medium', marginTop: 1 },
  
  listContent: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40 },
  emptyState: { alignItems: 'center', marginTop: 100 },
  emptyTitle: { marginTop: 16, fontSize: 18, fontFamily: 'Poppins-Bold' },
  emptyText: { fontSize: 14, fontFamily: 'Urbanist-Regular', textAlign: 'center', marginTop: 10 },
  
  vendorCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 12 },
  vendorHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  vendorIconWrap: { width: 48, height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  vendorInfo: { flex: 1 },
  vendorName: { fontSize: 16, fontFamily: 'Poppins-Bold' },
  vendorType: { fontSize: 12, fontFamily: 'Urbanist-Medium' },
  
  vendorStats: { flexDirection: 'row', marginTop: 16, paddingTop: 16, borderTopWidth: 1 },
  statItem: { flex: 1 },
  statLabel: { fontSize: 10, fontFamily: 'Urbanist-Bold', letterSpacing: 0.5, marginBottom: 4 },
  statValue: { fontSize: 16, fontFamily: 'Poppins-Bold' },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { height: '85%', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', alignItems: 'center', padding: 20, borderBottomWidth: 1 },
  modalTitle: { fontSize: 20, fontFamily: 'Poppins-Bold' },
  modalSubtitle: { fontSize: 14, fontFamily: 'Urbanist-Medium' },
  closeBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  
  modalScroll: { padding: 20 },
  
  activeCycleCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 24 },
  cycleHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  cycleCardTitle: { fontSize: 14, fontFamily: 'Poppins-Bold' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  statusText: { fontSize: 10, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase' },
  cycleDates: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 16 },
  cycleDateText: { fontSize: 12, fontFamily: 'Urbanist-Medium' },
  
  cycleMoneyRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: 12 },
  moneyBox: { flex: 1 },
  moneyLabel: { fontSize: 10, fontFamily: 'Urbanist-Bold', marginBottom: 4 },
  moneyValue: { fontSize: 18, fontFamily: 'Poppins-Bold' },
  moneyDivider: { width: 1, height: '100%', marginHorizontal: 12 },
  
  noCycleCard: { padding: 20, borderRadius: 12, alignItems: 'center', marginBottom: 24 },
  noCycleText: { fontFamily: 'Urbanist-Medium' },
  
  sectionTitle: { fontSize: 18, fontFamily: 'Poppins-Bold', marginBottom: 12 },
  
  historyCard: { borderRadius: 12, borderWidth: 1, padding: 14, marginBottom: 10 },
  historyTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  historyCycleNum: { fontSize: 14, fontFamily: 'Poppins-Bold' },
  historyDates: { fontSize: 12, fontFamily: 'Urbanist-Regular', marginBottom: 12 },
  historyMoneyRow: { flexDirection: 'row', justifyContent: 'space-between' },
  historyRevenue: { fontSize: 13, fontFamily: 'Urbanist-Medium' },
  historyCommission: { fontSize: 14, fontFamily: 'Poppins-Bold' },
});
