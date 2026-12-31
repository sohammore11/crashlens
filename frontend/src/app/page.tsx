"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  API_BASE,
  fetchIncidentDetail,
  fetchIncidents,
  fetchStats,
  Incident,
  IncidentDetail,
  ingestCustomLog,
  simulateCrash,
  StatsOverview,
  triggerAnalysis,
  updateIncidentStatus,
} from "../lib/api";

const SEV_DOT: Record<string, string> = {
  critical: "bg-red-500",
  high: "bg-orange-400",
  medium: "bg-amber-400",
  low: "bg-sky-400",
};

const SEV_TEXT: Record<string, string> = {
  critical: "text-red-400",
  high: "text-orange-400",
  medium: "text-amber-300",
  low: "text-sky-400",
};

export default function CrashLensWorkbench() {
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selected, setSelected] = useState<IncidentDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [connected, setConnected] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"diagnosis" | "stack" | "ml">("diagnosis");
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [simulating, setSimulating] = useState<boolean>(false);
  const [copiedFix, setCopiedFix] = useState<boolean>(false);
  const [copiedSdk, setCopiedSdk] = useState<boolean>(false);

  // Modals
  const [showIngestModal, setShowIngestModal] = useState<boolean>(false);
  const [showSdkModal, setShowSdkModal] = useState<boolean>(false);
  const [submittingCustom, setSubmittingCustom] = useState<boolean>(false);

  // Custom log form state
  const [customService, setCustomService] = useState("orders-api");
  const [customEnv, setCustomEnv] = useState("production");
  const [customErrorType, setCustomErrorType] = useState("ValueError");
  const [customRepo, setCustomRepo] = useState("sohammore11/crashlens");
  const [customSeverity, setCustomSeverity] = useState<"critical" | "high" | "medium" | "low">("high");
  const [customMessage, setCustomMessage] = useState("invalid literal for int() with base 10: 'NaN'");
  const [customTrace, setCustomTrace] = useState(
    'Traceback (most recent call last):\n  File "/app/api/orders.py", line 64, in create_order\n    qty = int(payload["quantity"])\nValueError: invalid literal for int() with base 10: \'NaN\''
  );

  const loadAll = useCallback(async () => {
    try {
      const [statsData, incData] = await Promise.all([
        fetchStats(),
        fetchIncidents(statusFilter),
      ]);
      setStats(statsData);
      setIncidents(incData);
      setConnected(true);
      setErrorBanner(null);

      if (incData.length > 0) {
        const targetId =
          selected && incData.some((i) => i.id === selected.id) ? selected.id : incData[0].id;
        const detail = await fetchIncidentDetail(targetId);
        setSelected(detail);
      } else {
        setSelected(null);
      }
    } catch (err) {
      setConnected(false);
      const detail = err instanceof Error ? err.message : "Network error";
      setErrorBanner(
        `Unable to reach ${API_BASE} (${detail}). If Render is waking up, wait ~30s and click Refresh.`
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selected]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return incidents;
    return incidents.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.service_name.toLowerCase().includes(q) ||
        i.error_type.toLowerCase().includes(q)
    );
  }, [incidents, searchQuery]);

  async function handleSelect(id: number) {
    try {
      const detail = await fetchIncidentDetail(id);
      setSelected(detail);
    } catch {
      setErrorBanner("Failed to load incident details.");
    }
  }

  async function handleSimulate(kind: "division" | "keyerror" | "timeout") {
    setSimulating(true);
    try {
      const res = await simulateCrash(kind);
      setTimeout(async () => {
        await loadAll();
        if (res.incident_id) {
          const detail = await fetchIncidentDetail(res.incident_id);
          setSelected(detail);
        }
        setSimulating(false);
      }, 500);
    } catch {
      setErrorBanner(`Failed to send event to ${API_BASE}`);
      setSimulating(false);
    }
  }

  async function handleCustomSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmittingCustom(true);
    try {
      const res = await ingestCustomLog({
        service_name: customService,
        environment: customEnv,
        error_type: customErrorType,
        message: customMessage,
        stack_trace: customTrace,
        github_repo: customRepo,
        severity: customSeverity,
      });
      setShowIngestModal(false);
      setTimeout(async () => {
        await loadAll();
        if (res.incident_id) {
          const detail = await fetchIncidentDetail(res.incident_id);
          setSelected(detail);
        }
        setSubmittingCustom(false);
      }, 600);
    } catch {
      setErrorBanner("Failed to ingest custom error log.");
      setSubmittingCustom(false);
    }
  }

  async function handleStatusChange(newStatus: "open" | "investigating" | "resolved") {
    if (!selected) return;
    await updateIncidentStatus(selected.id, newStatus);
    await loadAll();
  }

  async function handleReanalyze() {
    if (!selected) return;
    setAnalyzing(true);
    try {
      await triggerAnalysis(selected.id);
      const detail = await fetchIncidentDetail(selected.id);
      setSelected(detail);
      await loadAll();
    } finally {
      setAnalyzing(false);
    }
  }

  function copyFix() {
    if (!selected?.analysis?.suggested_fix) return;
    navigator.clipboard.writeText(selected.analysis.suggested_fix);
    setCopiedFix(true);
    setTimeout(() => setCopiedFix(false), 1500);
  }

  const sdkSnippet = `import traceback, httpx

def capture_exception(exc: Exception, service: str = "my-api", repo: str = "owner/repo"):
    httpx.post("${API_BASE}/api/v1/logs", json={
        "service_name": service,
        "environment": "production",
        "error_type": type(exc).__name__,
        "message": str(exc),
        "stack_trace": traceback.format_exc(),
        "github_repo": repo,
        "severity": "high",
        "auto_analyze": True,
    })`;

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100">
      {/* Slim Developer Topbar */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
              <span className="font-mono text-sm font-semibold tracking-tight text-white">
                crashlens
              </span>
            </div>
            <span className="hidden text-zinc-700 sm:inline">/</span>
            <div className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/70 px-2.5 py-0.5 text-[11px] text-zinc-400 sm:flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  connected ? "bg-emerald-400" : "bg-red-500"
                }`}
              />
              <span>{connected ? "API Live" : "Disconnected"}</span>
            </div>
          </div>

          <div className="flex flex-1 max-w-sm items-center">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by error, service, message..."
              className="w-full rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-600"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSdkModal(true)}
              className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
            >
              SDK / cURL
            </button>
            <button
              onClick={() => setShowIngestModal(true)}
              className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white"
            >
              + Ingest Error
            </button>
            <button
              onClick={loadAll}
              className="rounded-md border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
            >
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-5">
        {errorBanner && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-red-900/60 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300">
            <span>{errorBanner}</span>
            <button onClick={loadAll} className="ml-4 font-medium underline hover:text-white">
              Retry
            </button>
          </div>
        )}

        {/* Compact Telemetry Strip */}
        <section className="mb-5 grid grid-cols-2 divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800/80 bg-[#0d0d10] md:grid-cols-5 md:divide-x md:divide-y-0">
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Events Ingested
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-100">
              {stats?.total_logs ?? 0}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Unique Incidents
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-100">
              {stats?.total_incidents ?? 0}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Deduplication
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-400">
              {stats?.deduplication_rate_pct ?? 0}%
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Unresolved
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-orange-400">
              {stats?.open_incidents ?? 0}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              Diagnosis Latency
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-zinc-200">
              {stats?.avg_analysis_latency_ms ?? 0} ms
            </p>
          </div>
        </section>

        {/* Master-Detail Workbench */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Incident Stream */}
          <section className="lg:col-span-5">
            <div className="overflow-hidden rounded-lg border border-zinc-800/80 bg-[#0d0d10]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-2.5">
                <div className="flex items-center gap-1">
                  {["all", "open", "investigating", "resolved"].map((st) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`rounded px-2 py-1 text-[11px] font-medium capitalize transition ${
                        statusFilter === st
                          ? "bg-zinc-800 text-white"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 text-[11px]">
                  <span className="text-zinc-600 mr-1">Test:</span>
                  <button
                    onClick={() => handleSimulate("division")}
                    disabled={simulating}
                    className="rounded border border-zinc-800 px-1.5 py-0.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-40"
                  >
                    ZeroDiv
                  </button>
                  <button
                    onClick={() => handleSimulate("keyerror")}
                    disabled={simulating}
                    className="rounded border border-zinc-800 px-1.5 py-0.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-40"
                  >
                    KeyErr
                  </button>
                  <button
                    onClick={() => handleSimulate("timeout")}
                    disabled={simulating}
                    className="rounded border border-zinc-800 px-1.5 py-0.5 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-40"
                  >
                    Timeout
                  </button>
                </div>
              </div>

              <div className="max-h-[620px] divide-y divide-zinc-800/60 overflow-y-auto">
                {loading ? (
                  <p className="p-8 text-center text-xs text-zinc-500">Loading stream...</p>
                ) : filteredIncidents.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-xs font-medium text-zinc-300">No matching incidents</p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Click &quot;+ Ingest Error&quot; to paste a real stack trace, or use a quick test trigger.
                    </p>
                  </div>
                ) : (
                  filteredIncidents.map((inc) => {
                    const isSelected = selected?.id === inc.id;
                    return (
                      <button
                        key={inc.id}
                        onClick={() => handleSelect(inc.id)}
                        className={`w-full px-3.5 py-3 text-left transition ${
                          isSelected
                            ? "bg-zinc-900/90 border-l-2 border-l-zinc-100"
                            : "hover:bg-zinc-900/40 border-l-2 border-l-transparent"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                SEV_DOT[inc.severity] || "bg-zinc-500"
                              }`}
                            />
                            <span className="truncate font-mono text-xs font-semibold text-zinc-100">
                              {inc.error_type}
                            </span>
                            <span className="truncate rounded bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                              {inc.service_name}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-400">
                            {inc.occurrence_count}×
                          </span>
                        </div>

                        <p className="mt-1.5 truncate text-xs text-zinc-400">{inc.title}</p>

                        <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-500">
                          <span className="capitalize">{inc.status}</span>
                          <span className="font-mono tabular-nums">
                            {new Date(inc.last_seen_at).toLocaleTimeString()}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </section>

          {/* Right: Incident Workbench */}
          <section className="lg:col-span-7">
            {selected ? (
              <div className="rounded-lg border border-zinc-800/80 bg-[#0d0d10]">
                {/* Incident Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span className="text-zinc-500">ISSUE-{selected.id}</span>
                      <span className={`font-semibold uppercase ${SEV_TEXT[selected.severity]}`}>
                        {selected.severity}
                      </span>
                      <span className="text-zinc-700">•</span>
                      <span className="text-zinc-300">{selected.service_name}</span>
                      {selected.github_repo && (
                        <>
                          <span className="text-zinc-700">•</span>
                          <span className="text-zinc-400">{selected.github_repo}</span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-1.5 text-base font-semibold text-white">{selected.title}</h2>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex overflow-hidden rounded-md border border-zinc-800 text-[11px]">
                      {(["open", "investigating", "resolved"] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => handleStatusChange(st)}
                          className={`px-2.5 py-1 capitalize transition ${
                            selected.status === st
                              ? "bg-zinc-800 font-medium text-white"
                              : "bg-transparent text-zinc-500 hover:text-zinc-300"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={handleReanalyze}
                      disabled={analyzing}
                      className="rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-50"
                    >
                      {analyzing ? "Analyzing..." : "Re-run Detective"}
                    </button>
                  </div>
                </div>

                {/* Workbench Tabs */}
                <div className="flex gap-5 border-b border-zinc-800/80 px-5 text-xs">
                  <button
                    onClick={() => setActiveTab("diagnosis")}
                    className={`border-b-2 py-2.5 font-medium transition ${
                      activeTab === "diagnosis"
                        ? "border-zinc-100 text-white"
                        : "border-transparent text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    Root-Cause Diagnosis
                  </button>
                  <button
                    onClick={() => setActiveTab("stack")}
                    className={`border-b-2 py-2.5 font-medium transition ${
                      activeTab === "stack"
                        ? "border-zinc-100 text-white"
                        : "border-transparent text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    Events ({selected.logs.length})
                  </button>
                  <button
                    onClick={() => setActiveTab("ml")}
                    className={`border-b-2 py-2.5 font-medium transition ${
                      activeTab === "ml"
                        ? "border-zinc-100 text-white"
                        : "border-transparent text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    ML Signature
                  </button>
                </div>

                {/* Tab Body */}
                <div className="p-5">
                  {activeTab === "diagnosis" && (
                    <div className="space-y-4">
                      {selected.analysis ? (
                        <>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
                              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                Suspect Location
                              </p>
                              <p className="mt-1 truncate font-mono text-xs text-amber-300">
                                {selected.analysis.suspect_file || "Not localized"}
                              </p>
                            </div>
                            <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
                              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                Suspect Commit
                              </p>
                              <p className="mt-1 font-mono text-xs text-zinc-200">
                                {selected.analysis.suspect_commit_sha || "No repo commits"}
                              </p>
                            </div>
                            <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
                              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                                Engine / Confidence
                              </p>
                              <p className="mt-1 truncate font-mono text-xs text-emerald-400">
                                {Math.round(selected.analysis.confidence * 100)}% •{" "}
                                {selected.analysis.model}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-md border border-zinc-800 bg-[#09090b] p-4">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                              Diagnosis
                            </p>
                            <p className="mt-1.5 text-sm font-medium text-white">
                              {selected.analysis.root_cause_summary}
                            </p>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                              {selected.analysis.plain_english_explanation}
                            </p>
                          </div>

                          <div>
                            <div className="mb-1.5 flex items-center justify-between">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                                Suggested Patch
                              </p>
                              <button
                                onClick={copyFix}
                                className="text-[11px] text-zinc-400 hover:text-white"
                              >
                                {copiedFix ? "Copied" : "Copy snippet"}
                              </button>
                            </div>
                            <pre className="overflow-x-auto rounded-md border border-zinc-800 bg-[#09090b] p-3.5 font-mono text-xs text-emerald-300">
                              {selected.analysis.suggested_fix}
                            </pre>
                          </div>
                        </>
                      ) : (
                        <div className="rounded-md border border-zinc-800 bg-[#09090b] p-6 text-center">
                          <p className="text-xs text-zinc-400">Diagnosis pending.</p>
                          <button
                            onClick={handleReanalyze}
                            className="mt-3 rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white"
                          >
                            Run Detective Now
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === "stack" && (
                    <div className="max-h-[450px] space-y-3 overflow-y-auto">
                      {selected.logs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-md border border-zinc-800 bg-[#09090b] p-3.5"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
                            <span>
                              EVT-{log.id} • cosine={(log.similarity_score * 100).toFixed(1)}%
                            </span>
                            <span>{new Date(log.created_at).toLocaleString()}</span>
                          </div>
                          <p className="mt-1.5 text-xs font-medium text-red-300">{log.message}</p>
                          <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-zinc-300">
                            {log.stack_trace}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeTab === "ml" && (
                    <div className="space-y-3">
                      <p className="text-xs text-zinc-400">
                        Dynamic tokens (UUIDs, timestamps, IPs, hex pointers, numeric IDs) are stripped
                        before TF-IDF cosine clustering:
                      </p>
                      <pre className="overflow-x-auto whitespace-pre-wrap rounded-md border border-zinc-800 bg-[#09090b] p-4 font-mono text-xs text-zinc-300">
                        {selected.normalized_signature}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex min-h-[420px] items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-[#0d0d10] p-8 text-center">
                <div>
                  <p className="text-sm font-medium text-zinc-300">No incident selected</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Click <span className="text-zinc-300">+ Ingest Error</span> to submit a real stack
                    trace or use a quick test trigger on the left.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Modal: Ingest Real Error */}
      {showIngestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-lg border border-zinc-800 bg-[#0d0d10] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-semibold text-white">Ingest Real Error &amp; Correlate Repo</h3>
              <button
                onClick={() => setShowIngestModal(false)}
                className="text-xs text-zinc-500 hover:text-zinc-200"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleCustomSubmit} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">Service Name</label>
                  <input
                    required
                    value={customService}
                    onChange={(e) => setCustomService(e.target.value)}
                    className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-100 outline-none focus:border-zinc-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">GitHub Repo (owner/repo)</label>
                  <input
                    value={customRepo}
                    onChange={(e) => setCustomRepo(e.target.value)}
                    placeholder="e.g. tiangolo/fastapi"
                    className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-100 outline-none focus:border-zinc-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-zinc-400">Error Type</label>
                  <input
                    required
                    value={customErrorType}
                    onChange={(e) => setCustomErrorType(e.target.value)}
                    className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 font-mono text-zinc-100 outline-none focus:border-zinc-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Environment</label>
                  <input
                    value={customEnv}
                    onChange={(e) => setCustomEnv(e.target.value)}
                    className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-100 outline-none focus:border-zinc-600"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-zinc-400">Severity</label>
                  <select
                    value={customSeverity}
                    onChange={(e) =>
                      setCustomSeverity(e.target.value as "critical" | "high" | "medium" | "low")
                    }
                    className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-100 outline-none focus:border-zinc-600"
                  >
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Error Message</label>
                <input
                  required
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  className="w-full rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1.5 text-zinc-100 outline-none focus:border-zinc-600"
                />
              </div>

              <div>
                <label className="mb-1 block text-zinc-400">Stack Trace</label>
                <textarea
                  required
                  rows={5}
                  value={customTrace}
                  onChange={(e) => setCustomTrace(e.target.value)}
                  className="w-full rounded border border-zinc-800 bg-[#09090b] p-2.5 font-mono text-[11px] text-zinc-200 outline-none focus:border-zinc-600"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowIngestModal(false)}
                  className="rounded border border-zinc-800 px-3 py-1.5 text-zinc-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCustom}
                  className="rounded bg-zinc-100 px-4 py-1.5 font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
                >
                  {submittingCustom ? "Ingesting..." : "Send & Diagnose"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: SDK Integration */}
      {showSdkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-lg border border-zinc-800 bg-[#0d0d10] p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-sm font-semibold text-white">Connect Any Real Python App</h3>
              <button
                onClick={() => setShowSdkModal(false)}
                className="text-xs text-zinc-500 hover:text-zinc-200"
              >
                Close
              </button>
            </div>
            <p className="mt-3 text-xs text-zinc-400">
              Drop this snippet into any FastAPI, Django, or Python script to stream real exceptions
              into your live CrashLens instance:
            </p>
            <div className="mt-3">
              <div className="mb-1.5 flex justify-end">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(sdkSnippet);
                    setCopiedSdk(true);
                    setTimeout(() => setCopiedSdk(false), 1500);
                  }}
                  className="text-[11px] text-zinc-400 hover:text-white"
                >
                  {copiedSdk ? "Copied!" : "Copy Python snippet"}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-md border border-zinc-800 bg-[#09090b] p-3.5 font-mono text-[11px] text-emerald-300">
                {sdkSnippet}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
