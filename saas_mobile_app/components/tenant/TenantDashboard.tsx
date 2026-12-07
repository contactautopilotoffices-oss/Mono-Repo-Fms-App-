/**
 * Tenant / client home (owner 2026-12-07: "make new"), in the Ops card kit (components/ops theme).
 *
 * Content and rules follow web TenantDashboard (saas_one frontend/components/dashboard/TenantDashboard.tsx):
 *  - requests are every non-internal ticket of the property; open = not resolved/closed/pending_validation,
 *    closed = resolved/closed/pending_validation (web OverviewTab counts);
 *  - "Is it fixed?" = pending_validation tickets the user raised; the check itself happens on the existing
 *    ticket detail (validate route, tenant only);
 *  - meeting room credits = meeting_room_credits remaining / monthly hours (company or user);
 *  - visitors = today's visitors hosted by this user (same query as tenant/visitors).
 * Raise request = the existing TicketCreateModal (description only, AI picks the category).
 * Meeting rooms = the existing rooms screen.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl, StatusBar, Modal, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { formatDistanceToNowStrict } from 'date-fns';
import { Image } from 'expo-image';
import {
  Plus,
  Bell,
  Menu,
  ChevronRight,
  CalendarDays,
  Users,
  CheckCircle2,
  Wrench,
  CalendarClock,
  MessagesSquare,
  Sparkles,
  UserRound,
  Settings,
  LogOut,
  Ticket as TicketIcon,
  LayoutGrid,
  X,
  ShieldCheck,
} from 'lucide-react-native';
import { useAuth } from '@/hooks/useAuth';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { useSuperTenantProperties } from '@/hooks/tenant/useSuperTenantProperties';
import { serverApi } from '@/lib/serverApi';
import { getMeetingRoomCredits, getMeetingRoomBookings } from '@/services/meetingRoomService';
import { vmsService } from '@/services/vmsService';
import { TicketCreateModal } from '../tickets/TicketCreateModal';
import NotificationModal from '@/components/notifications/NotificationModal';
import SignOutModal from '@/components/ui/SignOutModal';
import { AutopilotLogo } from '@/components/ui/AutopilotLogo';
import Tap from '@/components/ui/Tap';
import { haptics } from '@/lib/haptics';
import { OCard, IconChip, OBar, FilterChip, SectionTitle, SkeletonBar, Badge } from '@/components/ops/primitives';
import { OC, OF, OR, OT, shadowCard } from '@/components/ops/theme';

interface TenantDashboardProps {
  propertyId: string;
  isSuperTenant?: boolean;
}

type HomeTicket = {
  id: string;
  ticket_number?: string | null;
  title?: string | null;
  status: string;
  priority?: string | null;
  created_at: string;
  raised_by?: string | null;
  assignee?: { full_name?: string | null } | null;
};

type HomeData = {
  open: number;
  closed: number;
  active: HomeTicket[];
  toCheck: HomeTicket[];
  credit: { remaining: number; monthly: number } | null;
  nextBooking: { when: string; room: string } | null;
  visitorsToday: number;
  visitorsWaiting: number;
};

const CLOSED_STATES = ['resolved', 'closed', 'pending_validation'];

const STATUS_LABEL: Record<string, string> = {
  open: 'Open',
  assigned: 'Assigned',
  in_progress: 'In progress',
  paused: 'Paused',
  waitlist: 'Waitlist',
  blocked: 'On hold',
  pending_validation: 'Check it',
  resolved: 'Resolved',
  closed: 'Closed',
};
const statusLabel = (s: string) => STATUS_LABEL[s] ?? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || 'U'
  );
}

function ago(iso: string) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return `${formatDistanceToNowStrict(d)} ago`;
}

function ymd(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function time12(hhmm?: string | null) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (isNaN(h)) return '';
  const ap = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${ap}`;
}

function hoursText(n: number) {
  const r = Math.round(n * 10) / 10;
  return `${r}h`;
}

async function loadHome(propertyId: string, userId: string, hostName: string): Promise<HomeData> {
  const base = [
    { op: 'eq' as const, column: 'property_id', value: propertyId },
    { op: 'eq' as const, column: 'internal', value: false },
  ];
  const ticketSelect = 'id, ticket_number, title, status, priority, created_at, raised_by, assignee:users!assigned_to(full_name)';
  const today = ymd(new Date());

  const [openRes, closedRes, activeRes, checkRes, creditRes, bookingRes, visitorRes] = await Promise.allSettled([
    serverApi.query<any>({
      table: 'tickets',
      action: 'select',
      select: 'id',
      selectOptions: { count: 'exact', head: true },
      filters: [...base, { op: 'not', column: 'status', operator: 'in', value: `(${CLOSED_STATES.join(',')})` }],
    }),
    serverApi.query<any>({
      table: 'tickets',
      action: 'select',
      select: 'id',
      selectOptions: { count: 'exact', head: true },
      filters: [...base, { op: 'in', column: 'status', values: CLOSED_STATES }],
    }),
    serverApi.query<HomeTicket[]>({
      table: 'tickets',
      action: 'select',
      select: ticketSelect,
      filters: [...base, { op: 'not', column: 'status', operator: 'in', value: `(${CLOSED_STATES.join(',')})` }],
      orders: [{ column: 'created_at', ascending: false }],
      limit: 3,
    }),
    serverApi.query<HomeTicket[]>({
      table: 'tickets',
      action: 'select',
      select: ticketSelect,
      filters: [...base, { op: 'eq', column: 'status', value: 'pending_validation' }, { op: 'eq', column: 'raised_by', value: userId }],
      orders: [{ column: 'created_at', ascending: false }],
      limit: 5,
    }),
    getMeetingRoomCredits(propertyId),
    getMeetingRoomBookings(propertyId),
    vmsService.fetchVisitors(propertyId, { dateFilter: 'today', hostId: userId, hostName: hostName || undefined }),
  ]);

  const val = <T,>(r: PromiseSettledResult<T>) => (r.status === 'fulfilled' ? r.value : null);

  const credit = val(creditRes)?.credit;
  const bookings = (val(bookingRes)?.bookings ?? [])
    .filter((b) => b.user_id === userId && !['cancelled', 'rejected'].includes(String(b.status)) && b.booking_date >= today)
    .sort((a, b) => `${a.booking_date} ${a.start_time}`.localeCompare(`${b.booking_date} ${b.start_time}`));
  const nb = bookings[0];
  let nextBooking: HomeData['nextBooking'] = null;
  if (nb) {
    const day = nb.booking_date === today ? 'Today' : new Date(`${nb.booking_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    nextBooking = { when: `${day} · ${time12(nb.start_time)}`, room: nb.meeting_room?.name || 'Meeting room' };
  }

  const v = val(visitorRes) as any;
  const visitors: any[] = v?.success ? v.data?.visitors ?? [] : [];

  return {
    open: Number(val(openRes)?.count ?? 0),
    closed: Number(val(closedRes)?.count ?? 0),
    active: (val(activeRes)?.data as HomeTicket[]) ?? [],
    toCheck: (val(checkRes)?.data as HomeTicket[]) ?? [],
    credit: credit ? { remaining: Number(credit.remaining_hours) || 0, monthly: Number(credit.monthly_hours) || 0 } : null,
    nextBooking,
    visitorsToday: visitors.length,
    visitorsWaiting: visitors.filter((x) => (x.approval_status || 'pending') === 'pending' && x.status !== 'checked_out').length,
  };
}

export default function TenantDashboard({ propertyId, isSuperTenant }: TenantDashboardProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, membership, signOut } = useAuth();

  const [selectedPropertyId, setSelectedPropertyId] = useState(propertyId);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);

  const { properties: superTenantProperties } = useSuperTenantProperties(isSuperTenant ? user?.id : undefined);

  const fullName: string = user?.user_metadata?.full_name || 'Member';
  const firstName = fullName.split(' ')[0];
  const avatarUrl: string | undefined = user?.user_metadata?.avatar_url || user?.user_metadata?.user_photo_url;
  const propertyName =
    membership?.properties?.find((p: any) => p.id === selectedPropertyId)?.name ||
    superTenantProperties?.find((p: any) => p.property_id === selectedPropertyId)?.name ||
    'Your workplace';

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['tenant_home', selectedPropertyId, user?.id],
    queryFn: () => loadHome(selectedPropertyId, user!.id, fullName),
    enabled: !!selectedPropertyId && !!user?.id,
    staleTime: 30_000,
  });
  const { refreshing, onRefresh } = usePullToRefresh(refetch);

  const go = (route: string) => router.push(`/property/${selectedPropertyId}/${route}` as any);
  const openTicket = (id: string) => router.push(`/property/${selectedPropertyId}/tickets/${id}` as any);

  const dateLine = useMemo(
    () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }),
    [],
  );

  const drawerItems = [
    { label: 'Home', route: 'tenant', icon: LayoutGrid },
    { label: 'Requests', route: 'tenant/requests', icon: TicketIcon },
    { label: 'Meeting rooms', route: 'rooms', icon: CalendarDays },
    // Web TenantDashboard "PPM Calendar" (<PPMCalendar readOnly />): read-only for tenant roles.
    { label: 'PPM calendar', route: 'ppm', icon: CalendarClock },
    { label: 'Visitors', route: 'tenant/visitors', icon: Users },
    { label: 'Community', route: 'tenant/communities', icon: MessagesSquare },
    { label: 'Cassandra AI', route: 'cassandra', icon: Sparkles },
    { label: 'Profile', route: 'profile', icon: UserRound },
    { label: 'Settings', route: 'settings', icon: Settings },
  ];

  const credit = data?.credit;
  const creditPct = credit && credit.monthly > 0 ? Math.max(0, Math.min(100, (credit.remaining / credit.monthly) * 100)) : 0;
  const loadingFirst = isLoading && !data;

  return (
    <View style={s.screen}>
      <StatusBar barStyle="dark-content" />
      <LinearGradient colors={[OC.bgTop, OC.bg]} style={[StyleSheet.absoluteFill, { height: 260 }]} />

      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 10 }]}>
        <Tap onPress={() => setShowDrawer(true)} style={s.roundBtn} accessibilityLabel="Open menu">
          <Menu size={20} color={OC.text} />
        </Tap>
        <View style={s.avatar}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={{ width: '100%', height: '100%', borderRadius: 20 }} contentFit="cover" cachePolicy="memory-disk" />
          ) : (
            <Text style={s.avatarText}>{initialsOf(fullName)}</Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.hey} numberOfLines={1}>
            Hey, {firstName}
          </Text>
          <Text style={s.sub} numberOfLines={1}>
            {propertyName}
          </Text>
        </View>
        <Tap onPress={() => setShowNotifications(true)} style={s.roundBtn} accessibilityLabel="Notifications">
          <Bell size={20} color={OC.text} />
          {(data?.toCheck.length ?? 0) + (data?.visitorsWaiting ?? 0) > 0 ? <View style={s.dot} /> : null}
        </Tap>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={OC.primaryDark} />}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 120 }}
      >
        {/* Super tenant: switch location (web super tenant picks a property). */}
        {isSuperTenant && superTenantProperties && superTenantProperties.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ paddingRight: 8 }}>
            {superTenantProperties.map((p: any) => (
              <FilterChip
                key={p.property_id}
                label={p.name}
                active={p.property_id === selectedPropertyId}
                onPress={() => {
                  haptics.select();
                  setSelectedPropertyId(p.property_id);
                }}
              />
            ))}
          </ScrollView>
        ) : null}

        <Text style={s.date}>{dateLine}</Text>

        {/* Hero: raise a request + the site's request numbers */}
        <LinearGradient colors={[OC.heroFrom, OC.heroTo]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
          <Text style={s.heroTitle}>Something not working?</Text>
          <Text style={s.heroSub}>Describe it in a line. We sort it and send the right team.</Text>
          <Tap
            onPress={() => {
              haptics.tap();
              setShowTicketModal(true);
            }}
            style={s.heroBtn}
            accessibilityRole="button"
            accessibilityLabel="Raise request"
          >
            <Plus size={18} color={OC.navy} strokeWidth={2.4} />
            <Text style={s.heroBtnText}>Raise request</Text>
          </Tap>
          <View style={s.heroStats}>
            <Tap style={s.heroStat} onPress={() => go('tenant/requests')} accessibilityLabel="Open requests">
              <Text style={s.heroNum}>{loadingFirst ? '–' : data?.open ?? 0}</Text>
              <Text style={s.heroLabel}>Open</Text>
            </Tap>
            <View style={s.heroDivider} />
            <Tap style={s.heroStat} onPress={() => go('tenant/requests')} accessibilityLabel="Closed requests">
              <Text style={s.heroNum}>{loadingFirst ? '–' : data?.closed ?? 0}</Text>
              <Text style={s.heroLabel}>Closed</Text>
            </Tap>
            <View style={s.heroDivider} />
            <View style={s.heroStat}>
              <Text style={[s.heroNum, (data?.toCheck.length ?? 0) > 0 && { color: OC.heroYellow }]}>
                {loadingFirst ? '–' : data?.toCheck.length ?? 0}
              </Text>
              <Text style={s.heroLabel}>To check</Text>
            </View>
          </View>
        </LinearGradient>

        {/* Needs you: fixed jobs waiting for the raiser's check, visitors waiting for approval */}
        {data && (data.toCheck.length > 0 || data.visitorsWaiting > 0) ? (
          <View style={{ marginTop: 18 }}>
            <SectionTitle title="Needs you" />
            {data.toCheck.map((t) => (
              <OCard key={t.id} onPress={() => openTicket(t.id)} style={[s.row, s.needCard]}>
                <IconChip icon={ShieldCheck} tint="purple" size={38} />
                <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    Is it fixed? {t.title || 'Your request'}
                  </Text>
                  <Text style={s.rowSub} numberOfLines={1}>
                    {t.assignee?.full_name ? `${t.assignee.full_name} finished the job · ` : ''}tap to confirm
                  </Text>
                </View>
                <ChevronRight size={18} color={OC.textSoft} />
              </OCard>
            ))}
            {data.visitorsWaiting > 0 ? (
              <OCard onPress={() => go('tenant/visitors')} style={[s.row, s.needCard]}>
                <IconChip icon={Users} tint="amber" size={38} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    {data.visitorsWaiting} visitor{data.visitorsWaiting === 1 ? '' : 's'} at the gate
                  </Text>
                  <Text style={s.rowSub}>Waiting for your approval</Text>
                </View>
                <ChevronRight size={18} color={OC.textSoft} />
              </OCard>
            ) : null}
          </View>
        ) : null}

        {/* Requests at this site (web Requests tab = all non-internal tickets of the property) */}
        <View style={{ marginTop: 18 }}>
          <SectionTitle title="Open requests" action="See all" onAction={() => go('tenant/requests')} />
          {loadingFirst ? (
            <OCard style={{ padding: 16, gap: 10 }}>
              <SkeletonBar width="70%" height={12} />
              <SkeletonBar width="45%" />
              <SkeletonBar width="85%" height={12} style={{ marginTop: 8 }} />
              <SkeletonBar width="40%" />
            </OCard>
          ) : data && data.active.length > 0 ? (
            <OCard style={{ paddingVertical: 4 }}>
              {data.active.map((t, i) => (
                <Tap key={t.id} onPress={() => openTicket(t.id)} style={[s.ticketRow, i > 0 && s.ticketRowLine]} accessibilityRole="button">
                  <IconChip icon={Wrench} tint={t.priority === 'critical' || t.priority === 'high' ? 'red' : 'slate'} size={36} />
                  <View style={{ flex: 1, marginLeft: 12, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>
                      {t.title || 'Request'}
                    </Text>
                    <Text style={s.rowSub} numberOfLines={1}>
                      {[t.ticket_number, ago(t.created_at), t.assignee?.full_name].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Badge label={statusLabel(t.status)} kind={t.status} style={{ marginLeft: 8 }} />
                </Tap>
              ))}
            </OCard>
          ) : (
            <OCard style={[s.row, { padding: 16 }]}>
              <IconChip icon={CheckCircle2} tint="green" size={38} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.rowTitle}>All clear</Text>
                <Text style={s.rowSub}>No open requests at this site.</Text>
              </View>
            </OCard>
          )}
        </View>

        {/* Meeting rooms + visitors */}
        <View style={s.tiles}>
          <OCard onPress={() => go('rooms')} style={s.tile}>
            <View style={s.tileHead}>
              <IconChip icon={CalendarDays} tint="blue" size={30} />
              <Text style={s.tileLabel}>ROOM CREDITS</Text>
            </View>
            {loadingFirst ? (
              <SkeletonBar width="60%" height={22} style={{ marginTop: 14 }} />
            ) : credit ? (
              <>
                <Text style={s.tileNum}>
                  {hoursText(credit.remaining)}
                  <Text style={s.tileUnit}> left</Text>
                </Text>
                <OBar value={creditPct} color={creditPct < 20 ? OC.warning : OC.primary} style={{ marginTop: 8 }} />
                <Text style={s.tileSub} numberOfLines={2}>
                  {data?.nextBooking ? `Next: ${data.nextBooking.when}` : `of ${hoursText(credit.monthly)} this month`}
                </Text>
              </>
            ) : (
              <>
                <Text style={[s.tileNum, { fontSize: 18 }]}>No credits</Text>
                <Text style={s.tileSub} numberOfLines={2}>
                  {data?.nextBooking ? `Next: ${data.nextBooking.when}` : 'Ask your admin to allot hours'}
                </Text>
              </>
            )}
            <Text style={s.tileAction}>Book a room</Text>
          </OCard>

          <OCard onPress={() => go('tenant/visitors')} style={s.tile}>
            <View style={s.tileHead}>
              <IconChip icon={Users} tint="green" size={30} />
              <Text style={s.tileLabel}>VISITORS TODAY</Text>
            </View>
            {loadingFirst ? (
              <SkeletonBar width="40%" height={22} style={{ marginTop: 14 }} />
            ) : (
              <>
                <Text style={s.tileNum}>{data?.visitorsToday ?? 0}</Text>
                <Text style={s.tileSub} numberOfLines={2}>
                  {data && data.visitorsWaiting > 0
                    ? `${data.visitorsWaiting} waiting for you`
                    : data && data.visitorsToday > 0
                      ? 'All approved'
                      : 'No one for you yet'}
                </Text>
              </>
            )}
            <Text style={s.tileAction}>View visitors</Text>
          </OCard>
        </View>

        {/* More for the tenant (web sidebar items) */}
        <View style={{ marginTop: 18 }}>
          <SectionTitle title="More" />
          <OCard style={{ paddingVertical: 4 }}>
            {[
              { label: 'PPM calendar', sub: 'Planned maintenance at your site', icon: CalendarClock, tint: 'orange' as const, route: 'ppm' },
              { label: 'Community', sub: 'Groups and notices', icon: MessagesSquare, tint: 'purple' as const, route: 'tenant/communities' },
              { label: 'Ask Cassandra', sub: 'AI help for your workplace', icon: Sparkles, tint: 'blue' as const, route: 'cassandra' },
            ].map((m, i) => (
              <Tap
                key={m.label}
                onPress={() => (m.route === 'cassandra' ? router.push(`/cassandra?propertyId=${selectedPropertyId}` as any) : go(m.route))}
                style={[s.ticketRow, i > 0 && s.ticketRowLine]}
                accessibilityRole="button"
              >
                <IconChip icon={m.icon} tint={m.tint} size={36} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.rowTitle}>{m.label}</Text>
                  <Text style={s.rowSub}>{m.sub}</Text>
                </View>
                <ChevronRight size={18} color={OC.textSoft} />
              </Tap>
            ))}
          </OCard>
        </View>
      </ScrollView>

      {/* Existing flows */}
      <TicketCreateModal
        isOpen={showTicketModal}
        onClose={() => setShowTicketModal(false)}
        propertyId={selectedPropertyId}
        organizationId={membership?.org_id ?? ''}
        role="tenant"
        onSuccess={() => {
          setShowTicketModal(false);
          refetch();
        }}
      />
      <NotificationModal visible={showNotifications} onClose={() => setShowNotifications(false)} propertyId={selectedPropertyId} role="tenant" />
      <SignOutModal visible={showSignOut} onClose={() => setShowSignOut(false)} onSignOut={signOut} />

      {/* Menu */}
      <Modal visible={showDrawer} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setShowDrawer(false)}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={[s.drawer, { paddingTop: insets.top + 14 }]}>
            <View style={s.drawerHead}>
              <AutopilotLogo size={46} variant="dark" />
              <Tap onPress={() => setShowDrawer(false)} style={s.roundBtnSm} accessibilityLabel="Close menu">
                <X size={18} color={OC.text} />
              </Tap>
            </View>
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {drawerItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Tap
                    key={item.label}
                    style={s.drawerItem}
                    onPress={() => {
                      setShowDrawer(false);
                      if (item.route === 'cassandra') router.push(`/cassandra?propertyId=${selectedPropertyId}` as any);
                      else if (item.route !== 'tenant') go(item.route);
                    }}
                  >
                    <Icon size={19} color={OC.textMuted} />
                    <Text style={s.drawerLabel}>{item.label}</Text>
                  </Tap>
                );
              })}
            </ScrollView>
            <Tap
              style={[s.drawerItem, { marginBottom: Math.max(insets.bottom, 16) }]}
              onPress={() => {
                setShowDrawer(false);
                setShowSignOut(true);
              }}
            >
              <LogOut size={19} color={OC.errorText} />
              <Text style={[s.drawerLabel, { color: OC.errorText }]}>Sign out</Text>
            </Tap>
          </View>
          <Pressable style={s.backdrop} onPress={() => setShowDrawer(false)} accessibilityLabel="Close menu" />
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: OC.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 12 },
  roundBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: OC.card, alignItems: 'center', justifyContent: 'center', ...shadowCard },
  roundBtnSm: { width: 36, height: 36, borderRadius: 18, backgroundColor: OC.bg, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 9, right: 10, width: 8, height: 8, borderRadius: 4, backgroundColor: OC.error, borderWidth: 1.5, borderColor: '#fff' },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#DCE6EA', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: OF.display, fontSize: 14, color: OC.navy },
  hey: { fontFamily: OF.display, fontSize: 17, color: OC.text },
  sub: { fontFamily: OF.body, fontSize: 12, color: OC.textMuted, marginTop: 1 },
  date: { fontFamily: OF.body, fontSize: 12, color: OC.textSoft, marginBottom: 8, marginLeft: 2 },

  hero: { borderRadius: OR.xl, padding: 18, ...shadowCard },
  heroTitle: { fontFamily: OF.display, fontSize: 20, lineHeight: 26, color: '#fff' },
  heroSub: { fontFamily: OF.body, fontSize: 13, lineHeight: 18, color: OC.heroMuted, marginTop: 4 },
  heroBtn: { marginTop: 14, height: 48, borderRadius: OR.pill, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  heroBtnText: { fontFamily: OF.display, fontSize: 15, color: OC.navy },
  heroStats: { flexDirection: 'row', alignItems: 'center', marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: OC.heroFaint },
  heroStat: { flex: 1, alignItems: 'center' },
  heroNum: { fontFamily: OF.display, fontSize: 22, lineHeight: 28, color: '#fff' },
  heroLabel: { fontFamily: OF.body, fontSize: 12, color: OC.heroMuted, marginTop: 1 },
  heroDivider: { width: 1, height: 30, backgroundColor: OC.heroFaint },

  row: { flexDirection: 'row', alignItems: 'center' },
  needCard: { padding: 14, marginBottom: 10 },
  rowTitle: { ...OT.cardTitle, fontSize: 14, color: OC.text },
  rowSub: { ...OT.meta, color: OC.textMuted, marginTop: 2 },
  ticketRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  ticketRowLine: { borderTopWidth: 1, borderTopColor: OC.hairline },

  tiles: { flexDirection: 'row', gap: 12, marginTop: 18 },
  tile: { flex: 1, padding: 14 },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileLabel: { fontFamily: OF.display, fontSize: 10, letterSpacing: 0.8, color: OC.textMuted, flexShrink: 1 },
  tileNum: { fontFamily: OF.display, fontSize: 26, lineHeight: 32, color: OC.text, marginTop: 12 },
  tileUnit: { fontFamily: OF.body, fontSize: 13, color: OC.textMuted },
  tileSub: { ...OT.meta, color: OC.textMuted, marginTop: 6, minHeight: 30 },
  tileAction: { fontFamily: OF.display, fontSize: 13, color: OC.primaryDark, marginTop: 8 },

  drawer: { width: '78%', maxWidth: 320, backgroundColor: OC.card, paddingHorizontal: 16 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 },
  drawerItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 6, borderRadius: OR.md },
  drawerLabel: { fontFamily: OF.body, fontSize: 15, color: OC.text },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)' },
});
