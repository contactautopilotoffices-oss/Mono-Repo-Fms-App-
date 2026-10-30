import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { haptics } from '@/lib/haptics';
import {
  pettyCashService,
  PettyCashDetailResponse,
  PC_STATUS_META,
  formatINR,
} from '@/services/pettyCashService';

type ActiveTab = 'expenses' | 'activity' | 'ledger';

export default function PettyCashDetailScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id: string }>();
  const requestId = params.id as string;

  const [activeTab, setActiveTab] = useState<ActiveTab>('expenses');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Cached server query - paints instantly from MMKV dehydrate cache
  const detailQueryKey = ['petty-cash', 'detail', requestId] as const;
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useServerQuery(detailQueryKey, () => pettyCashService.getRequest(requestId));

  const handleAction = (action: string, actionTitle: string, requiresRemark = false) => {
    Alert.alert(
      `${actionTitle}?`,
      `Are you sure you want to ${actionTitle.toLowerCase()} this petty cash request?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: actionTitle,
          style: action === 'reject' ? 'destructive' : 'default',
          onPress: async () => {
            try {
              setSubmittingAction(true);
              haptics.tap();
              await pettyCashService.applyAction(requestId, action);
              haptics.success();
              await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });
              await refetch();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Action failed');
            } finally {
              setSubmittingAction(false);
            }
          },
        },
      ]
    );
  };

  const handleSettleSubmit = () => {
    Alert.alert(
      'Submit for Settlement?',
      'All logged receipts will be sent to the accounts team for final settlement verification.',
      [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Submit Settlement',
          onPress: async () => {
            try {
              setSubmittingAction(true);
              haptics.tap();
              await pettyCashService.applyAction(requestId, 'settle_submit');
              haptics.success();
              Alert.alert('Submitted', 'Your petty cash claim has been submitted for settlement.');
              await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });
              await refetch();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Could not submit settlement');
            } finally {
              setSubmittingAction(false);
            }
          },
        },
      ]
    );
  };

  // Only show full loading spinner when there is NO cached data at all
  if (isLoading && !data) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Loading claim details...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (isError && !data) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.centerBox}>
          <Text style={[styles.errorText, { color: colors.textPrimary }]}>
            {error instanceof Error ? error.message : 'Could not load claim'}
          </Text>
          <TouchableOpacity onPress={() => refetch()} style={styles.backButton}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Retry</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!data?.request) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.centerBox}>
          <Text style={[styles.errorText, { color: colors.textPrimary }]}>Request not found</Text>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>Go Back</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const { request, expenses, activity, wallet } = data;
  const meta = PC_STATUS_META[request.status] || {
    label: request.status,
    color: '#6B7280',
    bg: 'rgba(107, 114, 128, 0.15)',
  };

  const isDisbursed = request.status === 'paid';
  const totalDisbursed = request.paid_amount || 0;
  const totalSpent = wallet?.spent || 0;
  const remainingCash = Math.max(0, totalDisbursed - totalSpent);
  const accountedPct = totalDisbursed > 0 ? Math.round((totalSpent / totalDisbursed) * 100) : 0;

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'bottom', 'left', 'right']}
    >
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[
            styles.iconBtn,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
          ]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleWrap}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            {request.request_no}
          </Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
            {request.property?.name || 'Property'} •{' '}
            {new Date(request.created_at).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: meta.bg }]}>
          <Text style={[styles.statusText, { color: meta.color }]}>{meta.label}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isFetching}
            onRefresh={async () => {
              await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });
              await refetch();
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={isDark ? colors.surface : '#FFFFFF'}
          />
        }
      >
        {/* Purpose Card */}
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? colors.surface : '#FFFFFF',
              borderColor: isDark ? colors.border : '#E5E7EB',
            },
          ]}
        >
          <Text style={[styles.cardSubtitle, { color: colors.textSecondary }]}>
            PURPOSE / JUSTIFICATION
          </Text>
          <Text style={[styles.purposeText, { color: colors.textPrimary }]}>
            {request.purpose}
          </Text>

          <View style={styles.metaGrid}>
            <View style={styles.metaCell}>
              <Text style={[styles.metaCellLabel, { color: colors.textSecondary }]}>Requested By</Text>
              <Text style={[styles.metaCellValue, { color: colors.textPrimary }]}>
                {request.requester?.full_name || 'Staff Member'}
              </Text>
            </View>
            <View style={styles.metaCell}>
              <Text style={[styles.metaCellLabel, { color: colors.textSecondary }]}>Category</Text>
              <Text style={[styles.metaCellValue, { color: colors.textPrimary }]}>
                {request.category || 'General'}
              </Text>
            </View>
            {request.recipient_name && (
              <View style={styles.metaCell}>
                <Text style={[styles.metaCellLabel, { color: colors.textSecondary }]}>Cash Custodian</Text>
                <Text style={[styles.metaCellValue, { color: colors.textPrimary }]}>
                  {request.recipient_name}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Balance Hero Card */}
        <View
          style={[
            styles.balanceHeroCard,
            {
              backgroundColor: isDark ? colors.surface : '#1E293B',
              borderColor: isDark ? colors.border : '#334155',
            },
          ]}
        >
          <View style={styles.balanceTopRow}>
            <View>
              <Text style={styles.balanceHeroLabel}>
                {isDisbursed ? 'REMAINING CASH IN HAND' : 'CLAIM AMOUNT'}
              </Text>
              <Text style={styles.balanceHeroValue}>
                {formatINR(isDisbursed ? remainingCash : request.amount_requested)}
              </Text>
            </View>
            <View style={styles.cashIconWrap}>
              <Ionicons name="cash" size={26} color="#10B981" />
            </View>
          </View>

          {isDisbursed && (
            <View style={styles.progressSection}>
              <View style={styles.progressRow}>
                <Text style={styles.progressLabel}>
                  Disbursed: {formatINR(totalDisbursed)} • Spent: {formatINR(totalSpent)}
                </Text>
                <Text style={styles.progressLabel}>{accountedPct}%</Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(100, accountedPct)}%`,
                      backgroundColor: accountedPct >= 100 ? '#EF4444' : '#10B981',
                    },
                  ]}
                />
              </View>
            </View>
          )}
        </View>

        {/* Quick Action Buttons */}
        {isDisbursed && (
          <View style={styles.actionsRow}>
            <TouchableOpacity
              onPress={() => {
                haptics.select();
                router.push({
                  pathname: '/petty-cash/record-expense',
                  params: {
                    requestId: request.id,
                    propertyId: request.property_id,
                    requestNo: request.request_no,
                    remainingBalance: String(remainingCash),
                  },
                } as any);
              }}
              style={[styles.primaryActionBtn, { backgroundColor: colors.primaryFill }]}
            >
              <Ionicons name="receipt-outline" size={18} color="#FFFFFF" />
              <Text style={styles.primaryActionText}>+ Record Bill / Expense</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleSettleSubmit}
              disabled={submittingAction || expenses.length === 0}
              style={[
                styles.secondaryActionBtn,
                {
                  backgroundColor: isDark ? 'rgba(112, 143, 150, 0.15)' : 'rgba(90, 122, 129, 0.1)',
                  borderColor: colors.primary,
                },
                expenses.length === 0 && { opacity: 0.5 },
              ]}
            >
              <Ionicons name="shield-checkmark-outline" size={17} color={colors.primary} />
              <Text style={[styles.secondaryActionText, { color: colors.primary }]}>
                Submit Settlement
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Tabs Row */}
        <View style={styles.tabsRow}>
          <TouchableOpacity
            onPress={() => {
              haptics.select();
              setActiveTab('expenses');
            }}
            style={[
              styles.tabPill,
              activeTab === 'expenses'
                ? { backgroundColor: colors.primaryFill }
                : {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F3F4F6',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                    borderWidth: 1,
                  },
            ]}
          >
            <Text
              style={[
                styles.tabPillText,
                { color: activeTab === 'expenses' ? '#FFFFFF' : colors.textPrimary },
              ]}
            >
              Logged Expenses ({expenses.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              haptics.select();
              setActiveTab('activity');
            }}
            style={[
              styles.tabPill,
              activeTab === 'activity'
                ? { backgroundColor: colors.primaryFill }
                : {
                    backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F3F4F6',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                    borderWidth: 1,
                  },
            ]}
          >
            <Text
              style={[
                styles.tabPillText,
                { color: activeTab === 'activity' ? '#FFFFFF' : colors.textPrimary },
              ]}
            >
              Workflow Timeline ({activity.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Tab 1: Expenses */}
        {activeTab === 'expenses' && (
          <View style={styles.tabContent}>
            {expenses.length === 0 ? (
              <View
                style={[
                  styles.emptyBox,
                  {
                    backgroundColor: isDark ? colors.surface : '#FFFFFF',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              >
                <Ionicons name="receipt-outline" size={36} color={colors.textSecondary} />
                <Text style={[styles.emptyBoxTitle, { color: colors.textPrimary }]}>
                  No Bills Logged Yet
                </Text>
                <Text style={[styles.emptyBoxSub, { color: colors.textSecondary }]}>
                  Tap "+ Record Bill / Expense" above to add expenses and photograph receipts.
                </Text>
              </View>
            ) : (
              expenses.map((exp) => (
                <View
                  key={exp.id}
                  style={[
                    styles.expenseCard,
                    {
                      backgroundColor: isDark ? colors.surface : '#FFFFFF',
                      borderColor: isDark ? colors.border : '#E5E7EB',
                    },
                  ]}
                >
                  <View style={styles.expenseTopRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.vendorText, { color: colors.textPrimary }]}>
                        {exp.vendor}
                      </Text>
                      <Text style={[styles.expenseDateText, { color: colors.textSecondary }]}>
                        {exp.expense_date} • {exp.category}
                      </Text>
                    </View>
                    <Text style={[styles.expenseAmount, { color: colors.textPrimary }]}>
                      {formatINR(exp.amount)}
                    </Text>
                  </View>

                  <View style={styles.paymentInfoRow}>
                    <View
                      style={[
                        styles.badge,
                        { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F3F4F6' },
                      ]}
                    >
                      <Ionicons name="card-outline" size={12} color={colors.textSecondary} />
                      <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
                        {exp.payment_mode}
                      </Text>
                    </View>

                    {exp.payment_ref ? (
                      <View
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isDark
                              ? 'rgba(59, 130, 246, 0.15)'
                              : 'rgba(59, 130, 246, 0.1)',
                          },
                        ]}
                      >
                        <Text style={[styles.badgeText, { color: '#3B82F6' }]}>
                          UTR: {exp.payment_ref}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {exp.remarks ? (
                    <Text style={[styles.remarksText, { color: colors.textSecondary }]}>
                      {exp.remarks}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        )}

        {/* Tab 2: Activity Timeline */}
        {activeTab === 'activity' && (
          <View style={styles.tabContent}>
            {activity.map((act, idx) => (
              <View key={act.id || idx} style={styles.timelineRow}>
                <View style={styles.timelineIconCol}>
                  <View style={[styles.timelineDot, { backgroundColor: colors.primary }]} />
                  {idx < activity.length - 1 && (
                    <View
                      style={[
                        styles.timelineLine,
                        { backgroundColor: isDark ? colors.border : '#E5E7EB' },
                      ]}
                    />
                  )}
                </View>
                <View style={styles.timelineBody}>
                  <Text style={[styles.actionTitle, { color: colors.textPrimary }]}>
                    {act.action.replace(/_/g, ' ').toUpperCase()}
                  </Text>
                  <Text style={[styles.actionActor, { color: colors.textSecondary }]}>
                    By {act.actor?.full_name || 'System'} •{' '}
                    {new Date(act.created_at).toLocaleString('en-IN', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </Text>
                  {act.remark && (
                    <Text style={[styles.actionRemark, { color: colors.textPrimary }]}>
                      "{act.remark}"
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  errorText: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  backButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#4F6E75',
    borderRadius: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  headerSub: {
    fontSize: 12,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    gap: 12,
  },
  card: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
  },
  cardSubtitle: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  purposeText: {
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
    marginBottom: 12,
  },
  metaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150,150,150,0.15)',
    paddingTop: 10,
  },
  metaCell: {
    minWidth: 100,
  },
  metaCellLabel: {
    fontSize: 11,
  },
  metaCellValue: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  balanceHeroCard: {
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
  },
  balanceTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceHeroLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    letterSpacing: 0.5,
  },
  balanceHeroValue: {
    fontSize: 26,
    fontWeight: '800',
    color: '#10B981',
    marginTop: 2,
  },
  cashIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  progressRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressLabel: {
    fontSize: 11,
    color: '#94A3B8',
  },
  progressTrack: {
    height: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    gap: 6,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 6,
  },
  secondaryActionText: {
    fontWeight: '700',
    fontSize: 13,
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  tabPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  tabPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tabContent: {
    gap: 10,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
  },
  emptyBoxTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginTop: 8,
  },
  emptyBoxSub: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  expenseCard: {
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
  },
  expenseTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  vendorText: {
    fontSize: 14,
    fontWeight: '700',
  },
  expenseDateText: {
    fontSize: 12,
    marginTop: 2,
  },
  expenseAmount: {
    fontSize: 16,
    fontWeight: '700',
  },
  paymentInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
    gap: 4,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  remarksText: {
    fontSize: 12,
    marginTop: 8,
    fontStyle: 'italic',
  },
  timelineRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timelineIconCol: {
    alignItems: 'center',
    width: 16,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 4,
  },
  timelineLine: {
    width: 2,
    flex: 1,
    marginVertical: 4,
  },
  timelineBody: {
    flex: 1,
    paddingBottom: 16,
  },
  actionTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  actionActor: {
    fontSize: 11,
    marginTop: 2,
  },
  actionRemark: {
    fontSize: 12,
    marginTop: 4,
    fontStyle: 'italic',
  },
});
