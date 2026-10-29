// @ts-nocheck
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
  FlatList,
  Platform,
  Modal,
  TextInput,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  ActivityIndicator,
} from 'react-native';
import { Image } from 'expo-image';
import IconButton from '@/components/ui/IconButton';
import AppToast from '@/components/ui/AppToast';
import { toast } from '@/lib/toast';
import { friendlyError } from '@/lib/errors';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';
import { Colors } from '@/constants/Colors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useRouter, useGlobalSearchParams } from 'expo-router';
import { useAuth } from '@/hooks/useAuth';
import { useWeather } from '@/hooks/useWeather';
import { useServerQuery } from '@/hooks/useServerQuery';
import { queryKeys } from '@/utils/queryKeys';
import WeatherBackground from '@/components/dashboard/WeatherBackground';

import SafeBlurView from '@/components/ui/SafeBlurView';
import { RoomBookingTab } from '@/components/tenant/tabs/RoomBookingTab';
import {
  getMeetingRooms,
  getMeetingRoomBookings,
  createMeetingRoomBooking,
  cancelMeetingRoomBookingApi,
} from '@/services/meetingRoomService';
import { SPACING } from '@/constants/designSystem';
import type { MeetingRoom, MeetingRoomBooking } from '@/services/meetingRoomService';
import { MapPin, Users, Armchair } from 'lucide-react-native';
import { ScrollableTimePicker } from '@/components/shared/ScrollableTimePicker';
import { useTenantGlass, type TenantGlass } from '@/components/tenant/tenantGlass';

function getAmenityIcon(amenity: string): string {
  const map: Record<string, string> = {
    projector: '📽️',
    whiteboard: '📝',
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
  return amenity
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

const FONT_DISPLAY = Platform.select({
  web: 'Poppins, -apple-system, BlinkMacSystemFont, sans-serif',
  ios: 'Poppins',
  android: 'Poppins',
  default: 'Poppins',
});
const FONT_BODY = Platform.select({
  web: 'Urbanist, -apple-system, BlinkMacSystemFont, sans-serif',
  ios: 'Urbanist',
  android: 'Urbanist',
  default: 'Urbanist',
});

type TabType = 'rooms' | 'myBookings' | 'allBookings';

// Booking dates are wall-clock dates (IST on the server), so use the device's local date, not UTC.
function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addMinutes(time: string, mins: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = h * 60 + m + mins;
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

export default function TenantRoomsPage() {
  const router = useRouter();
  const { propertyId } = useGlobalSearchParams<{ propertyId: string }>();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const weatherHook = useWeather();
  const g = useTenantGlass();
  const styles = React.useMemo(() => makeStyles(g), [g]);

  const [activeTab, setActiveTab] = useState<TabType>('rooms');
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<MeetingRoom | null>(null);

  // Booking form state
  const [bookingTitle, setBookingTitle] = useState('');
  const [bookingDate, setBookingDate] = useState('');
  const [bookingStartTime, setBookingStartTime] = useState('');
  const [bookingEndTime, setBookingEndTime] = useState('');
  const [bookingAttendees, setBookingAttendees] = useState('');
  const [isBooking, setIsBooking] = useState(false);
  const bookingRef = useRef(false);
  // Keep the room name in the sheet header while it slides out (the form resets on close).
  const lastRoomName = useRef('');
  if (selectedRoom?.name) lastRoomName.current = selectedRoom.name;

  // Fetch rooms
  const fetchRooms = useCallback(async () => {
    if (!propertyId) return { rooms: [] as MeetingRoom[] };
    try {
      const roomsRes = await getMeetingRooms(propertyId as string);
      return { rooms: roomsRes.rooms || [] };
    } catch (err) {
      console.error('[TenantRooms] Fetch error:', err);
      return { rooms: [] as MeetingRoom[] };
    }
  }, [propertyId]);

  // Fetch user's bookings
  const fetchMyBookings = useCallback(async () => {
    if (!propertyId || !user?.id) return { bookings: [] as MeetingRoomBooking[] };
    try {
      console.log('[TenantRooms] Fetching MY bookings for user:', user.id);
      const bookingsRes = await getMeetingRoomBookings(propertyId as string, undefined, user.id);
      console.log('[TenantRooms] MY bookings result:', bookingsRes.bookings?.length, 'bookings');
      return { bookings: bookingsRes.bookings || [] };
    } catch (err) {
      console.error('[TenantRooms] Fetch error:', err);
      return { bookings: [] as MeetingRoomBooking[] };
    }
  }, [propertyId, user?.id]);

  // Fetch all bookings was removed to prevent tenants from seeing all history

  const { data: roomsData, isLoading: isLoadingRooms, refetch: refetchRooms } = useServerQuery<{ rooms: MeetingRoom[] }>(
    queryKeys.property.tenantRooms(propertyId),
    fetchRooms,
    { staleTime: 1000 * 60 * 5 }
  );

  const { data: myBookingsData, isLoading: isLoadingMyBookings, refetch: refetchMyBookings } = useServerQuery<{ bookings: MeetingRoomBooking[] }>(
    ['tenant-rooms-my-bookings', propertyId, user?.id || 'no-user'],
    fetchMyBookings,
    { staleTime: 1000 * 60 * 5 }
  );

  // allBookingsData fetcher removed

  const rooms = roomsData?.rooms ?? [];
  const myBookings = myBookingsData?.bookings ?? [];
  const { refreshing: bookingsRefreshing, onRefresh: onRefreshBookings } = usePullToRefresh(refetchMyBookings);

  const handleBookRoom = async () => {
    if (bookingRef.current) return;
    if (!selectedRoom || !bookingTitle || !bookingDate || !bookingStartTime || !bookingEndTime) {
      toast.warning('Missing info', 'Please fill in all required fields.');
      return;
    }
    if (bookingEndTime <= bookingStartTime) {
      toast.warning('Invalid time', 'End time must be after start time.');
      return;
    }
    // One booking at a time: a double tap must not book the room twice.
    bookingRef.current = true;
    setIsBooking(true);
    try {
      // The bookings table has no title column; like web, free text goes in the comment.
      const res = await createMeetingRoomBooking({
        meetingRoomId: selectedRoom.id,
        propertyId: propertyId as string,
        date: bookingDate,
        startTime: bookingStartTime,
        endTime: bookingEndTime,
        comment: bookingTitle.trim() || undefined,
        attendeeEmail: bookingAttendees.trim() || undefined,
      });

      if (res.success) {
        toast.success('Room booked');
        setShowBookingModal(false);
        resetBookingForm();
        await refetchMyBookings();
        setActiveTab('myBookings');
      } else {
        toast.error(friendlyError(new Error(String(res.error || '')), "Couldn't book the room. Please try again."));
      }
    } catch (err) {
      toast.fromError(err, "Couldn't book the room. Please try again.");
    } finally {
      bookingRef.current = false;
      setIsBooking(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    Alert.alert('Cancel Booking', 'Are you sure?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes',
        onPress: async () => {
          const res = await cancelMeetingRoomBookingApi(bookingId);
          if (res.error) toast.fromError(new Error(String(res.error)), "Couldn't cancel the booking.");
          else toast.success('Booking cancelled');
          refetchMyBookings();
        },
      },
    ]);
  };

  const resetBookingForm = () => {
    setBookingTitle('');
    setBookingDate('');
    setBookingStartTime('');
    setBookingEndTime('');
    setBookingAttendees('');
    setSelectedRoom(null);
  };

  const openBookingModal = (room: MeetingRoom) => {
    setSelectedRoom(room);
    setBookingDate(formatLocalDate(new Date()));
    setBookingStartTime('09:00');
    setBookingEndTime('10:00');
    setShowBookingModal(true);
  };

  const renderRoomCard = ({ item }: { item: MeetingRoom }) => {
    const amenities = item.amenities?.slice(0, 3) || [];
    const extraCount = (item.amenities?.length || 0) - 3;
    // Room status is 'active' or 'inactive' (same as web).
    const isAvailable = item.status === 'active';

    return (
      <TouchableOpacity
        style={styles.cardWrapper}
        onPress={() => isAvailable ? openBookingModal(item) : toast.info('Unavailable', 'This room is not currently available.')}
        activeOpacity={0.75}
      >
        <SafeBlurView intensity={60} style={styles.roomCard} tint={g.blurTint}>
          <LinearGradient
            colors={g.isDark ? ['rgba(255,255,255,0.1)', 'rgba(255,255,255,0.04)', 'rgba(0,0,0,0.05)'] : ['rgba(255,255,255,0.6)', 'rgba(255,255,255,0.3)', 'rgba(15,23,42,0.02)']}
            style={StyleSheet.absoluteFillObject}
          />
          {/* Photo */}
          {item.photo_url ? (
            <Image source={{ uri: item.photo_url }} style={styles.cardImage} contentFit="cover" cachePolicy="memory-disk" transition={150} />
          ) : (
            <View style={[styles.cardImage, styles.cardImagePlaceholder]}>
              <Armchair size={32} color={g.ink(0.3)} />
            </View>
          )}

          {/* Status Badge Over Image */}
          <View style={[styles.statusBadgeOverlay, { backgroundColor: isAvailable ? 'rgba(16,185,129,0.9)' : 'rgba(239,68,68,0.9)' }]}>
            <Text style={styles.statusTextOverlay}>
              {isAvailable ? 'Available' : item.status || 'Unknown'}
            </Text>
          </View>

          {/* Content */}
          <View style={styles.roomContent}>
            <Text style={styles.roomName} numberOfLines={1}>
              {item.name || 'Unnamed Room'}
            </Text>

            <View style={styles.cardMetaRow}>
              <View style={styles.cardMetaItem}>
                <MapPin size={12} color={g.accent} />
                <Text style={styles.cardMetaText} numberOfLines={1}>
                  {item.location || 'Main Building'}
                </Text>
              </View>
              <View style={styles.cardMetaItem}>
                <Users size={12} color={g.accent} />
                <Text style={styles.cardMetaText}>{item.capacity} people</Text>
              </View>
            </View>

            {/* Amenities */}
            {amenities.length > 0 && (
              <View style={styles.amenityRow}>
                {amenities.map((a) => (
                  <View key={a} style={styles.amenityChip}>
                    <Text style={styles.amenityEmoji}>{getAmenityIcon(a)}</Text>
                    <Text style={styles.amenityText}>{formatAmenityLabel(a)}</Text>
                  </View>
                ))}
                {extraCount > 0 && (
                  <View style={styles.amenityChip}>
                    <Text style={styles.amenityText}>+{extraCount} more</Text>
                  </View>
                )}
              </View>
            )}

            <TouchableOpacity
              style={[styles.bookBtn, !isAvailable && styles.bookBtnDisabled]}
              onPress={() => openBookingModal(item)}
              disabled={!isAvailable}
              activeOpacity={0.8}
            >
              <Text style={styles.bookBtnText}>
                {isAvailable ? 'Book Now' : 'Unavailable'}
              </Text>
            </TouchableOpacity>
          </View>
        </SafeBlurView>
      </TouchableOpacity>
    );
  };

  const renderBookingCard = ({ item }: { item: MeetingRoomBooking }) => (
    <SafeBlurView intensity={40} style={styles.roomCard} tint={g.blurTint}>
      <LinearGradient
        colors={g.isDark ? ['rgba(255,255,255,0.06)', 'rgba(255,255,255,0.02)', 'rgba(0,0,0,0.15)'] : ['rgba(255,255,255,0.5)', 'rgba(255,255,255,0.2)', 'rgba(15,23,42,0.02)']}
        style={StyleSheet.absoluteFillObject}
      />
      <View style={styles.roomContent}>
        <View style={styles.roomHeader}>
          <View style={[styles.roomIconWrap, { backgroundColor: 'rgba(59,130,246,0.15)' }]}>
            <Ionicons name="calendar" size={22} color={g.pick('#3B82F6', '#2563EB')} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.roomName}>{item.meeting_room?.name || 'Untitled Booking'}</Text>
            <Text style={styles.roomLocation}>
              {item.booking_date || 'No date'} · {item.start_time || ''} - {item.end_time || ''}
              {item.start_time && item.end_time ? ` (${(new Date(`1970-01-01T${item.end_time}`).getTime() - new Date(`1970-01-01T${item.start_time}`).getTime()) / (1000 * 60 * 60)} hrs)` : ''}
            </Text>
            {item.comment ? (
              <Text style={styles.bookingComment} numberOfLines={2}>Comment: {item.comment}</Text>
            ) : null}
          </View>
          <View style={[styles.statusBadge, { backgroundColor: 'rgba(16,185,129,0.15)' }]}>
            <Text style={[styles.statusText, { color: g.pick('#10B981', '#047857') }]}>{item.status || 'Booked'}</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.bookBtn, { backgroundColor: g.pick('rgba(239,68,68,0.2)', 'rgba(239,68,68,0.1)'), borderColor: 'rgba(239,68,68,0.4)' }]}
          onPress={() => handleCancelBooking(item.id)}
          activeOpacity={0.8}
        >
          <Text style={[styles.bookBtnText, { color: g.pick('#FCA5A5', '#B91C1C') }]}>Cancel Booking</Text>
        </TouchableOpacity>
      </View>
    </SafeBlurView>
  );

  return (
    <View style={[styles.container, { backgroundColor: g.pick(Colors.dark.background, Colors.light.background) }]}>
      <StatusBar barStyle={g.statusBar} />
      <LinearGradient colors={g.isDark ? ['#1a1a1a', Colors.dark.background, '#0a0a0a'] : ['#EAF0F2', Colors.light.background, '#F1F5F9']} style={StyleSheet.absoluteFillObject} />
      {/* The weather backdrop is a dark gradient; light mode uses the soft light gradient above instead. */}
      {g.isDark && weatherHook.weather && <WeatherBackground condition={weatherHook.weather.condition} />}

      <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="arrow-back" size={24} color={g.ink()} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Meeting Rooms</Text>
        <View style={{ width: 44 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'rooms' && styles.tabActive]}
          onPress={() => setActiveTab('rooms')}
        >
          <Text style={[styles.tabText, activeTab === 'rooms' && styles.tabTextActive]}>All Rooms</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'myBookings' && styles.tabActive]}
          onPress={() => setActiveTab('myBookings')}
        >
          <Text style={[styles.tabText, activeTab === 'myBookings' && styles.tabTextActive]}>My Bookings</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'rooms' ? (
        <View style={{ flex: 1, paddingTop: 8 }}>
          <RoomBookingTab propertyId={propertyId as string} userId={user?.id || ''} />
        </View>
      ) : (
        <FlatList
          data={myBookings}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={bookingsRefreshing} onRefresh={onRefreshBookings} tintColor={g.ink(0.6)} />}
          contentContainerStyle={{ paddingHorizontal: SPACING.xl, paddingBottom: insets.bottom + 100 }}
          showsVerticalScrollIndicator={false}
          renderItem={renderBookingCard}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="calendar" size={48} color={g.ink(0.2)} />
              <Text style={styles.emptyTitle}>No bookings yet</Text>
              <Text style={styles.emptySubtitle}>Book a room from the All Rooms tab</Text>
            </View>
          }
        />
      )}



      {/* Booking Modal */}
      <Modal visible={showBookingModal} transparent animationType="slide" onRequestClose={() => { if (!isBooking) setShowBookingModal(false); }}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <SafeBlurView intensity={60} style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) + 24 }]} tint={g.blurTint}>
            <LinearGradient
              colors={g.isDark ? ['rgba(255,255,255,0.1)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.4)', 'rgba(255,255,255,0)']}
              style={StyleSheet.absoluteFillObject}
            />
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { flex: 1 }]} numberOfLines={1}>Book {selectedRoom?.name || lastRoomName.current}</Text>
              <IconButton accessibilityLabel="Close" onPress={() => setShowBookingModal(false)} size={24} color={g.ink()} disabled={isBooking} style={{ marginRight: -10 }} />
            </View>

            <Text style={styles.inputLabel}>Meeting Title *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Weekly Standup"
              placeholderTextColor={g.ink(0.3)}
              value={bookingTitle}
              onChangeText={setBookingTitle}
            />

            <Text style={styles.inputLabel}>Date *</Text>
            <TextInput
              style={styles.input}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={g.ink(0.3)}
              value={bookingDate}
              onChangeText={setBookingDate}
            />

            <View style={styles.timeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Start Time *</Text>
                <ScrollableTimePicker
                  value={bookingStartTime}
                  onChange={(val) => {
                    setBookingStartTime(val);
                    if (bookingEndTime <= val) {
                      setBookingEndTime(addMinutes(val, 15));
                    }
                  }}
                  minHour={8}
                  maxHour={21}
                  minuteStep={15}
                />
              </View>
              <View style={{ width: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>End Time *</Text>
                <ScrollableTimePicker
                  value={bookingEndTime}
                  onChange={setBookingEndTime}
                  minHour={8}
                  maxHour={22}
                  minuteStep={15}
                />
              </View>
            </View>

            <Text style={styles.inputLabel}>Notify Email / Guest Email (optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. user@gmail.com or invitee email..."
              placeholderTextColor={g.ink(0.3)}
              value={bookingAttendees}
              onChangeText={setBookingAttendees}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <TouchableOpacity
              style={[styles.submitBtn, isBooking && { opacity: 0.7 }]}
              onPress={handleBookRoom}
              activeOpacity={0.8}
              disabled={isBooking}
            >
              {isBooking ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.submitBtnText}>Confirm Booking</Text>}
            </TouchableOpacity>
          </SafeBlurView>
        </KeyboardAvoidingView>
        {Platform.OS === 'android' && <AppToast />}
      </Modal>
    </View>
  );
}

const makeStyles = (g: TenantGlass) => StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xl,
    marginBottom: 16,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: g.glass(0.08),
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: FONT_DISPLAY,
    fontSize: 18,
    fontWeight: '700',
    color: g.ink(),
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: SPACING.xl,
    marginBottom: 16,
    backgroundColor: g.pick('rgba(255,255,255,0.06)', 'rgba(15,23,42,0.06)'),
    borderRadius: 12,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 10,
  },
  tabActive: {
    ...g.shadow,
    backgroundColor: g.pick('rgba(255,255,255,0.12)', '#FFFFFF'),
  },
  tabText: {
    fontFamily: FONT_BODY,
    fontSize: 13,
    fontWeight: '600',
    color: g.ink(0.5),
  },
  tabTextActive: {
    fontFamily: FONT_BODY,
    color: g.ink(),
  },
  cardWrapper: {
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: g.pick(0.2, 0.07),
    shadowRadius: 10,
    elevation: 3,
  },
  roomCard: {
    backgroundColor: g.pick(undefined, 'rgba(255,255,255,0.82)'),
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: g.line(0.1),
  },
  cardImage: {
    width: '100%',
    height: 160,
    backgroundColor: g.glass(0.05),
  },
  cardImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeOverlay: {
    position: 'absolute',
    top: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusTextOverlay: {
    fontFamily: FONT_BODY,
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
    textTransform: 'uppercase',
  },
  roomContent: {
    padding: 16,
  },
  roomHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  roomIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomName: {
    fontFamily: FONT_DISPLAY,
    fontSize: 18,
    fontWeight: '700',
    color: g.ink(),
    marginBottom: 6,
  },
  roomLocation: {
    fontSize: 13,
    fontFamily: 'Urbanist-Medium',
    color: g.pick('#94A3B8', '#475569'),
  },
  bookingComment: {
    fontSize: 12,
    fontFamily: 'Urbanist-Medium',
    color: g.ink(0.7),
    marginTop: 4,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: {
    fontFamily: FONT_BODY,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  cardMetaRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 12,
  },
  cardMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  cardMetaText: {
    fontSize: 13,
    fontFamily: 'Urbanist-Medium',
    color: g.pick('#94A3B8', '#475569'),
  },
  amenityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 16,
  },
  amenityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: g.glass(0.06),
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: g.line(0.08),
  },
  amenityEmoji: {
    fontSize: 11,
  },
  amenityText: {
    fontSize: 11,
    fontFamily: 'Urbanist-SemiBold',
    color: g.pick('#94A3B8', '#475569'),
  },
  bookBtn: {
    backgroundColor: 'rgba(245,158,11,0.15)',
    borderWidth: 1,
    borderColor: g.pick('rgba(245,158,11,0.3)', 'rgba(180,83,9,0.35)'),
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  bookBtnDisabled: {
    backgroundColor: g.glass(0.05),
    borderColor: g.line(0.1),
  },
  bookBtnText: {
    fontFamily: FONT_BODY,
    fontSize: 14,
    fontWeight: '700',
    color: g.pick('#FCD34D', '#B45309'),
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyTitle: {
    fontFamily: FONT_DISPLAY,
    fontSize: 18,
    fontWeight: '700',
    color: g.ink(0.6),
    marginTop: 16,
  },
  emptySubtitle: {
    fontFamily: FONT_BODY,
    fontSize: 14,
    color: g.ink(0.35),
    marginTop: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: g.overlay(0.7),
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: g.pick(undefined, 'rgba(255,255,255,0.97)'),
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
    borderWidth: 1,
    borderColor: g.line(0.1),
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontFamily: FONT_DISPLAY,
    fontSize: 20,
    fontWeight: '700',
    color: g.ink(),
  },
  inputLabel: {
    fontFamily: FONT_BODY,
    fontSize: 12,
    fontWeight: '600',
    color: g.ink(0.5),
    marginBottom: 8,
    marginTop: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: g.glass(0.08),
    borderWidth: 1,
    borderColor: g.line(0.12),
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: g.ink(),
    fontSize: 15,
    fontWeight: '500',
  },
  timeRow: {
    flexDirection: 'row',
  },
  submitBtn: {
    backgroundColor: '#708F96',
    paddingVertical: 16,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  submitBtnText: {
    fontFamily: FONT_BODY,
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
