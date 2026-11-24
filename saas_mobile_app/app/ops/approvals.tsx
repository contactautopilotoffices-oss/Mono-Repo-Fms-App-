/** Figma 02_20 · Approvals inbox, 02_21 · Approve sheet, 02_22 · Approved toast. */
import React, { useState } from 'react';
import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { ListFilter, IndianRupee, Wallet, Package, CircleCheck, ClipboardList } from 'lucide-react-native';
import OpsPage from '@/components/ops/OpsPage';
import { ApprovalCard, SuccessBanner } from '@/components/ops/DetailParts';
import { Segmented } from '@/components/ops/primitives';
import { OC, OF } from '@/components/ops/theme';
import { useOpsDetail, useOpsScope } from '@/hooks/useOpsDetail';
import { useApprovalFlow } from '@/components/ops/approvals';
import type { ApprovalItem } from '@/components/ops/detailTypes';

type Tab = 'all' | ApprovalItem['kind'];
const ICON = { po: IndianRupee, petty_cash: Wallet, material: Package, requisition: ClipboardList };

export default function OpsApprovalsScreen() {
  const router = useRouter();
  const { propertyId } = useOpsScope();
  const { data, isLoading, isRefetching, error, refetch, invalidateAll } = useOpsDetail('approvals', { propertyId });
  const [tab, setTab] = useState<Tab>('all');
  const [done, setDone] = useState<string | null>(null);
  const flow = useApprovalFlow((msg) => {
    setDone(msg);
    invalidateAll();
  });
  const items = (data?.items ?? []).filter((i) => tab === 'all' || i.kind === tab);

  return (
    <OpsPage
      title="Approvals"
      subtitle="Everything waiting on you"
      right={ListFilter}
      rightLabel="Open PO approvals"
      onRight={() => router.push('/po-approvals' as any)}
      loading={isLoading}
      error={!data ? error : null}
      refreshing={isRefetching}
      onRefresh={refetch}
      banner={<SuccessBanner message={done} onDone={() => setDone(null)} />}
      empty={data && data.items.length === 0 ? { icon: CircleCheck, title: 'Nothing waiting on you', sub: 'POs, petty cash, material requests and monthly requisitions for your decision show here.' } : null}
    >
      {data ? (
        <>
          <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { key: 'all', label: `All · ${data.counts.all}` },
                { key: 'po', label: `POs · ${data.counts.po}` },
                { key: 'petty_cash', label: `Petty cash · ${data.counts.petty_cash}` },
                { key: 'material', label: `Materials · ${data.counts.material}` },
                { key: 'requisition', label: `Requisitions · ${data.counts.requisition ?? 0}` },
              ]}
            />
          {items.map((it) => (
            <ApprovalCard
              key={`${it.kind}-${it.id}`}
              item={it}
              icon={ICON[it.kind]}
              busy={flow.busyId === it.id}
              onApprove={() => flow.start(it, 'approve')}
              onReject={() => flow.start(it, 'reject')}
            />
          ))}
          {items.length === 0 ? <Text style={{ fontFamily: OF.body, color: OC.textMuted, textAlign: 'center' }}>Nothing in this list.</Text> : null}
        </>
      ) : null}
      {flow.sheet}
    </OpsPage>
  );
}
