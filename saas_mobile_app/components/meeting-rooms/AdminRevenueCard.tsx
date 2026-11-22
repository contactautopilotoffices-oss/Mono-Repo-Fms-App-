import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { getMeetingRoomRevenueApi, MeetingRoomRevenueSummary } from '@/services/meetingRoomService';
import * as haptics from '@/lib/haptics';

interface AdminRevenueCardProps {
  propertyId: string;
}

const currentMonthStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function AdminRevenueCard({ propertyId }: AdminRevenueCardProps) {
  const { colors, isDark } = useTheme();
  const [month, setMonth] = useState(currentMonthStr());

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['meeting-rooms', propertyId, 'revenue', month],
    queryFn: async (): Promise<MeetingRoomRevenueSummary | null> => {
      const res = await getMeetingRoomRevenueApi(propertyId, month);
      if (res.error) throw new Error(res.error);
      return res.data ?? null;
    },
    staleTime: 60 * 1000,
  });

  const changeMonth = (delta: number) => {
    haptics.select();
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  const monthLabel = () => {
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  };

  const summary = data?.summary;
  // Web room sheet lists every room; the card shows only rooms used this month.
  const rooms = (data?.rooms || []).filter((rm) => rm.bookingCount > 0);
  const inr = (n: number | undefined) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {/* Header with Month Selector */}
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Ionicons name="bar-chart-outline" size={20} color={colors.primary} />
          <Text style={[styles.title, { color: colors.textPrimary }]}>Meeting Room Revenue</Text>
        </View>

        <View style={styles.monthControls}>
          <TouchableOpacity onPress={() => changeMonth(-1)} style={styles.monthBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="chevron-back" size={16} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={[styles.monthLabel, { color: colors.textPrimary }]}>{monthLabel()}</Text>
          <TouchableOpacity onPress={() => changeMonth(1)} style={styles.monthBtn} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="chevron-forward" size={16} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      {isLoading ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      ) : error ? (
        <View style={styles.emptyBox}>
          <Text style={[styles.subText, { color: colors.textSecondary }]}>
            Unable to load revenue metrics (Admin privileges required)
          </Text>
        </View>
      ) : (
        <>
          {/* Summary metrics */}
          <View style={styles.metricsRow}>
            <View style={[styles.metricBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
              <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Billable</Text>
              <Text style={[styles.metricValue, { color: colors.primary }]}>
                {inr(summary?.billableRevenue)}
              </Text>
            </View>

            <View style={[styles.metricBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
              <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Credit / Extra</Text>
              <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                {summary?.creditHours || 0} / {summary?.exceededHours || 0} hrs
              </Text>
            </View>

            <View style={[styles.metricBox, { backgroundColor: isDark ? '#1E293B' : '#F1F5F9' }]}>
              <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Client bookings</Text>
              <Text style={[styles.metricValue, { color: colors.textPrimary }]}>
                {summary?.totalBookings || 0}
              </Text>
            </View>
          </View>

          {(data?.roomsWithoutRate?.length ?? 0) > 0 && (
            <Text style={[styles.subText, { color: colors.textSecondary, marginBottom: 8, textAlign: 'left' }]}>
              No hourly rate set: {data!.roomsWithoutRate.join(', ')}
            </Text>
          )}

          {/* Rooms breakdown */}
          {rooms.length > 0 && (
            <View style={styles.roomsList}>
              <Text style={[styles.roomsSectionTitle, { color: colors.textSecondary }]}>
                Revenue by Room
              </Text>
              {rooms.map((rm) => (
                <View key={rm.roomId} style={[styles.roomRow, { borderBottomColor: colors.border }]}>
                  <View style={styles.roomInfo}>
                    <Text style={[styles.roomName, { color: colors.textPrimary }]}>{rm.roomName}</Text>
                    <Text style={[styles.roomSub, { color: colors.textSecondary }]}>
                      {rm.bookingCount} bookings • {rm.creditHours} credit + {rm.exceededHours} extra hrs
                      {rm.internalHours > 0 ? ` • ${rm.internalHours} internal` : ''} • {rm.rateSet ? `₹${rm.hourlyRate}/hr` : 'No rate'}
                    </Text>
                  </View>
                  <Text style={[styles.roomRevenue, { color: colors.textPrimary }]}>
                    {inr(rm.exceededRevenue)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    marginVertical: 12,
    borderWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontFamily: 'Urbanist-Bold', fontSize: 16,
  },
  monthControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthBtn: {
    padding: 4,
  },
  monthLabel: {
    fontFamily: 'Urbanist-SemiBold', fontSize: 13,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  metricBox: {
    flex: 1,
    padding: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  metricLabel: {
    fontFamily: 'Urbanist-Regular', fontSize: 11,
    marginBottom: 4,
  },
  metricValue: {
    fontFamily: 'Urbanist-Bold', fontSize: 15,
  },
  roomsList: {
    marginTop: 4,
  },
  roomsSectionTitle: {
    fontFamily: 'Urbanist-Bold', fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  roomInfo: {
    flex: 1,
  },
  roomName: {
    fontFamily: 'Urbanist-SemiBold', fontSize: 13,
  },
  roomSub: {
    fontFamily: 'Urbanist-Regular', fontSize: 11,
    marginTop: 2,
  },
  roomRevenue: {
    fontFamily: 'Urbanist-Bold', fontSize: 13,
  },
  loadingBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  emptyBox: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  subText: {
    fontFamily: 'Urbanist-Regular', fontSize: 12,
    textAlign: 'center',
  },
});

