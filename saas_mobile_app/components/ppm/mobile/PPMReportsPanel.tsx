/**
 * PPM Reports tab — port of web PPMReports.tsx: date range, KPI cards,
 * monthly trend and system breakdown from GET /api/ppm/reports.
 *
 * Not ported: web "Export Excel" builds the workbook in the browser with the
 * `xlsx` package (client-side), which this app does not have.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, RefreshControl, StyleSheet } from 'react-native';
import { BarChart2, AlertCircle } from 'lucide-react-native';
import { ppmService, type PPMReportData } from '@/services/ppmService';
import {
  Card,
  SectionTitle,
  Kpi,
  KpiRow,
  Field,
  FieldLabel,
  Button,
  MonthlyBars,
  EmptyState,
  Loading,
  STATUS_PALETTE,
  complianceColor,
  isIsoDate,
  todayISTStr,
  panelStyles,
  type PPMColors,
} from './ui';

export default function PPMReportsPanel({ propertyId, colors }: { propertyId: string; colors: PPMColors }) {
  const today = todayISTStr();
  // Web defaults: 1 Jan of the current year -> today.
  const [fromDate, setFromDate] = useState(`${today.slice(0, 4)}-01-01`);
  const [toDate, setToDate] = useState(today);
  const [report, setReport] = useState<PPMReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!isIsoDate(fromDate) || !isIsoDate(toDate)) {
      setError('Enter both dates as YYYY-MM-DD');
      return;
    }
    if (fromDate > toDate) {
      setError('From date must be on or before To date');
      return;
    }
    setError('');
    setLoading(true);
    const res = await ppmService.fetchReport(propertyId, fromDate, toDate);
    setLoading(false);
    if (res.success && res.data) setReport(res.data);
    else setError(String(res.error || 'Failed to load report'));
  }, [propertyId, fromDate, toDate]);

  // Load once on open (web fetches on mount and whenever the range changes;
  // here the range is typed, so it reloads on "Generate Report").
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId]);

  const summary = report?.summary;

  return (
    <ScrollView
      contentContainerStyle={panelStyles.scroll}
      refreshControl={<RefreshControl refreshing={loading && !!report} onRefresh={load} tintColor={colors.primary} />}
      keyboardShouldPersistTaps="handled"
    >
      <Card colors={colors}>
        <View style={st.row}>
          <View style={{ flex: 1 }}>
            <FieldLabel colors={colors}>From Date</FieldLabel>
            <Field colors={colors} value={fromDate} onChangeText={setFromDate} placeholder="YYYY-MM-DD" />
          </View>
          <View style={{ flex: 1 }}>
            <FieldLabel colors={colors}>To Date</FieldLabel>
            <Field colors={colors} value={toDate} onChangeText={setToDate} placeholder="YYYY-MM-DD" />
          </View>
        </View>
        {error ? <Text style={[st.error, { color: colors.error }]}>{error}</Text> : null}
        <Button
          colors={colors}
          label="Generate Report"
          onPress={load}
          loading={loading}
          icon={<BarChart2 size={16} color="#FFFFFF" />}
          style={{ marginTop: 14 }}
        />
      </Card>

      {loading && !report ? <Loading colors={colors} /> : null}

      {summary ? (
        <>
          <KpiRow>
            <Kpi colors={colors} label="Total Tasks" value={summary.total} sub="In selected period" />
            <Kpi
              colors={colors}
              label="Done"
              value={summary.done}
              sub={`Compliance: ${summary.compliance_pct}%`}
              tint={STATUS_PALETTE.done}
            />
            <Kpi colors={colors} label="Pending" value={summary.pending} sub="Awaiting completion" tint={STATUS_PALETTE.pending} />
            <Kpi
              colors={colors}
              label="Skipped/Postponed"
              value={summary.skipped + summary.postponed}
              sub={`${summary.postponed} postponed · ${summary.skipped} skipped`}
            />
          </KpiRow>

          {report!.by_month.length > 0 ? (
            <Card colors={colors}>
              <SectionTitle colors={colors}>Monthly Trend</SectionTitle>
              <MonthlyBars
                colors={colors}
                rows={report!.by_month.map((m) => ({ label: m.month.replace(/ \d{4}$/, ''), done: m.done, pending: m.pending }))}
              />
            </Card>
          ) : null}

          {report!.by_system.length > 0 ? (
            <Card colors={colors}>
              <SectionTitle colors={colors}>System Breakdown</SectionTitle>
              {report!.by_system.map((row) => {
                const c = complianceColor(row.compliance_pct);
                return (
                  <View key={row.system_name} style={[st.sysRow, { borderBottomColor: colors.border }]}>
                    <View style={st.sysHead}>
                      <Text style={[st.sysName, { color: colors.text }]} numberOfLines={2}>
                        {row.system_name}
                      </Text>
                      <View style={[st.pctPill, { backgroundColor: c + '22' }]}>
                        <Text style={[st.pctText, { color: c }]}>{row.compliance_pct}%</Text>
                      </View>
                    </View>
                    <Text style={[st.sysCounts, { color: colors.textSecondary }]}>
                      Total {row.total} · <Text style={{ color: STATUS_PALETTE.done }}>Done {row.done}</Text> ·{' '}
                      <Text style={{ color: STATUS_PALETTE.pending }}>Pending {row.pending}</Text> ·{' '}
                      <Text style={{ color: STATUS_PALETTE.postponed }}>Postponed {row.postponed}</Text> · Skipped {row.skipped}
                    </Text>
                  </View>
                );
              })}
            </Card>
          ) : null}

          {summary.total === 0 ? (
            <EmptyState
              colors={colors}
              icon={<AlertCircle size={36} color={colors.textTertiary} />}
              title="No maintenance tasks found for this period"
            />
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  error: { fontSize: 12, fontFamily: 'Urbanist-Medium', marginTop: 8 },
  sysRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  sysHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sysName: { flex: 1, fontSize: 14, fontFamily: 'Urbanist-Bold' },
  sysCounts: { fontSize: 12, fontFamily: 'Urbanist-Medium', marginTop: 4 },
  pctPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  pctText: { fontSize: 12, fontFamily: 'Urbanist-Bold' },
});
