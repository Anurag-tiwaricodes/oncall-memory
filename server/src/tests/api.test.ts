import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { createApiRouter } from '../routes/api.js';
import { BandIntegrationService } from '../services/band.js';
import {
  IncidentAgentService,
  computeMedian,
  deriveMemoryMetrics,
  extractJsonDiagnosis,
} from '../services/groq.js';
import { HindsightMemoryService } from '../services/hindsight.js';
import { LocalStore } from '../services/store.js';
import type { StoredIncident } from '../types/incident.js';

function makeTempStore(): { store: LocalStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oncall-memory-test-'));
  const filePath = path.join(dir, 'store.json');
  const store = new LocalStore(filePath);
  return {
    store,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

describe('extractJsonDiagnosis', () => {
  it('parses fenced JSON and strips <think> blocks', () => {
    const raw = `<think>Reasoning about HikariCP pool exhaustion...</think>
\`\`\`json
{
  "incidentSummary": "HikariCP pool exhaustion on checkout-api",
  "service": "checkout-api",
  "severity": "SEV-1",
  "category": "DB Connection Pool Exhaustion",
  "likelyRootCause": "Idle-in-transaction PIDs blocking pool",
  "confidenceScore": 91,
  "estimatedMttrMinutes": 7,
  "recommendedSteps": [{ "step": "Terminate idle PIDs", "command": "SELECT pg_terminate_backend(pid);" }],
  "similarPastIncidents": []
}
\`\`\``;
    const parsed = extractJsonDiagnosis(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.service).toBe('checkout-api');
    expect(parsed?.confidenceScore).toBe(91);
  });

  it('returns null on malformed or incomplete JSON', () => {
    expect(extractJsonDiagnosis('')).toBeNull();
    expect(extractJsonDiagnosis('{bad json')).toBeNull();
    expect(extractJsonDiagnosis('{"service":"api"}')).toBeNull();
  });

  it('computes median MTTR and derives confidence from recalled memories', () => {
    expect(computeMedian([10, 50, 20])).toBe(20);
    expect(computeMedian([10, 20])).toBe(15);
    expect(computeMedian([])).toBeNull();

    const derived = deriveMemoryMetrics({
      memories: [
        {
          id: 'm1',
          text: 't1',
          type: 'experience',
          service: 'checkout-api',
          category: 'DB Pool',
          mttrMinutes: 19,
          score: 0.9,
          tags: [],
          entities: [],
          whyMatched: 'test',
          timesHelped: 0,
          timestamp: '',
          source: 'hindsight',
        },
        {
          id: 'm2',
          text: 't2',
          type: 'experience',
          service: 'checkout-api',
          category: 'DB Pool',
          mttrMinutes: 7,
          score: 0.9,
          tags: [],
          entities: [],
          whyMatched: 'test',
          timesHelped: 0,
          timestamp: '',
          source: 'hindsight',
        },
      ],
      service: 'checkout-api',
      category: 'DB Pool',
      modelConfidence: 40,
      modelMttr: 45,
    });
    expect(derived.estimatedMttrMinutes).toBe(13);
    expect(derived.confidenceScore).toBe(78);
  });
});

describe('OnCall Memory API edge cases and workflows', () => {
  let cleanup: () => void;
  let store: LocalStore;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    const tmp = makeTempStore();
    store = tmp.store;
    cleanup = tmp.cleanup;

    // Isolated bank & offline Hindsight fallback mode for deterministic unit tests
    const hindsight = new HindsightMemoryService(store, 'test-bank-isolated');
    // Force offline client by replacing internal client with null so unit tests never mutate prod cloud bank
    (hindsight as unknown as { client: null }).client = null;
    const agent = new IncidentAgentService(hindsight);
    const band = new BandIntegrationService(store);
    app = createApp(createApiRouter({ store, hindsight, agent, band }));
  });

  afterEach(() => {
    cleanup();
  });

  it('returns 400 on empty or too-short alert log', async () => {
    const resEmpty = await request(app).post('/api/incidents/analyze').send({ rawLog: '' });
    expect(resEmpty.status).toBe(400);
    expect(resEmpty.body.error).toMatch(/at least 5 characters/i);

    const resShort = await request(app).post('/api/incidents/analyze').send({ rawLog: 'err' });
    expect(resShort.status).toBe(400);
  });

  it('handles empty memory cleanly without crashing', async () => {
    const res = await request(app).post('/api/incidents/analyze').send({
      rawLog: '2026-12-16 ERROR [billing-reconciler] OutOfMemoryError: heap space exhausted',
      service: 'billing-reconciler',
      useMemory: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.memoriesUsed).toEqual([]);
    expect(res.body.service).toBe('billing-reconciler');
  }, 25000);

  it('truncates huge logs (>8000 chars) safely with warning', async () => {
    const hugeLog = 'ERROR timeout on checkout-api '.repeat(600);
    const res = await request(app).post('/api/incidents/analyze').send({
      rawLog: hugeLog,
      service: 'checkout-api',
      useMemory: false,
    });
    expect(res.status).toBe(200);
    expect(res.body.warnings.some((w: string) => w.includes('truncated'))).toBe(true);
  }, 25000);

  it('handles malformed/special-character logs gracefully', async () => {
    const res = await request(app).post('/api/incidents/analyze').send({
      rawLog: '\u0000\ufffd @@@ ### $$$ %%% ^^^ &&& *** ((())) \n\t 日本語 エラー',
      useMemory: true,
    });
    expect(res.status).toBe(200);
    expect(res.body.likelyRootCause).toBeTruthy();
  }, 25000);

  it('retains resolved incident, prevents duplicate submission, and increments timesHelped', async () => {
    const firstSeed: StoredIncident = {
      id: 'seed-t1',
      incidentNumber: 1,
      title: 'HikariCP pool exhaustion',
      service: 'checkout-api',
      severity: 'SEV-1',
      category: 'DB Pool',
      customerImpact: 'Checkout 504',
      rawLog: 'ERROR HikariPool-1 Connection is not available checkout-api',
      rootCause: 'Bypassed PgBouncer',
      fixApplied: 'Route via port 6432',
      failedSteps: ['Blind pod restart'],
      outcome: 'worked',
      mttrMinutes: 45,
      baselineMttrMinutes: 55,
      accuracyPercent: 60,
      usedMemoryCount: 0,
      recalledMemoryIds: [],
      resolvedAt: new Date().toISOString(),
      hindsightSynced: false,
    };
    store.addIncident(firstSeed);
    store.addMemory({
      id: 'inc-seed-t1',
      documentId: 'inc-seed-t1',
      incidentId: 'seed-t1',
      incidentNumber: 1,
      title: firstSeed.title,
      service: firstSeed.service,
      severity: 'SEV-1',
      category: 'DB Pool',
      outcome: 'worked',
      mttrMinutes: 45,
      summary: 'Bypassed PgBouncer -> port 6432',
      tags: ['service:checkout-api'],
      timesHelped: 0,
      createdAt: firstSeed.resolvedAt,
      hindsightSynced: false,
    });

    const payload = {
      title: 'Second HikariCP pool exhaustion',
      service: 'checkout-api',
      severity: 'SEV-1',
      category: 'DB Pool',
      customerImpact: 'Checkout 504s',
      rawLog: 'ERROR HikariPool-1 Connection is not available on checkout-api pod 2',
      rootCause: 'Direct port 5432 connection',
      fixApplied: 'Switch to PgBouncer 6432',
      failedSteps: [],
      outcome: 'worked',
      mttrMinutes: 8,
      diagnosisCorrect: true,
      recalledMemoryIds: ['inc-seed-t1'],
      escalateToBand: true,
    };

    const res1 = await request(app).post('/api/incidents/resolve').send(payload);
    expect(res1.status).toBe(201);
    expect(res1.body.incident.incidentNumber).toBe(2);
    expect(res1.body.incident.diagnosisCorrect).toBe(true);
    expect(res1.body.bandDispatch).not.toBeNull();

    // Check timesHelped incremented
    const memsRes = await request(app).get('/api/memories');
    const originalMem = memsRes.body.memories.find((m: { id: string }) => m.id === 'inc-seed-t1');
    expect(originalMem.timesHelped).toBe(1);

    // Duplicate detection returns 409
    const dupRes = await request(app).post('/api/incidents/resolve').send(payload);
    expect(dupRes.status).toBe(409);

    // allowDuplicate overrides cleanly
    const overrideRes = await request(app)
      .post('/api/incidents/resolve')
      .send({ ...payload, diagnosisCorrect: false, allowDuplicate: true });
    expect(overrideRes.status).toBe(201);

    // Analytics reflects real user diagnosis feedback (1/2 = 50%)
    const analyticsRes = await request(app).get('/api/analytics');
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.summary.totalIncidents).toBe(3);
    expect(analyticsRes.body.summary.measuredFeedbackCount).toBe(2);
    expect(analyticsRes.body.summary.measuredFeedbackAccuracy).toBe(50);
    expect(analyticsRes.body.curve.length).toBe(3);
  });

  it('enforces ADMIN_TOKEN on seed/reset and rate-limits analyze/compare', async () => {
    const prevAdmin = process.env.ADMIN_TOKEN;
    const prevVercel = process.env.VERCEL;

    try {
      // On Vercel with ADMIN_TOKEN unset -> 403
      delete process.env.ADMIN_TOKEN;
      process.env.VERCEL = '1';
      const vercelBlocked = await request(app).post('/api/reset').send({});
      expect(vercelBlocked.status).toBe(403);

      // With ADMIN_TOKEN set -> require matching x-admin-token
      process.env.ADMIN_TOKEN = 'secret-admin-xyz';
      const missingToken = await request(app).post('/api/reset').send({});
      expect(missingToken.status).toBe(403);

      const validToken = await request(app)
        .post('/api/reset')
        .set('x-admin-token', 'secret-admin-xyz')
        .send({});
      expect(validToken.status).toBe(200);
    } finally {
      if (prevAdmin === undefined) delete process.env.ADMIN_TOKEN;
      else process.env.ADMIN_TOKEN = prevAdmin;
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
    }

    // Rate limiter test (limit = 2 requests/min)
    const tmp = makeTempStore();
    const limitedHindsight = new HindsightMemoryService(tmp.store, 'test-rl');
    (limitedHindsight as unknown as { client: null }).client = null;
    const limitedApp = createApp(
      createApiRouter({
        store: tmp.store,
        hindsight: limitedHindsight,
        agent: new IncidentAgentService(limitedHindsight),
        band: new BandIntegrationService(tmp.store),
        rateLimitMax: 2,
      })
    );
    await request(limitedApp).post('/api/incidents/analyze').send({ rawLog: '' });
    await request(limitedApp).post('/api/incidents/analyze').send({ rawLog: '' });
    const limited = await request(limitedApp).post('/api/incidents/analyze').send({ rawLog: '' });
    expect(limited.status).toBe(429);
    tmp.cleanup();
  });

  it('runs Memory ON vs Memory OFF comparison and Band AI dispatch', async () => {
    const compareRes = await request(app).post('/api/incidents/compare').send({
      rawLog: '2026-12-16 ERROR [checkout-api] HikariPool-1 Connection is not available',
      service: 'checkout-api',
    });
    expect(compareRes.status).toBe(200);
    expect(compareRes.body.memoryOff.useMemory).toBe(false);
    expect(compareRes.body.memoryOn.useMemory).toBe(true);

    const bandRes = await request(app).post('/api/band/dispatch').send({
      service: 'checkout-api',
      severity: 'SEV-1',
      title: 'Pool saturation',
      rootCause: 'PgBouncer bypassed',
    });
    expect(bandRes.status).toBe(201);
    expect(bandRes.body.message).toContain('@repo-fixer');
  }, 25000);
});
