import { z } from 'zod';
import { env } from '../config/env.js';
import type {
  AnalysisResult,
  RecalledMemory,
  Severity,
  ToolTraceItem,
} from '../types/incident.js';
import { HindsightMemoryService, hindsightService } from './hindsight.js';

const DiagnosisSchema = z.object({
  incidentSummary: z.string().min(1).default('Production incident triage'),
  service: z.string().min(1).default('unknown-service'),
  severity: z
    .string()
    .transform((s): Severity => {
      const u = s.toUpperCase();
      if (u.includes('1')) return 'SEV-1';
      if (u.includes('3')) return 'SEV-3';
      return 'SEV-2';
    })
    .default('SEV-2'),
  category: z.string().min(1).default('Application Error'),
  likelyRootCause: z.string().min(1),
  confidenceScore: z.coerce.number().min(1).max(99).default(50),
  estimatedMttrMinutes: z.coerce.number().min(1).max(240).default(30),
  recommendedSteps: z
    .array(
      z.object({
        step: z.string().min(1),
        command: z
          .string()
          .nullish()
          .transform((v) => v ?? undefined),
        historicalSuccessRate: z.coerce
          .number()
          .min(0)
          .max(100)
          .nullish()
          .transform((v) => (typeof v === 'number' && !Number.isNaN(v) ? v : undefined)),
        warning: z
          .string()
          .nullish()
          .transform((v) => v ?? undefined),
      })
    )
    .min(1),
  similarPastIncidents: z
    .array(
      z.object({
        id: z.string().nullish().transform((v) => v || 'past'),
        title: z.string().min(1),
        service: z.string().nullish().transform((v) => v || 'unknown'),
        rootCause: z.string().nullish().transform((v) => v || ''),
        fixApplied: z.string().nullish().transform((v) => v || ''),
        outcome: z
          .string()
          .nullish()
          .transform((v): 'worked' | 'failed' | 'partial' => {
            const low = (v || '').toLowerCase();
            if (low.includes('fail')) return 'failed';
            if (low.includes('part')) return 'partial';
            return 'worked';
          }),
        mttrMinutes: z.coerce.number().nullish().transform((v) => (typeof v === 'number' && !Number.isNaN(v) ? v : 15)),
      })
    )
    .default([]),
});

type GroqMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    }
  | { role: 'tool'; tool_call_id: string; name: string; content: string };

type GroqChoiceResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      role?: string;
      content?: string | null;
      reasoning?: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
  }>;
  error?: { message?: string; code?: string };
};

const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'recall_past_incidents',
      description:
        'Search Hindsight long-term SRE memory for similar past production incidents, error signatures, root causes, and fix outcomes.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Concise search query describing the error message, symptoms, or stack trace.',
          },
          service: {
            type: 'string',
            description: 'Optional microservice name (e.g., checkout-api, postgres-primary).',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_service_runbook',
      description:
        'Query Hindsight reflected team knowledge for the service/failure pattern to retrieve verified runbook steps and failed steps to avoid.',
      parameters: {
        type: 'object',
        properties: {
          service: {
            type: 'string',
            description: 'Microservice or infrastructure component name.',
          },
          failureType: {
            type: 'string',
            description: 'Failure category such as Connection Pool Exhaustion, Memory Leak, Kafka Lag, TLS Expiry.',
          },
        },
        required: ['service', 'failureType'],
      },
    },
  },
];

function stripThinkAndFences(raw: string): string {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

export function extractJsonDiagnosis(rawText: string): z.infer<typeof DiagnosisSchema> | null {
  try {
    const cleaned = stripThinkAndFences(rawText);
    const parsed = JSON.parse(cleaned);
    const validated = DiagnosisSchema.safeParse(parsed);
    if (validated.success) {
      return validated.data;
    }
    return null;
  } catch {
    return null;
  }
}

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function deriveMemoryMetrics(params: {
  memories: RecalledMemory[];
  service: string;
  category: string;
  modelConfidence: number;
  modelMttr: number;
}): { confidenceScore: number; estimatedMttrMinutes: number } {
  const { memories, service, category, modelConfidence, modelMttr } = params;
  if (memories.length === 0) {
    return {
      confidenceScore: Math.min(99, Math.max(1, Math.round(modelConfidence))),
      estimatedMttrMinutes: Math.min(240, Math.max(1, Math.round(modelMttr))),
    };
  }

  const sameServiceMttrs = memories
    .filter(
      (m) =>
        typeof m.mttrMinutes === 'number' &&
        m.mttrMinutes > 0 &&
        m.service?.toLowerCase() === service.toLowerCase()
    )
    .map((m) => m.mttrMinutes as number);

  const sameCategoryMttrs = memories
    .filter(
      (m) =>
        typeof m.mttrMinutes === 'number' &&
        m.mttrMinutes > 0 &&
        m.category?.toLowerCase() === category.toLowerCase()
    )
    .map((m) => m.mttrMinutes as number);

  const pool = sameServiceMttrs.length > 0 ? sameServiceMttrs : sameCategoryMttrs;
  const medianMttr = computeMedian(pool);
  const estimatedMttrMinutes = medianMttr ?? Math.min(240, Math.max(1, Math.round(modelMttr)));

  const avgScore =
    memories.reduce((sum, m) => sum + (typeof m.score === 'number' ? m.score : 0.65), 0) /
    memories.length;
  const countFactor = Math.min(1, memories.length / 5);
  const confidenceScore = Math.min(
    99,
    Math.max(30, Math.round(35 + countFactor * 30 + avgScore * 34))
  );

  return { confidenceScore, estimatedMttrMinutes };
}

export class IncidentAgentService {
  private hindsight: HindsightMemoryService;
  private unavailableModels = new Set<string>();

  constructor(hindsight: HindsightMemoryService = hindsightService) {
    this.hindsight = hindsight;
  }

  async checkGroqHealth(): Promise<{ configured: boolean; defaultModel: string; fallbackModel: string }> {
    return {
      configured: Boolean(env.groqApiKey),
      defaultModel: env.groqModel,
      fallbackModel: env.groqFallbackModel,
    };
  }

  private async callGroqApi(
    model: string,
    messages: GroqMessage[],
    useTools: boolean
  ): Promise<GroqChoiceResponse> {
    if (!env.groqApiKey) {
      throw new Error('GROQ_API_KEY is not configured');
    }

    const maxRetries = 1;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const body: Record<string, unknown> = {
          model,
          messages,
          temperature: 0.2,
          max_tokens: 1000,
        };
        if (useTools) {
          body.tools = AGENT_TOOLS;
          body.tool_choice = 'auto';
        }

        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${env.groqApiKey}`,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(12000),
        });

        const data = (await res.json()) as GroqChoiceResponse;
        if (!res.ok) {
          const msg = data?.error?.message || `Groq HTTP ${res.status}`;
          if (
            res.status === 404 ||
            msg.includes('does not exist') ||
            msg.includes('requests per day') ||
            msg.includes('RPD')
          ) {
            this.unavailableModels.add(model);
            throw new Error(msg);
          }
          // On 400/401/429, fail over immediately to fallback model with separate TPM quota
          if (res.status === 400 || res.status === 401 || res.status === 429) {
            throw new Error(msg);
          }
          throw new Error(msg);
        }
        return data;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('Unknown Groq error');
        const noRetry =
          lastError.message.includes('does not exist') ||
          lastError.message.includes('Rate limit') ||
          lastError.message.includes('429');
        if (attempt < maxRetries && !noRetry) {
          await new Promise((r) => setTimeout(r, 350));
        } else {
          break;
        }
      }
    }

    throw lastError || new Error('Groq call failed');
  }

  private async executeToolCall(
    name: string,
    argsJson: string,
    collectedMemories: Map<string, RecalledMemory>,
    toolTrace: ToolTraceItem[]
  ): Promise<{ output: string; memoryMode: 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback' }> {
    const start = Date.now();
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(argsJson || '{}') as Record<string, unknown>;
    } catch {
      parsedArgs = { query: argsJson };
    }

    if (name === 'recall_past_incidents') {
      const query = String(parsedArgs.query || '');
      const service = parsedArgs.service ? String(parsedArgs.service) : undefined;
      const recalled = await this.hindsight.recallIncidentMemories(query, service, 4);
      for (const mem of recalled.memories) {
        collectedMemories.set(mem.id, mem);
      }
      const durationMs = Date.now() - start;
      toolTrace.push({
        tool: 'recall_past_incidents',
        args: { query: query.slice(0, 120), service },
        resultSummary: `Recalled ${recalled.memories.length} memories via ${recalled.mode}`,
        durationMs,
      });

      return {
        memoryMode: recalled.mode,
        output: JSON.stringify({
          mode: recalled.mode,
          count: recalled.memories.length,
          memories: recalled.memories.slice(0, 3).map((m) => ({
            id: m.id,
            service: m.service,
            severity: m.severity,
            type: m.type,
            outcome: m.outcome,
            mttrMinutes: m.mttrMinutes,
            text: m.text.slice(0, 180),
          })),
        }),
      };
    }

    if (name === 'get_service_runbook') {
      const service = String(parsedArgs.service || 'unknown');
      const failureType = String(parsedArgs.failureType || '');
      const recalled = await this.hindsight.recallIncidentMemories(
        `${service} ${failureType} runbook fix failed steps`,
        service,
        4
      );
      for (const mem of recalled.memories) {
        collectedMemories.set(mem.id, mem);
      }
      const knowledge = await this.hindsight.reflectTeamKnowledge(false);
      const matchingRunbooks = knowledge.runbooks.filter(
        (rb) =>
          rb.service.toLowerCase().includes(service.toLowerCase()) ||
          rb.failureType.toLowerCase().includes(failureType.toLowerCase())
      );

      const durationMs = Date.now() - start;
      toolTrace.push({
        tool: 'get_service_runbook',
        args: { service, failureType },
        resultSummary: `Found ${matchingRunbooks.length} runbook(s) & ${recalled.memories.length} memories`,
        durationMs,
      });

      return {
        memoryMode: recalled.mode,
        output: JSON.stringify({
          matchingRunbooks,
          relatedMemories: recalled.memories.slice(0, 3).map((m) => m.text),
        }),
      };
    }

    toolTrace.push({
      tool: name,
      args: parsedArgs,
      resultSummary: 'Unknown tool requested',
      durationMs: Date.now() - start,
    });
    return {
      memoryMode: this.hindsight.getModeLabel(),
      output: JSON.stringify({ error: `Unknown tool: ${name}` }),
    };
  }

  private buildSystemPrompt(useMemory: boolean): string {
    if (!useMemory) {
      return `You are a cold-start On-Call SRE assistant with NO access to company incident history, past postmortems, or internal runbooks.
Analyze the alert/log strictly from general engineering knowledge and provide your honest best estimate of confidence and resolution time.
Return ONLY valid JSON matching this exact schema (no markdown fences, no commentary outside JSON):
{
  "incidentSummary": "short 1-line summary",
  "service": "inferred service name",
  "severity": "SEV-1" | "SEV-2" | "SEV-3",
  "category": "short failure category",
  "likelyRootCause": "general plausible root cause (acknowledge lack of org context if unsure)",
  "confidenceScore": number between 1 and 99,
  "estimatedMttrMinutes": number between 1 and 240,
  "recommendedSteps": [
    { "step": "generic diagnostic or fix step", "command": "optional general command" }
  ],
  "similarPastIncidents": []
}`;
    }

    return `You are OnCall Memory, an expert Principal SRE Incident Response Agent connected to Hindsight long-term organizational memory.
Relevant Hindsight memories (if any) are pre-recalled in the prompt below. You may return the JSON diagnosis directly from that context, or optionally call "recall_past_incidents" / "get_service_runbook" only if critical context is missing.

If recalled memories contain past incidents for the same service or error signature:
- Cite the exact past incident IDs/titles in "similarPastIncidents"
- Give specific commands/configs that worked previously, with "historicalSuccessRate" (0-100)
- Add a "warning" on any step that previously FAILED so the on-call engineer does not waste time repeating failed attempts
- Provide an honest confidenceScore and estimatedMttrMinutes based on the evidence.

Return ONLY valid JSON matching this exact schema:
{
  "incidentSummary": "short 1-line summary",
  "service": "service name",
  "severity": "SEV-1" | "SEV-2" | "SEV-3",
  "category": "failure category",
  "likelyRootCause": "specific root cause referencing organizational memory if available",
  "confidenceScore": number (1-99),
  "estimatedMttrMinutes": number (1-240),
  "recommendedSteps": [
    {
      "step": "specific actionable step",
      "command": "exact kubectl/sql/bash/config command if applicable",
      "historicalSuccessRate": number (0-100, optional),
      "warning": "optional warning if an alternative step failed in the past"
    }
  ],
  "similarPastIncidents": [
    {
      "id": "inc-id",
      "title": "incident title",
      "service": "service name",
      "rootCause": "past root cause",
      "fixApplied": "past fix",
      "outcome": "worked" | "failed" | "partial",
      "mttrMinutes": number
    }
  ]
}`;
  }

  async analyzeIncident(input: {
    rawLog: string;
    service?: string;
    severity?: Severity;
    useMemory: boolean;
  }): Promise<AnalysisResult> {
    const trimmedLog = input.rawLog.trim().slice(0, 8000);
    const warnings: string[] = [];
    if (input.rawLog.trim().length > 8000) {
      warnings.push('Input log exceeded 8,000 characters and was safely truncated before LLM triage.');
    }

    const collectedMemories = new Map<string, RecalledMemory>();
    const toolTrace: ToolTraceItem[] = [];
    let memoryMode: AnalysisResult['memoryMode'] = input.useMemory
      ? this.hindsight.getModeLabel()
      : 'disabled';

    // Pre-recall when Memory ON so even if LLM skips tool calling or falls back, Hindsight recall is guaranteed
    let preRecalled: RecalledMemory[] = [];
    if (input.useMemory) {
      const preStart = Date.now();
      const res = await this.hindsight.recallIncidentMemories(trimmedLog, input.service, 6);
      memoryMode = res.mode;
      if (res.error) {
        warnings.push(`Hindsight Cloud unavailable (${res.error}); used local memory fallback.`);
      }
      preRecalled = res.memories;
      for (const m of preRecalled) {
        collectedMemories.set(m.id, m);
      }
      toolTrace.push({
        tool: 'hindsight.recall (pre-triage)',
        args: { service: input.service || 'auto-detect', queryChars: trimmedLog.length },
        resultSummary: `Retrieved ${preRecalled.length} candidate memories (${res.mode})`,
        durationMs: Date.now() - preStart,
      });
    }

    const userPrompt = [
      input.service ? `Reported Service: ${input.service}` : 'Reported Service: Unknown (infer from logs)',
      input.severity ? `Reported Severity: ${input.severity}` : '',
      `Raw Alert / Error Log:\n\`\`\`\n${trimmedLog}\n\`\`\``,
      input.useMemory && preRecalled.length > 0
        ? `\nPre-recalled Hindsight Hints (${preRecalled.length} items):\n${preRecalled
            .slice(0, 3)
            .map(
              (m, idx) =>
                `[${idx + 1}] (${m.id} | ${m.service || 'unknown'} | ${m.outcome || 'worked'} | ${m.mttrMinutes ?? '?'}m) ${m.text.slice(0, 200)}`
            )
            .join('\n')}`
        : input.useMemory
          ? '\nPre-recalled Hindsight Hints: 0 relevant memories found (novel service or empty memory).'
          : '',
    ]
      .filter(Boolean)
      .join('\n');

    const candidateModels = Array.from(
      new Set([
        env.groqModel,
        env.groqFallbackModel,
        'qwen/qwen3.8-27b',
        'openai/gpt-oss-20b',
        'openai/gpt-oss-safeguard-20b',
        'allam-2-7b',
      ])
    ).filter((m) => !this.unavailableModels.has(m));

    if (env.groqApiKey) {
      let liveModelsTried = 0;
      for (let idx = 0; idx < candidateModels.length && liveModelsTried < 2; idx++) {
        const model = candidateModels[idx];
        const mode: AnalysisResult['llmMode'] = idx === 0 ? 'groq-live' : 'groq-fallback-model';
        const prevUnavailableSize = this.unavailableModels.size;
        try {
          const messages: GroqMessage[] = [
            { role: 'system', content: this.buildSystemPrompt(input.useMemory) },
            { role: 'user', content: userPrompt },
          ];

          let finalContent = '';
          const maxTurns = input.useMemory ? 2 : 1;

          for (let turn = 0; turn < maxTurns; turn++) {
            // Only offer tools on turn 0 (and skip tools on lightweight non-tool models like allam-2-7b)
            const supportsTools = !model.startsWith('allam-');
            const allowToolsThisTurn = input.useMemory && turn === 0 && supportsTools;
            const response = await this.callGroqApi(model, messages, allowToolsThisTurn);
            const choice = response.choices?.[0];
            const msg = choice?.message;
            if (!msg) break;

            if (allowToolsThisTurn && msg.tool_calls && msg.tool_calls.length > 0) {
              messages.push({
                role: 'assistant',
                content: msg.content ?? null,
                tool_calls: msg.tool_calls,
              });

              for (const tc of msg.tool_calls) {
                const exec = await this.executeToolCall(
                  tc.function.name,
                  tc.function.arguments,
                  collectedMemories,
                  toolTrace
                );
                memoryMode = exec.memoryMode;
                messages.push({
                  role: 'tool',
                  tool_call_id: tc.id,
                  name: tc.function.name,
                  content: exec.output,
                });
              }
              continue;
            }

            finalContent = msg.content || '';
            break;
          }

          // If model didn't emit final JSON after tool turns, request JSON explicitly without tools
          if (!finalContent) {
            const retryRes = await this.callGroqApi(
              model,
              [...messages, { role: 'user', content: 'Output the final valid JSON diagnosis object now.' }],
              false
            );
            finalContent = retryRes.choices?.[0]?.message?.content || '';
          }

          const parsed = extractJsonDiagnosis(finalContent);
          if (parsed) {
            const memoriesList = input.useMemory ? Array.from(collectedMemories.values()) : [];
            const resolvedService = input.service || parsed.service;
            const resolvedMetrics = input.useMemory
              ? deriveMemoryMetrics({
                  memories: memoriesList,
                  service: resolvedService,
                  category: parsed.category,
                  modelConfidence: parsed.confidenceScore,
                  modelMttr: parsed.estimatedMttrMinutes,
                })
              : {
                  confidenceScore: parsed.confidenceScore,
                  estimatedMttrMinutes: parsed.estimatedMttrMinutes,
                };

            return {
              ...parsed,
              service: resolvedService,
              severity: input.severity || parsed.severity,
              confidenceScore: resolvedMetrics.confidenceScore,
              estimatedMttrMinutes: resolvedMetrics.estimatedMttrMinutes,
              memoriesUsed: memoriesList,
              toolTrace,
              useMemory: input.useMemory,
              llmMode: mode,
              memoryMode,
              modelUsed: model,
              warnings,
            };
          }
          liveModelsTried += 1;
        } catch {
          // A 404 "does not exist" model shouldn't consume our 2 live-model attempts
          if (this.unavailableModels.size === prevUnavailableSize) {
            liveModelsTried += 1;
          }
        }
      }
      warnings.push('Live Groq inference rate-limited or unavailable; used deterministic fallback.');
    } else {
      warnings.push('GROQ_API_KEY missing; using deterministic fallback triage engine.');
    }

    // Deterministic mock fallback when Groq is unavailable/unconfigured
    return this.buildDeterministicFallback({
      rawLog: trimmedLog,
      service: input.service,
      severity: input.severity,
      useMemory: input.useMemory,
      memories: Array.from(collectedMemories.values()),
      toolTrace,
      memoryMode,
      warnings,
    });
  }

  private buildDeterministicFallback(params: {
    rawLog: string;
    service?: string;
    severity?: Severity;
    useMemory: boolean;
    memories: RecalledMemory[];
    toolTrace: ToolTraceItem[];
    memoryMode: AnalysisResult['memoryMode'];
    warnings: string[];
  }): AnalysisResult {
    const lower = params.rawLog.toLowerCase();
    const inferredService =
      params.service ||
      (lower.includes('checkout')
        ? 'checkout-api'
        : lower.includes('kafka')
          ? 'kafka-orders-consumer'
          : lower.includes('postgres') || lower.includes('hikari') || lower.includes('pool')
            ? 'postgres-primary'
            : lower.includes('tls') || lower.includes('x509') || lower.includes('certificate')
              ? 'edge-ingress'
              : lower.includes('oom') || lower.includes('heap')
                ? 'payments-worker'
                : 'core-api');

    const severity: Severity =
      params.severity || (lower.includes('500') || lower.includes('timeout') || lower.includes('oom') ? 'SEV-1' : 'SEV-2');

    const serviceMatchingMemories = params.memories.filter(
      (m) =>
        !params.service ||
        m.service?.toLowerCase() === params.service.toLowerCase() ||
        m.text.toLowerCase().includes(params.service.toLowerCase())
    );

    if (params.useMemory && serviceMatchingMemories.length > 0) {
      const top = serviceMatchingMemories[0];
      const derived = deriveMemoryMetrics({
        memories: serviceMatchingMemories,
        service: inferredService,
        category: top.category || 'Known Production Pattern',
        modelConfidence: 45,
        modelMttr: 30,
      });

      return {
        incidentSummary: `Alert in ${inferredService} matched ${serviceMatchingMemories.length} Hindsight incident memor${serviceMatchingMemories.length === 1 ? 'y' : 'ies'}`,
        service: inferredService,
        severity,
        category: top.category || 'Known Production Pattern',
        likelyRootCause: `Based on recalled memory (${top.id}): ${top.text}`,
        confidenceScore: derived.confidenceScore,
        estimatedMttrMinutes: derived.estimatedMttrMinutes,
        recommendedSteps: [
          {
            step: `Apply proven fix from past ${top.service || inferredService} incident`,
            command: `kubectl rollout status deployment/${inferredService} -n prod && kubectl logs -l app=${inferredService} --tail=100`,
            historicalSuccessRate: 92,
          },
          {
            step: 'Verify error budget & latency recovery in Grafana/Prometheus',
            historicalSuccessRate: 98,
          },
        ],
        similarPastIncidents: serviceMatchingMemories.slice(0, 3).map((m) => ({
          id: m.id,
          title: `Recalled ${m.service || inferredService} incident`,
          service: m.service || inferredService,
          rootCause: m.text.slice(0, 140),
          fixApplied: 'Verified remediation from Hindsight memory',
          outcome: m.outcome || 'worked',
          mttrMinutes: m.mttrMinutes ?? 10,
        })),
        memoriesUsed: serviceMatchingMemories,
        toolTrace: params.toolTrace,
        useMemory: true,
        llmMode: 'mock-fallback',
        memoryMode: params.memoryMode,
        modelUsed: 'deterministic-fallback',
        warnings: params.warnings,
      };
    }

    return {
      incidentSummary: `Generic triage for ${inferredService} (no organizational memory used)`,
      service: inferredService,
      severity,
      category: 'Unclassified Runtime Error',
      likelyRootCause:
        'Potential resource saturation, configuration drift, or upstream dependency failure. Exact organizational root cause cannot be confirmed without historical incident memory.',
      confidenceScore: 42,
      estimatedMttrMinutes: 46,
      recommendedSteps: [
        {
          step: 'Inspect recent deployments and container restart logs',
          command: `kubectl get pods -n prod -l app=${inferredService}`,
        },
        {
          step: 'Check CPU, memory, and DB connection metrics across cluster',
        },
        {
          step: 'Escalate to service owner if symptoms persist after restart',
        },
      ],
      similarPastIncidents: [],
      memoriesUsed: [],
      toolTrace: params.toolTrace,
      useMemory: params.useMemory,
      llmMode: 'mock-fallback',
      memoryMode: params.memoryMode,
      modelUsed: 'deterministic-fallback',
      warnings: params.warnings,
    };
  }
}

export const agentService = new IncidentAgentService();
