// @ts-nocheck
import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  Alert,
  StyleSheet,
  RefreshControl,
  BackHandler,
  ScrollView,
  ActivityIndicator,
  Modal,
  Pressable,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import SkeletonLoader from '@/components/ui/SkeletonLoader';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGlobalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/hooks/useAuth';
import { useTheme } from '@/context';
import { readableTone } from '@/components/tenant/tenantGlass';
import { Colors } from '@/constants/Colors';
import SafeBlurView from '@/components/ui/SafeBlurView';
import { toast } from '@/lib/toast';
import * as haptics from '@/lib/haptics';
import IconButton from '@/components/ui/IconButton';
import PageTransition from '@/components/ui/PageTransition';
import { AppToast } from '@/components/ui/AppToast';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import {
  getMeetingRooms,
  getMeetingRoomBookings,
  getMeetingRoomCredits,
  createMeetingRoomBooking,
  cancelMeetingRoomBookingApi,
  getRefillRequestsApi,
  createRefillRequestApi,
  getBookablePropertiesApi,
  deleteMeetingRoomApi,
  isCreditFreeBookingRole,
  MeetingRoom,
  MeetingRoomBooking,
  MeetingRoomCredit,
  RefillRequest,
  BookableProperty,
} from '@/services/meetingRoomService';
import AdminBookingList from '@/components/meeting-rooms/AdminBookingList';
import AdminRevenueCard from '@/components/meeting-rooms/AdminRevenueCard';
import { mmkvAsyncStorage } from '@/utils/storage';
import { useMeetingRoomStore } from '@/stores/meetingRoomStore';
import {
  ChevronLeft,
  Settings2,
  Users,
  MapPin,
  CalendarDays,
  Armchair,
  CreditCard,
  Plus,
  Trash2,
  Building2,
  ChevronRight,
  DoorOpen,
  Zap,
  AlertTriangle,
  Pencil,
  Search,
  X,
} from 'lucide-react-native';
import {
  BottomSheetModal,
  BottomSheetScrollView,
  BottomSheetBackdrop,
  type BottomSheetBackdropProps,
} from '@gorhom/bottom-sheet';
import { format, addDays } from 'date-fns';
import { useServerQuery } from '@/hooks/useServerQuery';
import { queryKeys } from '@/utils/queryKeys';
import { RoomBookingTab } from '@/components/tenant/tabs/RoomBookingTab';

// ─── Types ────────────────────────────────────────────────────────────────────

const LAST_BOOKING_PROPERTY_KEY = 'book_room_last_property';

/** Booking times are IST wall-clock values; same PAST rule as web TenantRoomBooking/AdminBookingList. */
function isBookingPast(bookingDate: string, startTime: string): boolean {
  if (!bookingDate || !startTime) return false;
  const [y, m, d] = String(bookingDate).split('T')[0].split('-').map(Number);
  const [h, min] = String(startTime).split(':').map(Number);
  const utc = Date.UTC(y, m - 1, d, h - 5, min - 30);
  return !isNaN(utc) && utc <= Date.now();
}

const REFILL_STATUS_COLORS: Record<string, string> = {
  pending: '#F59E0B',
  approved: '#10B981',
  rejected: '#F43F5E',
};

// ─── Constants ────────────────────────────────────────────────────────────────

const TIME_SLOTS = [
  { label: '09:00 AM', start: '09:00', end: '10:00' },
  { label: '10:00 AM', start: '10:00', end: '11:00' },
  { label: '11:00 AM', start: '11:00', end: '12:00' },
  { label: '12:00 PM', start: '12:00', end: '13:00' },
  { label: '01:00 PM', start: '13:00', end: '14:00' },
  { label: '02:00 PM', start: '14:00', end: '15:00' },
  { label: '03:00 PM', start: '15:00', end: '16:00' },
  { label: '04:00 PM', start: '16:00', end: '17:00' },
  { label: '05:00 PM', start: '17:00', end: '18:00' },
  { label: '06:00 PM', start: '18:00', end: '19:00' },
  { label: '07:00 PM', start: '19:00', end: '20:00' },
];

// ─── Amenity helpers ──────────────────────────────────────────────────────────

function getAmenityIcon(amenity: string): string {
  const map: Record<string, string> = {
    tv: '📺',
    video_conference: '🎥',
    wifi: '📶',
    coffee: '☕',
    parking: '🅿️',
    air_conditioning: '❄️',
    wheelchair_access: '♿',
    phone: '📞',
  };
  return map[amenity.toLowerCase()] || '✨';
}

function formatAmenityLabel(amenity: string): string {
  return amenity.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

function formatRemainingHours(hours: number): string {
  const num = typeof hours === 'string' ? parseFloat(hours) : hours;
  const h = Math.floor(num);
  const m = Math.round((num - h) * 60);
  
  if (h === 0) return `${m} minute${m !== 1 ? 's' : ''}`;
  if (m === 0) return `${h} hour${h !== 1 ? 's' : ''}`;
  return `${h} hour${h !== 1 ? 's' : ''} ${m} minute${m !== 1 ? 's' : ''}`;
}

// ─── Room Detail Bottom Sheet ─────────────────────────────────────────────────

// Gorhom sheets: dimmed backdrop (tap to close) and Android back closes the sheet
const renderSheetBackdrop = (props: BottomSheetBackdropProps) => (
  <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} pressBehavior="close" opacity={0.5} />
);

function useSheetBackHandler(ref: React.RefObject<BottomSheetModal | null>) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      ref.current?.dismiss();
      return true;
    });
    return () => sub.remove();
  }, [open, ref]);
  return {
    onChange: (index: number) => setOpen(index >= 0),
    onDismiss: () => setOpen(false),
  };
}

function RoomDetailSheet({
  room,
  credit,
  isAdmin,
  bottomSheetRef,
  onBook,
  onEdit,
  onDeactivate,
  deactivating,
  onDismiss,
}: {
  room: MeetingRoom | null;
  credit: MeetingRoomCredit | null;
  isAdmin: boolean;
  bottomSheetRef: React.RefObject<BottomSheetModal | null>;
  onBook: (success: boolean, msg?: string) => void;
  /** Admin manage mode (web AdminRoomManager): Edit / Deactivate instead of booking. */
  onEdit?: (room: MeetingRoom) => void;
  onDeactivate?: (room: MeetingRoom) => void;
  deactivating?: boolean;
  onDismiss?: () => void;
}) {
  const manageMode = isAdmin && !!onEdit;
  const snapPoints = useMemo(() => ['65%', '85%'], []);
  const { theme } = useTheme();
  const colors = Colors[theme];
  const isDark = theme === 'dark';
  const chipBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)';
  const sheetBack = useSheetBackHandler(bottomSheetRef);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [selectedSlot, setSelectedSlot] = useState<(typeof TIME_SLOTS)[0] | null>(null);
  const [bookingLoading, setBookingLoading] = useState(false);
  const bookingRef = useRef(false);

  useEffect(() => {
    setSelectedDate(new Date());
    setSelectedSlot(null);
  }, [room?.id]);

  const dateOptions = useMemo(() => {
    const dates = [];
    for (let i = 0; i < 7; i++) {
      dates.push(addDays(new Date(), i));
    }
    return dates;
  }, []);

  async function handleBook(overrideSlot?: typeof TIME_SLOTS[0]) {
    const targetSlot = overrideSlot?.start ? overrideSlot : selectedSlot;
    if (!room || !targetSlot || bookingRef.current) return;
    bookingRef.current = true;
    setBookingLoading(true);
    try {
      const response = await createMeetingRoomBooking({
        meetingRoomId: room.id,
        propertyId: room.property_id,
        date: format(selectedDate, 'yyyy-MM-dd'),
        startTime: targetSlot.start,
        endTime: targetSlot.end,
      });
      if (response.error) throw new Error(response.error);
      setSelectedSlot(null);
      bottomSheetRef.current?.dismiss();
      onBook(true, `Room booked for ${targetSlot.label}`);
    } catch (err: any) {
      onBook(false, err.message || 'Could not book this room.');
    } finally {
      bookingRef.current = false;
      setBookingLoading(false);
    }
  }

  if (!room) return null;

  return (
    <BottomSheetModal
      ref={bottomSheetRef}
      snapPoints={snapPoints}
      backdropComponent={renderSheetBackdrop}
      onChange={sheetBack.onChange}
      onDismiss={() => {
        sheetBack.onDismiss();
        onDismiss?.();
      }}
      backgroundStyle={{ backgroundColor: colors.card }}
      handleIndicatorStyle={{ backgroundColor: colors.textTertiary }}
    >
      <BottomSheetScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {/* Room Info */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontFamily: 'Poppins-Bold', color: colors.text }}>{room.name}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <MapPin size={14} color={colors.textSecondary} />
              <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-Medium', fontSize: 14 }}>{room.location || 'General Area'}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <Users size={14} color={colors.textSecondary} />
              <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-Medium', fontSize: 14 }}>{room.capacity} people</Text>
            </View>
            {room.size ? (
              <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-Medium', fontSize: 14, marginTop: 4 }}>{room.size} sqft</Text>
            ) : null}
          </View>
          {manageMode && (
            <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, backgroundColor: room.status === 'inactive' ? 'rgba(148,163,184,0.18)' : 'rgba(16,185,129,0.15)' }}>
              <Text style={{ fontSize: 11, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', color: room.status === 'inactive' ? colors.textSecondary : readableTone('#10B981', isDark) }}>
                {room.status === 'inactive' ? 'Inactive' : 'Active'}
              </Text>
            </View>
          )}
        </View>

        {/* Admin actions (web AdminRoomManager: edit via RoomFormModal, deactivate) */}
        {manageMode && (
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
            <TouchableOpacity
              onPress={() => onEdit?.(room)}
              accessibilityRole="button"
              accessibilityLabel="Edit room"
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: '#708F96' }}
            >
              <Pencil size={16} color="#708F96" />
              <Text style={{ color: readableTone('#708F96', isDark), fontFamily: 'Poppins-Bold', fontSize: 15 }}>Edit</Text>
            </TouchableOpacity>
            {room.status !== 'inactive' && onDeactivate && (
              <TouchableOpacity
                onPress={() => onDeactivate(room)}
                disabled={deactivating}
                accessibilityRole="button"
                accessibilityLabel="Deactivate room"
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: 'rgba(239,68,68,0.12)', opacity: deactivating ? 0.6 : 1 }}
              >
                {deactivating ? <ActivityIndicator color="#EF4444" /> : <Trash2 size={16} color="#EF4444" />}
                <Text style={{ color: readableTone('#EF4444', isDark), fontFamily: 'Poppins-Bold', fontSize: 15 }}>Deactivate</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Amenities */}
        {room.amenities && room.amenities.length > 0 && (
          <View style={{ marginBottom: 16 }}>
            <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-SemiBold', fontSize: 13, marginBottom: 8 }}>AMENITIES</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {room.amenities.map((a) => (
                <View key={a} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: chipBg, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}>
                  <Text>{getAmenityIcon(a)}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 12, fontFamily: 'Urbanist-SemiBold' }}>{formatAmenityLabel(a)}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Credits (non-admin) */}
        {!isAdmin && credit && (
          <View style={{ backgroundColor: 'rgba(255,159,10,0.1)', borderRadius: 12, padding: 12, marginBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <CreditCard size={18} color="#FF9F0A" />
            <Text style={{ color: readableTone('#FF9F0A', isDark), fontFamily: 'Urbanist-SemiBold', fontSize: 14 }}>
              {formatRemainingHours(credit.remaining_hours)} remaining · resets {format(new Date(credit.next_reset_at), 'MMM d')}
            </Text>
          </View>
        )}

        {!manageMode && (
        <>
        {/* Date Selection */}
        <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-SemiBold', fontSize: 13, marginBottom: 8 }}>SELECT DATE</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
          {dateOptions.map((d) => {
            const isSelected = format(d, 'yyyy-MM-dd') === format(selectedDate, 'yyyy-MM-dd');
            return (
              <TouchableOpacity
                key={d.toISOString()}
                onPress={() => setSelectedDate(d)}
                style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, marginRight: 8, backgroundColor: isSelected ? '#4F6E75' : chipBg }}
              >
                <Text style={{ color: isSelected ? '#FFFFFF' : colors.text, fontFamily: 'Urbanist-SemiBold', fontSize: 13 }}>{format(d, 'EEE')}</Text>
                <Text style={{ color: isSelected ? '#FFFFFF' : colors.text, fontFamily: 'Poppins-Bold', fontSize: 16 }}>{format(d, 'd')}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Time Slots */}
        <Text style={{ color: colors.textSecondary, fontFamily: 'Urbanist-SemiBold', fontSize: 13, marginBottom: 8 }}>SELECT TIME</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TIME_SLOTS.map((slot) => {
            const isSelected = selectedSlot?.start === slot.start;
            return (
              <TouchableOpacity
                key={slot.start}
                onPress={() => setSelectedSlot(isSelected ? null : slot)}
                style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: isSelected ? '#10B981' : chipBg, borderWidth: 1, borderColor: isSelected ? '#10B981' : colors.border }}
              >
                <Text style={{ color: isSelected ? '#FFFFFF' : colors.text, fontFamily: 'Urbanist-SemiBold', fontSize: 13 }}>{slot.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Book Button */}
        <TouchableOpacity
          onPress={handleBook}
          disabled={!selectedSlot || bookingLoading}
          style={{ backgroundColor: selectedSlot ? '#10B981' : '#4B5563', borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 20 }}
        >
          {bookingLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={{ color: '#FFFFFF', fontFamily: 'Poppins-Bold', fontSize: 16 }}>
              {selectedSlot ? `Book ${selectedSlot.label}` : 'Select a time slot'}
            </Text>
          )}
        </TouchableOpacity>
        </>
        )}
      </BottomSheetScrollView>
    </BottomSheetModal>
  );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function RoomsScreen() {
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const router = useRouter();
  const { theme } = useTheme();
  const colors = Colors[theme];
  const isDark = theme === 'dark';
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();
  const { membership, user } = useAuth();

  const { setRooms, setBookings, setCredit, setHasLoadedInitialData } = useMeetingRoomStore();
  const [isAdmin, setIsAdmin] = useState(false);
  // Admin "Manage" tab (web AdminRoomManager): tap a room -> detail sheet -> Edit / Deactivate.
  const [selectedRoom, setSelectedRoom] = useState<MeetingRoom | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const deactivatingRef = useRef(false);
  const [activeTab, setActiveTab] = useState<'rooms' | 'manage' | 'bookings' | 'refills' | 'all-bookings' | 'revenue'>('rooms');
  // My Bookings search (web TenantRoomBooking bookingSearchQuery)
  const [bookingSearch, setBookingSearch] = useState('');

  const roomSheetRef = useRef<BottomSheetModal>(null);

  // ── HR / CRM cross-property booking (web /[orgId]/book-room) ──
  // Only for credit-free org roles; the server confirms the role (403 for everyone else).
  const [bookable, setBookable] = useState<BookableProperty[] | null>(null);
  const [bookingPropertyId, setBookingPropertyId] = useState('');
  const creditFree = bookable !== null;

  useEffect(() => {
    const orgId = membership?.org_id;
    if (!orgId || !isCreditFreeBookingRole(membership?.org_role)) {
      setBookable(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const res = await getBookablePropertiesApi(orgId);
      if (cancelled || res.forbidden || res.error) return;
      const list = res.properties ?? [];
      let last = '';
      try {
        last = (await mmkvAsyncStorage.getItem(LAST_BOOKING_PROPERTY_KEY)) || '';
      } catch {
        // storage unavailable
      }
      if (cancelled) return;
      setBookable(list);
      if (last && list.some((p) => p.id === last)) setBookingPropertyId(last);
      else if (propertyId && list.some((p) => p.id === propertyId)) setBookingPropertyId(propertyId);
      else if (list.length === 1) setBookingPropertyId(list[0].id);
      else setBookingPropertyId('');
    })();
    return () => {
      cancelled = true;
    };
  }, [membership?.org_id, membership?.org_role, propertyId]);

  const selectBookingProperty = (id: string) => {
    setBookingPropertyId(id);
    setActiveTab('rooms');
    (id ? mmkvAsyncStorage.setItem(LAST_BOOKING_PROPERTY_KEY, id) : mmkvAsyncStorage.removeItem(LAST_BOOKING_PROPERTY_KEY)).catch(() => {});
  };

  // The property whose rooms are shown and booked: the route's property, or the HR/CRM user's pick.
  const activePropertyId = creditFree ? bookingPropertyId : propertyId;
  const bookingProperty = creditFree ? bookable?.find((p) => p.id === bookingPropertyId) : undefined;
  const activePropertyRole = String(membership?.properties?.find((p: any) => p.id === activePropertyId)?.role || '').toLowerCase();

  // Room/credit management buttons: same property/org roles as web's credit admins
  // (property_admin, staff, org_admin; org_super_admin and org_admin inherited from the org).
  // The server re-checks every write. Who sees all bookings is decided by the server (canViewAll).
  useEffect(() => {
    if (!membership || !activePropertyId) return;
    setIsAdmin(['property_admin', 'staff', 'org_admin', 'org_super_admin'].includes(activePropertyRole));
  }, [membership, activePropertyId, activePropertyRole]);

  const fetchData = useCallback(async () => {
    const empty = { rooms: [] as MeetingRoom[], bookings: [] as MeetingRoomBooking[], credit: null as MeetingRoomCredit | null, canViewAll: false };
    const propertyId = activePropertyId;
    if (!propertyId) return empty;
    try {
      // Bookings come from the route, which returns every booking only to property_admin,
      // ops_super_admin, org_super_admin and master admins (web bookingVisibility) and own bookings to everyone else.
      const [roomsRes, bookingsRes, creditsRes] = await Promise.all([
        getMeetingRooms(propertyId),
        getMeetingRoomBookings(propertyId),
        isAdmin || creditFree ? Promise.resolve({ credit: null }) : getMeetingRoomCredits(propertyId),
      ]);
      const rooms = roomsRes.rooms || [];
      const bookings = bookingsRes.bookings || [];
      const credit = !isAdmin && !creditFree && creditsRes.credit !== undefined ? creditsRes.credit : null;
      setRooms(rooms);
      setBookings(bookings);
      setCredit(credit);
      setHasLoadedInitialData(true);
      return { rooms, bookings, credit, canViewAll: !!bookingsRes.canViewAll };
    } catch (e) {
      console.error('[Rooms] fetch error:', e);
      return empty;
    }
  }, [activePropertyId, isAdmin, creditFree, setRooms, setBookings, setCredit, setHasLoadedInitialData]);

  const { data, isLoading, isFetching, refetch } = useServerQuery(
    queryKeys.property.rooms(activePropertyId || propertyId),
    fetchData,
    { staleTime: 1000 * 30, refetchOnMount: true }
  );

  const rooms = data?.rooms ?? [];
  const credit = data?.credit ?? null;
  const canViewAll = !!data?.canViewAll;

  useEffect(() => {
    if (!canViewAll && activeTab === 'all-bookings') setActiveTab('bookings');
  }, [canViewAll, activeTab]);

  useEffect(() => {
    if (!isAdmin && activeTab === 'manage') setActiveTab('rooms');
  }, [isAdmin, activeTab]);

  // Coming back from add-room / edit: reload rooms (those screens don't touch this query).
  const skipFirstFocusRef = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (skipFirstFocusRef.current) {
        skipFirstFocusRef.current = false;
        return;
      }
      refetch();
    }, [refetch])
  );

  // The sheet renders only once a room is set, so present it after that render.
  useEffect(() => {
    if (!selectedRoom) return;
    const id = requestAnimationFrame(() => roomSheetRef.current?.present());
    return () => cancelAnimationFrame(id);
  }, [selectedRoom?.id]);

  const openRoom = (room: MeetingRoom) => {
    haptics.tap();
    if (selectedRoom?.id === room.id) roomSheetRef.current?.present();
    else setSelectedRoom(room);
  };

  const handleEditRoom = (room: MeetingRoom) => {
    roomSheetRef.current?.dismiss();
    router.push(`/property/${propertyId}/rooms/${room.id}/edit` as never);
  };

  // Web AdminRoomManager handleDelete: confirm, then DELETE /api/meeting-rooms/:id (soft: status inactive).
  const handleDeactivateRoom = (room: MeetingRoom) => {
    Alert.alert('Deactivate room', `Deactivate "${room.name}"? It will no longer be bookable.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Deactivate',
        style: 'destructive',
        onPress: async () => {
          if (deactivatingRef.current) return;
          deactivatingRef.current = true;
          setDeactivating(true);
          try {
            const res = await deleteMeetingRoomApi(room.id);
            if (res.error) throw new Error(res.error);
            toast.success('Room deactivated');
            roomSheetRef.current?.dismiss();
            refetch();
          } catch (err: any) {
            toast.fromError(err, "Couldn't deactivate the room.");
          } finally {
            deactivatingRef.current = false;
            setDeactivating(false);
          }
        },
      },
    ]);
  };

  // ── Refill requests (web TenantRoomBooking): tenants ask for more hours and see their requests ──
  const showRefills = !isAdmin && !creditFree;
  const [myRequests, setMyRequests] = useState<RefillRequest[]>([]);
  const [isLoadingRequests, setIsLoadingRequests] = useState(false);
  const [refillOpen, setRefillOpen] = useState(false);
  const [refillReason, setRefillReason] = useState('');
  const [refillSending, setRefillSending] = useState(false);
  const [refillSent, setRefillSent] = useState(false);
  const [refillError, setRefillError] = useState('');

  const fetchMyRequests = useCallback(async () => {
    if (!activePropertyId) return;
    setIsLoadingRequests(true);
    try {
      const res = await getRefillRequestsApi(activePropertyId);
      setMyRequests(res.requests ?? []);
    } catch (e) {
      console.error('[Rooms] refill requests error:', e);
    } finally {
      setIsLoadingRequests(false);
    }
  }, [activePropertyId]);

  useEffect(() => {
    if (activeTab === 'refills') fetchMyRequests();
  }, [activeTab, fetchMyRequests]);

  useEffect(() => {
    if (!showRefills && activeTab === 'refills') setActiveTab('rooms');
  }, [showRefills, activeTab]);

  const openRefill = () => {
    setRefillError('');
    setRefillSent(false);
    setRefillOpen(true);
  };

  async function handleRefillRequest() {
    if (!activePropertyId) return;
    if (refillSending) return;
    setRefillSending(true);
    setRefillError('');
    let res: Awaited<ReturnType<typeof createRefillRequestApi>>;
    try {
      res = await createRefillRequestApi(activePropertyId, refillReason);
    } catch (e: any) {
      res = { error: e?.message || 'Failed to send request' } as any;
    } finally {
      setRefillSending(false);
    }
    if (res.error) {
      setRefillError(res.error || 'Failed to send request');
      return;
    }
    setRefillSent(true);
    if (activeTab === 'refills') fetchMyRequests();
    setTimeout(() => {
      setRefillOpen(false);
      setRefillSent(false);
      setRefillReason('');
    }, 2000);
  }

  // Spinner only for a user pull, not for background refetches
  const { refreshing: bookingsRefreshing, onRefresh: onBookingsRefresh } = usePullToRefresh(refetch);

  const switchTab = (tab: typeof activeTab) => {
    if (tab !== activeTab) haptics.select();
    setActiveTab(tab);
  };

  const displayedBookings = useMemo(() => {
    const list = data?.bookings ?? [];
    if (activeTab === 'all-bookings' && canViewAll) return list;
    const mine = list.filter((b) => b.user_id === user?.id);
    const q = bookingSearch.trim().toLowerCase();
    if (!q) return mine;
    return mine.filter((b) =>
      [b.meeting_room?.name, b.meeting_room?.location, b.booking_date, b.start_time, b.end_time, b.status, b.attendee_email, b.comment, b.title]
        .some((v) => v != null && String(v).toLowerCase().includes(q))
    );
  }, [data?.bookings, activeTab, user?.id, canViewAll, bookingSearch]);

  async function handleCancelBooking(bookingId: string) {
    try {
      const res = await cancelMeetingRoomBookingApi(bookingId);
      if (res.error) throw new Error(res.error);
      toast.success('Booking cancelled');
      refetch();
    } catch (err: any) {
      toast.fromError(err, "Couldn't cancel the booking.");
    }
  }

  function handleBook(success: boolean, msg?: string) {
    if (success) {
      toast.success(msg || 'Booked!');
      refetch();
    } else {
      toast.error(msg || "Couldn't book this room.");
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <SafeBlurView intensity={80} tint={isDark ? 'dark' : 'light'} style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <View style={styles.headerTop}>
          <IconButton accessibilityLabel="Back" onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft size={24} color={colors.text} />
          </IconButton>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.headerTitle}>Meeting Rooms</Text>
            <Text style={styles.headerSubtitle}>
              {creditFree && !activePropertyId
                ? 'Choose a property'
                : activeTab === 'rooms' || activeTab === 'manage'
                ? `${rooms.length} room${rooms.length !== 1 ? 's' : ''}${activeTab === 'rooms' ? ' available' : ''}`
                : activeTab === 'refills'
                ? `${myRequests.length} refill request${myRequests.length !== 1 ? 's' : ''}`
                : `${displayedBookings.length} booking${displayedBookings.length !== 1 ? 's' : ''}`}
            </Text>
          </View>
          {isAdmin ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton accessibilityLabel="Add room" style={styles.adminBtn} onPress={() => router.push(`/property/${propertyId}/rooms/add-room`)}>
                <Plus size={20} color="#708F96" />
              </IconButton>
              <IconButton accessibilityLabel="Credits and settings" style={styles.adminBtn} onPress={() => router.push(`/property/${propertyId}/rooms/admin-credits`)}>
                <Settings2 size={20} color="#708F96" />
              </IconButton>
            </View>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
      </SafeBlurView>

      {/* HR / CRM: which property is being booked (web book-room page) */}
      {creditFree && bookingProperty && (
        <View style={styles.creditBanner}>
          <View style={styles.propertyBar}>
            <Building2 size={16} color="#708F96" />
            <Text style={styles.propertyBarText} numberOfLines={1}>{bookingProperty.name}</Text>
            {(bookable?.length ?? 0) > 1 && (
              <TouchableOpacity style={styles.changePropertyBtn} onPress={() => selectBookingProperty('')}>
                <ChevronLeft size={14} color={colors.textSecondary} />
                <Text style={styles.changePropertyText}>Change property</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={[styles.cardMetaText, { marginTop: 6, marginLeft: 2 }]}>Pick a room and a time slot. No credits needed.</Text>
        </View>
      )}

      {/* Credit Banner (non-admin, not HR/CRM): web colours, plus Request Refill below half the quota */}
      {!isAdmin && !creditFree && credit && (() => {
        const remaining = Number(credit.remaining_hours);
        const monthly = Number(credit.monthly_hours);
        const tone = remaining <= 0 ? '#F43F5E' : remaining < monthly * 0.25 ? '#F59E0B' : '#10B981';
        return (
          <View style={styles.creditBanner}>
            <SafeBlurView intensity={60} tint={isDark ? 'dark' : 'light'} style={[styles.creditBannerInner, { borderColor: `${tone}55` }]}>
              <LinearGradient colors={[`${tone}22`, `${tone}0A`]} style={StyleSheet.absoluteFill} />
              {remaining <= 0 ? <AlertTriangle size={18} color={tone} /> : <Zap size={18} color={tone} />}
              <Text style={[styles.creditBannerText, { flex: 1 }]}>
                {remaining <= 0 ? (
                  'No meeting credits remaining'
                ) : (
                  <>
                    Monthly Quota: <Text style={{ fontFamily: 'Poppins-Bold' }}>{credit.monthly_hours}h</Text> · <Text style={[styles.creditBannerHighlight, { color: readableTone(tone, isDark) }]}>{formatRemainingHours(credit.remaining_hours)}</Text> remaining
                  </>
                )}
              </Text>
              {remaining < monthly * 0.5 && (
                <TouchableOpacity style={[styles.refillBtn, { borderColor: `${tone}66` }]} onPress={openRefill}>
                  <Text style={[styles.refillBtnText, { color: readableTone(tone, isDark) }]}>Request Refill</Text>
                </TouchableOpacity>
              )}
            </SafeBlurView>
          </View>
        );
      })()}

      {/* Tabs (hidden while an HR/CRM user is still choosing a property) */}
      {!(creditFree && !activePropertyId) && (
      <View style={styles.tabBar}>
        <TouchableOpacity style={[styles.tab, activeTab === 'rooms' && styles.tabActive]} onPress={() => switchTab('rooms')}>
          <Text style={[styles.tabText, activeTab === 'rooms' && styles.tabTextActive]}>Rooms</Text>
        </TouchableOpacity>
        {isAdmin && (
          <TouchableOpacity style={[styles.tab, activeTab === 'manage' && styles.tabActive]} onPress={() => switchTab('manage')}>
            <Text style={[styles.tabText, activeTab === 'manage' && styles.tabTextActive]}>Manage</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={[styles.tab, activeTab === 'bookings' && styles.tabActive]} onPress={() => switchTab('bookings')}>
          <Text style={[styles.tabText, activeTab === 'bookings' && styles.tabTextActive]}>My Bookings</Text>
        </TouchableOpacity>
        {showRefills && (
          <TouchableOpacity style={[styles.tab, activeTab === 'refills' && styles.tabActive]} onPress={() => switchTab('refills')}>
            <Text style={[styles.tabText, activeTab === 'refills' && styles.tabTextActive]}>Refills</Text>
          </TouchableOpacity>
        )}
        {canViewAll && (
          <TouchableOpacity style={[styles.tab, activeTab === 'all-bookings' && styles.tabActive]} onPress={() => switchTab('all-bookings')}>
            <Text style={[styles.tabText, activeTab === 'all-bookings' && styles.tabTextActive]}>All</Text>
          </TouchableOpacity>
        )}
        {(isAdmin || canViewAll) && (
          <TouchableOpacity style={[styles.tab, activeTab === 'revenue' && styles.tabActive]} onPress={() => switchTab('revenue')}>
            <Text style={[styles.tabText, activeTab === 'revenue' && styles.tabTextActive]}>Revenue</Text>
          </TouchableOpacity>
        )}
      </View>
      )}

      {/* Content */}
      <PageTransition key={creditFree && !activePropertyId ? 'pick-property' : activeTab}>
      {creditFree && !activePropertyId ? (
        <FlatList
          data={bookable ?? []}
          keyExtractor={(p) => p.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, 12) + 160 }]}
          renderItem={({ item: p }) => (
            <TouchableOpacity style={styles.propertyCard} activeOpacity={0.8} onPress={() => selectBookingProperty(p.id)}>
              <View style={styles.propertyIcon}>
                <Building2 size={20} color="#708F96" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardName} numberOfLines={1}>{p.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  <DoorOpen size={12} color={colors.textSecondary} />
                  <Text style={styles.cardMetaText}>{p.room_count} meeting room{p.room_count === 1 ? '' : 's'}</Text>
                </View>
              </View>
              <ChevronRight size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
          ListHeaderComponent={<Text style={[styles.cardMetaText, { marginBottom: 12 }]}>Choose a property to see its meeting rooms.</Text>}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Building2 size={48} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>No properties with meeting rooms yet.</Text>
            </View>
          }
        />
      ) : isLoading && activeTab !== 'rooms' && activeTab !== 'refills' ? (
        <View style={{ flex: 1, padding: 16 }}>
          <SkeletonLoader type="list" count={4} />
        </View>
      ) : activeTab === 'rooms' ? (
        <View style={{ flex: 1, paddingTop: 8 }}>
          <RoomBookingTab key={activePropertyId} propertyId={activePropertyId} userId={user?.id || ''} onRefresh={refetch} />
        </View>
      ) : activeTab === 'manage' && isAdmin ? (
        <FlatList
          data={rooms}
          keyExtractor={(r) => r.id}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, 12) + 160 }]}
          refreshControl={<RefreshControl refreshing={bookingsRefreshing} onRefresh={onBookingsRefresh} tintColor={colors.primary} />}
          ListHeaderComponent={<Text style={[styles.cardMetaText, { marginBottom: 12 }]}>Tap a room to edit or deactivate it.</Text>}
          renderItem={({ item: room }) => (
            <TouchableOpacity
              style={[styles.propertyCard, room.status === 'inactive' && { opacity: 0.6 }]}
              activeOpacity={0.8}
              onPress={() => openRoom(room)}
              accessibilityRole="button"
              accessibilityLabel={`Manage ${room.name}`}
            >
              <View style={styles.propertyIcon}>
                <DoorOpen size={20} color="#708F96" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardName} numberOfLines={1}>{room.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  <MapPin size={12} color={colors.textSecondary} />
                  <Text style={styles.cardMetaText} numberOfLines={1}>{room.location || 'General Area'} · {room.capacity} people</Text>
                </View>
              </View>
              {room.status === 'inactive' ? (
                <View style={[styles.amenityChip, { margin: 0 }]}>
                  <Text style={styles.amenityText}>INACTIVE</Text>
                </View>
              ) : null}
              <ChevronRight size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <DoorOpen size={48} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>No meeting rooms yet</Text>
              <Text style={styles.emptySubtitle}>Add one with the + button.</Text>
            </View>
          }
        />
      ) : activeTab === 'all-bookings' && canViewAll ? (
        <AdminBookingList
          propertyId={activePropertyId}
          rooms={rooms}
          bookings={data?.bookings ?? []}
          currentUserId={user?.id}
          propertyRole={activePropertyRole}
          isMasterAdmin={!!membership?.is_master_admin}
          refreshing={isFetching && !isLoading}
          onChanged={refetch}
        />
      ) : activeTab === 'revenue' ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, 12) + 160 }]}>
          <AdminRevenueCard propertyId={activePropertyId} />
        </ScrollView>
      ) : activeTab === 'refills' ? (
        <FlatList
          data={myRequests}
          keyExtractor={(r) => r.id}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, 12) + 160 }]}
          refreshing={isLoadingRequests}
          onRefresh={fetchMyRequests}
          ListHeaderComponent={
            credit && Number(credit.remaining_hours) < Number(credit.monthly_hours) * 0.5 ? (
              <TouchableOpacity style={styles.newRefillBtn} onPress={openRefill}>
                <Zap size={14} color="#FFFFFF" />
                <Text style={styles.newRefillText}>Request Credit Refill</Text>
              </TouchableOpacity>
            ) : null
          }
          renderItem={({ item: req }) => {
            const tone = REFILL_STATUS_COLORS[req.status] || '#94A3B8';
            return (
              <SafeBlurView intensity={40} style={styles.bookingCard} tint={isDark ? 'dark' : 'light'}>
                <View style={styles.cardContent}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardMetaText}>
                        {new Date(req.created_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                      </Text>
                      {req.reason ? <Text style={[styles.cardMetaText, { color: colors.text, marginTop: 4, fontStyle: 'italic' }]}>"{req.reason}"</Text> : null}
                    </View>
                    <View style={[styles.amenityChip, { backgroundColor: `${tone}26`, borderColor: `${tone}4D`, margin: 0 }]}>
                      <Text style={[styles.amenityText, { color: readableTone(tone, isDark), textTransform: 'uppercase' }]}>{req.status}</Text>
                    </View>
                  </View>
                  {req.admin_note ? <Text style={[styles.cardMetaText, { marginTop: 6 }]}>Admin: "{req.admin_note}"</Text> : null}
                  {req.reviewed_at ? (
                    <Text style={[styles.cardMetaText, { marginTop: 4, fontSize: 10 }]}>
                      Reviewed {new Date(req.reviewed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </Text>
                  ) : null}
                </View>
              </SafeBlurView>
            );
          }}
          ListEmptyComponent={
            isLoadingRequests ? null : (
              <View style={styles.emptyState}>
                <Zap size={48} color={colors.textTertiary} />
                <Text style={styles.emptyTitle}>No refill requests yet</Text>
                <Text style={styles.emptySubtitle}>Requests you raise will appear here</Text>
              </View>
            )
          }
        />
      ) : (
        <FlatList
          data={displayedBookings}
          keyExtractor={(item) => item.id}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom, 12) + 160 }]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={bookingsRefreshing} onRefresh={onBookingsRefresh} tintColor={colors.primary} />}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <View style={styles.searchBox}>
              <Search size={16} color={colors.textSecondary} />
              <TextInput
                value={bookingSearch}
                onChangeText={setBookingSearch}
                placeholder="Search by room, date or status"
                placeholderTextColor={colors.textTertiary}
                style={styles.searchInput}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Search bookings"
              />
              {bookingSearch ? (
                <TouchableOpacity onPress={() => setBookingSearch('')} hitSlop={8} accessibilityLabel="Clear search">
                  <X size={16} color={colors.textSecondary} />
                </TouchableOpacity>
              ) : null}
            </View>
          }
          renderItem={({ item }) => (
            <SafeBlurView intensity={40} style={styles.bookingCard} tint={isDark ? 'dark' : 'light'}>
              <LinearGradient
                colors={isDark ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.15)'] : ['rgba(255,255,255,0.85)', 'rgba(255,255,255,0.65)', 'rgba(241,245,249,0.6)']}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.cardContent}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.cardName}>{item.meeting_room?.name || 'Room'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <CalendarDays size={12} color="#708F96" />
                      <Text style={styles.cardMetaText}>
                        {item.booking_date} · {item.start_time} - {item.end_time}
                        {item.start_time && item.end_time ? ` (${(new Date(`1970-01-01T${item.end_time}`).getTime() - new Date(`1970-01-01T${item.start_time}`).getTime()) / (1000 * 60 * 60)} hrs)` : ''}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                      <Users size={12} color="#708F96" />
                      <Text style={styles.cardMetaText}>{item.tenant?.full_name || 'Tenant'}</Text>
                    </View>
                    {item.attendee_email ? (
                      <Text style={[styles.cardMetaText, { marginTop: 4 }]} numberOfLines={1}>
                        Invited: {item.attendee_email}
                      </Text>
                    ) : null}
                    {item.comment ? (
                      <Text style={[styles.cardMetaText, { marginTop: 4, color: colors.textSecondary }]} numberOfLines={2}>
                        Comment: {item.comment}
                      </Text>
                    ) : null}
                  </View>
                  {(() => {
                    const isPast = isBookingPast(item.booking_date, item.start_time);
                    const isCancelled = item.status === 'cancelled';
                    const tone = isCancelled ? '#EF4444' : isPast ? '#94A3B8' : item.status === 'confirmed' ? '#10B981' : '#FF9F0A';
                    return (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={[styles.amenityChip, {
                      backgroundColor: `${tone}26`,
                      borderColor: `${tone}4D`,
                      margin: 0,
                    }]}>
                      <Text style={[styles.amenityText, { color: readableTone(tone, isDark) }]}>
                        {isCancelled ? 'Cancelled' : isPast ? 'Past' : item.status || 'Confirmed'}
                      </Text>
                    </View>
                    {(canViewAll || item.user_id === user?.id) && item.status === 'confirmed' && !isPast && (
                      <TouchableOpacity onPress={() => Alert.alert('Cancel Booking', 'Are you sure?', [
                        { text: 'No', style: 'cancel' },
                        { text: 'Yes', style: 'destructive', onPress: () => handleCancelBooking(item.id) },
                      ])} style={{ padding: 8 }} hitSlop={8} accessibilityLabel="Cancel booking">
                        <Trash2 size={16} color="#EF4444" />
                      </TouchableOpacity>
                    )}
                  </View>
                    );
                  })()}
                </View>
              </View>
            </SafeBlurView>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Armchair size={48} color={colors.textTertiary} />
              <Text style={styles.emptyTitle}>No Bookings</Text>
              <Text style={styles.emptySubtitle}>{bookingSearch.trim() ? 'No bookings match your search.' : 'No bookings found.'}</Text>
            </View>
          }
        />
      )}
      </PageTransition>

      {/* Room Detail Sheet */}
      <RoomDetailSheet
        room={selectedRoom}
        credit={credit}
        isAdmin={isAdmin}
        bottomSheetRef={roomSheetRef}
        onBook={handleBook}
        onEdit={isAdmin ? handleEditRoom : undefined}
        onDeactivate={isAdmin ? handleDeactivateRoom : undefined}
        deactivating={deactivating}
        onDismiss={() => setSelectedRoom(null)}
      />

      {/* Refill Request Modal (web TenantRoomBooking) */}
      <Modal visible={refillOpen} transparent animationType="fade" onRequestClose={() => !refillSending && setRefillOpen(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable style={styles.modalOverlay} onPress={() => !refillSending && setRefillOpen(false)}>
            <Pressable style={styles.modalCard} onPress={() => {}}>
              {refillSent ? (
                <View style={{ alignItems: 'center', paddingVertical: 24, gap: 8 }}>
                  <Zap size={36} color="#10B981" />
                  <Text style={styles.cardName}>Request Sent!</Text>
                  <Text style={styles.emptySubtitle}>Admin will review your refill request shortly.</Text>
                </View>
              ) : (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 14 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardName}>Request Credit Refill</Text>
                      <Text style={styles.cardMetaText}>
                        {Number(credit?.remaining_hours ?? 0)}h remaining of {Number(credit?.monthly_hours ?? 0)}h monthly
                      </Text>
                    </View>
                    <IconButton
                      accessibilityLabel="Close"
                      onPress={() => setRefillOpen(false)}
                      disabled={refillSending}
                      size={18}
                      color={colors.textSecondary}
                      style={{ marginTop: -10, marginRight: -10 }}
                    />
                  </View>
                  <TextInput
                    style={styles.refillInput}
                    value={refillReason}
                    onChangeText={setRefillReason}
                    placeholder="Reason for refill (optional)..."
                    placeholderTextColor={colors.textTertiary}
                    multiline
                  />
                  {refillError ? <Text style={styles.refillError}>{refillError}</Text> : null}
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                    <TouchableOpacity style={[styles.modalBtn, styles.modalBtnGhost]} onPress={() => setRefillOpen(false)} disabled={refillSending}>
                      <Text style={styles.modalBtnGhostText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.modalBtn, styles.modalBtnPrimary, refillSending && { opacity: 0.6 }]} onPress={handleRefillRequest} disabled={refillSending}>
                      {refillSending ? <ActivityIndicator size="small" color="#FFF" /> : null}
                      <Text style={styles.modalBtnPrimaryText}>{refillSending ? 'Sending...' : 'Send Request'}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
        <AppToast />
      </Modal>

    </View>
  );
}

// ─── Styles ────────────────────────────────────────────────────────────────────

// Themed styles (the screen was dark-only)
const makeStyles = (c: typeof Colors.light, isDark: boolean) => StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1.5, borderBottomColor: isDark ? 'rgba(255,255,255,0.12)' : c.border, zIndex: 10 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 20, fontFamily: 'Poppins-Bold', color: c.text },
  headerSubtitle: { fontSize: 12, fontFamily: 'Urbanist-Medium', color: c.textSecondary, marginTop: 2 },
  adminBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.05)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.15)' : c.border },
  creditBanner: { paddingHorizontal: 16, paddingTop: 12 },
  creditBannerInner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,159,10,0.25)', overflow: 'hidden' },
  creditBannerText: { fontSize: 13, fontFamily: 'Urbanist-SemiBold', color: c.text },
  creditBannerHighlight: { color: '#FF9F0A', fontFamily: 'Poppins-Bold' },
  refillBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)' },
  refillBtnText: { fontSize: 10, fontFamily: 'Urbanist-Bold', textTransform: 'uppercase', letterSpacing: 0.5 },
  propertyBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.12)' : c.border, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)' },
  propertyBarText: { flex: 1, fontSize: 14, fontFamily: 'Urbanist-Bold', color: c.text },
  changePropertyBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.15)' : c.border },
  changePropertyText: { fontSize: 11, fontFamily: 'Urbanist-Bold', color: c.textSecondary },
  propertyCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : c.border, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)', marginBottom: 10 },
  propertyIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(112,143,150,0.18)', alignItems: 'center', justifyContent: 'center' },
  newRefillBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 12, backgroundColor: '#4F6E75', marginBottom: 12 },
  newRefillText: { fontSize: 13, fontFamily: 'Urbanist-Bold', color: '#FFFFFF' },
  modalOverlay: { flex: 1, backgroundColor: isDark ? 'rgba(0,0,0,0.65)' : 'rgba(15,23,42,0.4)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: c.card, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : c.border },
  refillInput: { minHeight: 80, textAlignVertical: 'top', backgroundColor: isDark ? 'rgba(0,0,0,0.25)' : c.surface, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : c.border, borderRadius: 12, padding: 12, color: c.text, fontFamily: 'Urbanist-Medium', fontSize: 14 },
  refillError: { marginTop: 8, fontSize: 12, fontFamily: 'Urbanist-SemiBold', color: isDark ? '#F87171' : '#B91C1C' },
  modalBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 12 },
  modalBtnGhost: { borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.15)' : c.border },
  modalBtnGhostText: { fontSize: 14, fontFamily: 'Urbanist-Bold', color: c.textSecondary },
  modalBtnPrimary: { backgroundColor: '#4F6E75' },
  modalBtnPrimaryText: { fontSize: 14, fontFamily: 'Urbanist-Bold', color: '#FFFFFF' },
  tabBar: { flexDirection: 'row', marginHorizontal: 16, marginTop: 16, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)', borderRadius: 12, padding: 4 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 10 },
  tabActive: { backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)' },
  tabText: { fontSize: 14, fontFamily: 'Urbanist-SemiBold', color: c.textSecondary },
  tabTextActive: { color: c.text },
  loadingState: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { fontSize: 14, fontFamily: 'Urbanist-Medium', color: c.textSecondary, marginTop: 16 },
  listContent: { padding: 16 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : c.border, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)', marginBottom: 12 },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 14, fontFamily: 'Urbanist-Medium', color: c.text },
  bookingCard: { borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : c.border, marginBottom: 12 },
  cardContent: { padding: 14 },
  cardName: { fontSize: 16, fontFamily: 'Poppins-Bold', color: c.text },
  cardMetaText: { fontSize: 12, fontFamily: 'Urbanist-Medium', color: c.textSecondary },
  amenityChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.08)' : c.border },
  amenityText: { fontSize: 10, fontFamily: 'Urbanist-SemiBold', color: c.textSecondary },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontFamily: 'Poppins-Bold', color: c.text, textAlign: 'center', marginBottom: 8 },
  emptySubtitle: { fontSize: 14, fontFamily: 'Urbanist-Medium', color: c.textSecondary, textAlign: 'center' },
});
