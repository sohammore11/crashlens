export interface AnalysisReport {
  id: number;
  incident_id: number;
  provider: string;
  model: string;
  suspect_commit_sha: string | null;
  suspect_file: string | null;
  root_cause_summary: string;
  plain_english_explanation: string;
  suggested_fix: string;
  confidence: number;
  latency_ms: number;
  created_at: string;
}

export interface LogEvent {
  id: number;
  service_name: string;
  environment: string;
  level: string;
  message: string;
  stack_trace: string;
  similarity_score: number;
  commit_sha: string | null;
  created_at: string;
}

export interface Incident {
  id: number;
  service_name: string;
  environment: string;
  error_type: string;
  title: string;
  severity: "critical" | "high" | "medium" | "low";
  status: "open" | "investigating" | "resolved";
  occurrence_count: number;
  github_repo: string | null;
  first_seen_at: string;
  last_seen_at: string;
  analysis: AnalysisReport | null;
}

export interface IncidentDetail extends Incident {
  normalized_signature: string;
  logs: LogEvent[];
}

export interface StatsOverview {
  total_logs: number;
  total_incidents: number;
  open_incidents: number;
  resolved_incidents: number;
  deduplication_rate_pct: number;
  avg_analysis_latency_ms: number;
  severity_breakdown: Record<string, number>;
  recent_timeline: { time: string; logs: number }[];
}

export interface CustomLogPayload {
  service_name: string;
  environment: string;
  error_type: string;
  message: string;
  stack_trace: string;
  github_repo?: string;
  severity: "critical" | "high" | "medium" | "low";
}

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export async function fetchStats(): Promise<StatsOverview> {
  const res = await fetch(`${API_BASE}/api/v1/stats`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchIncidents(statusFilter?: string): Promise<Incident[]> {
  const params = new URLSearchParams();
  if (statusFilter && statusFilter !== "all") {
    params.set("status", statusFilter);
  }
  const qs = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`${API_BASE}/api/v1/incidents${qs}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchIncidentDetail(id: number): Promise<IncidentDetail> {
  const res = await fetch(`${API_BASE}/api/v1/incidents/${id}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function updateIncidentStatus(
  id: number,
  status: "open" | "investigating" | "resolved"
): Promise<Incident> {
  const res = await fetch(`${API_BASE}/api/v1/incidents/${id}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function triggerAnalysis(id: number): Promise<AnalysisReport> {
  const res = await fetch(`${API_BASE}/api/v1/incidents/${id}/analyze`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function ingestCustomLog(payload: CustomLogPayload) {
  const res = await fetch(`${API_BASE}/api/v1/logs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...payload,
      level: "ERROR",
      github_repo: payload.github_repo?.trim() || null,
      auto_analyze: true,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function simulateCrash(kind: "division" | "keyerror" | "timeout") {
  const presets = {
    division: {
      service_name: "checkout-api",
      environment: "production",
      level: "ERROR",
      error_type: "ZeroDivisionError",
      message: `division by zero in apply_cart_discount (order_id=${Math.floor(1000 + Math.random() * 9000)})`,
      stack_trace:
        'Traceback (most recent call last):\n  File "/app/services/checkout.py", line 88, in apply_cart_discount\n    per_item = total_amount / item_count\nZeroDivisionError: float division by zero',
      commit_sha: "c4f8a12",
      github_repo: "sohammore11/crashlens",
      severity: "critical",
      auto_analyze: true,
    },
    keyerror: {
      service_name: "payment-webhook",
      environment: "production",
      level: "ERROR",
      error_type: "KeyError",
      message: `KeyError: 'customer' missing in Razorpay webhook payload (evt_${Math.floor(10000 + Math.random() * 90000)})`,
      stack_trace:
        'Traceback (most recent call last):\n  File "/app/webhooks/razorpay.py", line 41, in handle_payment\n    email = payload["customer"]["email"]\nKeyError: \'customer\'',
      commit_sha: "9d2e7b0",
      github_repo: "sohammore11/crashlens",
      severity: "high",
      auto_analyze: true,
    },
    timeout: {
      service_name: "inventory-service",
      environment: "production",
      level: "ERROR",
      error_type: "TimeoutError",
      message: `PostgreSQL connection pool timed out after 5000ms (sku_id=${Math.floor(100 + Math.random() * 900)})`,
      stack_trace:
        'Traceback (most recent call last):\n  File "/app/db/inventory_repo.py", line 112, in reserve_stock\n    row = await conn.fetchrow("SELECT * FROM stock WHERE id=$1", sku_id)\nTimeoutError: connection timed out after 5000ms',
      commit_sha: "f31b09e",
      github_repo: "sohammore11/crashlens",
      severity: "high",
      auto_analyze: true,
    },
  };

  const res = await fetch(`${API_BASE}/api/v1/logs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(presets[kind]),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
