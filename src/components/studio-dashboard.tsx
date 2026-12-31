"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import LiveProductionMonitor from "@/components/live-production-monitor";
import LocalAssetLibrary from "@/components/local-asset-library";
import { DEFAULT_LOCAL_WORKER_URL, DEFAULT_REMOTE_WORKER_URL, normalizeWorkerBaseUrl, validateWorkerRequestUrl } from "@/lib/local-worker-url";

type StudioSection = "overview" | "create" | "projects" | "pipeline" | "assets" | "pc-tools";
const STUDIO_SECTION_TITLES: Record<StudioSection, string> = {
  overview: "Overview", create: "New production", projects: "Projects",
  pipeline: "Production pipeline", assets: "Asset library", "pc-tools": "PC & tools",
};
type Scene = {
  scene: number;
  duration_seconds: number;
  narration: string;
  visual_description: string;
  camera: string;
  motion: string;
  transition: string;
};

type VisualPlanItem = {
  scene: number;
  method: string;
  assets: string[];
  accuracy_checks: string[];
};

type FactCheck = {
  verified_claims?: Array<{ claim: string; source_urls?: string[]; evidence_quote?: string; caveat?: string }>;
  open_questions?: string[];
};

type Script = {
  title?: string;
  narration?: string;
  factCheck?: FactCheck;
};

type WorkerCheckpoint = {
  stage: string;
  status: "queued" | "running" | "complete" | "completed" | "failed" | "stopped";
  detail?: string | null;
  updated?: number;
};

type Job = {
  id: string;
  projectId?: string;
  topic: string;
  format: string;
  duration: string;
  status: "queued" | "running" | "ready_for_render" | "failed";
  createdAt: string;
  researchNotes?: string | null;
  script?: Script | null;
  storyboard?: Scene[] | null;
  visualPlan?: VisualPlanItem[] | null;
  stage?: string | null;
  progress?: number | null;
  error?: string | null;
  videoReady?: boolean;
  productionMode?: "local" | "hosted-plan";
  checkpoints?: WorkerCheckpoint[];
  createdAtEpoch?: number;
  updatedAtEpoch?: number;
};

type ProductionProject = {
  projectId: string;
  title: string;
  topic: string;
  aspectRatio: string;
  duration: string;
  createdAt: string;
  jobId: string | null;
  status: Job["status"] | null;
  stage: string | null;
  progress: number | null;
  researchNotes?: string | null;
  script?: Script | null;
  storyboard?: Scene[] | null;
  visualPlan?: VisualPlanItem[] | null;
  error?: string | null;
};

type LocalWorkerTools = Record<string, { available: boolean; version?: string | null }>;
type LocalToolTestResult = { success: boolean; detail: string; duration_ms?: number; testedAt: string };
const LOCAL_TOOL_NAMES = ["ollama", "blender", "piper", "ffmpeg", "ffprobe"] as const;

type StoryBibleSummary = {
  id: string;
  title: string;
  version: number;
  characters: Array<{ id: string; name: string }>;
  current_location?: string | null;
  next_scene?: string | null;
};

type LocalRenderJob = {
  id: string;
  cloudJobId: string;
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  progress: number;
  error?: string | null;
  checkpoints?: WorkerCheckpoint[];
  created?: number;
  updated?: number;
};

type LocalPlanPayload = {
  title?: string;
  narration?: string;
  fact_check?: FactCheck;
  storyboard?: Scene[];
  visual_plan?: VisualPlanItem[];
  research_notes?: string;
  production_mode?: "narrative" | "educational";
  story_bible?: Record<string, unknown> | null;
};

type StoredWorkerJobSummary = {
  id: string;
  title: string;
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  progress: number;
  error?: string | null;
  created: number;
  topic?: string;
  aspect_ratio?: string;
  duration_label?: string | null;
  source_project_id?: string;
  video_available?: boolean;
  updated?: number;
};

type StoredWorkerJob = {
  id: string;
  title: string;
  status: "queued" | "running" | "completed" | "failed";
  stage: string;
  progress: number;
  error?: string | null;
  created: number;
  payload: {
    auto_plan?: boolean;
    topic?: string;
    aspect_ratio?: string;
    duration_label?: string;
    narration?: string;
    storyboard?: Scene[];
    visual_plan?: VisualPlanItem[];
    research_notes?: string;
    plan?: LocalPlanPayload;
    story_bible_id?: string;
    story_bible?: Record<string, unknown>;
    source_project_id?: string;
  };
  video_available?: boolean;
  checkpoints?: WorkerCheckpoint[];
  updated?: number;
};

type LocalWorkerJobResponse = {
  status?: LocalRenderJob["status"];
  stage?: string;
  progress?: number;
  error?: string | null;
  detail?: string;
  created?: number;
  updated?: number;
  checkpoints?: WorkerCheckpoint[];
  payload?: { plan?: LocalPlanPayload };
};

const statusLabel: Record<Job["status"], string> = {
  queued: "Queued",
  running: "Researching",
  ready_for_render: "Planning ready",
  failed: "Failed",
};

async function fetchLocalWorker(url: string, init: RequestInit = {}) {
  const parsedUrl = validateWorkerRequestUrl(url);
  const requestInit = {
    ...init,
    redirect: "error",
  } as RequestInit & { targetAddressSpace?: "loopback" };
  if (parsedUrl.protocol === "http:") {
    requestInit.targetAddressSpace = "loopback";
  }
  return fetch(new Request(parsedUrl.href, requestInit));
}

function mapProject(project: ProductionProject): Job {
  return {
    id: project.jobId ?? project.projectId,
    projectId: project.projectId,
    topic: project.title,
    format: `${project.aspectRatio} · Free Cloud plan`,
    duration: project.duration,
    status: project.status ?? "queued",
    createdAt: new Date(project.createdAt).toLocaleDateString(),
    researchNotes: project.researchNotes,
    script: project.script,
    storyboard: project.storyboard,
    visualPlan: project.visualPlan,
    stage: project.stage,
    progress: project.progress,
    error: project.error,
  };
}

export default function StudioDashboard({ section }: { section: StudioSection }) {
  const activeSection = section;
  const [topic, setTopic] = useState("");
  const [format, setFormat] = useState("16:9 · YouTube");
  const [duration, setDuration] = useState("Story-determined (90 seconds minimum)");
  const [visualEngine, setVisualEngine] = useState<"blender" | "wan22">("blender");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notice, setNotice] = useState("Connect your PC to start Local Automatic Production with open-source software, then receive a validated MP4.");
  const [busy, setBusy] = useState(false);
  const [localAutoBusy, setLocalAutoBusy] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [workerUrl, setWorkerUrl] = useState(DEFAULT_REMOTE_WORKER_URL);
  const [workerToken, setWorkerToken] = useState("");
  const [credentialSaved, setCredentialSaved] = useState(false);
  const [credentialFingerprint, setCredentialFingerprint] = useState<string | null>(null);
  const [forgetBusy, setForgetBusy] = useState(false);
  const [workerStatus, setWorkerStatus] = useState<"disconnected" | "connecting" | "connected" | "error">("disconnected");
  const [workerSupportsJobSummary, setWorkerSupportsJobSummary] = useState(false);
  const [workerSupportsStoryBibles, setWorkerSupportsStoryBibles] = useState(false);
  const [workerSupportsLiveEvents, setWorkerSupportsLiveEvents] = useState(false);
  const [workerSupportsActivityCleanup, setWorkerSupportsActivityCleanup] = useState(false);
  const [workerMessage, setWorkerMessage] = useState("Start the local worker on your Windows PC, then connect it here.");
  const [workerTools, setWorkerTools] = useState<LocalWorkerTools | null>(null);
  const [toolTestResults, setToolTestResults] = useState<Record<string, LocalToolTestResult>>({});
  const [toolTestBusy, setToolTestBusy] = useState<string | null>(null);
  const [storyBibles, setStoryBibles] = useState<StoryBibleSummary[]>([]);
  const [selectedStoryBibleId, setSelectedStoryBibleId] = useState("");
  const [localRenderJob, setLocalRenderJob] = useState<LocalRenderJob | null>(null);
  const [progressClock, setProgressClock] = useState(() => Date.now());
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoJobId, setVideoJobId] = useState<string | null>(null);
  const videoFetchStarted = useRef(false);

  const activeCount = useMemo(() => jobs.filter((job) => job.status === "queued" || job.status === "running").length, [jobs]);
  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  useEffect(() => {
    const jobIsActive = selectedJob && (selectedJob.status === "queued" || selectedJob.status === "running");
    const localJobIsActive = localRenderJob?.status === "queued" || localRenderJob?.status === "running";
    if (!jobIsActive && !localJobIsActive) return;
    const timer = window.setInterval(() => setProgressClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [selectedJob?.id, selectedJob?.status, localRenderJob?.status]);
  const narrativeBrief = /\b(ramayana|ramayan|mahabharata|mythology|mythological|folklore|legend|epic|saga)\b/i.test(topic);
  const requiresStoryContinuity = narrativeBrief || Boolean(selectedStoryBibleId);


  useEffect(() => {
    let active = true;
    async function loadProjects() {
      try {
        const sessionResponse = await fetch("/api/auth/get-session", { credentials: "include", cache: "no-store" });
        if (!sessionResponse.ok) return;
        const sessionData = await sessionResponse.json() as { user?: unknown } | null;
        if (!sessionData?.user) {
          if (active) {
            setJobs([]);
            setCredentialSaved(false);
            setCredentialFingerprint(null);
            setWorkerToken("");
            setWorkerTools(null);
            setStoryBibles([]);
            setSelectedStoryBibleId("");
            setWorkerSupportsJobSummary(false);
            setWorkerSupportsStoryBibles(false);
            setWorkerSupportsLiveEvents(false);
      setWorkerSupportsActivityCleanup(false);
            setWorkerStatus("disconnected");
          }
          return;
        }
        const tokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
        if (!tokenResponse.ok) return;
        const tokenData = await tokenResponse.json() as { token?: string };
        if (!tokenData.token) return;
        const response = await fetch("/api/production", {
          headers: { Authorization: `Bearer ${tokenData.token}` },
          cache: "no-store",
        });
        if (response.ok) {
          const data = await response.json() as { projects?: ProductionProject[] };
          if (active) setJobs((data.projects ?? []).map(mapProject));
        }

        // Credentials are returned only to this authenticated account and stay in memory.
        const credentialResponse = await fetch("/api/local-worker/credential", {
          headers: { Authorization: `Bearer ${tokenData.token}` },
          cache: "no-store",
        });
        if (credentialResponse.ok) {
          const credentialData = await credentialResponse.json() as {
            credential?: {
              workerUrl?: string;
              workerToken?: string;
              deviceLabel?: string;
              tokenFingerprint?: string;
            } | null;
          };
          const saved = credentialData.credential;
          if (active && saved?.workerToken) {
            setCredentialSaved(true);
            setCredentialFingerprint(saved.tokenFingerprint ?? null);
            setWorkerToken(saved.workerToken);
            setWorkerUrl(saved.workerUrl ?? DEFAULT_LOCAL_WORKER_URL);
            await connectLocalWorker(saved.workerToken, saved.workerUrl ?? DEFAULT_LOCAL_WORKER_URL, false);
          }
        }
      } catch {
        if (active) setNotice("Could not load cloud projects. Refresh the page to retry.");
      } finally {
        if (active) setLoadingProjects(false);
      }
    }
    const handleAuthChanged = () => { void loadProjects(); };
    window.addEventListener("frameforge:auth-changed", handleAuthChanged);
    void loadProjects();
    return () => {
      active = false;
      window.removeEventListener("frameforge:auth-changed", handleAuthChanged);
    };
  }, []);

  useEffect(() => {
    if (workerStatus !== "connected" || !workerToken.trim()) return;
    let active = true;

    async function refreshLocalHistory() {
      try {
        const baseUrl = workerUrl.replace(/\/+$/, "");
        const endpoint = workerSupportsJobSummary ? "/jobs/summary" : "/jobs";
        const response = await fetchLocalWorker(baseUrl + endpoint, {
          headers: { Authorization: "Bearer " + workerToken.trim() },
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = await response.json() as { jobs?: StoredWorkerJobSummary[] | StoredWorkerJob[] };
        if (!active || !Array.isArray(data.jobs)) return;

        if (!workerSupportsJobSummary) {
          const restored = (data.jobs as StoredWorkerJob[]).map(mapLocalWorkerJob);
          setJobs((current) => {
            const byId = new Map(current.map((item) => [item.id, item]));
            for (const item of restored) {
              const previous = byId.get(item.id);
              byId.set(item.id, {
                ...previous,
                ...item,
                researchNotes: item.researchNotes ?? previous?.researchNotes,
                script: item.script ?? previous?.script,
                storyboard: item.storyboard ?? previous?.storyboard,
                visualPlan: item.visualPlan ?? previous?.visualPlan,
              });
            }
            return Array.from(byId.values()).sort((a, b) => {
              const aDate = Date.parse(a.createdAt) || 0;
              const bDate = Date.parse(b.createdAt) || 0;
              return bDate - aDate;
            });
          });
          return;
        }

        const summaries = data.jobs as StoredWorkerJobSummary[];
        setJobs((current) => {
          const byId = new Map(current.map((item) => [item.id, item]));
          for (const summary of summaries) {
            const id = "local:" + summary.id;
            const previous = byId.get(id);
            const status: Job["status"] = summary.status === "failed"
              ? "failed"
              : summary.status === "completed" ? "ready_for_render"
              : summary.status === "queued" ? "queued" : "running";
            byId.set(id, {
              id,
              projectId: summary.source_project_id ?? previous?.projectId,
              topic: summary.topic ?? previous?.topic ?? summary.title,
              format: (summary.aspect_ratio ?? "16:9") + " · Local production",
              duration: summary.duration_label ?? previous?.duration ?? "2–3 minutes",
              status,
              createdAt: previous?.createdAt ?? (Number.isFinite(summary.created) ? new Date(summary.created * 1000).toLocaleString() : "Local worker"),
              stage: summary.stage,
              progress: summary.progress,
              error: summary.error,
              videoReady: summary.video_available ?? previous?.videoReady ?? false,
              productionMode: "local",
              checkpoints: previous?.checkpoints ?? [],
              createdAtEpoch: previous?.createdAtEpoch ?? summary.created,
              updatedAtEpoch: summary.updated ?? previous?.updatedAtEpoch,
              researchNotes: previous?.researchNotes,
              script: previous?.script,
              storyboard: previous?.storyboard,
              visualPlan: previous?.visualPlan,
            });
          }
          return Array.from(byId.values()).sort((a, b) => {
            const aDate = Date.parse(a.createdAt) || 0;
            const bDate = Date.parse(b.createdAt) || 0;
            return bDate - aDate;
          });
        });
      } catch {
        // A transient history poll must not mark a healthy worker disconnected.
      }
    }

    const timer = window.setInterval(() => { void refreshLocalHistory(); }, 3000);
    void refreshLocalHistory();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [workerStatus, workerUrl, workerToken, workerSupportsJobSummary]);

  useEffect(() => {
    if (!busy) return;
    let active = true;
    async function refreshProgress() {
      try {
        const tokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
        if (!tokenResponse.ok) return;
        const tokenData = await tokenResponse.json() as { token?: string };
        if (!tokenData.token) return;
        const response = await fetch("/api/production", {
          headers: { Authorization: `Bearer ${tokenData.token}` },
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = await response.json() as { projects?: ProductionProject[] };
        if (!active) return;
        const projects = (data.projects ?? []).map(mapProject);
        setJobs(projects);
        const running = projects.find((job) => job.status === "running");
        if (running) {
          const source = data.projects?.find((project) => (project.jobId ?? project.projectId) === running.id);
          setNotice(`Free Cloud stage: ${source?.stage ?? "working"} · ${source?.progress ?? 0}%`);
        }
      } catch {
        // Keep the active production request running; the final response reports its result.
      }
    }
    const timer = window.setInterval(() => { void refreshProgress(); }, 2500);
    void refreshProgress();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [busy]);

  async function connectLocalWorker(
    tokenOverride?: string,
    urlOverride?: string,
    persistCredential = true,
  ) {
    let baseUrl: string;
    const token = (tokenOverride ?? workerToken).trim();
    try {
      baseUrl = normalizeWorkerBaseUrl(urlOverride ?? workerUrl);
    } catch (reason) {
      setWorkerStatus("error");
      setWorkerMessage(reason instanceof Error ? reason.message : "The worker URL is not allowed.");
      return;
    }
    if (!baseUrl || !token) {
      setWorkerStatus("error");
      setWorkerMessage("Paste the worker token once to pair this PC with your FrameForge account.");
      return;
    }
    setWorkerStatus("connecting");
    setWorkerMessage("Checking your PC and its production tools…");
    try {
      const health = await fetchLocalWorker(baseUrl + "/health", { cache: "no-store" });
      if (!health.ok) throw new Error("Local worker health check returned HTTP " + health.status + ".");
      const healthData = await health.json() as { version?: string };
      const versionParts = (healthData.version ?? "0.0.0").split(".").map((part) => Number(part));
      const [major, minor, patch] = versionParts;
      const supportsJobSummary = Number.isFinite(major) && Number.isFinite(minor) && Number.isFinite(patch) &&
        (major > 0 || (major === 0 && (minor > 3 || (minor === 3 && patch >= 1))));
      setWorkerSupportsJobSummary(supportsJobSummary);
      const supportsStoryBibles = Number.isFinite(major) && Number.isFinite(minor) && Number.isFinite(patch) &&
        (major > 0 || (major === 0 && minor > 4) || (major === 0 && minor === 4 && patch >= 0));
      setWorkerSupportsStoryBibles(supportsStoryBibles);
      const supportsLiveEvents = Number.isFinite(major) && Number.isFinite(minor) && Number.isFinite(patch) &&
        (major > 0 || (major === 0 && (minor > 4 || (minor === 4 && patch >= 7))));
      setWorkerSupportsLiveEvents(supportsLiveEvents);
      const supportsActivityCleanup = Number.isFinite(major) && Number.isFinite(minor) && Number.isFinite(patch) &&
        (major > 0 || (major === 0 && (minor > 4 || (minor === 4 && patch >= 9))));
      setWorkerSupportsActivityCleanup(supportsActivityCleanup);
      const toolsResponse = await fetchLocalWorker(baseUrl + "/tools", {
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
      });
      const toolsData = await toolsResponse.json() as { tools?: LocalWorkerTools; detail?: string };
      if (!toolsResponse.ok || !toolsData.tools) {
        throw new Error(toolsData.detail ?? "Worker authentication failed. Check the token.");
      }

      setWorkerUrl(baseUrl);
      setWorkerToken(token);
      setWorkerTools(toolsData.tools);
      setToolTestResults({});
      setWorkerStatus("connected");
      try {
        const storyResponse = await fetchLocalWorker(baseUrl + "/story-bibles", {
          headers: { Authorization: "Bearer " + token }, cache: "no-store",
        });
        const storyData = await storyResponse.json() as { story_bibles?: StoryBibleSummary[] };
        if (storyResponse.ok && Array.isArray(storyData.story_bibles)) setStoryBibles(storyData.story_bibles);
      } catch {
        // Older local workers do not expose the persistent story-bible API yet.
      }

      try {
        const jobsResponse = await fetchLocalWorker(baseUrl + "/jobs", {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
        });
        const jobsData = await jobsResponse.json() as { jobs?: StoredWorkerJob[]; detail?: string };
        if (jobsResponse.ok && Array.isArray(jobsData.jobs)) {
          const restored = jobsData.jobs.map(mapLocalWorkerJob);
          setJobs((current) => {
            const byId = new Map(current.map((item) => [item.id, item]));
            for (const item of restored) byId.set(item.id, item);
            return Array.from(byId.values()).sort((a, b) => {
              const aDate = Date.parse(a.createdAt) || 0;
              const bDate = Date.parse(b.createdAt) || 0;
              return bDate - aDate;
            });
          });
          const activeLocalJob = jobsData.jobs.find((job) => job.status === "queued" || job.status === "running");
          if (activeLocalJob) {
            const localProjectId = "local:" + activeLocalJob.id;
            setLocalRenderJob({
              id: activeLocalJob.id,
              cloudJobId: localProjectId,
              status: activeLocalJob.status,
              stage: activeLocalJob.stage,
              progress: activeLocalJob.progress,
              error: activeLocalJob.error,
              checkpoints: activeLocalJob.checkpoints ?? [],
              created: activeLocalJob.created,
              updated: activeLocalJob.updated,
            });
            setSelectedJobId((current) => current ?? localProjectId);
          }
        }
      } catch {
        // Worker connection remains valid even if local history could not be loaded.
      }

      if (persistCredential) {
        try {
          const authTokenResponse = await fetch("/api/auth/token", {
            credentials: "include",
            cache: "no-store",
          });
          const authTokenData = await authTokenResponse.json() as { token?: string };
          if (!authTokenResponse.ok || !authTokenData.token) {
            throw new Error("Sign in to save this PC to your FrameForge account.");
          }
          const saveResponse = await fetch("/api/local-worker/credential", {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + authTokenData.token,
            },
            body: JSON.stringify({
              workerUrl: baseUrl,
              workerToken: token,
              deviceLabel: "My PC",
            }),
            cache: "no-store",
          });
          const saveData = await saveResponse.json() as {
            saved?: boolean;
            credential?: { tokenFingerprint?: string };
            error?: string;
          };
          if (!saveResponse.ok || !saveData.saved) {
            throw new Error(saveData.error ?? "The PC credential could not be saved to your account.");
          }
          setCredentialSaved(true);
          setCredentialFingerprint(saveData.credential?.tokenFingerprint ?? null);
          setWorkerMessage(supportsLiveEvents
            ? "PC connected and securely saved. Story continuity and Live Studio process monitoring are ready."
            : supportsStoryBibles
              ? "PC connected and saved. Story continuity is ready; update the worker to 0.4.2 or newer for Live Studio process monitoring."
              : "PC paired and saved, but the worker is older than 0.4.0. Update and restart it to enable Director Mode story continuity.");
        } catch (reason) {
          setCredentialSaved(false);
          setWorkerMessage(
            "PC connected for this session, but account saving failed: " +
            (reason instanceof Error ? reason.message : "unknown error") +
            ". Sign in and pair again to enable automatic reconnection.",
          );
        }
      } else {
        setWorkerMessage(supportsLiveEvents
          ? "Saved PC reconnected. Job history, story continuity and Live Studio process monitoring are ready."
          : supportsStoryBibles
            ? "PC reconnected. Update the worker to 0.4.2 or newer to enable Live Studio process monitoring."
            : "PC reconnected, but its worker is older than 0.4.0. Update and restart the local worker to enable Director Mode story continuity.");
      }
    } catch (reason) {
      setWorkerTools(null);
      setWorkerSupportsJobSummary(false);
      setWorkerSupportsStoryBibles(false);
      setWorkerSupportsLiveEvents(false);
      setWorkerSupportsActivityCleanup(false);
      setWorkerStatus("error");
      setWorkerMessage(reason instanceof Error
        ? reason.message + " Make sure the local worker is running or the Cloudflare Tunnel is connected."
        : "Could not connect to your local worker.");
    }
  }

  async function testLocalTool(tool: string) {
    if (workerStatus !== "connected" || !workerToken.trim()) {
      setWorkerMessage("Connect your PC before running a tool diagnostic.");
      return;
    }
    setToolTestBusy(tool);
    setToolTestResults((current) => {
      const next = { ...current };
      delete next[tool];
      return next;
    });
    try {
      const response = await fetchLocalWorker(
        workerUrl.replace(/\/+$/, "") + "/tools/test/" + encodeURIComponent(tool),
        {
          method: "POST",
          headers: { Authorization: "Bearer " + workerToken.trim() },
          cache: "no-store",
        },
      );
      const data = await response.json() as { tool?: string; success?: boolean; detail?: string; duration_ms?: number };
      if (!response.ok) {
        throw new Error(data.detail ?? "Tool diagnostic returned HTTP " + response.status + ".");
      }
      setToolTestResults((current) => ({
        ...current,
        [tool]: {
          success: data.success === true,
          detail: data.detail ?? "The worker returned no diagnostic detail.",
          duration_ms: data.duration_ms,
          testedAt: new Date().toLocaleTimeString(),
        },
      }));
    } catch (reason) {
      setToolTestResults((current) => ({
        ...current,
        [tool]: {
          success: false,
          detail: reason instanceof Error ? reason.message : "The tool diagnostic failed.",
          testedAt: new Date().toLocaleTimeString(),
        },
      }));
    } finally {
      setToolTestBusy(null);
    }
  }

  async function forgetSavedWorker() {
    setForgetBusy(true);
    try {
      const authTokenResponse = await fetch("/api/auth/token", {
        credentials: "include",
        cache: "no-store",
      });
      const authTokenData = await authTokenResponse.json() as { token?: string };
      if (!authTokenResponse.ok || !authTokenData.token) {
        throw new Error("Sign in to remove the saved PC from your account.");
      }
      const response = await fetch("/api/local-worker/credential", {
        method: "DELETE",
        headers: { Authorization: "Bearer " + authTokenData.token },
        cache: "no-store",
      });
      const data = await response.json() as { deleted?: boolean; error?: string };
      if (!response.ok || !data.deleted) {
        throw new Error(data.error ?? "The saved PC credential could not be removed.");
      }
      setCredentialSaved(false);
      setCredentialFingerprint(null);
      setWorkerToken("");
      setWorkerUrl(DEFAULT_REMOTE_WORKER_URL);
      setWorkerTools(null);
      setToolTestResults({});
      setStoryBibles([]);
      setSelectedStoryBibleId("");
      setWorkerSupportsJobSummary(false);
      setWorkerSupportsStoryBibles(false);
      setWorkerSupportsLiveEvents(false);
      setWorkerSupportsActivityCleanup(false);
      setWorkerStatus("disconnected");
      setWorkerMessage("Saved PC credential removed from your FrameForge account.");
    } catch (reason) {
      setWorkerMessage(reason instanceof Error ? reason.message : "Could not remove the saved PC.");
    } finally {
      setForgetBusy(false);
    }
  }

  async function cleanupOldProductionActivities() {
    if (deletingJobId || !workerSupportsActivityCleanup || workerStatus !== "connected" || !workerToken.trim()) {
      setNotice("Connect your PC worker before deleting older production activities.");
      return;
    }
    if (!window.confirm("Delete older completed and failed production activities from this PC? The latest finished production and every active production will be kept. Shared cache, Story Bibles still in use and Asset Library files are preserved.")) return;
    setDeletingJobId("cleanup");
    try {
      const response = await fetchLocalWorker(
        workerUrl.replace(/\\/+$/, "") + "/jobs/cleanup/older",
        { method: "DELETE", headers: { Authorization: "Bearer " + workerToken.trim() }, cache: "no-store" },
      );
      const data = await response.json().catch(() => ({})) as { detail?: string; deleted_count?: number; deleted_job_ids?: string[]; deleted_project_ids?: string[] };
      if (!response.ok) throw new Error(data.detail ?? "Production activity cleanup failed.");
      const deletedIds = new Set((data.deleted_job_ids ?? []).map((id) => "local:" + id));
      const projectIds = Array.from(new Set(data.deleted_project_ids ?? []));
      if (projectIds.length) {
        const authResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
        const authData = await authResponse.json().catch(() => ({})) as { token?: string };
        if (!authResponse.ok || !authData.token) throw new Error("Older PC activities were deleted, but sign in again to finish removing their linked cloud project history.");
        for (const projectId of projectIds) {
          const cloudResponse = await fetch("/api/production?projectId=" + encodeURIComponent(projectId), {
            method: "DELETE",
            headers: { Authorization: "Bearer " + authData.token },
            cache: "no-store",
          });
          if (!cloudResponse.ok) throw new Error("Older PC activities were deleted, but one linked cloud project could not be removed.");
        }
      }
      setJobs((current) => current.filter((item) => !deletedIds.has(item.id) && (!item.projectId || !projectIds.includes(item.projectId))));
      setNotice(`Deleted ${data.deleted_count ?? deletedIds.size} older production activities and their linked cloud history. The latest finished production and all active jobs were preserved.`);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Production activity cleanup failed.");
    } finally {
      setDeletingJobId(null);
    }
  }

  async function startLocalAutomaticProduction() {
    if (!topic.trim() || localAutoBusy) return;
    if (workerStatus !== "connected" || !workerToken.trim()) {
      setWorkerMessage("Connect your PC before starting Local Automatic Production.");
      return;
    }
    if (!workerTools?.ollama?.available) {
      setWorkerMessage("Ollama is not detected. Install Ollama, pull qwen2.5:7b, and reconnect the worker.");
      return;
    }
    setLocalAutoBusy(true);
    setWorkerMessage("Starting local source research and Ollama planning…");
    setVideoUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
    setVideoJobId(null);
    videoFetchStarted.current = false;
    try {
      const aspectRatio = format.startsWith("9:16") ? "9:16" : format.startsWith("1:1") ? "1:1" : "16:9";
      const response = await fetchLocalWorker(workerUrl.replace(/\/+$/, "") + "/productions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + workerToken.trim(),
        },
        body: JSON.stringify({
          topic: topic.trim(),
          aspect_ratio: aspectRatio,
          duration_label: duration,
          visual_engine: visualEngine,
          story_bible_id: selectedStoryBibleId || undefined,
        }),
      });
      const data = await response.json() as {
        id?: string;
        status?: LocalRenderJob["status"];
        stage?: string;
        progress?: number;
        detail?: string;
        created?: number;
        updated?: number;
        checkpoints?: WorkerCheckpoint[];
        replanned?: boolean;
      };
      if (!response.ok || !data.id) {
        throw new Error(data.detail ?? "Local Automatic Production could not start (HTTP " + response.status + ").");
      }
      const localProjectId = "local:" + data.id;
      const localJob: Job = {
        id: localProjectId,
        topic: topic.trim(),
        format: aspectRatio + " · Local open-source production",
        duration,
        status: "running",
        createdAt: "Just now",
        stage: data.stage ?? "queued",
        progress: data.progress ?? 0,
        productionMode: "local",
        checkpoints: data.checkpoints ?? [],
        createdAtEpoch: data.created,
        updatedAtEpoch: data.updated,
      };
      setJobs((current) => [localJob, ...current.filter((item) => item.id !== localProjectId)]);
      setSelectedJobId(localProjectId);
      setLocalRenderJob({
        id: data.id,
        cloudJobId: localProjectId,
        status: data.status ?? "queued",
        stage: data.stage ?? "queued",
        progress: data.progress ?? 0,
        checkpoints: data.checkpoints ?? [],
        created: data.created,
        updated: data.updated,
      });
      setTopic("");
      setWorkerMessage(selectedStoryBibleId
        ? "Continuing the selected story bible. Character identities, prior chronology and next-scene state will be reused."
        : "Local production queued. The director will establish a new story bible for detected narrative projects.");
    } catch (reason) {
      setWorkerMessage(reason instanceof Error ? reason.message : "Could not start local automatic production.");
    } finally {
      setLocalAutoBusy(false);
    }
  }

  async function retryFailedLocalProduction() {
    if (!selectedJob || !selectedJob.id.startsWith("local:")) return;
    if (workerStatus !== "connected" || !workerToken.trim()) {
      setWorkerMessage("Reconnect your local worker before retrying this production.");
      return;
    }
    const previousWorkerJobId = selectedJob.id.slice("local:".length);
    setLocalAutoBusy(true);
    setVideoUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
    setVideoJobId(null);
    videoFetchStarted.current = false;
    try {
      const response = await fetchLocalWorker(
        workerUrl.replace(/\/+$/, "") + "/jobs/" + encodeURIComponent(previousWorkerJobId) + "/retry",
        {
          method: "POST",
          headers: { Authorization: "Bearer " + workerToken.trim() },
        },
      );
      const data = await response.json() as {
        id?: string;
        status?: LocalRenderJob["status"];
        stage?: string;
        progress?: number;
        detail?: string;
        created?: number;
        updated?: number;
        checkpoints?: WorkerCheckpoint[];
        replanned?: boolean;
      };
      if (!response.ok || !data.id) {
        throw new Error(data.detail ?? "The local production could not be retried.");
      }
      // Keep the same project/job identity; the worker resets its attempt in place.
      const nextId = "local:" + data.id;
      setJobs((current) => current.map((item) => item.id === nextId ? {
        ...item,
        status: "running",
        stage: data.stage ?? "queued",
        progress: data.progress ?? 0,
        error: null,
        videoReady: false,
        checkpoints: data.checkpoints ?? [],
        updatedAtEpoch: data.updated,
      } : item));
      setSelectedJobId(nextId);
      setLocalRenderJob({
        id: data.id,
        cloudJobId: nextId,
        status: data.status ?? "queued",
        stage: data.stage ?? "queued",
        progress: data.progress ?? 0,
        checkpoints: data.checkpoints ?? [],
        created: data.created,
        updated: data.updated,
      });
      setWorkerMessage(data.replanned
        ? "Retry started in the same project. Previous attempt activity and temporary files were cleared; Ollama will regenerate narration."
        : "Retry started in the same project. Previous attempt activity was cleared and its saved plan will be reused.");
    } catch (reason) {
      setWorkerMessage(reason instanceof Error ? reason.message : "Could not retry the local production.");
    } finally {
      setLocalAutoBusy(false);
    }
  }

  async function loadExistingLocalVideo() {
    if (!selectedJob || !selectedJob.id.startsWith("local:") || !selectedJob.videoReady) return;
    if (workerStatus !== "connected" || !workerToken.trim()) {
      setWorkerMessage("Reconnect your local worker before opening this saved MP4.");
      return;
    }
    const workerJobId = selectedJob.id.slice("local:".length);
    setWorkerMessage("Loading the saved MP4 from your PC…");
    try {
      const response = await fetchLocalWorker(
        workerUrl.replace(/\/+$/, "") + "/jobs/" + encodeURIComponent(workerJobId) + "/video",
        {
          headers: { Authorization: "Bearer " + workerToken.trim() },
          cache: "no-store",
        },
      );
      if (!response.ok) throw new Error("The saved MP4 is not available from the local worker.");
      const blob = await response.blob();
      if (!blob.size || !blob.type.includes("video")) throw new Error("The worker returned an invalid or empty video file.");
      setVideoUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return URL.createObjectURL(blob);
      });
      setVideoJobId(selectedJob.id);
      setWorkerMessage("Saved MP4 loaded from your PC.");
    } catch (reason) {
      setWorkerMessage(reason instanceof Error ? reason.message : "Could not load the saved MP4.");
    }
  }

  async function renderSelectedJob() {
    if (!selectedJob) return;
    if (workerStatus !== "connected" || !workerToken.trim()) {
      setWorkerMessage("Connect the local worker before starting an MP4 render.");
      return;
    }
    setVideoUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
    setVideoJobId(null);
    videoFetchStarted.current = false;
    setLocalRenderJob({
      id: "",
      cloudJobId: selectedJob.id,
      status: "queued",
      stage: "submitting",
      progress: 0,
    });
    setWorkerMessage("Submitting the saved storyboard to your local Blender / Piper / FFmpeg worker…");
    try {
      const aspectRatio = selectedJob.format.startsWith("9:16")
        ? "9:16"
        : selectedJob.format.startsWith("1:1") ? "1:1" : "16:9";
      const response = await fetchLocalWorker(`${workerUrl.replace(/\/+$/, "")}/jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${workerToken.trim()}`,
        },
        body: JSON.stringify({
          title: selectedJob.script?.title ?? selectedJob.topic,
          narration: selectedJob.script?.narration ?? "",
          aspect_ratio: aspectRatio,
          storyboard: selectedJob.storyboard ?? [],
          visual_plan: selectedJob.visualPlan ?? [],
          duration_label: selectedJob.duration,
          source_project_id: selectedJob.projectId,
        }),
      });
      const data = await response.json() as {
        id?: string;
        status?: LocalRenderJob["status"];
        stage?: string;
        progress?: number;
        detail?: string;
        created?: number;
        updated?: number;
        checkpoints?: WorkerCheckpoint[];
      };
      if (!response.ok || !data.id) {
        throw new Error(data.detail ?? `Local worker rejected the render request (HTTP ${response.status}).`);
      }
      setLocalRenderJob({
        id: data.id,
        cloudJobId: selectedJob.id,
        status: data.status ?? "queued",
        stage: data.stage ?? "queued",
        progress: data.progress ?? 0,
        checkpoints: data.checkpoints ?? [],
        created: data.created,
        updated: data.updated,
      });
      setWorkerMessage("Render queued on your PC. Keep the worker running until the MP4 is validated.");
    } catch (reason) {
      setLocalRenderJob(null);
      setWorkerMessage(reason instanceof Error ? reason.message : "Could not start the local render.");
    }
  }

  const localRenderJobId = localRenderJob?.id;

  useEffect(() => {
    if (!localRenderJobId || !workerToken.trim()) return;
    const jobId = localRenderJobId;
    let active = true;
    async function pollLocalRender() {
      try {
        const baseUrl = workerUrl.replace(/\/+$/, "");
        const response = await fetchLocalWorker(`${baseUrl}/jobs/${encodeURIComponent(jobId)}`, {
          headers: { Authorization: `Bearer ${workerToken.trim()}` },
          cache: "no-store",
        });
        const data = await response.json() as LocalWorkerJobResponse;
        if (!response.ok) throw new Error(data.error ?? data.detail ?? `Worker returned HTTP ${response.status}.`);
        if (!active) return;
        const status = data.status ?? "running";
        const plan = data.payload?.plan;
        const localProjectId = localRenderJob?.cloudJobId;
        if (localProjectId?.startsWith("local:")) {
          setJobs((current) => current.map((item) => item.id === localProjectId ? {
            ...item,
            topic: plan?.title ?? item.topic,
            status: status === "failed" ? "failed" : status === "completed" ? "ready_for_render" : status === "queued" ? "queued" : "running",
            stage: data.stage ?? item.stage,
            progress: data.progress ?? item.progress,
            error: data.error,
            checkpoints: data.checkpoints ?? item.checkpoints,
            createdAtEpoch: item.createdAtEpoch ?? data.created,
            updatedAtEpoch: data.updated ?? item.updatedAtEpoch,
            researchNotes: plan?.research_notes ?? item.researchNotes,
            script: plan ? {
              title: plan.title,
              narration: plan.narration,
              factCheck: plan.fact_check,
            } : item.script,
            storyboard: plan?.storyboard ?? item.storyboard,
            visualPlan: plan?.visual_plan ?? item.visualPlan,
            videoReady: status === "completed",
          } : item));
        }
        if (videoFetchStarted.current) return;
        setLocalRenderJob((current) => current && current.id === jobId ? {
          ...current,
          status,
          stage: data.stage ?? current.stage,
          progress: data.progress ?? current.progress,
          error: data.error,
          checkpoints: data.checkpoints ?? current.checkpoints,
          created: current.created ?? data.created,
          updated: data.updated ?? current.updated,
        } : current);
        const runningCheckpoint = [...(data.checkpoints ?? [])].reverse().find((checkpoint) => checkpoint.status === "running");
        setWorkerMessage(runningCheckpoint?.detail ?? `Local production: ${data.stage ?? status} · ${data.progress ?? 0}%`);
        if (status === "completed" && !videoFetchStarted.current) {
          videoFetchStarted.current = true;
          try {
            const storyResponse = await fetchLocalWorker(`${baseUrl}/story-bibles`, {
              headers: { Authorization: "Bearer " + workerToken.trim() }, cache: "no-store",
            });
            const storyData = await storyResponse.json() as { story_bibles?: StoryBibleSummary[] };
            if (storyResponse.ok && Array.isArray(storyData.story_bibles)) setStoryBibles(storyData.story_bibles);
          } catch {
            // Video delivery should not fail because an older worker lacks story-bible listing.
          }
          const videoResponse = await fetchLocalWorker(`${baseUrl}/jobs/${encodeURIComponent(jobId)}/video`, {
            headers: { Authorization: `Bearer ${workerToken.trim()}` },
            cache: "no-store",
          });
          if (!videoResponse.ok) throw new Error("The worker reported completion but the MP4 download failed.");
          const blob = await videoResponse.blob();
          if (!blob.size || !blob.type.includes("video")) throw new Error("The worker returned an invalid or empty video file.");
          if (!active) return;
          setVideoUrl(URL.createObjectURL(blob));
          setVideoJobId(localRenderJob?.cloudJobId ?? null);
          setWorkerMessage("MP4 validated by FFprobe and loaded for preview. You can play or download it below.");
          window.clearInterval(timer);
        }
        if (status === "failed") {
          videoFetchStarted.current = true;
          try {
            const storyResponse = await fetchLocalWorker(`${baseUrl}/story-bibles`, {
              headers: { Authorization: "Bearer " + workerToken.trim() }, cache: "no-store",
            });
            const storyData = await storyResponse.json() as { story_bibles?: StoryBibleSummary[] };
            if (storyResponse.ok && Array.isArray(storyData.story_bibles)) setStoryBibles(storyData.story_bibles);
          } catch {
            // A failed render can still leave a completed research/story bible checkpoint.
          }
          setWorkerMessage(data.error ?? "Local rendering failed. Completed job checkpoints have been preserved.");
          window.clearInterval(timer);
        }
      } catch (reason) {
        if (!active) return;
        videoFetchStarted.current = false;
        setWorkerMessage(reason instanceof Error ? reason.message : "Could not read local render status.");
      }
    }
    const timer = window.setInterval(() => { void pollLocalRender(); }, 2500);
    void pollLocalRender();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [localRenderJobId, localRenderJob?.cloudJobId, workerUrl, workerToken]);

  useEffect(() => () => {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  }, [videoUrl]);

  async function createJob(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!topic.trim() || busy) return;
    setBusy(true);
    setNotice("Starting Free Cloud research and production planning…");
    try {
      const tokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
      const tokenData = await tokenResponse.json() as { token?: string; error?: string };
      if (!tokenResponse.ok || !tokenData.token) {
        throw new Error(tokenData.error ?? "Sign in to start a Free Cloud production.");
      }

      const aspectRatio = format.startsWith("9:16") ? "9:16" : format.startsWith("1:1") ? "1:1" : "16:9";
      const response = await fetch("/api/production", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tokenData.token}`,
        },
        body: JSON.stringify({
          topic: topic.trim(),
          aspectRatio,
          duration,
          requestKey: crypto.randomUUID(),
        }),
      });
      const data = await response.json() as {
        error?: string;
        job?: {
          id: string;
          status: Job["status"];
          updatedAt?: string;
          researchNotes?: string | null;
          script?: Script | null;
          storyboard?: Scene[] | null;
          visualPlan?: VisualPlanItem[] | null;
          stage?: string | null;
          progress?: number | null;
          error?: string | null;
        };
        projectId?: string;
        note?: string;
      };
      if (!response.ok || !data.job) {
        throw new Error(data.error ?? "Free Cloud production could not be started.");
      }

      const job: Job = {
        id: data.job.id,
        topic: topic.trim(),
        format: `${aspectRatio} · Free Cloud plan`,
        duration,
        status: data.job.status,
        createdAt: "Just now",
        researchNotes: data.job.researchNotes,
        script: data.job.script,
        storyboard: data.job.storyboard,
        visualPlan: data.job.visualPlan,
        stage: data.job.stage,
        progress: data.job.progress,
        error: data.job.error,
      };
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
      setSelectedJobId(job.id);
      setTopic("");
      setNotice(data.note ?? "Research, script, storyboard and visual plan are ready. MP4 rendering is not part of this cloud planning step.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Free Cloud production failed. Please try again.");
      try {
        const refreshTokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
        if (refreshTokenResponse.ok) {
          const refreshTokenData = await refreshTokenResponse.json() as { token?: string };
          if (refreshTokenData.token) {
            const projectsResponse = await fetch("/api/production", {
              headers: { Authorization: `Bearer ${refreshTokenData.token}` },
              cache: "no-store",
            });
            if (projectsResponse.ok) {
              const projectsData = await projectsResponse.json() as { projects?: ProductionProject[] };
              const refreshedJobs = (projectsData.projects ?? []).map(mapProject);
              setJobs(refreshedJobs);
              const latestFailedJob = refreshedJobs.find((job) => job.status === "failed");
              if (latestFailedJob) setSelectedJobId(latestFailedJob.id);
            }
          }
        }
      } catch {
        // Preserve the original provider error if the refresh also fails.
      }
    } finally {
      setBusy(false);
    }
  }

  const pipelineJobs = jobs.slice().sort((a, b) => (b.updatedAtEpoch ?? b.createdAtEpoch ?? 0) - (a.updatedAtEpoch ?? a.createdAtEpoch ?? 0));
  const selectedPipelineJob = pipelineJobs.find((job) => job.id === selectedJobId) ?? null;
  const linkedSelectedLocalJob = selectedPipelineJob?.projectId
    ? pipelineJobs.find((job) => job.id.startsWith("local:") && job.projectId === selectedPipelineJob.projectId)
    : undefined;
  const selectedPipelineWorkerJobId = selectedPipelineJob?.id.startsWith("local:")
    ? selectedPipelineJob.id.slice(6)
    : linkedSelectedLocalJob
      ? linkedSelectedLocalJob.id.slice(6)
      : localRenderJob?.cloudJobId === selectedPipelineJob?.id
        ? localRenderJob.id
        : null;

  async function deleteProduction(job: Job) {
    if (deletingJobId) return;
    const linkedLocalJob = job.id.startsWith("local:")
      ? job
      : jobs.find((item) => item.id.startsWith("local:") && !!job.projectId && item.projectId === job.projectId);
    const localWorkerJobId = linkedLocalJob
      ? linkedLocalJob.id.slice(6)
      : localRenderJob?.cloudJobId === job.id ? localRenderJob.id : null;
    const cloudProjectId = job.projectId ?? linkedLocalJob?.projectId;
    const linkedRenderActive = (localRenderJob?.cloudJobId === job.id &&
      (localRenderJob.status === "queued" || localRenderJob.status === "running")) ||
      (linkedLocalJob?.status === "queued" || linkedLocalJob?.status === "running");
    if (linkedRenderActive || job.status === "queued" || job.status === "running") {
      setNotice("This production is still running. Wait for its cloud planning and PC rendering stages to finish before deleting it.");
      return;
    }
    const scope = job.id.startsWith("local:")
      ? "this PC production, its owned files/logs" + (cloudProjectId ? " and its linked cloud project records" : "")
      : "this cloud project and its planning records" + (localWorkerJobId ? ", plus its linked PC render and owned files" : "");
    if (!window.confirm(`Delete "${job.topic}"? This permanently deletes ${scope}. Shared cache assets and unrelated files are preserved.`)) return;

    setDeletingJobId(job.id);
    try {
      if (localWorkerJobId) {
        if (workerStatus !== "connected" || !workerToken.trim()) {
          throw new Error("Connect the PC worker before deleting its production files.");
        }
        const localResponse = await fetchLocalWorker(
          workerUrl.replace(/\\/+$/, "") + "/jobs/" + encodeURIComponent(localWorkerJobId),
          { method: "DELETE", headers: { Authorization: "Bearer " + workerToken.trim() }, cache: "no-store" },
        );
        const localData = await localResponse.json().catch(() => ({})) as { detail?: string; deleted_files?: number };
        if (!localResponse.ok) throw new Error(localData.detail ?? "The PC production could not be deleted.");
      }

      if (cloudProjectId) {
        const tokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
        const tokenData = await tokenResponse.json().catch(() => ({})) as { token?: string; error?: string };
        if (!tokenResponse.ok || !tokenData.token) throw new Error(tokenData.error ?? "Your session expired. Sign in again to delete this project.");
        const projectResponse = await fetch("/api/production?projectId=" + encodeURIComponent(cloudProjectId), {
          method: "DELETE",
          headers: { Authorization: "Bearer " + tokenData.token },
          cache: "no-store",
        });
        const projectData = await projectResponse.json().catch(() => ({})) as { error?: string };
        if (!projectResponse.ok) throw new Error(projectData.error ?? "The cloud project could not be deleted.");
      }

      setJobs((current) => current.filter((item) =>
        item.id !== job.id && (!cloudProjectId || item.projectId !== cloudProjectId)
      ));
      setSelectedJobId((current) => current === job.id || (linkedLocalJob && current === linkedLocalJob.id) ? null : current);
      if (localRenderJob?.cloudJobId === job.id || localWorkerJobId || job.id.startsWith("local:")) {
        setLocalRenderJob(null);
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        setVideoUrl(null);
        setVideoJobId(null);
      }
      setNotice("Production deleted. Its owned job files, logs and database records were removed; shared cache and unrelated files were preserved.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Production deletion failed.");
    } finally {
      setDeletingJobId(null);
    }
  }

  return (
    <main className="shell">
      <aside className="sidebar">
        <Link className="brand" href="/">
          <div className="brand-mark">F</div><div><strong>FRAMEFORGE</strong><span>CREATOR STUDIO</span></div>
        </Link>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="sidebar-nav" aria-label="Workspace navigation">
          <Link className={`nav-item ${activeSection === "overview" ? "active" : ""}`} aria-current={activeSection === "overview" ? "page" : undefined} href="/"><span>◫</span> Overview</Link>
          <div className="nav-group-label">PRODUCTION</div>
          <Link className={`nav-item ${activeSection === "create" ? "active" : ""}`} aria-current={activeSection === "create" ? "page" : undefined} href="/production/new"><span>＋</span> New production</Link>
          <Link className={`nav-item ${activeSection === "projects" ? "active" : ""}`} aria-current={activeSection === "projects" ? "page" : undefined} href="/projects"><span>▤</span> Projects</Link>
          <Link className={`nav-item ${activeSection === "pipeline" ? "active" : ""}`} aria-current={activeSection === "pipeline" ? "page" : undefined} href="/pipeline"><span>⌘</span> Production pipeline</Link>
          <Link className={`nav-item ${activeSection === "assets" ? "active" : ""}`} aria-current={activeSection === "assets" ? "page" : undefined} href="/assets"><span>▧</span> Asset library</Link>
          <div className="nav-group-label">SYSTEM</div>
          <Link className={`nav-item ${activeSection === "pc-tools" ? "active" : ""}`} aria-current={activeSection === "pc-tools" ? "page" : undefined} href="/settings/connections"><span>⌁</span> PC &amp; tools</Link>
        </nav>
        <div className="sidebar-bottom">
          <div className={`local-card ${workerStatus === "connected" ? "local-card-connected" : ""}`}><span className="pulse"></span><div><b>{workerStatus === "connected" ? "PC connected" : "Free Cloud + Local"}</b><small>{workerStatus === "connected" ? "Local rendering is ready" : "Free hosted research · local rendering"}</small></div></div>
          <div className="profile"><div className="avatar">F</div><div><b>Production workspace</b><small>Projects &amp; studio tools</small></div><span className="dots">•••</span></div>
        </div>
      </aside>

      <section className="main">
        <header className="topbar">
          <div className="crumb">Workspace <span>/</span> {STUDIO_SECTION_TITLES[activeSection]}</div>
          <div className="top-actions"><AccountPanel /><span className="status-pill"><i></i> SYSTEM READY</span><button className="icon-button" aria-label="Notifications">♧</button></div>
        </header>
        <div className={`content content-${activeSection}`}>
          {activeSection === "overview" && <>
            <div className="hero-row"><div><div className="eyebrow">AI-POWERED PRODUCTION WORKSPACE</div><h1>Bring complex ideas<br/><em>to life in 3D.</em></h1><p className="lead">Research, script, storyboard, animate and render with open-source tools running on your PC. Finish with a validated MP4.</p></div><div className="hero-art"><div className="orbit orbit-one"></div><div className="orbit orbit-two"></div><div className="core">3D</div><div className="float-tag tag-a">✦ VISUALS</div><div className="float-tag tag-b">◉ STORY</div><div className="float-tag tag-c">⌁ MOTION</div></div></div>
            <div className="stats">
            <div className="stat"><span>PROJECTS</span><b>{jobs.length.toString().padStart(2, "0")}</b><small>{loadingProjects ? "Loading saved projects…" : "Persisted in your workspace"}</small></div>
            <div className="stat"><span>ACTIVE PLANNING</span><b>{activeCount.toString().padStart(2, "0")}</b><small>Research or planning in progress</small></div>
            <div className="stat"><span>RENDER ENGINE</span><b className="stat-word">Local worker</b><small>Ollama + Blender + Piper + FFmpeg</small></div>
          </div>
            <div className="overview-shortcuts">
              <Link className="shortcut-card" href="/production/new"><span className="shortcut-icon">＋</span><span><b>Start a production</b><small>Turn a topic into a researched, scripted video plan.</small></span><strong>→</strong></Link>
              <Link className="shortcut-card" href="/projects"><span className="shortcut-icon">▤</span><span><b>Browse projects</b><small>{jobs.length} saved projects · {activeCount} active</small></span><strong>→</strong></Link>
              <button className="shortcut-card" type="button" onClick={() => void cleanupOldProductionActivities()} disabled={!!deletingJobId || workerStatus !== "connected" || !workerSupportsActivityCleanup} title={workerSupportsActivityCleanup && workerStatus === "connected" ? "Delete older production activities" : "Update the PC worker to 0.4.9 or newer"}><span className="shortcut-icon">⌫</span><span><b>Delete production activities</b><small>Remove older finished pipelines and keep the latest production.</small></span><strong>×</strong></button>
              <Link className="shortcut-card" href="/settings/connections"><span className="shortcut-icon">⌁</span><span><b>PC &amp; render tools</b><small>{workerStatus === "connected" ? "Your PC is connected and ready." : "Connect the local rendering engine."}</small></span><strong>→</strong></Link>
            </div>
            <div className="overview-footer-line"><span>PRODUCTION WORKSPACE</span><span>Research · Story · 3D · Narration · Render · QA</span></div>
          </>}
          {activeSection === "create" && <>
<div className="section-heading" id="new-project"><div><div className="eyebrow">FREE CLOUD PRODUCTION PLAN</div><h2>New production</h2></div><span className="step-label">01 / PRODUCTION BRIEF</span></div>
          <form className="create-card" onSubmit={createJob}>
            <label htmlFor="topic">What should we explain?</label>
            <textarea id="topic" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Explain how a commercial aircraft generates lift, with a realistic 3D cutaway..." rows={3} required maxLength={2000} />
            <div className="field continuity-field">
              <label htmlFor="story-bible">STORY CONTINUITY · OPTIONAL</label>
              <select id="story-bible" value={selectedStoryBibleId} onChange={(event) => setSelectedStoryBibleId(event.target.value)}>
                <option value="">Start a new story / detect automatically</option>
                {storyBibles.map((bible) => (
                  <option key={bible.id} value={bible.id}>
                    {bible.title} · v{bible.version}
                  </option>
                ))}
              </select>
              <small>{storyBibles.length ? "Choose a saved story to continue with its locked cast and latest scene state." : "Saved story bibles appear here after the first narrative production completes."}</small>
              {workerStatus === "connected" && !workerSupportsStoryBibles && (
                <small className="notice">Director Mode requires local worker 0.4.0 or newer. Update and restart the PC worker before starting a Ramayana or continuing a saved story.</small>
              )}
            </div>
            <div className="form-bottom">
              <div className="field"><label htmlFor="format">VIDEO FORMAT</label><select id="format" value={format} onChange={(event) => setFormat(event.target.value)}><option>16:9 · YouTube</option><option>9:16 · Shorts</option><option>1:1 · Square</option></select></div>
              <div className="field"><label htmlFor="duration">TARGET LENGTH</label><select id="duration" value={duration} onChange={(event) => setDuration(event.target.value)}><option>60–90 seconds</option><option>2–3 minutes</option><option>3–5 minutes</option><option>5–10 minutes</option><option>Story-determined (90 seconds minimum)</option></select></div>
              <div className="field"><label htmlFor="visual-engine">VISUAL ENGINE</label><select id="visual-engine" value={visualEngine} onChange={(event) => setVisualEngine(event.target.value as "blender" | "wan22")}><option value="blender">Blender · procedural 3D</option><option value="wan22">Wan 2.2 · AI video (local GPU)</option></select></div>
              <button className="primary" type="button" onClick={() => void startLocalAutomaticProduction()} disabled={!topic.trim() || localAutoBusy || workerStatus !== "connected" || !workerTools?.ollama?.available || (requiresStoryContinuity && !workerSupportsStoryBibles) || localRenderJob?.status === "queued" || localRenderJob?.status === "running"}>{localAutoBusy ? "Starting local production…" : "＋ Automatic Production · Local AI"} <span>→</span></button>
              <button className="primary" type="submit" disabled={busy || localAutoBusy}>{busy ? "Planning…" : "Use hosted planner (optional)"} <span>→</span></button>
            </div>
            <p className="lead">Local Automatic Production uses DDGS source discovery, Ollama, the selected visual engine, Piper and FFmpeg on your PC. Wan 2.2 requires a manually installed ComfyUI workflow. No hosted LLM, paid cloud compute or wallet credits. The optional hosted planner uses Groq Free-tier inference.</p>
          </form>
          {localRenderJob && jobs.find((item) => item.id === localRenderJob.cloudJobId) && (
            <>
              <ProductionProgressPanel
                job={jobs.find((item) => item.id === localRenderJob.cloudJobId)!}
                nowMs={progressClock}
              />
              {workerSupportsLiveEvents && workerStatus === "connected" && (
                <LiveProductionMonitor jobId={localRenderJob.id} workerUrl={workerUrl} workerToken={workerToken} />
              )}
            </>
          )}
</>}
          {activeSection === "projects" && <>
<div className="section-heading projects-heading" id="projects"><div><div className="eyebrow">YOUR WORK</div><h2>Saved productions</h2></div><span className="muted-link">{jobs.length} projects</span></div>
          <div className="project-list">
            {jobs.length === 0 && <div className="notice"><span>{loadingProjects ? "Loading your saved cloud projects…" : "No productions yet. Start a local or Free Cloud production above."}</span></div>}
            {jobs.map((job) => {
              const label = job.videoReady ? "Video ready" : statusLabel[job.status];
              const statusClass = job.status === "ready_for_render" ? "planning" : job.status === "failed" ? "failed" : "queued";
              return <article className="project" key={job.id}><div className="project-thumb"><div className="thumb-ring"></div><span>AI</span></div><div className="project-info"><b>{job.topic}</b><small>{job.format} <span>·</span> {job.duration}</small></div><div className={"job-status " + statusClass}><i></i>{label}</div><div className="project-date">{job.createdAt}</div><button className="more" type="button" onClick={() => setSelectedJobId(selectedJobId === job.id ? null : job.id)}>{selectedJobId === job.id ? "Close" : "View plan"}</button></article>;
            })}
          </div>

          {selectedJob && <section className="create-card" id="plan-preview">
            {selectedJob.productionMode === "local" && <ProductionProgressPanel job={selectedJob} nowMs={progressClock} />}
            {selectedJob.productionMode === "local" && selectedJob.id.startsWith("local:") && workerSupportsLiveEvents && workerStatus === "connected" && (
              <LiveProductionMonitor jobId={selectedJob.id.slice(6)} workerUrl={workerUrl} workerToken={workerToken} />
            )}
            <div className="eyebrow">PRODUCTION PLAN · {selectedJob.progress ?? (selectedJob.status === "ready_for_render" ? 100 : 0)}%</div>
            <h2>{selectedJob.script?.title ?? selectedJob.topic}</h2>
            {selectedJob.error && <p className="notice">{selectedJob.error}</p>}
            <div className="pipeline-step" style={{ margin: "16px 0" }}>
              <b>{selectedJob.videoReady ? "Validated MP4 generated" : "Render this plan to MP4 on your PC"}</b>
              <small>{selectedJob.productionMode === "local" ? "This production was researched and planned with local Ollama, then rendered on your PC." : "Uses the selected storyboard, scene-by-scene Piper narration, Blender scene cards and FFmpeg. A render is complete only after FFprobe validates both audio and video streams."}</small>
              {selectedJob.videoReady && videoJobId !== selectedJob.id && <button className="primary" type="button" onClick={() => void loadExistingLocalVideo()} disabled={workerStatus !== "connected"}>Open saved MP4 <span>→</span></button>}
              {selectedJob.status === "failed" && selectedJob.productionMode === "local" && <button className="primary" type="button" onClick={() => void retryFailedLocalProduction()} disabled={workerStatus !== "connected" || localAutoBusy}>Retry local production <span>→</span></button>}
              {!selectedJob.videoReady && selectedJob.status !== "failed" && <button className="primary" type="button" onClick={() => void renderSelectedJob()} disabled={workerStatus !== "connected" || selectedJob.status !== "ready_for_render" || (localRenderJob?.cloudJobId === selectedJob.id && localRenderJob.status !== "failed" && localRenderJob.status !== "completed")}>
                {localRenderJob?.cloudJobId === selectedJob.id && localRenderJob.status === "running" ? "Rendering on your PC…" : "Create MP4 on this PC"} <span>→</span>
              </button>}
              {localRenderJob?.cloudJobId === selectedJob.id && <p>Local job: {localRenderJob.stage} · {localRenderJob.progress}% · {localRenderJob.status}</p>}
              {localRenderJob?.cloudJobId === selectedJob.id && localRenderJob.error && <p className="notice">{localRenderJob.error}</p>}
              {localRenderJob?.cloudJobId === selectedJob.id && localRenderJob.status === "failed" && <p className="notice">This render failed. Fix the reported local tool issue, then retry the render.</p>}
              {videoUrl && videoJobId === selectedJob.id && <div style={{ marginTop: 16 }}>
                <video src={videoUrl} controls playsInline style={{ width: "100%", maxHeight: 560, borderRadius: 12, background: "#05080d" }} />
                <p><a href={videoUrl} download="frameforge-production.mp4">Download validated MP4</a></p>
              </div>}
            </div>
            <div>
              <h3>Research notes & sources</h3>
              <p className="lead" style={{ whiteSpace: "pre-wrap" }}>{selectedJob.researchNotes ?? "Research notes will appear here when the research stage completes."}</p>
            </div>
            <div>
              <h3>Narration script</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{selectedJob.script?.narration ?? "The narration script is not available yet."}</p>
            </div>
            {selectedJob.script?.factCheck && <div>
              <h3>Fact-check summary</h3>
              {(selectedJob.script.factCheck.verified_claims ?? []).map((claim, index) => <p key={index}><b>{claim.claim}</b>{claim.caveat ? ` — ${claim.caveat}` : ""}{claim.evidence_quote ? <small> Evidence excerpt: “{claim.evidence_quote}”</small> : null}{claim.source_urls?.length ? <small> Sources: {claim.source_urls.join(" · ")}</small> : null}</p>)}
              {(selectedJob.script.factCheck.open_questions ?? []).map((question, index) => <p key={`q-${index}`}>Open question: {question}</p>)}
            </div>}
            <div>
              <h3>Storyboard</h3>
              {(selectedJob.storyboard ?? []).map((scene) => <div className="pipeline-step" key={scene.scene}>
                <b>Scene {scene.scene} · {scene.duration_seconds}s</b>
                <p>{scene.narration}</p>
                <small>{scene.visual_description}</small>
                <small>Camera: {scene.camera} · Motion: {scene.motion} · Transition: {scene.transition}</small>
              </div>)}
              {!selectedJob.storyboard?.length && <p className="lead">Storyboard scenes are not available yet.</p>}
            </div>
            <div>
              <h3>Visual production plan</h3>
              {(selectedJob.visualPlan ?? []).map((item) => <div className="pipeline-step" key={item.scene}>
                <b>Scene {item.scene} · {item.method}</b>
                <small>Assets: {item.assets.join(", ")}</small>
                <small>Accuracy checks: {item.accuracy_checks.join(" · ")}</small>
              </div>)}
              {!selectedJob.visualPlan?.length && <p className="lead">Visual planning details are not available yet.</p>}
            </div>
          </section>}
</>}
          {activeSection === "pipeline" && <>
            <div className="pipeline" id="pipeline">
              <div><div className="eyebrow">AUTONOMOUS WORKFLOW</div><h2>Production control room</h2><p>One workspace for the plan, local tool activity, generated files, live process logs and final output.</p></div>
              <div className="pipeline-steps">
                <div className="pipeline-step"><span>01</span><b>Research</b><small>Ollama / source review</small></div><div className="pipeline-line"></div>
                <div className="pipeline-step"><span>02</span><b>Storyboard</b><small>Script & scene plan</small></div><div className="pipeline-line"></div>
                <div className="pipeline-step"><span>03</span><b>3D visuals</b><small>Blender frames</small></div><div className="pipeline-line"></div>
                <div className="pipeline-step"><span>04</span><b>Narration</b><small>Piper audio</small></div><div className="pipeline-line"></div>
                <div className="pipeline-step"><span>05</span><b>MP4 + QA</b><small>FFmpeg / FFprobe</small></div>
              </div>
            </div>
            {!selectedPipelineJob ? (
              <section className="pipeline-library" id="production-activity">
                <div className="pipeline-library-head">
                  <div><div className="eyebrow">YOUR WORKSPACE</div><h2>Production history</h2><p>Select one production to open its dedicated control room.</p></div>
                  <span className="pipeline-library-count">{pipelineJobs.length} PRODUCTIONS</span>
                </div>
                {pipelineJobs.length === 0 ? (
                  <div className="pipeline-empty"><span className="pipeline-empty-icon">⌘</span><b>No production activity yet</b><p>Start Automatic Production to see live progress, tool output and generated assets here.</p><Link href="/production/new" className="primary">Start a production →</Link></div>
                ) : (
                  <div className="pipeline-library-list">
                    {pipelineJobs.map((job) => {
                      const progress = Math.max(0, Math.min(100, job.progress ?? (job.status === "ready_for_render" ? 100 : 0)));
                      const linkedLocalJob = pipelineJobs.find((item) => item.id.startsWith("local:") && !!job.projectId && item.projectId === job.projectId);
                      const active = job.status === "queued" || job.status === "running" || linkedLocalJob?.status === "queued" || linkedLocalJob?.status === "running";
                      return <button type="button" className="pipeline-library-item" key={job.id} onClick={() => setSelectedJobId(job.id)}>
                        <span className="pipeline-library-mark">{job.id.startsWith("local:") ? "PC" : "FF"}</span>
                        <span className="pipeline-library-main"><b>{job.topic}</b><small>{job.stage ? job.stage.replace(/_/g, " ") : "Production"} · {job.createdAt}</small><span className="pipeline-library-track"><i style={{ width: progress + "%" }} /></span></span>
                        <span className={`pipeline-library-status ${active ? "is-active" : job.status === "failed" ? "is-failed" : "is-ready"}`}><i />{active ? "IN PROGRESS" : job.videoReady ? "VIDEO READY" : statusLabel[job.status].toUpperCase()}</span>
                        <span className="pipeline-library-open">Open <b>↗</b></span>
                      </button>;
                    })}
                  </div>
                )}
              </section>
            ) : (
              <section className="pipeline-detail-view" aria-label="Selected production control room">
                <div className="pipeline-detail-toolbar">
                  <button type="button" className="pipeline-back-button" onClick={() => setSelectedJobId(null)}>← All productions</button>
                  <div className="pipeline-detail-actions">
                    <span className={`pipeline-detail-state ${selectedPipelineJob.status === "failed" ? "is-failed" : selectedPipelineJob.status === "queued" || selectedPipelineJob.status === "running" ? "is-active" : "is-ready"}`}><i />{selectedPipelineJob.videoReady ? "VIDEO READY" : statusLabel[selectedPipelineJob.status].toUpperCase()}</span>
                    <button type="button" className="pipeline-detail-delete" onClick={() => void deleteProduction(selectedPipelineJob)} disabled={!!deletingJobId || selectedPipelineJob.status === "queued" || selectedPipelineJob.status === "running" || (localRenderJob?.cloudJobId === selectedPipelineJob.id && (localRenderJob.status === "queued" || localRenderJob.status === "running"))}>{deletingJobId === selectedPipelineJob.id ? "Deleting…" : "Delete production"}</button>
                  </div>
                </div>
                <div className="pipeline-detail-hero">
                  <div><div className="eyebrow">PRODUCTION CONTROL ROOM · {selectedPipelineJob.id.startsWith("local:") ? "LOCAL PC" : "CLOUD PROJECT"}</div><h2>{selectedPipelineJob.script?.title ?? selectedPipelineJob.topic}</h2><p>{selectedPipelineJob.format} <span>·</span> {selectedPipelineJob.duration} <span>·</span> Created {selectedPipelineJob.createdAt}</p></div>
                  <div className="pipeline-detail-progress"><strong>{Math.round(selectedPipelineJob.progress ?? (selectedPipelineJob.videoReady ? 100 : 0))}%</strong><span>PROGRESS</span></div>
                </div>
                {selectedPipelineJob.productionMode === "local" && <ProductionProgressPanel job={selectedPipelineJob} nowMs={progressClock} />}
                {selectedPipelineWorkerJobId && workerStatus === "connected" && workerSupportsLiveEvents ? (
                  <LiveProductionMonitor jobId={selectedPipelineWorkerJobId} workerUrl={workerUrl} workerToken={workerToken} />
                ) : selectedPipelineJob.id.startsWith("local:") ? (
                  <div className="pipeline-plan-state"><b>Connect to live production telemetry</b><p>Reconnect your PC worker to stream real Ollama, Blender, Piper, FFmpeg and FFprobe activity, process logs and generated frames.</p><Link className="secondary" href="/settings/connections">Open PC connection settings →</Link></div>
                ) : (
                  <div className="pipeline-plan-state"><b>Cloud planning record</b><p>This project has not started a PC render yet. Open its project details to start a local render and attach live telemetry.</p><Link className="secondary" href="/projects">Open project history →</Link></div>
                )}
                {selectedPipelineJob.error && <div className="pipeline-detail-error"><b>Production error</b><p>{selectedPipelineJob.error}</p></div>}
              </section>
            )}
          </>}
          {activeSection === "assets" && <LocalAssetLibrary workerUrl={workerUrl} workerToken={workerToken} connected={workerStatus === "connected"} />}
          {activeSection === "pc-tools" && <>
<section className="create-card" id="local-worker">
            <div className="section-heading"><div><div className="eyebrow">OPEN-SOURCE RENDER ENGINE</div><h2>Connect your PC</h2></div><span className="step-label">LOCAL WORKER</span></div>
            <p className="lead">Your PC performs Blender rendering, Piper narration and FFmpeg assembly. FrameForge hosting is not used for video rendering, and no paid cloud compute is required.</p>
            <div className="form-bottom" style={{ alignItems: "end", flexWrap: "wrap" }}>
              <div className="field" style={{ flex: "1 1 220px" }}>
                <label htmlFor="worker-url">WORKER URL</label>
                <input id="worker-url" value={workerUrl} onChange={(event) => setWorkerUrl(event.target.value)} style={{ width: "100%", minHeight: 42, padding: "10px 12px", borderRadius: 8 }} />
              </div>
              {!credentialSaved && <div className="field" style={{ flex: "2 1 260px" }}>
                <label htmlFor="worker-token">WORKER TOKEN · ONE-TIME PAIRING</label>
                <input id="worker-token" type="password" autoComplete="off" value={workerToken} onChange={(event) => setWorkerToken(event.target.value)} placeholder="Paste your PC token once; FrameForge will save it securely" style={{ width: "100%", minHeight: 42, padding: "10px 12px", borderRadius: 8 }} />
              </div>}
              {credentialSaved && <div className="field" style={{ flex: "2 1 260px" }}>
                <label>ACCOUNT-SAVED PC CREDENTIAL</label>
                <div className="notice">Encrypted in your account database · fingerprint {credentialFingerprint ?? "saved"}</div>
              </div>}
              <button className="primary" type="button" onClick={() => void connectLocalWorker(undefined, undefined, true)} disabled={workerStatus === "connecting"}>
                {workerStatus === "connecting" ? "Connecting…" : credentialSaved ? "Reconnect saved PC" : "Save & connect PC"} <span>→</span>
              </button>
              {credentialSaved && <button className="secondary" type="button" onClick={() => void forgetSavedWorker()} disabled={forgetBusy}>{forgetBusy ? "Removing…" : "Remove saved connection"}</button>}
              <a className="primary" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }} href="/downloads/Update-FrameForge-Worker.bat" download="Update-FrameForge-Worker.bat">
                {workerSupportsLiveEvents ? "Download worker updater" : "Download one-click worker update"} <span>↓</span>
              </a>
            </div>
            <div className="notice" style={{ marginTop: 14 }}>
              <span className={workerStatus === "connected" ? "job-status planning" : workerStatus === "error" ? "job-status failed" : "job-status queued"}>{workerStatus.toUpperCase()}</span>
              <span>{workerMessage}</span>
            </div>
            {workerStatus === "connected" && workerTools && <section aria-label="Local tool diagnostics" style={{ marginTop: 16 }}>
              <div className="section-heading" style={{ marginBottom: 10 }}>
                <div><div className="eyebrow">INDEPENDENT DIAGNOSTICS</div><h3>Test each local tool</h3></div>
              </div>
              <p className="lead" style={{ marginBottom: 12 }}>Each test runs a real, temporary operation on your PC. Test results are independent and do not start a production or change your saved files.</p>
              <div className="pipeline-steps">
                {LOCAL_TOOL_NAMES.map((tool) => {
                  const result = toolTestResults[tool];
                  const available = workerTools[tool]?.available;
                  return <article className="pipeline-step" key={tool} style={{ minWidth: 0, alignItems: "flex-start", gap: 8, padding: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                      <span aria-hidden="true">{result ? (result.success ? "✓" : "!") : (available ? "●" : "○")}</span>
                      <b style={{ textTransform: "uppercase" }}>{tool}</b>
                      <small style={{ marginLeft: "auto" }}>{result ? (result.success ? "TEST PASSED" : "TEST FAILED") : (available ? "DETECTED" : "NOT DETECTED")}</small>
                    </div>
                    <small style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{workerTools[tool]?.version ?? (available ? "Executable detected" : "Executable not found")}</small>
                    <button className="secondary" type="button" onClick={() => void testLocalTool(tool)} disabled={toolTestBusy !== null || !available} style={{ minHeight: 36, padding: "7px 10px", width: "100%" }}>
                      {toolTestBusy === tool ? "Testing…" : "Test " + tool}
                    </button>
                    {result && <div role="status" aria-live="polite" style={{ width: "100%", fontSize: 12, lineHeight: 1.5, whiteSpace: "normal", overflowWrap: "anywhere" }}>
                      <b>{result.success ? "Passed" : "Failed"} · {result.testedAt}</b>
                      {typeof result.duration_ms === "number" && <span> · {(result.duration_ms / 1000).toFixed(1)}s</span>}
                      <div>{result.detail}</div>
                    </div>}
                  </article>;
                })}
              </div>
            </section>}
            <p className="lead"><b>Easy worker updates:</b> download the updater above and double-click the .bat file on Windows. It fetches the latest worker from the production branch, checks for active jobs, backs up worker code, updates the runtime and verifies the required APIs. If a production is running, the updater refuses to interrupt it; rerun after it finishes. Your saved jobs, MP4s, cache, SQLite data, worker token, Piper voice model and GPU applications are preserved. Keep this page open; the PC worker may disconnect briefly and then reconnect. Start <code>worker/run-worker.ps1</code> on your PC and keep it running during production. Use the loopback URL for same-PC access or <code>https://frameforge-worker.targetbud.com</code> while the Cloudflare Tunnel is running. Paste <code>%USERPROFILE%\\.frameforge\\worker.token</code> only for the first pairing. After sign-in and a successful save, FrameForge encrypts the token and stores the approved worker URL with it, then reconnects automatically on future visits. Removing the saved connection deletes the account copy; it does not rotate the local token file.</p>
          </section>
</>}
          <div className="notice"><span>ⓘ</span><span>{notice}</span></div>
          <footer>FRAMEFORGE STUDIO <span>Independent project · Saved production plans · Open-source local rendering</span></footer>
        </div>
      </section>

      <nav className="mobile-nav" aria-label="Mobile workspace navigation">
        <Link className={activeSection === "overview" ? "active" : ""} href="/"><span>◫</span><small>Home</small></Link>
        <Link className={activeSection === "create" ? "active" : ""} href="/production/new"><span>＋</span><small>Create</small></Link>
        <Link className={activeSection === "projects" ? "active" : ""} href="/projects"><span>▤</span><small>Projects</small></Link>
        <Link className={activeSection === "pipeline" ? "active" : ""} href="/pipeline"><span>⌘</span><small>Pipeline</small></Link>
        <Link className={activeSection === "assets" ? "active" : ""} href="/assets"><span>▧</span><small>Assets</small></Link>
        <Link className={activeSection === "pc-tools" ? "active" : ""} href="/settings/connections"><span>⌁</span><small>PC tools</small></Link>
      </nav>
    </main>
  );
}

function mapLocalWorkerJob(job: StoredWorkerJob): Job {
  const plan = job.payload?.plan;
  const aspectRatio = job.payload?.aspect_ratio ?? "16:9";
  const status: Job["status"] = job.status === "failed"
    ? "failed"
    : job.status === "completed" ? "ready_for_render"
    : job.status === "queued" ? "queued" : "running";
  return {
    id: "local:" + job.id,
    projectId: job.payload?.source_project_id,
    topic: job.payload?.topic ?? job.title,
    format: aspectRatio + " · Local production",
    duration: job.payload?.duration_label ?? "2–3 minutes",
    status,
    createdAt: Number.isFinite(job.created) ? new Date(job.created * 1000).toLocaleString() : "Local worker",
    stage: job.stage,
    progress: job.progress,
    error: job.error,
    researchNotes: plan?.research_notes ?? job.payload?.research_notes,
    script: plan ? {
      title: plan.title,
      narration: plan.narration,
      factCheck: plan.fact_check,
    } : {
      title: job.title,
      narration: job.payload?.narration,
    },
    storyboard: plan?.storyboard ?? job.payload?.storyboard,
    visualPlan: plan?.visual_plan ?? job.payload?.visual_plan,
    videoReady: job.status === "completed" && job.video_available === true,
    productionMode: plan || job.payload?.auto_plan ? "local" : "hosted-plan",
    checkpoints: job.checkpoints ?? [],
    createdAtEpoch: job.created,
    updatedAtEpoch: job.updated,
  };
}

const CHECKPOINT_LABELS: Record<string, string> = {
  preflight: "Checking local tools",
  local_research: "Research and story planning",
  research_sources: "Finding and reviewing source excerpts",
  ollama_planning: "Writing narration and planning scenes with Ollama",
  narration_validation: "Checking narration length",
  story_bible: "Saving character and story continuity",
  script_storyboard: "Validating script and storyboard",
  scene_design: "Preparing Blender scene layouts",
  "3d_render": "Rendering scenes in Blender",
  narration: "Generating voice tracks with Piper",
  assembly: "Assembling the MP4 with FFmpeg",
  validation: "Validating the MP4 with FFprobe",
  completed: "Production complete",
};

function checkpointLabel(stage: string): string {
  if (CHECKPOINT_LABELS[stage]) return CHECKPOINT_LABELS[stage];
  const blenderScene = stage.match(/^blender_scene_(\d+)$/);
  if (blenderScene) return `Blender scene ${Number(blenderScene[1])}`;
  const narrationScene = stage.match(/^narration_scene_(\d+)$/);
  if (narrationScene) return `Narration and clip ${Number(narrationScene[1])}`;
  return stage.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function elapsedLabel(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const remainingSeconds = total % 60;
  if (minutes < 1) return `${remainingSeconds}s`;
  return `${minutes}m ${String(remainingSeconds).padStart(2, "0")}s`;
}

function ProductionProgressPanel({ job, nowMs }: { job: Job; nowMs: number }) {
  const progress = Math.max(0, Math.min(100, Math.round(job.progress ?? 0)));
  const checkpoints = [...(job.checkpoints ?? [])].sort((a, b) => (a.updated ?? 0) - (b.updated ?? 0));
  const activeCheckpoint = [...checkpoints].reverse().find((item) => item.status === "running");
  const failedCheckpoint = [...checkpoints].reverse().find((item) => item.status === "failed");
  const currentCheckpoint = job.status === "failed"
    ? failedCheckpoint ?? checkpoints[checkpoints.length - 1]
    : activeCheckpoint ?? checkpoints[checkpoints.length - 1];
  const elapsedSeconds = job.createdAtEpoch
    ? Math.max(0, nowMs / 1000 - job.createdAtEpoch)
    : null;
  const remaining = Math.max(0, 100 - progress);
  const stopped = job.status === "failed";
  const complete = job.videoReady || (job.status === "ready_for_render" && progress >= 100);
  const progressText = complete
    ? "100% complete"
    : stopped
      ? `Stopped at ${progress}%`
      : job.status === "queued"
        ? "Queued · waiting for the local worker"
        : `${progress}% complete · ${remaining}% remaining`;
  const visibleCheckpoints = checkpoints.slice(-20);

  return (
    <section className={`production-progress ${stopped ? "production-progress-failed" : complete ? "production-progress-complete" : ""}`} aria-live="polite" aria-atomic="false">
      <div className="production-progress-head">
        <div>
          <div className="eyebrow">LIVE PRODUCTION ACTIVITY</div>
          <h3>{job.status === "failed" ? "Production stopped" : complete ? "Production complete" : "What FrameForge is doing"}</h3>
        </div>
        <strong className="production-progress-percent">{progress}%</strong>
      </div>
      <div className="production-progress-track" role="progressbar" aria-label="Production progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
        <span style={{ width: progress + "%" }} />
      </div>
      <div className="production-progress-meta">
        <b>{progressText}</b>
        {elapsedSeconds !== null && <span>Elapsed {elapsedLabel(elapsedSeconds)}</span>}
      </div>
      <div className="production-current-activity">
        <span className={stopped ? "activity-indicator activity-failed" : complete ? "activity-indicator activity-complete" : "activity-indicator"} />
        <div>
          <b>{currentCheckpoint ? checkpointLabel(currentCheckpoint.stage) : checkpointLabel(job.stage ?? "queued")}</b>
          <p>{stopped
            ? (currentCheckpoint?.detail ?? job.error ?? "The worker stopped this production.")
            : (activeCheckpoint?.detail ?? (complete ? "The MP4 passed the worker's completion checks." : "Waiting for the next worker checkpoint."))}</p>
        </div>
      </div>
      {job.error && <div className="production-progress-error"><b>Failure detail</b><p>{job.error}</p></div>}
      <div className="production-activity-list">
        <div className="production-activity-title">Production steps</div>
        {visibleCheckpoints.length === 0 ? (
          <p className="production-activity-empty">The worker has accepted the job. The first checkpoint will appear as preflight begins.</p>
        ) : visibleCheckpoints.map((checkpoint) => {
          const displayStatus = stopped && checkpoint.status === "running" ? "stopped" : checkpoint.status;
          return (
            <div className="production-activity-row" key={checkpoint.stage}>
              <span className={`activity-state activity-state-${displayStatus}`}>
                {displayStatus === "complete" || displayStatus === "completed" ? "✓" : displayStatus === "failed" ? "!" : displayStatus === "stopped" ? "–" : displayStatus === "running" ? "●" : "·"}
              </span>
              <div className="production-activity-copy">
                <b>{checkpointLabel(checkpoint.stage)}</b>
                {checkpoint.detail && <small>{checkpoint.detail}</small>}
              </div>
              <span className="production-activity-status">{displayStatus}</span>
            </div>
          );
        })}
      </div>
      <p className="production-progress-foot">Updates come from saved worker checkpoints. Remaining percentage reflects pipeline progress, not a time estimate; no ETA is shown until real render timing is measured.</p>
    </section>
  );
}

type AccountUser = { id: string; name?: string; email: string };
type AccountWallet = { balance: number; lifetimeEarned: number; lifetimeSpent: number };

function AccountPanel() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refreshAccount = useCallback(async () => {
    const sessionResponse = await fetch("/api/auth/get-session", { credentials: "include", cache: "no-store" });
    const sessionData = await sessionResponse.json() as { user?: AccountUser } | null;
    if (!sessionResponse.ok) throw new Error("Could not check your FrameForge session.");
    const currentUser = sessionData?.user;
    if (!currentUser) { setUser(null); setBalance(null); return; }
    const tokenResponse = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
    const tokenData = await tokenResponse.json() as { token?: string; error?: string };
    if (!tokenResponse.ok || typeof tokenData.token !== "string" || !tokenData.token) {
      setUser(currentUser); setBalance(null);
      throw new Error(tokenData.error ?? "Could not obtain a secure cloud session token. Please sign in again.");
    }
    setUser(currentUser);
    const walletResponse = await fetch("/api/credits", { headers: { Authorization: `Bearer ${tokenData.token}` }, cache: "no-store" });
    const walletData = await walletResponse.json() as { wallet?: AccountWallet; error?: string };
    if (!walletResponse.ok || !walletData.wallet) { setBalance(null); throw new Error(walletData.error ?? "Could not load your credit wallet."); }
    setBalance(walletData.wallet.balance);
  }, []);

  useEffect(() => {
    let active = true;
    // Async session hydration mirrors the initial account state after the external auth request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshAccount().catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load your account."); });
    return () => { active = false; };
  }, [refreshAccount]);

  async function authRequest(path: string, payload: Record<string, unknown> = {}) {
    const response = await fetch(`/api/auth/${path}`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({})) as { message?: string; error?: string };
    if (!response.ok || data.error) throw new Error(data.message ?? data.error ?? "Authentication request failed. Check your details and try again.");
    return data;
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      if (awaitingVerification) {
        await authRequest("email-otp/verify-email", { email, otp });
        setAwaitingVerification(false); setOtp(""); await refreshAccount();
        window.dispatchEvent(new Event("frameforge:auth-changed")); setMessage("Email verified. Your account is ready.");
      } else if (mode === "sign-up") {
        await authRequest("sign-up/email", { email, name, password, callbackURL: window.location.origin });
        setAwaitingVerification(true);
        setMessage("A verification code was sent to your email. Enter it here to activate your account and receive 5,000 Free Cloud credits.");
      } else {
        await authRequest("sign-in/email", { email, password, callbackURL: window.location.origin });
        await refreshAccount(); window.dispatchEvent(new Event("frameforge:auth-changed")); setMessage("Signed in successfully.");
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Authentication failed. Check your details and try again."); }
    finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setError("");
    try {
      await authRequest("sign-out"); setUser(null); setBalance(null);
      window.dispatchEvent(new Event("frameforge:auth-changed")); setMessage("Signed out.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Sign-out failed."); }
    finally { setBusy(false); }
  }

  if (user) return (
    <details className="account-menu">
      <summary className="account-summary"><span className="account-avatar">{user.name?.slice(0, 1).toUpperCase() || "F"}</span><span className="account-summary-copy"><b>{balance === null ? "Wallet" : `${balance.toLocaleString()} credits`}</b><small>{user.email}</small></span><span className="account-caret">⌄</span></summary>
      <div className="account-popover"><b>{user.name || "FrameForge account"}</b><small>{user.email}</small><div className="account-balance"><span>FREE CLOUD BALANCE</span><strong>{balance === null ? "Loading…" : balance.toLocaleString()}</strong></div><button type="button" className="account-action" onClick={signOut} disabled={busy}>{busy ? "Signing out…" : "Sign out"}</button>{error && <p className="account-error">{error}</p>}{message && <p className="account-message">{message}</p>}</div>
    </details>
  );

  return (
    <details className="account-menu">
      <summary className="account-summary account-summary-guest"><span className="account-avatar">F</span><span className="account-summary-copy"><b>Sign in</b><small>Free Cloud · 5,000 credits</small></span><span className="account-caret">⌄</span></summary>
      <div className="account-popover account-form-popover">
        <div className="account-mode"><button type="button" className={mode === "sign-in" ? "selected" : ""} onClick={() => { setMode("sign-in"); setAwaitingVerification(false); setMessage(""); setError(""); }}>Sign in</button><button type="button" className={mode === "sign-up" ? "selected" : ""} onClick={() => { setMode("sign-up"); setAwaitingVerification(false); setMessage(""); setError(""); }}>Create account</button></div>
        <form className="account-form" onSubmit={submitAuth}>
          {mode === "sign-up" && !awaitingVerification && <label>Name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>}
          <label>Email<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
          {!awaitingVerification && <label>Password<input type="password" autoComplete={mode === "sign-up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} /></label>}
          {awaitingVerification && <label>Email verification code<input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} required minLength={6} maxLength={8} /></label>}
          <button className="account-action" type="submit" disabled={busy}>{busy ? "Please wait…" : awaitingVerification ? "Verify email" : mode === "sign-up" ? "Create account" : "Sign in"}</button>
        </form>
        {message && <p className="account-message">{message}</p>}{error && <p className="account-error">{error}</p>}
      </div>
    </details>
  );
}