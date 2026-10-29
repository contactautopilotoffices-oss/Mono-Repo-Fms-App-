/**
 * Tag Procurement (Vendor Needed) — mobile version of the web ticket page control.
 * Shows the vendor-request status card when a ticket is tagged, and a modal to
 * tag / edit / remove the request (POST/DELETE /api/tickets/:id/tag-vendor).
 * Hidden for requester roles, same as web.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppSheet from '@/components/ui/AppSheet';
import { toast } from '@/lib/toast';
import { getProcurementUsers, removeTicketVendorTag, tagTicketVendor } from '@/utils/api/mobileApi';

interface Props {
  ticket: {
    id: string;
    property_id: string;
    organization_id?: string | null;
    needs_vendor_procurement?: boolean | null;
    vendor_procurement_status?: string | null;
    vendor_procurement_note?: string | null;
    vendor_arranged_details?: string | null;
    assigned_procurement_user_id?: string | null;
  };
  canTag: boolean;
  isDark: boolean;
  textPrimary: string;
  textSecondary: string;
  cardBg: string;
  borderColor: string;
  onChanged: () => void;
}

export default function VendorProcurementCard({
  ticket,
  canTag,
  isDark,
  textPrimary,
  textSecondary,
  cardBg,
  borderColor,
  onChanged,
}: Props) {
  const [showModal, setShowModal] = useState(false);
  const [note, setNote] = useState('');
  const [procurementUserId, setProcurementUserId] = useState<string | null>(null);
  const [procurementUsers, setProcurementUsers] = useState<Array<{ id: string; full_name: string }>>([]);
  const [submitting, setSubmitting] = useState(false);

  const isTagged = Boolean(ticket.needs_vendor_procurement);
  const isArranged = ticket.vendor_procurement_status === 'vendor_arranged';
  const accent = isArranged ? '#10B981' : '#F59E0B';

  useEffect(() => {
    if (!showModal) return;
    getProcurementUsers({ propertyId: ticket.property_id, organizationId: ticket.organization_id ?? undefined })
      .then((users) => setProcurementUsers(users ?? []))
      .catch(() => setProcurementUsers([]));
  }, [showModal, ticket.property_id, ticket.organization_id]);

  const openModal = () => {
    setNote(ticket.vendor_procurement_note || '');
    setProcurementUserId(ticket.assigned_procurement_user_id ?? null);
    setShowModal(true);
  };

  const submittingRef = React.useRef(false);
  const submit = async () => {
    if (!note.trim() || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await tagTicketVendor(ticket.id, note.trim(), procurementUserId);
      setShowModal(false);
      toast.success(isTagged ? 'Vendor request updated' : 'Tagged Procurement for vendor');
      onChanged();
    } catch (err: any) {
      toast.fromError(err, "Couldn't tag procurement.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const remove = () => {
    Alert.alert('Remove vendor request?', 'This cancels the request to Procurement for an external vendor.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setSubmitting(true);
          try {
            await removeTicketVendorTag(ticket.id);
            setShowModal(false);
            toast.success('Vendor procurement request removed');
            onChanged();
          } catch (err: any) {
            toast.fromError(err, "Couldn't remove the vendor request.");
          } finally {
            setSubmitting(false);
          }
        },
      },
    ]);
  };

  if (!canTag && !isTagged) return null;

  return (
    <View style={{ gap: 12 }}>
      {isTagged && (
        <View
          style={{
            borderRadius: 16,
            borderWidth: 1,
            padding: 16,
            backgroundColor: isArranged ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)',
            borderColor: isArranged ? 'rgba(16,185,129,0.3)' : 'rgba(245,158,11,0.3)',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons name={isArranged ? 'checkmark-circle' : 'time-outline'} size={20} color={accent} />
              <Text style={{ fontSize: 13, fontWeight: '800', color: accent, flexShrink: 1 }}>
                {isArranged ? 'Vendor Arranged by Procurement' : 'Vendor Arrangement Requested'}
              </Text>
            </View>
            <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: isArranged ? 'rgba(16,185,129,0.15)' : 'rgba(245,158,11,0.15)' }}>
              <Text style={{ fontSize: 10, fontWeight: '800', color: accent, textTransform: 'uppercase' }}>
                {isArranged ? 'Arranged' : 'Pending Vendor'}
              </Text>
            </View>
          </View>
          <Text style={{ fontSize: 13, color: textSecondary, lineHeight: 19 }}>
            {isArranged
              ? ticket.vendor_arranged_details || 'Procurement team has arranged an external vendor for this ticket.'
              : ticket.vendor_procurement_note || 'Tagged for Procurement to arrange an external service vendor.'}
          </Text>
        </View>
      )}

      {canTag && (
        <TouchableOpacity
          onPress={openModal}
          activeOpacity={0.8}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingVertical: 12,
            borderRadius: 12,
            borderWidth: 1,
            backgroundColor: isTagged ? 'rgba(245,158,11,0.15)' : 'rgba(245,158,11,0.08)',
            borderColor: 'rgba(245,158,11,0.35)',
          }}
        >
          <Ionicons name="bag-handle-outline" size={18} color="#F59E0B" />
          <Text style={{ fontSize: 12, fontWeight: '800', color: '#F59E0B', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {isTagged ? 'Edit Vendor Request' : 'Tag Procurement (Vendor Needed)'}
          </Text>
        </TouchableOpacity>
      )}

      <AppSheet
        visible={showModal}
        onClose={() => setShowModal(false)}
        title="Tag Procurement for Vendor"
        dismissible={!submitting}
        footer={
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {isTagged && (
                <TouchableOpacity
                  onPress={remove}
                  disabled={submitting}
                  style={{ flex: 1, paddingVertical: 14, alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)' }}
                >
                  <Text style={{ color: '#EF4444', fontWeight: '800', fontSize: 14 }}>Remove</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={submit}
                disabled={submitting || !note.trim()}
                style={{ flex: 1.5, paddingVertical: 14, alignItems: 'center', borderRadius: 14, backgroundColor: '#F59E0B', opacity: submitting || !note.trim() ? 0.6 : 1 }}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>{isTagged ? 'Update Request' : 'Tag Procurement'}</Text>
                )}
              </TouchableOpacity>
            </View>
        }
      >
              <Text style={{ fontSize: 12, fontWeight: '700', color: textSecondary, marginBottom: 6 }}>What vendor or service is needed? *</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="e.g. AC technician needed to replace compressor"
                placeholderTextColor={textSecondary}
                multiline
                style={{
                  minHeight: 96,
                  textAlignVertical: 'top',
                  borderWidth: 1,
                  borderColor,
                  borderRadius: 12,
                  padding: 12,
                  color: textPrimary,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F8FAFC',
                }}
              />

              <Text style={{ fontSize: 12, fontWeight: '700', color: textSecondary, marginTop: 16, marginBottom: 6 }}>
                Assign to procurement user (optional)
              </Text>
              {procurementUsers.length === 0 ? (
                <Text style={{ fontSize: 12, color: textSecondary }}>No procurement users found — the procurement team will be notified.</Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {[{ id: '', full_name: 'Any procurement user' }, ...procurementUsers].map((u) => {
                    const selected = (procurementUserId ?? '') === u.id;
                    return (
                      <TouchableOpacity
                        key={u.id || 'any'}
                        onPress={() => setProcurementUserId(u.id || null)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          padding: 10,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: selected ? '#F59E0B' : borderColor,
                          backgroundColor: selected ? 'rgba(245,158,11,0.1)' : 'transparent',
                        }}
                      >
                        <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={18} color={selected ? '#F59E0B' : textSecondary} />
                        <Text style={{ color: textPrimary, fontSize: 14 }}>{u.full_name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
      </AppSheet>
    </View>
  );
}
