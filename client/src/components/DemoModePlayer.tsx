import { useEffect, useState } from 'react';
import { ChevronRight, Pause, Play, X } from 'lucide-react';
import type { SampleAlert } from '../types';

interface Props {
  stages: SampleAlert[];
  active: boolean;
  onClose: () => void;
  onRunStage: (sample: SampleAlert) => Promise<void>;
}

export function DemoModePlayer({ stages, active, onClose, onRunStage }: Props) {
  const [stageIdx, setStageIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [running, setRunning] = useState(false);

  const orderedStages = [
    stages.find((s) => s.stage === 'incident-1'),
    stages.find((s) => s.stage === 'incident-5'),
    stages.find((s) => s.stage === 'incident-15'),
  ].filter((s): s is SampleAlert => Boolean(s));

  const currentStage = orderedStages[stageIdx];

  useEffect(() => {
    if (!active || !currentStage) return;
    setRunning(true);
    onRunStage(currentStage).finally(() => setRunning(false));
    setSecondsLeft(20);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, stageIdx]);

  useEffect(() => {
    if (!active || !autoPlay) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          if (stageIdx < orderedStages.length - 1) {
            setStageIdx((s) => s + 1);
            return 20;
          }
          setAutoPlay(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [active, autoPlay, stageIdx, orderedStages.length]);

  if (!active || orderedStages.length === 0) return null;

  return (
    <div className="surface-card mb-6 rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-medium text-emerald-500">Guided Walkthrough</span>
            <span className="text-mut">/</span>
            <span className="text-sec tabular-nums">
              Step {stageIdx + 1} of {orderedStages.length}
            </span>
            {autoPlay && (
              <span className="text-mut tabular-nums">· Next in {secondsLeft}s</span>
            )}
            {running && <span className="text-sec">· Running analysis...</span>}
          </div>
          <h3 className="text-pri mt-1 text-sm font-medium">
            {currentStage?.stageTitle || currentStage?.label}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoPlay((v) => !v)}
            className="surface-subtle text-sec hover:text-pri inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs"
          >
            {autoPlay ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {autoPlay ? 'Pause' : 'Resume'}
          </button>
          <button
            type="button"
            onClick={() => setStageIdx((s) => (s + 1) % orderedStages.length)}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
          >
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-mut hover:text-pri rounded-md p-1.5"
            aria-label="Close Walkthrough"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {currentStage?.stageNarration && (
        <p className="text-sec mt-3 text-xs leading-relaxed">{currentStage.stageNarration}</p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {orderedStages.map((st, idx) => (
          <button
            key={st.id}
            type="button"
            onClick={() => {
              setAutoPlay(false);
              setStageIdx(idx);
            }}
            className={`rounded-md border px-3 py-2 text-left text-xs transition ${
              idx === stageIdx
                ? 'border-emerald-500/50 bg-emerald-500/10 text-pri'
                : 'surface-subtle text-mut hover:text-sec'
            }`}
          >
            <div className="font-medium">
              {idx === 0 && '1. Incident #1 · Cold Start'}
              {idx === 1 && '2. Incident #5 · Service Context'}
              {idx === 2 && '3. Incident #15+ · Expert'}
            </div>
            <div className="mt-0.5 truncate font-mono text-[11px] opacity-75">{st.service}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
