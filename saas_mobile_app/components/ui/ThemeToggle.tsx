import React from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import * as haptics from '@/lib/haptics';

/** Quick dark/light switch. Picks an explicit preference (Settings → Appearance also offers System). */
export default function ThemeToggle() {
  const { isDark, colors, setPreference } = useTheme();

  const onPress = () => {
    haptics.select();
    setPreference(isDark ? 'light' : 'dark');
  };

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[styles.button, { backgroundColor: colors.surface, borderColor: colors.border }]}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      <Ionicons name={isDark ? 'sunny' : 'moon'} size={20} color={colors.primary} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
