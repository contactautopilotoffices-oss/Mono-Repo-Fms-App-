/**
 * Figma 03 Meeting rooms · 01 "CREDITS THIS MONTH · 14h of 20h left · Request refill".
 * Data: meeting_room_credits (remaining_hours / monthly_hours / next_reset_at). Web TenantRoomBooking colours:
 * red at 0, amber below a quarter; "Request refill" shows below half the quota (same rule as before).
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { format } from 'date-fns';
import type { MeetingRoomCredit } from '@/services/meetingRoomService';
import { OBar } from '@/components/ops/primitives';
import { OC, OF, shadowCard } from '@/components/ops/theme';
import { hoursLabel } from './slotRules';

export function CreditsCard({ credit, onRefill }: { credit: MeetingRoomCredit; onRefill: () => void }) {
  const remaining = Number(credit.remaining_hours) || 0;
  const monthly = Number(credit.monthly_hours) || 0;
  const pct = monthly > 0 ? (remaining / monthly) * 100 : 0;
  const tone = remaining <= 0 ? OC.errorText : remaining < monthly * 0.25 ? '#D97706' : OC.navy;
  let reset = '';
  try {
    reset = credit.next_reset_at ? format(new Date(credit.next_reset_at), 'd MMM') : '';
  } catch {
    reset = '';
  }
  return (
    <View style={s.card}>
      <View style={s.top}>
        <Text style={s.label}>CREDITS THIS MONTH</Text>
        {remaining < monthly * 0.5 ? (
          <Pressable onPress={onRefill} hitSlop={8} accessibilityRole="button">
            <Text style={s.refill}>Request refill</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={s.row}>
        <Text style={[s.big, { color: remaining <= 0 ? OC.errorText : OC.text }]}>{hoursLabel(remaining)}</Text>
        <Text style={s.of}> of {hoursLabel(monthly)} left</Text>
      </View>
      <OBar value={pct} color={tone} track="#EEF1F3" height={8} style={{ marginTop: 14 }} />
      {reset ? <Text style={s.reset}>{remaining <= 0 ? 'No credits left · ' : ''}Resets {reset}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 24, padding: 18, ...shadowCard },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontFamily: OF.display, fontSize: 12.5, letterSpacing: 1.4, color: OC.textSoft },
  refill: { fontFamily: OF.display, fontSize: 14.5, color: OC.primaryDark },
  row: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8 },
  big: { fontFamily: OF.display, fontSize: 40, lineHeight: 46 },
  of: { fontFamily: OF.displayMedium, fontSize: 16, color: OC.textSoft },
  reset: { fontFamily: OF.body, fontWeight: '600', fontSize: 12.5, color: OC.textSoft, marginTop: 8 },
});
