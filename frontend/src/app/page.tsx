"use client";

import { useCallback, useEffect, useState } from "react";
import {
  API_BASE,
  fetchIncidentDetail,
  fetchIncidents,
  fetchStats,
  Incident,
  IncidentDetail,
  simulateCrash,
  StatsOverview,
  triggerAnalysis,
  updateIncidentStatus,
} from "../lib/api";

const SEVERITY_COLORS: Record<string, string> = {
  critical: "bg-red-500/15 text-red-400 border-red-500/30",
  high: "bg-orange-500/15 text-orange-400 border-orange-500/30",
  medium: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  low: "bg-sky-500/15 text-sky-300 border-sky-500/30",
};

const STATUS_COLORS: Record<string, string> = {
  open: "bg-rose-500/15 text-rose-300 border-rose-500/30",
  investigating: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  resolved: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
};

export default function CrashLensDashboard() {
  const [stats, setStats] = useState<StatsOverview | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selected, setSelected] = useState<IncidentDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState<boolean>(true);
  const [simulating, setSimulating] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"diagnosis" | "stack" | "ml">("diagnosis");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [statsData, incData] = await Promise.all([
        fetchStats(),
        fetchIncidents(statusFilter),
      ]);
      setStats(statsData);
      setIncidents(incData);
      setErrorBanner(null);

      if (incData.length > 0) {
        const targetId =
          selected && incData.some((i) => i.id === selected.id)
            ? selected.id
            : incData[0].id;
        const detail = await fetchIncidentDetail(targetId);
        setSelected(detail);
      } else {
        setSelected(null);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : "Network error";
      setErrorBanner(
        `Cannot reach CrashLens Backend at ${API_BASE} (${detail}). If using Render free tier, wait ~30s for it to wake up and click Refresh.`
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selected]);

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function handleSelect(id: number) {
    try {
      const detail = await fetchIncidentDetail(id);
      setSelected(detail);
    } catch {
      setErrorBanner("Failed to load incident details.");
    }
  }

  async function handleSimulate(kind: "division" | "keyerror" | "timeout") {
    setSimulating(kind);
    try {
      const res = await simulateCrash(kind);
      // Small delay so background AI analysis finishes before refresh
      setTimeout(async () => {
        await loadAll();
        if (res.incident_id) {
          const detail = await fetchIncidentDetail(res.incident_id);
          setSelected(detail);
        }
        setSimulating(null);
      }, 450);
    } catch {
      setErrorBanner("Simulation failed — ensure backend is running.");
      setSimulating(null);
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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/70 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 font-bold text-white shadow">
              CL
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-white">
                CrashLens <span className="text-xs font-normal text-indigo-400">AI Bug Detective</span>
              </h1>
              <p className="text-xs text-slate-400">
                ML Log Deduplication + GitHub Commit Correlation + LLM Root-Cause Analysis
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-slate-400">Simulate Crash:</span>
            <button
              onClick={() => handleSimulate("division")}
              disabled={simulating !== null}
              className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
            >
              {simulating === "division" ? "Sending..." : "ZeroDivision"}
            </button>
            <button
              onClick={() => handleSimulate("keyerror")}
              disabled={simulating !== null}
              className="rounded-md border border-orange-500/40 bg-orange-500/10 px-3 py-1.5 text-xs font-medium text-orange-300 transition hover:bg-orange-500/20 disabled:opacity-50"
            >
              {simulating === "keyerror" ? "Sending..." : "Webhook KeyError"}
            </button>
            <button
              onClick={() => handleSimulate("timeout")}
              disabled={simulating !== null}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              {simulating === "timeout" ? "Sending..." : "DB Timeout"}
            </button>
            <button
              onClick={loadAll}
              className="ml-2 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Refresh
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-6">
        {errorBanner && (
          <div className="mb-6 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
            {errorBanner}
          </div>
        )}

        {/* KPI Cards */}
        <section className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-5">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Raw Logs Ingested</p>
            <p className="mt-1 text-2xl font-bold text-white">{stats?.total_logs ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Clustered Incidents</p>
            <p className="mt-1 text-2xl font-bold text-indigo-400">{stats?.total_incidents ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">ML Deduplication Rate</p>
            <p className="mt-1 text-2xl font-bold text-emerald-400">
              {stats?.deduplication_rate_pct ?? 0}%
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Open Incidents</p>
            <p className="mt-1 text-2xl font-bold text-rose-400">{stats?.open_incidents ?? 0}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Avg AI Diagnosis</p>
            <p className="mt-1 text-2xl font-bold text-sky-400">
              {stats?.avg_analysis_latency_ms ?? 0} ms
            </p>
          </div>
        </section>

        {/* Split Incident Feed & Inspector */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Incident List */}
          <section className="lg:col-span-5">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
                <h2 className="text-sm font-semibold text-white">Incidents</h2>
                <div className="flex gap-1">
                  {["all", "open", "investigating", "resolved"].map((st) => (
                    <button
                      key={st}
                      onClick={() => setStatusFilter(st)}
                      className={`rounded px-2 py-1 text-xs capitalize transition ${
                        statusFilter === st
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:bg-slate-800"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-[600px] divide-y divide-slate-800 overflow-y-auto">
                {loading ? (
                  <p className="p-6 text-center text-sm text-slate-400">Loading incidents...</p>
                ) : incidents.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-sm text-slate-300">No incidents yet.</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Click one of the &quot;Simulate Crash&quot; buttons above to test ML clustering &amp; AI diagnosis!
                    </p>
                  </div>
                ) : (
                  incidents.map((inc) => (
                    <button
                      key={inc.id}
                      onClick={() => handleSelect(inc.id)}
                      className={`w-full px-4 py-3.5 text-left transition hover:bg-slate-800/60 ${
                        selected?.id === inc.id ? "bg-slate-800/80 border-l-2 border-indigo-500" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              SEVERITY_COLORS[inc.severity] || SEVERITY_COLORS.high
                            }`}
                          >
                            {inc.severity}
                          </span>
                          <span className="text-xs font-medium text-indigo-300">
                            {inc.service_name}
                          </span>
                        </div>
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-200">
                          ×{inc.occurrence_count}
                        </span>
                      </div>
                      <p className="mt-1.5 truncate text-sm font-medium text-white">
                        {inc.title}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span
                          className={`rounded border px-1.5 py-0.5 capitalize ${
                            STATUS_COLORS[inc.status] || STATUS_COLORS.open
                          }`}
                        >
                          {inc.status}
                        </span>
                        <span>{new Date(inc.last_seen_at).toLocaleTimeString()}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </section>

          {/* Right: AI Detective Inspector */}
          <section className="lg:col-span-7">
            {selected ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-slate-400">
                        INCIDENT #{selected.id}
                      </span>
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                          SEVERITY_COLORS[selected.severity]
                        }`}
                      >
                        {selected.severity}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                        {selected.service_name}
                      </span>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-white">{selected.title}</h2>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleStatusChange("investigating")}
                      className="rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs text-indigo-300 hover:bg-indigo-500/20"
                    >
                      Investigating
                    </button>
                    <button
                      onClick={() => handleStatusChange("resolved")}
                      className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                    >
                      Resolve
                    </button>
                    <button
                      onClick={handleReanalyze}
                      disabled={analyzing}
                      className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {analyzing ? "Analyzing..." : "Re-run AI Detective"}
                    </button>
                  </div>
                </div>

                {/* Tabs */}
                <div className="mt-4 flex gap-4 border-b border-slate-800 text-xs font-medium">
                  <button
                    onClick={() => setActiveTab("diagnosis")}
                    className={`pb-2.5 transition ${
                      activeTab === "diagnosis"
                        ? "border-b-2 border-indigo-500 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    AI Root-Cause Diagnosis
                  </button>
                  <button
                    onClick={() => setActiveTab("stack")}
                    className={`pb-2.5 transition ${
                      activeTab === "stack"
                        ? "border-b-2 border-indigo-500 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Recent Logs ({selected.logs.length})
                  </button>
                  <button
                    onClick={() => setActiveTab("ml")}
                    className={`pb-2.5 transition ${
                      activeTab === "ml"
                        ? "border-b-2 border-indigo-500 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    ML Clustering Signature
                  </button>
                </div>

                {/* Tab Content */}
                {activeTab === "diagnosis" && (
                  <div className="mt-4 space-y-4">
                    {selected.analysis ? (
                      <>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                            <p className="text-[11px] text-slate-400">Suspect File</p>
                            <p className="mt-1 truncate font-mono text-xs text-amber-300">
                              {selected.analysis.suspect_file || "Unknown"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                            <p className="text-[11px] text-slate-400">Suspect Commit</p>
                            <p className="mt-1 font-mono text-xs text-indigo-300">
                              {selected.analysis.suspect_commit_sha || "No repo linked"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                            <p className="text-[11px] text-slate-400">Confidence / Model</p>
                            <p className="mt-1 text-xs text-emerald-300">
                              {Math.round(selected.analysis.confidence * 100)}% ({selected.analysis.model})
                            </p>
                          </div>
                        </div>

                        <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/5 p-4">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                            Root-Cause Summary
                          </h3>
                          <p className="mt-1.5 text-sm font-medium text-white">
                            {selected.analysis.root_cause_summary}
                          </p>
                          <p className="mt-2 text-sm leading-relaxed text-slate-300">
                            {selected.analysis.plain_english_explanation}
                          </p>
                        </div>

                        <div>
                          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
                            Suggested Code Fix
                          </h3>
                          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-emerald-300">
                            {selected.analysis.suggested_fix}
                          </pre>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-6 text-center">
                        <p className="text-sm text-slate-300">Analysis is pending or not run yet.</p>
                        <button
                          onClick={handleReanalyze}
                          className="mt-3 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                        >
                          Run AI Detective Now
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "stack" && (
                  <div className="mt-4 space-y-3 max-h-[420px] overflow-y-auto">
                    {selected.logs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-3"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Log #{log.id} • Similarity: {(log.similarity_score * 100).toFixed(1)}%
                          </span>
                          <span>{new Date(log.created_at).toLocaleString()}</span>
                        </div>
                        <p className="mt-1 text-xs font-medium text-rose-300">{log.message}</p>
                        <pre className="mt-2 overflow-x-auto font-mono text-[11px] text-slate-300">
                          {log.stack_trace}
                        </pre>
                      </div>
                    ))}
                  </div>
                )}

                {activeTab === "ml" && (
                  <div className="mt-4 space-y-3">
                    <p className="text-xs text-slate-400">
                      CrashLens strips dynamic IDs, UUIDs, IPs, and timestamps before computing TF-IDF
                      cosine similarity so 1,000 identical crashes collapse into 1 incident:
                    </p>
                    <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-sky-300">
                      {selected.normalized_signature}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-full min-h-[400px] items-center justify-center rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-8 text-center">
                <div>
                  <p className="text-sm font-medium text-slate-300">
                    Select an incident or simulate a crash
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Click &quot;ZeroDivision&quot;, &quot;Webhook KeyError&quot;, or &quot;DB Timeout&quot; in the top right to see
                    real-time clustering &amp; AI diagnosis.
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
