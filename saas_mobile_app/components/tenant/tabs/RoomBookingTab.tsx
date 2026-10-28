'use client';
import React, { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ScrollView, Platform, Alert, Modal, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { useMeetingRoomStore } from '@/stores/meetingRoomStore';
import { MeetingRoomCard, Room } from './MeetingRoomCard';
import {
  createMeetingRoomBooking,
  getMeetingRoomSlotsApi,
  getMeetingRooms,
  getMeetingRoomBookingsByDate,
  MeetingRoom,
  MeetingRoomBooking,
  MeetingRoomSlot,
} from '@/services/meetingRoomService';
import { useServerQuery } from '@/hooks/useServerQuery';
import { usePullToRefresh } from '@/hooks/usePullToRefresh';

const NO_SLOTS: MeetingRoomSlot[] = [];

/** Shared with AdminSlotManager, so admin slot edits invalidate this list too. */
const SLOTS_KEY = ['meeting-rooms', 'slots'] as const;
const availabilityKey = (propertyId: string, dateStr: string) =>
  ['meeting-rooms', propertyId, 'availability', dateStr] as const;

interface RoomBookingTabProps {
  propertyId: string;
  userId: string;
  refreshing?: boolean;
  onRefresh?: () => void;
}

const CAPACITY_OPTIONS = [
  { label: 'Any', value: null },
  { label: '2+', value: 2 },
  { label: '4+', value: 4 },
  { label: '6+', value: 6 },
  { label: '8+', value: 8 },
];

const formatLocalDate = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export function RoomBookingTab({ propertyId, userId, refreshing, onRefresh }: RoomBookingTabProps) {
  const queryClient = useQueryClient();
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [selectedCapacity, setSelectedCapacity] = useState<number | null>(null);
  const [modalConfig, setModalConfig] = useState<{ visible: boolean; type: 'error' | 'success'; title: string; message: string }>({ 
    visible: false, 
    type: 'error', 
    title: '', 
    message: '' 
  });

  // Generate next 14 days
  const days = Array.from({ length: 14 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() + i);
      return d;
  });

  const dateStr = formatLocalDate(selectedDate);

  const { data: slots = NO_SLOTS } = useServerQuery<MeetingRoomSlot[]>(SLOTS_KEY, async () => {
    const res = await getMeetingRoomSlotsApi();
    if (res.error) throw new Error(res.error);
    return res.slots ?? [];
  });

  // No keepPreviousData here: showing the previous day's bookings under a new
  // date would make booked slots look free. Each date paints from its own cache.
  const {
    data: currentData,
    isLoading: loading,
    error: availabilityError,
    refetch: refetchAvailability,
  } = useServerQuery<{ rooms: MeetingRoom[]; bookings: MeetingRoomBooking[] }>(
    availabilityKey(propertyId, dateStr),
    async () => {
      const [roomsRes, bookingsRes] = await Promise.all([
        getMeetingRooms(propertyId, 'active'),
        getMeetingRoomBookingsByDate(propertyId, dateStr),
      ]);
      if (roomsRes.error) throw new Error(roomsRes.error);
      if (bookingsRes.error) throw new Error(bookingsRes.error);
      const rooms = roomsRes.rooms || [];
      const bookings = bookingsRes.bookings || [];
      // Keep the legacy store entry in sync for screens that still read it.
      useMeetingRoomStore.setState((state) => ({
        cachedAvailability: {
          ...state.cachedAvailability,
          [`${propertyId}_${dateStr}`]: { rooms, bookings, timestamp: Date.now() },
        },
      }));
      return { rooms, bookings };
    },
    // Same freshness window the store used (30 s); availability changes often.
    { enabled: !!propertyId, staleTime: 30 * 1000 }
  );

  // Bridge: AdminBookingList still invalidates the store's per-date entry after
  // a cancellation. Mirror that into the query cache so this tab refetches.
  useEffect(() => {
    if (!propertyId) return;
    const prefix = `${propertyId}_`;
    return useMeetingRoomStore.subscribe((state, prev) => {
      if (state.cachedAvailability === prev.cachedAvailability) return;
      Object.keys(prev.cachedAvailability).forEach((k) => {
        if (k.startsWith(prefix) && !(k in state.cachedAvailability)) {
          queryClient.invalidateQueries({ queryKey: availabilityKey(propertyId, k.slice(prefix.length)) });
        }
      });
    });
  }, [propertyId, queryClient]);

  const refreshAll = useCallback(async () => {
    await refetchAvailability();
    onRefresh?.();
  }, [refetchAvailability, onRefresh]);
  const { refreshing: pullRefreshing, onRefresh: handleRefresh } = usePullToRefresh(refreshAll);

  const handleBookRoom = async (room: Room, startTime: string, endTime: string, comment?: string, attendeeEmail?: string) => {
    const res = await createMeetingRoomBooking({
        meetingRoomId: room.id,
        propertyId,
        date: dateStr,
        startTime,
        endTime,
        comment,
        attendeeEmail,
    });

    if (res.error) {
        let cleanError = res.error;
        // Parse raw JSON errors if present e.g. "Server error 402: {"error":"..."}"
        try {
            const jsonStart = res.error.indexOf('{');
            if (jsonStart !== -1) {
                const parsed = JSON.parse(res.error.substring(jsonStart));
                if (parsed.error) cleanError = parsed.error;
            }
        } catch (e) {}
        
        setModalConfig({
          visible: true,
          type: 'error',
          title: 'Booking Failed',
          message: cleanError
        });
    } else {
        // Invalidate this date so it refetches immediately
        await queryClient.invalidateQueries({ queryKey: availabilityKey(propertyId, dateStr) });
        
        if (onRefresh) {
            onRefresh();
        }
        
        setModalConfig({
          visible: true,
          type: 'success',
          title: 'Booking Confirmed',
          message: `Successfully booked ${room.name} for ${startTime} - ${endTime}`
        });
    }
  };

  // Filter rooms
  let displayRooms = currentData?.rooms || [];
  if (selectedCapacity) {
      displayRooms = displayRooms.filter(r => r.capacity >= selectedCapacity);
  }

  // Inject bookings into room objects for the card to calculate overlaps
  const roomsWithBookings = displayRooms.map(room => ({
      ...room,
      bookings: currentData?.bookings?.filter((b: any) => b.meeting_room_id === room.id) || []
  }));

  return (
    <View style={styles.container}>
      {/* Date Selector */}
      <View style={styles.dateSelectorWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateScroll}>
              {days.map((d, i) => {
                  const isSelected = d.toDateString() === selectedDate.toDateString();
                  return (
                      <TouchableOpacity
                          key={i}
                          onPress={() => setSelectedDate(d)}
                          style={[styles.dateItem, isSelected && styles.dateItemActive]}
                      >
                          <Text style={[styles.dateDayName, isSelected && styles.dateTextActive]}>
                              {d.toLocaleDateString('en-US', { weekday: 'short' })}
                          </Text>
                          <Text style={[styles.dateDayNum, isSelected && styles.dateTextActive]}>
                              {d.getDate()}
                          </Text>
                          <Text style={[styles.dateMonthName, isSelected && styles.dateTextActive]}>
                              {d.toLocaleDateString('en-US', { month: 'short' })}
                          </Text>
                      </TouchableOpacity>
                  );
              })}
          </ScrollView>
      </View>

      {/* Capacity filter */}
      <View style={styles.capacityRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {CAPACITY_OPTIONS.map((opt) => (
            <TouchableOpacity
                key={opt.label}
                onPress={() => setSelectedCapacity(opt.value)}
                style={[styles.capChip, selectedCapacity === opt.value && styles.capChipActive]}
                activeOpacity={0.7}
            >
                <Text style={[styles.capChipText, selectedCapacity === opt.value && styles.capChipTextActive]}>
                {opt.label}
                </Text>
            </TouchableOpacity>
            ))}
        </ScrollView>
      </View>

      {/* Rooms list */}
      <FlatList
        data={roomsWithBookings}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <Animated.View entering={FadeInDown.delay(index * 60).springify()}>
            <MeetingRoomCard 
                room={item} 
                slots={slots} 
                selectedDate={selectedDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} 
                onBook={handleBookRoom} 
            />
          </Animated.View>
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing ?? pullRefreshing}
            onRefresh={handleRefresh}
            tintColor="#708F96"
            colors={['#708F96']}
          />
        }
        ListEmptyComponent={
          <Animated.View entering={FadeInDown.delay(100)} style={styles.empty}>
            <View style={styles.emptyIconWrap}>
              <Svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#708F96" strokeWidth="1.5" strokeLinecap="round">
                <Rect x="3" y="3" width="18" height="18" rx="2" />
                <Path d="M3 9h18M9 21V9" />
              </Svg>
            </View>
            <Text style={styles.emptyText}>
              {loading ? 'Finding available rooms...' : availabilityError ? "Couldn't load rooms" : 'No rooms available'}
            </Text>
            <Text style={styles.emptySubtext}>
              {loading
                ? ''
                : availabilityError
                  ? `${availabilityError.message}. Pull down to retry.`
                  : 'Try adjusting your capacity filter or selecting a different date.'}
            </Text>
          </Animated.View>
        }
      />
      
      {/* ── Custom Status Modal ────────────────────────────────── */}
      <Modal
        visible={modalConfig.visible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalConfig(prev => ({ ...prev, visible: false }))}
      >
        <Pressable 
          style={styles.modalOverlay} 
          onPress={() => setModalConfig(prev => ({ ...prev, visible: false }))}
        >
          <Animated.View 
            entering={FadeInDown.duration(300).springify().damping(20).stiffness(200)}
            style={styles.modalContainer}
            onStartShouldSetResponder={() => true}
          >
            <View style={[
              styles.modalIconBox, 
              { backgroundColor: modalConfig.type === 'error' ? 'rgba(255, 59, 48, 0.15)' : 'rgba(16, 185, 129, 0.15)' }
            ]}>
              <Ionicons 
                name={modalConfig.type === 'error' ? 'alert-circle' : 'checkmark-circle'} 
                size={36} 
                color={modalConfig.type === 'error' ? '#FF3B30' : '#10B981'} 
              />
            </View>
            <Text style={styles.modalTitle}>{modalConfig.title}</Text>
            <Text style={styles.modalMessage}>{modalConfig.message}</Text>
            <TouchableOpacity 
              style={[
                styles.modalBtn, 
                { backgroundColor: modalConfig.type === 'error' ? 'rgba(255, 59, 48, 0.15)' : 'rgba(16, 185, 129, 0.15)' }
              ]} 
              onPress={() => setModalConfig(prev => ({ ...prev, visible: false }))}
              activeOpacity={0.7}
            >
              <Text style={[
                styles.modalBtnText, 
                { color: modalConfig.type === 'error' ? '#FF3B30' : '#10B981' }
              ]}>
                {modalConfig.type === 'error' ? 'Understood' : 'Great'}
              </Text>
            </TouchableOpacity>
          </Animated.View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  dateNum: {
    fontFamily: 'Urbanist',
    fontSize: 18,
    fontWeight: '700',
    color: '#8B949E',
  },
  dateNumActive: {
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContainer: {
    backgroundColor: '#1E1E1E',
    borderRadius: 24,
    padding: 24,
    width: '100%',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  modalIconBox: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    fontFamily: 'Poppins',
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 10,
    textAlign: 'center',
  },
  modalMessage: {
    fontFamily: 'Urbanist',
    fontSize: 15,
    color: 'rgba(255,255,255,0.7)',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 28,
  },
  modalBtn: {
    width: '100%',
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
  },
  modalBtnText: {
    fontFamily: 'Urbanist',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    marginTop: 2,
    fontWeight: '500',
  },
  dateSelectorWrap: {
    paddingVertical: 12,
  },
  dateScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  dateItem: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12,
    width: 64,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateItemActive: {
    backgroundColor: 'rgba(112,143,150,0.15)',
    borderColor: '#708F96',
  },
  dateDayName: {
    fontSize: 10,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.4)',
    marginBottom: 2,
  },
  dateDayNum: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 2,
  },
  dateMonthName: {
    fontSize: 10,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.4)',
  },
  dateTextActive: {
    color: '#708F96',
  },
  capacityRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  capChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  capChipActive: {
    backgroundColor: '#708F96',
    borderColor: '#708F96',
    shadowColor: '#708F96',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  capChipText: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.55)',
    fontWeight: '500',
  },
  capChipTextActive: {
    color: '#fff',
    fontWeight: '600',
  },
  listContent: {
    padding: 16,
    paddingBottom: 200,
  },
  empty: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 18,
    padding: 32,
    alignItems: 'center',
    marginTop: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(112,143,150,0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  emptySubtext: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.45)',
    textAlign: 'center',
  },
});
