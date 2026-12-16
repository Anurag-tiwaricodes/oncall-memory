import { useState } from 'react';
import { ChevronDown, ChevronRight, Database, Sparkles } from 'lucide-react';
import type { AnalysisResult, RecalledMemory, ToolTraceItem } from '../types';

interface Props {
  memories: RecalledMemory[];
  toolTrace: ToolTraceItem[];
  memoryMode: AnalysisResult['memoryMode'];
  loading: boolean;
}

export function MemoryUsedPanel({ memories, toolTrace, memoryMode, loading }: Props) {
  const [showTrace, setShowTrace] = useState(false);

  const modeLabel =
    memoryMode === 'hindsight-cloud'
      ? 'Hindsight Cloud'
      : memoryMode === 'hindsight-docker'
        ? 'Hindsight Local'
        : memoryMode === 'local-fallback'
          ? 'Local Fallback'
          : 'Memory Off';

  return (
    <aside className="surface-card flex flex-col rounded-lg">
      <div className="divider-line flex items-center justify-between border-b px-5 py-4">
        <div>
          <h3 className="text-pri text-sm font-medium">Recalled Context</h3>
          <p className="text-mut mt-0.5 text-xs">{modeLabel}</p>
        </div>
        <span className="text-mut tabular-nums text-xs font-medium">
          {memories.length} {memories.length === 1 ? 'match' : 'matches'}
        </span>
      </div>

      <div className="p-5">
        {loading && (
          <div className="text-sec flex items-center gap-2.5 py-6 text-xs">
            <Sparkles className="h-3.5 w-3.5 animate-spin text-emerald-500" />
            Querying Hindsight memory bank...
          </div>
        )}

        {!loading && memoryMode === 'disabled' && (
          <div className="surface-subtle text-sec rounded-md p-4 text-xs leading-relaxed">
            Memory is turned off for this run. Enable Hindsight Memory to pull past incident
            context and avoid failed remediation steps.
          </div>
        )}

        {!loading && memoryMode !== 'disabled' && memories.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <Database className="text-mut h-5 w-5" />
            <p className="text-pri text-xs font-medium">No prior match found</p>
            <p className="text-mut max-w-[240px] text-xs leading-relaxed">
              This looks like a new failure pattern. Resolving and retaining it will teach the
              agent for next time.
            </p>
          </div>
        )}

        {!loading && memories.length > 0 && (
          <div className="divide-y divider-line">
            {memories.map((mem) => (
              <div key={mem.id} className="divider-line py-4 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        mem.outcome === 'failed' ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                    />
                    <span className="text-pri font-mono font-medium">
                      {mem.service || 'general'}
                    </span>
                    <span className="text-mut text-[11px] capitalize">{mem.type}</span>
                  </div>
                  <div className="text-mut tabular-nums flex items-center gap-2 text-[11px]">
                    {typeof mem.mttrMinutes === 'number' && <span>{mem.mttrMinutes}m</span>}
                    {mem.timesHelped > 0 && (
                      <span className="text-sec">· {mem.timesHelped}x reused</span>
                    )}
                  </div>
                </div>

                <p className="text-sec mt-2 line-clamp-4 text-xs leading-relaxed">{mem.text}</p>

                <p className="text-mut mt-2 text-[11px] leading-relaxed">
                  <span className="text-sec font-medium">Match:</span> {mem.whyMatched}
                </p>
              </div>
            ))}
          </div>
        )}

        {toolTrace.length > 0 && (
          <div className="divider-line mt-5 border-t pt-3.5">
            <button
              type="button"
              onClick={() => setShowTrace((v) => !v)}
              className="text-sec hover:text-pri flex w-full items-center justify-between text-xs transition"
            >
              <span>Retrieval trace ({toolTrace.length} calls)</span>
              {showTrace ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {showTrace && (
              <div className="mt-3 space-y-2">
                {toolTrace.map((t, i) => (
                  <div key={`${t.tool}-${i}`} className="surface-subtle rounded-md px-3 py-2 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-pri font-mono">{t.tool}</span>
                      <span className="text-mut tabular-nums">{t.durationMs}ms</span>
                    </div>
                    <p className="text-mut mt-0.5">{t.resultSummary}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
