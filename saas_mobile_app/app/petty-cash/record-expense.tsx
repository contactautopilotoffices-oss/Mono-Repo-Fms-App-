import React, { useState } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { haptics } from '@/lib/haptics';
import PressableScale from '@/components/ui/PressableScale';
import {
  pettyCashService,
  PC_CATEGORIES,
  PC_PAYMENT_MODES,
  formatINR,
} from '@/services/pettyCashService';

type SpendMode = 'Operation' | 'Client';

export default function RecordExpenseScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    requestId: string;
    propertyId?: string;
    requestNo?: string;
    remainingBalance?: string;
  }>();

  const requestId = params.requestId as string;
  const requestNo = params.requestNo || 'Claim';
  const availableBalance = params.remainingBalance ? parseFloat(params.remainingBalance) : 0;

  // Form State
  const [spendMode, setSpendMode] = useState<SpendMode>('Operation');
  const [amount, setAmount] = useState('');
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState(PC_CATEGORIES[0]);
  const [isCustomCategory, setIsCustomCategory] = useState(false);
  const [customCategory, setCustomCategory] = useState('');
  const [paymentMode, setPaymentMode] = useState(PC_PAYMENT_MODES[0]);
  const [paymentRef, setPaymentRef] = useState('');
  const [remarks, setRemarks] = useState('');
  const [noBillReason, setNoBillReason] = useState('');
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');

  const numAmount = parseFloat(amount.trim()) || 0;
  const proofThreshold = 500;
  const requiresProof = numAmount > proofThreshold;
  const remainingAfterSpend = availableBalance > 0 ? availableBalance - numAmount : 0;

  const pickImage = async (fromCamera: boolean) => {
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!perm.granted) {
        Alert.alert(
          'Permission Required',
          `Please grant ${fromCamera ? 'camera' : 'photo library'} access to attach receipts.`
        );
        return;
      }

      haptics.tap();
      const result = fromCamera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            quality: 0.8,
            allowsEditing: false,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            quality: 0.8,
            allowsEditing: false,
          });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setReceiptUri(result.assets[0].uri);
        haptics.tap();
      }
    } catch {
      Alert.alert('Error', 'Could not open camera or gallery');
    }
  };

  const handleSave = async () => {
    if (isNaN(numAmount) || numAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid bill amount.');
      return;
    }

    if (!vendor.trim()) {
      Alert.alert('Missing Vendor', 'Please enter the vendor, shop, or payee name.');
      return;
    }

    if (paymentMode !== 'Cash' && !paymentRef.trim()) {
      Alert.alert(
        'Missing Reference',
        `Please enter the transaction reference / UTR number for ${paymentMode} payment.`
      );
      return;
    }

    if (requiresProof && !receiptUri) {
      Alert.alert(
        'Receipt Required',
        `Expenses over ₹${proofThreshold} require a valid bill/receipt upload.`
      );
      return;
    }

    if (!receiptUri && (!noBillReason.trim() || noBillReason.trim().length < 5)) {
      Alert.alert(
        'Missing Reason',
        'Please provide a brief reason why no bill was provided (e.g. Local auto rickshaw fare).'
      );
      return;
    }

    const finalCategory = isCustomCategory
      ? customCategory.trim() || 'Miscellaneous'
      : category;

    try {
      setSubmitting(true);
      haptics.tap();

      const documents: { upload_id: string; file_name: string; file_url?: string }[] = [];

      // 1. Upload receipt if attached
      if (receiptUri) {
        setUploadStatus('Uploading bill receipt...');
        const uploadRes = await pettyCashService.uploadReceipt(
          receiptUri,
          `receipt_${Date.now()}.jpg`,
          'image/jpeg'
        );
        documents.push({
          upload_id: uploadRes.upload_id,
          file_name: uploadRes.file_name,
          file_url: uploadRes.file_url,
        });
      }

      // 2. Record the expense with duplicate/fraud check
      setUploadStatus('Verifying & saving expense...');
      await pettyCashService.recordExpense(requestId, {
        amount: numAmount,
        vendor: vendor.trim(),
        category: finalCategory,
        expense_date: expenseDate,
        payment_mode: paymentMode,
        payment_ref: paymentRef.trim() || undefined,
        spend_mode: spendMode,
        no_bill_reason: !receiptUri ? noBillReason.trim() : undefined,
        remarks: remarks.trim() || undefined,
        documents: documents.length > 0 ? documents : undefined,
      });

      await queryClient.invalidateQueries({ queryKey: ['petty-cash'] });

      haptics.success();
      Alert.alert('Expense Logged', `₹${numAmount} logged against ${requestNo}.`, [
        {
          text: 'Done',
          onPress: () => router.back(),
        },
      ]);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not log expense');
    } finally {
      setSubmitting(false);
      setUploadStatus('');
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
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerTitleCol}>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>
            Record Spend / Bill
          </Text>
          <Text style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
            Log settlement expense for {requestNo}
          </Text>
        </View>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Spend Mode Selector: Operation vs Client (Web Parity) */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary }]}>
          SPEND MODE / TYPE *
        </Text>
        <View style={styles.spendModeGrid}>
          <PressableScale
            onPress={() => {
              haptics.select();
              setSpendMode('Operation');
            }}
            style={[
              styles.spendModeBtn,
              {
                backgroundColor:
                  spendMode === 'Operation'
                    ? colors.primaryFill
                    : colors.surface,
                borderColor:
                  spendMode === 'Operation' ? colors.primaryFill : colors.border,
              },
            ]}
          >
            <Ionicons
              name="business-outline"
              size={16}
              color={spendMode === 'Operation' ? '#FFFFFF' : colors.textPrimary}
            />
            <Text
              style={[
                styles.spendModeBtnText,
                { color: spendMode === 'Operation' ? '#FFFFFF' : colors.textPrimary },
              ]}
            >
              Operational Spend
            </Text>
          </PressableScale>

          <PressableScale
            onPress={() => {
              haptics.select();
              setSpendMode('Client');
            }}
            style={[
              styles.spendModeBtn,
              {
                backgroundColor:
                  spendMode === 'Client'
                    ? colors.primaryFill
                    : colors.surface,
                borderColor:
                  spendMode === 'Client' ? colors.primaryFill : colors.border,
              },
            ]}
          >
            <Ionicons
              name="people-outline"
              size={16}
              color={spendMode === 'Client' ? '#FFFFFF' : colors.textPrimary}
            />
            <Text
              style={[
                styles.spendModeBtnText,
                { color: spendMode === 'Client' ? '#FFFFFF' : colors.textPrimary },
              ]}
            >
              Client Spend
            </Text>
          </PressableScale>
        </View>

        {/* 2. Amount Input & Dynamic Remaining Indicator */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          EXPENSE AMOUNT (₹) *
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

        {availableBalance > 0 && numAmount > 0 && (
          <Text
            style={[
              styles.remainingText,
              {
                color: remainingAfterSpend >= 0 ? '#10B981' : colors.error,
              },
            ]}
          >
            Remaining balance after this expense: {formatINR(remainingAfterSpend)}
          </Text>
        )}

        {/* 3. Vendor / Payee */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          VENDOR / PAYEE *
        </Text>
        <TextInput
          placeholder="e.g. Stationery Mart, Uber, Local Hardware Shop, Tea Stall"
          placeholderTextColor={colors.textTertiary}
          value={vendor}
          onChangeText={setVendor}
          style={[
            styles.input,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />

        {/* 4. Category Selector (with custom category support) */}
        <View style={styles.catHeaderRow}>
          <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18, marginBottom: 0 }]}>
            EXPENSE CATEGORY *
          </Text>
          {isCustomCategory && (
            <TouchableOpacity
              onPress={() => {
                setIsCustomCategory(false);
                setCategory(PC_CATEGORIES[0]);
              }}
              style={{ marginTop: 18 }}
            >
              <Text style={[styles.linkText, { color: colors.primary }]}>Select from list</Text>
            </TouchableOpacity>
          )}
        </View>

        {!isCustomCategory ? (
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
            <TouchableOpacity
              onPress={() => {
                haptics.select();
                setIsCustomCategory(true);
              }}
              style={[
                styles.categoryChip,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Text style={[styles.chipText, { color: colors.primary }]}>+ Other / Custom</Text>
            </TouchableOpacity>
          </ScrollView>
        ) : (
          <TextInput
            placeholder="Type custom category name (e.g. Courier, Legal Stamp)..."
            placeholderTextColor={colors.textTertiary}
            value={customCategory}
            onChangeText={setCustomCategory}
            autoFocus
            style={[
              styles.input,
              {
                backgroundColor: colors.surface,
                borderColor: colors.primary,
                color: colors.textPrimary,
                marginTop: 8,
              },
            ]}
          />
        )}

        {/* 5. Payment Mode & Reference */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          PAYMENT MODE *
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll}>
          {PC_PAYMENT_MODES.map((mode) => {
            const isSelected = paymentMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={() => {
                  haptics.select();
                  setPaymentMode(mode);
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
                  {mode}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {paymentMode !== 'Cash' && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 14 }]}>
              TRANSACTION REFERENCE / UTR *
            </Text>
            <TextInput
              placeholder="Enter UPI reference, bank UTR, or txn ID"
              placeholderTextColor={colors.textTertiary}
              value={paymentRef}
              onChangeText={setPaymentRef}
              style={[
                styles.input,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                },
              ]}
            />
          </>
        )}

        {/* 6. Expense Date */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          EXPENSE DATE
        </Text>
        <TextInput
          placeholder="YYYY-MM-DD"
          placeholderTextColor={colors.textTertiary}
          value={expenseDate}
          onChangeText={setExpenseDate}
          style={[
            styles.input,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />

        {/* 7. Proof Rule Dynamic Badge (Web Parity) */}
        {numAmount > 0 && (
          <View
            style={[
              styles.proofRuleCard,
              {
                backgroundColor: requiresProof
                  ? isDark
                    ? 'rgba(255, 159, 10, 0.12)'
                    : '#FFFBEB'
                  : isDark
                  ? 'rgba(52, 199, 89, 0.1)'
                  : '#F0FDF4',
                borderColor: requiresProof
                  ? isDark
                    ? 'rgba(255, 159, 10, 0.3)'
                    : '#FDE68A'
                  : isDark
                  ? 'rgba(52, 199, 89, 0.25)'
                  : '#BBF7D0',
              },
            ]}
          >
            <Ionicons
              name={requiresProof ? 'warning-outline' : 'checkmark-circle-outline'}
              size={18}
              color={requiresProof ? colors.warning : '#10B981'}
            />
            <View style={{ flex: 1 }}>
              <Text
                style={[
                  styles.proofRuleTitle,
                  { color: requiresProof ? (isDark ? '#FCD34D' : '#92400E') : isDark ? '#86EFAC' : '#166534' },
                ]}
              >
                {requiresProof
                  ? `Bill / Proof Mandatory (Amount > ₹${proofThreshold})`
                  : `No Bill Required (Amount ≤ ₹${proofThreshold})`}
              </Text>
              <Text
                style={[
                  styles.proofRuleDesc,
                  { color: requiresProof ? (isDark ? '#FDE68A' : '#B45309') : isDark ? '#BBF7D0' : '#15803D' },
                ]}
              >
                {requiresProof
                  ? `Property rule requires a valid bill/receipt upload for expenses over ₹${proofThreshold}.`
                  : `Property allows bill-free recording up to ₹${proofThreshold}. If you have no bill, provide the reason below.`}
              </Text>
            </View>
          </View>
        )}

        {/* 8. Receipt / Bill Photo Upload */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          BILL / RECEIPT PHOTO {requiresProof ? '*' : '(OPTIONAL)'}
        </Text>
        {receiptUri ? (
          <View
            style={[
              styles.receiptPreviewCard,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <Image source={{ uri: receiptUri }} style={styles.receiptPreviewImage} />
            <View style={styles.receiptActionsCol}>
              <Text style={[styles.receiptSuccessText, { color: '#10B981' }]}>
                Receipt attached
              </Text>
              <View style={styles.receiptBtnRow}>
                <TouchableOpacity
                  onPress={() => pickImage(true)}
                  style={[styles.smallActionBtn, { borderColor: colors.border }]}
                >
                  <Text style={[styles.smallActionBtnText, { color: colors.textPrimary }]}>Retake</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setReceiptUri(null)}
                  style={[styles.smallActionBtn, { borderColor: colors.error }]}
                >
                  <Text style={[styles.smallActionBtnText, { color: colors.error }]}>Remove</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.photoPickerRow}>
            <TouchableOpacity
              onPress={() => pickImage(true)}
              style={[
                styles.photoPickerBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Ionicons name="camera-outline" size={20} color={colors.primary} />
              <Text style={[styles.photoPickerText, { color: colors.textPrimary }]}>Take Photo</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => pickImage(false)}
              style={[
                styles.photoPickerBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Ionicons name="images-outline" size={20} color={colors.primary} />
              <Text style={[styles.photoPickerText, { color: colors.textPrimary }]}>From Gallery</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 9. Reason There Is No Bill (Web Parity) */}
        {!receiptUri && (
          <>
            <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
              REASON FOR NO BILL / RECEIPT *
            </Text>
            <TextInput
              placeholder="e.g. Auto rickshaw fare, driver gives no receipt, or local roadside tea stall..."
              placeholderTextColor={colors.textTertiary}
              value={noBillReason}
              onChangeText={setNoBillReason}
              multiline
              numberOfLines={2}
              style={[
                styles.textArea,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                },
              ]}
            />
          </>
        )}

        {/* 10. Description / Purpose */}
        <Text style={[styles.sectionLabel, { color: colors.textPrimary, marginTop: 18 }]}>
          DESCRIPTION / NOTES
        </Text>
        <TextInput
          placeholder="Brief explanation of the expense..."
          placeholderTextColor={colors.textTertiary}
          value={remarks}
          onChangeText={setRemarks}
          multiline
          numberOfLines={2}
          style={[
            styles.textArea,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              color: colors.textPrimary,
            },
          ]}
        />
      </ScrollView>

      {/* Save Button Footer */}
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
          onPress={handleSave}
          disabled={submitting}
          style={[
            styles.saveButton,
            { backgroundColor: colors.primaryFill },
            submitting && { opacity: 0.7 },
          ]}
        >
          {submitting ? (
            <View style={styles.savingRow}>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <Text style={styles.saveButtonText}>{uploadStatus || 'Saving...'}</Text>
            </View>
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.saveButtonText}>Record Expense</Text>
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
  spendModeGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 4,
  },
  spendModeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  spendModeBtnText: {
    fontSize: 13,
    fontWeight: '700',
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
  remainingText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
    marginLeft: 2,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  textArea: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
    height: 76,
    textAlignVertical: 'top',
  },
  catHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  linkText: {
    fontSize: 11,
    fontWeight: '700',
  },
  chipsScroll: {
    flexDirection: 'row',
    marginBottom: 4,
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
  proofRuleCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 18,
  },
  proofRuleTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  proofRuleDesc: {
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
  photoPickerRow: {
    flexDirection: 'row',
    gap: 10,
  },
  photoPickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  photoPickerText: {
    fontSize: 13,
    fontWeight: '600',
  },
  receiptPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  receiptPreviewImage: {
    width: 64,
    height: 64,
    borderRadius: 8,
  },
  receiptActionsCol: {
    flex: 1,
  },
  receiptSuccessText: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  receiptBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  smallActionBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  smallActionBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
  },
  savingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
});
