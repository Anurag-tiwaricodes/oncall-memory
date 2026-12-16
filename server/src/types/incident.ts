export type Severity = 'SEV-1' | 'SEV-2' | 'SEV-3';

export type FixStep = {
  step: string;
  command?: string;
  historicalSuccessRate?: number;
  warning?: string;
};

export type RecalledMemory = {
  id: string;
  text: string;
  type: 'world' | 'experience' | 'observation' | string;
  service?: string;
  severity?: string;
  category?: string;
  outcome?: 'worked' | 'failed' | 'partial';
  mttrMinutes?: number;
  tags: string[];
  entities: string[];
  score?: number;
  whyMatched: string;
  timesHelped: number;
  timestamp: string;
  source: 'hindsight' | 'local-fallback';
};

export type ToolTraceItem = {
  tool: string;
  args: Record<string, unknown>;
  resultSummary: string;
  durationMs: number;
};

export type AnalysisResult = {
  incidentSummary: string;
  service: string;
  severity: Severity;
  category: string;
  likelyRootCause: string;
  confidenceScore: number; // 0 - 100
  estimatedMttrMinutes: number;
  recommendedSteps: FixStep[];
  similarPastIncidents: Array<{
    id: string;
    title: string;
    service: string;
    rootCause: string;
    fixApplied: string;
    outcome: 'worked' | 'failed' | 'partial';
    mttrMinutes: number;
  }>;
  memoriesUsed: RecalledMemory[];
  toolTrace: ToolTraceItem[];
  useMemory: boolean;
  llmMode: 'groq-live' | 'groq-fallback-model' | 'mock-fallback';
  memoryMode: 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback' | 'disabled';
  modelUsed: string;
  warnings: string[];
};

export type StoredIncident = {
  id: string;
  incidentNumber: number;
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
  baselineMttrMinutes: number;
  accuracyPercent?: number;
  diagnosisCorrect?: boolean;
  isSyntheticSeed?: boolean;
  usedMemoryCount: number;
  recalledMemoryIds: string[];
  resolvedAt: string;
  hindsightSynced: boolean;
};

export type EvalIncidentResult = {
  incidentNumber: number;
  id: string;
  service: string;
  title: string;
  memoriesRecalledCount: number;
  memoryOffCorrect: 0 | 1;
  memoryOnCorrect: 0 | 1;
  memoryOffRollingAccuracy: number;
  memoryOnRollingAccuracy: number;
  judgeReasonOff: string;
  judgeReasonOn: string;
  offModel: string;
  onModel: string;
};

export type EvalReport = {
  generatedAt: string;
  bankId: string;
  totalEvaluated: number;
  memoryOffAccuracy: number;
  memoryOnAccuracy: number;
  accuracyLiftPoints: number;
  results: EvalIncidentResult[];
};

export type StoredMemoryMeta = {
  id: string;
  documentId: string;
  incidentId: string;
  incidentNumber: number;
  title: string;
  service: string;
  severity: Severity;
  category: string;
  outcome: 'worked' | 'failed' | 'partial';
  mttrMinutes: number;
  summary: string;
  tags: string[];
  timesHelped: number;
  createdAt: string;
  hindsightSynced: boolean;
};

export type TeamKnowledge = {
  generatedAt: string;
  source: 'hindsight-reflect' | 'local-synthesis';
  reflectionMarkdown: string;
  recurringPatterns: Array<{
    pattern: string;
    frequency: string;
    affectedServices: string[];
    signal: string;
  }>;
  riskiestServices: Array<{
    service: string;
    incidentCount: number;
    avgMttrMinutes: number;
    primaryRisk: string;
  }>;
  topFixes: Array<{
    fix: string;
    successRate: number;
    applicableCategory: string;
    avgMttrMinutes: number;
  }>;
  runbooks: Array<{
    failureType: string;
    service: string;
    version: string;
    steps: string[];
    avoidSteps: string[];
    estimatedMttrMinutes: number;
  }>;
  basedOnFactsCount: number;
  reflectToolCalls: Array<{ tool: string; durationMs?: number }>;
};

export type BandDispatch = {
  id: string;
  timestamp: string;
  service: string;
  severity: Severity;
  title: string;
  message: string;
  roomId: string;
  mode: 'band-live' | 'band-preview';
  status: 'sent' | 'simulated' | 'error';
  detail?: string;
};
