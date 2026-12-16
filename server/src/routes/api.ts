import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, type Request, type Response, type NextFunction } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { SAMPLE_ALERTS, SEED_INCIDENTS } from '../data/seedIncidents.js';
import { BandIntegrationService, bandService } from '../services/band.js';
import { IncidentAgentService, agentService } from '../services/groq.js';
import { HindsightMemoryService, hindsightService } from '../services/hindsight.js';
import { LocalStore, defaultStore } from '../services/store.js';
import type { EvalReport, Severity, StoredIncident } from '../types/incident.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evalCwdPath = path.resolve(process.cwd(), 'server/data/eval.json');
const evalRelPath = path.resolve(__dirname, '../../data/eval.json');

function loadEvalReport(): EvalReport | null {
  try {
    const p = fs.existsSync(evalCwdPath) ? evalCwdPath : fs.existsSync(evalRelPath) ? evalRelPath : null;
    if (!p) return null;
    return JSON.parse(fs.readFileSync(p, 'utf8')) as EvalReport;
  } catch {
    return null;
  }
}

const AnalyzeSchema = z.object({
  rawLog: z.string().trim().min(5, 'Alert or error log must be at least 5 characters long.'),
  service: z.string().trim().optional(),
  severity: z.enum(['SEV-1', 'SEV-2', 'SEV-3']).optional(),
  useMemory: z.boolean().optional().default(true),
});

const ResolveSchema = z.object({
  title: z.string().trim().min(3).max(200),
  service: z.string().trim().min(1).max(80),
  severity: z.enum(['SEV-1', 'SEV-2', 'SEV-3']).default('SEV-2'),
  category: z.string().trim().min(1).max(80).default('Operational Incident'),
  customerImpact: z.string().trim().max(300).default('Internal service degradation'),
  rawLog: z.string().trim().min(5),
  rootCause: z.string().trim().min(3, 'Please provide the verified root cause.'),
  fixApplied: z.string().trim().min(3, 'Please provide the fix applied.'),
  failedSteps: z.array(z.string()).optional().default([]),
  outcome: z.enum(['worked', 'failed', 'partial']).default('worked'),
  mttrMinutes: z.number().min(1).max(1440),
  diagnosisCorrect: z.boolean().optional(),
  recalledMemoryIds: z.array(z.string()).optional().default([]),
  allowDuplicate: z.boolean().optional().default(false),
  escalateToBand: z.boolean().optional().default(false),
});

const BandDispatchSchema = z.object({
  service: z.string().trim().min(1),
  severity: z.enum(['SEV-1', 'SEV-2', 'SEV-3']).default('SEV-2'),
  title: z.string().trim().min(3),
  rootCause: z.string().trim().min(3),
  recommendedStep: z.string().optional(),
  confidenceScore: z.number().optional(),
  estimatedMttrMinutes: z.number().optional(),
});

export function requireAdminToken(req: Request, res: Response, next: NextFunction): void {
  const configuredToken = process.env.ADMIN_TOKEN ?? env.adminToken;
  if (!configuredToken) {
    if (process.env.VERCEL) {
      res.status(403).json({
        error: 'Forbidden: ADMIN_TOKEN must be configured to call admin endpoints on Vercel.',
      });
      return;
    }
    next();
    return;
  }

  const provided = req.header('x-admin-token');
  if (!provided || provided !== configuredToken) {
    res.status(403).json({ error: 'Forbidden: invalid or missing x-admin-token header.' });
    return;
  }
  next();
}

export function createApiRouter(deps?: {
  store?: LocalStore;
  hindsight?: HindsightMemoryService;
  agent?: IncidentAgentService;
  band?: BandIntegrationService;
  rateLimitMax?: number;
}): Router {
  const store = deps?.store ?? defaultStore;
  const hindsight = deps?.hindsight ?? hindsightService;
  const agent = deps?.agent ?? agentService;
  const band = deps?.band ?? bandService;

  const llmRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: deps?.rateLimitMax ?? 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Rate limit exceeded (20 requests/min per IP). Please wait a moment before retrying.',
    },
  });

  const router = Router();

  router.get('/health', async (_req, res) => {
    const [hHealth, gHealth] = await Promise.all([
      hindsight.checkHealth(),
      agent.checkGroqHealth(),
    ]);
    const bStatus = band.getStatus();
    res.json({
      status: 'ok',
      hindsight: hHealth,
      groq: gHealth,
      band: bStatus,
      stats: {
        incidentsCount: store.getIncidents().length,
        memoriesCount: store.getMemories().length,
      },
    });
  });

  router.get('/samples', (_req, res) => {
    res.json({
      samples: SAMPLE_ALERTS,
      demoStages: SAMPLE_ALERTS.filter((s) => Boolean(s.stage)),
    });
  });

  router.post('/incidents/analyze', llmRateLimiter, async (req, res) => {
    const parsed = AnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid incident payload.',
      });
      return;
    }

    try {
      const result = await agent.analyzeIncident(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to analyze incident.',
      });
    }
  });

  router.post('/incidents/compare', llmRateLimiter, async (req, res) => {
    const parsed = AnalyzeSchema.safeParse({ ...req.body, useMemory: true });
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid comparison payload.',
      });
      return;
    }

    try {
      const [memoryOff, memoryOn] = await Promise.all([
        agent.analyzeIncident({ ...parsed.data, useMemory: false }),
        agent.analyzeIncident({ ...parsed.data, useMemory: true }),
      ]);

      const mttrSavedMinutes = Math.max(
        0,
        memoryOff.estimatedMttrMinutes - memoryOn.estimatedMttrMinutes
      );
      const confidenceGain = Math.max(0, memoryOn.confidenceScore - memoryOff.confidenceScore);

      res.json({
        memoryOff,
        memoryOn,
        delta: {
          mttrSavedMinutes,
          confidenceGain,
          memoriesMatchedCount: memoryOn.memoriesUsed.length,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to run Memory ON vs OFF comparison.',
      });
    }
  });

  router.post('/incidents/resolve', async (req, res) => {
    const parsed = ResolveSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid incident resolution payload.',
      });
      return;
    }

    const data = parsed.data;
    if (!data.allowDuplicate) {
      const dup = store.findDuplicateIncident(data.rawLog, data.service);
      if (dup) {
        res.status(409).json({
          error: `Duplicate alert detected (matches Incident #${dup.incidentNumber}: "${dup.title}"). Pass allowDuplicate=true to retain anyway.`,
          duplicateIncident: dup,
        });
        return;
      }
    }

    const existing = store.getIncidents();
    const nextNumber =
      existing.length > 0 ? Math.max(...existing.map((i) => i.incidentNumber)) + 1 : 1;

    const baselineMttr = Math.max(data.mttrMinutes, 42);

    const incident: StoredIncident = {
      id: `live-${crypto.randomUUID().slice(0, 8)}`,
      incidentNumber: nextNumber,
      title: data.title,
      service: data.service,
      severity: data.severity as Severity,
      category: data.category,
      customerImpact: data.customerImpact,
      rawLog: data.rawLog.slice(0, 4000),
      rootCause: data.rootCause,
      fixApplied: data.fixApplied,
      failedSteps: data.failedSteps,
      outcome: data.outcome,
      mttrMinutes: data.mttrMinutes,
      baselineMttrMinutes: baselineMttr,
      diagnosisCorrect: data.diagnosisCorrect,
      accuracyPercent:
        typeof data.diagnosisCorrect === 'boolean' ? (data.diagnosisCorrect ? 100 : 0) : undefined,
      isSyntheticSeed: false,
      usedMemoryCount: data.recalledMemoryIds.length,
      recalledMemoryIds: data.recalledMemoryIds,
      resolvedAt: new Date().toISOString(),
      hindsightSynced: false,
    };

    const retainResult = await hindsight.retainIncident(incident, { async: false });
    if (data.outcome === 'worked' && data.recalledMemoryIds.length > 0) {
      store.incrementTimesHelped(data.recalledMemoryIds);
    }

    let bandDispatch = null;
    if (data.escalateToBand) {
      bandDispatch = await band.dispatchToWarRoom({
        service: incident.service,
        severity: incident.severity,
        title: `Resolved #${incident.incidentNumber}: ${incident.title}`,
        rootCause: incident.rootCause,
        recommendedStep: incident.fixApplied,
        estimatedMttrMinutes: incident.mttrMinutes,
      });
    }

    res.status(201).json({
      incident,
      retain: retainResult,
      bandDispatch,
    });
  });

  router.get('/knowledge', async (req, res) => {
    const refresh = req.query.refresh === 'true';
    try {
      const knowledge = await hindsight.reflectTeamKnowledge(refresh);
      res.json(knowledge);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to reflect team knowledge.',
      });
    }
  });

  router.get('/memories', async (req, res) => {
    const serviceFilter = typeof req.query.service === 'string' ? req.query.service.trim() : 'all';
    const severityFilter = typeof req.query.severity === 'string' ? req.query.severity.trim() : 'all';
    const timeline = await hindsight.listTimelineMemories(serviceFilter, severityFilter);
    res.json(timeline);
  });

  router.get('/analytics', (_req, res) => {
    const incidents = [...store.getIncidents()].sort(
      (a, b) => a.incidentNumber - b.incidentNumber
    );
    const memories = store.getMemories();

    const early = incidents.slice(0, Math.min(5, incidents.length));
    const mature = incidents.slice(Math.max(0, incidents.length - 5));

    const avg = (arr: number[]) =>
      arr.length === 0 ? 0 : Math.round(arr.reduce((s, n) => s + n, 0) / arr.length);

    const avgMttrEarly = avg(early.map((i) => i.mttrMinutes));
    const avgMttrMature = avg(mature.map((i) => i.mttrMinutes));

    // Real user-reported accuracy from ResolveForm's "Was the diagnosis correct?" answers
    const feedbackIncidents = incidents.filter((i) => typeof i.diagnosisCorrect === 'boolean');
    const feedbackCorrectCount = feedbackIncidents.filter((i) => i.diagnosisCorrect === true).length;
    const measuredFeedbackAccuracy =
      feedbackIncidents.length > 0
        ? Math.round((feedbackCorrectCount / feedbackIncidents.length) * 100)
        : null;

    const syntheticWithAcc = incidents.filter((i) => typeof i.accuracyPercent === 'number');
    const earlyAcc = syntheticWithAcc
      .slice(0, Math.min(5, syntheticWithAcc.length))
      .map((i) => i.accuracyPercent as number);
    const matureAcc = syntheticWithAcc
      .slice(Math.max(0, syntheticWithAcc.length - 5))
      .map((i) => i.accuracyPercent as number);

    const avgAccuracyEarly = avg(earlyAcc);
    const avgAccuracyMature = measuredFeedbackAccuracy ?? avg(matureAcc);

    const mttrReductionPercent =
      avgMttrEarly > 0
        ? Math.max(0, Math.round(((avgMttrEarly - avgMttrMature) / avgMttrEarly) * 100))
        : 0;

    const totalMinutesSaved = incidents.reduce(
      (sum, inc) => sum + Math.max(0, inc.baselineMttrMinutes - inc.mttrMinutes),
      0
    );

    const totalTimesHelped = memories.reduce((sum, m) => sum + m.timesHelped, 0);
    const evalReport = loadEvalReport();

    res.json({
      summary: {
        totalIncidents: incidents.length,
        totalMemories: memories.length,
        totalTimesHelped,
        avgMttrEarly,
        avgMttrMature,
        avgAccuracyEarly,
        avgAccuracyMature,
        measuredFeedbackCount: feedbackIncidents.length,
        measuredFeedbackCorrect: feedbackCorrectCount,
        measuredFeedbackAccuracy,
        mttrReductionPercent,
        hoursSaved: Number((totalMinutesSaved / 60).toFixed(1)),
        hasSyntheticHistory: incidents.some((i) => i.isSyntheticSeed || i.id.startsWith('seed-')),
      },
      evalReport,
      curve: incidents.map((inc) => ({
        incidentNumber: inc.incidentNumber,
        id: inc.id,
        title: inc.title,
        service: inc.service,
        severity: inc.severity,
        mttrMinutes: inc.mttrMinutes,
        baselineMttrMinutes: inc.baselineMttrMinutes,
        accuracyPercent: inc.accuracyPercent ?? null,
        diagnosisCorrect: inc.diagnosisCorrect ?? null,
        isSyntheticSeed: inc.isSyntheticSeed ?? inc.id.startsWith('seed-'),
        usedMemoryCount: inc.usedMemoryCount,
        resolvedAt: inc.resolvedAt,
      })),
    });
  });

  router.post('/seed', requireAdminToken, async (_req, res) => {
    try {
      const result = await hindsight.retainSeedBatch(
        SEED_INCIDENTS.map((inc) => ({ ...inc, isSyntheticSeed: true })),
        { async: false }
      );
      const knowledge = await hindsight.reflectTeamKnowledge(true);
      res.json({
        seeded: result,
        knowledgeGenerated: Boolean(knowledge),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Seed failed.',
      });
    }
  });

  router.post('/reset', requireAdminToken, (_req, res) => {
    store.reset();
    res.json({ status: 'reset', incidentsCount: 0, memoriesCount: 0 });
  });

  router.get('/band/status', (_req, res) => {
    res.json({
      ...band.getStatus(),
      dispatches: store.getBandDispatches(),
    });
  });

  router.post('/band/dispatch', async (req, res) => {
    const parsed = BandDispatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Band dispatch.' });
      return;
    }
    const dispatch = await band.dispatchToWarRoom(parsed.data);
    res.status(201).json(dispatch);
  });

  return router;
}
