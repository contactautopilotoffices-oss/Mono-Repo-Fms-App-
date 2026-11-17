import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { propertyService } from '@/services/propertyService';
import { haptics } from '@/lib/haptics';
import PressableScale from '@/components/ui/PressableScale';
import {
  pettyCashService,
  PC_CATEGORIES,
  PC_DEPARTMENTS,
} from '@/services/pettyCashService';

export default function NewPettyCashRequestScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [category, setCategory] = useState(PC_CATEGORIES[0]);
  const [department, setDepartment] = useState(PC_DEPARTMENTS[0]);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [quotationUri, setQuotationUri] = useState<string | null>(null);
  const [uploadingQuotation, setUploadingQuotation] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Fetch user accessible properties
  const propertiesKey = ['properties', 'my-list'] as const;
  const { data: propRes, isLoading: loadingProps } = useServerQuery(propertiesKey, () =>
    propertyService.getProperties()
  );

  const properties = propRes?.data || [];
  const selectedProperty = properties.find((p) => p.id === selectedPropertyId);
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [propertySearchQuery, setPropertySearchQuery] = useState('');

  const filteredProperties = properties.filter((p) => {
    if (!propertySearchQuery) return true;
    const q = propertySearchQuery.toLowerCase();
    return (p.name || '').toLowerCase().includes(q) || (p.code || '').toLowerCase().includes(q);
  });

  useEffect(() => {
    if (properties.length > 0 && !selectedPropertyId) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId]);

  const handlePickQuotation = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setQuotationUri(result.assets[0].uri);
        haptics.tap();
      }
    } catch {
      Alert.alert('Error', 'Could not open image library');
    }
  };

  const handleSubmit = async () => {
    const numAmount = parseFloat(amount.trim());
    if (isNaN(numAmount) || numAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid cash amount in Rupees.');
      return;
    }

    if (!purpose.trim()) {
      Alert.alert('Missing Purpose', 'Please describe the reason or purpose for this cash advance.');
      return;
    }

    if (!selectedPropertyId) {
      Alert.alert('Select Property', 'Please choose the site or property for this request.');
      return;
    }

    try {
      setSubmitting(true);
      haptics.tap();

      const documents: { upload_id?: string; file_name?: string; file_url?: string }[] = [];

      // Upload quotation if attached
      if (quotationUri) {
        setUploadingQuotation(true);
        try {
          const uploadRes = await pettyCashService.uploadReceipt(
            quotationUri,
            `quotation_${Date.now()}.jpg`,
            'image/jpeg'
          );
          documents.push({
            upload_id: uploadRes.upload_id,
            file_name: uploadRes.file_name,
            file_url: uploadRes.file_url,
          });
        } catch (uploadErr) {
          console.warn('Quotation upload warning:', uploadErr);
        } finally {
          setUploadingQuotation(false);
        }
      }

      const { request } = await pettyCashService.createRequest({
        property_id: selectedPropertyId,
        amount_requested: numAmount,
        purpose: purpose.trim(),
        category,
        department,
        recipient_name: recipientName.trim() || undefined,
        recipient_phone: recipientPhone.trim() || undefined,
        documents: documents.length > 0 ? documents : undefined,
      });

      await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });

      haptics.success();
      Alert.alert(
        'Request Submitted',
        `Claim ${request.request_no} created and routed for allocation / approval.`,
        [
          {
            text: 'View Request',
            onPress: () => {
              router.replace({
                pathname: '/petty-cash/[id]',
                params: { id: request.id },
              } as any);
            },
          },
        ]
      );
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not submit request');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top', 'bottom', 'left', 'right']}
    >
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[
            styles.iconButton,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
          ]}
        >
          <Ionicons name="close" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Request Petty Cash
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
            Cash advance claim with approval workflow
          </Text>
        </View>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Property Selector */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
          ASSIGNED PROPERTY / SITE *
        </Text>
        {loadingProps ? (
          <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 8 }} />
        ) : properties.length === 0 ? (
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 12 }}>
            No active properties assigned. An active property assignment is needed to request cash.
          </Text>
        ) : (
          <View style={{ marginBottom: 16 }}>
            {/* Dropdown Trigger */}
            <TouchableOpacity
              style={[
                styles.propertyDropdownTrigger,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
              onPress={() => setPropertyPickerOpen(true)}
              activeOpacity={0.7}
            >
              <View style={[styles.propertyDropdownIconWrap, { backgroundColor: `${colors.primaryFill}15` }]}>
                <Ionicons name="business" size={18} color={colors.primaryFill} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.propertyDropdownName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {selectedProperty ? selectedProperty.name : 'Select a property...'}
                </Text>
                {selectedProperty && selectedProperty.code ? (
                  <Text style={[styles.propertyDropdownSub, { color: colors.textSecondary }]}>
                    Location Code: {selectedProperty.code}
                  </Text>
                ) : (
                  <Text style={[styles.propertyDropdownSub, { color: colors.textSecondary }]}>
                    Tap to choose from {properties.length} properties
                  </Text>
                )}
              </View>
              <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
            </TouchableOpacity>

            {/* Property Picker Modal */}
            <Modal
              visible={propertyPickerOpen}
              transparent
              animationType="slide"
              onRequestClose={() => setPropertyPickerOpen(false)}
            >
              <View style={styles.modalOverlay}>
                <TouchableOpacity
                  style={styles.modalBackdrop}
                  activeOpacity={1}
                  onPress={() => setPropertyPickerOpen(false)}
                />
                <View style={[styles.modalSheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <View style={styles.modalHandle} />
                  <View style={styles.modalHeader}>
                    <View>
                      <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Select Property</Text>
                      <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                        {properties.length} properties available
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => setPropertyPickerOpen(false)}
                      style={[styles.modalCloseBtn, { backgroundColor: colors.border + '40' }]}
                    >
                      <Ionicons name="close" size={20} color={colors.textPrimary} />
                    </TouchableOpacity>
                  </View>

                  {/* Search inside Dropdown */}
                  {properties.length > 3 && (
                    <View style={[styles.modalSearchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                      <Ionicons name="search" size={16} color={colors.textSecondary} />
                      <TextInput
                        style={[styles.modalSearchInput, { color: colors.textPrimary }]}
                        placeholder="Search property name or code..."
                        placeholderTextColor={colors.textSecondary}
                        value={propertySearchQuery}
                        onChangeText={setPropertySearchQuery}
                        clearButtonMode="while-editing"
                      />
                    </View>
                  )}

                  <FlatList
                    data={filteredProperties}
                    keyExtractor={(p) => p.id}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
                    renderItem={({ item: p }) => {
                      const isSelected = selectedPropertyId === p.id;
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={[
                            styles.modalPropertyItem,
                            {
                              borderColor: isSelected ? colors.primaryFill : colors.border,
                              backgroundColor: isSelected ? `${colors.primaryFill}12` : 'transparent',
                            },
                          ]}
                          onPress={() => {
                            haptics.select();
                            setSelectedPropertyId(p.id);
                            setPropertyPickerOpen(false);
                            setPropertySearchQuery('');
                          }}
                          activeOpacity={0.7}
                        >
                          <View style={[
                            styles.propertyDropdownIconWrap,
                            { backgroundColor: isSelected ? colors.primaryFill : colors.surface },
                          ]}>
                            <Ionicons
                              name="business"
                              size={18}
                              color={isSelected ? '#FFFFFF' : colors.textSecondary}
                            />
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={[styles.modalPropertyName, { color: colors.textPrimary }]}>{p.name}</Text>
                            {p.code && <Text style={[styles.modalPropertyCode, { color: colors.textSecondary }]}>{p.code}</Text>}
                          </View>
                          {isSelected && (
                            <Ionicons name="checkmark-circle" size={20} color={colors.primaryFill} />
                          )}
                        </TouchableOpacity>
                      );
                    }}
                  />
                </View>
              </View>
            </Modal>
          </View>
        )}

        {/* Property Routing Details Card */}
        {selectedProperty && (
          <View
            style={[
              styles.routingCard,
              {
                backgroundColor: isDark ? 'rgba(112, 143, 150, 0.12)' : 'rgba(90, 122, 129, 0.08)',
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.routingHeaderRow}>
              <Ionicons name="git-network-outline" size={16} color={colors.primary} />
              <Text style={[styles.routingTitle, { color: colors.textPrimary }]}>
                Approval Route for {selectedProperty.name}
              </Text>
            </View>
            <Text style={[styles.routingDesc, { color: colors.textSecondary }]}>
              Request is routed to the designated Site Allocator (HOD) for fund allocation, then Approver (Director / Ops Head), before disbursement by Accounts.
            </Text>
          </View>
        )}

        {/* 2. Amount Input */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          AMOUNT REQUESTED (₹) *
        </Text>
        <View
          style={[
            styles.amountInputRow,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.rupeeSymbol, { color: colors.primary }]}>₹</Text>
          <TextInput
            placeholder="0.00"
            placeholderTextColor={colors.textTertiary}
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            style={[styles.amountInput, { color: colors.textPrimary }]}
          />
        </View>

        {/* 3. Purpose / Justification */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          PURPOSE / JUSTIFICATION *
        </Text>
        <TextInput
          placeholder="Describe why cash is needed (e.g. Emergency diesel filter replacement, plumbing repair parts, local staff transport)..."
          placeholderTextColor={colors.textTertiary}
          value={purpose}
          onChangeText={setPurpose}
          multiline
          numberOfLines={3}
          style={[
            styles.textArea,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />

        {/* 4. Department Selector */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          DEPARTMENT *
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
          {PC_DEPARTMENTS.map((dept) => {
            const isSelected = department === dept;
            return (
              <TouchableOpacity
                key={dept}
                onPress={() => {
                  haptics.select();
                  setDepartment(dept);
                }}
                style={[
                  styles.categoryChip,
                  isSelected
                    ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: isSelected ? '#FFFFFF' : colors.textPrimary },
                  ]}
                >
                  {dept}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* 5. Expense Category */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          EXPECTED EXPENSE CATEGORY
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
          {PC_CATEGORIES.map((cat) => {
            const isSelected = category === cat;
            return (
              <TouchableOpacity
                key={cat}
                onPress={() => {
                  haptics.select();
                  setCategory(cat);
                }}
                style={[
                  styles.categoryChip,
                  isSelected
                    ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
                    : {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                      },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: isSelected ? '#FFFFFF' : colors.textPrimary },
                  ]}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* 6. Supporting Quotation / Estimate (Optional) - Web Parity Clarity Banner */}
        <View
          style={[
            styles.quotationNoticeCard,
            {
              backgroundColor: isDark ? 'rgba(52, 199, 89, 0.1)' : '#F0FDF4',
              borderColor: isDark ? 'rgba(52, 199, 89, 0.25)' : '#BBF7D0',
            },
          ]}
        >
          <View style={styles.quotationHeaderRow}>
            <Text style={[styles.quotationTitle, { color: isDark ? '#86EFAC' : '#166534' }]}>
              Supporting Quotation / Estimate
            </Text>
            <View style={styles.noBillsBadge}>
              <Text style={styles.noBillsBadgeText}>No bills needed now</Text>
            </View>
          </View>
          <Text style={[styles.quotationDesc, { color: isDark ? '#BBF7D0' : '#15803D' }]}>
            Receipts and bills are <Text style={{ fontWeight: '700' }}>not required</Text> when requesting cash. You will submit spend receipts during settlement after cash is used. You may optionally attach a vendor quotation or estimate here if available.
          </Text>

          {quotationUri ? (
            <View style={[styles.attachedQuotationPreview, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Image source={{ uri: quotationUri }} style={styles.quotationThumb} />
              <View style={styles.quotationInfoCol}>
                <Text style={[styles.quotationFileName, { color: colors.textPrimary }]}>
                  Quotation attached
                </Text>
                <Text style={[styles.quotationFileSub, { color: colors.textSecondary }]}>
                  Will be uploaded with claim
                </Text>
              </View>
              <TouchableOpacity onPress={() => setQuotationUri(null)} style={styles.removeQuotationBtn}>
                <Ionicons name="close-circle" size={20} color={colors.error} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={handlePickQuotation}
              disabled={uploadingQuotation}
              style={[styles.attachQuotationBtn, { borderColor: colors.primary, backgroundColor: colors.surface }]}
            >
              <Ionicons name="attach-outline" size={16} color={colors.primary} />
              <Text style={[styles.attachQuotationBtnText, { color: colors.primary }]}>
                Attach Quotation / Estimate (Optional)
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* 7. Physical Cash Custodian / Recipient */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          CASH CUSTODIAN / RECIPIENT (OPTIONAL)
        </Text>
        <TextInput
          placeholder="Custodian name (if another staff member physically receives the cash on site)"
          placeholderTextColor={colors.textTertiary}
          value={recipientName}
          onChangeText={setRecipientName}
          style={[
            styles.input,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />
        <TextInput
          placeholder="Custodian phone number"
          placeholderTextColor={colors.textTertiary}
          value={recipientPhone}
          onChangeText={setRecipientPhone}
          keyboardType="phone-pad"
          style={[
            styles.input,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
              marginTop: 8,
            },
          ]}
        />
      </ScrollView>

      {/* Submit Button Footer */}
      <View
        style={[
          styles.footer,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
          },
        ]}
      >
        <PressableScale
          onPress={handleSubmit}
          disabled={submitting}
          style={[
            styles.submitButton,
            { backgroundColor: colors.primaryFill },
            submitting && { opacity: 0.7 },
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="paper-plane" size={17} color="#FFFFFF" />
              <Text style={styles.submitButtonText}>Submit Request for Allocation</Text>
            </>
          )}
        </PressableScale>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  headerSubtitle: { fontSize: 11, marginTop: 2 },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
    marginBottom: 8,
  },
  chipsScroll: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  propertyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginRight: 8,
    gap: 6,
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    marginRight: 8,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  routingCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 10,
    marginBottom: 4,
  },
  routingHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  routingTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  routingDesc: {
    fontSize: 11,
    lineHeight: 16,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 52,
  },
  rupeeSymbol: {
    fontSize: 22,
    fontWeight: '700',
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: '700',
    paddingVertical: 0,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
    height: 84,
    textAlignVertical: 'top',
  },
  quotationNoticeCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 18,
  },
  quotationHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  quotationTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  noBillsBadge: {
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.25)',
  },
  noBillsBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#16A34A',
  },
  quotationDesc: {
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 10,
  },
  attachQuotationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    gap: 6,
  },
  attachQuotationBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  attachedQuotationPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    gap: 10,
  },
  quotationThumb: {
    width: 44,
    height: 44,
    borderRadius: 6,
  },
  quotationInfoCol: {
    flex: 1,
  },
  quotationFileName: {
    fontSize: 12,
    fontWeight: '700',
  },
  quotationFileSub: {
    fontSize: 10,
    marginTop: 2,
  },
  removeQuotationBtn: {
    padding: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  propertyDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 14,
    padding: 12,
  },
  propertyDropdownIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  propertyDropdownName: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  propertyDropdownSub: {
    fontSize: 11,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: '75%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94a3b8',
    alignSelf: 'center',
    marginBottom: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  modalSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 40,
    gap: 8,
    marginBottom: 12,
  },
  modalSearchInput: {
    flex: 1,
    fontSize: 13,
  },
  modalPropertyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 10,
  },
  modalPropertyName: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalPropertyCode: {
    fontSize: 11,
  },
});
