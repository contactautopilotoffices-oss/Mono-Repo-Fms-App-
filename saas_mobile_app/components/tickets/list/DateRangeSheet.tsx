import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CustomDatePicker } from '@/components/shared/CustomDatePicker';
import { Colors } from '@/constants/Colors';

interface DateRangeSheetProps {
  visible: boolean;
  isDark: boolean;
  colors: typeof Colors.light;
  /** YYYY-MM-DD or '' */
  initialFrom: string;
  initialTo: string;
  onClose: () => void;
  /** Either side may be '' (open-ended), like web's dateFrom / dateTo inputs. */
  onApply: (from: string, to: string) => void;
}

/** Today's calendar date in IST, YYYY-MM-DD. */
export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function prettyDate(d: string): string {
  if (!d) return 'Any';
  const [y, m, day] = d.split('-').map(Number);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/**
 * Custom From / To picker for the Requests list (web TicketsView date inputs).
 * The caller turns the plain dates into IST day boundaries.
 */
export default function DateRangeSheet({
  visible, isDark, colors, initialFrom, initialTo, onClose, onApply,
}: DateRangeSheetProps) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);

  useEffect(() => {
    if (visible) {
      setFrom(initialFrom);
      setTo(initialTo);
      setPicking(null);
    }
  }, [visible, initialFrom, initialTo]);

  const today = istToday();
  const textPrimary = isDark ? '#F0F4F8' : '#1A2332';
  const textSecondary = isDark ? '#A0AEC0' : '#64748B';

  const Field = ({ which, label, value }: { which: 'from' | 'to'; label: string; value: string }) => {
    const active = picking === which;
    return (
      <TouchableOpacity
        style={[styles.field, {
          borderColor: active || value ? '#7CB9A8' : (isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0'),
          backgroundColor: isDark ? '#2D3748' : '#F8FAFC',
        }]}
        onPress={() => setPicking(active ? null : which)}
        activeOpacity={0.7}
      >
        <Text style={[styles.fieldLabel, { color: textSecondary }]}>{label}</Text>
        <View style={styles.fieldValueRow}>
          <Ionicons name="calendar-outline" size={14} color={value ? '#7CB9A8' : textSecondary} />
          <Text style={[styles.fieldValue, { color: value ? textPrimary : textSecondary }]}>{prettyDate(value)}</Text>
          {!!value && (
            <TouchableOpacity
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={() => (which === 'from' ? setFrom('') : setTo(''))}
            >
              <Ionicons name="close-circle" size={15} color={textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: isDark ? '#1E2633' : '#FFF' }]}>
          <View style={[styles.handle, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }]} />
          <View style={styles.headerRow}>
            <Text style={[styles.heading, { color: textPrimary }]}>Custom Date Range</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 520 }}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Field which="from" label="From" value={from} />
              <Field which="to" label="To" value={to} />
            </View>

            {/* Keyed so the calendar opens on the selected month each time */}
            <CustomDatePicker
              key={`from-${picking === 'from'}`}
              visible={picking === 'from'}
              selectedDate={from || to || today}
              onSelect={(d) => {
                const max = to && to < today ? to : today;
                setFrom(d > max ? max : d);
              }}
              onClose={() => setPicking(null)}
              colors={colors}
            />
            <CustomDatePicker
              key={`to-${picking === 'to'}`}
              visible={picking === 'to'}
              selectedDate={to || from || today}
              onSelect={(d) => {
                let next = d > today ? today : d;
                if (from && next < from) next = from;
                setTo(next);
              }}
              onClose={() => setPicking(null)}
              colors={colors}
            />
          </ScrollView>

          <View style={[styles.actions, { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}>
            <TouchableOpacity
              style={[styles.btn, { flex: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9' }]}
              onPress={() => { setFrom(''); setTo(''); }}
            >
              <Text style={{ color: '#64748B', fontWeight: '700', fontSize: 14 }}>Clear</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { flex: 1.5, backgroundColor: '#7CB9A8' }]}
              onPress={() => onApply(from, to)}
            >
              <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 34,
  },
  handle: { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  heading: { fontSize: 18, fontWeight: '800' },
  field: { flex: 1, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  fieldLabel: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  fieldValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fieldValue: { flex: 1, fontSize: 14, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 12, marginTop: 16, paddingTop: 12, borderTopWidth: 1 },
  btn: { paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
});
