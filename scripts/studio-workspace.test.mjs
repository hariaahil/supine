import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const dashboard = read("../src/components/studio-dashboard.tsx");

const routes = [
  ["../src/app/page.tsx", "overview", "/"],
  ["../src/app/production/new/page.tsx", "create", "/production/new"],
  ["../src/app/projects/page.tsx", "projects", "/projects"],
  ["../src/app/pipeline/page.tsx", "pipeline", "/pipeline"],
  ["../src/app/settings/connections/page.tsx", "pc-tools", "/settings/connections"],
];

test("each workspace category has a dedicated route entry point", () => {
  for (const [file, section, route] of routes) {
    const page = read(file);
    assert.match(page, new RegExp(`StudioDashboard section="${section}"`), file);
    if (route !== "/") assert.ok(page.includes("StudioDashboard"), file);
  }
});

test("sidebar and mobile navigation use real routes instead of in-page hash tabs", () => {
  for (const route of ["/", "/production/new", "/projects", "/pipeline", "/settings/connections"]) {
    assert.ok(dashboard.includes(`href="${route}"`), `missing navigation route ${route}`);
  }
  assert.doesNotMatch(dashboard, /href="#(?:overview|create|projects|pipeline|pc-tools)"/);
  assert.doesNotMatch(dashboard, /setActiveSection|sectionFromHash|addEventListener\("hashchange"/);
  assert.match(dashboard, /nav-group-label">PRODUCTION/);
  assert.match(dashboard, /nav-group-label">SYSTEM/);
});

test("each route renders only its requested workspace category", () => {
  for (const section of ["overview", "create", "projects", "pipeline", "pc-tools"]) {
    assert.match(dashboard, new RegExp(`activeSection === "${section}" && <>`));
  }
});

test("account menu uses same-origin auth endpoints without a lazy Neon client chunk", () => {
  assert.match(dashboard, /function AccountPanel\(\)/);
  assert.match(dashboard, /\/api\/auth\/get-session/);
  assert.match(dashboard, /authRequest\("sign-in\/email"/);
  assert.doesNotMatch(dashboard, /@neon\/auth\/next|import\(["']@neon\/auth/);
});

test("auth changes reload persisted projects and the saved PC pairing", () => {
  assert.match(dashboard, /frameforge:auth-changed/);
  assert.match(dashboard, /window\.addEventListener\("frameforge:auth-changed"/);
  assert.match(dashboard, /local-worker\/credential/);
  assert.match(dashboard, /Saved PC reconnected/);
});

test("the production and local render flows remain wired", () => {
  for (const required of [
    "startLocalAutomaticProduction",
    "retryFailedLocalProduction",
    "renderSelectedJob",
    "loadExistingLocalVideo",
    "createJob",
    "connectLocalWorker",
    "forgetSavedWorker",
  ]) assert.ok(dashboard.includes(required), `missing workflow function ${required}`);
});


test("opening a production switches from the history list to a focused control room", () => {
  assert.match(dashboard, /const selectedPipelineJob = pipelineJobs\.find\(\(job\) => job\.id === selectedJobId\) \?\? null/);
  assert.match(dashboard, /!selectedPipelineJob \?\s*\(/);
  assert.match(dashboard, /selectedPipelineJob &&/);
  assert.match(dashboard, /All productions/);
  assert.match(dashboard, /Delete production/);
});

test("live production monitor separates process logs, activity and generated assets", () => {
  const monitor = read("../src/components/live-production-monitor.tsx");
  assert.match(monitor, /activeView === "logs"/);
  assert.match(monitor, /activeView === "activity"/);
  assert.match(monitor, /activeView === "assets"/);
  assert.match(monitor, /Live terminal/);
  assert.match(monitor, /Ollama, Blender, Piper, FFmpeg and FFprobe/);
  assert.match(monitor, /AUTO · 1\.8S/);
});
