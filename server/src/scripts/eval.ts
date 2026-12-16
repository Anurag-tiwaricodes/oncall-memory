import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { env } from '../config/env.js';
import { SEED_INCIDENTS } from '../data/seedIncidents.js';
import { IncidentAgentService } from '../services/groq.js';
import { HindsightMemoryService } from '../services/hindsight.js';
import { LocalStore } from '../services/store.js';
import type { AnalysisResult, EvalIncidentResult, EvalReport, StoredIncident } from '../types/incident.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evalOutPath = path.resolve(__dirname, '../../data/eval.json');

const JudgeSchema = z.object({
  memoryOffCorrect: z.union([z.literal(0), z.literal(1)]),
  memoryOnCorrect: z.union([z.literal(0), z.literal(1)]),
  reasonOff: z.string().min(1),
  reasonOn: z.string().min(1),
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractJsonObject(raw: string): unknown {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) cleaned = fence[1].trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first >= 0 && last > first) cleaned = cleaned.slice(first, last + 1);
  return JSON.parse(cleaned);
}

async function judgePairWithGroq(
  incident: StoredIncident,
  offResult: AnalysisResult,
  onResult: AnalysisResult
): Promise<z.infer<typeof JudgeSchema>> {
  const models = Array.from(
    new Set(['openai/gpt-oss-safeguard-20b', 'allam-2-7b', 'qwen/qwen3.8-27b', env.groqModel])
  );

  const prompt = `Incident #${incident.incidentNumber} (${incident.service}): ${incident.title}
GROUND TRUTH Root Cause: ${incident.rootCause}
GROUND TRUTH Fix: ${incident.fixApplied}

Memory OFF Root Cause: ${offResult.likelyRootCause}
Memory OFF Fix: ${offResult.recommendedSteps.slice(0, 2).map((s) => `${s.step}${s.command ? ` [${s.command}]` : ''}`).join(' | ')}

Memory ON Root Cause: ${onResult.likelyRootCause}
Memory ON Fix: ${onResult.recommendedSteps.slice(0, 2).map((s) => `${s.step}${s.command ? ` [${s.command}]` : ''}`).join(' | ')}

Score 1 ONLY if the candidate identifies the specific ground-truth root cause mechanism AND an actionable matching fix; else 0.
Return ONLY JSON: {"memoryOffCorrect":0|1,"memoryOnCorrect":0|1,"reasonOff":"short","reasonOn":"short"}`;

  if (env.groqApiKey) {
    for (const model of models) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${env.groqApiKey}`,
            },
            body: JSON.stringify({
              model,
              temperature: 0,
              max_tokens: 450,
              messages: [
                {
                  role: 'system',
                  content:
                    'You are a strict SRE evaluator. Output ONLY valid JSON matching {"memoryOffCorrect":0|1,"memoryOnCorrect":0|1,"reasonOff":"short","reasonOn":"short"}.',
                },
                { role: 'user', content: prompt },
              ],
            }),
            signal: AbortSignal.timeout(15000),
          });

          const json = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
            error?: { message?: string };
          };

          if (res.status === 429) {
            const msg = json?.error?.message || '';
            if (msg.includes('requests per day') || msg.includes('RPD')) {
              break; // Switch to next model immediately
            }
            const match = msg.match(/try again in ([\d.]+)s/i);
            const waitMs = match ? Math.min(25000, Math.ceil(Number(match[1]) * 1000) + 600) : 10000;
            await sleep(waitMs);
            continue;
          }

          if (!res.ok) break;
          const content = json.choices?.[0]?.message?.content || '';
          const parsed = JudgeSchema.safeParse(extractJsonObject(content));
          if (parsed.success) return parsed.data;
        } catch {
          await sleep(1500);
        }
      }
    }
  }

  // Deterministic fallback judge if LLM judge is unreachable
  const scoreByKeywords = (res: AnalysisResult): 0 | 1 => {
    const text = `${res.likelyRootCause} ${res.recommendedSteps.map((s) => `${s.step} ${s.command || ''}`).join(' ')}`.toLowerCase();
    const keywords = `${incident.rootCause} ${incident.fixApplied}`
      .toLowerCase()
      .split(/[^a-z0-9_.:-]+/)
      .filter((w) => w.length >= 5);
    const hits = new Set(keywords.filter((kw) => text.includes(kw))).size;
    return hits >= 3 ? 1 : 0;
  };

  const offScore = scoreByKeywords(offResult);
  const onScore = scoreByKeywords(onResult);
  return {
    memoryOffCorrect: offScore,
    memoryOnCorrect: onScore,
    reasonOff: 'Fallback keyword alignment check against ground-truth root cause and fix.',
    reasonOn: 'Fallback keyword alignment check against ground-truth root cause and fix.',
  };
}

async function selectEvalModel(): Promise<string> {
  if (process.env.EVAL_MODEL) return process.env.EVAL_MODEL;
  if (!env.groqApiKey) return env.groqModel;
  try {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.groqApiKey}`,
      },
      body: JSON.stringify({
        model: env.groqModel,
        max_tokens: 5,
        messages: [{ role: 'user', content: 'OK' }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return env.groqModel;
  } catch {
    // Fall through to available high-RPD model
  }
  return 'allam-2-7b';
}

async function main() {
  const chosenModel = await selectEvalModel();
  env.groqModel = chosenModel;
  console.log(`[Eval] Using triage model: ${chosenModel}`);

  const evalBankId = 'oncall-memory-eval';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oncall-eval-'));
  const evalStore = new LocalStore(path.join(tempDir, 'eval-store.json'));
  const evalHindsight = new HindsightMemoryService(evalStore, evalBankId);
  const evalAgent = new IncidentAgentService(evalHindsight);

  console.log(`[Eval] Resetting isolated Hindsight eval bank: ${evalBankId}...`);
  await evalHindsight.deleteBank();
  await evalHindsight.ensureBank();

  const sorted = [...SEED_INCIDENTS].sort((a, b) => a.incidentNumber - b.incidentNumber);
  const results: EvalIncidentResult[] = [];
  let offSum = 0;
  let onSum = 0;

  for (let i = 0; i < sorted.length; i++) {
    const inc = sorted[i];
    console.log(`[Eval ${i + 1}/${sorted.length}] Incident #${inc.incidentNumber} (${inc.service})...`);

    const offRes = await evalAgent.analyzeIncident({
      rawLog: inc.rawLog,
      service: inc.service,
      severity: inc.severity,
      useMemory: false,
    });
    await sleep(3000);

    const onRes = await evalAgent.analyzeIncident({
      rawLog: inc.rawLog,
      service: inc.service,
      severity: inc.severity,
      useMemory: true,
    });
    await sleep(2000);

    const judgment = await judgePairWithGroq(inc, offRes, onRes);
    offSum += judgment.memoryOffCorrect;
    onSum += judgment.memoryOnCorrect;

    const count = i + 1;
    const row: EvalIncidentResult = {
      incidentNumber: inc.incidentNumber,
      id: inc.id,
      service: inc.service,
      title: inc.title,
      memoriesRecalledCount: onRes.memoriesUsed.length,
      memoryOffCorrect: judgment.memoryOffCorrect,
      memoryOnCorrect: judgment.memoryOnCorrect,
      memoryOffRollingAccuracy: Math.round((offSum / count) * 100),
      memoryOnRollingAccuracy: Math.round((onSum / count) * 100),
      judgeReasonOff: judgment.reasonOff,
      judgeReasonOn: judgment.reasonOn,
      offModel: offRes.modelUsed,
      onModel: onRes.modelUsed,
    };
    results.push(row);

    console.log(
      `  -> OFF=${row.memoryOffCorrect} (${row.memoryOffRollingAccuracy}% rolling, ${row.offModel}) | ON=${row.memoryOnCorrect} (${row.memoryOnRollingAccuracy}% rolling, ${row.memoriesRecalledCount} mem, ${row.onModel})`
    );

    // Retain ONLY after evaluating so future incidents can recall it
    await evalHindsight.retainIncident({ ...inc }, { async: false });
    await sleep(12000);
  }

  const memoryOffAccuracy = Math.round((offSum / results.length) * 100);
  const memoryOnAccuracy = Math.round((onSum / results.length) * 100);

  const report: EvalReport = {
    generatedAt: new Date().toISOString(),
    bankId: evalBankId,
    totalEvaluated: results.length,
    memoryOffAccuracy,
    memoryOnAccuracy,
    accuracyLiftPoints: memoryOnAccuracy - memoryOffAccuracy,
    results,
  };

  fs.mkdirSync(path.dirname(evalOutPath), { recursive: true });
  fs.writeFileSync(evalOutPath, JSON.stringify(report, null, 2), 'utf8');
  fs.rmSync(tempDir, { recursive: true, force: true });

  console.log(
    `[Eval] Complete! Saved to ${evalOutPath}\n  Memory OFF: ${memoryOffAccuracy}% (${offSum}/${results.length})\n  Memory ON:  ${memoryOnAccuracy}% (${onSum}/${results.length})\n  Lift:       +${report.accuracyLiftPoints} pts`
  );
}

main().catch((err) => {
  console.error('[Eval] Failed:', err);
  process.exit(1);
});
