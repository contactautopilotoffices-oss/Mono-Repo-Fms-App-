// @ts-nocheck
/**
 * Procurement "Vendor Requests" tab — port of web ProcurementVendorTicketsTab.tsx:
 * tickets tagged by property admins as needing an external service vendor, filtered
 * Pending / Arranged / All, with "Mark Vendor Arranged" (or edit the details).
 * The requester email is sent by the DB outbox trigger, as on web.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import SafeBlurView from '@/components/ui/SafeBlurView';
import { listVendorTickets, markTicketVendorArranged, type VendorTicket } from '@/utils/api/mobileApi';

interface Props {
  propertyId?: string;
  organizationId?: string;
  /** Shows the Mark Vendor Arranged action (server re-checks). */
  canArrange: boolean;
  isDark: boolean;
}

type Filter = 'pending' | 'arranged' | 'all';

export default function VendorRequestsTab({ propertyId, organizationId, canArrange, isDark }: Props) {
  const [tickets, setTickets] = useState<VendorTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const textColor = isDark ? '#F1F5F9' : '#0F172A';
  const subtextColor = isDark ? '#94A3B8' : '#64748B';
  const borderColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.05)';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTickets(await listVendorTickets({ propertyId, organizationId }));
    } catch (err: any) {
      console.error('[VendorRequestsTab] load error:', err);
      Alert.alert('Error', err?.message || 'Failed to load vendor requests');
    } finally {
      setLoading(false);
    }
  }, [propertyId, organizationId]);

  useEffect(() => {
    load();
  }, [load]);

  const pendingCount = useMemo(() => tickets.filter(t => t.vendor_procurement_status !== 'vendor_arranged').length, [tickets]);
  const visible = useMemo(
    () =>
      tickets.filter(t => {
        if (filter === 'pending') return t.vendor_procurement_status !== 'vendor_arranged';
        if (filter === 'arranged') return t.vendor_procurement_status === 'vendor_arranged';
        return true;
      }),
    [tickets, filter]
  );

  const submit = async (ticket: VendorTicket) => {
    setSubmitting(true);
    try {
      const res = await markTicketVendorArranged(ticket.id, details.trim());
      setSelectedId(null);
      setDetails('');
      Alert.alert('Done', res?.message || 'Vendor marked as arranged.');
      await load();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update vendor status');
    } finally {
      setSubmitting(false);
    }
  };

  const filterBtn = (id: Filter, label: string, count?: number) => (
    <TouchableOpacity
      key={id}
      onPress={() => setFilter(id)}
      style={[styles.chip, { borderColor, backgroundColor: filter === id ? '#7CB9A8' : 'transparent' }]}
    >
      <Text style={[styles.chipText, { color: filter === id ? '#FFF' : subtextColor }]}>
        {label}
        {count ? ` (${count})` : ''}
      </Text>
    </TouchableOpacity>
  );

  const renderItem = ({ item: t }: { item: VendorTicket }) => {
    const arranged = t.vendor_procurement_status === 'vendor_arranged';
    const isSelected = selectedId === t.id;
    return (
      <SafeBlurView intensity={isDark ? 40 : 80} tint={isDark ? 'dark' : 'light'} style={[styles.card, { borderColor }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.ticketNo, { color: textColor }]}>{t.ticket_number}</Text>
          <View style={[styles.badge, { backgroundColor: arranged ? 'rgba(16,185,129,0.12)' : 'rgba(245,158,11,0.12)' }]}>
            <Text style={[styles.badgeText, { color: arranged ? '#10B981' : '#F59E0B' }]}>
              {arranged ? 'Vendor Arranged' : 'Pending'}
            </Text>
          </View>
        </View>
        <Text style={[styles.title, { color: textColor }]}>{t.title}</Text>
        <Text style={[styles.meta, { color: subtextColor }]}>
          {t.property?.name || ''}
          {t.floor_number ? ` • Floor ${t.floor_number}` : ''}
          {t.location ? ` • ${t.location}` : ''}
        </Text>
        {!!t.vendor_procurement_note && (
          <View style={[styles.noteBox, { borderColor }]}>
            <Text style={[styles.noteLabel, { color: subtextColor }]}>VENDOR REQUIREMENT</Text>
            <Text style={[styles.noteText, { color: textColor }]}>{t.vendor_procurement_note}</Text>
            <Text style={[styles.meta, { color: subtextColor, marginTop: 4 }]}>
              Tagged by {t.tagged_by_user?.full_name || t.creator?.full_name || 'Unknown'}
              {t.vendor_tagged_at ? ` • ${new Date(t.vendor_tagged_at).toLocaleString()}` : ''}
            </Text>
          </View>
        )}
        {arranged && !!t.vendor_arranged_details && (
          <View style={[styles.noteBox, { borderColor: 'rgba(16,185,129,0.3)' }]}>
            <Text style={[styles.noteLabel, { color: '#10B981' }]}>ARRANGED DETAILS</Text>
            <Text style={[styles.noteText, { color: textColor }]}>{t.vendor_arranged_details}</Text>
            {!!t.vendor_arranged_at && (
              <Text style={[styles.meta, { color: subtextColor, marginTop: 4 }]}>{new Date(t.vendor_arranged_at).toLocaleString()}</Text>
            )}
          </View>
        )}

        {isSelected && (
          <View style={{ marginTop: 10 }}>
            <TextInput
              style={[styles.input, { borderColor, color: textColor, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F8FAFC' }]}
              placeholder="Vendor name, contact, visit date / time…"
              placeholderTextColor="#94A3B8"
              multiline
              value={details}
              onChangeText={setDetails}
            />
          </View>
        )}

        <View style={styles.actions}>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: isDark ? '#475569' : '#64748B' }]}
            onPress={() => router.push(`/property/${t.property_id || t.property?.id || propertyId}/tickets/${t.id}`)}
          >
            <Text style={styles.btnText}>View Ticket</Text>
          </TouchableOpacity>
          {canArrange &&
            (isSelected ? (
              <>
                <TouchableOpacity style={[styles.btn, { backgroundColor: '#94A3B8' }]} onPress={() => setSelectedId(null)}>
                  <Text style={styles.btnText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={submitting}
                  style={[styles.btn, { backgroundColor: '#10B981', opacity: submitting ? 0.6 : 1 }]}
                  onPress={() => submit(t)}
                >
                  {submitting ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.btnText}>Confirm</Text>}
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[styles.btn, { backgroundColor: '#0F172A' }]}
                onPress={() => {
                  setSelectedId(t.id);
                  setDetails(arranged ? t.vendor_arranged_details || '' : '');
                }}
              >
                <Ionicons name="checkmark-circle-outline" size={14} color="#FFF" style={{ marginRight: 6 }} />
                <Text style={styles.btnText}>{arranged ? 'Edit Details' : 'Mark Vendor Arranged'}</Text>
              </TouchableOpacity>
            ))}
        </View>
      </SafeBlurView>
    );
  };

  return (
    <FlatList
      data={visible}
      keyExtractor={t => t.id}
      renderItem={renderItem}
      contentContainerStyle={{ padding: 20, paddingBottom: 60 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#7CB9A8" />}
      ListHeaderComponent={
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          {filterBtn('pending', 'Pending Arrangement', pendingCount)}
          {filterBtn('arranged', 'Arranged')}
          {filterBtn('all', 'All')}
        </View>
      }
      ListEmptyComponent={
        !loading ? (
          <Text style={{ color: subtextColor, textAlign: 'center', marginTop: 20 }}>No vendor requests.</Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1, marginRight: 8 },
  chipText: { fontSize: 12, fontWeight: '700' },
  card: { padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 14, overflow: 'hidden' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketNo: { fontSize: 14, fontWeight: '800' },
  title: { fontSize: 15, fontWeight: '700', marginTop: 6 },
  meta: { fontSize: 12, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  noteBox: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 10 },
  noteLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, marginBottom: 4 },
  noteText: { fontSize: 13, lineHeight: 18 },
  input: { borderWidth: 1, borderRadius: 10, padding: 10, minHeight: 70, textAlignVertical: 'top', fontSize: 14 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10 },
  btnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
});
