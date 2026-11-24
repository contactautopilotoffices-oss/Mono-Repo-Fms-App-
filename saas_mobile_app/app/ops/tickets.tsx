/** Figma 02_09 · Tickets by property. */
import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { ListFilter, ChevronRight, Ticket } from 'lucide-react-native';
import OpsPage from '@/components/ops/OpsPage';
import { DarkCard, BigNumber, DarkStats, DarkBreakdown, SectionHead, Initials, rateColor } from '@/components/ops/DetailParts';
import { Segmented, OBar, OCard } from '@/components/ops/primitives';
import { OC, OF } from '@/components/ops/theme';
import { useOpsDetail, useOpsScope } from '@/hooks/useOpsDetail';
import { useOpsScopeKind, useOpsProperties } from '@/hooks/useOpsDashboard';
import type { TicketPeriod } from '@/components/ops/detailTypes';

const PERIOD_LABEL: Record<TicketPeriod, string> = { today: 'Today', month: 'This month', all: 'All time' };

/** `embedded`: shown as the Tickets tab of the Ops shell (no back button, the shell draws the nav). */
export default function OpsTicketsScreen({ embedded, propertyIdOverride }: { embedded?: boolean; propertyIdOverride?: string | null } = {}) {
  const router = useRouter();
  const scopeInfo = useOpsScope();
  const allProps = useOpsProperties();
  // Property admin (Figma 03_08): always one property — the one chosen on the home, else their first.
  const propertyMode = useOpsScopeKind() === 'property';
  const propertyId = propertyIdOverride ?? scopeInfo.propertyId ?? (propertyMode ? allProps[0]?.id ?? null : null);
  const scopeLabel = propertyId ? allProps.find((p) => p.id === propertyId)?.name ?? scopeInfo.scopeLabel : scopeInfo.scopeLabel;
  const [period, setPeriod] = useState<TicketPeriod>('today');
  // Owner 2026-11-24: open first on the properties with the most open tickets (was "lowest resolved").
  type SortMode = 'most_open' | 'lowest_resolved' | 'highest_resolved';
  const [sortMode, setSortMode] = useState<SortMode>('most_open');
  const nextSort = () => setSortMode((m) => (m === 'most_open' ? 'lowest_resolved' : m === 'lowest_resolved' ? 'highest_resolved' : 'most_open'));
  const sortTitle = sortMode === 'most_open' ? 'Sorted by most open tickets' : sortMode === 'lowest_resolved' ? 'Sorted by lowest resolved' : 'Sorted by highest resolved';
  const { data, isLoading, isRefetching, error, refetch } = useOpsDetail('tickets', { propertyId, period });

  const rows = useMemo(() => {
    const list = [...(data?.properties ?? [])];
    list.sort((a, b) =>
      sortMode === 'most_open'
        ? b.open - a.open || b.critical - a.critical || b.raised - a.raised
        : (sortMode === 'lowest_resolved' ? a.resolvedPct - b.resolvedPct : b.resolvedPct - a.resolvedPct) || b.raised - a.raised,
    );
    return list;
  }, [data, sortMode]);

  const cycle = () => setPeriod(period === 'today' ? 'month' : period === 'month' ? 'all' : 'today');

  return (
    <OpsPage
      title={propertyId ? 'Tickets' : 'Tickets by property'}
      showNav={!embedded}
      showBack={!embedded}
      subtitle={`${scopeLabel} · ${PERIOD_LABEL[period]}`}
      right={ListFilter}
      rightLabel="Sort"
      onRight={nextSort}
      loading={isLoading}
      error={!data ? error : null}
      refreshing={isRefetching}
      onRefresh={refetch}
      empty={data && !data.available ? { icon: Ticket, title: 'No tickets yet', sub: 'Tickets raised at your properties show here.' } : null}
    >
      <Segmented<TicketPeriod>
        value={period}
        onChange={setPeriod}
        options={[
          { key: 'today', label: 'Today' },
          { key: 'month', label: 'This month' },
          { key: 'all', label: 'All time' },
        ]}
      />
      {data && propertyId ? (
        <SingleProperty data={data} name={scopeLabel} period={period} onCycle={cycle} onOpenList={() => router.push(`/property/${propertyId}/tickets` as any)} />
      ) : data ? (
        <DarkCard label={propertyId ? scopeLabel : 'Portfolio'} chip={PERIOD_LABEL[period]} onChip={cycle}>
          <BigNumber value={String(data.raised)} unit={`raised · ${data.resolved} resolved`} />
          <DarkStats
            items={[
              { value: String(data.open + data.working), label: 'open', color: OC.heroYellow },
              { value: `${data.resolvedPct}%`, label: 'resolved', color: OC.heroGreen },
              { value: String(data.critical), label: 'critical', color: OC.heroPink },
            ]}
          />
          <DarkBreakdown
            parts={[
              { label: 'Resolved', value: data.resolved, color: OC.heroGreen },
              { label: 'Working', value: data.working, color: OC.heroYellow },
              { label: 'Open', value: data.open, color: '#CBD5DC' },
              { label: 'Critical', value: data.critical, color: OC.heroPink },
            ]}
          />
        </DarkCard>
      ) : null}

      {propertyId ? null : (
        <SectionHead title={sortTitle} right="Sort" onRight={nextSort} />
      )}
      {(propertyId ? [] : rows).map((p) => {
        const color = p.raised ? rateColor(p.resolvedPct) : OC.textSoft;
        return (
          <OCard key={p.propertyId} onPress={() => router.push(`/property/${p.propertyId}/tickets` as any)} style={s.card}>
            <View style={s.top}>
              <Initials name={p.name} size={44} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.name} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={s.sub}>
                  {p.open} open · {p.critical} critical
                </Text>
              </View>
              <Text style={[s.pct, { color: color === OC.primary ? OC.primaryDark : color }]}>{p.raised ? `${p.resolvedPct}%` : '—'}</Text>
              <ChevronRight size={18} color={OC.textSoft} style={{ marginLeft: 8 }} />
            </View>
            <OBar value={p.resolvedPct} color={color} height={7} style={{ marginTop: 14 }} />
            <View style={s.foot}>
              <Text style={s.footText}>Raised {p.raised}</Text>
              <Text style={s.footText}>Resolved {p.resolved}</Text>
              <Text style={s.footText}>Avg {p.avgResolveHours != null ? `${p.avgResolveHours}h` : '—'}</Text>
            </View>
          </OCard>
        );
      })}
      {data && !propertyId && rows.length === 0 ? <Text style={[s.sub, { textAlign: 'center' }]}>No tickets {period === 'today' ? 'today' : period === 'month' ? 'this month' : 'yet'}.</Text> : null}
    </OpsPage>
  );
}

/** Figma 03_08 · Tickets at one property: status split, by skill group, by team member. */
function SingleProperty({ data, name, period, onCycle, onOpenList }: { data: any; name: string; period: TicketPeriod; onCycle: () => void; onOpenList: () => void }) {
  const review = data.review ?? 0;
  const cats: { key: string; name: string; total: number; open: number }[] = data.byCategory ?? [];
  const team: { userId: string; name: string; closed: number; open: number; avgHours: number | null }[] = data.byAssignee ?? [];
  const maxCat = Math.max(1, ...cats.map((c) => c.total));
  const avg = data.avgResolveHours;
  const dur = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h * 10) / 10}h` : `${Math.round(h / 24)} days`);
  const avgText = avg == null ? null : dur(avg);
  const tone = (h: number | null) => (h == null ? { bg: OC.hairline, fg: OC.textMuted } : h <= 2 ? { bg: '#E7F8F1', fg: OC.successText } : h <= 6 ? { bg: '#FEF6E4', fg: OC.warningText } : { bg: '#FDECEC', fg: OC.errorText });
  return (
    <>
      <DarkCard label={`Tickets at ${name}`} chip={PERIOD_LABEL[period]} onChip={onCycle}>
        <BigNumber value={String(data.raised)} unit={avgText ? `raised · avg ${avgText} to resolve` : 'raised'} />
        <DarkBreakdown
          parts={[
            { label: 'Resolved', value: data.resolved, color: OC.heroGreen },
            { label: 'In progress', value: data.working, color: OC.heroYellow },
            { label: 'Open', value: data.open, color: '#FFFFFF' },
            { label: 'Review', value: review, color: '#C4B5FD' },
          ]}
        />
      </DarkCard>

      {cats.length ? (
        <View>
          <SectionHead title="By category" right="All tickets" onRight={onOpenList} />
          <OCard style={s.card}>
            {cats.map((c, i) => (
              <View key={c.key} style={i > 0 ? { marginTop: 14 } : null}>
                <View style={s.rowBetween}>
                  <Text style={s.name}>{c.name}</Text>
                  <Text style={s.sub}>
                    {c.open} open · {c.total} total
                  </Text>
                </View>
                <OBar value={(c.total / maxCat) * 100} color={OC.primary} height={7} style={{ marginTop: 8 }} />
              </View>
            ))}
          </OCard>
        </View>
      ) : null}

      {team.length ? (
        <View>
          <SectionHead title="By team member" />
          <OCard style={[s.card, { paddingVertical: 4 }]}>
            {team.map((m, i) => {
              const t = tone(m.avgHours);
              return (
                <View key={m.userId} style={[s.member, i > 0 && s.memberBorder]}>
                  <Initials name={m.name} size={44} />
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={s.name} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text style={s.sub}>
                      {m.closed} closed · {m.open} open
                    </Text>
                  </View>
                  {m.avgHours != null ? (
                    <View style={[s.avgPill, { backgroundColor: t.bg }]}>
                      <Text style={[s.avgText, { color: t.fg }]}>{dur(m.avgHours)} avg</Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </OCard>
        </View>
      ) : null}

      {!data.raised ? <Text style={[s.sub, { textAlign: 'center' }]}>No tickets {period === 'today' ? 'today' : period === 'month' ? 'this month' : 'yet'}.</Text> : null}
      <OCard onPress={onOpenList} style={[s.card, s.rowBetween]}>
        <Text style={s.name}>Open the ticket list</Text>
        <ChevronRight size={18} color={OC.textSoft} />
      </OCard>
    </>
  );
}

const s = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  member: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  memberBorder: { borderTopWidth: 1, borderTopColor: OC.hairline },
  avgPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  avgText: { fontFamily: OF.display, fontSize: 12 },
  card: { padding: 16, borderRadius: 22 },
  top: { flexDirection: 'row', alignItems: 'center' },
  name: { fontFamily: OF.display, fontSize: 15, color: OC.text },
  sub: { fontFamily: OF.body, fontSize: 12, color: OC.textMuted, marginTop: 2 },
  pct: { fontFamily: OF.display, fontSize: 20 },
  foot: { flexDirection: 'row', gap: 18, marginTop: 10 },
  footText: { fontFamily: OF.body, fontSize: 12, color: OC.textMuted },
});
