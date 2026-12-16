import type {
  AnalysisResult,
  AnalyticsResponse,
  BandDispatch,
  BandStatusResponse,
  CompareResult,
  HealthResponse,
  SampleAlert,
  Severity,
  StoredMemoryMeta,
  TeamKnowledge,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (HTTP ${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  samples: () => request<{ samples: SampleAlert[]; demoStages: SampleAlert[] }>('/api/samples'),
  analyze: (payload: { rawLog: string; service?: string; severity?: Severity; useMemory: boolean }) =>
    request<AnalysisResult>('/api/incidents/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  compare: (payload: { rawLog: string; service?: string; severity?: Severity }) =>
    request<CompareResult>('/api/incidents/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resolve: (payload: {
    title: string;
    service: string;
    severity: Severity;
    category: string;
    customerImpact: string;
    rawLog: string;
    rootCause: string;
    fixApplied: string;
    failedSteps: string[];
    outcome: 'worked' | 'failed' | 'partial';
    mttrMinutes: number;
    diagnosisCorrect?: boolean;
    recalledMemoryIds: string[];
    allowDuplicate?: boolean;
    escalateToBand?: boolean;
  }) =>
    request<{
      incident: { id: string; incidentNumber: number; hindsightSynced: boolean };
      retain: { synced: boolean; documentId: string; error?: string };
      bandDispatch: BandDispatch | null;
    }>('/api/incidents/resolve', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  knowledge: (refresh = false) =>
    request<TeamKnowledge>(`/api/knowledge${refresh ? '?refresh=true' : ''}`),
  memories: (service = 'all', severity = 'all') =>
    request<{ memories: StoredMemoryMeta[]; total: number; services: string[]; source?: string }>(
      `/api/memories?service=${encodeURIComponent(service)}&severity=${encodeURIComponent(severity)}`
    ),
  analytics: () => request<AnalyticsResponse>('/api/analytics'),
  seed: (adminToken?: string) =>
    request<{ seeded: { syncedCount: number; total: number; mode: string; errors: string[] } }>(
      '/api/seed',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(adminToken ? { 'x-admin-token': adminToken } : {}),
        },
      }
    ),
  reset: (adminToken?: string) =>
    request<{ status: string }>('/api/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(adminToken ? { 'x-admin-token': adminToken } : {}),
      },
    }),
  bandStatus: () => request<BandStatusResponse>('/api/band/status'),
  bandDispatch: (payload: {
    service: string;
    severity: Severity;
    title: string;
    rootCause: string;
    recommendedStep?: string;
    confidenceScore?: number;
    estimatedMttrMinutes?: number;
  }) =>
    request<BandDispatch>('/api/band/dispatch', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
