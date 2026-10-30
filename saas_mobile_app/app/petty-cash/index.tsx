import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import ThemedRefreshControl from '@/components/ui/ThemedRefreshControl';
import PressableScale from '@/components/ui/PressableScale';
import { haptics } from '@/lib/haptics';
import {
  pettyCashService,
  PettyCashRequest,
  PC_STATUS_META,
  formatINR,
} from '@/services/pettyCashService';

type TabKey = 'my' | 'approvals' | 'disbursements' | 'all';

const TABS: Array<{ key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { key: 'my', label: 'My Claims', icon: 'wallet-outline' },
  { key: 'approvals', label: 'Approvals', icon: 'checkmark-circle-outline' },
  { key: 'disbursements', label: 'Disbursements', icon: 'cash-outline' },
  { key: 'all', label: 'All', icon: 'layers-outline' },
];

export default function PettyCashHomeScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<TabKey>('my');
  const [searchQuery, setSearchQuery] = useState('');

  // 1. Fetch user wallet balances (instant cache from MMKV)
  const walletKey = ['petty-cash', 'wallet'] as const;
  const { data: walletData, refetch: refetchWallet } = useServerQuery(walletKey, () =>
    pettyCashService.getWallet()
  );

  const wallet = walletData?.wallet || { received: 0, spent: 0, returned: 0, balance: 0 };

  // 2. Fetch requests list for active tab
  const requestsKey = ['petty-cash', 'list', activeTab] as const;
  const {
    data: requestData,
    isLoading,
    isError,
    error,
    refetch: refetchRequests,
    isFetching,
  } = useServerQuery(requestsKey, () => pettyCashService.getRequests(activeTab));

  const requests = requestData?.requests || [];

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });
    await Promise.all([refetchWallet(), refetchRequests()]);
  };

  const { refreshing, onRefresh } = usePullToRefresh(handleRefresh);

  const filteredRequests = useMemo(() => {
    if (!searchQuery.trim()) return requests;
    const q = searchQuery.toLowerCase().trim();
    return requests.filter(
      (r) =>
        r.request_no.toLowerCase().includes(q) ||
        r.purpose.toLowerCase().includes(q) ||
        (r.property?.name && r.property.name.toLowerCase().includes(q)) ||
        (r.category && r.category.toLowerCase().includes(q))
    );
  }, [requests, searchQuery]);

  const renderItem = ({ item }: { item: PettyCashRequest }) => {
    const meta = PC_STATUS_META[item.status] || {
      label: item.status,
      color: '#6B7280',
      bg: 'rgba(107, 114, 128, 0.15)',
    };
    const displayAmount = item.paid_amount || item.amount_requested;

    return (
      <PressableScale
        onPress={() => {
          haptics.select();
          router.push({
            pathname: '/petty-cash/[id]',
            params: { id: item.id },
          } as any);
        }}
        style={[
          styles.card,
          {
            backgroundColor: isDark ? colors.surface : '#FFFFFF',
            borderColor: isDark ? colors.border : '#E5E7EB',
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <View style={styles.requestNoRow}>
            <Text style={[styles.requestNo, { color: colors.primary }]}>{item.request_no}</Text>
            {item.category && (
              <View
                style={[
                  styles.categoryPill,
                  { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F3F4F6' },
                ]}
              >
                <Text style={[styles.categoryText, { color: colors.textSecondary }]}>
                  {item.category}
                </Text>
              </View>
            )}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
            <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
          </View>
        </View>

        <Text style={[styles.purposeText, { color: colors.textPrimary }]} numberOfLines={2}>
          {item.purpose}
        </Text>

        <View style={styles.amountRow}>
          <Text style={[styles.amountLabel, { color: colors.textSecondary }]}>
            {item.status === 'paid' ? 'Advance Disbursed' : 'Amount Claimed'}
          </Text>
          <Text style={[styles.amountValue, { color: colors.textPrimary }]}>
            {formatINR(displayAmount)}
          </Text>
        </View>

        {/* Progress if paid advance */}
        {item.status === 'paid' && item.paid_amount !== null && item.paid_amount > 0 && (
          <View style={styles.progressContainer}>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressText, { color: colors.textSecondary }]}>
                Accounted: {formatINR(item.actual_spent || 0)}
              </Text>
              <Text style={[styles.progressText, { color: colors.textSecondary }]}>
                {Math.round(((item.actual_spent || 0) / item.paid_amount) * 100)}%
              </Text>
            </View>
            <View
              style={[
                styles.progressBarBg,
                { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E5E7EB' },
              ]}
            >
              <View
                style={[
                  styles.progressBarFill,
                  {
                    backgroundColor: colors.primary,
                    width: `${Math.min(
                      100,
                      Math.round(((item.actual_spent || 0) / item.paid_amount) * 100)
                    )}%`,
                  },
                ]}
              />
            </View>
          </View>
        )}

        <View style={styles.cardFooter}>
          <View style={styles.footerItem}>
            <Ionicons name="business-outline" size={13} color={colors.textSecondary} />
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              {item.property?.name || 'General Property'}
            </Text>
          </View>
          <View style={styles.footerItem}>
            <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              {new Date(item.created_at).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
              })}
            </Text>
          </View>
        </View>
      </PressableScale>
    );
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[
            styles.iconButton,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
          ]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTextWrapper}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Petty Cash Wallet
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
            Advances & Expense Claims
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            haptics.select();
            router.push('/petty-cash/new' as any);
          }}
          style={[styles.newButton, { backgroundColor: colors.primaryFill }]}
        >
          <Ionicons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.newButtonText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Wallet Balance Hero Card */}
      <View style={styles.walletCardWrapper}>
        <View
          style={[
            styles.walletCard,
            {
              backgroundColor: isDark ? colors.surface : '#1E293B',
              borderColor: isDark ? colors.border : '#334155',
            },
          ]}
        >
          <View style={styles.walletTopRow}>
            <View>
              <Text style={styles.walletBalanceLabel}>AVAILABLE WALLET BALANCE</Text>
              <Text style={styles.walletBalanceValue}>{formatINR(wallet.balance)}</Text>
            </View>
            <View style={styles.walletIconCircle}>
              <Ionicons name="wallet" size={24} color="#10B981" />
            </View>
          </View>

          <View style={styles.walletDivider} />

          <View style={styles.walletMetricsRow}>
            <View style={styles.walletMetric}>
              <Text style={styles.metricLabel}>Disbursed</Text>
              <Text style={styles.metricValue}>{formatINR(wallet.received)}</Text>
            </View>
            <View style={styles.walletMetric}>
              <Text style={styles.metricLabel}>Spent / Bills</Text>
              <Text style={styles.metricValue}>{formatINR(wallet.spent)}</Text>
            </View>
            <View style={styles.walletMetric}>
              <Text style={styles.metricLabel}>Returned</Text>
              <Text style={styles.metricValue}>{formatINR(wallet.returned)}</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsRow}>
        {TABS.map((tab) => {
          const isSelected = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => {
                haptics.select();
                setActiveTab(tab.key);
              }}
              style={[
                styles.tabPill,
                isSelected
                  ? { backgroundColor: colors.primaryFill }
                  : {
                      backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F3F4F6',
                      borderColor: isDark ? colors.border : '#E5E7EB',
                      borderWidth: 1,
                    },
              ]}
            >
              <Ionicons
                name={tab.icon}
                size={13}
                color={isSelected ? '#FFFFFF' : colors.textSecondary}
              />
              <Text
                style={[
                  styles.tabPillText,
                  { color: isSelected ? '#FFFFFF' : colors.textPrimary },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: isDark ? colors.surface : '#FFFFFF',
              borderColor: isDark ? colors.border : '#E5E7EB',
            },
          ]}
        >
          <Ionicons name="search-outline" size={17} color={colors.textSecondary} />
          <TextInput
            placeholder="Search claim, purpose, or property..."
            placeholderTextColor={colors.textSecondary}
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={[styles.searchInput, { color: colors.textPrimary }]}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Content List */}
      {isLoading && requests.length === 0 ? (
        <LoadingState variant="list" />
      ) : isError && requests.length === 0 ? (
        <ErrorState
          error={error instanceof Error ? error.message : 'Could not load petty cash claims'}
          onRetry={handleRefresh}
        />
      ) : filteredRequests.length === 0 ? (
        <EmptyState
          icon="cash-outline"
          title="No Claims Found"
          message={
            searchQuery
              ? 'No petty cash requests match your search criteria'
              : activeTab === 'approvals'
              ? 'No pending approval requests assigned to you'
              : 'You have not submitted any petty cash claims yet'
          }
          actionLabel="Request Cash Advance"
          onAction={() => router.push('/petty-cash/new' as any)}
        />
      ) : (
        <FlatList
          data={filteredRequests}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <ThemedRefreshControl
              refreshing={refreshing || isFetching}
              onRefresh={onRefresh}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerTextWrapper: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    gap: 4,
  },
  newButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 13,
  },
  walletCardWrapper: {
    paddingHorizontal: 16,
    marginTop: 4,
    marginBottom: 12,
  },
  walletCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 10,
    elevation: 3,
  },
  walletTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  walletBalanceLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  walletBalanceValue: {
    fontSize: 26,
    fontWeight: '800',
    color: '#10B981',
    marginTop: 2,
    letterSpacing: -0.5,
  },
  walletIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  walletDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    marginVertical: 12,
  },
  walletMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  walletMetric: {
    flex: 1,
  },
  metricLabel: {
    fontSize: 11,
    color: '#94A3B8',
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F8FAFC',
    marginTop: 2,
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 10,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  tabPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  searchContainer: {
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    height: 40,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  card: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  requestNoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  requestNo: {
    fontSize: 13,
    fontWeight: '700',
  },
  categoryPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '500',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  purposeText: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
    marginBottom: 10,
  },
  amountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  amountLabel: {
    fontSize: 12,
  },
  amountValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  progressContainer: {
    marginVertical: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  progressText: {
    fontSize: 11,
  },
  progressBarBg: {
    height: 5,
    borderRadius: 2.5,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: 5,
    borderRadius: 2.5,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150,150,150,0.15)',
    paddingTop: 8,
    marginTop: 4,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  footerText: {
    fontSize: 11,
  },
});
