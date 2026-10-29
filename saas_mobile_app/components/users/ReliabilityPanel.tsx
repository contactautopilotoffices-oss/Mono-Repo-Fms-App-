// Port of web ReliabilityBadge ('card' variant, saas_one/frontend/components/dashboard/ReliabilityBadge.tsx)
// as shown in UserDirectory's user profile for org/ops super admins. Reads GET /api/users/[id]/reliability,
// which runs web's two reads (employee_reliability_scores + the last 20 strikes) under the caller's RLS.
// Web's "Contest" action is only offered on the viewer's own record and is not part of this panel.
// Styled for the users screen's dark detail sheet (its background is fixed dark in both themes).
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ShieldCheck, AlertTriangle, Check } from 'lucide-react-native';
import Skeleton from '@/components/ui/Skeleton';
import { fetchReliability, type ReliabilityScore, type ReliabilityStrike } from '@/services/userService';

import { useThemedPalette, createThemedStyles, type ThemedPalette } from '@/components/shared/themedPalette';
const TONES = {
  emerald: { fg: '#10B981', bg: 'rgba(16,185,129,0.15)' },
  amber: { fg: '#F59E0B', bg: 'rgba(245,158,11,0.15)' },
  rose: { fg: '#F43F5E', bg: 'rgba(244,63,94,0.15)' },
};

export default function ReliabilityPanel({ userId }: { userId: string }) {
  const styles = useStyles();
  const [score, setScore] = useState<ReliabilityScore | null>(null);
  const [strikes, setStrikes] = useState<ReliabilityStrike[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setScore(null);
    setStrikes([]);
    fetchReliability(userId).then((res) => {
      if (cancelled) return;
      // Web fails quiet: an unavailable score renders as a clean 100.
      setScore(res.score);
      setStrikes(res.strikes);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (loading) return <Skeleton height={80} borderRadius={16} />;

  // No events yet → clean 100 with zero strikes (web).
  const value = score?.score ?? 100;
  const strikeCount = score?.strike_count ?? 0;
  const tone = TONES[value >= 90 ? 'emerald' : value >= 70 ? 'amber' : 'rose'];
  const Icon = strikeCount > 0 ? AlertTriangle : ShieldCheck;

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.left}>
          <View style={[styles.iconWrap, { backgroundColor: tone.bg }]}>
            <Icon size={20} color={tone.fg} />
          </View>
          <View>
            <Text style={styles.label}>Reliability Score</Text>
            <Text style={styles.value}>
              {value}
              <Text style={styles.outOf}>/100</Text>
            </Text>
          </View>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.label}>Strikes (12m)</Text>
          <Text style={[styles.value, strikeCount > 0 && { color: '#F43F5E' }]}>{strikeCount}</Text>
        </View>
      </View>

      {score?.last_strike_at ? (
        <Text style={styles.meta}>Last strike {new Date(score.last_strike_at).toLocaleDateString()}</Text>
      ) : null}

      {strikes.length > 0 && (
        <View style={styles.strikes}>
          <Text style={styles.label}>Strike history</Text>
          {strikes.map((s) => (
            <View key={s.id} style={[styles.strike, s.is_overturned && styles.strikeOverturned]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.strikeNote, s.is_overturned && styles.strikeNoteOverturned]}>
                  {s.note || 'Reliability strike'}
                </Text>
                <Text style={styles.meta}>{new Date(s.created_at).toLocaleDateString()}</Text>
              </View>
              {s.is_overturned ? (
                <View style={styles.overturned}>
                  <Check size={12} color="#10B981" />
                  <Text style={styles.overturnedText}>Overturned</Text>
                </View>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const makeStyles = (tp: ThemedPalette) => StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tp.line(0.08),
    backgroundColor: tp.fill(0.04),
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  left: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  label: { color: tp.accent('#94A3B8'), fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
  value: { color: tp.text, fontSize: 22, fontWeight: '900' },
  outOf: { color: tp.accent('#94A3B8'), fontSize: 13, fontWeight: '700' },
  meta: { color: tp.accent('#94A3B8'), fontSize: 11, marginTop: 4 },
  strikes: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: tp.line(0.08), gap: 8 },
  strike: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tp.line(0.08),
    backgroundColor: tp.fill(0.03),
  },
  strikeOverturned: { borderColor: 'rgba(16,185,129,0.25)', backgroundColor: 'rgba(16,185,129,0.06)' },
  strikeNote: { color: tp.accent('#E2E8F0'), fontSize: 12, fontWeight: '700' },
  strikeNoteOverturned: { color: '#10B981', textDecorationLine: 'line-through' },
  overturned: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  overturnedText: { color: '#10B981', fontSize: 10, fontWeight: '900' },
});
const useStyles = createThemedStyles(makeStyles);
