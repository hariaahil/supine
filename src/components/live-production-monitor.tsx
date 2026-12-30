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

type ToolName = "Ollama" | "Blender" | "Piper" | "FFmpeg" | "FFprobe";

const TOOL_NAMES: ToolName[] = ["Ollama", "Blender", "Piper", "FFmpeg", "FFprobe"];

function toolForStage(stage: string): ToolName | null {
  if (/ollama_planning|narration_validation|script_storyboard/.test(stage)) return "Ollama";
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
  const [connection, setConnection] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const cursor = useRef(0);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    cursor.current = 0;
    setEvents([]);
    setConnection("connecting");

    async function poll() {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const base = workerUrl.replace(/\/+$/, "");
        const eventUrl = validateWorkerRequestUrl(
          `${base}/jobs/${encodeURIComponent(jobId)}/events`,
        );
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

  const latestByTool = useMemo(() => {
    const latest = new Map<ToolName, ProductionEvent>();
    for (const event of events) {
      const tool = toolForStage(event.stage);
      if (tool) latest.set(tool, event);
    }
    return latest;
  }, [events]);

  return (
    <section className="live-monitor" aria-live="polite" aria-atomic="false">
      <div className="live-monitor-head">
        <div>
          <div className="eyebrow">LOCAL WORKER · PROCESS TELEMETRY</div>
          <h3>Live Studio monitor</h3>
          <p>Activity is read from the worker's persisted production events.</p>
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
      <div className="live-event-head"><b>Event stream</b><span>{events.length} events received</span></div>
      <div className="live-event-list" role="log" aria-label="Live production event stream">
        {events.length === 0 ? (
          <p className="live-event-empty">Waiting for the worker to publish its first event. This panel will update automatically.</p>
        ) : events.slice().reverse().map((event) => (
          <div className="live-event-row" key={event.id}>
            <time>{timeLabel(event.created)}</time>
            <span className={`live-event-status live-event-${event.status}`}>{event.status}</span>
            <div><b>{event.stage.replace(/_/g, " ")}</b><p>{event.detail}</p></div>
          </div>
        ))}
      </div>
      <p className="live-monitor-foot">The feed reports measured worker checkpoints, not estimated animation. Blender reports scene completion; FFmpeg and Piper report each scene's actual process completion. If the worker disconnects, the monitor reconnects and resumes from its last event ID.</p>
    </section>
  );
}
