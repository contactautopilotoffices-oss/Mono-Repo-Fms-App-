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
import type { TicketPeriod } from '@/components/ops/detailTypes';

const PERIOD_LABEL: Record<TicketPeriod, string> = { today: 'Today', month: 'This month', all: 'All time' };

/** `embedded`: shown as the Tickets tab of the Ops shell (no back button, the shell draws the nav). */
export default function OpsTicketsScreen({ embedded }: { embedded?: boolean } = {}) {
  const router = useRouter();
  const { propertyId, scopeLabel } = useOpsScope();
  const [period, setPeriod] = useState<TicketPeriod>('today');
  const [lowestFirst, setLowestFirst] = useState(true);
  const { data, isLoading, isRefetching, error, refetch } = useOpsDetail('tickets', { propertyId, period });

  const rows = useMemo(() => {
    const list = [...(data?.properties ?? [])];
    list.sort((a, b) => (lowestFirst ? a.resolvedPct - b.resolvedPct : b.resolvedPct - a.resolvedPct) || b.raised - a.raised);
    return list;
  }, [data, lowestFirst]);

  const cycle = () => setPeriod(period === 'today' ? 'month' : period === 'month' ? 'all' : 'today');

  return (
    <OpsPage
      title="Tickets by property"
      showNav={!embedded}
      showBack={!embedded}
      subtitle={`${scopeLabel} · ${PERIOD_LABEL[period]}`}
      right={ListFilter}
      rightLabel="Sort"
      onRight={() => setLowestFirst((v) => !v)}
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
      {data ? (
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

      <SectionHead title={lowestFirst ? 'Sorted by lowest resolved' : 'Sorted by highest resolved'} right="Sort" onRight={() => setLowestFirst((v) => !v)} />
      {rows.map((p) => {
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
      {data && rows.length === 0 ? <Text style={[s.sub, { textAlign: 'center' }]}>No tickets {period === 'today' ? 'today' : period === 'month' ? 'this month' : 'yet'}.</Text> : null}
    </OpsPage>
  );
}

const s = StyleSheet.create({
  card: { padding: 16, borderRadius: 22 },
  top: { flexDirection: 'row', alignItems: 'center' },
  name: { fontFamily: OF.display, fontSize: 15, color: OC.text },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted, marginTop: 2 },
  pct: { fontFamily: OF.display, fontSize: 19 },
  foot: { flexDirection: 'row', gap: 18, marginTop: 10 },
  footText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted },
});
