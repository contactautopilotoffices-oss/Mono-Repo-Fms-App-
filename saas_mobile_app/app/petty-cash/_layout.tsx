import { Stack } from 'expo-router';
import { useTheme } from '@/context';

export default function PettyCashLayout() {
  const { colors, isDark } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
        animation: 'slide_from_right',
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="[id]" />
      <Stack.Screen name="record-expense" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
