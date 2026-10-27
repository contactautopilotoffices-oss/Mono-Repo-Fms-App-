import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface TicketEditModalProps {
  visible: boolean;
  isDark: boolean;
  initialTitle: string;
  initialDescription: string;
  saving: boolean;
  error?: string | null;
  onClose: () => void;
  /** Called with trimmed values; title is never empty. */
  onSave: (title: string, description: string) => void;
}

/** Title / description editor, like web TicketsView's edit modal (PATCH title + description). */
export default function TicketEditModal({
  visible, isDark, initialTitle, initialDescription, saving, error, onClose, onSave,
}: TicketEditModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState(initialDescription);

  // Reset the fields each time the modal opens for a ticket
  useEffect(() => {
    if (visible) {
      setTitle(initialTitle);
      setDescription(initialDescription);
    }
  }, [visible, initialTitle, initialDescription]);

  const textPrimary = isDark ? '#F0F4F8' : '#1A2332';
  const textSecondary = isDark ? '#A0AEC0' : '#64748B';
  const inputStyle = {
    borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#E2E8F0',
    backgroundColor: isDark ? '#2D3748' : '#F8FAFC',
    color: textPrimary,
  };
  const canSave = title.trim().length > 0 && !saving;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={styles.overlay}>
          <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={saving ? undefined : onClose} />
          <View style={[styles.sheet, { backgroundColor: isDark ? '#1E2633' : '#FFF' }]}>
            <View style={[styles.handle, { backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)' }]} />
            <View style={styles.headerRow}>
              <Text style={[styles.heading, { color: textPrimary }]}>Edit Request</Text>
              <TouchableOpacity onPress={onClose} disabled={saving}>
                <Ionicons name="close" size={22} color={textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { color: textSecondary }]}>Title</Text>
            <TextInput
              style={[styles.input, inputStyle]}
              value={title}
              onChangeText={setTitle}
              placeholder="Request title"
              placeholderTextColor={isDark ? '#64748B' : '#CBD5E1'}
              editable={!saving}
            />

            <Text style={[styles.label, { color: textSecondary, marginTop: 16 }]}>Description</Text>
            <TextInput
              style={[styles.input, styles.textArea, inputStyle]}
              value={description}
              onChangeText={setDescription}
              placeholder="Describe the issue"
              placeholderTextColor={isDark ? '#64748B' : '#CBD5E1'}
              multiline
              editable={!saving}
            />

            {!!error && <Text style={styles.error}>{error}</Text>}

            <View style={[styles.actions, { borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}>
              <TouchableOpacity
                style={[styles.btn, { flex: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : '#F1F5F9' }]}
                onPress={onClose}
                disabled={saving}
              >
                <Text style={{ color: '#64748B', fontWeight: '700', fontSize: 14 }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btn, { flex: 1.5, backgroundColor: '#7CB9A8', opacity: canSave ? 1 : 0.5 }]}
                onPress={() => canSave && onSave(title.trim(), description.trim())}
                disabled={!canSave}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 14 }}>Save Changes</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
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
  label: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  textArea: { height: 120, textAlignVertical: 'top' },
  error: { color: '#EF4444', fontSize: 12, fontWeight: '700', marginTop: 12 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 16, paddingTop: 12, borderTopWidth: 1 },
  btn: { paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
});
