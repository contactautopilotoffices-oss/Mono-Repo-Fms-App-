/**
 * Floating bottom nav (00_05): icon + label. Home · Tickets · Scan · Properties · More.
 * Owner 2026-11-23: the white bar blended into the light page, so the bar is the brand's dark teal with
 * light icons and a white pill on the active tab.
 */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { House, Ticket, ScanLine, Building2, Menu } from 'lucide-react-native';
import { OC, OF, shadowFloat } from './theme';
import Tap from '@/components/ui/Tap';

export type OpsTab = 'home' | 'tickets' | 'scan' | 'properties' | 'more';

const ITEMS: { key: OpsTab; label: string; Icon: any }[] = [
  { key: 'home', label: 'Home', Icon: House },
  { key: 'tickets', label: 'Tickets', Icon: Ticket },
  { key: 'scan', label: 'Scan', Icon: ScanLine },
  { key: 'properties', label: 'Properties', Icon: Building2 },
  { key: 'more', label: 'More', Icon: Menu },
];

export const OPS_NAV_HEIGHT = 74;
/** Icons and labels of the tabs that are not selected, on the dark bar. */
const NAV_IDLE = 'rgba(255,255,255,0.72)';

export default function OpsBottomNav({ active, onPress }: { active: OpsTab; onPress: (t: OpsTab) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom: Math.max(insets.bottom, 10) + 6 }]}>
      <View style={s.bar}>
        {ITEMS.map(({ key, label, Icon }) => {
          const on = key === active;
          return (
            <Tap key={key} onPress={() => onPress(key)} style={s.item} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label}>
              <View style={[s.iconBox, on && s.iconBoxOn]}>
                <Icon size={20} color={on ? OC.navy : NAV_IDLE} strokeWidth={on ? 2.3 : 1.9} />
              </View>
              <Text style={[s.label, on ? s.labelOn : null]}>{label}</Text>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  // zIndex + elevation: on Android elevated cards in the page drew over the bar (it vanished on the ticket list).
  wrap: { position: 'absolute', left: 16, right: 16, zIndex: 100, elevation: 24 },
  bar: { flexDirection: 'row', backgroundColor: OC.navy, borderRadius: 30, paddingVertical: 8, paddingHorizontal: 6, ...shadowFloat },
  item: { flex: 1, alignItems: 'center' },
  iconBox: { width: 42, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  iconBoxOn: { backgroundColor: '#FFFFFF' },
  label: { fontFamily: OF.body, fontSize: 11, color: NAV_IDLE, marginTop: 3 },
  labelOn: { color: '#FFFFFF', fontFamily: OF.display },
});
