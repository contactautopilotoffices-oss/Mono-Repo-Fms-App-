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
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/context';
import { useServerQuery } from '@/hooks/useServerQuery';
import { haptics } from '@/lib/haptics';
import { assetService, AssetCategory } from '@/services/assetService';

export default function NewAssetScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ propertyId: string }>();
  const propertyId = params.propertyId as string;

  const [name, setName] = useState('');
  const [assetCode, setAssetCode] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [floor, setFloor] = useState('');
  const [location, setLocation] = useState('');
  const [installationDate, setInstallationDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [purchaseCost, setPurchaseCost] = useState('');
  const [lifecycleYears, setLifecycleYears] = useState('5');
  const [warrantyEnd, setWarrantyEnd] = useState('');
  const [amcRequired, setAmcRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Fetch categories
  const categoriesKey = ['assets', 'categories'] as const;
  const { data: catData } = useServerQuery(categoriesKey, () => assetService.getCategories());
  const categories: AssetCategory[] = catData?.categories || [];

  const handleSubmit = async () => {
    if (!name.trim()) {
      Alert.alert('Missing Name', 'Please enter the name of the equipment or asset.');
      return;
    }

    try {
      setSubmitting(true);
      haptics.tap();

      const costNum = parseFloat(purchaseCost.trim());
      const lifeNum = parseInt(lifecycleYears.trim(), 10);

      const { asset } = await assetService.create({
        property_id: propertyId,
        category_id: selectedCategoryId || undefined,
        name: name.trim(),
        asset_code: assetCode.trim() || undefined,
        make: make.trim() || undefined,
        model: model.trim() || undefined,
        serial_number: serialNumber.trim() || undefined,
        floor: floor.trim() || undefined,
        location: location.trim() || undefined,
        installation_date: installationDate || undefined,
        purchase_cost: !isNaN(costNum) && costNum > 0 ? costNum : undefined,
        lifecycle_years: !isNaN(lifeNum) && lifeNum > 0 ? lifeNum : 5,
        warranty_end: warrantyEnd.trim() || undefined,
        amc_required: amcRequired,
      });

      await queryClient.invalidateQueries({ queryKey: ['assets'] });
      haptics.success();

      Alert.alert(
        'Asset Registered',
        `${asset.name} registered successfully with code ${asset.asset_code}.`,
        [
          {
            text: 'View Equipment',
            onPress: () => {
              router.replace({
                pathname: '/property/[propertyId]/assets/[id]',
                params: { propertyId, id: asset.id },
              } as any);
            },
          },
        ]
      );
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not register asset');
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
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={[
            styles.iconBtn,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' },
          ]}
        >
          <Ionicons name="close" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Register Equipment</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Core Info */}
        <View
          style={[
            styles.formCard,
            {
              backgroundColor: isDark ? colors.surface : '#FFFFFF',
              borderColor: isDark ? colors.border : '#E5E7EB',
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Equipment Information</Text>

          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Asset Name <Text style={{ color: '#EF4444' }}>*</Text>
            </Text>
            <TextInput
              placeholder="e.g. 500kVA Cummins DG Set 1, BlueStar Chiller 2"
              placeholderTextColor={colors.textSecondary}
              value={name}
              onChangeText={setName}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                  borderColor: isDark ? colors.border : '#E5E7EB',
                },
              ]}
            />
          </View>

          {/* Category Chips */}
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Asset Category</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catChips}>
              {categories.map((c) => {
                const active = selectedCategoryId === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    onPress={() => {
                      haptics.select();
                      setSelectedCategoryId(active ? '' : c.id);
                    }}
                    style={[
                      styles.catChip,
                      active
                        ? { backgroundColor: colors.primary, borderColor: colors.primary }
                        : {
                            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                            borderColor: isDark ? colors.border : '#E5E7EB',
                          },
                    ]}
                  >
                    <Text
                      style={[
                        styles.catChipText,
                        { color: active ? '#FFFFFF' : colors.textPrimary },
                      ]}
                    >
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>
              Asset Code (leave blank to auto-generate)
            </Text>
            <TextInput
              placeholder="e.g. DG-001, HVAC-CH-02"
              placeholderTextColor={colors.textSecondary}
              value={assetCode}
              onChangeText={setAssetCode}
              autoCapitalize="characters"
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                  borderColor: isDark ? colors.border : '#E5E7EB',
                },
              ]}
            />
          </View>
        </View>

        {/* Technical Specs */}
        <View
          style={[
            styles.formCard,
            {
              backgroundColor: isDark ? colors.surface : '#FFFFFF',
              borderColor: isDark ? colors.border : '#E5E7EB',
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Technical Specs & Location</Text>

          <View style={styles.rowInputs}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Make / Brand</Text>
              <TextInput
                placeholder="e.g. Cummins, Daikin"
                placeholderTextColor={colors.textSecondary}
                value={make}
                onChangeText={setMake}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Model</Text>
              <TextInput
                placeholder="e.g. QSK19-G4"
                placeholderTextColor={colors.textSecondary}
                value={model}
                onChangeText={setModel}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Serial Number</Text>
            <TextInput
              placeholder="e.g. SN-9847291038"
              placeholderTextColor={colors.textSecondary}
              value={serialNumber}
              onChangeText={setSerialNumber}
              style={[
                styles.input,
                {
                  color: colors.textPrimary,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                  borderColor: isDark ? colors.border : '#E5E7EB',
                },
              ]}
            />
          </View>

          <View style={styles.rowInputs}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Floor / Level</Text>
              <TextInput
                placeholder="e.g. Basement 1, Terrace"
                placeholderTextColor={colors.textSecondary}
                value={floor}
                onChangeText={setFloor}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Location / Room</Text>
              <TextInput
                placeholder="e.g. DG Room, AHU 3"
                placeholderTextColor={colors.textSecondary}
                value={location}
                onChangeText={setLocation}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>
          </View>
        </View>

        {/* Lifecycle & Warranty */}
        <View
          style={[
            styles.formCard,
            {
              backgroundColor: isDark ? colors.surface : '#FFFFFF',
              borderColor: isDark ? colors.border : '#E5E7EB',
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Lifecycle & Warranty</Text>

          <View style={styles.rowInputs}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Installation Date</Text>
              <TextInput
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textSecondary}
                value={installationDate}
                onChangeText={setInstallationDate}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Expected Life (Years)</Text>
              <TextInput
                placeholder="5"
                placeholderTextColor={colors.textSecondary}
                value={lifecycleYears}
                onChangeText={setLifecycleYears}
                keyboardType="numeric"
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.rowInputs}>
            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Purchase Cost (₹)</Text>
              <TextInput
                placeholder="Optional"
                placeholderTextColor={colors.textSecondary}
                value={purchaseCost}
                onChangeText={setPurchaseCost}
                keyboardType="numeric"
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>

            <View style={[styles.inputGroup, { flex: 1 }]}>
              <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>Warranty End Date</Text>
              <TextInput
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textSecondary}
                value={warrantyEnd}
                onChangeText={setWarrantyEnd}
                style={[
                  styles.input,
                  {
                    color: colors.textPrimary,
                    backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F9FAFB',
                    borderColor: isDark ? colors.border : '#E5E7EB',
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.switchTitle, { color: colors.textPrimary }]}>Requires AMC Contract</Text>
              <Text style={[styles.switchSub, { color: colors.textSecondary }]}>
                Alert if annual maintenance contract is missing
              </Text>
            </View>
            <Switch
              value={amcRequired}
              onValueChange={setAmcRequired}
              trackColor={{ false: '#767577', true: colors.primary }}
            />
          </View>
        </View>

        {/* Submit Button */}
        <TouchableOpacity
          onPress={handleSubmit}
          disabled={submitting}
          style={[styles.submitButton, { backgroundColor: colors.primary }]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.submitButtonText}>Register Equipment</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
    gap: 14,
  },
  formCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  inputGroup: {
    gap: 6,
  },
  rowInputs: {
    flexDirection: 'row',
    gap: 12,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  catChips: {
    gap: 8,
    paddingVertical: 2,
  },
  catChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  catChipText: {
    fontSize: 12,
    fontWeight: '500',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  switchSub: {
    fontSize: 11,
    marginTop: 2,
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
    marginTop: 4,
  },
  submitButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
