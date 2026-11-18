/**
 * Tickets, Properties and More tabs of the Ops shell, in the Figma design system.
 * The Figma frames for these (02_08 More, 02_09 Tickets by property) could not be read in full
 * (Figma MCP plan limit), so they reuse the hero's data and the 00_04 list/card patterns.
 */
import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  ChevronRight, Ticket, Building2, LayoutGrid, BarChart3, Users, Footprints, CalendarDays, Flame, Zap, Droplets,
  UtensilsCrossed, Boxes, ShoppingCart, CheckCheck, ClipboardList, HardDrive, CalendarClock, GitBranch, Wallet,
  ListTodo, Mic, ShieldCheck, Settings, UserRound, LogOut,
} from 'lucide-react-native';
import { useAuth } from '@/hooks/useAuth';
import { OC, OF, heroRateColor } from './theme';
import { OCard, IconChip, OBar, EmptyState } from './primitives';
import { OPS_NAV_HEIGHT } from './OpsBottomNav';
import type { OpsProperty, TicketsSummary } from './types';
import type { TintName } from './theme';

function Page({ title, sub, children, onRefresh, refreshing }: { title: string; sub?: string; children: React.ReactNode; onRefresh?: () => void; refreshing?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: OC.bg }}>
      <LinearGradient colors={[OC.bgTop, OC.bg]} style={StyleSheet.absoluteFill} />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + 18, paddingHorizontal: 20, paddingBottom: insets.bottom + OPS_NAV_HEIGHT + 40 }}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={OC.primary} /> : undefined}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.pageTitle}>{title}</Text>
        {sub ? <Text style={s.pageSub}>{sub}</Text> : null}
        <View style={{ marginTop: 18, gap: 10 }}>{children}</View>
      </ScrollView>
    </View>
  );
}

/** Tickets tab: totals + one row per property; tap opens that property's tickets. */
export function OpsTicketsTab({ tickets, properties, onRefresh, refreshing }: { tickets: TicketsSummary; properties: OpsProperty[]; onRefresh: () => void; refreshing: boolean }) {
  const router = useRouter();
  const byId = new Map(tickets.byProperty.map((t) => [t.propertyId, t]));
  return (
    <Page title="Tickets by property" sub={`${tickets.raised} raised today · ${tickets.open} open · ${tickets.critical} critical`} onRefresh={onRefresh} refreshing={refreshing}>
      {properties.length === 0 ? <EmptyState icon={Ticket} title="No properties yet" /> : null}
      {properties.map((p) => {
        const t = byId.get(p.id);
        const rate = t?.resolvedPct ?? 0;
        return (
          <OCard key={p.id} onPress={() => router.push(`/property/${p.id}/tickets` as any)} style={s.row}>
            <View style={s.initials}>
              <Text style={s.initialsText}>{p.initials}</Text>
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={s.rowTitle} numberOfLines={1}>{p.name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                <OBar value={t ? rate : 0} color={rate >= 85 ? OC.success : rate >= 70 ? OC.primary : rate >= 60 ? OC.warning : OC.error} height={5} style={{ width: 70 }} />
                <Text style={s.rowSub}>{t ? `${rate}% resolved · ${t.open} open` : 'No tickets today'}</Text>
              </View>
            </View>
            {t && t.critical > 0 ? (
              <View style={s.crit}><Text style={s.critText}>{t.critical} critical</Text></View>
            ) : null}
            <ChevronRight size={18} color={OC.textSoft} />
          </OCard>
        );
      })}
    </Page>
  );
}

/** Properties tab: each property with its ticket health; tap opens the property dashboard. */
export function OpsPropertiesTab({ tickets, properties, onRefresh, refreshing }: { tickets: TicketsSummary; properties: OpsProperty[]; onRefresh: () => void; refreshing: boolean }) {
  const router = useRouter();
  const byId = new Map(tickets.byProperty.map((t) => [t.propertyId, t]));
  return (
    <Page title="Properties" sub={`${properties.length} in your portfolio`} onRefresh={onRefresh} refreshing={refreshing}>
      {properties.length === 0 ? <EmptyState icon={Building2} title="No properties yet" sub="Properties you manage will show here." /> : null}
      {properties.map((p) => {
        const t = byId.get(p.id);
        const rate = t?.resolvedPct ?? 0;
        return (
          <OCard key={p.id} onPress={() => router.push(`/property/${p.id}/dashboard` as any)} style={[s.row, { paddingVertical: 16 }]}>
            <IconChip icon={Building2} tint="slate" size={42} radius={13} />
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={s.rowTitle} numberOfLines={1}>{p.name}</Text>
              <Text style={[s.rowSub, { marginLeft: 0, marginTop: 3 }]}>{p.code ? `${p.code} · ` : ''}{t ? `${t.raised} tickets today · ${t.open} open` : 'No tickets today'}</Text>
            </View>
            {t ? <Text style={[s.rate, { color: heroRateColor(rate) === OC.heroWhiteBar ? OC.primaryDark : rate >= 85 ? OC.successText : rate >= 60 ? OC.warningText : OC.errorText }]}>{rate}%</Text> : null}
            <ChevronRight size={18} color={OC.textSoft} />
          </OCard>
        );
      })}
    </Page>
  );
}

type MoreItem = { label: string; route: string; Icon: any; tint: TintName };

/** More tab: every module the org admin drawer offers (GlobalNavigationDrawer, PROPERTY ADMIN set), as a grid. */
export function OpsMoreTab({ propertyId, isOrgSuperAdmin }: { propertyId?: string; isOrgSuperAdmin: boolean }) {
  const router = useRouter();
  const { signOut } = useAuth();
  const sections: { title: string; items: MoreItem[] }[] = [
    {
      title: 'Operations',
      items: [
        { label: 'Dashboard', route: 'dashboard', Icon: LayoutGrid, tint: 'slate' },
        { label: 'Requests', route: 'tickets', Icon: Ticket, tint: 'slate' },
        { label: 'Checklists', route: 'checklist', Icon: ClipboardList, tint: 'green' },
        { label: 'PPM', route: 'ppm', Icon: CalendarClock, tint: 'orange' },
        { label: 'Asset Register', route: 'assets', Icon: HardDrive, tint: 'slate' },
        { label: 'Escalation', route: 'escalation', Icon: GitBranch, tint: 'red' },
      ],
    },
    {
      title: 'Utilities',
      items: [
        { label: 'Electricity', route: 'electricity', Icon: Zap, tint: 'amber' },
        { label: 'Diesel & DG', route: 'diesel', Icon: Flame, tint: 'orange' },
        { label: 'Water', route: 'water', Icon: Droplets, tint: 'blue' },
      ],
    },
    {
      title: 'Purchases & money',
      items: [
        { label: 'Procurement', route: 'procurement', Icon: ShoppingCart, tint: 'purple' },
        ...(isOrgSuperAdmin ? [{ label: 'PO Approvals', route: '/po-approvals', Icon: CheckCheck, tint: 'green' as TintName }] : []),
        { label: 'Petty Cash', route: '/petty-cash', Icon: Wallet, tint: 'slate' },
        { label: 'Stock', route: 'stock', Icon: Boxes, tint: 'amber' },
      ],
    },
    {
      title: 'People & spaces',
      items: [
        { label: 'User Directory', route: 'users', Icon: Users, tint: 'green' },
        { label: 'Visitors', route: 'visitors', Icon: Footprints, tint: 'blue' },
        { label: 'Meeting Rooms', route: 'rooms', Icon: CalendarDays, tint: 'red' },
        { label: 'Cafeteria', route: 'cafeteria', Icon: UtensilsCrossed, tint: 'orange' },
        { label: 'Task Manager', route: '/tasks', Icon: ListTodo, tint: 'green' },
        { label: 'Meetings', route: '/meetings', Icon: Mic, tint: 'purple' },
        { label: 'HR & Grievance', route: '/hr', Icon: ShieldCheck, tint: 'slate' },
        { label: 'Reports', route: 'reports', Icon: BarChart3, tint: 'blue' },
      ],
    },
    {
      title: 'System',
      items: [
        { label: 'Settings', route: 'settings', Icon: Settings, tint: 'slate' },
        { label: 'Profile', route: 'profile', Icon: UserRound, tint: 'slate' },
      ],
    },
  ];

  const open = (route: string) => {
    if (route.startsWith('/')) return router.push(route as any);
    if (propertyId) router.push(`/property/${propertyId}/${route}` as any);
  };

  return (
    <Page title="More" sub="All modules">
      {sections.map((sec) => (
        <View key={sec.title} style={{ marginBottom: 8 }}>
          <Text style={s.secTitle}>{sec.title}</Text>
          <View style={s.grid}>
            {sec.items.map((it) => (
              <Pressable key={it.label} onPress={() => open(it.route)} style={({ pressed }) => [s.tile, pressed && { opacity: 0.8 }]} accessibilityLabel={it.label}>
                <IconChip icon={it.Icon} tint={it.tint} size={40} radius={12} />
                <Text style={s.tileText} numberOfLines={2}>{it.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      <OCard onPress={() => signOut()} style={[s.row, { marginTop: 4 }]}>
        <IconChip icon={LogOut} tint="red" size={36} />
        <Text style={[s.rowTitle, { marginLeft: 12, flex: 1, color: OC.errorText }]}>Sign out</Text>
      </OCard>
    </Page>
  );
}

const s = StyleSheet.create({
  pageTitle: { fontFamily: OF.display, fontSize: 21, color: OC.text },
  pageSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textMuted, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', padding: 14 },
  rowTitle: { fontFamily: OF.display, fontSize: 14, color: OC.text },
  rowSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 11.5, color: OC.textMuted, marginLeft: 8 },
  initials: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#8FA6AC', alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: OF.display, fontSize: 12.5, color: '#fff' },
  crit: { backgroundColor: '#FEF2F2', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, marginRight: 6 },
  critText: { fontFamily: OF.display, fontSize: 10.5, color: OC.errorText },
  rate: { fontFamily: OF.display, fontSize: 15, marginRight: 6 },
  secTitle: { fontFamily: OF.display, fontSize: 14, color: OC.text, marginBottom: 10, marginTop: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', backgroundColor: '#fff', borderRadius: 18, paddingVertical: 14, paddingHorizontal: 8, alignItems: 'center', minHeight: 96 },
  tileText: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.text, textAlign: 'center', marginTop: 8 },
});
