import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { AnalysisResult, Severity } from '../types';

interface Props {
  rawLog: string;
  analysis: AnalysisResult;
  onRetained: () => void;
}

export function ResolveForm({ rawLog, analysis, onRetained }: Props) {
  const [title, setTitle] = useState(analysis.incidentSummary);
  const [rootCause, setRootCause] = useState(analysis.likelyRootCause);
  const [fixApplied, setFixApplied] = useState(
    analysis.recommendedSteps[0]?.command || analysis.recommendedSteps[0]?.step || ''
  );
  const [failedStep, setFailedStep] = useState('');
  const [outcome, setOutcome] = useState<'worked' | 'failed' | 'partial'>('worked');
  const [mttrMinutes, setMttrMinutes] = useState(analysis.estimatedMttrMinutes);
  const [diagnosisCorrect, setDiagnosisCorrect] = useState(true);
  const [customerImpact, setCustomerImpact] = useState('Production SLA impact mitigated');
  const [escalateToBand, setEscalateToBand] = useState(false);
  const [allowDuplicate, setAllowDuplicate] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await api.resolve({
        title,
        service: analysis.service,
        severity: analysis.severity as Severity,
        category: analysis.category,
        customerImpact,
        rawLog,
        rootCause,
        fixApplied,
        failedSteps: failedStep.trim() ? [failedStep.trim()] : [],
        outcome,
        mttrMinutes: Number(mttrMinutes) || 10,
        diagnosisCorrect,
        recalledMemoryIds: analysis.memoriesUsed.map((m) => m.id),
        allowDuplicate,
        escalateToBand,
      });

      setSuccessMsg(
        `Saved as Incident #${res.incident.incidentNumber} (${res.retain.documentId}).${
          res.bandDispatch ? ' Escalated to Band War Room.' : ''
        }`
      );
      onRetained();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save incident.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="text-sec flex flex-col gap-1.5 text-xs md:col-span-2">
          Summary title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            className="input-field rounded-md px-3 py-2 text-xs"
          />
        </label>

        <label className="text-sec flex flex-col gap-1.5 text-xs">
          Verified root cause
          <textarea
            rows={3}
            value={rootCause}
            onChange={(e) => setRootCause(e.target.value)}
            required
            className="input-field rounded-md px-3 py-2 text-xs"
          />
        </label>

        <label className="text-sec flex flex-col gap-1.5 text-xs">
          Fix applied
          <textarea
            rows={3}
            value={fixApplied}
            onChange={(e) => setFixApplied(e.target.value)}
            required
            className="input-field rounded-md px-3 py-2 text-xs"
          />
        </label>

        <label className="text-sec flex flex-col gap-1.5 text-xs">
          Step that failed (optional)
          <input
            type="text"
            value={failedStep}
            onChange={(e) => setFailedStep(e.target.value)}
            placeholder="e.g., Restarting pods without draining PgBouncer"
            className="input-field rounded-md px-3 py-2 text-xs"
          />
        </label>

        <label className="text-sec flex flex-col gap-1.5 text-xs">
          Customer impact
          <input
            type="text"
            value={customerImpact}
            onChange={(e) => setCustomerImpact(e.target.value)}
            className="input-field rounded-md px-3 py-2 text-xs"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-sec flex flex-col gap-1.5 text-xs">
            Outcome
            <select
              value={outcome}
              onChange={(e) => setOutcome(e.target.value as 'worked' | 'failed' | 'partial')}
              className="input-field rounded-md px-3 py-2 text-xs"
            >
              <option value="worked">Resolved</option>
              <option value="partial">Partial</option>
              <option value="failed">Failed</option>
            </select>
          </label>

          <label className="text-sec flex flex-col gap-1.5 text-xs">
            MTTR (minutes)
            <input
              type="number"
              min={1}
              max={1440}
              value={mttrMinutes}
              onChange={(e) => setMttrMinutes(Number(e.target.value))}
              className="input-field tabular-nums rounded-md px-3 py-2 text-xs"
            />
          </label>
        </div>

        <div className="text-sec flex flex-col justify-end gap-2 pb-1 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={diagnosisCorrect}
              onChange={(e) => setDiagnosisCorrect(e.target.checked)}
              className="accent-emerald-500"
            />
            Was the diagnosis correct?
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={escalateToBand}
              onChange={(e) => setEscalateToBand(e.target.checked)}
              className="accent-emerald-500"
            />
            Notify Band Desktop War Room (preview)
          </label>
          {error?.includes('Duplicate') && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-amber-500">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
              />
              Save anyway (override duplicate check)
            </label>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {successMsg}
        </div>
      )}

      <div className="flex justify-end pt-1">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {submitting ? 'Saving to Hindsight...' : 'Save & Retain in Memory'}
        </button>
      </div>
    </form>
  );
}
