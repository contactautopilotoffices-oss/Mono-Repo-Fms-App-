/** Data model the Ops home renders. Filled by hooks/useOpsDashboard.ts from existing server routes. */

export type Period = 'today' | 'month';

export interface OpsProperty {
  id: string;
  name: string;
  code?: string | null;
  shortName: string; // chip label, e.g. "Tower A"
  initials: string; // "TA"
}

export interface TicketsByProperty {
  propertyId: string;
  name: string;
  raised: number;
  open: number;
  resolved: number;
  critical: number;
  resolvedPct: number;
}

export interface TicketItem {
  id: string;
  title: string;
  priority: string; // critical | high | medium | low
  status: string;
  assignee?: string | null;
  propertyId: string;
  createdAt?: string | null;
}

export interface TicketsSummary {
  raised: number;
  resolved: number;
  open: number;
  critical: number;
  inProgress: number;
  review: number;
  resolvedPct: number;
  avgResolveHours: number | null;
  byProperty: TicketsByProperty[];
  topOpen: TicketItem[]; // used on the single-property hero
}

export interface MoneyRow {
  propertyId: string;
  name: string;
  amount: number; // ₹
  qty: number; // kWh / litres / KL / POs
  qtyLabel: string; // "52.1K kWh", "14 POs"
  highlight?: 'warn' | 'good' | null;
}

export interface UtilitySummary {
  available: boolean;
  total: number; // ₹ this month (projected for electricity)
  lastMonth: number | null;
  saving: number | null;
  alerts: number;
  rows: MoneyRow[];
  footnote?: string | null; // "Top consumer: BKC One · 31%"
}

export interface PurchasesSummary {
  available: boolean;
  totalValue: number;
  poCount: number;
  completedValue: number;
  awaitingUtr: number;
  billsAtRiskValue: number;
  waitingApproval: number;
  rows: MoneyRow[];
}

export interface ChecklistsSummary {
  available: boolean;
  done: number;
  total: number;
  pending: number;
  missed: number;
  byTeam: { team: string; done: number; total: number }[];
}

export interface PettyCashSummary {
  available: boolean;
  balance: number;
  wallets: number;
  toApprove: number;
  toApproveAmount: number;
  /** Single-property view (02_04): wallet limit, shown as "Left of ₹25,000" with a bar. */
  limit?: number | null;
}

export interface PpmSummary {
  available: boolean;
  dueToday: number;
  compliancePct: number;
  overdue: number;
  next7: number;
}

export interface AttendanceSummary {
  available: boolean;
  present: number;
  total: number;
  late: number;
  absent: number;
}

export interface MaterialSummary {
  available: boolean;
  waiting: number;
  needQuote: number;
  oldestDays: number | null;
}

export interface VisitorsSummary {
  available: boolean;
  checkedIn: number;
  onSite: number;
  checkedOut: number;
}

export interface OpsDashboardData {
  tickets: TicketsSummary;
  electricity: UtilitySummary;
  diesel: UtilitySummary;
  water: UtilitySummary;
  purchases: PurchasesSummary;
  checklists: ChecklistsSummary;
  pettyCash: PettyCashSummary;
  ppm: PpmSummary;
  attendance: AttendanceSummary;
  material: MaterialSummary;
  visitors: VisitorsSummary;
}
