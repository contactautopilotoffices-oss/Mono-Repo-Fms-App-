/** Property card under the header for a property admin (Figma 03_01): property name, a details line, and Switch. */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Building2, ChevronDown } from 'lucide-react-native';
import { OC, OF, OR, shadowCard } from './theme';

export default function PropertyBar({ name, details, canSwitch, onSwitch }: { name: string; details?: string | null; canSwitch: boolean; onSwitch: () => void }) {
  return (
    <Pressable onPress={canSwitch ? onSwitch : undefined} style={s.card} accessibilityRole={canSwitch ? 'button' : undefined} accessibilityLabel={canSwitch ? `Switch property, current ${name}` : name}>
      <View style={s.icon}>
        <Building2 size={20} color="#fff" />
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.name} numberOfLines={1}>
          {name}
        </Text>
        {details ? (
          <Text style={s.details} numberOfLines={1}>
            {details}
          </Text>
        ) : null}
      </View>
      {canSwitch ? (
        <View style={s.switch}>
          <Text style={s.switchText}>Switch</Text>
          <ChevronDown size={14} color={OC.text} />
        </View>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 20, padding: 12, ...shadowCard },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: OC.primary, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: OF.display, fontSize: 15.5, color: OC.text },
  details: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted, marginTop: 2 },
  switch: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: OC.border, borderRadius: OR.pill, paddingHorizontal: 12, height: 34 },
  switchText: { fontFamily: OF.body, fontWeight: '600', fontSize: 13, color: OC.text },
});
