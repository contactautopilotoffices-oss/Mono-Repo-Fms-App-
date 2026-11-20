/**
 * Swipeable dark hero cards (02_01–02_04): Tickets · Electricity · Diesel & DG · Water · Purchases.
 * The next card peeks on the right; dots and a caption line show where you are.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, interpolate, interpolateColor, runOnJS, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming, Extrapolation, type SharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronDown, ChevronRight, CalendarDays, CircleCheck, Ticket, Zap, Fuel, Droplets, Store, ShoppingCart } from 'lucide-react-native';
import { OC, OF, OR, formatINR, heroRateColor } from './theme';
import { Badge } from './primitives';
import type { MoneyRow, Period, PurchasesSummary, TicketsSummary, UtilitySummary, VendorRevenueSummary } from './types';

export type HeroKey = 'tickets' | 'electricity' | 'diesel' | 'water' | 'purchases' | 'vendor';
const CAPTIONS: { key: HeroKey; label: string; icon: any }[] = [
  { key: 'tickets', label: 'Tickets', icon: Ticket },
  { key: 'electricity', label: 'Electricity', icon: Zap },
  { key: 'diesel', label: 'Diesel & DG', icon: Fuel },
  { key: 'water', label: 'Water', icon: Droplets },
  { key: 'purchases', label: 'Purchases', icon: ShoppingCart },
];
/** Property admin (03_01): the fifth card is vendor revenue instead of org purchases. */
const PROPERTY_CAPTIONS: { key: HeroKey; label: string; icon: any }[] = [...CAPTIONS.slice(0, 4), { key: 'vendor', label: 'Vendor', icon: Store }];

const H_PAD = 20;
const GAP = 12;
const PEEK = 26;
const CARD_HEIGHT = 300;

export default function HeroCarousel({
  propertyName,
  tickets,
  electricity,
  diesel,
  water,
  purchases,
  ticketPeriod,
  onTicketPeriod,
  onOpen,
  loading,
  vendor,
}: {
  /** Set in property-admin mode: replaces the purchases card. */
  vendor?: VendorRevenueSummary;
  propertyName: string | null; // null = all properties
  tickets: TicketsSummary;
  electricity: UtilitySummary;
  diesel: UtilitySummary;
  water: UtilitySummary;
  purchases: PurchasesSummary;
  ticketPeriod: Period;
  onTicketPeriod: (p: Period) => void;
  onOpen: (key: HeroKey) => void;
  loading?: boolean;
}) {
  const { width } = useWindowDimensions();
  const cardW = width - H_PAD - PEEK - GAP;
  const [index, setIndex] = useState(0);
  const ref = useRef<any>(null);
  const captions = vendor ? PROPERTY_CAPTIONS : CAPTIONS;
  const step = cardW + GAP;
  const scrollX = useSharedValue(0);
  const lastIndex = useSharedValue(0);

  // Runs on the UI thread: cards scale/fade with the finger, the tab index updates once per card.
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollX.value = e.contentOffset.x;
    const i = Math.max(0, Math.min(captions.length - 1, Math.round(e.contentOffset.x / step)));
    if (i !== lastIndex.value) {
      lastIndex.value = i;
      runOnJS(setIndex)(i);
    }
  });
  const goTo = (i: number) => ref.current?.scrollTo({ x: i * step, animated: true });

  // The selected property is already shown above the cards (strip / chips), so only org-wide cards say their scope.
  const scope = propertyName ? null : 'all properties';
  const t = (label: string) => (scope ? `${label} · ${scope}` : label);

  return (
    <View>
      <Animated.ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={cardW + GAP}
        snapToAlignment="start"
        contentContainerStyle={{ paddingHorizontal: H_PAD, gap: GAP }}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        <HeroShell width={cardW} loading={loading} index={0} step={step} scrollX={scrollX}>
          {propertyName ? (
            <PropertyTicketsHero name={propertyName} t={tickets} period={ticketPeriod} onPeriod={onTicketPeriod} onOpen={() => onOpen('tickets')} />
          ) : (
            <AllTicketsHero t={tickets} period={ticketPeriod} onPeriod={onTicketPeriod} onOpen={() => onOpen('tickets')} />
          )}
        </HeroShell>
        <HeroShell width={cardW} loading={loading} index={1} step={step} scrollX={scrollX}>
          <UtilityHero
            title={t('Electricity')}
            u={electricity}
            unit="projected bill"
            onOpen={() => onOpen('electricity')}
          />
        </HeroShell>
        <HeroShell width={cardW} loading={loading} index={2} step={step} scrollX={scrollX}>
          <UtilityHero title={t('Diesel & DG')} u={diesel} unit="diesel spend" onOpen={() => onOpen('diesel')} />
        </HeroShell>
        <HeroShell width={cardW} loading={loading} index={3} step={step} scrollX={scrollX}>
          <UtilityHero title={t('Water')} u={water} unit="water spend" onOpen={() => onOpen('water')} />
        </HeroShell>
        <HeroShell width={cardW} loading={loading} index={4} step={step} scrollX={scrollX}>
          {vendor ? <VendorHero name={propertyName ?? 'this property'} v={vendor} onOpen={() => onOpen('vendor')} /> : <PurchasesHero p={purchases} onOpen={() => onOpen('purchases')} />}
        </HeroShell>
      </Animated.ScrollView>

      <HeroTabs captions={captions} index={index} onPick={goTo} />
    </View>
  );
}

function HeroShell({ width, children, loading, index, step, scrollX }: { width: number; children: React.ReactNode; loading?: boolean; index: number; step: number; scrollX: SharedValue<number> }) {
  // Neighbours sit slightly smaller and dimmer, and grow in as they slide to the front.
  const anim = useAnimatedStyle(() => {
    const input = [(index - 1) * step, index * step, (index + 1) * step];
    return {
      opacity: interpolate(scrollX.value, input, [0.72, 1, 0.72], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(scrollX.value, input, [0.94, 1, 0.94], Extrapolation.CLAMP) }],
    };
  });
  return (
    <Animated.View style={[{ width }, anim]}>
      <LinearGradient colors={[OC.heroFrom, OC.heroTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.card, { width }]}>
        <View style={s.ringOuter} pointerEvents="none" />
        <View style={s.ringInner} pointerEvents="none" />
        {loading ? <HeroSkeleton /> : <Animated.View entering={FadeIn.duration(260)} style={{ flex: 1 }}>{children}</Animated.View>}
      </LinearGradient>
    </Animated.View>
  );
}

/** Icon pill tabs under the cards (audit 2026-11-20: the tiny "A · B · C" text links were hard to see and tap). */
function HeroTabs({ captions, index, onPick }: { captions: { key: HeroKey; label: string; icon: any }[]; index: number; onPick: (i: number) => void }) {
  const ref = useRef<any>(null);
  const xs = useRef<number[]>([]);
  useEffect(() => {
    const x = xs.current[index];
    if (x != null) ref.current?.scrollTo({ x: Math.max(0, x - 40), animated: true });
  }, [index]);
  return (
    <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
      {captions.map((c, i) => (
        <View key={c.key} onLayout={(e) => { xs.current[i] = e.nativeEvent.layout.x; }}>
          <HeroTab label={c.label} icon={c.icon} on={i === index} onPress={() => onPick(i)} />
        </View>
      ))}
    </ScrollView>
  );
}

function HeroTab({ label, icon: Icon, on, onPress }: { label: string; icon: any; on: boolean; onPress: () => void }) {
  const p = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    p.value = withTiming(on ? 1 : 0, { duration: 220 });
  }, [on, p]);
  const bg = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(p.value, [0, 1], ['#FFFFFF', OC.navy]),
    borderColor: interpolateColor(p.value, [0, 1], [OC.border, OC.navy]),
    transform: [{ scale: 0.96 + p.value * 0.04 }],
  }));
  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
      <Animated.View style={[s.tab, bg]}>
        <Icon size={14} color={on ? '#fff' : OC.textMuted} strokeWidth={2.2} />
        <Text style={[s.tabText, on && s.tabTextOn]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
}

function HeroSkeleton() {
  return (
    <View style={{ gap: 12 }}>
      <View style={[s.sk, { width: '45%' }]} />
      <View style={[s.sk, { width: '35%', height: 26 }]} />
      <View style={[s.sk, { width: '70%' }]} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={[s.sk, { width: '100%', height: 14, marginTop: 6 }]} />
      ))}
    </View>
  );
}

function HeroTop({ title, chip, onChip }: { title: string; chip?: string; onChip?: () => void }) {
  return (
    <View style={s.top}>
      <Text style={s.topTitle} numberOfLines={1}>
        {title}
      </Text>
      {chip ? (
        <Pressable onPress={onChip} disabled={!onChip} style={s.periodChip} hitSlop={6} accessibilityLabel={onChip ? `Period ${chip}, tap to change` : chip}>
          <CalendarDays size={12} color="#fff" />
          <Text style={s.periodText}>{chip}</Text>
          {onChip ? <ChevronDown size={13} color="#fff" /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

function HeroFooter({ left, right, onRight }: { left: string; right: string; onRight: () => void }) {
  return (
    <View style={s.footer}>
      <Text style={s.footLeft} numberOfLines={1}>
        {left}
      </Text>
      <Pressable onPress={onRight} hitSlop={8} style={({ pressed }) => [s.viewAll, pressed && { opacity: 0.7 }]} accessibilityRole="button">
        <Text style={s.footRight}>{right}</Text>
        <ChevronRight size={14} color="#fff" />
      </Pressable>
    </View>
  );
}

const periodLabel = (p: Period) => (p === 'today' ? 'Today' : 'This month');

function AllTicketsHero({ t, period, onPeriod, onOpen }: { t: TicketsSummary; period: Period; onPeriod: (p: Period) => void; onOpen: () => void }) {
  const rows = t.byProperty.slice(0, 4);
  const more = Math.max(0, t.byProperty.length - rows.length);
  return (
    <View style={{ flex: 1 }}>
      <HeroTop title="Tickets by property" chip={periodLabel(period)} onChip={() => onPeriod(period === 'today' ? 'month' : 'today')} />
      <View style={s.bigRow}>
        <Text style={s.big}>{t.raised}</Text>
        <Text style={s.bigSub}>raised · {t.resolved} resolved</Text>
      </View>
      <Text style={s.stats}>
        <Text style={{ color: OC.heroYellow }}>{t.open} open</Text>
        {'    '}
        <Text style={{ color: OC.heroGreen }}>{t.resolvedPct}% resolved</Text>
        {'    '}
        <Text style={{ color: OC.heroPink }}>{t.critical} critical</Text>
      </Text>
      <View style={{ marginTop: 10, flex: 1 }}>
        {rows.length === 0 ? (
          <Text style={[s.rowName, { color: OC.heroMuted, marginTop: 8 }]}>No tickets {period === 'today' ? 'today' : 'this month'}</Text>
        ) : (
          rows.map((r, i) => (
            <TableRow key={r.propertyId} first={i === 0} name={r.name} mid={`${r.open} open`} bar={r.resolvedPct} barColor={heroRateColor(r.resolvedPct)} right={`${r.resolvedPct}%`} rightColor={heroRateColor(r.resolvedPct)} />
          ))
        )}
      </View>
      <HeroFooter left={more > 0 ? `+${more} more ${more === 1 ? 'property' : 'properties'}` : `${t.byProperty.length} properties`} right="View all" onRight={onOpen} />
    </View>
  );
}

function PropertyTicketsHero({ name, t, period, onPeriod, onOpen }: { name: string; t: TicketsSummary; period: Period; onPeriod: (p: Period) => void; onOpen: () => void }) {
  // Server "open" already includes in-progress tickets (ops-home ticketsSection): split them here.
  const openOnly = Math.max(0, t.open - t.inProgress);
  const total = Math.max(1, t.resolved + t.inProgress + openOnly + t.review);
  const seg = [
    { v: t.resolved, c: OC.heroGreen, label: 'Resolved' },
    { v: t.inProgress, c: OC.heroYellow, label: 'In progress' },
    { v: openOnly, c: '#fff', label: 'Open' },
    { v: t.review, c: '#C4B5FD', label: 'Review' },
  ];
  const list = t.topOpen.slice(0, 2);
  const more = Math.max(0, t.open + t.review - list.length);
  return (
    <View style={{ flex: 1 }}>
      <HeroTop title="Tickets" chip={periodLabel(period)} onChip={() => onPeriod(period === 'today' ? 'month' : 'today')} />
      <View style={s.bigRow}>
        <Text style={s.big}>{t.raised}</Text>
        <Text style={s.bigSub}>raised{t.avgResolveHours != null ? ` · avg ${formatHours(t.avgResolveHours)} to resolve` : ''}</Text>
      </View>
      <View style={{ flexDirection: 'row', height: 6, gap: 3, marginTop: 10 }}>
        {seg.filter((x) => x.v > 0).map((x) => (
          <View key={x.label} style={{ flex: x.v / total, backgroundColor: x.c, borderRadius: 3 }} />
        ))}
        {t.raised === 0 && <View style={{ flex: 1, backgroundColor: OC.heroFaint, borderRadius: 3 }} />}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 10 }}>
        {seg.map((x) => (
          <View key={x.label} style={{ flex: 1 }}>
            <Text style={s.legendLabel}>{x.label}</Text>
            <Text style={[s.legendValue, { color: x.c === '#fff' ? '#fff' : x.c }]}>{x.v}</Text>
          </View>
        ))}
      </View>
      <View style={{ marginTop: 12, flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.14)' }}>
        {list.length === 0 ? (
          <View style={s.empty}>
            <View style={s.emptyIcon}>
              <CircleCheck size={20} color={OC.heroGreen} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.emptyTitle}>No open tickets</Text>
              <Text style={s.emptySub} numberOfLines={1}>{period === 'today' ? 'Nothing waiting today' : 'Nothing waiting this month'}</Text>
            </View>
            {period === 'today' ? (
              <Pressable onPress={() => onPeriod('month')} style={({ pressed }) => [s.emptyBtn, pressed && { opacity: 0.7 }]} hitSlop={6} accessibilityRole="button">
                <CalendarDays size={13} color="#fff" />
                <Text style={s.emptyBtnText}>This month</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          list.map((tk, i) => (
            <View key={tk.id} style={[s.ticketRow, i > 0 && s.tRowBorder]}>
              <Badge label={tk.priority} kind={tk.priority} />
              <Text style={s.ticketTitle} numberOfLines={1}>
                {tk.title}
              </Text>
              {tk.assignee ? (
                <Text style={s.ticketAssignee} numberOfLines={1}>
                  {tk.assignee}
                </Text>
              ) : null}
            </View>
          ))
        )}
      </View>
      {/* Figma "2 waiting for your review": a property admin cannot validate (tenant / client does, web
          POST /api/tickets/[id]/validate), so this counts tickets awaiting the tenant's sign-off. */}
      <HeroFooter
        left={t.review > 0 ? `${t.review} awaiting tenant sign-off` : more > 0 ? `${more} more open tickets` : ''}
        right="View all"
        onRight={onOpen}
      />
    </View>
  );
}

function UtilityHero({ title, u, unit, onOpen }: { title: string; u: UtilitySummary; unit: string; onOpen: () => void }) {
  const max = Math.max(1, ...u.rows.map((r) => r.amount));
  const rows = u.rows.slice(0, 4);
  return (
    <View style={{ flex: 1 }}>
      <HeroTop title={title} chip="This month" />
      {!u.available ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <View style={s.empty}>
            <View style={[s.emptyIcon, { backgroundColor: 'rgba(250,204,21,0.16)' }]}>
              <CalendarDays size={18} color={OC.heroYellow} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.emptyTitle}>No readings yet</Text>
              <Text style={s.emptySub} numberOfLines={1}>Nothing logged this month</Text>
            </View>
            <Pressable onPress={onOpen} style={({ pressed }) => [s.emptyBtn, pressed && { opacity: 0.7 }]} hitSlop={6} accessibilityRole="button">
              <Text style={s.emptyBtnText}>Open</Text>
              <ChevronRight size={13} color="#fff" />
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <View style={s.bigRow}>
            <Text style={s.big}>{formatINR(u.total)}</Text>
            <Text style={s.bigSub}>{unit}</Text>
          </View>
          <StatLine
            items={[
              u.spentSoFar != null && { v: formatINR(u.spentSoFar), l: 'spent so far', c: OC.heroYellow },
              u.addedQty != null && { v: `${qty(u.addedQty)} ${u.unit ?? ''}`.trim(), l: 'added', c: OC.heroGreen },
              u.usedQty != null && u.spentSoFar == null && { v: `${qty(u.usedQty)} ${u.unit ?? ''}`.trim(), l: 'used', c: OC.heroYellow },
              u.lastMonth != null && { v: formatINR(u.lastMonth), l: 'last month' },
              u.saving != null && u.saving > 0 && { v: formatINR(u.saving), l: 'saving', c: OC.heroGreen },
              u.alerts > 0 && { v: String(u.alerts), l: u.alerts === 1 ? 'spike' : 'spikes', c: OC.heroPink },
            ]}
          />
          <View style={{ marginTop: 10, flex: 1 }}>
            {rows.map((r, i) => (
              <MoneyTableRow key={r.propertyId} r={r} first={i === 0} max={max} />
            ))}
          </View>
        </>
      )}
      <HeroFooter left={u.footnote ?? ''} right="View all" onRight={onOpen} />
    </View>
  );
}

function PurchasesHero({ p, onOpen }: { p: PurchasesSummary; onOpen: () => void }) {
  const max = Math.max(1, ...p.rows.map((r) => r.amount));
  return (
    <View style={{ flex: 1 }}>
      <HeroTop title="Purchases & bills" chip="This month" />
      <View style={s.bigRow}>
        <Text style={s.big}>{formatINR(p.totalValue)}</Text>
        <Text style={s.bigSub}>{p.poCount} POs this month</Text>
      </View>
      <StatLine
        items={[
          { v: formatINR(p.completedValue), l: 'paid', c: OC.heroGreen },
          p.outstandingValue != null && { v: formatINR(p.outstandingValue), l: 'outstanding', c: OC.heroYellow },
          { v: String(p.awaitingUtr), l: 'awaiting UTR' },
        ]}
      />
      <View style={{ marginTop: 10, flex: 1 }}>
        {p.rows.slice(0, 4).map((r, i) => (
          <MoneyTableRow key={r.propertyId} r={r} first={i === 0} max={max} />
        ))}
      </View>
      <HeroFooter left={`${p.waitingApproval} to approve${p.billsAtRiskValue > 0 ? ` · ${formatINR(p.billsAtRiskValue)} bills at risk` : ''}`} right="Approve" onRight={onOpen} />
    </View>
  );
}

/** Vendor revenue at one property this month (03_01 / 03_12). */
function VendorHero({ name, v, onOpen }: { name: string; v: VendorRevenueSummary; onOpen: () => void }) {
  const max = Math.max(1, ...v.rows.map((r) => r.amount));
  return (
    <View style={{ flex: 1 }}>
      <HeroTop title="Vendor revenue" chip="This month" />
      {!v.available ? (
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={[s.bigSub, { marginLeft: 0 }]}>No vendors set up for this property.</Text>
        </View>
      ) : (
        <>
          <View style={s.bigRow}>
            <Text style={s.big}>{formatINR(v.revenue)}</Text>
            <Text style={s.bigSub}>booked this month</Text>
          </View>
          <StatLine
            items={[
              { v: formatINR(v.commission), l: 'commission', c: OC.heroGreen },
              { v: String(v.vendors), l: v.vendors === 1 ? 'vendor' : 'vendors' },
              v.pending > 0 && { v: formatINR(v.pending), l: 'pending', c: OC.heroYellow },
            ]}
          />
          <View style={{ marginTop: 10, flex: 1 }}>
            {v.rows.slice(0, 4).map((r, i) => (
              <TableRow key={r.id} first={i === 0} name={r.name} mid={r.countLabel ?? ''} bar={(r.amount / max) * 100} barColor={i === 0 ? OC.heroGreen : OC.heroWhiteBar} right={formatINR(r.amount)} rightColor={i === 0 ? OC.heroGreen : '#fff'} />
            ))}
          </View>
        </>
      )}
      <HeroFooter left={v.pendingCount > 0 ? `${v.pendingCount} ${v.pendingCount === 1 ? 'collection' : 'collections'} pending` : 'Nothing pending'} right="View all" onRight={onOpen} />
    </View>
  );
}

/** "₹1.2L spent so far    ₹7.2L last month    1 spike": value coloured, words muted. */
function StatLine({ items }: { items: ({ v: string; l: string; c?: string } | null | false | undefined)[] }) {
  const list = items.filter(Boolean) as { v: string; l: string; c?: string }[];
  if (!list.length) return null;
  return (
    <Text style={s.stats} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
      {list.map((x, i) => (
        <Text key={i}>
          <Text style={{ color: x.c ?? '#fff' }}>{x.v}</Text>
          <Text style={{ color: OC.heroMuted }}> {x.l}</Text>
          {i < list.length - 1 ? '   ' : ''}
        </Text>
      ))}
    </Text>
  );
}

const qty = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(Math.round(n)));

function MoneyTableRow({ r, first, max }: { r: MoneyRow; first: boolean; max: number }) {
  const color = r.highlight === 'warn' ? OC.heroYellow : r.highlight === 'good' ? OC.heroGreen : OC.heroWhiteBar;
  return <TableRow first={first} name={r.name} mid={r.qtyLabel} bar={(r.amount / max) * 100} barColor={color} right={formatINR(r.amount)} rightColor={r.highlight ? color : '#fff'} />;
}

function TableRow({ name, mid, bar, barColor, right, rightColor, first }: { name: string; mid: string; bar: number; barColor: string; right: string; rightColor: string; first?: boolean }) {
  return (
    <View style={[s.tRow, !first && s.tRowBorder]}>
      <Text style={s.rowName} numberOfLines={1}>
        {name}
      </Text>
      <Text style={s.rowMid} numberOfLines={1}>
        {mid}
      </Text>
      <View style={s.track}>
        <View style={{ width: `${Math.max(4, Math.min(100, bar))}%`, height: '100%', backgroundColor: barColor, borderRadius: 3 }} />
      </View>
      <Text style={[s.rowRight, { color: rightColor }]} numberOfLines={1}>
        {right}
      </Text>
    </View>
  );
}

function formatHours(h: number) {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h * 10) / 10} hr`.replace('.0 ', ' ');
  return `${Math.round(h / 24)} days`;
}

const s = StyleSheet.create({
  card: { height: CARD_HEIGHT, borderRadius: 24, padding: 16, overflow: 'hidden' },
  ringOuter: { position: 'absolute', right: -40, top: -40, width: 190, height: 190, borderRadius: 95, borderWidth: 22, borderColor: 'rgba(255,255,255,0.05)' },
  ringInner: { position: 'absolute', right: 2, top: 2, width: 106, height: 106, borderRadius: 53, backgroundColor: 'rgba(0,0,0,0.12)' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topTitle: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.heroMuted },
  periodChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: OR.pill, paddingHorizontal: 10, paddingVertical: 4 },
  periodText: { fontFamily: OF.displayMedium, fontSize: 11.5, color: '#fff' },
  bigRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 10 },
  big: { fontFamily: OF.display, fontSize: 28, lineHeight: 34, color: '#fff' },
  bigSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.heroMuted, marginLeft: 8, marginBottom: 6 },
  stats: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, marginTop: 4, color: OC.heroMuted },
  tRow: { flexDirection: 'row', alignItems: 'center', height: 33 },
  tRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.12)' },
  rowName: { flex: 1.25, fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: '#fff' },
  rowMid: { width: 70, textAlign: 'right', fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.heroMuted, marginRight: 10 },
  track: { flex: 1, height: 5, borderRadius: 3, backgroundColor: OC.heroFaint, overflow: 'hidden' },
  rowRight: { width: 52, textAlign: 'right', fontFamily: OF.display, fontSize: 12.5 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  footLeft: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.heroMuted },
  footRight: { fontFamily: OF.displayMedium, fontSize: 12, color: '#fff' },
  legendLabel: { fontFamily: OF.body, fontWeight: '600', fontSize: 10.5, color: OC.heroMuted },
  legendValue: { fontFamily: OF.display, fontSize: 15, marginTop: 1 },
  ticketRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  ticketTitle: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: '#fff' },
  ticketAssignee: { maxWidth: 70, fontFamily: OF.body, fontWeight: '600', fontSize: 11, color: OC.heroMuted },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 14 },
  tabs: { paddingHorizontal: H_PAD, gap: 8, paddingTop: 14, paddingBottom: 2 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: OR.pill, borderWidth: 1 },
  tabText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textMuted },
  tabTextOn: { color: '#fff', fontFamily: OF.display, fontWeight: '400' },
  viewAll: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 12, paddingRight: 8, height: 30, borderRadius: OR.pill, backgroundColor: 'rgba(255,255,255,0.14)' },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.07)' },
  emptyIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(110,231,183,0.16)', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: OF.display, fontSize: 13.5, color: '#fff' },
  emptySub: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.heroMuted, marginTop: 1 },
  emptyBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 30, borderRadius: OR.pill, backgroundColor: 'rgba(255,255,255,0.16)' },
  emptyBtnText: { fontFamily: OF.displayMedium, fontSize: 11.5, color: '#fff' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#CBD5DC' },
  dotOn: { width: 22, backgroundColor: OC.navy },
  caption: { textAlign: 'center', marginTop: 8, fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted },
  captionOn: { color: OC.text, fontFamily: OF.display },
  sk: { height: 10, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.10)' },
});
