// @ts-nocheck
import React, { useEffect, useState, useCallback } from 'react';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl,
  TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { useGlobalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context';
import { Colors } from '@/constants/Colors';
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { queryKeys } from '@/utils/queryKeys';
import { getRequestsReport, RequestsReportResponse, SnagTicket } from '@/utils/api/mobileApi';
import { BarChart, KPICard } from '@/components/shared/ReportCharts';

function getLast6Months(): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

function monthLabels(months: string[]): Record<string, string> {
  return months.reduce((acc, m) => {
    const d = new Date(m + '-01');
    acc[m] = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    return acc;
  }, {} as Record<string, string>);
}

const STATUS_COLORS: Record<string, string> = {
  open: '#F97316',
  in_progress: '#3B82F6',
  pending_validation: '#A855F7',
  resolved: '#22C55E',
  closed: '#22C55E',
};

function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLORS[status] || '#708F96';
  return (
    <View style={[styles.badge, { backgroundColor: color + '18' }]}>
      <Text style={[styles.badgeText, { color }]}>
        {status.replace(/_/g, ' ').toUpperCase()}
      </Text>
    </View>
  );
}

function PriorityDot({ priority }: { priority: string }) {
  const color = priority === 'critical' ? '#EF4444'
    : priority === 'urgent' ? '#F97316'
    : priority === 'high' ? '#EAB308'
    : '#708F96';
  return <View style={[styles.priorityDot, { backgroundColor: color }]} />;
}

function TicketRow({ ticket }: { ticket: SnagTicket }) {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const bg = isDark ? '#1E2535' : '#FFFFFF';
  const border = isDark ? '#2D3748' : '#E2E8F0';

  return (
    <View style={[styles.ticketRow, { backgroundColor: bg, borderColor: border }]}>
      <View style={styles.ticketLeft}>
        <View style={styles.ticketNumRow}>
          <PriorityDot priority={ticket.priority} />
          <Text style={[styles.ticketNum, { color: isDark ? '#708F96' : '#708F96' }]}>
            {ticket.ticketNumberDisplay}
          </Text>
          <StatusBadge status={ticket.status} />
        </View>
        <Text style={[styles.ticketTitle, { color: isDark ? '#F8FAFC' : '#1A2332' }]}
          numberOfLines={1}>
          {ticket.title || ticket.description?.slice(0, 60) || 'Untitled'}
        </Text>
        <Text style={[styles.ticketMeta, { color: isDark ? '#708F96' : '#708F96' }]}>
          {ticket.category} · {ticket.floorLabel} · {ticket.spocName}
        </Text>
      </View>
    </View>
  );
}

export default function RequestsReportScreen() {
  // Built per mount (not at module load) so the list doesn't go stale across a month boundary
  const MONTHS = React.useMemo(() => getLast6Months(), []);
  const MONTH_LABELS = React.useMemo(() => monthLabels(MONTHS), [MONTHS]);
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const insets = useSafeAreaInsets();
  const isDark = theme === 'dark';

  const [monthIdx, setMonthIdx] = useState(0);

  const selectedMonth = MONTHS[monthIdx];

  const load = useCallback(async (month: string) => {
    const result = await getRequestsReport(propertyId, month);
    return result as RequestsReportResponse;
  }, [propertyId]);

  const { data: reportData, isLoading, isFetching, refetch } = useServerQuery<RequestsReportResponse>(
    queryKeys.property.reportsRequests(propertyId, selectedMonth),
    () => load(selectedMonth),
    { staleTime: 1000 * 60 * 5 }
  );

  // Pull-to-refresh spinner is driven by the gesture, not by isFetching:
  // bound to isFetching, every background revalidation looked like a full reload.
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(refetch);

  const onRefresh = () => refetch();

  const prevMonth = () => { if (monthIdx < MONTHS.length - 1) setMonthIdx(m => m + 1); };
  const nextMonth = () => { if (monthIdx > 0) setMonthIdx(m => m - 1); };

  const bg = isDark ? '#151B2B' : '#F8FAFC';
  const cardBg = isDark ? '#1E2535' : '#FFFFFF';

  return (
    <View style={[styles.container, { backgroundColor: bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} tintColor="#708F96" />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <ArrowLeft
              size={20}
              color={isDark ? '#F8FAFC' : '#1A2332'}
              strokeWidth={2}
              onPress={() => router.back()}
            />
            <Text style={[styles.title, { color: isDark ? '#F8FAFC' : '#1A2332' }]}>
              Requests Report
            </Text>
          </View>
        </View>

        {/* Month Picker */}
        <View style={[styles.monthPicker, { backgroundColor: cardBg }]}>
          <TouchableOpacity onPress={prevMonth} disabled={monthIdx >= MONTHS.length - 1}>
            <ChevronLeft size={20} color={monthIdx >= MONTHS.length - 1 ? '#CBD5E1' : '#708F96'} strokeWidth={2} />
          </TouchableOpacity>
          <Text style={[styles.monthLabel, { color: isDark ? '#F8FAFC' : '#1A2332' }]}>
            {MONTH_LABELS[selectedMonth] || selectedMonth}
          </Text>
          <TouchableOpacity onPress={nextMonth} disabled={monthIdx <= 0}>
            <ChevronRight size={20} color={monthIdx <= 0 ? '#CBD5E1' : '#708F96'} strokeWidth={2} />
          </TouchableOpacity>
        </View>

        {isLoading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="small" color="#708F96" />
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading report…</Text>
          </View>
        ) : reportData?.error ? (
          <View style={styles.loadingWrap}>
            <Text style={styles.errorText}>{reportData.error}</Text>
          </View>
        ) : reportData ? (
          <>
            {/* Property */}
            <Text style={[styles.propertyName, { color: isDark ? '#708F96' : '#708F96' }]}>
              {reportData.property?.name} · {reportData.property?.code}
            </Text>

            {/* KPIs */}
            <View style={styles.kpiGrid}>
              <KPICard
                label="Total"
                value={reportData.kpis.totalSnags}
                sub="requests"
                color="#1A2332"
              />
              <KPICard
                label="Closed"
                value={reportData.kpis.closedSnags}
                sub={`${reportData.kpis.closureRate}% closure`}
                color="#22C55E"
              />
            </View>
            <View style={styles.kpiGrid}>
              <KPICard
                label="Open"
                value={reportData.kpis.openSnags}
                sub="in progress"
                color="#F97316"
              />
              <KPICard
                label="Closure Rate"
                value={`${reportData.kpis.closureRate}%`}
                sub="completion"
                color="#22C55E"
              />
            </View>
            {/* Same as web: when validation is on, tickets awaiting client approval are shown on their own
                (they are neither open nor closed, so Total = Closed + Open + Pending) */}
            {reportData.kpis.isValidationEnabled && (
              <View style={styles.kpiGrid}>
                <KPICard
                  label="Pending Validation"
                  value={reportData.kpis.pendingValidationCount ?? 0}
                  sub="awaiting client approval"
                  color="#A855F7"
                />
              </View>
            )}

            {/* Floor Chart */}
            {reportData.charts.floor.labels.length > 0 && (
              <View style={[styles.card, { backgroundColor: cardBg }]}>
                <Text style={[styles.cardTitle, { color: isDark ? '#F8FAFC' : '#1A2332' }]}>
                  By Floor
                </Text>
                <BarChart data={{
                  labels: reportData.charts.floor.labels,
                  series: [{ label: 'Requests', data: reportData.charts.floor.data, color: '#708F96' }],
                }} />
              </View>
            )}

            {/* Department Chart */}
            {reportData.charts.department.labels.length > 0 && (
              <View style={[styles.card, { backgroundColor: cardBg }]}>
                <Text style={[styles.cardTitle, { color: isDark ? '#F8FAFC' : '#1A2332' }]}>
                  By Category
                </Text>
                <BarChart data={{
                  labels: reportData.charts.department.labels.map(l => l.length > 10 ? l.slice(0, 9) + '…' : l),
                  series: [
                    { label: 'Open', data: reportData.charts.department.open || [], color: '#F97316' },
                    { label: 'Closed', data: reportData.charts.department.closed || [], color: '#22C55E' },
                  ],
                }} />
              </View>
            )}

            {/* Ticket List */}
            <View style={[styles.card, { backgroundColor: cardBg }]}>
              <Text style={[styles.cardTitle, { color: isDark ? '#F8FAFC' : '#1A2332' }]}>
                Tickets ({reportData.tickets.length})
              </Text>
              {reportData.tickets.length === 0 ? (
                <Text style={[styles.emptyText, { color: isDark ? '#708F96' : '#708F96' }]}>
                  No tickets found for this period.
                </Text>
              ) : (
                reportData.tickets.slice(0, 30).map((ticket) => (
                  <TicketRow key={ticket.id} ticket={ticket} />
                ))
              )}
              {reportData.tickets.length > 30 && (
                <Text style={[styles.moreText, { color: '#708F96' }]}>
                  +{reportData.tickets.length - 30} more tickets — view full report on web
                </Text>
              )}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 20, paddingBottom: 100 },
  loadingWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, paddingTop: 40 },
  loadingText: { fontFamily: 'Urbanist-Regular', fontSize: 13 },
  errorText: { color: '#EF4444', fontFamily: 'Urbanist-Regular', fontSize: 14 },
  header: { marginBottom: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 22, fontFamily: 'Poppins-Bold' },
  monthPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 16,
  },
  monthLabel: { fontFamily: 'Poppins-Bold', fontSize: 15 },
  propertyName: { fontFamily: 'Urbanist-Regular', fontSize: 12, marginBottom: 16 },
  kpiGrid: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  card: { borderRadius: 14, padding: 16, marginBottom: 12 },
  cardTitle: { fontFamily: 'Poppins-Bold', fontSize: 14, marginBottom: 12 },
  emptyText: { fontFamily: 'Urbanist-Regular', fontSize: 13, textAlign: 'center', paddingVertical: 20 },
  ticketRow: {
    borderRadius: 10,
    borderWidth: 1,
    padding: 12,
    marginBottom: 8,
  },
  ticketLeft: { flex: 1 },
  ticketNumRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  ticketNum: { fontFamily: 'Urbanist-Regular', fontSize: 11 },
  ticketTitle: { fontFamily: 'Poppins-Medium', fontSize: 13, marginBottom: 2 },
  ticketMeta: { fontFamily: 'Urbanist-Regular', fontSize: 11 },
  badge: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  badgeText: { fontFamily: 'Urbanist-Bold', fontSize: 9, letterSpacing: 0.5 },
  priorityDot: { width: 6, height: 6, borderRadius: 3 },
  moreText: { fontFamily: 'Urbanist-Regular', fontSize: 12, textAlign: 'center', paddingTop: 8 },
});
