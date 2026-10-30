import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Switch,
  ActivityIndicator,
  Modal,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import PressableScale from '@/components/ui/PressableScale';
import { toast } from '@/lib/toast';
import { haptics } from '@/lib/haptics';
import { hrService, HRCategory } from '@/services/hrService';
import { serverApi } from '@/lib/serverApi';
import { getCurrentUserId } from '@/utils/supabase/mobile-auth';

type TicketType = 'grievance' | 'hr_query' | 'confidential_feedback' | 'anonymous_feedback';
type Priority = 'low' | 'medium' | 'high' | 'urgent';

interface TicketTypeConfig {
  id: TicketType;
  label: string;
  sub: string;
  icon: keyof typeof Ionicons.glyphMap;
  description: string;
  target: string;
  sla: string;
}

const TICKET_TYPES: TicketTypeConfig[] = [
  {
    id: 'grievance',
    label: 'Employee Grievance',
    sub: 'L1 Manager / HOD',
    icon: 'alert-circle-outline',
    description: 'Workplace issues, interpersonal disputes, compensation disputes, or team escalations.',
    target: 'Reporting Manager / HOD (Level 1) with auto-escalation to HR',
    sla: '3 Working Days',
  },
  {
    id: 'hr_query',
    label: 'HR Query',
    sub: 'Payroll, Leave, Benefits',
    icon: 'help-circle-outline',
    description: 'General questions on attendance, leaves, payslips, benefits, policies, or employment verification.',
    target: 'HR Operations Team (Direct)',
    sla: '2 Working Days',
  },
  {
    id: 'confidential_feedback',
    label: 'Confidential Feedback',
    sub: 'Director Channel',
    icon: 'shield-checkmark-outline',
    description: 'High-sensitivity workplace ethics, whistleblowing, harassment, or executive governance concerns.',
    target: 'Authorized Directors Only (Zero Manager / General HR Access)',
    sla: 'Strict Confidentiality',
  },
  {
    id: 'anonymous_feedback',
    label: 'Anonymous Feedback',
    sub: 'Identity Masked',
    icon: 'eye-off-outline',
    description: 'Open suggestions, culture feedback, or issues submitted with employee identity 100% masked.',
    target: 'HR Leadership with Masked Identity Profile',
    sla: 'Standard Review',
  },
];

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'low', label: 'LOW' },
  { id: 'medium', label: 'MEDIUM' },
  { id: 'high', label: 'HIGH' },
  { id: 'urgent', label: 'URGENT' },
];

const EMPTY_CATS: HRCategory[] = [];

export default function CreateHRTicketScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  // 1. Fetch categories
  const { data: categories = EMPTY_CATS, isLoading: loadingCats } = useServerQuery(
    ['hr', 'categories'],
    () => hrService.getCategories()
  );

  // Form state
  const [ticketType, setTicketType] = useState<TicketType>('grievance');
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [isConfidential, setIsConfidential] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [attachmentUrls, setAttachmentUrls] = useState<string[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);

  // 2. Filter categories dynamically based on selected ticket type
  const filteredCategories = useMemo(() => {
    return categories.filter((c) => {
      if (ticketType === 'confidential_feedback') {
        return c.ticket_type === 'confidential_feedback' || Boolean(c.is_confidential);
      }
      if (ticketType === 'anonymous_feedback') {
        return c.ticket_type === 'anonymous_feedback' || Boolean(c.is_anonymous);
      }
      return c.ticket_type === ticketType;
    });
  }, [categories, ticketType]);

  // 3. Auto-select category if there is only 1 option; validate existing selection
  useEffect(() => {
    if (filteredCategories.length === 1) {
      setSelectedCatId(filteredCategories[0].id);
    } else if (filteredCategories.length > 1) {
      if (!selectedCatId || !filteredCategories.some((c) => c.id === selectedCatId)) {
        setSelectedCatId(filteredCategories[0].id);
      }
    } else {
      setSelectedCatId('');
    }
  }, [ticketType, filteredCategories, selectedCatId]);

  // Handle switching ticket type
  const handleSelectType = (newType: TicketType) => {
    haptics.select();
    setTicketType(newType);
    setIsConfidential(newType === 'confidential_feedback');
    setIsAnonymous(newType === 'anonymous_feedback');

    const matched = categories.filter((c) => {
      if (newType === 'confidential_feedback') {
        return c.ticket_type === 'confidential_feedback' || Boolean(c.is_confidential);
      }
      if (newType === 'anonymous_feedback') {
        return c.ticket_type === 'anonymous_feedback' || Boolean(c.is_anonymous);
      }
      return c.ticket_type === newType;
    });

    if (matched.length === 1) {
      setSelectedCatId(matched[0].id);
    } else if (matched.length > 1) {
      setSelectedCatId(matched[0].id);
    } else {
      setSelectedCatId('');
    }
  };

  // Handle file/image attachment
  const handlePickAttachment = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: false,
      });

      if (res.canceled || !res.assets || res.assets.length === 0) return;

      const asset = res.assets[0];
      setUploadingAttachment(true);
      haptics.tap();

      const currentId = await getCurrentUserId();
      const userId = currentId || 'anonymous';
      const ext = (asset.uri.split('.').pop() || 'jpg').toLowerCase();
      const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
      const storagePath = `${userId}/${fileName}`;

      const uploadResult = await serverApi.uploadFile(
        'hr-ticket-attachments',
        storagePath,
        { uri: asset.uri, name: fileName, type: asset.mimeType || 'image/jpeg' },
        asset.mimeType || 'image/jpeg'
      );

      if (uploadResult.error) {
        toast.error(`Upload failed: ${uploadResult.error.message}`);
      } else {
        const publicUrl = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/storage/v1/object/public/hr-ticket-attachments/${storagePath}`;
        setAttachmentUrls((prev) => [...prev, publicUrl]);
        toast.success('Attachment added');
      }
    } catch (err) {
      toast.fromError(err, 'Could not attach image');
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleRemoveAttachment = (idx: number) => {
    haptics.tap();
    setAttachmentUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    if (!subject.trim()) {
      toast.warning('Please enter a ticket subject.');
      return;
    }
    if (!description.trim()) {
      toast.warning('Please enter a detailed description.');
      return;
    }

    setSubmitting(true);
    haptics.tap();
    try {
      const created = await hrService.createTicket({
        category_id: selectedCatId || undefined,
        ticket_type: ticketType,
        subject: subject.trim(),
        description: description.trim(),
        priority,
        is_confidential: isConfidential || ticketType === 'confidential_feedback',
        is_anonymous: isAnonymous || ticketType === 'anonymous_feedback',
        attachment_urls: attachmentUrls.length > 0 ? attachmentUrls : undefined,
      });

      await queryClient.invalidateQueries({ queryKey: ['hr', 'tickets'] });
      toast.success(`Ticket ${created.ticket_number} created successfully`);
      router.replace(`/hr/${created.id}` as never);
    } catch (err) {
      toast.fromError(err, 'Failed to create HR ticket');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="close" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            New HR Request / Grievance
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
            Submit Grievance, Query, Confidential or Anonymous Feedback
          </Text>
        </View>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* 1. Request Type Selector Header */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
            Select Request Type *
          </Text>
          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              setShowGuideModal(true);
            }}
            style={[
              styles.guideBadgeBtn,
              {
                backgroundColor: isDark ? 'rgba(112, 143, 150, 0.15)' : 'rgba(90, 122, 129, 0.1)',
                borderColor: colors.primary,
              },
            ]}
          >
            <Ionicons name="information-circle-outline" size={14} color={colors.primary} />
            <Text style={[styles.guideBadgeText, { color: colors.primary }]}>Type Guide (i)</Text>
          </TouchableOpacity>
        </View>

        {/* 2. Request Type Cards Grid (4 Types) */}
        <View style={styles.typeGrid}>
          {TICKET_TYPES.map((type) => {
            const isSelected = ticketType === type.id;
            return (
              <PressableScale
                key={type.id}
                onPress={() => handleSelectType(type.id)}
                style={[
                  styles.typeCard,
                  {
                    backgroundColor: isSelected
                      ? isDark
                        ? 'rgba(112, 143, 150, 0.18)'
                        : 'rgba(90, 122, 129, 0.12)'
                      : colors.surface,
                    borderColor: isSelected ? colors.primary : colors.border,
                    borderWidth: isSelected ? 1.5 : 1,
                  },
                ]}
              >
                <View style={styles.typeCardHeader}>
                  <Ionicons
                    name={type.icon}
                    size={18}
                    color={isSelected ? colors.primary : colors.textSecondary}
                  />
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                  )}
                </View>
                <Text
                  style={[
                    styles.typeCardTitle,
                    {
                      color: isSelected ? colors.primary : colors.textPrimary,
                      fontWeight: isSelected ? '700' : '600',
                    },
                  ]}
                  numberOfLines={2}
                >
                  {type.label}
                </Text>
                <Text
                  style={[styles.typeCardSub, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {type.sub}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        {/* 3. Notice Callout Banner for active type */}
        {ticketType === 'grievance' && (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: isDark ? 'rgba(255, 159, 10, 0.12)' : '#FFFBEB',
                borderColor: colors.warning,
              },
            ]}
          >
            <Ionicons name="alert-circle" size={18} color={colors.warning} style={styles.noticeIcon} />
            <Text style={[styles.noticeText, { color: isDark ? '#FCD34D' : '#92400E' }]}>
              <Text style={{ fontWeight: '700' }}>Note: </Text>
              Employee Grievances are assigned to your{' '}
              <Text style={{ fontWeight: '700' }}>Reporting Manager / HOD (Level 1)</Text> with a
              3-working-day resolution TAT before automatically escalating to HR.
            </Text>
          </View>
        )}

        {ticketType === 'hr_query' && (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: isDark ? 'rgba(41, 151, 255, 0.12)' : '#EFF6FF',
                borderColor: colors.info,
              },
            ]}
          >
            <Ionicons name="information-circle" size={18} color={colors.info} style={styles.noticeIcon} />
            <Text style={[styles.noticeText, { color: isDark ? '#93C5FD' : '#1E40AF' }]}>
              <Text style={{ fontWeight: '700' }}>Note: </Text>
              HR Queries (Attendance, Payroll, Leaves, Payslips, Documents, Benefits) are routed
              directly to the <Text style={{ fontWeight: '700' }}>HR Department (Level 1)</Text>.
            </Text>
          </View>
        )}

        {ticketType === 'confidential_feedback' && (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: isDark ? 'rgba(112, 143, 150, 0.15)' : '#F0FDF4',
                borderColor: colors.primary,
              },
            ]}
          >
            <Ionicons name="shield-checkmark" size={18} color={colors.primary} style={styles.noticeIcon} />
            <Text style={[styles.noticeText, { color: isDark ? '#D1FAE5' : '#065F46' }]}>
              <Text style={{ fontWeight: '700' }}>Confidential Channel: </Text>
              Your identity is captured but visible{' '}
              <Text style={{ fontWeight: '700' }}>ONLY to authorized Directors</Text>. Reporting
              Managers and normal HR staff have zero access.
            </Text>
          </View>
        )}

        {ticketType === 'anonymous_feedback' && (
          <View
            style={[
              styles.noticeBox,
              {
                backgroundColor: isDark ? 'rgba(148, 163, 184, 0.12)' : '#F8FAFC',
                borderColor: colors.border,
              },
            ]}
          >
            <Ionicons name="eye-off" size={18} color={colors.textSecondary} style={styles.noticeIcon} />
            <Text style={[styles.noticeText, { color: isDark ? '#E2E8F0' : '#334155' }]}>
              <Text style={{ fontWeight: '700' }}>Anonymous Channel: </Text>
              Your identity is completely hidden from the ticket recipient while allowing secure
              two-way communication without exposing your profile.
            </Text>
          </View>
        )}

        {/* 4. Category Selection */}
        <View style={styles.categorySection}>
          <View style={styles.catHeaderRow}>
            <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>Category *</Text>
            <Text style={[styles.catCounter, { color: colors.textSecondary }]}>
              {filteredCategories.length === 1
                ? 'Default Category'
                : filteredCategories.length > 1
                ? `${filteredCategories.length} Options`
                : 'General Category'}
            </Text>
          </View>

          {loadingCats ? (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 12 }} />
          ) : filteredCategories.length === 1 ? (
            // Single Category Display
            <View
              style={[
                styles.singleCatCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.singleCatTextCol}>
                <Text style={[styles.catNameText, { color: colors.textPrimary }]}>
                  {filteredCategories[0].category_name}
                </Text>
                {Boolean(filteredCategories[0].sub_category_name) && (
                  <Text style={[styles.catSubText, { color: colors.textSecondary }]}>
                    {filteredCategories[0].sub_category_name}
                  </Text>
                )}
              </View>
              <View
                style={[
                  styles.selectedPill,
                  {
                    backgroundColor: isDark
                      ? 'rgba(112, 143, 150, 0.2)'
                      : 'rgba(90, 122, 129, 0.12)',
                    borderColor: colors.primary,
                  },
                ]}
              >
                <Text style={[styles.selectedPillText, { color: colors.primary }]}>Selected</Text>
              </View>
            </View>
          ) : filteredCategories.length > 1 ? (
            // Multiple Categories Selection List
            <View style={styles.catListContainer}>
              {filteredCategories.map((cat) => {
                const isSelected = selectedCatId === cat.id;
                return (
                  <PressableScale
                    key={cat.id}
                    onPress={() => {
                      haptics.select();
                      setSelectedCatId(cat.id);
                    }}
                    style={[
                      styles.catOptionCard,
                      {
                        backgroundColor: isSelected
                          ? isDark
                            ? 'rgba(112, 143, 150, 0.16)'
                            : 'rgba(90, 122, 129, 0.1)'
                          : colors.surface,
                        borderColor: isSelected ? colors.primary : colors.border,
                        borderWidth: isSelected ? 1.5 : 1,
                      },
                    ]}
                  >
                    <View style={styles.catOptionRow}>
                      <View style={styles.radioOuter}>
                        {isSelected && (
                          <View style={[styles.radioInner, { backgroundColor: colors.primary }]} />
                        )}
                      </View>
                      <View style={styles.catOptionTextCol}>
                        <Text
                          style={[
                            styles.catOptionTitle,
                            {
                              color: isSelected ? colors.primary : colors.textPrimary,
                              fontWeight: isSelected ? '700' : '600',
                            },
                          ]}
                        >
                          {cat.category_name}
                        </Text>
                        {Boolean(cat.sub_category_name) && (
                          <Text style={[styles.catOptionSub, { color: colors.textSecondary }]}>
                            {cat.sub_category_name}
                          </Text>
                        )}
                      </View>
                      {Boolean(cat.l1_sla_days) && (
                        <View style={[styles.slaTag, { borderColor: colors.border }]}>
                          <Text style={[styles.slaTagText, { color: colors.textSecondary }]}>
                            {cat.l1_sla_days}d TAT
                          </Text>
                        </View>
                      )}
                    </View>
                  </PressableScale>
                );
              })}
            </View>
          ) : (
            <View
              style={[
                styles.emptyCatCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyCatText, { color: colors.textSecondary }]}>
                Standard {TICKET_TYPES.find((t) => t.id === ticketType)?.label} channel will be used.
              </Text>
            </View>
          )}
        </View>

        {/* 5. Subject */}
        <Text style={[styles.fieldLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          Subject *
        </Text>
        <TextInput
          placeholder="Brief summary of the issue or query..."
          placeholderTextColor={colors.textTertiary}
          value={subject}
          onChangeText={setSubject}
          style={[
            styles.input,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />

        {/* 6. Detailed Description */}
        <Text style={[styles.fieldLabel, { color: colors.textPrimary, marginTop: 16 }]}>
          Detailed Description *
        </Text>
        <TextInput
          placeholder="Provide complete details, timeline, context, or specific outcome requested..."
          placeholderTextColor={colors.textTertiary}
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={5}
          textAlignVertical="top"
          style={[
            styles.textArea,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />

        {/* 7. Attachments */}
        <View style={styles.attachmentHeaderRow}>
          <Text style={[styles.fieldLabel, { color: colors.textPrimary, marginTop: 16 }]}>
            Attach Documents / Screenshots
          </Text>
        </View>
        <TouchableOpacity
          onPress={handlePickAttachment}
          disabled={uploadingAttachment}
          style={[
            styles.uploadBtn,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          {uploadingAttachment ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <Ionicons name="attach-outline" size={18} color={colors.primary} />
              <Text style={[styles.uploadBtnText, { color: colors.textPrimary }]}>
                Choose File(s) / Photo to Attach
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* Attachments List */}
        {attachmentUrls.length > 0 && (
          <View style={styles.attachmentsList}>
            {attachmentUrls.map((url, idx) => {
              const name = url.split('/').pop() || `Attachment ${idx + 1}`;
              return (
                <View
                  key={idx}
                  style={[
                    styles.attachmentItem,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Ionicons name="document-text-outline" size={16} color={colors.primary} />
                  <Text style={[styles.attachmentName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {name}
                  </Text>
                  <TouchableOpacity
                    onPress={() => handleRemoveAttachment(idx)}
                    style={styles.removeAttachBtn}
                  >
                    <Ionicons name="close-circle" size={18} color={colors.error} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        {/* 8. Priority Selector */}
        <Text style={[styles.fieldLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          Priority
        </Text>
        <View style={styles.prioRow}>
          {PRIORITIES.map((p) => {
            const isSelected = priority === p.id;
            return (
              <PressableScale
                key={p.id}
                onPress={() => {
                  haptics.select();
                  setPriority(p.id);
                }}
                style={[
                  styles.prioChip,
                  {
                    backgroundColor: isSelected ? colors.primaryFill : colors.surface,
                    borderColor: isSelected ? colors.primaryFill : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.prioChipText,
                    { color: isSelected ? '#FFFFFF' : colors.textSecondary },
                  ]}
                >
                  {p.label}
                </Text>
              </PressableScale>
            );
          })}
        </View>

        {/* 9. Privacy Channels Card */}
        <View
          style={[
            styles.toggleCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          {/* Confidential Row */}
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextCol}>
              <View style={styles.toggleTitleRow}>
                <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
                <Text style={[styles.toggleTitle, { color: colors.textPrimary }]}>
                  Confidential Ticket
                </Text>
              </View>
              <Text style={[styles.toggleDesc, { color: colors.textSecondary }]}>
                Only designated HR authorities & Directors can view this ticket.
              </Text>
            </View>
            <Switch
              value={isConfidential || ticketType === 'confidential_feedback'}
              disabled={ticketType === 'confidential_feedback'}
              onValueChange={setIsConfidential}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={isDark ? '#FFFFFF' : '#FFFFFF'}
            />
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Anonymous Row */}
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextCol}>
              <View style={styles.toggleTitleRow}>
                <Ionicons name="eye-off-outline" size={16} color={colors.textSecondary} />
                <Text style={[styles.toggleTitle, { color: colors.textPrimary }]}>
                  Submit Anonymously
                </Text>
              </View>
              <Text style={[styles.toggleDesc, { color: colors.textSecondary }]}>
                Your name, email, and employee profile will be hidden from everyone.
              </Text>
            </View>
            <Switch
              value={isAnonymous || ticketType === 'anonymous_feedback'}
              disabled={ticketType === 'anonymous_feedback'}
              onValueChange={setIsAnonymous}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={isDark ? '#FFFFFF' : '#FFFFFF'}
            />
          </View>
        </View>

        {/* 10. Submit Button */}
        <PressableScale
          onPress={handleSubmit}
          disabled={submitting}
          style={[
            styles.submitBtn,
            { backgroundColor: colors.primaryFill, opacity: submitting ? 0.7 : 1 },
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <View style={styles.submitBtnContent}>
              <Text style={styles.submitBtnText}>Submit HR Request</Text>
              <Ionicons name="send" size={16} color="#FFFFFF" style={{ marginLeft: 8 }} />
            </View>
          )}
        </PressableScale>
      </ScrollView>

      {/* Guide Modal (Ticket Type Guide) */}
      <Modal
        visible={showGuideModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowGuideModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {/* Modal Header */}
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <View style={styles.modalHeaderLeft}>
                <View
                  style={[
                    styles.modalIconWrap,
                    {
                      backgroundColor: isDark
                        ? 'rgba(112, 143, 150, 0.2)'
                        : 'rgba(90, 122, 129, 0.12)',
                    },
                  ]}
                >
                  <Ionicons name="information-circle" size={20} color={colors.primary} />
                </View>
                <View>
                  <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>
                    Understanding Request Types
                  </Text>
                  <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                    Choose the right channel for your grievance or query
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowGuideModal(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Modal Content */}
            <ScrollView contentContainerStyle={styles.modalScroll}>
              {TICKET_TYPES.map((type) => (
                <View
                  key={type.id}
                  style={[
                    styles.guideCard,
                    {
                      backgroundColor:
                        ticketType === type.id
                          ? isDark
                            ? 'rgba(112, 143, 150, 0.15)'
                            : 'rgba(90, 122, 129, 0.08)'
                          : colors.surface,
                      borderColor: ticketType === type.id ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <View style={styles.guideCardHeader}>
                    <Ionicons name={type.icon} size={20} color={colors.primary} />
                    <Text style={[styles.guideCardTitle, { color: colors.textPrimary }]}>
                      {type.label}
                    </Text>
                  </View>
                  <Text style={[styles.guideCardDesc, { color: colors.textSecondary }]}>
                    {type.description}
                  </Text>
                  <View style={styles.guideCardMeta}>
                    <Text style={[styles.guideMetaKey, { color: colors.textTertiary }]}>
                      Routing:{' '}
                      <Text style={[styles.guideMetaVal, { color: colors.textPrimary }]}>
                        {type.target}
                      </Text>
                    </Text>
                    <Text style={[styles.guideMetaKey, { color: colors.textTertiary, marginTop: 4 }]}>
                      Resolution Target:{' '}
                      <Text style={[styles.guideMetaVal, { color: colors.primary }]}>
                        {type.sla}
                      </Text>
                    </Text>
                  </View>

                  <PressableScale
                    onPress={() => {
                      handleSelectType(type.id);
                      setShowGuideModal(false);
                    }}
                    style={[
                      styles.guideSelectBtn,
                      {
                        backgroundColor:
                          ticketType === type.id ? colors.primaryFill : 'transparent',
                        borderColor: colors.primary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.guideSelectBtnText,
                        { color: ticketType === type.id ? '#FFFFFF' : colors.primary },
                      ]}
                    >
                      {ticketType === type.id ? 'Currently Selected' : `Select ${type.label}`}
                    </Text>
                  </PressableScale>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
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
  headerTitleCol: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  headerSubtitle: { fontSize: 11, marginTop: 2 },
  scrollContent: { padding: 16, paddingBottom: 48 },

  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionLabel: { fontSize: 13, fontWeight: '700' },
  guideBadgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  guideBadgeText: { fontSize: 11, fontWeight: '700' },

  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  typeCard: {
    width: '48.5%',
    padding: 12,
    borderRadius: 12,
    minHeight: 84,
    justifyContent: 'space-between',
  },
  typeCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  typeCardTitle: { fontSize: 12, lineHeight: 16 },
  typeCardSub: { fontSize: 10, marginTop: 2 },

  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  noticeIcon: { marginRight: 8, marginTop: 2 },
  noticeText: { flex: 1, fontSize: 12, lineHeight: 17 },

  categorySection: { marginTop: 4 },
  catHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  catCounter: { fontSize: 11 },
  singleCatCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  singleCatTextCol: { flex: 1, paddingRight: 8 },
  catNameText: { fontSize: 13, fontWeight: '700' },
  catSubText: { fontSize: 11, marginTop: 2 },
  selectedPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  selectedPillText: { fontSize: 11, fontWeight: '700' },

  catListContainer: { gap: 8 },
  catOptionCard: {
    padding: 12,
    borderRadius: 12,
  },
  catOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  radioOuter: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#94A3B8',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  catOptionTextCol: { flex: 1 },
  catOptionTitle: { fontSize: 13 },
  catOptionSub: { fontSize: 11, marginTop: 2 },
  slaTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    marginLeft: 8,
  },
  slaTagText: { fontSize: 10, fontWeight: '600' },
  emptyCatCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  emptyCatText: { fontSize: 12, fontStyle: 'italic' },

  fieldLabel: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14,
  },
  textArea: {
    height: 120,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },

  attachmentHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  uploadBtnText: { fontSize: 13, fontWeight: '600' },
  attachmentsList: { marginTop: 8, gap: 6 },
  attachmentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
  },
  attachmentName: { flex: 1, fontSize: 12 },
  removeAttachBtn: { padding: 2 },

  prioRow: { flexDirection: 'row', gap: 8 },
  prioChip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  prioChipText: { fontSize: 11, fontWeight: '700' },

  toggleCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 20,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  toggleTextCol: { flex: 1, paddingRight: 12 },
  toggleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  toggleTitle: { fontSize: 13, fontWeight: '700' },
  toggleDesc: { fontSize: 11, lineHeight: 16 },
  divider: { height: 1, marginVertical: 12 },

  submitBtn: {
    height: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  submitBtnContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  submitBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    maxHeight: '82%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  modalHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modalIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 14, fontWeight: '700' },
  modalSubtitle: { fontSize: 11, marginTop: 2 },
  modalCloseBtn: { padding: 4 },
  modalScroll: { padding: 16, gap: 12, paddingBottom: 40 },
  guideCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  guideCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  guideCardTitle: { fontSize: 13, fontWeight: '700' },
  guideCardDesc: { fontSize: 12, lineHeight: 17, marginBottom: 10 },
  guideCardMeta: { marginBottom: 12 },
  guideMetaKey: { fontSize: 11 },
  guideMetaVal: { fontWeight: '600' },
  guideSelectBtn: {
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideSelectBtnText: { fontSize: 12, fontWeight: '700' },
});
