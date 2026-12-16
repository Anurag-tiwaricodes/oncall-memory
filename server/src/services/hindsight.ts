import { HindsightClient, type RecallResult } from '@vectorize-io/hindsight-client';
import { env, isHindsightCloud } from '../config/env.js';
import type {
  RecalledMemory,
  Severity,
  StoredIncident,
  StoredMemoryMeta,
  TeamKnowledge,
} from '../types/incident.js';
import { LocalStore, defaultStore } from './store.js';

export type HindsightHealth = {
  configured: boolean;
  reachable: boolean;
  mode: 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback';
  url: string;
  bankId: string;
  version?: string;
  error?: string;
};

const KNOWLEDGE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    recurringPatterns: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          frequency: { type: 'string' },
          affectedServices: { type: 'array', items: { type: 'string' } },
          signal: { type: 'string' },
        },
        required: ['pattern', 'frequency', 'affectedServices', 'signal'],
      },
    },
    riskiestServices: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          service: { type: 'string' },
          incidentCount: { type: 'number' },
          avgMttrMinutes: { type: 'number' },
          primaryRisk: { type: 'string' },
        },
        required: ['service', 'incidentCount', 'avgMttrMinutes', 'primaryRisk'],
      },
    },
    topFixes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          fix: { type: 'string' },
          successRate: { type: 'number' },
          applicableCategory: { type: 'string' },
          avgMttrMinutes: { type: 'number' },
        },
        required: ['fix', 'successRate', 'applicableCategory', 'avgMttrMinutes'],
      },
    },
    runbooks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          failureType: { type: 'string' },
          service: { type: 'string' },
          version: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
          avoidSteps: { type: 'array', items: { type: 'string' } },
          estimatedMttrMinutes: { type: 'number' },
        },
        required: ['failureType', 'service', 'version', 'steps', 'avoidSteps', 'estimatedMttrMinutes'],
      },
    },
  },
  required: ['recurringPatterns', 'riskiestServices', 'topFixes', 'runbooks'],
};

export class HindsightMemoryService {
  private client: HindsightClient | null = null;
  private bankInitialized = false;
  private store: LocalStore;
  public bankId: string;

  constructor(store: LocalStore = defaultStore, bankId: string = env.hindsightBankId) {
    this.store = store;
    this.bankId = bankId;
    if (this.hasValidConfig()) {
      this.client = new HindsightClient({
        baseUrl: env.hindsightUrl,
        apiKey: env.hindsightApiKey || undefined,
        userAgent: 'oncall-memory/1.0.0',
        maxAttempts: 2,
      });
    }
  }

  hasValidConfig(): boolean {
    if (isHindsightCloud()) {
      return Boolean(env.hindsightApiKey && env.hindsightUrl);
    }
    return Boolean(env.hindsightUrl);
  }

  getModeLabel(): 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback' {
    if (!this.client) return 'local-fallback';
    return isHindsightCloud() ? 'hindsight-cloud' : 'hindsight-docker';
  }

  async checkHealth(): Promise<HindsightHealth> {
    const mode = this.getModeLabel();
    if (!this.client) {
      return {
        configured: false,
        reachable: false,
        mode: 'local-fallback',
        url: env.hindsightUrl,
        bankId: this.bankId,
        error: 'HINDSIGHT_API_KEY not configured for Hindsight Cloud',
      };
    }

    try {
      const headers: Record<string, string> = {};
      if (env.hindsightApiKey) {
        headers['Authorization'] = `Bearer ${env.hindsightApiKey}`;
      }
      const res = await fetch(`${env.hindsightUrl}/health`, {
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return {
          configured: true,
          reachable: false,
          mode,
          url: env.hindsightUrl,
          bankId: this.bankId,
          error: `Health endpoint returned HTTP ${res.status}`,
        };
      }
      const json = (await res.json()) as { status?: string; version?: string };
      return {
        configured: true,
        reachable: json.status === 'healthy' || res.ok,
        mode,
        url: env.hindsightUrl,
        bankId: this.bankId,
        version: json.version,
      };
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        mode,
        url: env.hindsightUrl,
        bankId: this.bankId,
        error: err instanceof Error ? err.message : 'Unknown connection error',
      };
    }
  }

  async deleteBank(): Promise<boolean> {
    if (!this.client) return false;
    try {
      await this.client.deleteBank(this.bankId);
      this.bankInitialized = false;
      return true;
    } catch {
      return false;
    }
  }

  async ensureBank(): Promise<boolean> {
    if (!this.client) return false;
    if (this.bankInitialized) return true;
    try {
      await this.client.createBank(this.bankId, {
        name: 'OnCall Memory Production SRE Bank',
        retainMission:
          'Extract concrete production incident facts: affected microservice, exact error messages/codes, root cause, fix commands that worked, runbook steps that failed and should be avoided, customer impact, and resolution time (MTTR in minutes).',
        reflectMission:
          'You are a Principal SRE analyzing historical production incidents to synthesize recurring failure patterns, riskiest services, highest-success remediation steps, and continuously improving runbooks.',
        enableObservations: true,
      });
      this.bankInitialized = true;
      return true;
    } catch {
      return false;
    }
  }

  private formatIncidentDocument(incident: StoredIncident): string {
    const failedSection =
      incident.failedSteps.length > 0
        ? `Runbook steps that FAILED (avoid these): ${incident.failedSteps.join(' | ')}`
        : 'Runbook steps that failed: None reported';

    return [
      `Production Incident #${incident.incidentNumber}: ${incident.title}`,
      `Service: ${incident.service} | Severity: ${incident.severity} | Category: ${incident.category}`,
      `Customer Impact: ${incident.customerImpact}`,
      `Outcome: ${incident.outcome.toUpperCase()} | Time to Resolve (MTTR): ${incident.mttrMinutes} minutes (baseline without memory: ${incident.baselineMttrMinutes} minutes)`,
      `Error Signature / Logs:\n${incident.rawLog.slice(0, 900)}`,
      `Verified Root Cause: ${incident.rootCause}`,
      `Fix Applied: ${incident.fixApplied}`,
      failedSection,
    ].join('\n');
  }

  async retainIncident(
    incident: StoredIncident,
    options: { async?: boolean } = {}
  ): Promise<{ synced: boolean; documentId: string; error?: string }> {
    const documentId = `inc-${incident.id}`;
    const tags = [
      `service:${incident.service}`,
      `severity:${incident.severity}`,
      `category:${incident.category}`,
      `outcome:${incident.outcome}`,
    ];
    const content = this.formatIncidentDocument(incident);
    let synced = false;
    let error: string | undefined;

    if (this.client) {
      try {
        await this.ensureBank();
        await this.client.retain(this.bankId, content, {
          context: `incident:${incident.service}:${incident.category}`,
          documentId,
          timestamp: incident.resolvedAt,
          tags,
          async: options.async ?? false,
          metadata: {
            incidentId: incident.id,
            incidentNumber: String(incident.incidentNumber),
            service: incident.service,
            severity: incident.severity,
            category: incident.category,
            outcome: incident.outcome,
            mttrMinutes: String(incident.mttrMinutes),
          },
        });
        synced = true;
      } catch (err) {
        error = err instanceof Error ? err.message : 'Hindsight retain failed';
      }
    }

    incident.hindsightSynced = synced;
    this.store.addIncident(incident);

    const memoryMeta: StoredMemoryMeta = {
      id: documentId,
      documentId,
      incidentId: incident.id,
      incidentNumber: incident.incidentNumber,
      title: incident.title,
      service: incident.service,
      severity: incident.severity,
      category: incident.category,
      outcome: incident.outcome,
      mttrMinutes: incident.mttrMinutes,
      summary: `${incident.rootCause} -> Fix: ${incident.fixApplied}`,
      tags,
      timesHelped: 0,
      createdAt: incident.resolvedAt,
      hindsightSynced: synced,
    };
    this.store.addMemory(memoryMeta);

    return { synced, documentId, error };
  }

  async retainSeedBatch(
    incidents: StoredIncident[],
    options: { async?: boolean } = {}
  ): Promise<{ syncedCount: number; total: number; mode: string; errors: string[] }> {
    const errors: string[] = [];
    let syncedCount = 0;

    if (this.client) {
      await this.ensureBank();
      const items = incidents.map((incident) => ({
        content: this.formatIncidentDocument(incident),
        timestamp: incident.resolvedAt,
        context: `incident:${incident.service}:${incident.category}`,
        document_id: `inc-${incident.id}`,
        tags: [
          `service:${incident.service}`,
          `severity:${incident.severity}`,
          `category:${incident.category}`,
          `outcome:${incident.outcome}`,
        ],
        metadata: {
          incidentId: incident.id,
          incidentNumber: String(incident.incidentNumber),
          service: incident.service,
          severity: incident.severity,
          category: incident.category,
          outcome: incident.outcome,
          mttrMinutes: String(incident.mttrMinutes),
        },
      }));

      // Send in chunks of 5 so Hindsight Cloud stays responsive and deterministic
      const chunkSize = 5;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const chunkIncidents = incidents.slice(i, i + chunkSize);
        try {
          await this.client.retainBatch(this.bankId, chunk, {
            async: options.async ?? false,
          });
          syncedCount += chunk.length;
          for (const inc of chunkIncidents) {
            inc.hindsightSynced = true;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Batch retain failed';
          errors.push(`Chunk ${i / chunkSize + 1}: ${msg}`);
          for (const inc of chunkIncidents) {
            inc.hindsightSynced = false;
          }
        }
      }
    }

    // Count genuine references from each incident's recalledMemoryIds (starts at 0 if unreferenced)
    const helpCounts = new Map<string, number>();
    for (const inc of incidents) {
      for (const refId of inc.recalledMemoryIds || []) {
        helpCounts.set(refId, (helpCounts.get(refId) || 0) + 1);
      }
    }

    for (const incident of incidents) {
      const docId = `inc-${incident.id}`;
      const realTimesHelped = (helpCounts.get(docId) || 0) + (helpCounts.get(incident.id) || 0);
      this.store.addIncident({ ...incident, isSyntheticSeed: true });
      this.store.addMemory({
        id: docId,
        documentId: docId,
        incidentId: incident.id,
        incidentNumber: incident.incidentNumber,
        title: incident.title,
        service: incident.service,
        severity: incident.severity,
        category: incident.category,
        outcome: incident.outcome,
        mttrMinutes: incident.mttrMinutes,
        summary: `${incident.rootCause} -> Fix: ${incident.fixApplied}`,
        tags: [
          `service:${incident.service}`,
          `severity:${incident.severity}`,
          `category:${incident.category}`,
          `outcome:${incident.outcome}`,
        ],
        timesHelped: realTimesHelped,
        createdAt: incident.resolvedAt,
        hindsightSynced: incident.hindsightSynced,
      });
    }

    return {
      syncedCount,
      total: incidents.length,
      mode: this.getModeLabel(),
      errors,
    };
  }

  private buildWhyMatched(result: RecallResult, service?: string): string {
    const reasons: string[] = [];
    const tags = result.tags || [];
    if (service && (tags.includes(`service:${service}`) || result.text.toLowerCase().includes(service.toLowerCase()))) {
      reasons.push(`Same service (${service})`);
    }
    if (result.type === 'observation') {
      reasons.push('Consolidated Hindsight observation across multiple incidents');
    } else if (result.type === 'experience') {
      reasons.push('Past SRE incident experience');
    } else if (result.type === 'world') {
      reasons.push('Extracted system/infrastructure fact');
    }
    if (result.entities && result.entities.length > 0) {
      reasons.push(`Shared entities: ${result.entities.slice(0, 3).join(', ')}`);
    }
    const finalScore = result.scores?.final ?? result.scores?.semantic ?? result.scores?.reranker;
    if (typeof finalScore === 'number') {
      reasons.push(`Hindsight relevance ${(finalScore * 100).toFixed(0)}%`);
    }
    return reasons.length > 0 ? reasons.join(' · ') : 'Semantic + graph memory match';
  }

  async recallIncidentMemories(
    query: string,
    service?: string,
    limit = 6
  ): Promise<{
    memories: RecalledMemory[];
    mode: 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback';
    error?: string;
  }> {
    const enrichedQuery = service
      ? `Service: ${service}. Incident log/symptoms: ${query.slice(0, 1200)}`
      : query.slice(0, 1400);

    if (this.client) {
      try {
        await this.ensureBank();
        const res = await this.client.recall(this.bankId, enrichedQuery, {
          budget: 'mid',
          types: ['world', 'experience', 'observation'],
          includeEntities: true,
          maxTokens: 2400,
          trace: true,
        });

        const localMemories = this.store.getMemories();
        const queryKeywords = Array.from(
          new Set(
            query
              .toLowerCase()
              .split(/[^a-z0-9_.-]+/)
              .filter(
                (t) =>
                  t.length >= 4 &&
                  !['error', 'warn', 'fatal', 'info', 'service', 'failed', 'timeout', 'request', 'prod', '2026'].includes(t)
              )
          )
        );

        const mapped: RecalledMemory[] = (res.results || []).map((item) => {
          const meta = item.metadata || {};
          const docId = item.document_id || '';
          const matchedLocal = localMemories.find(
            (m) => m.documentId === docId || (meta.incidentId && m.incidentId === meta.incidentId)
          );
          const tagService = (item.tags || []).find((t) => t.startsWith('service:'))?.replace('service:', '');
          const tagSeverity = (item.tags || []).find((t) => t.startsWith('severity:'))?.replace('severity:', '');
          const tagCategory = (item.tags || []).find((t) => t.startsWith('category:'))?.replace('category:', '');
          const tagOutcome = (item.tags || []).find((t) => t.startsWith('outcome:'))?.replace('outcome:', '') as
            | 'worked'
            | 'failed'
            | 'partial'
            | undefined;

          return {
            id: docId || item.id,
            text: item.text,
            type: item.type || 'experience',
            service: meta.service || tagService || matchedLocal?.service,
            severity: (meta.severity || tagSeverity || matchedLocal?.severity) as Severity | undefined,
            category: meta.category || tagCategory || matchedLocal?.category,
            outcome: (meta.outcome as 'worked' | 'failed' | 'partial') || tagOutcome || matchedLocal?.outcome,
            mttrMinutes: meta.mttrMinutes ? Number(meta.mttrMinutes) : matchedLocal?.mttrMinutes,
            tags: item.tags || matchedLocal?.tags || [],
            entities: item.entities || [],
            score: item.scores?.final ?? item.scores?.semantic ?? undefined,
            whyMatched: this.buildWhyMatched(item, service),
            timesHelped: matchedLocal?.timesHelped ?? 0,
            timestamp: item.occurred_start || item.mentioned_at || matchedLocal?.createdAt || new Date().toISOString(),
            source: 'hindsight',
          };
        });

        // Filter out unrelated noise when a specific service is reported
        const relevant = mapped.filter((m) => {
          if (!service) return true;
          const sameService =
            m.service?.toLowerCase() === service.toLowerCase() ||
            m.text.toLowerCase().includes(service.toLowerCase());
          if (sameService) return true;
          const lowerText = m.text.toLowerCase();
          const keywordHits = queryKeywords.filter((kw) => lowerText.includes(kw)).length;
          return keywordHits >= 2;
        });

        const memories = relevant.slice(0, limit);

        return {
          memories,
          mode: this.getModeLabel(),
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Hindsight recall failed';
        const fallback = this.recallLocalFallback(query, service, limit);
        return {
          memories: fallback,
          mode: 'local-fallback',
          error: msg,
        };
      }
    }

    return {
      memories: this.recallLocalFallback(query, service, limit),
      mode: 'local-fallback',
    };
  }

  async listTimelineMemories(
    serviceFilter = 'all',
    severityFilter = 'all'
  ): Promise<{
    memories: StoredMemoryMeta[];
    total: number;
    services: string[];
    source: 'hindsight-cloud' | 'hindsight-docker' | 'local-store';
  }> {
    const localMemories = this.store.getMemories();
    const localByDoc = new Map(localMemories.map((m) => [m.documentId, m]));

    let combined: StoredMemoryMeta[] = [...localMemories];
    let source: 'hindsight-cloud' | 'hindsight-docker' | 'local-store' = 'local-store';

    if (this.client) {
      try {
        await this.ensureBank();
        const page = await this.client.listMemories(this.bankId, { limit: 250 });
        const grouped = new Map<string, StoredMemoryMeta>();

        for (const item of page.items || []) {
          const docId = item.document_id || item.id;
          if (!docId) continue;

          const existingLocal = localByDoc.get(docId);
          if (existingLocal) {
            if (!grouped.has(docId)) {
              grouped.set(docId, { ...existingLocal, hindsightSynced: true });
            }
            continue;
          }

          const meta = (item.metadata || {}) as Record<string, unknown>;
          const metaStr = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string) : undefined);
          const tags = item.tags || [];
          const tagVal = (prefix: string) =>
            tags.find((t) => t.startsWith(prefix))?.slice(prefix.length);

          const itemText = item.text || '';
          const svc = metaStr('service') || tagVal('service:') || 'unknown-service';
          const sev = (metaStr('severity') || tagVal('severity:') || 'SEV-2') as Severity;
          const cat = metaStr('category') || tagVal('category:') || item.context || 'Incident';
          const out = (metaStr('outcome') || tagVal('outcome:') || 'worked') as
            | 'worked'
            | 'failed'
            | 'partial';
          const num = metaStr('incidentNumber') ? Number(metaStr('incidentNumber')) : 0;
          const mttr = metaStr('mttrMinutes') ? Number(metaStr('mttrMinutes')) : 0;

          if (!grouped.has(docId)) {
            grouped.set(docId, {
              id: docId,
              documentId: docId,
              incidentId: metaStr('incidentId') || docId,
              incidentNumber: Number.isFinite(num) ? num : 0,
              title: itemText.slice(0, 120) || docId,
              service: svc,
              severity: sev,
              category: cat,
              outcome: out,
              mttrMinutes: Number.isFinite(mttr) ? mttr : 0,
              summary: itemText,
              tags,
              timesHelped: 0,
              createdAt:
                item.occurred_start || item.mentioned_at || item.date || new Date().toISOString(),
              hindsightSynced: true,
            });
          }
        }

        // Preserve any unsynced local-only entries too
        for (const lm of localMemories) {
          if (!grouped.has(lm.documentId)) {
            grouped.set(lm.documentId, lm);
          }
        }

        if (grouped.size > 0) {
          combined = Array.from(grouped.values()).sort(
            (a, b) =>
              b.incidentNumber - a.incidentNumber ||
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          source = this.getModeLabel() === 'hindsight-cloud' ? 'hindsight-cloud' : 'hindsight-docker';
        }
      } catch {
        // Fall back to local store cleanly
      }
    }

    const allServices = Array.from(new Set(combined.map((m) => m.service))).sort();
    let filtered = combined;
    if (serviceFilter && serviceFilter !== 'all') {
      filtered = filtered.filter((m) => m.service === serviceFilter);
    }
    if (severityFilter && severityFilter !== 'all') {
      filtered = filtered.filter((m) => m.severity === severityFilter);
    }

    return {
      memories: filtered,
      total: combined.length,
      services: allServices,
      source,
    };
  }

  private recallLocalFallback(query: string, service?: string, limit = 6): RecalledMemory[] {
    const incidents = this.store.getIncidents();
    if (incidents.length === 0) return [];

    const queryTokens = new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9_.-]+/)
        .filter((t) => t.length > 2)
    );
    const localMemories = this.store.getMemories();

    const scored = incidents.map((inc) => {
      const haystack = `${inc.service} ${inc.category} ${inc.title} ${inc.rawLog} ${inc.rootCause} ${inc.fixApplied}`.toLowerCase();
      let hits = 0;
      for (const tok of queryTokens) {
        if (haystack.includes(tok)) hits += 1;
      }
      if (service && inc.service.toLowerCase() === service.toLowerCase()) {
        hits += 5;
      }
      const memMeta = localMemories.find((m) => m.incidentId === inc.id);
      return { inc, hits, memMeta };
    });

    return scored
      .filter((s) => s.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, limit)
      .map(({ inc, hits, memMeta }) => ({
        id: `inc-${inc.id}`,
        text: `Incident #${inc.incidentNumber} (${inc.service}, ${inc.severity}): ${inc.title}. Root cause: ${inc.rootCause}. Fix: ${inc.fixApplied}. MTTR: ${inc.mttrMinutes}m.`,
        type: 'experience',
        service: inc.service,
        severity: inc.severity,
        category: inc.category,
        outcome: inc.outcome,
        mttrMinutes: inc.mttrMinutes,
        tags: [`service:${inc.service}`, `severity:${inc.severity}`, `category:${inc.category}`],
        entities: [inc.service, inc.category],
        score: Math.min(0.98, 0.35 + hits * 0.08),
        whyMatched:
          service && inc.service.toLowerCase() === service.toLowerCase()
            ? `Same service (${inc.service}) · ${hits} keyword/error signature matches (local fallback)`
            : `${hits} keyword/error signature matches (local fallback)`,
        timesHelped: memMeta?.timesHelped ?? 0,
        timestamp: inc.resolvedAt,
        source: 'local-fallback',
      }));
  }

  async reflectTeamKnowledge(forceRefresh = false): Promise<TeamKnowledge> {
    const cached = this.store.getKnowledge();
    if (cached && !forceRefresh) {
      return cached;
    }

    const incidents = this.store.getIncidents();
    if (incidents.length === 0) {
      return {
        generatedAt: new Date().toISOString(),
        source: 'local-synthesis',
        reflectionMarkdown:
          'No incident memories retained yet. Seed past incidents or resolve an incident in the Incident Console to build Team Knowledge.',
        recurringPatterns: [],
        riskiestServices: [],
        topFixes: [],
        runbooks: [],
        basedOnFactsCount: 0,
        reflectToolCalls: [],
      };
    }

    if (this.client) {
      try {
        await this.ensureBank();
        const reflectPrompt = `Analyze all retained production incidents in this SRE memory bank and synthesize:
1. Top recurring failure patterns across incidents (with frequency, affected services, and early warning signals).
2. Riskiest services ranked by incident count and average MTTR.
3. Highest-success remediation fixes with estimated success rate and average MTTR.
4. Continuously improving, actionable runbooks per failure type (include concrete CLI/kubectl/SQL/config steps and explicitly list failed steps to avoid).
Be concrete, concise, and grounded strictly in retained incident memories.`;

        const res = await this.client.reflect(this.bankId, reflectPrompt, {
          budget: 'mid',
          includeFacts: true,
          includeToolCalls: true,
          responseSchema: KNOWLEDGE_RESPONSE_SCHEMA,
        });

        const structured = res.structured_output as Partial<TeamKnowledge> | null | undefined;
        const localFallback = this.buildLocalKnowledgeSynthesis(incidents);
        const basedOnCount =
          (res.based_on?.memories?.length || 0) + (res.based_on?.mental_models?.length || 0);
        const toolCalls = (res.trace?.tool_calls || []).map((tc) => ({
          tool: tc.tool,
          durationMs: tc.duration_ms,
        }));

        const knowledge: TeamKnowledge = {
          generatedAt: new Date().toISOString(),
          source: 'hindsight-reflect',
          reflectionMarkdown: res.text || localFallback.reflectionMarkdown,
          recurringPatterns:
            structured?.recurringPatterns && structured.recurringPatterns.length > 0
              ? structured.recurringPatterns
              : localFallback.recurringPatterns,
          riskiestServices:
            structured?.riskiestServices && structured.riskiestServices.length > 0
              ? structured.riskiestServices
              : localFallback.riskiestServices,
          topFixes:
            structured?.topFixes && structured.topFixes.length > 0
              ? structured.topFixes
              : localFallback.topFixes,
          runbooks:
            structured?.runbooks && structured.runbooks.length > 0
              ? structured.runbooks
              : localFallback.runbooks,
          basedOnFactsCount: basedOnCount || incidents.length,
          reflectToolCalls: toolCalls,
        };

        this.store.setKnowledge(knowledge);
        return knowledge;
      } catch {
        // Fall through cleanly to local synthesis
      }
    }

    const fallback = this.buildLocalKnowledgeSynthesis(incidents);
    this.store.setKnowledge(fallback);
    return fallback;
  }

  private buildLocalKnowledgeSynthesis(incidents: StoredIncident[]): TeamKnowledge {
    const byCategory = new Map<string, StoredIncident[]>();
    const byService = new Map<string, StoredIncident[]>();

    for (const inc of incidents) {
      const catList = byCategory.get(inc.category) || [];
      catList.push(inc);
      byCategory.set(inc.category, catList);

      const svcList = byService.get(inc.service) || [];
      svcList.push(inc);
      byService.set(inc.service, svcList);
    }

    const recurringPatterns = Array.from(byCategory.entries())
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 5)
      .map(([category, items]) => ({
        pattern: category,
        frequency: `${items.length} incident${items.length > 1 ? 's' : ''}`,
        affectedServices: Array.from(new Set(items.map((i) => i.service))),
        signal: items[items.length - 1]?.title || category,
      }));

    const riskiestServices = Array.from(byService.entries())
      .map(([service, items]) => {
        const avgMttr = Math.round(items.reduce((acc, i) => acc + i.mttrMinutes, 0) / items.length);
        return {
          service,
          incidentCount: items.length,
          avgMttrMinutes: avgMttr,
          primaryRisk: items[0]?.category || 'Operational outage',
        };
      })
      .sort((a, b) => b.incidentCount - a.incidentCount || b.avgMttrMinutes - a.avgMttrMinutes)
      .slice(0, 6);

    const topFixes = Array.from(byCategory.entries())
      .slice(0, 5)
      .map(([category, items]) => {
        const worked = items.filter((i) => i.outcome === 'worked');
        const successRate = Math.round((worked.length / items.length) * 100);
        const best = worked[worked.length - 1] || items[0];
        const avgMttr = Math.round(items.reduce((acc, i) => acc + i.mttrMinutes, 0) / items.length);
        return {
          fix: best.fixApplied,
          successRate,
          applicableCategory: category,
          avgMttrMinutes: avgMttr,
        };
      });

    const runbooks = Array.from(byCategory.entries())
      .slice(0, 5)
      .map(([category, items]) => {
        const latestWorked = items.filter((i) => i.outcome === 'worked').slice(-1)[0] || items[0];
        const avoidSteps = Array.from(new Set(items.flatMap((i) => i.failedSteps))).slice(0, 3);
        const avgMttr = Math.round(items.reduce((acc, i) => acc + i.mttrMinutes, 0) / items.length);
        return {
          failureType: category,
          service: Array.from(new Set(items.map((i) => i.service))).join(', '),
          version: `v${items.length}.0 (learned from ${items.length} incident${items.length > 1 ? 's' : ''})`,
          steps: [
            `Verify signature in logs: ${latestWorked.title}`,
            `Root cause check: ${latestWorked.rootCause}`,
            `Apply verified remediation: ${latestWorked.fixApplied}`,
            'Confirm error rate & p99 latency return to baseline for 5 minutes',
          ],
          avoidSteps,
          estimatedMttrMinutes: Math.max(3, Math.round(avgMttr * 0.65)),
        };
      });

    return {
      generatedAt: new Date().toISOString(),
      source: 'local-synthesis',
      reflectionMarkdown: `Synthesized SRE team knowledge from ${incidents.length} retained incidents across ${byService.size} production services.`,
      recurringPatterns,
      riskiestServices,
      topFixes,
      runbooks,
      basedOnFactsCount: incidents.length,
      reflectToolCalls: [],
    };
  }
}

export const hindsightService = new HindsightMemoryService();
