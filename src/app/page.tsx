"use client";

import AccountPanel from "@/components/account-panel";
import { useEffect, useMemo, useState } from "react";

type Job = {
  id: string;
  topic: string;
  format: string;
  duration: string;
  status: "queued" | "running" | "ready_for_render" | "failed";
  createdAt: string;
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
};

const statusLabel: Record<Job["status"], string> = {
  queued: "Queued",
  running: "Researching",
  ready_for_render: "Planning ready",
  failed: "Failed",
};

function mapProject(project: ProductionProject): Job {
  return {
    id: project.jobId ?? project.projectId,
    topic: project.title,
    format: `${project.aspectRatio} · Free Cloud plan`,
    duration: project.duration,
    status: project.status ?? "queued",
    createdAt: new Date(project.createdAt).toLocaleDateString(),
  };
}

export default function Home() {
  const [topic, setTopic] = useState("");
  const [format, setFormat] = useState("16:9 · YouTube");
  const [duration, setDuration] = useState("3–5 minutes");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [notice, setNotice] = useState("Free Cloud creates research, fact-checks, scripts and storyboards. Final rendering remains a separate local step.");
  const [busy, setBusy] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);

  const activeCount = useMemo(() => jobs.filter((job) => job.status === "queued" || job.status === "running").length, [jobs]);

  useEffect(() => {
    let active = true;
    async function loadProjects() {
      try {
        const sessionResponse = await fetch("/api/auth/get-session", { credentials: "include", cache: "no-store" });
        if (!sessionResponse.ok) return;
        const sessionData = await sessionResponse.json() as { user?: unknown } | null;
        if (!sessionData?.user) return;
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
        if (active) setJobs((data.projects ?? []).map(mapProject));
      } catch {
        if (active) setNotice("Could not load cloud projects. Refresh the page to retry.");
      } finally {
        if (active) setLoadingProjects(false);
      }
    }
    void loadProjects();
    return () => { active = false; };
  }, []);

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
      };
      setJobs((current) => [job, ...current.filter((item) => item.id !== job.id)]);
      setTopic("");
      setNotice(data.note ?? "Research, script, storyboard and visual plan are ready. MP4 rendering is not part of this cloud planning step.");
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "Free Cloud production failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">F</div><div><strong>FRAMEFORGE</strong><span>CREATOR STUDIO</span></div></div>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          <a className="nav-item active" href="#overview"><span>◫</span> Overview</a>
          <a className="nav-item" href="#new-project"><span>＋</span> New production</a>
          <a className="nav-item" href="#projects"><span>▤</span> Projects</a>
          <a className="nav-item" href="#pipeline"><span>⌘</span> Production pipeline</a>
        </nav>
        <div className="sidebar-bottom">
          <div className="local-card"><span className="pulse"></span><div><b>Free Cloud + Local</b><small>Free hosted research · local rendering</small></div></div>
          <div className="profile"><div className="avatar">H</div><div><b>Studio owner</b><small>Personal workspace</small></div><span className="dots">•••</span></div>
        </div>
      </aside>

      <section className="main">
        <header className="topbar"><div className="crumb">Workspace <span>/</span> Overview</div><div className="top-actions"><AccountPanel /><span className="status-pill"><i></i> SYSTEM READY</span><button className="icon-button" aria-label="Notifications">♧</button></div></header>
        <div className="content" id="overview">
          <div className="hero-row"><div><div className="eyebrow">AI-POWERED PRODUCTION WORKSPACE</div><h1>Bring complex ideas<br/><em>to life in 3D.</em></h1><p className="lead">Research, verify, script and storyboard with hosted free-tier AI, then hand the plan to your local production tools.</p></div><div className="hero-art"><div className="orbit orbit-one"></div><div className="orbit orbit-two"></div><div className="core">3D</div><div className="float-tag tag-a">✦ VISUALS</div><div className="float-tag tag-b">◉ STORY</div><div className="float-tag tag-c">⌁ MOTION</div></div></div>

          <div className="stats">
            <div className="stat"><span>CLOUD PROJECTS</span><b>{jobs.length.toString().padStart(2, "0")}</b><small>{loadingProjects ? "Loading saved projects…" : "Persisted in your workspace"}</small></div>
            <div className="stat"><span>ACTIVE PLANNING</span><b>{activeCount.toString().padStart(2, "0")}</b><small>Research or planning in progress</small></div>
            <div className="stat"><span>RENDER ENGINE</span><b className="stat-word">Local worker</b><small>Blender + Piper + FFmpeg · separate step</small></div>
          </div>

          <div className="section-heading" id="new-project"><div><div className="eyebrow">FREE CLOUD PRODUCTION</div><h2>New production</h2></div><span className="step-label">01 / PRODUCTION BRIEF</span></div>
          <form className="create-card" onSubmit={createJob}>
            <label htmlFor="topic">What should we explain?</label>
            <textarea id="topic" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="e.g. Explain how a commercial aircraft generates lift, with a realistic 3D cutaway..." rows={3} required maxLength={2000} />
            <div className="form-bottom"><div className="field"><label htmlFor="format">VIDEO FORMAT</label><select id="format" value={format} onChange={(event) => setFormat(event.target.value)}><option>16:9 · YouTube</option><option>9:16 · Shorts</option><option>1:1 · Square</option></select></div><div className="field"><label htmlFor="duration">TARGET LENGTH</label><select id="duration" value={duration} onChange={(event) => setDuration(event.target.value)}><option>60–90 seconds</option><option>2–3 minutes</option><option>3–5 minutes</option><option>5–10 minutes</option></select></div><button className="primary" type="submit" disabled={busy}>{busy ? "Researching and planning…" : "＋ Start Free Cloud production"} <span>→</span></button></div>
            <p className="lead">Uses Groq Free-plan inference for research and planning. No paid fallback and no FrameForge wallet credits are deducted. The free provider's own quotas apply.</p>
          </form>

          <div className="section-heading projects-heading" id="projects"><div><div className="eyebrow">YOUR WORK</div><h2>Saved cloud projects</h2></div><span className="muted-link">{jobs.length} projects</span></div>
          <div className="project-list">
            {jobs.length === 0 && <div className="notice"><span>{loadingProjects ? "Loading your saved cloud projects…" : "No cloud projects yet. Start a Free Cloud production above."}</span></div>}
            {jobs.map((job) => {
              const label = statusLabel[job.status];
              const statusClass = job.status === "ready_for_render" ? "planning" : job.status === "failed" ? "failed" : "queued";
              return <article className="project" key={job.id}><div className="project-thumb"><div className="thumb-ring"></div><span>AI</span></div><div className="project-info"><b>{job.topic}</b><small>{job.format} <span>·</span> {job.duration}</small></div><div className={"job-status " + statusClass}><i></i>{label}</div><div className="project-date">{job.createdAt}</div></article>;
            })}
          </div>

          <div className="pipeline" id="pipeline"><div><div className="eyebrow">AUTONOMOUS WORKFLOW</div><h2>Free Cloud pipeline</h2><p>Cloud AI prepares the verified production plan. Rendering remains a local worker stage.</p></div><div className="pipeline-steps"><div className="pipeline-step"><span>01</span><b>Research</b><small>Browser search & sources</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>02</span><b>Fact-check</b><small>Claims & caveats</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>03</span><b>Script</b><small>Narration & pacing</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>04</span><b>Storyboard</b><small>Scenes & visual plan</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>05</span><b>Local render</b><small>Blender / audio / MP4</small></div></div></div>
          <div className="notice">ⓘ <span>{notice}</span></div>
          <footer>FRAMEFORGE STUDIO <span>Independent project · Free Cloud planning · Local rendering</span></footer>
        </div>
      </section>
    </main>
  );
}
