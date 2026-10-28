import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { X, Boxes, AlertTriangle } from 'lucide-react-native';
import { stockService, type PropertyStockRow, type StockItemSource } from '@/services/stockService';

interface Props {
  visible: boolean;
  organizationId: string | null;
  onClose: () => void;
  /** Called after a property was switched, so the stock screen can reload. */
  onChanged?: (propertyId: string, to: StockItemSource) => void;
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/**
 * Stock Settings (web StockSettingsPanel): per-property switch between a property's
 * own old stock list and its monthly requisition items. Nothing is matched or copied
 * between the two lists: the old list stays exactly as it is and comes back if the
 * switch is turned off. Only procurement / org super admins / master admins (the
 * server checks this on every call).
 */
export default function StockSettingsModal({ visible, organizationId, onClose, onChanged }: Props) {
  const [rows, setRows] = useState<PropertyStockRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [schemaReady, setSchemaReady] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    const res = await stockService.getOrgStockSettings(organizationId);
    setLoading(false);
    if (!res.success || !res.data) {
      Alert.alert('Error', String(res.error || 'Could not load stock settings'));
      return;
    }
    setRows(res.data.properties);
    setSchemaReady(res.data.schemaReady);
  }, [organizationId]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const applySwitch = async (row: PropertyStockRow, to: StockItemSource) => {
    if (!organizationId) return;
    setSavingId(row.id);
    const res = await stockService.setPropertyStockSource(organizationId, row.id, to);
    setSavingId(null);
    if (!res.success) {
      Alert.alert('Error', String(res.error || 'Could not change the stock list'));
      return;
    }
    Alert.alert(
      'Done',
      to === 'catalog'
        ? `${row.name} now uses requisition items${res.data?.added ? ` (${res.data.added} added)` : ''}`
        : `${row.name} is back on its old stock list`
    );
    await load();
    onChanged?.(row.id, to);
  };

  const confirmSwitch = (row: PropertyStockRow, to: StockItemSource) => {
    const points =
      to === 'catalog'
        ? [
            'Every item this property sees in its monthly requisition becomes its stock list, starting at quantity 0.',
            ...(row.old_item_count > 0
              ? [`The current ${row.old_item_count} items move to an Old Stock tab. Their quantities, QR codes and history are kept, nothing is deleted.`]
              : []),
            'Staff should then enter the current stock and print the new QR codes from the Stock tab.',
          ]
        : [
            'The old item list comes back exactly as it was.',
            'The requisition items and their quantities are kept, just hidden, until you switch again.',
            'Delivery challans cannot be uploaded while the property is on its old list.',
          ];
    Alert.alert(
      to === 'catalog' ? `Switch ${row.name} to requisition items?` : `Switch ${row.name} back to its old list?`,
      points.map((p) => `• ${p}`).join('\n\n'),
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: () => applySwitch(row, to) },
      ]
    );
  };

  const renderRow = ({ item: row }: { item: PropertyStockRow }) => (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={styles.propName} numberOfLines={1}>{row.name}</Text>
        {!!row.code && <Text style={styles.propCode}>{row.code}</Text>}
        {savingId === row.id && <ActivityIndicator size="small" color="#60A5FA" style={{ marginLeft: 6 }} />}
      </View>
      <View style={styles.segment}>
        {(['legacy', 'catalog'] as StockItemSource[]).map((option) => {
          const active = row.item_source === option;
          return (
            <TouchableOpacity
              key={option}
              disabled={savingId === row.id || !schemaReady}
              onPress={() => !active && confirmSwitch(row, option)}
              style={[styles.segmentBtn, active && styles.segmentBtnActive, (savingId === row.id || !schemaReady) && { opacity: 0.5 }]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {option === 'legacy' ? 'Old list' : 'Requisition items'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.metaRow}>
        <Text style={styles.meta}>Old items: {row.old_item_count}</Text>
        <Text style={styles.meta}>Requisition items: {row.requisition_item_count}</Text>
      </View>
      <Text style={styles.metaMuted}>
        Last changed: {row.switched_at ? `${formatDate(row.switched_at)}${row.switched_by ? ` by ${row.switched_by}` : ''}` : 'Never'}
      </Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.iconWrap}>
            <Boxes size={20} color="#60A5FA" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Stock Settings</Text>
            <Text style={styles.subtitle}>Which item list each property counts stock against</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X size={20} color="#9CA3AF" />
          </TouchableOpacity>
        </View>

        <Text style={styles.intro}>
          Requisition items gives the property one stock row for every item it sees in its monthly requisition, starting at 0.
          Its old list is kept untouched in an Old Stock tab and comes back if you switch back.
        </Text>

        {!schemaReady && (
          <View style={styles.warn}>
            <AlertTriangle size={16} color="#FBBF24" />
            <Text style={styles.warnText}>
              The database has not had the stock migration (20261026100001) yet. Switching will work once it is applied.
            </Text>
          </View>
        )}

        {loading && rows.length === 0 ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <ActivityIndicator color="#60A5FA" />
          </View>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(r) => r.id}
            renderItem={renderRow}
            contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 60 }}
            refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor="#60A5FA" />}
            ListEmptyComponent={<Text style={styles.empty}>No properties.</Text>}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B0F19' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 56, paddingBottom: 12 },
  iconWrap: { width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(59,130,246,0.15)', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#FFF', fontSize: 19, fontFamily: 'Poppins-Bold' },
  subtitle: { color: '#9CA3AF', fontSize: 12, fontFamily: 'Urbanist-Medium' },
  closeBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center' },
  intro: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontFamily: 'Urbanist-Medium', lineHeight: 19, paddingHorizontal: 16 },
  warn: { flexDirection: 'row', gap: 8, margin: 16, marginBottom: 0, padding: 12, borderRadius: 14, backgroundColor: 'rgba(245,158,11,0.12)', borderWidth: 1, borderColor: 'rgba(245,158,11,0.3)' },
  warnText: { flex: 1, color: '#FCD34D', fontSize: 12, fontFamily: 'Urbanist-Medium' },
  card: { backgroundColor: 'rgba(255,255,255,0.03)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', padding: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  propName: { flexShrink: 1, color: '#FFF', fontSize: 15, fontFamily: 'Urbanist-Bold' },
  propCode: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontFamily: 'Urbanist-Medium' },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 12, padding: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: 'rgba(59,130,246,0.25)' },
  segmentText: { color: 'rgba(255,255,255,0.55)', fontSize: 12, fontFamily: 'Urbanist-Bold' },
  segmentTextActive: { color: '#93C5FD' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  meta: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontFamily: 'Urbanist-SemiBold' },
  metaMuted: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontFamily: 'Urbanist-Medium', marginTop: 4 },
  empty: { color: 'rgba(255,255,255,0.45)', textAlign: 'center', paddingVertical: 40, fontFamily: 'Urbanist-Medium' },
});
