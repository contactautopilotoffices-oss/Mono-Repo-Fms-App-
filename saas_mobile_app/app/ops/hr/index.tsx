/**
 * HR desk (grievances, HR queries, confidential and anonymous feedback) in the Ops design. Owner, 2026-11-19:
 * Figma 10_25 is not how it works; follow the web app. Rules are the web list (saas_one HRTicketsContent.tsx):
 * scope pills with counts, tappable KPI cards, type / status filters, search by number / subject / submitter,
 * and a card per ticket with submitter → handler, level, confidential flag and the TAT timer.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ScrollView, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Plus, Search, MessageSquareWarning, ChevronRight, Zap, Lock, Clock, ArrowRight } from 'lucide-react-native';
import OpsPage from '@/components/ops/OpsPage';
import { OCard, FilterChip, Segmented } from '@/components/ops/primitives';
import { OC, OF, TINT, shadowCard } from '@/components/ops/theme';
import { useServerQuery } from '@/hooks/useServerQuery';
import { useAuth } from '@/hooks/useAuth';
import { hrService, hrTypeLabel, type HRTicket } from '@/services/hrService';
import { HRStatusChip, HRSlaChip } from '@/components/hr/hrUi';
import {
  useHrOrg,
  hrScopes,
  inScope,
  matches,
  typeFilters,
  hrRoleFlags,
  isGrievance,
  isHrQuery,
  isConfidentialOrAnon,
  isListOverdue,
  isPendingStatus,
  submitterName,
  handlerName,
  relativeTime,
  HR_STATUS_FILTERS,
  type HrScope,
  type HrStatusFilter,
  type HrTypeFilter,
} from '@/components/ops/hrDesk';

const EMPTY: HRTicket[] = [];

function Kpi({ label, value, sub, color, onPress }: { label: string; value: number; sub: string; color?: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.kpi} accessibilityRole="button" accessibilityLabel={`${label}: ${value}`}>
      <Text style={s.kpiLabel} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[s.kpiValue, color ? { color } : null]}>{value}</Text>
      <Text style={[s.kpiSub, color ? { color } : null]} numberOfLines={1}>
        {sub}
      </Text>
    </Pressable>
  );
}

export default function OpsHrDesk() {
  useHrOrg();
  const router = useRouter();
  const { membership } = useAuth();
  const { isOrgSuperAdmin, isPropertyAdmin } = hrRoleFlags(membership);
  const [scopeChoice, setScopeChoice] = useState<HrScope | null>(null);
  const [type, setType] = useState<HrTypeFilter>('all');
  const [status, setStatus] = useState<HrStatusFilter>('all');
  const [q, setQ] = useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const { data, isLoading, isFetching, error, refetch } = useServerQuery(['hr', 'tickets'], () => hrService.getTickets(), { staleTime: 30_000 });
  const tickets = data?.tickets ?? EMPTY;
  const viewer = data?.viewer ?? null;
  const scopes = useMemo(() => hrScopes(tickets, viewer), [tickets, viewer]);
  const scope: HrScope = scopeChoice ?? scopes.defaultScope;
  const shown = tickets.filter((t) => inScope(t, scope) && matches(t, type, status, q, now));

  // Web KPI cards count every viewable ticket (W:770-780, 1856-2106).
  const assigned = tickets.filter((t) => t.relation?.is_assigned_to_me);
  const assignedPending = assigned.filter(isPendingStatus).length;
  const grievances = tickets.filter(isGrievance);
  const pendingGrievances = grievances.filter(isPendingStatus).length;
  const queries = tickets.filter(isHrQuery).length;
  const confidential = tickets.filter(isConfidentialOrAnon).length;
  const overdue = tickets.filter((t) => isListOverdue(t, now)).length;
  const showQueries = !isPropertyAdmin && (isOrgSuperAdmin || Boolean(viewer?.can_view_org_wide) || queries > 0);
  const showConfidential = isOrgSuperAdmin || confidential > 0;
  const types = typeFilters(isOrgSuperAdmin, isPropertyAdmin, confidential);

  const go = (sc: HrScope | null, ty: HrTypeFilter | null, st: HrStatusFilter) => {
    if (sc) setScopeChoice(sc);
    if (ty) setType(ty);
    setStatus(st);
  };
  const filtered = type !== 'all' || status !== 'all' || q.trim() !== '';

  return (
    <OpsPage
      title={viewer?.can_view_org_wide ? 'HR helpdesk' : scopes.defaultScope === 'assigned' ? 'Team grievance requests' : 'HR requests'}
      subtitle="Grievances, HR queries and feedback"
      right={Plus}
      rightLabel="Raise an HR request"
      onRight={() => router.push('/ops/hr/new' as any)}
      loading={isLoading && !data}
      error={!data ? error : null}
      refreshing={isFetching && !isLoading}
      onRefresh={refetch}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
        <Kpi label="Assigned to you" value={assigned.length} sub={`${assignedPending} pending action`} onPress={() => go('assigned', 'all', 'all')} />
        <Kpi label="Total requests" value={tickets.length} sub={viewer?.can_view_org_wide ? 'Across organisation' : 'Team & assigned'} onPress={() => go('all', 'all', 'all')} />
        <Kpi label="Grievances" value={grievances.length} sub={pendingGrievances ? `${pendingGrievances} pending` : 'All resolved'} onPress={() => go(null, 'grievance', 'all')} />
        {showQueries ? <Kpi label="HR queries" value={queries} sub="Direct HR support" onPress={() => go(null, 'hr_query', 'all')} /> : null}
        {showConfidential ? <Kpi label="Confidential" value={confidential} sub="Restricted access" onPress={() => go(null, 'confidential', 'all')} /> : null}
        <Kpi label="Overdue TAT" value={overdue} sub="Requires escalation" color={OC.errorText} onPress={() => go(null, null, 'overdue')} />
      </ScrollView>

      <Segmented<HrScope> value={scope} onChange={setScopeChoice} options={scopes.list.map((x) => ({ key: x.id, label: x.label }))} />

      <View style={s.search}>
        <Search size={17} color={OC.textSoft} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search number, subject or employee" placeholderTextColor={OC.textSoft} style={s.searchInput} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
        {types.map((f) => (
          <FilterChip key={f.id} label={f.label} active={type === f.id} onPress={() => setType(f.id)} />
        ))}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: -6 }} contentContainerStyle={{ paddingHorizontal: 20 }}>
        {HR_STATUS_FILTERS.map((f) => (
          <FilterChip key={f.id} label={f.label} active={status === f.id} onPress={() => setStatus(f.id)} />
        ))}
      </ScrollView>

      {shown.length === 0 ? (
        <View style={s.empty}>
          <MessageSquareWarning size={26} color={OC.textSoft} />
          <Text style={s.emptyText}>{tickets.length ? 'No HR requests or grievances match these filters.' : 'No HR requests yet.'}</Text>
          {filtered ? (
            <Pressable onPress={() => {
                go(null, 'all', 'all');
                setQ('');
              }} style={s.reset}>
              <Text style={s.resetText}>Reset filters</Text>
            </Pressable>
          ) : null}
        </View>
      ) : (
        shown.map((t) => {
          const finalLevel = t.has_next_level === false && !['resolved', 'closed', 'pending_acknowledgement'].includes(t.status);
          return (
            <OCard key={t.id} onPress={() => router.push(`/ops/hr/${t.id}` as any)} style={s.card}>
              <View style={s.top}>
                <Text style={s.subject} numberOfLines={2}>
                  {t.subject}
                </Text>
                <HRStatusChip status={t.status} level={t.current_level} />
              </View>
              <View style={s.pills}>
                <Text style={s.num}>#{t.ticket_number}</Text>
                <Text style={[s.pill, { backgroundColor: TINT[t.ticket_type === 'grievance' ? 'orange' : 'blue'].bg, color: TINT[t.ticket_type === 'grievance' ? 'orange' : 'blue'].fg }]}>{hrTypeLabel(t.ticket_type)}</Text>
                <Text style={s.pill} numberOfLines={1}>
                  {t.category?.category_name || 'General'}
                </Text>
                <Text style={[s.pill, { backgroundColor: '#EEF0FE', color: '#4F46E5' }]}>L{t.current_level || 1}</Text>
                {t.is_confidential ? (
                  <View style={[s.pillRow, { backgroundColor: TINT.purple.bg }]}>
                    <Lock size={10} color={TINT.purple.fg} />
                    <Text style={[s.pillText, { color: TINT.purple.fg }]}>Confidential</Text>
                  </View>
                ) : null}
              </View>
              <View style={s.people}>
                <Text style={s.person} numberOfLines={1}>
                  {submitterName(t)}
                </Text>
                <ArrowRight size={13} color={OC.textSoft} />
                <Text style={[s.person, { textAlign: 'right' }]} numberOfLines={1}>
                  {handlerName(t)}
                </Text>
              </View>
              <View style={s.top}>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1, alignItems: 'center' }}>
                  {finalLevel ? <Text style={s.final}>Final level — no escalation</Text> : <HRSlaChip ticket={t} now={now} />}
                  {t.relation?.needs_my_action ? (
                    <View style={s.action}>
                      <Zap size={12} color={OC.warningText} />
                      <Text style={s.actionText}>Your action</Text>
                    </View>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Clock size={11} color={OC.textSoft} />
                  <Text style={s.time}>{relativeTime(t.created_at, now)}</Text>
                  <ChevronRight size={16} color={OC.textSoft} />
                </View>
              </View>
            </OCard>
          );
        })
      )}
    </OpsPage>
  );
}

const s = StyleSheet.create({
  kpi: { width: 128, backgroundColor: '#fff', borderRadius: 18, padding: 12, ...shadowCard },
  kpiLabel: { fontFamily: OF.body, fontWeight: '700', fontSize: 10.5, color: OC.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 },
  kpiValue: { fontFamily: OF.display, fontSize: 24, color: OC.text, marginTop: 6 },
  kpiSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.warningText, marginTop: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 16, backgroundColor: '#fff', paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: OF.body, fontSize: 14, color: OC.text, paddingVertical: 0 },
  card: { padding: 16, borderRadius: 22, gap: 9 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  subject: { flex: 1, fontFamily: OF.display, fontSize: 15, color: OC.text },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  num: { fontFamily: OF.display, fontSize: 11, color: OC.primaryDark, backgroundColor: '#E6EEF0', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  pill: { fontFamily: OF.body, fontWeight: '700', fontSize: 10.5, color: OC.textMuted, backgroundColor: OC.hairline, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden', maxWidth: 150 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 },
  pillText: { fontFamily: OF.body, fontWeight: '700', fontSize: 10.5 },
  people: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F6F8F9', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 7 },
  person: { flex: 1, fontFamily: OF.body, fontWeight: '700', fontSize: 12, color: OC.text },
  final: { fontFamily: OF.body, fontStyle: 'italic', fontSize: 11, color: OC.textSoft },
  time: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textSoft },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#FEF3C7', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  actionText: { fontFamily: OF.display, fontSize: 11, color: OC.warningText },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 30 },
  emptyText: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.textMuted, textAlign: 'center' },
  reset: { marginTop: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: '#E6EEF0' },
  resetText: { fontFamily: OF.display, fontSize: 12.5, color: OC.primaryDark },
});
