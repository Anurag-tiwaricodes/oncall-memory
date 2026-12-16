import { useState } from 'react';
import { Check, Copy, Search, Send } from 'lucide-react';
import type { BandStatusResponse, StoredMemoryMeta } from '../types';

interface Props {
  memories: StoredMemoryMeta[];
  memoriesSource?: string;
  services: string[];
  serviceFilter: string;
  severityFilter: string;
  onFilterChange: (service: string, severity: string) => void;
  bandStatus: BandStatusResponse | null;
  onTestBandDispatch: () => void;
}

export function TimelineAndBandView({
  memories,
  memoriesSource,
  services,
  serviceFilter,
  severityFilter,
  onFilterChange,
  bandStatus,
  onTestBandDispatch,
}: Props) {
  const [subTab, setSubTab] = useState<'timeline' | 'band'>('timeline');
  const [searchText, setSearchText] = useState('');
  const [copied, setCopied] = useState(false);

  const filtered = memories.filter((m) => {
    if (!searchText.trim()) return true;
    const q = searchText.toLowerCase();
    return (
      m.title.toLowerCase().includes(q) ||
      m.service.toLowerCase().includes(q) ||
      m.summary.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q)
    );
  });

  const copySnippet = () => {
    if (!bandStatus) return;
    navigator.clipboard.writeText(JSON.stringify(bandStatus.mcpConfigSnippet, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Spacious Sub-navigation: Keeps Timeline and Band completely separate & un-cramped */}
      <div className="divider-line flex flex-wrap items-center justify-between gap-4 border-b pb-3">
        <div className="flex gap-6">
          <button
            type="button"
            onClick={() => setSubTab('timeline')}
            className={`border-b-2 pb-2 text-xs font-medium transition ${
              subTab === 'timeline'
                ? 'border-emerald-500 text-pri'
                : 'border-transparent text-mut hover:text-pri'
            }`}
          >
            Memory Timeline ({filtered.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('band')}
            className={`border-b-2 pb-2 text-xs font-medium transition ${
              subTab === 'band'
                ? 'border-emerald-500 text-pri'
                : 'border-transparent text-mut hover:text-pri'
            }`}
          >
            Band AI Desktop (Preview · {bandStatus?.dispatches.length ?? 0})
          </button>
        </div>

        {subTab === 'timeline' && (
          <div className="flex flex-wrap items-center gap-2.5">
            {memoriesSource && (
              <span className="text-mut text-[11px]">Source: {memoriesSource}</span>
            )}
            <div className="relative">
              <Search className="text-mut pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search memories..."
                className="input-field w-48 rounded-md py-1.5 pr-3 pl-8 text-xs"
              />
            </div>
            <select
              value={serviceFilter}
              onChange={(e) => onFilterChange(e.target.value, severityFilter)}
              className="input-field rounded-md px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Services</option>
              {services.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(e) => onFilterChange(serviceFilter, e.target.value)}
              className="input-field rounded-md px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Severities</option>
              <option value="SEV-1">SEV-1</option>
              <option value="SEV-2">SEV-2</option>
              <option value="SEV-3">SEV-3</option>
            </select>
          </div>
        )}
      </div>

      {subTab === 'timeline' && (
        <>
          {filtered.length === 0 ? (
            <div className="surface-card text-mut rounded-lg p-12 text-center text-xs">
              No retained memories match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((m) => (
                <article
                  key={m.id}
                  className="surface-card rounded-lg px-6 py-5 transition hover:border-zinc-700"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5 text-xs">
                        <span className="text-mut tabular-nums font-mono">
                          #{m.incidentNumber}
                        </span>
                        <span
                          className={`font-medium ${
                            m.severity === 'SEV-1'
                              ? 'text-rose-500'
                              : m.severity === 'SEV-2'
                                ? 'text-amber-500'
                                : 'text-sec'
                          }`}
                        >
                          {m.severity}
                        </span>
                        <span className="text-mut">·</span>
                        <span className="text-pri font-mono font-medium">{m.service}</span>
                        <span className="text-mut">·</span>
                        <span className="text-mut">{m.category}</span>
                      </div>
                      <h3 className="text-pri text-sm font-medium">{m.title}</h3>
                    </div>

                    <div className="tabular-nums flex items-center gap-4 text-xs">
                      <span className="text-sec">{m.mttrMinutes}m MTTR</span>
                      {m.timesHelped > 0 && (
                        <span className="text-pri font-medium">Reused {m.timesHelped}x</span>
                      )}
                      <span className={m.hindsightSynced ? 'text-emerald-500' : 'text-mut'}>
                        {m.hindsightSynced ? 'Hindsight Synced' : 'Local'}
                      </span>
                    </div>
                  </div>

                  <p className="text-sec mt-3 text-xs leading-relaxed">{m.summary}</p>

                  <div className="text-mut mt-3 flex items-center justify-between text-[11px]">
                    <span>Outcome: {m.outcome}</span>
                    <span>{new Date(m.createdAt).toLocaleString()}</span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {subTab === 'band' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="surface-card space-y-5 rounded-lg p-6">
            <div className="divider-line flex items-start justify-between gap-4 border-b pb-4">
              <div>
                <h3 className="text-pri text-sm font-medium">Band AI Desktop Bridge (Preview)</h3>
                <p className="text-mut mt-0.5 text-xs">
                  Preview integration — add BAND_API_KEY &amp; BAND_ROOM_ID to test live delivery to{' '}
                  {bandStatus?.baseUrl || 'https://app.band.ai'}
                </p>
              </div>
              <button
                onClick={onTestBandDispatch}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                <Send className="h-3.5 w-3.5" />
                Send Test Escalation
              </button>
            </div>

            <p className="text-sec text-xs leading-relaxed">
              OnCall Memory dispatches diagnosed outages to a Band Desktop War Room so local coding
              agents (<code className="text-pri">@repo-fixer</code>) and on-call engineers work in
              one shared thread with Hindsight context.
            </p>

            {bandStatus && (
              <>
                <div>
                  <div className="text-sec mb-2 flex items-center justify-between text-xs">
                    <span>band-mcp config snippet</span>
                    <button
                      onClick={copySnippet}
                      className="text-sec hover:text-pri inline-flex items-center gap-1"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <pre className="surface-subtle text-sec overflow-x-auto rounded-md p-3.5 text-[11px]">
                    {JSON.stringify(bandStatus.mcpConfigSnippet, null, 2)}
                  </pre>
                </div>

                <div>
                  <div className="text-sec mb-2 text-xs font-medium">Manual Setup Steps</div>
                  <ol className="text-mut list-decimal space-y-1.5 pl-4 text-xs leading-relaxed">
                    {bandStatus.setupSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              </>
            )}
          </div>

          <div className="surface-card rounded-lg p-6">
            <h3 className="text-pri text-sm font-medium">
              War Room Dispatch History ({bandStatus?.dispatches.length ?? 0})
            </h3>
            <p className="text-mut mt-0.5 text-xs">
              Live and preview escalations sent from OnCall Memory
            </p>

            <div className="mt-4 space-y-3">
              {!bandStatus || bandStatus.dispatches.length === 0 ? (
                <div className="surface-subtle text-mut rounded-md p-8 text-center text-xs">
                  No dispatches yet. Click "Send Test Escalation" or escalate from Console.
                </div>
              ) : (
                bandStatus.dispatches.map((d) => (
                  <div key={d.id} className="surface-subtle rounded-md p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-pri font-mono font-medium">
                        {d.severity} · {d.service}
                      </span>
                      <span className="text-mut text-[11px]">
                        {d.status} · {new Date(d.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <pre className="text-sec mt-2 whitespace-pre-wrap text-[11px] leading-relaxed">
                      {d.message}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
