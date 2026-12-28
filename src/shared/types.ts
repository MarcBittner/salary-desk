export const LEVELS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAMES: Record<Level, string> = {
  L1: 'Entry',
  L2: 'Developing',
  L3: 'Experienced',
  L4: 'Senior',
  L5: 'Lead',
  L6: 'Director',
  L7: 'Executive',
};

export const GENDERS = ['woman', 'man', 'non-binary', 'undisclosed'] as const;
export type Gender = (typeof GENDERS)[number];

export const REASONS = [
  'Starting salary',
  'Annual review',
  'Promotion',
  'Market adjustment',
  'Role change',
  'Correction',
  'Import',
] as const;
export type Reason = (typeof REASONS)[number];

export const STATUSES = ['active', 'upcoming', 'left'] as const;
export type Status = (typeof STATUSES)[number];

/** Changes beyond this need a second look: most are an extra or a missing zero. */
export const LARGE_CHANGE_PERCENT = 30;

export interface PaySummary {
  headcount: number;
  total: number;
  average: number | null;
  min: number | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  max: number | null;
}

export interface Employee {
  id: number;
  employeeNo: string;
  firstName: string;
  lastName: string;
  email: string;
  country: string;
  department: string;
  jobTitle: string;
  level: Level;
  gender: Gender;
  hireDate: string;
  leftDate: string | null;
  status: Status;
  version: number;
}

export interface EmployeeRow extends Employee {
  salaryCents: number | null;
  currency: string | null;
  salarySince: string | null;
  /** The salary in the reporting currency, for sorting and comparing across countries. */
  salaryUsdCents: number | null;
}

export interface SalaryRecord {
  id: number;
  amountCents: number;
  currency: string;
  effectiveFrom: string;
  reason: Reason;
  note: string;
  createdAt: string;
  createdBy: string;
  withdrawnAt: string | null;
  state: 'current' | 'scheduled' | 'past' | 'withdrawn' | 'superseded';
  /** Against the record before it; null for the first one. */
  changePercent: number | null;
}

export interface PeerComparison {
  size: number;
  medianCents: number | null;
  p25Cents: number | null;
  p75Cents: number | null;
  minCents: number | null;
  maxCents: number | null;
  /** Salary as a percentage of the peer median; null when the group is too small. */
  ratio: number | null;
  currency: string;
}

export interface EmployeeDetail {
  employee: EmployeeRow;
  history: SalaryRecord[];
  peers: PeerComparison | null;
}

export interface Country {
  code: string;
  name: string;
  currency: string;
  headcount: number;
}

export interface Currency {
  code: string;
  rateToUsd: number;
  updatedAt: string;
}

export interface Reference {
  today: string;
  countries: Country[];
  currencies: Currency[];
  departments: string[];
  jobTitles: string[];
}

export const GROUP_BYS = ['country', 'department', 'level', 'jobTitle', 'gender'] as const;
export type GroupBy = (typeof GROUP_BYS)[number];

export interface GroupPay extends PaySummary {
  key: string;
  share: number;
  payGap: number | null;
}

export interface OutlierRow {
  id: number;
  name: string;
  employeeNo: string;
  jobTitle: string;
  country: string;
  department: string;
  level: Level;
  amount: number;
  peerMedian: number;
  peers: number;
  ratio: number;
}

export interface Insights {
  currency: string;
  summary: PaySummary;
  histogram: { from: number; to: number; count: number }[];
  trend: { date: string; total: number; headcount: number }[];
  gender: {
    women: number;
    men: number;
    overallGap: number | null;
    /** Gap among people of the same country, department and level, weighted by women in the group. */
    likeForLikeGap: number | null;
    likeForLikeWomen: number;
    byLevel: { level: Level; women: number; men: number; gap: number | null }[];
  };
  outliers: { below: OutlierRow[]; belowCount: number; above: OutlierRow[]; aboveCount: number; compared: number };
  noRaise: { months: number; count: number };
}

export interface ImportIssue {
  row: number;
  employeeNo: string;
  message: string;
}

export interface ImportChange {
  row: number;
  employeeNo: string;
  name: string;
  kind: 'new' | 'changed';
  changes: string[];
}

export interface ImportPreview {
  rows: number;
  created: number;
  updated: number;
  salaryChanges: number;
  unchanged: number;
  errors: ImportIssue[];
  errorCount: number;
  warnings: ImportIssue[];
  warningCount: number;
  sample: ImportChange[];
  effectiveFrom: string;
  payrollDeltaUsdCents: number;
  planHash: string;
}

export interface ReviewPreview {
  people: number;
  skipped: number;
  beforeUsdCents: number;
  afterUsdCents: number;
  effectiveFrom: string;
  planHash: string;
  sample: { employeeNo: string; name: string; currency: string; beforeCents: number; afterCents: number }[];
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  action: string;
  employeeId: number | null;
  employeeName: string | null;
  summary: string;
}

export interface Session {
  name: string;
  demo: boolean;
}
