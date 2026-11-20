/**
 * Figma 03 Meeting rooms · 02 "Room pick time" and 03 "Sheet Confirm booking".
 * Web rules (saas_one frontend/components/meeting-rooms/TenantRoomBooking.tsx + RoomCard.tsx, POST /api/meeting-room-bookings):
 *  - next 14 days; ONE admin-defined slot per booking (owner 2026-11-20: no multi-slot, no custom time);
 *    a partly booked slot books its largest free ≥30 min segment; past slots on today are disabled;
 *  - confirm: Company (optional) only when the server says canViewAll (admin books for a client; credits come from
 *    that company), guest email (optional), notes/comment (optional);
 *  - credits: the route deducts the booked hours and refuses when credits are short (message shown as is).
 */
import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, Modal, StatusBar, ActivityIndicator, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Check, ChevronDown } from 'lucide-react-native';
import {
  createMeetingRoomBooking,
  getMeetingRoomBookingsByDate,
  getCompaniesWithCreditsApi,
  MeetingRoom,
  MeetingRoomCredit,
  MeetingRoomSlot,
} from '@/services/meetingRoomService';
import { useServerQuery } from '@/hooks/useServerQuery';
import { toast } from '@/lib/toast';
import * as haptics from '@/lib/haptics';
import { AppToast } from '@/components/ui/AppToast';
import { OpsSheet } from '@/components/ops/Sheets';
import { EmptyState } from '@/components/ops/primitives';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { CalendarClock } from 'lucide-react-native';
import { RoomArt } from './RoomArt';
import { slotAvailability, formatLocalDate, time12, hoursBetween, hoursLabel, cleanBookingError, toMins, SlotState } from './slotRules';

export const availabilityKey = (propertyId: string, dateStr: string) => ['meeting-rooms', propertyId, 'availability', dateStr] as const;

const amenityLabel = (a: string) => a.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()).replace('Tv', 'TV');

export function RoomDetail({
  room,
  visible,
  onClose,
  propertyId,
  slots,
  credit,
  canViewAll,
  todayLabel,
  onBooked,
}: {
  room: MeetingRoom | null;
  visible: boolean;
  onClose: () => void;
  propertyId: string;
  slots: MeetingRoomSlot[];
  credit?: MeetingRoomCredit | null;
  canViewAll?: boolean;
  todayLabel: string;
  onBooked?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => new Date(Date.now() + i * 86400000)), []);
  const [dayIndex, setDayIndex] = useState(0);
  const [pick, setPick] = useState<{ slotId: string; start: string; end: string; partial: boolean } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [companyId, setCompanyId] = useState('');
  const [companyOpen, setCompanyOpen] = useState(false);
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState('');

  const date = days[dayIndex];
  const dateStr = formatLocalDate(date);
  const isToday = dayIndex === 0;
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();

  // Same cache entry as the list, so booked slots never show free.
  const avail = useServerQuery(
    availabilityKey(propertyId, dateStr),
    async () => {
      const res = await getMeetingRoomBookingsByDate(propertyId, dateStr);
      if (res.error) throw new Error(res.error);
      return { bookings: res.bookings ?? [] };
    },
    { enabled: visible && !!propertyId && !!room, staleTime: 30 * 1000 },
  );
  const roomBookings = useMemo(() => ((avail.data as any)?.bookings ?? []).filter((b: any) => b.meeting_room_id === room?.id), [avail.data, room?.id]);

  const companiesQ = useServerQuery(
    ['meeting-rooms', 'companies', propertyId],
    async () => {
      const res = await getCompaniesWithCreditsApi(propertyId);
      if (res.error) throw new Error(res.error);
      return (res.companies ?? []).map((c: any) => ({ id: String(c.id), name: String(c.name ?? 'Company') }));
    },
    { enabled: visible && !!canViewAll && !!propertyId, staleTime: 5 * 60 * 1000 },
  );
  const companies = (companiesQ.data as { id: string; name: string }[] | undefined) ?? [];

  const states = useMemo(() => slots.map((sl) => [sl, slotAvailability(sl, roomBookings, isToday, nowMins)] as [MeetingRoomSlot, SlotState]), [slots, roomBookings, isToday, nowMins]);

  const resetForm = () => {
    setPick(null);
    setCompanyId('');
    setCompanyOpen(false);
    setGuestEmail('');
    setNotes('');
    setError('');
  };
  const close = () => {
    if (booking) return;
    setConfirmOpen(false);
    resetForm();
    setDayIndex(0);
    onClose();
  };

  const hours = pick ? hoursBetween(pick.start, pick.end) : 0;
  const dayWord = isToday ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  const range = pick ? `${time12(pick.start, false)} to ${time12(pick.end)}` : '';

  const book = async () => {
    if (!room || !pick || booking) return;
    setBooking(true);
    setError('');
    try {
      const res = await createMeetingRoomBooking({
        meetingRoomId: room.id,
        propertyId,
        date: dateStr,
        startTime: pick.start,
        endTime: pick.end,
        comment: notes.trim() || undefined,
        attendeeEmail: guestEmail.trim() || undefined,
        companyId: canViewAll && companyId ? companyId : undefined,
      });
      if (res.error) {
        setError(cleanBookingError(res.error));
        return;
      }
      haptics.success();
      await queryClient.invalidateQueries({ queryKey: availabilityKey(propertyId, dateStr) });
      onBooked?.();
      toast.success('Booking confirmed', `${room.name}, ${dayWord}, ${range}`);
      setConfirmOpen(false);
      resetForm();
      setDayIndex(0);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Could not book this room.');
    } finally {
      setBooking(false);
    }
  };

  if (!room) return null;
  const amenities = (room.amenities ?? []).map(amenityLabel);
  const meta = [`${room.capacity} seats`, room.location || null, amenities.length ? amenities.slice(0, 3).join(', ') : null].filter(Boolean).join(' · ');
  const companyName = companies.find((c) => c.id === companyId)?.name;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={{ flex: 1, backgroundColor: OC.bg }}>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }} showsVerticalScrollIndicator={false}>
          <View style={st.hero}>
            <RoomArt photoUrl={room.photo_url} style={StyleSheet.absoluteFill} chairs />
            <LinearGradient colors={['rgba(0,0,0,0.25)', 'rgba(0,0,0,0)', 'rgba(16,24,32,0.82)']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
            <View style={{ paddingTop: insets.top + 10 }}>
              <Pressable onPress={close} style={st.glass} accessibilityRole="button" accessibilityLabel="Back">
                <ChevronLeft size={22} color="#fff" />
              </Pressable>
            </View>
            <View style={{ flex: 1 }} />
            <View style={st.chip}>
              <Text style={st.chipText}>{todayLabel}</Text>
            </View>
            <Text style={st.title} numberOfLines={2}>
              {room.name}
            </Text>
            <Text style={st.meta} numberOfLines={2}>
              {meta}
            </Text>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 14, gap: 8 }}>
            {days.map((d, i) => {
              const on = i === dayIndex;
              return (
                <Pressable
                  key={i}
                  onPress={() => {
                    if (!on) haptics.select();
                    setDayIndex(i);
                    setPick(null);
                  }}
                  style={[st.day, on && st.dayOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[st.dayText, on && { color: '#fff' }]}>
                    {i === 0 ? 'Today' : d.toLocaleDateString('en-US', { weekday: 'short' })} {d.getDate()}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={{ paddingHorizontal: 20 }}>
            <Text style={st.section}>PICK A TIME</Text>
            {slots.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No time slots yet" sub="Your property admin sets the bookable slots." />
            ) : avail.isLoading && !avail.data ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator color={OC.primary} />
              </View>
            ) : (
              <View style={st.grid}>
                {states.map(([sl, a]) => {
                  const disabled = a.type === 'BOOKED' || a.type === 'PAST';
                  const on = pick?.slotId === sl.id;
                  const partial = a.type === 'PARTIAL';
                  return (
                    <Pressable
                      key={sl.id}
                      disabled={disabled}
                      onPress={() => {
                        if (a.type !== 'AVAILABLE' && a.type !== 'PARTIAL') return;
                        haptics.select();
                        setPick(on ? null : { slotId: sl.id, start: a.start, end: a.end, partial });
                      }}
                      style={[st.slot, disabled && st.slotOff, on && st.slotOn]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on, disabled }}
                      accessibilityLabel={`${time12(sl.start_time)} to ${time12(sl.end_time)}${disabled ? ', unavailable' : partial ? ', partly free' : ''}`}
                    >
                      <Text style={[st.slotTime, disabled && st.slotTimeOff, on && { color: '#fff' }]}>{time12(sl.start_time, false)}</Text>
                      <Text style={[st.slotAmPm, disabled && st.slotTimeOff, on && { color: 'rgba(255,255,255,0.75)' }]}>
                        {partial ? 'partly free' : toMins(sl.start_time) >= 720 ? 'PM' : 'AM'}
                      </Text>
                      {partial && !on ? <View style={st.partialDot} /> : null}
                    </Pressable>
                  );
                })}
              </View>
            )}
            {pick?.partial ? (
              <Text style={st.hint}>Only {time12(pick.start, false)} to {time12(pick.end)} is free in this slot. That is what will be booked.</Text>
            ) : null}
            {credit ? (
              <Text style={st.hint}>
                {hoursLabel(Number(credit.remaining_hours) || 0)} of credits left. Booking uses one credit hour per hour.
              </Text>
            ) : null}
          </View>
        </ScrollView>

        <View style={[st.bar, { paddingBottom: insets.bottom + 12 }]}>
          <Pressable
            onPress={() => {
              setError('');
              setConfirmOpen(true);
            }}
            disabled={!pick}
            style={[st.barBtn, !pick && { opacity: 0.45 }]}
            accessibilityRole="button"
          >
            <Text style={st.barText} numberOfLines={1}>
              {pick ? `Book ${range}${credit ? ` · ${hoursLabel(hours)} credit` : ''}` : 'Pick a time'}
            </Text>
          </Pressable>
        </View>

        <OpsSheet visible={confirmOpen} onClose={() => !booking && setConfirmOpen(false)} title="Confirm booking" maxHeight="88%">
          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
            <Text style={st.sheetSub}>
              {room.name} · {dayWord} · {range}
            </Text>
            <View style={st.form}>
              {canViewAll && companies.length > 0 ? (
                <View style={st.field}>
                  <Text style={st.fieldLabel}>Company (optional)</Text>
                  <Pressable onPress={() => setCompanyOpen((o) => !o)} style={st.companyBtn} accessibilityRole="button">
                    <Text style={[st.fieldValue, { flex: 1 }]} numberOfLines={1}>
                      {companyName ? `${companyName} · credits used from here` : 'Internal / staff booking'}
                    </Text>
                    <ChevronDown size={18} color={OC.textMuted} />
                  </Pressable>
                  {companyOpen ? (
                    <ScrollView style={{ maxHeight: 200, marginTop: 6 }} nestedScrollEnabled>
                      {[{ id: '', name: 'Internal / staff booking (no company)' }, ...companies].map((c) => (
                        <Pressable
                          key={c.id || 'none'}
                          onPress={() => {
                            setCompanyId(c.id);
                            setCompanyOpen(false);
                          }}
                          style={st.companyRow}
                        >
                          <Text style={[st.companyText, c.id === companyId && { fontFamily: OF.display }]} numberOfLines={1}>
                            {c.name}
                          </Text>
                          {c.id === companyId ? <Check size={16} color={OC.text} /> : null}
                        </Pressable>
                      ))}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}
              <View style={st.field}>
                <Text style={st.fieldLabel}>Guest email (optional)</Text>
                <TextInput
                  value={guestEmail}
                  onChangeText={setGuestEmail}
                  placeholder="Notify a guest"
                  placeholderTextColor={OC.textSoft}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={st.input}
                />
              </View>
              <View style={[st.field, { borderBottomWidth: 0 }]}>
                <Text style={st.fieldLabel}>Notes (optional)</Text>
                <TextInput value={notes} onChangeText={setNotes} placeholder="Agenda, setup needs" placeholderTextColor={OC.textSoft} multiline maxLength={200} style={st.input} />
              </View>
            </View>
            {error ? <Text style={st.error}>{error}</Text> : null}
            <Pressable onPress={book} disabled={booking} style={[st.barBtn, { marginTop: 16 }, booking && { opacity: 0.7 }]} accessibilityRole="button">
              {booking ? <ActivityIndicator color="#fff" /> : <Text style={st.barText}>Book room</Text>}
            </Pressable>
          </ScrollView>
        </OpsSheet>
      </View>
      <AppToast />
    </Modal>
  );
}

const st = StyleSheet.create({
  hero: { height: 330, paddingHorizontal: 20, paddingBottom: 20, overflow: 'hidden', backgroundColor: '#2B3742' },
  glass: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  chip: { alignSelf: 'flex-start', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, marginBottom: 10 },
  chipText: { fontFamily: OF.display, fontSize: 13, color: OC.text },
  title: { fontFamily: OF.display, fontSize: 30, lineHeight: 36, color: '#fff' },
  meta: { fontFamily: OF.body, fontWeight: '600', fontSize: 14, color: 'rgba(255,255,255,0.82)', marginTop: 4 },
  day: { height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: OC.border, justifyContent: 'center' },
  dayOn: { backgroundColor: OC.navy, borderColor: OC.navy },
  dayText: { fontFamily: OF.display, fontSize: 14, color: OC.text },
  section: { fontFamily: OF.display, fontSize: 12.5, letterSpacing: 1.4, color: OC.textSoft, marginBottom: 12, marginLeft: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { width: '23.5%', height: 58, borderRadius: 16, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadowCard },
  slotOff: { backgroundColor: '#EEF1F3', shadowOpacity: 0, elevation: 0 },
  slotOn: { backgroundColor: OC.navy },
  slotTime: { fontFamily: OF.display, fontSize: 16, color: OC.text },
  slotTimeOff: { color: '#B6C2CC', textDecorationLine: 'line-through' },
  slotAmPm: { fontFamily: OF.body, fontWeight: '600', fontSize: 10.5, color: OC.textSoft, marginTop: 1 },
  partialDot: { position: 'absolute', top: 8, right: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: OC.warning },
  hint: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.textMuted, marginTop: 14, marginHorizontal: 4 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: OC.hairline },
  barBtn: { height: 56, borderRadius: 18, backgroundColor: OC.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  barText: { fontFamily: OF.display, fontSize: 16, color: '#fff' },
  sheetSub: { fontFamily: OF.body, fontWeight: '600', fontSize: 13.5, color: OC.textMuted, marginTop: -8, marginBottom: 14 },
  form: { backgroundColor: '#F4F7F8', borderRadius: 22, paddingHorizontal: 16 },
  field: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: OC.border },
  fieldLabel: { fontFamily: OF.bodyRegular, fontSize: 12.5, color: OC.textMuted, marginBottom: 4 },
  fieldValue: { fontFamily: OF.displayMedium, fontSize: 16, color: OC.text },
  input: { fontFamily: OF.displayMedium, fontSize: 16, color: OC.text, paddingVertical: 2 },
  companyBtn: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  companyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 8 },
  companyText: { flex: 1, fontFamily: OF.body, fontWeight: '600', fontSize: 14.5, color: OC.text },
  error: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.errorText, marginTop: 12 },
});
