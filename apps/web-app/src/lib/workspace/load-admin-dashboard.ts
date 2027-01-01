import { cookies } from 'next/headers';
import { INTERNAL_BACKEND_URL, SERVER_REQUEST_TIMEOUT_MS } from '@/config/server.config';
import { resolveWorkspaceRole } from './resolve-workspace-role';

export interface AdminDashboardKpi {
  total: number;
  certified: number;
  inReview: number;
  auditPhase: number;
  unassigned: number;
  pendingPayment: number;
  newToday: number;
  slaBreach: number;
}

export interface AdminDashboardRevenue {
  last30Days: number;
  today: number;
}

export interface AdminDashboardAuditor {
  id: string;
  name: string;
  role: string;
  active: number;
  capacity: number;
  utilization: number;
  availability: 'AVAILABLE' | 'BUSY' | 'FULL';
}

export interface AdminDashboardTimelineItem {
  id: string;
  applicationNumber: string;
  status: string;
  applicantName: string;
  updatedAt: string | null;
}

export interface AdminDashboardData {
  kpi: AdminDashboardKpi | null;
  revenue: AdminDashboardRevenue | null;
  auditors: AdminDashboardAuditor[];
  timeline: AdminDashboardTimelineItem[];
  statusBreakdown: Record<string, number>;
}

export type AdminDashboardLoadResult =
  | { kind: 'unauthenticated' }
  | { kind: 'forbidden'; rawRole: string }
  | { kind: 'ready'; data: AdminDashboardData; fetchError: string | null };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function backendGet(path: string, token: string): Promise<{ ok: boolean; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${INTERNAL_BACKEND_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    return { ok: response.ok, body };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'network error';
    return { ok: false, body: { success: false, error: message } };
  } finally {
    clearTimeout(timer);
  }
}

function envelopeData(body: unknown): unknown {
  if (body !== null && typeof body === 'object' && 'data' in body) {
    return (body as { data: unknown }).data;
  }
  return body;
}

function envelopeError(body: unknown, fallback: string): string {
  if (body !== null && typeof body === 'object' && 'error' in body) {
    const error = (body as { error: unknown }).error;
    if (typeof error === 'string' && error.trim()) return error;
  }
  return fallback;
}

function readKpi(value: unknown): AdminDashboardKpi | null {
  const kpi = asRecord(value);
  if (!kpi) return null;
  const total = asNumber(kpi.total);
  const certified = asNumber(kpi.certified);
  const inReview = asNumber(kpi.inReview);
  const auditPhase = asNumber(kpi.auditPhase);
  const unassigned = asNumber(kpi.unassigned);
  const pendingPayment = asNumber(kpi.pendingPayment);
  const newToday = asNumber(kpi.newToday);
  const slaBreach = asNumber(kpi.slaBreach);
  if (
    total === null || certified === null || inReview === null || auditPhase === null
    || unassigned === null || pendingPayment === null || newToday === null || slaBreach === null
  ) {
    return null;
  }
  return { total, certified, inReview, auditPhase, unassigned, pendingPayment, newToday, slaBreach };
}

function readRevenue(value: unknown): AdminDashboardRevenue | null {
  const revenue = asRecord(value);
  if (!revenue) return null;
  const last30Days = asNumber(revenue.last30Days);
  const today = asNumber(revenue.today);
  if (last30Days === null || today === null) return null;
  return { last30Days, today };
}

function readAuditors(value: unknown): AdminDashboardAuditor[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = asRecord(entry);
    if (!row) return [];
    const id = asString(row.id);
    const name = asString(row.name);
    const active = asNumber(row.active);
    const capacity = asNumber(row.capacity);
    const utilization = asNumber(row.utilization);
    const availability = row.availability;
    if (!id || !name || active === null || capacity === null || utilization === null) return [];
    if (availability !== 'AVAILABLE' && availability !== 'BUSY' && availability !== 'FULL') return [];
    return [{
      id,
      name,
      role: asString(row.role),
      active,
      capacity,
      utilization,
      availability,
    }];
  });
}

function readTimeline(value: unknown): AdminDashboardTimelineItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = asRecord(entry);
    if (!row) return [];
    const id = asString(row.id);
    if (!id) return [];
    return [{
      id,
      applicationNumber: asString(row.applicationNumber) || id,
      status: asString(row.status),
      applicantName: asString(row.applicantName) || '-',
      updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : null,
    }];
  });
}

function readStatusBreakdown(value: unknown): Record<string, number> {
  const record = asRecord(value);
  if (!record) return {};
  const next: Record<string, number> = {};
  for (const [status, count] of Object.entries(record)) {
    const numeric = asNumber(count);
    if (numeric !== null) next[status] = numeric;
  }
  return next;
}

export function emptyAdminDashboardData(): AdminDashboardData {
  return { kpi: null, revenue: null, auditors: [], timeline: [], statusBreakdown: {} };
}

export async function loadAdminDashboard(): Promise<AdminDashboardLoadResult> {
  const cookieStore = await cookies();
  const token = cookieStore.get('provider_token')?.value;
  if (!token) return { kind: 'unauthenticated' };

  const me = await backendGet('/api/auth/provider/me', token);
  if (!me.ok) return { kind: 'unauthenticated' };
  const profile = asRecord(envelopeData(me.body));
  if (!profile) return { kind: 'unauthenticated' };

  const rawRole = String(profile.canonicalRole || profile.role || '').trim();
  if (resolveWorkspaceRole(rawRole) !== 'system_admin_dtam') {
    return { kind: 'forbidden', rawRole };
  }

  const dashboard = await backendGet('/api/provider/admin/dashboard', token);
  if (!dashboard.ok) {
    return {
      kind: 'ready',
      data: emptyAdminDashboardData(),
      fetchError: envelopeError(dashboard.body, 'ไม่สามารถโหลดข้อมูลได้'),
    };
  }

  const payload = asRecord(envelopeData(dashboard.body));
  if (!payload) {
    return { kind: 'ready', data: emptyAdminDashboardData(), fetchError: 'ไม่สามารถโหลดข้อมูลได้' };
  }

  return {
    kind: 'ready',
    data: {
      kpi: readKpi(payload.kpi),
      revenue: readRevenue(payload.revenue),
      auditors: readAuditors(payload.auditors),
      timeline: readTimeline(payload.timeline),
      statusBreakdown: readStatusBreakdown(payload.statusBreakdown),
    },
    fetchError: null,
  };
}
