/** Figma 02_10 · Electricity detail. */
import React from 'react';
import { useRouter } from 'expo-router';
import { CalendarDays, TriangleAlert, Zap } from 'lucide-react-native';
import OpsPage from '@/components/ops/OpsPage';
import { DarkCard, BigNumber, DarkStats, AreaChart, AlertCard, SectionHead, Group, PropertyRow } from '@/components/ops/DetailParts';
import { OC, formatINR } from '@/components/ops/theme';
import { useOpsDetail, useOpsScope } from '@/hooks/useOpsDetail';

const kwh = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(Math.round(n)));

export default function OpsElectricityScreen() {
  const router = useRouter();
  const { propertyId, scopeLabel, properties } = useOpsScope();
  const { data, isLoading, isRefetching, error, refetch } = useOpsDetail('electricity', { propertyId });
  const open = (pid?: string | null) => {
    const id = pid ?? propertyId ?? properties[0]?.id;
    if (id) router.push(`/property/${id}/electricity` as any);
  };
  const max = Math.max(1, ...(data?.properties ?? []).map((p) => p.amount));
  const ticks = (data?.daily.length ?? 0) > 20 ? ['1', '5', '10', '15', '20', '25', String(data!.daily.length)] : undefined;

  return (
    <OpsPage
      title="Electricity"
      subtitle={`${scopeLabel} · This month`}
      right={CalendarDays}
      rightLabel="Open electricity log"
      onRight={() => open()}
      loading={isLoading}
      error={!data ? error : null}
      refreshing={isRefetching}
      onRefresh={refetch}
      empty={data && !data.available ? { icon: Zap, title: 'No readings this month', sub: 'Meter readings logged this month show here.' } : null}
    >
      {data ? (
        <>
          <DarkCard label="Projected bill" chip="This month">
            <BigNumber value={formatINR(data.projected)} unit="this month" />
            <DarkStats
              items={[
                data.lastMonth != null && { value: formatINR(data.lastMonth), label: 'last month' },
                data.saving != null && data.saving > 0 && { value: formatINR(data.saving), label: 'saving', color: OC.heroGreen },
                { value: String(data.spikes), label: data.spikes === 1 ? 'spike' : 'spikes', color: OC.heroPink },
              ]}
            />
            <AreaChart points={data.daily} color={OC.heroYellow} ticks={ticks} />
          </DarkCard>

          {data.spike ? (
            <AlertCard
              icon={TriangleAlert}
              tint="red"
              title={`Spike at ${data.spike.propertyName}`}
              sub={[data.spike.pctAbove != null ? `${data.spike.pctAbove}% above normal` : 'Unusual reading', data.spike.meterName].filter(Boolean).join(' · ')}
              action="Check"
              onAction={() => open(data.properties.find((p) => p.name === data.spike!.propertyName)?.propertyId)}
            />
          ) : null}

          <SectionHead title="By property" right="kWh · ₹" />
          <Group>
            {data.properties.map((p, i) => {
              const color = i === 0 && data.properties.length > 1 ? OC.warning : p.deltaPct != null && p.deltaPct <= -12 ? OC.success : OC.primary;
              return (
                <PropertyRow
                  key={p.propertyId}
                  name={p.name}
                  sub={`${kwh(p.kwh)} kWh · ${p.sharePct}%${i === 0 ? ' of total' : ''}`}
                  value={formatINR(p.amount)}
                  valueColor={color === OC.primary ? OC.primaryDark : color === OC.warning ? '#D97706' : OC.successText}
                  bar={(p.amount / max) * 100}
                  barColor={color}
                  onPress={() => open(p.propertyId)}
                />
              );
            })}
          </Group>
        </>
      ) : null}
    </OpsPage>
  );
}
