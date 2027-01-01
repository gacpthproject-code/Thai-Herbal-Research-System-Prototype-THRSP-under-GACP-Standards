import { cookies } from 'next/headers';
import { INTERNAL_BACKEND_URL, SERVER_REQUEST_TIMEOUT_MS } from '@/config/server.config';
import { emptyWorkspaceModel, mapWorkspacePayload, workspaceDataPath } from './map-workspace-data';
import { resolveWorkspaceRole } from './resolve-workspace-role';
import type { RoleWorkspaceModel } from './workspace-types';

export type WorkspaceLoadResult =
  | { kind: 'unauthenticated' }
  | { kind: 'ready'; rawRole: string; model: RoleWorkspaceModel };

interface ProviderMe {
  firstName?: string;
  role?: string;
  canonicalRole?: string | null;
}

async function backendGet(path: string, token: string): Promise<{ ok: boolean; status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${INTERNAL_BACKEND_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'network error';
    return { ok: false, status: 0, body: { success: false, error: message } };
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

export async function loadStaffWorkspace(): Promise<WorkspaceLoadResult> {
  const cookieStore = await cookies();
  const token = cookieStore.get('provider_token')?.value;
  if (!token) return { kind: 'unauthenticated' };

  const me = await backendGet('/api/auth/provider/me', token);
  if (!me.ok) return { kind: 'unauthenticated' };

  const profile = envelopeData(me.body) as ProviderMe | null;
  if (!profile || typeof profile !== 'object') return { kind: 'unauthenticated' };

  const rawRole = String(profile.canonicalRole || profile.role || '').trim();
  const firstName = String(profile.firstName || '').trim();
  const role = resolveWorkspaceRole(rawRole);
  const path = workspaceDataPath(role);
  const dashboard = await backendGet(path, token);

  if (!dashboard.ok) {
    return {
      kind: 'ready',
      rawRole,
      model: emptyWorkspaceModel(rawRole, firstName, envelopeError(dashboard.body, 'Unable to load dashboard data')),
    };
  }

  const data = envelopeData(dashboard.body);
  if (data === null || typeof data !== 'object') {
    return {
      kind: 'ready',
      rawRole,
      model: emptyWorkspaceModel(rawRole, firstName, 'Unable to load dashboard data'),
    };
  }

  return {
    kind: 'ready',
    rawRole,
    model: mapWorkspacePayload(rawRole, firstName, data),
  };
}

export async function loadAdminWorkspace(): Promise<WorkspaceLoadResult> {
  const loaded = await loadStaffWorkspace();
  if (loaded.kind === 'unauthenticated') return loaded;
  if (resolveWorkspaceRole(loaded.rawRole) !== 'system_admin_dtam') {
    return {
      kind: 'ready',
      rawRole: loaded.rawRole,
      model: emptyWorkspaceModel(loaded.rawRole, loaded.model.firstName, null),
    };
  }
  return loaded;
}
