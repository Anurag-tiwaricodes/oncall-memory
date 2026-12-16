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
  type: string;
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
  confidenceScore: number;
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

export type CompareResult = {
  memoryOff: AnalysisResult;
  memoryOn: AnalysisResult;
  delta: {
    mttrSavedMinutes: number;
    confidenceGain: number;
    memoriesMatchedCount: number;
  };
};

export type SampleAlert = {
  id: string;
  label: string;
  service: string;
  severity: Severity;
  stage?: 'incident-1' | 'incident-5' | 'incident-15';
  stageTitle?: string;
  stageNarration?: string;
  rawLog: string;
};

export type HealthResponse = {
  status: string;
  hindsight: {
    configured: boolean;
    reachable: boolean;
    mode: 'hindsight-cloud' | 'hindsight-docker' | 'local-fallback';
    url: string;
    bankId: string;
    version?: string;
    error?: string;
  };
  groq: {
    configured: boolean;
    defaultModel: string;
    fallbackModel: string;
  };
  band: {
    configured: boolean;
    mode: 'preview';
    verified: boolean;
    baseUrl: string;
    roomId: string;
  };
  stats: {
    incidentsCount: number;
    memoriesCount: number;
  };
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

export type AnalyticsResponse = {
  summary: {
    totalIncidents: number;
    totalMemories: number;
    totalTimesHelped: number;
    avgMttrEarly: number;
    avgMttrMature: number;
    avgAccuracyEarly: number;
    avgAccuracyMature: number;
    measuredFeedbackCount: number;
    measuredFeedbackCorrect: number;
    measuredFeedbackAccuracy: number | null;
    mttrReductionPercent: number;
    hoursSaved: number;
    hasSyntheticHistory: boolean;
  };
  evalReport: EvalReport | null;
  curve: Array<{
    incidentNumber: number;
    id: string;
    title: string;
    service: string;
    severity: Severity;
    mttrMinutes: number;
    baselineMttrMinutes: number;
    accuracyPercent: number | null;
    diagnosisCorrect: boolean | null;
    isSyntheticSeed: boolean;
    usedMemoryCount: number;
    resolvedAt: string;
  }>;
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

export type BandStatusResponse = {
  configured: boolean;
  mode: 'preview';
  verified: boolean;
  baseUrl: string;
  roomId: string;
  mcpConfigSnippet: Record<string, unknown>;
  setupSteps: string[];
  dispatches: BandDispatch[];
};
