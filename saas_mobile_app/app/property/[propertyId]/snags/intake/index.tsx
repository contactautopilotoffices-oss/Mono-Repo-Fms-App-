import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/context';
import IconButton from '@/components/ui/IconButton';
import { EmptyState } from '@/components/ui/StateViews';

/**
 * Snag intake (upload) is not built on mobile yet; the real feature is planned
 * separately. Until then this screen explains where to do it instead of showing
 * a bare placeholder.
 */
export default function SnagIntakeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={() => router.back()} size={24} />
        <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={1}>
          Snag upload
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.body}>
        <EmptyState
          icon="cloud-upload-outline"
          title="Snag upload is coming soon on mobile"
          message="Use the web app for now to upload snag lists. Uploaded snags show up in Reports on mobile."
          actionLabel="Go back"
          onAction={() => router.back()}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4 },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontFamily: 'Urbanist-Bold' },
  headerSpacer: { width: 44 },
  body: { flex: 1, justifyContent: 'center' },
});
