/**
 * KPI widgets under the hero carousel (Figma 02_01, reworked after the owner's device review):
 * every tile shows the flow an Ops Super Admin works with, e.g. petty cash given → spent → utilised,
 * PPM planned → done, plus the one number that needs action (to approve, overdue, waiting).
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Check, Wallet, Wrench, UserRound, Package, Users } from 'lucide-react-native';
import { OC, OF, formatINR, pct } from './theme';
import { OCard, IconChip, OBar, Hairline } from './primitives';
import type { AttendanceSummary, ChecklistsSummary, MaterialSummary, PettyCashSummary, PpmSummary, VisitorsSummary } from './types';

const NA = '—';

export function ChecklistsWidget({ c, onPress }: { c: ChecklistsSummary; onPress: () => void }) {
  const p = pct(c.done, c.total);
  const total = Math.max(1, c.total);
  return (
    <OCard onPress={onPress} style={s.full} testID="ops-widget-checklists">
      <View style={s.rowCenter}>
        <IconChip icon={Check} tint="green" size={44} radius={14} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={s.title}>Checklists today</Text>
          <View style={s.numRow}>
            <Text style={s.num}>{c.available ? c.done : NA}</Text>
            {c.available ? (
              <Text style={s.numSub}>
                {' '}/ {c.total} <Text style={s.numSubSmall}>done · {p}%</Text>
              </Text>
            ) : null}
          </View>
        </View>
        <Split label="Pending" value={c.available ? c.pending : NA} color={OC.warningText} />
        <Split label="Missed" value={c.available ? c.missed : NA} color={c.missed > 0 ? OC.errorText : OC.text} />
      </View>
      <OBar
        style={{ marginTop: 12 }}
        segments={[
          { value: (c.done / total) * 100, color: OC.success },
          { value: (c.pending / total) * 100, color: OC.warning },
          { value: (c.missed / total) * 100, color: OC.error },
        ]}
      />
      {c.byTeam.length > 0 ? (
        <Text style={[s.foot, { marginTop: 8 }]} numberOfLines={1}>
          {c.byTeam.map((t) => `${t.team} ${t.done}/${t.total}`).join(' · ')}
        </Text>
      ) : null}
    </OCard>
  );
}

/** Petty cash, half tile (Figma 02_01): money with staff, then this month's given / spent / used and what waits on you. */
export function PettyCashWidget({ p, onPress }: { p: PettyCashSummary; onPress: () => void }) {
  const given = p.givenMonth ?? 0;
  const spent = p.spentMonth ?? 0;
  const used = p.utilisedPct ?? pct(spent, given);
  return (
    <Tile onPress={onPress} icon={Wallet} tint="slate" title={p.limit ? 'Petty Cash Wallet' : 'Petty Cash Wallets'} testID="ops-widget-petty-cash">
      <Text style={s.tileNum}>{p.available ? formatINR(p.balance) : NA}</Text>
      <Text style={s.sub} numberOfLines={1}>
        {p.available ? `with staff · ${p.wallets} ${p.wallets === 1 ? 'wallet' : 'wallets'}` : 'No wallets yet'}
      </Text>
      {p.available ? (
        <>
          <View style={s.miniRow}>
            <Text style={s.mini} numberOfLines={1}>
              Given <Text style={s.miniValue}>{formatINR(given)}</Text>
            </Text>
            <Text style={s.mini} numberOfLines={1}>
              Spent <Text style={s.miniValue}>{formatINR(spent)}</Text>
            </Text>
          </View>
          <OBar value={used} color={used > 90 ? OC.warning : OC.primary} style={{ marginTop: 6 }} />
          <Text style={[s.mini, { marginTop: 4 }]}>{used}% used this month</Text>
        </>
      ) : null}
      <Hairline />
      <FootRow
        left={`${p.toApprove} to approve`}
        leftColor={p.toApprove > 0 ? OC.approveText : OC.textMuted}
        right={p.toApprove > 0 ? formatINR(p.toApproveAmount, { compact: false }) : ''}
      />
    </Tile>
  );
}

/** PPM, half tile: this month's schedules done out of planned, then the overdue backlog. */
export function PpmWidget({ p, onPress }: { p: PpmSummary; onPress: () => void }) {
  const planned = p.monthPlanned ?? 0;
  const done = p.monthDone ?? 0;
  const monthPct = p.monthPct ?? pct(done, planned);
  return (
    <Tile onPress={onPress} icon={Wrench} tint="orange" title="PPM · this month" testID="ops-widget-ppm">
      <View style={s.numRow}>
        <Text style={s.tileNum}>{p.available ? done : NA}</Text>
        {p.available ? <Text style={s.numSub}> / {planned}</Text> : null}
      </View>
      <Text style={s.sub}>{p.available ? `done · ${monthPct}%` : 'No schedule'}</Text>
      <OBar value={monthPct} color={OC.ppm} style={{ marginTop: 10 }} />
      <Hairline />
      <FootRow left={`${p.overdue} overdue`} leftColor={p.overdue > 0 ? OC.errorText : OC.successText} right={`${p.dueToday} today`} />
    </Tile>
  );
}

/** Attendance, half tile: who is on site right now as per the roster (not check-ins). */
export function AttendanceWidget({ a, onPress }: { a: AttendanceSummary; onPress: () => void }) {
  const cov = pct(a.present, a.total);
  return (
    <Tile onPress={onPress} icon={UserRound} tint="green" title="On site now" testID="ops-widget-attendance">
      <View style={s.numRow}>
        <Text style={s.tileNum}>{a.available ? a.present : NA}</Text>
        {a.available ? <Text style={s.numSub}> / {a.total}</Text> : null}
      </View>
      <Text style={s.sub} numberOfLines={1}>
        {a.available ? `on shift as per roster${a.nowTime ? ` · ${a.nowTime}` : ''}` : 'No roster today'}
      </Text>
      <OBar value={cov} color={OC.success} style={{ marginTop: 10 }} />
      <Hairline />
      <FootRow left={`${a.later ?? 0} later today`} leftColor={OC.warningText} right={`${a.off ?? 0} off / leave`} />
    </Tile>
  );
}

/** Material requests, half tile: open requests by stage (quote → decide → order → ordered), money committed, delivered this month. */
export function MaterialWidget({ m, onPress }: { m: MaterialSummary; onPress: () => void }) {
  const toOrder = m.approved ?? 0;
  const ordered = m.ordered ?? 0;
  const open = m.open ?? m.needQuote + m.waiting + toOrder + ordered;
  const old = m.oldestDays ?? 0;
  return (
    <Tile onPress={onPress} icon={Package} tint="purple" title="Material requests" testID="ops-widget-material">
      <Text style={s.tileNum}>{m.available ? open : NA}</Text>
      <Text style={s.sub} numberOfLines={1}>
        {m.committedValue ? `open · ${formatINR(m.committedValue)} committed` : 'open requests'}
      </Text>
      <OBar
        style={{ marginTop: 10 }}
        segments={[
          { value: m.needQuote, color: '#CBD5DC' },
          { value: m.waiting, color: '#8B5CF6' },
          { value: toOrder, color: OC.success },
          { value: ordered, color: '#3B82F6' },
        ]}
      />
      <View style={s.miniRow}>
        <Text style={s.mini}>Quote <Text style={s.miniValue}>{m.needQuote}</Text></Text>
        <Text style={s.mini}>Decide <Text style={[s.miniValue, m.waiting > 0 && { color: '#6D28D9' }]}>{m.waiting}</Text></Text>
      </View>
      <View style={[s.miniRow, { marginTop: 4 }]}>
        <Text style={s.mini}>To order <Text style={s.miniValue}>{toOrder}</Text></Text>
        <Text style={s.mini}>Ordered <Text style={s.miniValue}>{ordered}</Text></Text>
      </View>
      <Hairline />
      <FootRow
        left={`${m.deliveredMonth ?? 0} delivered`}
        leftColor={(m.deliveredMonth ?? 0) > 0 ? OC.successText : OC.textMuted}
        right={m.oldestDays != null ? `Oldest ${old}d` : ''}
        rightColor={old > 30 ? OC.errorText : OC.textMuted}
      />
    </Tile>
  );
}

export function VisitorsWidget({ v, onPress }: { v: VisitorsSummary; onPress: () => void }) {
  return (
    <OCard onPress={onPress} style={s.full} testID="ops-widget-visitors">
      <View style={s.rowCenter}>
        <IconChip icon={Users} tint="blue" size={44} radius={14} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={s.title}>Visitors today</Text>
          <View style={s.numRow}>
            <Text style={s.num}>{v.available ? v.checkedIn : NA}</Text>
            <Text style={s.numSubSmall}> checked in</Text>
          </View>
        </View>
        <Split label="On site now" value={v.available ? v.onSite : NA} color={OC.successText} />
        <Split label="Checked out" value={v.available ? v.checkedOut : NA} color={OC.text} />
      </View>
    </OCard>
  );
}

function Tile({ icon, tint, title, children, onPress, testID }: { icon: any; tint: any; title: string; children: React.ReactNode; onPress: () => void; testID?: string }) {
  return (
    <OCard onPress={onPress} style={s.tile} testID={testID}>
      <View style={s.rowCenter}>
        <IconChip icon={icon} tint={tint} size={30} radius={9} />
        <Text style={[s.title, { marginLeft: 10, flex: 1 }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={{ marginTop: 12 }}>{children}</View>
    </OCard>
  );
}

function Split({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <View style={s.split}>
      <Text style={s.splitLabel}>{label}</Text>
      <Text style={[s.splitValue, { color }]}>{value}</Text>
    </View>
  );
}

function FootRow({ left, right, leftColor = OC.textMuted, rightColor = OC.textMuted }: { left: string; right: string; leftColor?: string; rightColor?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <Text style={[s.foot, { color: leftColor, flexShrink: 1 }]} numberOfLines={1}>
        {left}
      </Text>
      <Text style={[s.foot, { color: rightColor }]} numberOfLines={1}>
        {right}
      </Text>
    </View>
  );
}

export function WidgetGrid({ children }: { children: React.ReactNode }) {
  return <View style={s.grid}>{children}</View>;
}

const s = StyleSheet.create({
  full: { padding: 16 },
  tile: { flex: 1, padding: 14, minHeight: 150 },
  grid: { flexDirection: 'row', gap: 12 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: OF.body, fontWeight: '600', fontSize: 13.5, color: OC.text },
  numRow: { flexDirection: 'row', alignItems: 'baseline' },
  num: { fontFamily: OF.display, fontSize: 22, color: OC.text, lineHeight: 28 },
  numSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 14, color: OC.textMuted },
  numSubSmall: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted },
  tileNum: { fontFamily: OF.display, fontSize: 21, color: OC.text, lineHeight: 27 },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted, marginTop: 2 },
  foot: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted },
  split: { alignItems: 'center', paddingLeft: 12, marginLeft: 12, borderLeftWidth: 1, borderLeftColor: OC.hairline },
  splitLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textMuted },
  splitValue: { fontFamily: OF.display, fontSize: 18, marginTop: 2 },
  miniRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 6 },
  mini: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textMuted },
  miniValue: { fontFamily: OF.display, fontSize: 11.5, color: OC.text },
});
