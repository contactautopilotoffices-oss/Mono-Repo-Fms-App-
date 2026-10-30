import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  RefreshControl,
  Linking,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import ThemedRefreshControl from '@/components/ui/ThemedRefreshControl';
import PressableScale from '@/components/ui/PressableScale';
import { haptics } from '@/lib/haptics';
import { hrService, HRTicket, HREmployee } from '@/services/hrService';

type MainTab = 'tickets' | 'directory';
type ScopeTab = 'my_raised' | 'assigned_to_me' | 'all';
type StatusFilter = 'all' | 'open' | 'in_progress' | 'resolved' | 'closed';

const EMPTY_TICKETS: HRTicket[] = [];
const EMPTY_EMPLOYEES: HREmployee[] = [];

export default function HRHomeScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();

  const [mainTab, setMainTab] = useState<MainTab>('tickets');
  const [scope, setScope] = useState<ScopeTab>('my_raised');
  const [status, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedDept, setSelectedDept] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // ─── React Query: Cached Fast Data Fetching ────────────────────────────────
  const ticketsKey = ['hr', 'tickets', scope, status] as const;
  const {
    data: ticketData,
    isLoading: loadingTickets,
    isError: ticketError,
    error: ticketLoadError,
    refetch: refetchTickets,
    isFetching: fetchingTickets,
  } = useServerQuery(ticketsKey, () =>
    hrService.getTickets({
      scope,
      status: status === 'all' ? undefined : status,
    })
  );

  const directoryKey = ['hr', 'employees', selectedDept] as const;
  const {
    data: rawEmployees = EMPTY_EMPLOYEES,
    isLoading: loadingEmployees,
    isError: employeeError,
    error: empLoadError,
    refetch: refetchEmployees,
    isFetching: fetchingEmployees,
  } = useServerQuery(directoryKey, () => hrService.getEmployees(undefined, selectedDept), {
    enabled: mainTab === 'directory',
  });

  const { refreshing, onRefresh } = usePullToRefresh(
    mainTab === 'tickets' ? refetchTickets : refetchEmployees
  );

  const tickets = ticketData?.tickets ?? EMPTY_TICKETS;
  const isHrAdmin = Boolean(ticketData?.isHrAdmin);

  // ─── Instant Client-Side Search (Zero Extra Network Calls) ──────────────────
  const filteredTickets = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return tickets;
    return tickets.filter(
      (t) =>
        t.ticket_number?.toLowerCase().includes(q) ||
        t.subject?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        t.category?.category_name?.toLowerCase().includes(q)
    );
  }, [tickets, searchQuery]);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return rawEmployees;
    return rawEmployees.filter(
      (e) =>
        e.full_name?.toLowerCase().includes(q) ||
        e.department?.toLowerCase().includes(q) ||
        e.designation?.toLowerCase().includes(q) ||
        e.employee_code?.toLowerCase().includes(q)
    );
  }, [rawEmployees, searchQuery]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    rawEmployees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return ['all', ...Array.from(set)];
  }, [rawEmployees]);

  const handleTabSwitch = (tab: MainTab) => {
    haptics.select();
    setMainTab(tab);
    setSearchQuery('');
  };

  const handleScopeSwitch = (nextScope: ScopeTab) => {
    haptics.select();
    setScope(nextScope);
  };

  const handleStatusSwitch = (nextStatus: StatusFilter) => {
    haptics.select();
    setStatusFilter(nextStatus);
  };

  const getPriorityColor = (priority: string) => {
    switch (priority?.toLowerCase()) {
      case 'urgent':
        return '#EF4444';
      case 'high':
        return '#F97316';
      case 'medium':
        return '#3B82F6';
      default:
        return '#64748B';
    }
  };

  const getStatusBadge = (s: string) => {
    switch (s?.toLowerCase()) {
      case 'open':
        return { label: 'Open', bg: isDark ? '#1E3A8A' : '#DBEAFE', text: '#3B82F6' };
      case 'in_progress':
        return { label: 'In Review', bg: isDark ? '#78350F' : '#FEF3C7', text: '#D97706' };
      case 'escalated':
        return { label: 'Escalated', bg: isDark ? '#7F1D1D' : '#FEE2E2', text: '#EF4444' };
      case 'resolved':
      case 'closed':
        return { label: 'Resolved', bg: isDark ? '#064E3B' : '#D1FAE5', text: '#10B981' };
      default:
        return { label: s || 'Unknown', bg: isDark ? '#374151' : '#F3F4F6', text: '#9CA3AF' };
    }
  };

  const renderTicketItem = ({ item }: { item: HRTicket }) => {
    const statusInfo = getStatusBadge(item.status);
    const prioColor = getPriorityColor(item.priority);

    return (
      <PressableScale
        onPress={() => router.push(`/hr/${item.id}` as never)}
        style={[
          styles.ticketCard,
          {
            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
            borderColor: isDark ? '#334155' : '#E2E8F0',
          },
        ]}
      >
        <View style={styles.cardHeader}>
          <View style={styles.numberRow}>
            <Text style={[styles.ticketNum, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              {item.ticket_number}
            </Text>
            {item.is_confidential && (
              <View style={[styles.tag, { backgroundColor: isDark ? 'rgba(112, 143, 150, 0.2)' : 'rgba(90, 122, 129, 0.12)' }]}>
                <Ionicons name="lock-closed" size={10} color={colors.primary} />
                <Text style={[styles.tagText, { color: colors.primary }]}>Confidential</Text>
              </View>
            )}
            {item.is_anonymous && (
              <View style={[styles.tag, { backgroundColor: isDark ? '#374151' : '#F3F4F6' }]}>
                <Ionicons name="eye-off" size={10} color="#6B7280" />
                <Text style={[styles.tagText, { color: '#6B7280' }]}>Anonymous</Text>
              </View>
            )}
          </View>

          <View style={[styles.statusBadge, { backgroundColor: statusInfo.bg }]}>
            <Text style={[styles.statusText, { color: statusInfo.text }]}>{statusInfo.label}</Text>
          </View>
        </View>

        <Text style={[styles.ticketSubject, { color: isDark ? '#F1F5F9' : '#0F172A' }]} numberOfLines={2}>
          {item.subject}
        </Text>

        <Text style={[styles.ticketDesc, { color: isDark ? '#94A3B8' : '#64748B' }]} numberOfLines={2}>
          {item.description}
        </Text>

        <View style={styles.cardFooter}>
          <View style={styles.metaRow}>
            <View style={[styles.prioDot, { backgroundColor: prioColor }]} />
            <Text style={[styles.metaText, { color: prioColor }]}>
              {item.priority?.toUpperCase()}
            </Text>
            {item.category?.category_name && (
              <>
                <Text style={styles.metaDot}>•</Text>
                <Text style={[styles.metaText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
                  {item.category.category_name}
                </Text>
              </>
            )}
          </View>

          {item.raised_by?.full_name && !item.is_anonymous && (
            <Text style={[styles.raisedBy, { color: isDark ? '#64748B' : '#94A3B8' }]}>
              by {item.raised_by.full_name}
            </Text>
          )}
        </View>
      </PressableScale>
    );
  };

  const renderEmployeeItem = ({ item }: { item: HREmployee }) => {
    return (
      <View
        style={[
          styles.empCard,
          {
            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
            borderColor: isDark ? '#334155' : '#E2E8F0',
          },
        ]}
      >
        <View style={styles.empAvatar}>
          <Text style={styles.empAvatarText}>
            {item.full_name ? item.full_name.substring(0, 2).toUpperCase() : 'EM'}
          </Text>
        </View>

        <View style={styles.empDetails}>
          <Text style={[styles.empName, { color: isDark ? '#F1F5F9' : '#0F172A' }]}>
            {item.full_name}
          </Text>
          <Text style={[styles.empDesignation, { color: isDark ? '#94A3B8' : '#64748B' }]}>
            {item.designation} • {item.department}
          </Text>
          {item.reporting_manager_name && (
            <Text style={[styles.empManager, { color: isDark ? '#64748B' : '#94A3B8' }]}>
              Reports to: {item.reporting_manager_name}
            </Text>
          )}
        </View>

        <View style={styles.empActions}>
          {item.phone ? (
            <PressableScale
              onPress={() => Linking.openURL(`tel:${item.phone}`)}
              style={[styles.iconBtn, { backgroundColor: isDark ? '#064E3B' : '#D1FAE5' }]}
            >
              <Ionicons name="call" size={16} color="#10B981" />
            </PressableScale>
          ) : null}
          {item.email ? (
            <PressableScale
              onPress={() => Linking.openURL(`mailto:${item.email}`)}
              style={[styles.iconBtn, { backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }]}
            >
              <Ionicons name="mail" size={16} color="#3B82F6" />
            </PressableScale>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]}>
      {/* Top Header */}
      <View style={[styles.header, { borderBottomColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={isDark ? '#F1F5F9' : '#0F172A'} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: isDark ? '#F1F5F9' : '#0F172A' }]}>
          HR & Grievance
        </Text>
        <PressableScale
          onPress={() => {
            haptics.tap();
            router.push('/hr/create' as never);
          }}
          style={[styles.newBtn, { backgroundColor: colors.primaryFill }]}
        >
          <Ionicons name="add" size={18} color="#FFFFFF" />
          <Text style={styles.newBtnText}>New</Text>
        </PressableScale>
      </View>

      {/* Main Tab Switcher */}
      <View style={[styles.mainTabs, { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
        <TouchableOpacity
          onPress={() => handleTabSwitch('tickets')}
          style={[
            styles.mainTabBtn,
            mainTab === 'tickets' && { backgroundColor: isDark ? '#334155' : '#FFFFFF' },
          ]}
        >
          <Ionicons
            name="chatbox-ellipses-outline"
            size={16}
            color={mainTab === 'tickets' ? colors.primary : isDark ? '#94A3B8' : '#64748B'}
          />
          <Text
            style={[
              styles.mainTabText,
              { color: mainTab === 'tickets' ? (isDark ? '#FFFFFF' : '#0F172A') : isDark ? '#94A3B8' : '#64748B' },
            ]}
          >
            Tickets
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => handleTabSwitch('directory')}
          style={[
            styles.mainTabBtn,
            mainTab === 'directory' && { backgroundColor: isDark ? '#334155' : '#FFFFFF' },
          ]}
        >
          <Ionicons
            name="people-outline"
            size={16}
            color={mainTab === 'directory' ? colors.primary : isDark ? '#94A3B8' : '#64748B'}
          />
          <Text
            style={[
              styles.mainTabText,
              { color: mainTab === 'directory' ? (isDark ? '#FFFFFF' : '#0F172A') : isDark ? '#94A3B8' : '#64748B' },
            ]}
          >
            Directory
          </Text>
        </TouchableOpacity>
      </View>

      {/* Instant Search Bar */}
      <View style={[styles.searchBox, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0' }]}>
        <Ionicons name="search" size={18} color={isDark ? '#64748B' : '#94A3B8'} />
        <TextInput
          placeholder={mainTab === 'tickets' ? 'Search tickets by subject or number...' : 'Search employee directory...'}
          placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
          value={searchQuery}
          onChangeText={setSearchQuery}
          style={[styles.searchInput, { color: isDark ? '#F1F5F9' : '#0F172A' }]}
        />
        {searchQuery ? (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <Ionicons name="close-circle" size={18} color={isDark ? '#64748B' : '#94A3B8'} />
          </TouchableOpacity>
        ) : null}
      </View>

      {mainTab === 'tickets' ? (
        <>
          {/* Scope Filters */}
          <View style={styles.filtersScroll}>
            <PressableScale
              onPress={() => handleScopeSwitch('my_raised')}
              style={[
                styles.chip,
                scope === 'my_raised' && styles.chipActive,
                { borderColor: isDark ? '#334155' : '#E2E8F0' },
              ]}
            >
              <Text style={[styles.chipText, scope === 'my_raised' && styles.chipTextActive]}>
                My Raised
              </Text>
            </PressableScale>

            <PressableScale
              onPress={() => handleScopeSwitch('assigned_to_me')}
              style={[
                styles.chip,
                scope === 'assigned_to_me' && styles.chipActive,
                { borderColor: isDark ? '#334155' : '#E2E8F0' },
              ]}
            >
              <Text style={[styles.chipText, scope === 'assigned_to_me' && styles.chipTextActive]}>
                Assigned to Me
              </Text>
            </PressableScale>

            {isHrAdmin && (
              <PressableScale
                onPress={() => handleScopeSwitch('all')}
                style={[
                  styles.chip,
                  scope === 'all' && styles.chipActive,
                  { borderColor: isDark ? '#334155' : '#E2E8F0' },
                ]}
              >
                <Text style={[styles.chipText, scope === 'all' && styles.chipTextActive]}>
                  All HR
                </Text>
              </PressableScale>
            )}
          </View>

          {/* Status Filter Chips */}
          <View style={[styles.filtersScroll, { paddingTop: 0 }]}>
            {(['all', 'open', 'in_progress', 'resolved'] as StatusFilter[]).map((st) => (
              <PressableScale
                key={st}
                onPress={() => handleStatusSwitch(st)}
                style={[
                  styles.smallChip,
                  status === st && styles.smallChipActive,
                  { borderColor: isDark ? '#334155' : '#E2E8F0' },
                ]}
              >
                <Text style={[styles.smallChipText, status === st && styles.smallChipTextActive]}>
                  {st === 'all' ? 'All Status' : st === 'in_progress' ? 'In Review' : st.charAt(0).toUpperCase() + st.slice(1)}
                </Text>
              </PressableScale>
            ))}
          </View>

          {/* List with UI Kit Skeletons & Fast State Views */}
          {loadingTickets && !tickets.length ? (
            <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
              <LoadingState variant="cards" count={4} />
            </View>
          ) : ticketError && !tickets.length ? (
            <ErrorState
              error={ticketLoadError}
              fallback="Could not load HR tickets."
              onRetry={() => refetchTickets()}
              retrying={fetchingTickets}
            />
          ) : (
            <FlatList
              data={filteredTickets}
              keyExtractor={(item) => item.id}
              renderItem={renderTicketItem}
              contentContainerStyle={styles.listContainer}
              refreshControl={<ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
              ListEmptyComponent={
                <EmptyState
                  icon="chatbox-ellipses-outline"
                  title="No HR tickets found"
                  message={searchQuery ? 'Try adjusting your search terms.' : 'New grievances or HR queries will appear here.'}
                  actionLabel="Raise a Ticket"
                  onAction={() => router.push('/hr/create' as never)}
                />
              }
            />
          )}
        </>
      ) : (
        <>
          {/* Department Filter Chips */}
          <View style={styles.filtersScroll}>
            {departments.slice(0, 6).map((d) => (
              <PressableScale
                key={d}
                onPress={() => {
                  haptics.select();
                  setSelectedDept(d);
                }}
                style={[
                  styles.chip,
                  selectedDept === d && styles.chipActive,
                  { borderColor: isDark ? '#334155' : '#E2E8F0' },
                ]}
              >
                <Text style={[styles.chipText, selectedDept === d && styles.chipTextActive]}>
                  {d === 'all' ? 'All Departments' : d}
                </Text>
              </PressableScale>
            ))}
          </View>

          {/* Directory List */}
          {loadingEmployees && !rawEmployees.length ? (
            <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
              <LoadingState variant="list" count={6} />
            </View>
          ) : employeeError && !rawEmployees.length ? (
            <ErrorState
              error={empLoadError}
              fallback="Could not load employee directory."
              onRetry={() => refetchEmployees()}
              retrying={fetchingEmployees}
            />
          ) : (
            <FlatList
              data={filteredEmployees}
              keyExtractor={(item) => item.id}
              renderItem={renderEmployeeItem}
              contentContainerStyle={styles.listContainer}
              refreshControl={<ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
              ListEmptyComponent={
                <EmptyState
                  icon="people-outline"
                  title="No employees found"
                  message="Check your search query or department filter."
                />
              }
            />
          )}
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backButton: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  newBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },
  mainTabs: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 10,
    padding: 3,
  },
  mainTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  mainTabText: { fontSize: 13, fontWeight: '600' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    height: 42,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filtersScroll: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  chipActive: {
    backgroundColor: '#4F6E75',
    borderColor: '#4F6E75',
  },
  chipText: { fontSize: 12, fontWeight: '500', color: '#64748B' },
  chipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  smallChipActive: {
    backgroundColor: '#4F6E75',
    borderColor: '#4F6E75',
  },
  smallChipText: { fontSize: 11, fontWeight: '500', color: '#64748B' },
  smallChipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  listContainer: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  ticketCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  numberRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ticketNum: { fontSize: 12, fontWeight: '700' },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tagText: { fontSize: 10, fontWeight: '600' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  statusText: { fontSize: 11, fontWeight: '700' },
  ticketSubject: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  ticketDesc: { fontSize: 13, lineHeight: 18, marginBottom: 10 },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150,150,150,0.2)',
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  prioDot: { width: 8, height: 8, borderRadius: 4 },
  metaText: { fontSize: 11, fontWeight: '700' },
  metaDot: { color: '#94A3B8' },
  raisedBy: { fontSize: 11, fontStyle: 'italic' },
  empCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  empAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#4F6E75',
    alignItems: 'center',
    justifyContent: 'center',
  },
  empAvatarText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
  empDetails: { flex: 1 },
  empName: { fontSize: 14, fontWeight: '700' },
  empDesignation: { fontSize: 12, marginTop: 2 },
  empManager: { fontSize: 11, marginTop: 2 },
  empActions: { flexDirection: 'row', gap: 8 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
