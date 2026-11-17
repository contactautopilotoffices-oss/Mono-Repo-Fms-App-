/**
 * Petty Cash home — mobile counterpart of web components/pettyCash/PettyCashDashboard.tsx.
 *
 * Tabs come from GET /api/petty-cash/context `caps`, exactly as web builds them:
 *   Overview (admin) · My Wallet & Requests · My Expenses · To Allocate (canAllocate) · To Approve (canApprove)
 *   · Assigned Requests & Spends (canAllocate|canApprove) · To Pay + Reconciliation (canDisburse)
 *   · All Requests + Vision AI Usage (admin) · Property Routing (canManageRouting)
 * Pending counts from the context are shown on the tabs. A "Needs you" strip lists
 * GET /api/petty-cash/pending-actions (web NotificationBell feed).
 */
import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import ThemedRefreshControl from '@/components/ui/ThemedRefreshControl';
import IconButton from '@/components/ui/IconButton';
import PressableScale from '@/components/ui/PressableScale';
import PageTransition from '@/components/ui/PageTransition';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { PcCard, PcNotice } from '@/components/petty-cash/PcBits';
import { PC_KEYS, usePettyCashContext } from '@/components/petty-cash/usePettyCash';
import RequestQueue from '@/components/petty-cash/RequestQueue';
import ExpenseHistoryTab from '@/components/petty-cash/ExpenseHistoryTab';
import OverviewTab from '@/components/petty-cash/OverviewTab';
import VisionUsageTab from '@/components/petty-cash/VisionUsageTab';
import RoutingSettings from '@/components/petty-cash/RoutingSettings';
import { pettyCashService, formatINR, type PettyCashCountKey, type PettyCashTab } from '@/services/pettyCashService';

type TabKey = PettyCashTab | 'overview' | 'expenses' | 'vision_usage' | 'routing';

export default function PettyCashHomeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const ctxQ = usePettyCashContext();
  const context = ctxQ.data;
  const [selectedTab, setTab] = useState<TabKey | null>(null);
  const tab: TabKey = selectedTab || (context?.caps.isAdmin ? 'overview' : 'mine');

  const pendingQ = useServerQuery(
    ['petty-cash', 'pending-actions', context?.organization_id || ''],
    () => pettyCashService.getPendingActions(context?.organization_id),
    { enabled: !!context, staleTime: 30 * 1000 }
  );

  const tabs = useMemo(() => {
    const caps = context?.caps;
    return [
      ...(caps?.isAdmin ? [{ key: 'overview' as TabKey, label: 'Overview' }] : []),
      { key: 'mine' as TabKey, label: 'My Wallet & Requests' },
      { key: 'expenses' as TabKey, label: 'My Expenses' },
      ...(caps?.canAllocate ? [{ key: 'allocations' as TabKey, label: 'To Allocate' }] : []),
      ...(caps?.canApprove ? [{ key: 'approvals' as TabKey, label: 'To Approve' }] : []),
      ...(caps?.canAllocate || caps?.canApprove ? [{ key: 'assigned' as TabKey, label: 'Assigned Requests & Spends' }] : []),
      ...(caps?.canDisburse
        ? [
            { key: 'disbursements' as TabKey, label: 'To Pay' },
            { key: 'reconciliation' as TabKey, label: 'Reconciliation' },
          ]
        : []),
      ...(caps?.isAdmin
        ? [
            { key: 'all' as TabKey, label: 'All Requests' },
            { key: 'vision_usage' as TabKey, label: 'Vision AI Usage' },
          ]
        : []),
      ...(caps?.canManageRouting ? [{ key: 'routing' as TabKey, label: 'Property Routing' }] : []),
    ];
  }, [context?.caps]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: PC_KEYS.all });
  }, [queryClient]);
  const { refreshing, onRefresh } = usePullToRefresh(refresh);

  const openRequest = useCallback(
    (id: string) => router.push({ pathname: '/petty-cash/[id]', params: { id } } as any),
    [router]
  );

  const wallet = context?.wallet;
  const pending = pendingQ.data?.actions || [];

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <IconButton icon="arrow-back" accessibilityLabel="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.kicker, { color: colors.textTertiary }]}>FINANCE & OPERATIONS</Text>
          <Text style={[styles.title, { color: colors.textPrimary }]}>Petty Cash</Text>
        </View>
        <PressableScale
          haptic="tap"
          disabled={!context?.properties.length}
          onPress={() => router.push('/petty-cash/new' as any)}
          accessibilityLabel="Request Petty Cash"
          style={[styles.newBtn, { backgroundColor: colors.primaryFill, opacity: context?.properties.length ? 1 : 0.45 }]}
        >
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.newBtnText}>Request</Text>
        </PressableScale>
      </View>

      {ctxQ.isLoading && !context ? (
        <LoadingState variant="list" count={4} />
      ) : !context ? (
        <ErrorState error={ctxQ.error} fallback="Could not load wallet and permissions" onRetry={() => ctxQ.refetch()} />
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          keyboardShouldPersistTaps="handled"
        >
          {pending.length ? (
            <PcCard>
              <Text style={[styles.section, { color: colors.textSecondary }]}>NEEDS YOU ({pending.length})</Text>
              {pending.slice(0, 5).map((a) => (
                <PressableScale
                  key={a.id}
                  haptic="select"
                  disabled={!a.request_id}
                  onPress={() => a.request_id && openRequest(a.request_id)}
                  style={styles.pendingRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.pendingTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                      {a.title}
                    </Text>
                    <Text style={[styles.pendingSub, { color: colors.textSecondary }]} numberOfLines={1}>
                      {a.subtitle}
                    </Text>
                  </View>
                  <Text style={[styles.badge, { color: colors.primary }]}>{a.badgeLabel}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                </PressableScale>
              ))}
            </PcCard>
          ) : null}

          {tab === 'mine' && wallet ? (
            <>
              <View style={styles.walletGrid}>
                {(
                  [
                    ['received', 'Received', 'arrow-down-outline'],
                    ['spent', 'Spent', 'arrow-up-outline'],
                    ['returned', 'Returned', 'refresh-outline'],
                    ['balance', 'Available balance', 'wallet-outline'],
                  ] as const
                ).map(([key, label, icon]) => (
                  <View
                    key={key}
                    style={[
                      styles.walletTile,
                      { backgroundColor: colors.surface, borderColor: key === 'balance' ? colors.primary : colors.border },
                    ]}
                  >
                    <View style={styles.walletHead}>
                      <Text style={[styles.walletLabel, { color: colors.textTertiary }]}>{label}</Text>
                      <Ionicons name={icon} size={16} color={colors.primary} />
                    </View>
                    <Text style={[styles.walletValue, { color: colors.textPrimary }]}>{formatINR(wallet[key])}</Text>
                  </View>
                ))}
              </View>
              {wallet.blocker ? <PcNotice tone="warning" text={`Next request unavailable: ${wallet.blocker}`} /> : null}
              {!context.properties.length ? <PcNotice tone="warning" text="An active property assignment is needed to request cash." /> : null}
            </>
          ) : null}
          {context.counts_error && tab !== 'overview' ? <PcNotice tone="warning" text={context.counts_error} /> : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
            {tabs.map((t) => {
              const active = t.key === tab;
              const count = context.counts?.[t.key as PettyCashCountKey];
              return (
                <PressableScale
                  key={t.key}
                  haptic="select"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={count ? `${t.label}, ${count} pending` : t.label}
                  onPress={() => setTab(t.key)}
                  style={[
                    styles.tab,
                    active ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill } : { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.tabText, { color: active ? '#FFFFFF' : colors.textPrimary }]}>{t.label}</Text>
                  {count ? (
                    <View style={[styles.count, { backgroundColor: active ? 'rgba(255,255,255,0.25)' : `${colors.primary}22` }]}>
                      <Text style={[styles.countText, { color: active ? '#FFFFFF' : colors.primary }]}>{count}</Text>
                    </View>
                  ) : null}
                </PressableScale>
              );
            })}
          </ScrollView>

          <PageTransition key={`${context.organization_id}:${tab}`}>
            {tab === 'routing' ? (
              <RoutingSettings context={context} onSaved={() => void ctxQ.refetch()} />
            ) : tab === 'expenses' ? (
              <ExpenseHistoryTab org={context.organization_id} onOpen={openRequest} />
            ) : tab === 'overview' ? (
              <OverviewTab org={context.organization_id} countsIssue={context.counts_error} onOpen={openRequest} />
            ) : tab === 'vision_usage' ? (
              <VisionUsageTab org={context.organization_id} onOpenRequest={openRequest} />
            ) : (
              <RequestQueue context={context} tab={tab} onOpen={openRequest} onChanged={() => void ctxQ.refetch()} />
            )}
          </PageTransition>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  kicker: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { fontSize: 22, fontWeight: '800' },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 12, paddingHorizontal: 12, minHeight: 40 },
  newBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  scroll: { paddingHorizontal: 16, paddingBottom: 40 },
  section: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginBottom: 6 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, minHeight: 44 },
  pendingTitle: { fontSize: 13, fontWeight: '700' },
  pendingSub: { fontSize: 12, marginTop: 2 },
  badge: { fontSize: 11, fontWeight: '700' },
  walletGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  walletTile: { width: '48.5%', borderWidth: 1, borderRadius: 18, padding: 12 },
  walletHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  walletLabel: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
  walletValue: { fontSize: 20, fontWeight: '800', marginTop: 6 },
  tabs: { gap: 8, paddingVertical: 4, marginBottom: 12 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 40 },
  tabText: { fontSize: 13, fontWeight: '700' },
  count: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 },
  countText: { fontSize: 11, fontWeight: '800' },
});
