import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Columns2,
  Database,
  History,
  LineChart,
  Moon,
  Play,
  RotateCcw,
  Send,
  Sun,
  Terminal,
} from 'lucide-react';
import { api } from './api';
import { CompareView } from './components/CompareView';
import { DemoModePlayer } from './components/DemoModePlayer';
import { KnowledgeView } from './components/KnowledgeView';
import { LearningCurveChart } from './components/LearningCurveChart';
import { MemoryUsedPanel } from './components/MemoryUsedPanel';
import { ResolveForm } from './components/ResolveForm';
import { TimelineAndBandView } from './components/TimelineAndBandView';
import type {
  AnalysisResult,
  AnalyticsResponse,
  BandStatusResponse,
  CompareResult,
  HealthResponse,
  SampleAlert,
  Severity,
  StoredMemoryMeta,
  TeamKnowledge,
} from './types';

type Tab = 'console' | 'compare' | 'curve' | 'knowledge' | 'timeline';
type Theme = 'dark' | 'light';

export function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('oncall-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('oncall-theme', theme);
  }, [theme]);

  const [activeTab, setActiveTab] = useState<Tab>('console');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [samples, setSamples] = useState<SampleAlert[]>([]);
  const [demoStages, setDemoStages] = useState<SampleAlert[]>([]);
  const [demoActive, setDemoActive] = useState(false);

  // Console state
  const [selectedSampleId, setSelectedSampleId] = useState('');
  const [rawLog, setRawLog] = useState('');
  const [service, setService] = useState('');
  const [severity, setSeverity] = useState<Severity>('SEV-1');
  const [useMemory, setUseMemory] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [resultTab, setResultTab] = useState<'diagnosis' | 'resolve'>('diagnosis');
  const [consoleError, setConsoleError] = useState<string | null>(null);
  const [bandNotice, setBandNotice] = useState<string | null>(null);

  // Compare state
  const [comparing, setComparing] = useState(false);
  const [compareResult, setCompareResult] = useState<CompareResult | null>(null);

  // Other views state
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [knowledge, setKnowledge] = useState<TeamKnowledge | null>(null);
  const [knowledgeLoading, setKnowledgeLoading] = useState(false);
  const [memories, setMemories] = useState<StoredMemoryMeta[]>([]);
  const [memoriesSource, setMemoriesSource] = useState<string>('local-store');
  const [memoryServices, setMemoryServices] = useState<string[]>([]);
  const [serviceFilter, setServiceFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [bandStatus, setBandStatus] = useState<BandStatusResponse | null>(null);

  const [seeding, setSeeding] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, s, a, m, b] = await Promise.all([
        api.health(),
        api.samples(),
        api.analytics(),
        api.memories(serviceFilter, severityFilter),
        api.bandStatus(),
      ]);
      setHealth(h);
      setSamples(s.samples);
      setDemoStages(s.demoStages);
      setAnalytics(a);
      setMemories(m.memories);
      setMemoriesSource(m.source || 'local-store');
      setMemoryServices(m.services);
      setBandStatus(b);
      if (s.samples.length > 0 && !rawLog) {
        setSelectedSampleId(s.samples[0].id);
        setRawLog(s.samples[0].rawLog);
        setService(s.samples[0].service);
        setSeverity(s.samples[0].severity);
      }
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Unable to reach OnCall Memory backend.');
    }
  }, [rawLog, serviceFilter, severityFilter]);

  useEffect(() => {
    refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api
      .memories(serviceFilter, severityFilter)
      .then((m) => {
        setMemories(m.memories);
        setMemoriesSource(m.source || 'local-store');
        setMemoryServices(m.services);
      })
      .catch(() => {});
  }, [serviceFilter, severityFilter]);

  const loadKnowledge = async (forceRefresh = false) => {
    setKnowledgeLoading(true);
    try {
      const k = await api.knowledge(forceRefresh);
      setKnowledge(k);
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Failed to reflect team knowledge.');
    } finally {
      setKnowledgeLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'knowledge' && !knowledge) {
      loadKnowledge(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const handleSampleSelect = (sampleId: string) => {
    setSelectedSampleId(sampleId);
    const chosen = samples.find((s) => s.id === sampleId);
    if (!chosen) return;
    setRawLog(chosen.rawLog);
    setService(chosen.service);
    setSeverity(chosen.severity);
    setConsoleError(null);
  };

  const handleAnalyze = async (override?: {
    rawLog: string;
    service?: string;
    severity?: Severity;
    useMemory?: boolean;
  }) => {
    const logToRun = override?.rawLog ?? rawLog;
    const svcToRun = override?.service ?? service;
    const sevToRun = override?.severity ?? severity;
    const memFlag = override?.useMemory ?? useMemory;

    setConsoleError(null);
    setBandNotice(null);
    if (!logToRun.trim() || logToRun.trim().length < 5) {
      setConsoleError('Paste an alert or stack trace (at least 5 characters) to diagnose.');
      return;
    }

    setAnalyzing(true);
    try {
      const res = await api.analyze({
        rawLog: logToRun,
        service: svcToRun || undefined,
        severity: sevToRun,
        useMemory: memFlag,
      });
      setAnalysis(res);
      setResultTab('diagnosis');
    } catch (err) {
      setConsoleError(err instanceof Error ? err.message : 'Incident analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCompare = async () => {
    setConsoleError(null);
    if (!rawLog.trim() || rawLog.trim().length < 5) {
      setConsoleError('Paste or select an alert log first.');
      return;
    }
    setActiveTab('compare');
    setComparing(true);
    try {
      const res = await api.compare({
        rawLog,
        service: service || undefined,
        severity,
      });
      setCompareResult(res);
    } catch (err) {
      setBannerMsg(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setComparing(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    setBannerMsg(null);
    try {
      const res = await api.seed();
      setBannerMsg(
        `Seeded ${res.seeded.total} incidents (${res.seeded.syncedCount} synced to ${res.seeded.mode}).`
      );
      await refreshAll();
      await loadKnowledge(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Seed failed.';
      if (msg.includes('Forbidden')) {
        const token = window.prompt('Admin action protected. Enter ADMIN_TOKEN:');
        if (token) {
          try {
            const res = await api.seed(token);
            setBannerMsg(
              `Seeded ${res.seeded.total} incidents (${res.seeded.syncedCount} synced to ${res.seeded.mode}).`
            );
            await refreshAll();
            await loadKnowledge(true);
          } catch (retryErr) {
            setBannerMsg(retryErr instanceof Error ? retryErr.message : 'Seed failed.');
          }
        } else {
          setBannerMsg(msg);
        }
      } else {
        setBannerMsg(msg);
      }
    } finally {
      setSeeding(false);
    }
  };

  const handleReset = async () => {
    try {
      await api.reset();
      setAnalysis(null);
      setCompareResult(null);
      setKnowledge(null);
      setBannerMsg('Local incident timeline reset to 0 (cold-start state ready).');
      await refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reset failed.';
      if (msg.includes('Forbidden')) {
        const token = window.prompt('Admin action protected. Enter ADMIN_TOKEN:');
        if (token) {
          try {
            await api.reset(token);
            setAnalysis(null);
            setCompareResult(null);
            setKnowledge(null);
            setBannerMsg('Local incident timeline reset to 0 (cold-start state ready).');
            await refreshAll();
          } catch (retryErr) {
            setBannerMsg(retryErr instanceof Error ? retryErr.message : 'Reset failed.');
          }
        } else {
          setBannerMsg(msg);
        }
      } else {
        setBannerMsg(msg);
      }
    }
  };

  const handleEscalateToBand = async () => {
    if (!analysis) return;
    try {
      const dispatch = await api.bandDispatch({
        service: analysis.service,
        severity: analysis.severity,
        title: analysis.incidentSummary,
        rootCause: analysis.likelyRootCause,
        recommendedStep: analysis.recommendedSteps[0]?.command || analysis.recommendedSteps[0]?.step,
        confidenceScore: analysis.confidenceScore,
        estimatedMttrMinutes: analysis.estimatedMttrMinutes,
      });
      setBandNotice(`Escalated to ${dispatch.roomId} (${dispatch.status}).`);
      const b = await api.bandStatus();
      setBandStatus(b);
    } catch (err) {
      setBandNotice(err instanceof Error ? err.message : 'Band dispatch failed.');
    }
  };

  const handleDemoStage = async (sample: SampleAlert) => {
    setActiveTab('console');
    setSelectedSampleId(sample.id);
    setRawLog(sample.rawLog);
    setService(sample.service);
    setSeverity(sample.severity);
    setUseMemory(true);
    await handleAnalyze({
      rawLog: sample.rawLog,
      service: sample.service,
      severity: sample.severity,
      useMemory: true,
    });
  };

  const navItems: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'console', label: 'Console', icon: <Terminal className="h-4 w-4" /> },
    { id: 'compare', label: 'ON vs OFF', icon: <Columns2 className="h-4 w-4" /> },
    { id: 'curve', label: 'Learning Curve', icon: <LineChart className="h-4 w-4" /> },
    { id: 'knowledge', label: 'Knowledge', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'timeline', label: 'Timeline & Band', icon: <History className="h-4 w-4" /> },
  ];

  const currentTabLabel = navItems.find((n) => n.id === activeTab)?.label || 'Console';

  return (
    <div
      className="flex min-h-screen flex-col md:flex-row"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      {/* Left Navigation Sidebar */}
      <aside
        className="divider-line flex w-full shrink-0 flex-col justify-between border-b md:sticky md:top-0 md:h-screen md:w-60 md:border-r md:border-b-0"
        style={{ backgroundColor: 'var(--bg-sidebar)' }}
      >
        <div>
          <div className="flex items-center justify-between px-5 py-4 md:py-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-6 w-6 items-center justify-center rounded bg-emerald-500/15">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
              </div>
              <span className="text-pri text-sm font-semibold tracking-tight">OnCall Memory</span>
            </div>
          </div>

          <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0">
            {navItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  style={active ? { backgroundColor: 'var(--bg-active)' } : undefined}
                  className={`flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium transition ${
                    active ? 'text-pri' : 'text-sec hover:text-pri'
                  }`}
                >
                  <span className={active ? 'text-emerald-500' : 'text-mut'}>{tab.icon}</span>
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Quiet Sidebar Footer */}
        <div className="divider-line hidden space-y-3 border-t p-4 md:block">
          <button
            onClick={() => {
              setDemoActive(true);
              setActiveTab('console');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-emerald-500"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Demo Walkthrough
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={handleSeed}
              disabled={seeding}
              className="surface-subtle text-sec hover:text-pri flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] disabled:opacity-50"
            >
              <Database className="h-3 w-3" />
              {seeding ? 'Seeding...' : 'Seed 25'}
            </button>
            <button
              onClick={handleReset}
              className="surface-subtle text-sec hover:text-pri flex items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-[11px]"
              title="Reset local state"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          </div>

          <div className="text-mut flex items-center justify-between pt-1 text-[11px]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health?.hindsight.reachable ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {health?.hindsight.mode === 'hindsight-cloud'
                ? 'Hindsight Cloud'
                : health?.hindsight.mode || 'Connecting'}
            </span>
            <span className="tabular-nums">{health?.stats.memoriesCount ?? 0} mem</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Bar with Dark / Light Toggle */}
        <header className="divider-line flex h-14 items-center justify-between border-b px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <h1 className="text-pri text-sm font-medium">{currentTabLabel}</h1>
            <span className="text-mut hidden text-xs sm:inline">
              · Bank: <code className="text-sec">{health?.hindsight.bankId || 'oncall-memory-prod'}</code>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-mut hidden text-xs md:inline">
              Model:{' '}
              <span className="text-sec">
                {analysis?.modelUsed || health?.groq.defaultModel || 'openai/gpt-oss-120b'}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="surface-subtle text-sec hover:text-pri inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition"
              aria-label="Toggle Dark and Light theme"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span>Dark</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-2 md:hidden">
              <button
                onClick={() => {
                  setDemoActive(true);
                  setActiveTab('console');
                }}
                className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white"
              >
                Demo
              </button>
              <button
                onClick={handleSeed}
                disabled={seeding}
                className="surface-subtle text-sec rounded-md px-2.5 py-1 text-xs"
              >
                Seed
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-6 lg:p-8">
          {bannerMsg && (
            <div className="surface-card text-sec mb-6 flex items-center justify-between gap-2 rounded-md px-4 py-2.5 text-xs">
              <span>{bannerMsg}</span>
              <button onClick={() => setBannerMsg(null)} className="text-mut hover:text-pri">
                Dismiss
              </button>
            </div>
          )}

          <DemoModePlayer
            stages={demoStages}
            active={demoActive}
            onClose={() => setDemoActive(false)}
            onRunStage={handleDemoStage}
          />

          {activeTab === 'console' && (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="space-y-6 lg:col-span-8">
                {/* Alert Composer */}
                <section className="surface-card rounded-lg p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sec text-xs font-medium">Sample alert</span>
                      <select
                        value={selectedSampleId}
                        onChange={(e) => handleSampleSelect(e.target.value)}
                        className="input-field rounded-md px-2.5 py-1.5 text-xs"
                      >
                        {samples.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <label className="text-sec inline-flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={useMemory}
                        onChange={(e) => setUseMemory(e.target.checked)}
                        className="accent-emerald-500"
                      />
                      <span>Use Hindsight Memory</span>
                    </label>
                  </div>

                  <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      value={service}
                      onChange={(e) => setService(e.target.value)}
                      placeholder="Service (auto-detect if empty)"
                      className="input-field rounded-md px-3 py-1.5 text-xs sm:col-span-2"
                    />
                    <select
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value as Severity)}
                      className="input-field rounded-md px-3 py-1.5 text-xs"
                    >
                      <option value="SEV-1">SEV-1 · Outage</option>
                      <option value="SEV-2">SEV-2 · Degraded</option>
                      <option value="SEV-3">SEV-3 · Minor</option>
                    </select>
                  </div>

                  <textarea
                    rows={5}
                    value={rawLog}
                    onChange={(e) => setRawLog(e.target.value)}
                    placeholder="Paste PagerDuty alert, pod stack trace, or error log..."
                    className="input-field font-mono w-full rounded-md p-3.5 text-xs leading-relaxed"
                  />

                  {consoleError && (
                    <div className="mt-3 rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
                      {consoleError}
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleCompare}
                      disabled={analyzing || comparing}
                      className="surface-subtle text-sec hover:text-pri rounded-md px-3 py-1.5 text-xs font-medium transition disabled:opacity-50"
                    >
                      Compare Memory ON vs OFF
                    </button>

                    <button
                      type="button"
                      onClick={() => handleAnalyze()}
                      disabled={analyzing}
                      className="rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {analyzing ? 'Diagnosing...' : 'Diagnose Incident'}
                    </button>
                  </div>
                </section>

                {/* Diagnosis Card */}
                {analysis && (
                  <section className="surface-card rounded-lg">
                    <div className="divider-line flex flex-wrap items-start justify-between gap-4 border-b p-5">
                      <div>
                        <div className="flex items-center gap-2 text-xs">
                          <span
                            className={`font-medium ${
                              analysis.severity === 'SEV-1'
                                ? 'text-rose-500'
                                : analysis.severity === 'SEV-2'
                                  ? 'text-amber-500'
                                  : 'text-sec'
                            }`}
                          >
                            {analysis.severity}
                          </span>
                          <span className="text-mut">·</span>
                          <span className="text-pri font-mono">{analysis.service}</span>
                          <span className="text-mut">·</span>
                          <span className="text-mut">{analysis.category}</span>
                        </div>
                        <h2 className="text-pri mt-1.5 text-base font-medium">
                          {analysis.incidentSummary}
                        </h2>
                      </div>

                      <div className="tabular-nums flex items-center gap-5 text-right">
                        <div>
                          <div className="text-mut text-[11px]">Confidence</div>
                          <div className="text-lg font-semibold text-emerald-500">
                            {analysis.confidenceScore}%
                          </div>
                        </div>
                        <div>
                          <div className="text-mut text-[11px]">Est. MTTR</div>
                          <div className="text-pri text-lg font-semibold">
                            {analysis.estimatedMttrMinutes}m
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="divider-line flex items-center justify-between border-b px-5">
                      <div className="flex gap-5">
                        <button
                          type="button"
                          onClick={() => setResultTab('diagnosis')}
                          className={`border-b-2 py-2.5 text-xs font-medium transition ${
                            resultTab === 'diagnosis'
                              ? 'border-emerald-500 text-pri'
                              : 'border-transparent text-mut hover:text-pri'
                          }`}
                        >
                          Root Cause & Fix
                        </button>
                        <button
                          type="button"
                          onClick={() => setResultTab('resolve')}
                          className={`border-b-2 py-2.5 text-xs font-medium transition ${
                            resultTab === 'resolve'
                              ? 'border-emerald-500 text-pri'
                              : 'border-transparent text-mut hover:text-pri'
                          }`}
                        >
                          Resolve & Retain in Hindsight
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={handleEscalateToBand}
                        className="text-sec hover:text-pri inline-flex items-center gap-1.5 text-xs transition"
                      >
                        <Send className="h-3 w-3" />
                        Escalate to Band
                      </button>
                    </div>

                    <div className="p-5">
                      {analysis.warnings.length > 0 && (
                        <div className="mb-4 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-500">
                          {analysis.warnings.join(' ')}
                        </div>
                      )}

                      {bandNotice && (
                        <div className="mb-4 flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          {bandNotice}
                        </div>
                      )}

                      {resultTab === 'diagnosis' ? (
                        <div className="space-y-6">
                          <div>
                            <div className="text-mut text-[11px] font-medium uppercase tracking-wider">
                              Likely Root Cause
                            </div>
                            <p className="text-pri mt-2 text-sm leading-relaxed">
                              {analysis.likelyRootCause}
                            </p>
                          </div>

                          <div>
                            <div className="text-mut text-[11px] font-medium uppercase tracking-wider">
                              Recommended Steps
                            </div>
                            <div className="divide-y divider-line mt-3">
                              {analysis.recommendedSteps.map((s, idx) => (
                                <div
                                  key={idx}
                                  className="divider-line py-3.5 first:pt-0 last:pb-0 text-xs"
                                >
                                  <div className="flex items-baseline justify-between gap-3">
                                    <span className="text-pri font-medium">
                                      <span className="text-mut tabular-nums mr-2">
                                        {idx + 1}.
                                      </span>
                                      {s.step}
                                    </span>
                                    {typeof s.historicalSuccessRate === 'number' && (
                                      <span className="tabular-nums shrink-0 text-[11px] text-emerald-500">
                                        {s.historicalSuccessRate}% success
                                      </span>
                                    )}
                                  </div>
                                  {s.command && (
                                    <pre className="surface-subtle text-sec mt-2 overflow-x-auto rounded-md px-3 py-2 text-[11px]">
                                      {s.command}
                                    </pre>
                                  )}
                                  {s.warning && (
                                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-500">
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                      {s.warning}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          {analysis.similarPastIncidents.length > 0 && (
                            <div className="divider-line border-t pt-5">
                              <div className="text-mut text-[11px] font-medium uppercase tracking-wider">
                                Similar Past Incidents
                              </div>
                              <div className="divide-y divider-line mt-3">
                                {analysis.similarPastIncidents.map((inc, idx) => (
                                  <div
                                    key={`${inc.id}-${idx}`}
                                    className="divider-line flex items-baseline justify-between gap-4 py-2.5 first:pt-0 last:pb-0 text-xs"
                                  >
                                    <div>
                                      <span className="text-sec font-mono">{inc.id}</span>
                                      <span className="text-mut mx-2">·</span>
                                      <span className="text-pri">{inc.title}</span>
                                      <p className="text-mut mt-0.5 text-[11px]">
                                        Fix: {inc.fixApplied}
                                      </p>
                                    </div>
                                    <span className="text-mut tabular-nums shrink-0 text-[11px]">
                                      {inc.mttrMinutes}m
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <ResolveForm
                          key={analysis.incidentSummary + analysis.modelUsed}
                          rawLog={rawLog}
                          analysis={analysis}
                          onRetained={refreshAll}
                        />
                      )}
                    </div>
                  </section>
                )}
              </div>

              <div className="lg:col-span-4">
                <MemoryUsedPanel
                  memories={analysis?.memoriesUsed ?? []}
                  toolTrace={analysis?.toolTrace ?? []}
                  memoryMode={
                    analysis?.memoryMode ??
                    (useMemory ? health?.hindsight.mode ?? 'hindsight-cloud' : 'disabled')
                  }
                  loading={analyzing}
                />
              </div>
            </div>
          )}

          {activeTab === 'compare' && (
            <CompareView
              compareResult={compareResult}
              loading={comparing}
              onRunSampleCompare={handleCompare}
            />
          )}

          {activeTab === 'curve' && <LearningCurveChart analytics={analytics} />}

          {activeTab === 'knowledge' && (
            <KnowledgeView
              knowledge={knowledge}
              loading={knowledgeLoading}
              onRefresh={() => loadKnowledge(true)}
            />
          )}

          {activeTab === 'timeline' && (
            <TimelineAndBandView
              memories={memories}
              memoriesSource={memoriesSource}
              services={memoryServices}
              serviceFilter={serviceFilter}
              severityFilter={severityFilter}
              onFilterChange={(s, sev) => {
                setServiceFilter(s);
                setSeverityFilter(sev);
              }}
              bandStatus={bandStatus}
              onTestBandDispatch={async () => {
                await api.bandDispatch({
                  service: service || 'checkout-api',
                  severity,
                  title: 'Band Desktop War Room Ping',
                  rootCause: 'HikariCP pool exhaustion recalled from Hindsight memory',
                  recommendedStep: 'Switch promo-engine DB_PORT to PgBouncer 6432',
                  confidenceScore: 93,
                  estimatedMttrMinutes: 6,
                });
                const b = await api.bandStatus();
                setBandStatus(b);
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
