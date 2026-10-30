import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { LoadingState, ErrorState } from '@/components/ui/StateViews';
import PressableScale from '@/components/ui/PressableScale';
import { toast } from '@/lib/toast';
import { haptics } from '@/lib/haptics';
import { hrService, HRComment } from '@/services/hrService';

export default function HRTicketDetailScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const { ticketId } = useLocalSearchParams<{ ticketId: string }>();

  // ─── React Query Cached Detail ─────────────────────────────────────────────
  const detailKey = ['hr', 'ticket', ticketId] as const;
  const {
    data: detailData,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useServerQuery(detailKey, () => hrService.getTicket(ticketId!), {
    enabled: !!ticketId,
  });

  const ticket = detailData?.ticket;
  const canUpdate = Boolean(detailData?.canUpdate);

  const [localComments, setLocalComments] = useState<HRComment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const allComments = [...(ticket?.comments || []), ...localComments];

  const handleSendComment = async () => {
    if (!ticketId || !newComment.trim() || submittingComment) return;
    setSubmittingComment(true);
    haptics.tap();
    try {
      const created = await hrService.addComment(ticketId, newComment.trim());
      setLocalComments((prev) => [...prev, created]);
      setNewComment('');
      toast.success('Message sent');
    } catch (err) {
      toast.fromError(err, 'Failed to post message');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleStatusChange = async (nextStatus: 'open' | 'in_progress' | 'escalated' | 'resolved' | 'closed') => {
    if (!ticketId || updatingStatus) return;
    setUpdatingStatus(true);
    haptics.tap();
    try {
      await hrService.updateTicket(ticketId, { status: nextStatus });
      await refetch();
      toast.success(`Ticket marked as ${nextStatus.replace('_', ' ')}`);
    } catch (err) {
      toast.fromError(err, 'Failed to update ticket status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (isLoading && !ticket) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={isDark ? '#F1F5F9' : '#0F172A'} />
          </TouchableOpacity>
        </View>
        <View style={{ padding: 16 }}>
          <LoadingState variant="detail" />
        </View>
      </SafeAreaView>
    );
  }

  if (isError || !ticket) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={isDark ? '#F1F5F9' : '#0F172A'} />
          </TouchableOpacity>
        </View>
        <ErrorState
          error={error}
          fallback="Ticket details not found"
          onRetry={() => refetch()}
          retrying={isFetching}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: isDark ? '#1E293B' : '#E2E8F0' }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={isDark ? '#F1F5F9' : '#0F172A'} />
          </TouchableOpacity>
          <View style={styles.headerTitleBox}>
            <Text style={[styles.headerNum, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              {ticket.ticket_number}
            </Text>
          </View>
          <View style={[styles.statusChip, { backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' }]}>
            <Text style={styles.statusChipText}>{ticket.status?.toUpperCase()}</Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* Main Card */}
          <View
            style={[
              styles.card,
              { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0' },
            ]}
          >
            <Text style={[styles.subject, { color: isDark ? '#F1F5F9' : '#0F172A' }]}>
              {ticket.subject}
            </Text>

            <View style={styles.metaRow}>
              <View style={styles.tag}>
                <Text style={styles.tagLabel}>Priority:</Text>
                <Text style={[styles.tagValue, { color: '#F97316' }]}>
                  {ticket.priority?.toUpperCase()}
                </Text>
              </View>

              {ticket.category?.category_name && (
                <View style={styles.tag}>
                  <Text style={styles.tagLabel}>Category:</Text>
                  <Text style={styles.tagValue}>{ticket.category.category_name}</Text>
                </View>
              )}
            </View>

            {ticket.is_confidential && (
              <View style={[styles.pillAlert, { backgroundColor: isDark ? '#3B0764' : '#F3E8FF' }]}>
                <Ionicons name="lock-closed" size={14} color="#A855F7" />
                <Text style={[styles.pillAlertText, { color: '#A855F7' }]}>
                  Confidential: Restricted to designated HR authorities
                </Text>
              </View>
            )}

            {ticket.is_anonymous && (
              <View style={[styles.pillAlert, { backgroundColor: isDark ? '#1F2937' : '#F3F4F6' }]}>
                <Ionicons name="eye-off" size={14} color="#6B7280" />
                <Text style={[styles.pillAlertText, { color: '#6B7280' }]}>
                  Anonymous Feedback: Submitter identity is masked
                </Text>
              </View>
            )}

            <Text style={[styles.descTitle, { color: isDark ? '#94A3B8' : '#64748B' }]}>
              Description
            </Text>
            <Text style={[styles.description, { color: isDark ? '#E2E8F0' : '#334155' }]}>
              {ticket.description}
            </Text>

            {ticket.sla_due_at && (
              <View style={styles.slaBox}>
                <Ionicons name="time-outline" size={14} color={colors.primary} />
                <Text style={[styles.slaText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
                  SLA Target: {new Date(ticket.sla_due_at).toLocaleDateString()}
                </Text>
              </View>
            )}
          </View>

          {/* HR Action Controls */}
          {canUpdate && (
            <View
              style={[
                styles.actionsCard,
                { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderColor: isDark ? '#334155' : '#E2E8F0' },
              ]}
            >
              <Text style={[styles.actionsTitle, { color: isDark ? '#F1F5F9' : '#0F172A' }]}>
                HR Actions
              </Text>
              <View style={styles.actionBtnsRow}>
                {ticket.status === 'open' && (
                  <PressableScale
                    onPress={() => handleStatusChange('in_progress')}
                    style={[styles.actBtn, { backgroundColor: '#F59E0B' }]}
                  >
                    <Text style={styles.actBtnText}>Start Review</Text>
                  </PressableScale>
                )}

                {ticket.status !== 'resolved' && ticket.status !== 'closed' && (
                  <PressableScale
                    onPress={() => handleStatusChange('resolved')}
                    style={[styles.actBtn, { backgroundColor: '#10B981' }]}
                  >
                    <Text style={styles.actBtnText}>Mark Resolved</Text>
                  </PressableScale>
                )}

                {ticket.status !== 'escalated' && ticket.status !== 'resolved' && ticket.status !== 'closed' && (
                  <PressableScale
                    onPress={() => handleStatusChange('escalated')}
                    style={[styles.actBtn, { backgroundColor: '#EF4444' }]}
                  >
                    <Text style={styles.actBtnText}>Escalate</Text>
                  </PressableScale>
                )}
              </View>
            </View>
          )}

          {/* Comments Section */}
          <View style={styles.commentsSection}>
            <Text style={[styles.sectionTitle, { color: isDark ? '#F1F5F9' : '#0F172A' }]}>
              Discussion ({allComments.length})
            </Text>

            {allComments.map((c, idx) => {
              const senderName = c.sender?.full_name || c.sender_name || 'Staff';
              return (
                <View
                  key={c.id || idx}
                  style={[
                    styles.commentBubble,
                    {
                      backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                      borderColor: isDark ? '#334155' : '#E2E8F0',
                    },
                  ]}
                >
                  <View style={styles.commentHeader}>
                    <Text style={[styles.commentSender, { color: colors.primary }]}>
                      {senderName}
                    </Text>
                    <Text style={[styles.commentTime, { color: isDark ? '#64748B' : '#94A3B8' }]}>
                      {new Date(c.created_at || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  <Text style={[styles.commentText, { color: isDark ? '#E2E8F0' : '#1E293B' }]}>
                    {c.message}
                  </Text>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* Comment input footer */}
        <View style={[styles.inputBar, { backgroundColor: isDark ? '#1E293B' : '#FFFFFF', borderTopColor: isDark ? '#334155' : '#E2E8F0' }]}>
          <TextInput
            placeholder="Type a message to HR..."
            placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
            value={newComment}
            onChangeText={setNewComment}
            style={[styles.textInput, { color: isDark ? '#F1F5F9' : '#0F172A', backgroundColor: isDark ? '#0F172A' : '#F1F5F9' }]}
          />
          <PressableScale
            onPress={handleSendComment}
            disabled={!newComment.trim() || submittingComment}
            style={[styles.sendBtn, { backgroundColor: colors.primaryFill, opacity: newComment.trim() ? 1 : 0.5 }]}
          >
            {submittingComment ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="send" size={16} color="#FFFFFF" />
            )}
          </PressableScale>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backButton: { padding: 4 },
  headerTitleBox: { flex: 1, marginLeft: 12 },
  headerNum: { fontSize: 15, fontWeight: '700' },
  statusChip: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  statusChipText: { fontSize: 11, fontWeight: '700', color: '#3B82F6' },
  scrollContent: { padding: 16, paddingBottom: 32 },
  card: { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  subject: { fontSize: 18, fontWeight: '800', marginBottom: 12 },
  metaRow: { flexDirection: 'row', gap: 16, marginBottom: 12 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tagLabel: { fontSize: 12, color: '#94A3B8' },
  tagValue: { fontSize: 12, fontWeight: '700', color: '#4F6E75' },
  pillAlert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    borderRadius: 8,
    marginBottom: 12,
  },
  pillAlertText: { fontSize: 12, fontWeight: '500' },
  descTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', marginBottom: 6 },
  description: { fontSize: 14, lineHeight: 22, marginBottom: 12 },
  slaBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(150,150,150,0.2)',
  },
  slaText: { fontSize: 12 },
  actionsCard: { padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  actionsTitle: { fontSize: 13, fontWeight: '700', marginBottom: 10 },
  actionBtnsRow: { flexDirection: 'row', gap: 10 },
  actBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  commentsSection: { gap: 10 },
  sectionTitle: { fontSize: 14, fontWeight: '700', marginBottom: 4 },
  commentBubble: { padding: 12, borderRadius: 10, borderWidth: 1 },
  commentHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  commentSender: { fontSize: 12, fontWeight: '700' },
  commentTime: { fontSize: 11 },
  commentText: { fontSize: 13, lineHeight: 18 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    gap: 8,
  },
  textInput: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    paddingHorizontal: 16,
    fontSize: 14,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#4F6E75',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
