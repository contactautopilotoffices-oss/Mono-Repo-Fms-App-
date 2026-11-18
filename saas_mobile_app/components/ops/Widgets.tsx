/** KPI widgets under the hero carousel (02_01): Checklists, Petty cash, PPM, Attendance, Material requests, Visitors. */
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
        <Split label="Missed" value={c.available ? c.missed : NA} color={OC.errorText} />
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

export function PettyCashWidget({ p, onPress }: { p: PettyCashSummary; onPress: () => void }) {
  return (
    <Tile onPress={onPress} icon={Wallet} tint="slate" title="Petty Cash Wallets" testID="ops-widget-petty-cash">
      <Text style={s.tileNum}>{p.available ? formatINR(p.balance) : NA}</Text>
      {p.available && p.limit ? (
        <>
          <Text style={s.sub}>Left of {formatINR(p.limit, { compact: false })}</Text>
          <OBar value={pct(p.balance, p.limit)} color={OC.primaryDark} style={{ marginTop: 10 }} />
          <View style={{ height: 10 }} />
        </>
      ) : (
        <>
          <Text style={s.sub}>{p.available ? `Balance across ${p.wallets} ${p.wallets === 1 ? 'wallet' : 'wallets'}` : 'No wallets yet'}</Text>
          <Hairline />
        </>
      )}
      <FootRow left={`${p.toApprove} to approve`} leftColor={p.toApprove > 0 ? OC.approveText : OC.textMuted} right={formatINR(p.toApproveAmount, { compact: false })} />
    </Tile>
  );
}

export function PpmWidget({ p, onPress }: { p: PpmSummary; onPress: () => void }) {
  return (
    <Tile onPress={onPress} icon={Wrench} tint="orange" title="PPM Tasks" testID="ops-widget-ppm">
      <View style={s.numRow}>
        <Text style={s.tileNum}>{p.available ? p.dueToday : NA}</Text>
        <Text style={s.numSubSmall}> due today</Text>
      </View>
      <Text style={s.sub}>{p.available ? `${p.compliancePct}% compliance` : 'No schedule'}</Text>
      <OBar value={p.compliancePct} color={OC.ppm} style={{ marginTop: 10 }} />
      <View style={{ height: 10 }} />
      <FootRow left={`${p.overdue} overdue`} leftColor={p.overdue > 0 ? OC.errorText : OC.textMuted} right={`Next 7d: ${p.next7}`} />
    </Tile>
  );
}

export function AttendanceWidget({ a, onPress }: { a: AttendanceSummary; onPress: () => void }) {
  const cov = pct(a.present, a.total);
  return (
    <Tile onPress={onPress} icon={UserRound} tint="green" title="Attendance" testID="ops-widget-attendance">
      <View style={s.numRow}>
        <Text style={s.tileNum}>{a.available ? a.present : NA}</Text>
        {a.available ? <Text style={s.numSub}> / {a.total}</Text> : null}
      </View>
      <Text style={s.sub}>{a.available ? `${cov}% coverage` : 'No roster today'}</Text>
      <OBar value={cov} color={OC.success} style={{ marginTop: 10 }} />
      <View style={{ height: 10 }} />
      <FootRow left={`${a.late} late`} right={`${a.absent} absent`} />
    </Tile>
  );
}

export function MaterialWidget({ m, onPress }: { m: MaterialSummary; onPress: () => void }) {
  return (
    <Tile onPress={onPress} icon={Package} tint="purple" title="Material Requests" testID="ops-widget-material">
      <Text style={s.tileNum}>{m.available ? m.waiting : NA}</Text>
      <Text style={s.sub}>Waiting for decision</Text>
      <Hairline />
      <FootRow left={`${m.needQuote} need quote`} right={m.oldestDays != null ? `Oldest ${m.oldestDays}d` : ''} />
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

function FootRow({ left, right, leftColor = OC.textMuted }: { left: string; right: string; leftColor?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={[s.foot, { color: leftColor }]} numberOfLines={1}>
        {left}
      </Text>
      <Text style={s.foot} numberOfLines={1}>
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
  tile: { flex: 1, padding: 14, minHeight: 148 },
  grid: { flexDirection: 'row', gap: 12 },
  rowCenter: { flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: OF.body, fontWeight: '600', fontSize: 13.5, color: OC.text },
  numRow: { flexDirection: 'row', alignItems: 'baseline' },
  num: { fontFamily: OF.display, fontSize: 22, color: OC.text, lineHeight: 28 },
  numSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 14, color: OC.textMuted },
  numSubSmall: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted },
  tileNum: { fontFamily: OF.display, fontSize: 21, color: OC.text, lineHeight: 27 },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted, marginTop: 2 },
  foot: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textMuted },
  split: { alignItems: 'center', paddingLeft: 12, marginLeft: 12, borderLeftWidth: 1, borderLeftColor: OC.hairline },
  splitLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.textMuted },
  splitValue: { fontFamily: OF.display, fontSize: 18, marginTop: 2 },
});
