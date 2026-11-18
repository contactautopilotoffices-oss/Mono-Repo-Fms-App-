/** Figma 02_17 · Attendance. */
import React from 'react';
import { useRouter } from 'expo-router';
import { UserRound } from 'lucide-react-native';
import OpsPage from '@/components/ops/OpsPage';
import { DarkCard, BigNumber, DarkBreakdown, SectionHead, Group, PropertyRow, Initials, CallButton } from '@/components/ops/DetailParts';
import { View, Text, StyleSheet } from 'react-native';
import { OC, OF, pct } from '@/components/ops/theme';
import { useOpsDetail, useOpsScope } from '@/hooks/useOpsDetail';

export default function OpsAttendanceScreen() {
  const router = useRouter();
  const { propertyId, scopeLabel } = useOpsScope();
  const { data, isLoading, isRefetching, error, refetch } = useOpsDetail('attendance', { propertyId });

  return (
    <OpsPage
      title="Attendance"
      subtitle={`${scopeLabel} · Today`}
      loading={isLoading}
      error={!data ? error : null}
      refreshing={isRefetching}
      onRefresh={refetch}
      empty={data && !data.available ? { icon: UserRound, title: 'Nobody rostered today', sub: 'Rostered staff and check-ins show here.' } : null}
    >
      {data ? (
        <>
          <DarkCard label="Present now" chip="Today">
            <BigNumber value={`${data.present} / ${data.total}`} unit={`on duty · ${pct(data.present, data.total)}%`} />
            <DarkBreakdown
              parts={[
                { label: 'On time', value: data.onTime, color: OC.heroGreen },
                { label: 'Late', value: data.late, color: OC.heroYellow },
                { label: 'Absent', value: data.absent, color: OC.heroPink },
                ...(data.onLeave != null ? [{ label: 'On leave', value: data.onLeave, color: '#CBD5DC' }] : []),
              ]}
            />
          </DarkCard>

          <SectionHead title="By property" />
          <Group>
            {data.properties.map((p) => {
              const rate = pct(p.present, p.total);
              const color = rate >= 90 ? OC.success : OC.warning;
              return (
                <PropertyRow
                  key={p.propertyId}
                  name={p.name}
                  sub={`${p.present}/${p.total} present · ${p.absent} absent`}
                  value={`${rate}%`}
                  valueColor={color === OC.success ? OC.successText : '#D97706'}
                  bar={rate}
                  barColor={color}
                  onPress={() => router.push(`/property/${p.propertyId}/users` as any)}
                />
              );
            })}
          </Group>

          {data.absentToday.length ? (
            <>
              <SectionHead title="Absent today" right="Call" />
              <Group>
                {data.absentToday.slice(0, 20).map((u) => (
                  <View key={u.userId} style={s.row}>
                    <Initials name={u.name} color="#94A3B8" />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={s.title} numberOfLines={1}>
                        {u.name}
                      </Text>
                      <Text style={s.sub} numberOfLines={1}>
                        {[u.role, u.propertyName, 'no check-in'].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <CallButton phone={u.phone} />
                  </View>
                ))}
              </Group>
            </>
          ) : null}
        </>
      ) : null}
    </OpsPage>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 13 },
  title: { fontFamily: OF.display, fontSize: 14, color: OC.text },
  sub: { fontFamily: OF.body, fontWeight: '600', fontSize: 12, color: OC.textMuted, marginTop: 2 },
});
