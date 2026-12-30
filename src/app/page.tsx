"use client";

import AccountPanel from "@/components/account-panel";

import { useMemo, useState } from "react";

type Job = { id: string; topic: string; format: string; duration: string; status: "Queued" | "Planning"; createdAt: string };

const initialJobs: Job[] = [
  { id: "VF-024", topic: "How a jet engine works", format: "16:9 · 3D Explainer", duration: "3–5 min", status: "Planning", createdAt: "Today" },
  { id: "VF-023", topic: "Inside a hydraulic excavator", format: "16:9 · 3D Explainer", duration: "2–3 min", status: "Queued", createdAt: "Yesterday" }
];

export default function Home() {
  const [topic, setTopic] = useState("");
  const [format, setFormat] = useState("16:9 · YouTube");
  const [duration, setDuration] = useState("3–5 minutes");
  const [jobs, setJobs] = useState<Job[]>(initialJobs);
  const [notice, setNotice] = useState("Production workspace ready. Connect local generation tools to render videos.");

  const completed = useMemo(() => jobs.filter(j => j.status === "Planning").length, [jobs]);

  function createJob(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim()) return;
    const job: Job = {
      id: "VF-" + String(25 + jobs.length).padStart(3, "0"),
      topic: topic.trim(),
      format: format + " · 3D Explainer",
      duration,
      status: "Queued",
      createdAt: "Just now"
    };
    setJobs(current => [job, ...current]);
    setTopic("");
    setNotice("Production brief created and added to the local queue. Rendering is not connected yet.");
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
          <div className="local-card"><span className="pulse"></span><div><b>Local-first setup</b><small>Open-source tools preferred</small></div></div>
          <div className="profile"><div className="avatar">H</div><div><b>Studio owner</b><small>Personal workspace</small></div><span className="dots">•••</span></div>
        </div>
      </aside>

      <section className="main">
        <header className="topbar"><div className="crumb">Workspace <span>/</span> Overview</div><div className="top-actions"><AccountPanel /><span className="status-pill"><i></i> SYSTEM READY</span><button className="icon-button" aria-label="Notifications">♧</button></div></header>
        <div className="content" id="overview">
          <div className="hero-row"><div><div className="eyebrow">AI-POWERED PRODUCTION WORKSPACE</div><h1>Bring complex ideas<br/><em>to life in 3D.</em></h1><p className="lead">From engineering research to a cinematic, narrated explainer — one production brief at a time.</p></div><div className="hero-art"><div className="orbit orbit-one"></div><div className="orbit orbit-two"></div><div className="core">3D</div><div className="float-tag tag-a">✦ VISUALS</div><div className="float-tag tag-b">◉ STORY</div><div className="float-tag tag-c">⌁ MOTION</div></div></div>

          <div className="stats">
            <div className="stat"><span>ACTIVE PROJECTS</span><b>{jobs.length.toString().padStart(2, "0")}</b><small>In your workspace</small></div>
            <div className="stat"><span>IN PRODUCTION</span><b>{completed.toString().padStart(2, "0")}</b><small>Planning stage</small></div>
            <div className="stat"><span>RENDER ENGINE</span><b className="stat-word">Not connected</b><small>Blender + FFmpeg adapter</small></div>
          </div>

          <div className="section-heading" id="new-project"><div><div className="eyebrow">START CREATING</div><h2>New production</h2></div><span className="step-label">01 / PRODUCTION BRIEF</span></div>
          <form className="create-card" onSubmit={createJob}>
            <label htmlFor="topic">What should we explain?</label>
            <textarea id="topic" value={topic} onChange={e => setTopic(e.target.value)} placeholder="e.g. Explain how a commercial aircraft generates lift, with a realistic 3D cutaway..." rows={3} required />
            <div className="form-bottom"><div className="field"><label htmlFor="format">VIDEO FORMAT</label><select id="format" value={format} onChange={e => setFormat(e.target.value)}><option>16:9 · YouTube</option><option>9:16 · Shorts</option><option>1:1 · Square</option></select></div><div className="field"><label htmlFor="duration">TARGET LENGTH</label><select id="duration" value={duration} onChange={e => setDuration(e.target.value)}><option>60–90 seconds</option><option>2–3 minutes</option><option>3–5 minutes</option><option>5–10 minutes</option></select></div><button className="primary" type="submit">＋ Create production brief <span>→</span></button></div>
          </form>

          <div className="section-heading projects-heading" id="projects"><div><div className="eyebrow">YOUR WORK</div><h2>Recent projects</h2></div><span className="muted-link">All projects ↗</span></div>
          <div className="project-list">{jobs.map(job => <article className="project" key={job.id}><div className="project-thumb"><div className="thumb-ring"></div><span>3D</span></div><div className="project-info"><b>{job.topic}</b><small>{job.format} <span>·</span> {job.duration}</small></div><div className={"job-status " + job.status.toLowerCase()}><i></i>{job.status}</div><div className="project-date">{job.createdAt}</div><button className="more" aria-label={"More options for " + job.topic}>•••</button></article>)}</div>

          <div className="pipeline" id="pipeline"><div><div className="eyebrow">AUTONOMOUS WORKFLOW</div><h2>Production pipeline</h2><p>Each stage will be handled by a dedicated tool adapter.</p></div><div className="pipeline-steps"><div className="pipeline-step"><span>01</span><b>Research</b><small>Sources & facts</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>02</span><b>Storyboard</b><small>Script & scenes</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>03</span><b>3D scenes</b><small>Blender / assets</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>04</span><b>Voice & edit</b><small>TTS / FFmpeg</small></div><div className="pipeline-line"></div><div className="pipeline-step"><span>05</span><b>Render</b><small>MP4 output</small></div></div></div>
          <div className="notice">ⓘ <span>{notice}</span></div>
          <footer>FRAMEFORGE STUDIO <span>Independent project · Local-first by design</span></footer>
        </div>
      </section>
    </main>
  );
}
