/** Header from 02_01: avatar with online dot, greeting, name, role pill, bell (red dot when unread) and "+". */
import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Bell, Plus } from 'lucide-react-native';
import { OC, OF, OR, shadowCard } from './theme';

function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 12) return 'Good morning,';
  if (h < 17) return 'Good afternoon,';
  return 'Good evening,';
}

export default function OpsHeader({
  name,
  role,
  photoUrl,
  unread,
  onBell,
  onCreate,
  onAvatar,
}: {
  name: string;
  role: string;
  photoUrl?: string | null;
  unread?: number;
  onBell: () => void;
  onCreate: () => void;
  onAvatar?: () => void;
}) {
  const initials = (name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  return (
    <View style={s.row}>
      <Pressable onPress={onAvatar} style={s.avatarWrap} accessibilityLabel="Profile">
        {photoUrl ? (
          <Image source={{ uri: photoUrl }} style={s.avatar} contentFit="cover" />
        ) : (
          <View style={[s.avatar, { backgroundColor: OC.primary, alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={{ fontFamily: OF.display, color: '#fff', fontSize: 17 }}>{initials}</Text>
          </View>
        )}
        <View style={s.online} />
      </Pressable>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.greet}>{greeting()}</Text>
        <Text style={s.name} numberOfLines={1}>
          {name}
        </Text>
        <View style={s.rolePill}>
          <Text style={s.roleText}>{role}</Text>
        </View>
      </View>
      <Pressable onPress={onBell} style={[s.round, s.bell]} accessibilityLabel="Notifications">
        <Bell size={20} color={OC.text} strokeWidth={2} />
        {unread ? <View style={s.dot} /> : null}
      </Pressable>
      <Pressable onPress={onCreate} style={[s.round, s.plus]} accessibilityLabel="Create new">
        <Plus size={22} color="#fff" strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  avatarWrap: { width: 50, height: 50 },
  avatar: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: '#fff' },
  online: { position: 'absolute', right: 0, bottom: 2, width: 12, height: 12, borderRadius: 6, backgroundColor: OC.success, borderWidth: 2, borderColor: '#fff' },
  greet: { fontFamily: OF.bodyRegular, fontSize: 13, color: OC.textMuted },
  name: { fontFamily: OF.display, fontSize: 20, color: OC.text, lineHeight: 25 },
  rolePill: { alignSelf: 'flex-start', marginTop: 3, backgroundColor: '#E6EDEF', borderRadius: OR.pill, paddingHorizontal: 9, paddingVertical: 2 },
  roleText: { fontFamily: OF.displayMedium, fontSize: 10.5, color: OC.primaryDark },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  bell: { backgroundColor: '#fff', ...shadowCard },
  plus: { backgroundColor: OC.navy },
  dot: { position: 'absolute', top: 10, right: 12, width: 8, height: 8, borderRadius: 4, backgroundColor: OC.error, borderWidth: 1.5, borderColor: '#fff' },
});
