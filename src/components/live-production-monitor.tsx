"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { validateWorkerRequestUrl } from "@/lib/local-worker-url";

type ProductionEvent = {
  id: number;
  job_id: string;
  stage: string;
  status: string;
  detail: string;
  created: number;
};

type Artifact = {
  path: string;
  name: string;
  size_bytes: number;
  modified: number;
  media_type: string;
};

type ProcessLog = {
  path: string;
  content: string;
  size_bytes: number;
  modified: number;
  truncated: boolean;
};

type ToolName = "Ollama" | "Blender" | "Piper" | "FFmpeg" | "FFprobe";
const TOOL_NAMES: ToolName[] = ["Ollama", "Blender", "Piper", "FFmpeg", "FFprobe"];

function toolForStage(stage: string): ToolName | null {
  if (/ollama|research_sources|narration_validation|script_storyboard/.test(stage)) return "Ollama";
  if (/blender|3d_render|scene_design/.test(stage)) return "Blender";
  if (/piper|narration/.test(stage)) return "Piper";
  if (/ffmpeg|assembly/.test(stage)) return "FFmpeg";
  if (/ffprobe|validation/.test(stage)) return "FFprobe";
  return null;
}

function statusLabel(status?: string): string {
  if (status === "running") return "RUNNING";
  if (status === "complete" || status === "completed") return "DONE";
  if (status === "failed") return "FAILED";
  return "WAITING";
}

function timeLabel(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function bytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return (value / 1024 ** index).toFixed(index ? 1 : 0) + " " + units[index];
}

export default function LiveProductionMonitor({
  jobId,
  workerUrl,
  workerToken,
}: {
  jobId: string;
  workerUrl: string;
  workerToken: string;
}) {
  const [events, setEvents] = useState<ProductionEvent[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  const [logs, setLogs] = useState<ProcessLog[]>([]);
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewName, setPreviewName] = useState("");
  const [downloadBusy, setDownloadBusy] = useState<string | null>(null);
  const cursor = useRef(0);
  const previewObjectUrl = useRef<string | null>(null);
  const previewKey = useRef("");

  useEffect(() => {
    let active = true;
    let inFlight = false;
    cursor.current = 0;

    async function poll() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const base = workerUrl.replace(/\\/+$/, "");
        const eventUrl = validateWorkerRequestUrl(`${base}/jobs/${encodeURIComponent(jobId)}/events`);
        eventUrl.searchParams.set("after", String(cursor.current));
        eventUrl.searchParams.set("limit", "100");
        const requestInit = {
          headers: { Authorization: "Bearer " + workerToken },
          cache: "no-store",
          redirect: "error",
        } as RequestInit & { targetAddressSpace?: "loopback" };
        if (eventUrl.protocol === "http:") requestInit.targetAddressSpace = "loopback";
        const response = await fetch(new Request(eventUrl.href, requestInit));
        if (!response.ok) throw new Error("Worker event feed returned HTTP " + response.status);
        const data = await response.json() as { events?: ProductionEvent[] };
        if (!active) return;
        const next = Array.isArray(data.events) ? data.events : [];
        if (next.length) {
          cursor.current = Math.max(cursor.current, ...next.map((event) => event.id));
          setEvents((current) => [...current, ...next].slice(-160));
        }
        setConnection("live");
      } catch {
        if (active) setConnection("reconnecting");
      } finally {
        inFlight = false;
      }
    }

    void poll();
    const timer = window.setInterval(() => { void poll(); }, 1200);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobId, workerUrl, workerToken]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    previewKey.current = "";
    setPreviewUrl(null);
    setPreviewName("");

    async function fetchJson(path: string) {
      const url = validateWorkerRequestUrl(workerUrl.replace(/\\/+$/, "") + path);
      const init = {
        headers: { Authorization: "Bearer " + workerToken },
        cache: "no-store",
        redirect: "error",
      } as RequestInit & { targetAddressSpace?: "loopback" };
      if (url.protocol === "http:") init.targetAddressSpace = "loopback";
      const response = await fetch(new Request(url.href, init));
      if (!response.ok) throw new Error("Worker returned HTTP " + response.status);
      return response.json() as Promise<unknown>;
    }

    async function pollFiles() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const [artifactData, logData] = await Promise.all([
          fetchJson(`/jobs/${encodeURIComponent(jobId)}/artifacts`) as Promise<{ artifacts?: Artifact[] }>,
          fetchJson(`/jobs/${encodeURIComponent(jobId)}/logs`) as Promise<{ logs?: ProcessLog[] }>,
        ]);
        if (!active) return;
        const nextArtifacts = Array.isArray(artifactData.artifacts) ? artifactData.artifacts : [];
        setArtifacts(nextArtifacts);
        setLogs(Array.isArray(logData.logs) ? logData.logs : []);

        const images = nextArtifacts
          .filter((item) => /image\\/(png|jpeg|webp)/i.test(item.media_type))
          .sort((a, b) => b.modified - a.modified);
        const latest = images[0];
        if (latest) {
          const key = latest.path + ":" + latest.modified;
          if (previewKey.current !== key) {
            const previewPath = new URLSearchParams({ path: latest.path });
            const url = validateWorkerRequestUrl(
              workerUrl.replace(/\\/+$/, "") + `/jobs/${encodeURIComponent(jobId)}/artifact?${previewPath.toString()}`,
            );
            const init = {
              headers: { Authorization: "Bearer " + workerToken },
              cache: "no-store",
              redirect: "error",
            } as RequestInit & { targetAddressSpace?: "loopback" };
            if (url.protocol === "http:") init.targetAddressSpace = "loopback";
            const response = await fetch(new Request(url.href, init));
            if (response.ok && active) {
              const objectUrl = URL.createObjectURL(await response.blob());
              if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current);
              previewObjectUrl.current = objectUrl;
              previewKey.current = key;
              setPreviewUrl(objectUrl);
              setPreviewName(latest.name);
            }
          }
        } else if (previewObjectUrl.current) {
          URL.revokeObjectURL(previewObjectUrl.current);
          previewObjectUrl.current = null;
          previewKey.current = "";
          setPreviewUrl(null);
          setPreviewName("");
        }
      } catch {
        if (active) setConnection("reconnecting");
      } finally {
        inFlight = false;
      }
    }

    void pollFiles();
    const timer = window.setInterval(() => { void pollFiles(); }, 1800);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current);
      previewObjectUrl.current = null;
    };
  }, [jobId, workerUrl, workerToken]);

  const latestByTool = useMemo(() => {
    const latest = new Map<ToolName, ProductionEvent>();
    for (const event of events) {
      const tool = toolForStage(event.stage);
      if (tool) latest.set(tool, event);
    }
    return latest;
  }, [events]);

  async function downloadArtifact(artifact: Artifact) {
    if (downloadBusy) return;
    setDownloadBusy(artifact.path);
    try {
      const query = new URLSearchParams({ path: artifact.path });
      const url = validateWorkerRequestUrl(
        workerUrl.replace(/\\/+$/, "") + `/jobs/${encodeURIComponent(jobId)}/artifact?${query.toString()}`,
      );
      const init = {
        headers: { Authorization: "Bearer " + workerToken },
        cache: "no-store",
        redirect: "error",
      } as RequestInit & { targetAddressSpace?: "loopback" };
      if (url.protocol === "http:") init.targetAddressSpace = "loopback";
      const response = await fetch(new Request(url.href, init));
      if (!response.ok) throw new Error("Could not download this production artifact.");
      const objectUrl = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = artifact.name;
      anchor.click();
      URL.revokeObjectURL(objectUrl);
    } finally {
      setDownloadBusy(null);
    }
  }

  return (
    <section className="live-monitor" aria-live="polite" aria-atomic="false">
      <div className="live-monitor-head">
        <div>
          <div className="eyebrow">LOCAL WORKER · LIVE PRODUCTION TELEMETRY</div>
          <h3>Production control room</h3>
          <p>Real checkpoints, process output and files from this production. Updates resume automatically after reconnect.</p>
        </div>
        <span className={`live-feed-state live-feed-${connection}`}><i />{connection === "live" ? "LIVE FEED" : connection === "connecting" ? "CONNECTING" : "RECONNECTING"}</span>
      </div>
      <div className="live-tool-grid">
        {TOOL_NAMES.map((tool) => {
          const event = latestByTool.get(tool);
          const status = event?.status;
          return (
            <article className={`live-tool-card ${status === "failed" ? "live-tool-failed" : status === "running" ? "live-tool-running" : ""}`} key={tool}>
              <div className="live-tool-top"><b>{tool}</b><span>{statusLabel(status)}</span></div>
              <p>{event?.detail ?? "Waiting for this tool's first production event."}</p>
              {event && <small>Updated {timeLabel(event.created)}</small>}
            </article>
          );
        })}
      </div>

      <div className="live-work-grid">
        <section className="live-preview-panel">
          <div className="live-panel-heading"><b>Live visual output</b><span>{previewName || "Waiting for rendered frames"}</span></div>
          {previewUrl ? <img src={previewUrl} alt={`Latest generated production frame: ${previewName}`} /> : <div className="live-preview-empty"><svg className="live-spinner" viewBox="0 0 36 36" role="img" aria-label="Waiting for generated frames"><circle cx="18" cy="18" r="14" fill="none" stroke="currentColor" strokeWidth="3" opacity=".2" /><path d="M18 4a14 14 0 0 1 14 14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>Blender frames and generated visuals will appear here as files are written.</div>}
        </section>
        <section className="live-files-panel">
          <div className="live-panel-heading"><b>Production assets & files</b><span>{artifacts.length} files</span></div>
          <div className="live-artifact-list">
            {artifacts.length === 0 ? <p className="live-event-empty">No files have been created yet.</p> : artifacts.slice().sort((a, b) => b.modified - a.modified).map((item) => (
              <div className="live-artifact-row" key={item.path}>
                <span className="live-artifact-type">{item.media_type.startsWith("image/") ? "IMG" : item.media_type.startsWith("audio/") ? "AUD" : item.media_type.startsWith("video/") ? "VID" : item.name.endsWith(".log") ? "LOG" : "FILE"}</span>
                <span className="live-artifact-name" title={item.path}>{item.path}</span>
                <small>{bytes(item.size_bytes)}</small>
                <button type="button" onClick={() => void downloadArtifact(item)} disabled={downloadBusy === item.path}>{downloadBusy === item.path ? "…" : "↓"}</button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="live-event-head"><b>Live process logs</b><span>{logs.length} log files · auto-refreshing</span></div>
      <div className="live-log-list">
        {logs.length === 0 ? <p className="live-event-empty">Process logs will appear when Ollama, Blender, Piper, FFmpeg or FFprobe starts work.</p> : logs.map((log) => (
          <details className="live-log-file" key={log.path} open={logs.length === 1}>
            <summary><b>{log.path}</b><span>{bytes(log.size_bytes)}{log.truncated ? " · showing last 64 KB" : ""}</span></summary>
            <pre>{log.content || "Waiting for process output…"}</pre>
          </details>
        ))}
      </div>

      <div className="live-event-head"><b>Production event stream</b><span>{events.length} events received</span></div>
      <div className="live-event-list" role="log" aria-label="Live production event stream">
        {events.length === 0 ? (
          <p className="live-event-empty">Waiting for the worker to publish its first event. This panel updates automatically.</p>
        ) : events.slice().reverse().map((event) => (
          <div className="live-event-row" key={event.id}>
            <time>{timeLabel(event.created)}</time>
            <span className={`live-event-status live-event-${event.status}`}>{event.status}</span>
            <div><b>{event.stage.replace(/_/g, " ")}</b><p>{event.detail}</p></div>
          </div>
        ))}
      </div>
      <p className="live-monitor-foot">The preview is the newest real image found in this job's output folder. Process logs are tailed from local files; event history is persisted in SQLite. Shared content-addressed cache files are not treated as job-owned files.</p>
    </section>
  );
}
