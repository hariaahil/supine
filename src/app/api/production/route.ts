import { NextResponse } from "next/server";
import type { FrameForgeDatabaseClient } from "@/lib/neon-db.types";
import { getFrameForgePool } from "@/lib/neon-db";
import { requireNeonUser } from "@/lib/neon-jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const PROVIDER = "groq";
const MODEL = "openai/gpt-oss-20b";
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DAILY_REQUEST_CAP = 60;

type ProductionInput = {
  topic: string;
  aspectRatio: "16:9" | "9:16" | "1:1";
  duration: "60–90 seconds" | "2–3 minutes" | "3–5 minutes" | "5–10 minutes";
  requestKey: string;
  retryJobId?: string;
};

type GroqResult = {
  content: string;
  inputTokens: number;
  outputTokens: number;
  requestCount: number;
};

class ProviderError extends Error {
  constructor(message: string, readonly status: number, readonly requestCount = 1) {
    super(message);
  }
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length >= 3 && result.length <= max ? result : null;
}

function retryDelayMs(message: string): number | null {
  const match = message.match(/try again in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (!match) return null;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 18) return null;
  return Math.ceil(seconds * 1000) + 1_000;
}

function parseJsonObject(content: string): Record<string, unknown> {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The planning model did not return the required structured storyboard.");
  const value: unknown = JSON.parse(content.slice(start, end + 1));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The planning model returned an invalid production document.");
  }
  return value as Record<string, unknown>;
}

async function groqChat(
  messages: Array<{ role: "system" | "user"; content: string }>,
  search: boolean,
  maxCompletionTokens: number,
  retriesRemaining = 1,
  jsonMode = false,
): Promise<GroqResult> {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new ProviderError("Hosted Free Cloud planning is not configured. Add GROQ_API_KEY as a secret on the frameforge-studio Cloudflare Worker. Local Automatic Production does not require this key.", 503);

  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: MODEL,
      messages,
      temperature: 0.2,
      max_completion_tokens: maxCompletionTokens,
      reasoning_effort: "low",
      ...(search ? { tool_choice: "required", tools: [{ type: "browser_search" }] } : {}),
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
    }),
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });

  const data = await response.json().catch(() => ({})) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string | null } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };

  if (!response.ok) {
    const message = data.error?.message || `Groq returned HTTP ${response.status}.`;
    const retryDelay = response.status === 429 && retriesRemaining > 0 ? retryDelayMs(message) : null;
    if (retryDelay !== null) {
      await new Promise((resolve) => setTimeout(resolve, retryDelay));
      try {
        const retried = await groqChat(messages, search, maxCompletionTokens, retriesRemaining - 1, jsonMode);
        return { ...retried, requestCount: retried.requestCount + 1 };
      } catch (retryError) {
        if (retryError instanceof ProviderError) {
          throw new ProviderError(retryError.message, retryError.status, retryError.requestCount + 1);
        }
        throw retryError;
      }
    }
    throw new ProviderError(message.slice(0, 500), response.status, 1);
  }

  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ProviderError("The free provider returned an empty response.", 502, 1);
  }

  return {
    content: content.trim(),
    inputTokens: Number.isInteger(data.usage?.prompt_tokens) ? Number(data.usage?.prompt_tokens) : 0,
    outputTokens: Number.isInteger(data.usage?.completion_tokens) ? Number(data.usage?.completion_tokens) : 0,
    requestCount: 1,
  };
}

async function updateFailed(jobId: string, error: string) {
  await getFrameForgePool().query(
    `UPDATE frameforge.cloud_production_jobs
     SET status = 'failed', stage = 'failed', error = $2, updated_at = now()
     WHERE id = $1::uuid`,
    [jobId, error.slice(0, 1000)],
  );
}

export async function GET(request: Request) {
  let userId: string;
  try {
    userId = await requireNeonUser(request);
  } catch {
    return jsonError("Sign in to view your cloud productions.", 401);
  }

  try {
    const result = await getFrameForgePool().query(
      `SELECT p.id AS "projectId", p.title, p.topic, p.aspect_ratio AS "aspectRatio",
              p.duration_label AS duration, p.created_at AS "createdAt",
              j.id AS "jobId", j.status, j.stage, j.progress, j.research_notes AS "researchNotes",
              j.script, j.storyboard, j.visual_plan AS "visualPlan", j.error,
              j.input_tokens AS "inputTokens", j.output_tokens AS "outputTokens",
              j.provider, j.model, j.updated_at AS "updatedAt"
       FROM frameforge.cloud_projects p
       LEFT JOIN LATERAL (
         SELECT * FROM frameforge.cloud_production_jobs
         WHERE project_id = p.id AND user_id = p.user_id
         ORDER BY created_at DESC LIMIT 1
       ) j ON TRUE
       WHERE p.user_id = $1::uuid
       ORDER BY p.updated_at DESC
       LIMIT 50`,
      [userId],
    );
    return NextResponse.json({ projects: result.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("FrameForge Free Cloud list failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("Cloud productions are temporarily unavailable.", 503);
  }
}

export async function POST(request: Request) {
  let userId: string;
  try {
    userId = await requireNeonUser(request);
  } catch {
    return jsonError("Sign in before starting a Free Cloud production.", 401);
  }

  let input: ProductionInput;
  try {
    const body = await request.json() as Record<string, unknown>;
    const topic = cleanText(body.topic, 2000);
    const requestKey = cleanText(body.requestKey, 160);
    const retryJobId = body.retryJobId === undefined ? undefined : cleanText(body.retryJobId, 36);
    const aspectRatio = body.aspectRatio;
    const duration = body.duration;
    if (!topic || !requestKey || !/^[A-Za-z0-9_-]{8,160}$/.test(requestKey)) {
      return jsonError("Enter a topic and submit a valid production request.", 400);
    }
    if (body.retryJobId !== undefined && (!retryJobId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(retryJobId))) {
      return jsonError("The retry job identifier is invalid.", 400);
    }
    if (aspectRatio !== "16:9" && aspectRatio !== "9:16" && aspectRatio !== "1:1") {
      return jsonError("Choose a supported video format.", 400);
    }
    if (duration !== "60–90 seconds" && duration !== "2–3 minutes" && duration !== "3–5 minutes" && duration !== "5–10 minutes") {
      return jsonError("Choose a supported target length.", 400);
    }
    input = { topic, requestKey, aspectRatio, duration, ...(retryJobId ? { retryJobId } : {}) };
  } catch {
    return jsonError("The production request is invalid.", 400);
  }

  if (!process.env.GROQ_API_KEY) {
    return jsonError("Hosted Free Cloud planning is not configured. Add the GROQ_API_KEY secret to the frameforge-studio Cloudflare Worker. Local Automatic Production does not require this key.", 503);
  }

  const pool = getFrameForgePool();
  let client: FrameForgeDatabaseClient | undefined;
  let jobId = "";
  let projectId = "";
  let providerRequestsUsed = 0;
  let extraRequestsRecorded = false;
  const reservedRequests = input.retryJobId ? 1 : 2;
  let retryResearchNotes = "";

  async function trackedGroqChat(
    messages: Array<{ role: "system" | "user"; content: string }>,
    search: boolean,
    maxCompletionTokens: number,
    jsonMode = false,
  ): Promise<GroqResult> {
    try {
      const result = await groqChat(messages, search, maxCompletionTokens, 1, jsonMode);
      providerRequestsUsed += result.requestCount;
      return result;
    } catch (error) {
      if (error instanceof ProviderError) providerRequestsUsed += error.requestCount;
      throw error;
    }
  }

  async function recordProviderTokens(inputTokens: number, outputTokens: number) {
    if (inputTokens === 0 && outputTokens === 0) return;
    await pool.query(
      `UPDATE frameforge.free_provider_daily_usage
       SET input_tokens = input_tokens + $2, output_tokens = output_tokens + $3, updated_at = now()
       WHERE provider = $1 AND usage_date = CURRENT_DATE`,
      [PROVIDER, inputTokens, outputTokens],
    );
  }

  async function recordExtraProviderRequests() {
    if (extraRequestsRecorded) return;
    const extra = Math.max(0, providerRequestsUsed - reservedRequests);
    if (extra > 0) {
      await pool.query(
        `UPDATE frameforge.free_provider_daily_usage
         SET request_count = request_count + $2, updated_at = now()
         WHERE provider = $1 AND usage_date = CURRENT_DATE`,
        [PROVIDER, extra],
      );
    }
    extraRequestsRecorded = true;
  }

  try {
    client = await pool.connect();
    await client.query("BEGIN");

    const account = await client.query(
      'SELECT id FROM neon_auth."user" WHERE id = $1::uuid AND "emailVerified" = TRUE',
      [userId],
    );
    if (account.rowCount !== 1) {
      await client.query("ROLLBACK");
      return jsonError("Verify your email before starting a cloud production.", 403);
    }

    const existing = await client.query(
      `SELECT j.id AS "jobId", j.project_id AS "projectId", j.status, j.stage, j.progress
       FROM frameforge.cloud_production_jobs j
       WHERE j.user_id = $1::uuid AND j.request_key = $2`,
      [userId, input.requestKey],
    );
    if (existing.rowCount) {
      await client.query("COMMIT");
      return NextResponse.json({ job: existing.rows[0], reused: true }, { headers: { "Cache-Control": "no-store" } });
    }

    await client.query("SELECT * FROM frameforge.ensure_wallet($1::uuid)", [userId]);

    const quota = await client.query(
      `INSERT INTO frameforge.free_provider_daily_usage
         (provider, usage_date, request_count)
       VALUES ($1, CURRENT_DATE, $3)
       ON CONFLICT (provider, usage_date) DO UPDATE
         SET request_count = frameforge.free_provider_daily_usage.request_count + $3,
             updated_at = now()
         WHERE frameforge.free_provider_daily_usage.request_count + $3 <= $2
       RETURNING request_count`,
      [PROVIDER, DAILY_REQUEST_CAP, reservedRequests],
    );
    if (quota.rowCount !== 1) {
      await client.query("ROLLBACK");
      return jsonError("FrameForge has reached its conservative daily Free Cloud request cap. Try again tomorrow; no paid fallback will be used.", 429);
    }

    const title = input.topic.length > 80 ? input.topic.slice(0, 77).trimEnd() + "..." : input.topic;
    if (input.retryJobId) {
      const retry = await client.query(
        `SELECT j.id, j.project_id, j.research_notes
         FROM frameforge.cloud_production_jobs j
         JOIN frameforge.cloud_projects p ON p.id = j.project_id AND p.user_id = j.user_id
         WHERE j.id = $1::uuid AND j.user_id = $2::uuid
           AND j.status = 'failed' AND j.research_notes IS NOT NULL
           AND p.topic = $3 AND p.aspect_ratio = $4 AND p.duration_label = $5
         FOR UPDATE OF j`,
        [input.retryJobId, userId, input.topic, input.aspectRatio, input.duration],
      );
      if (retry.rowCount !== 1) {
        await client.query("ROLLBACK");
        return jsonError("This failed job has no saved research to resume, or it does not belong to this account.", 404);
      }
      jobId = String(retry.rows[0].id);
      projectId = String(retry.rows[0].project_id);
      retryResearchNotes = String(retry.rows[0].research_notes);
      await client.query(
        `UPDATE frameforge.cloud_production_jobs
         SET status = 'running', stage = 'script_storyboard', progress = 55,
             error = NULL, updated_at = now()
         WHERE id = $1::uuid AND user_id = $2::uuid`,
        [jobId, userId],
      );
    } else {
      const project = await client.query(
        `INSERT INTO frameforge.cloud_projects
           (user_id, title, topic, aspect_ratio, duration_label)
         VALUES ($1::uuid, $2, $3, $4, $5)
         RETURNING id`,
        [userId, title, input.topic, input.aspectRatio, input.duration],
      );
      projectId = String(project.rows[0].id);

      const job = await client.query(
        `INSERT INTO frameforge.cloud_production_jobs
           (user_id, project_id, request_key, status, stage, progress, provider, model)
         VALUES ($1::uuid, $2::uuid, $3, 'running', 'research', 10, $4, $5)
         RETURNING id`,
        [userId, projectId, input.requestKey, PROVIDER, MODEL],
      );
      jobId = String(job.rows[0].id);
    }

    await client.query("COMMIT");
    client.release();
    client = undefined;

    const research: GroqResult = retryResearchNotes
      ? { content: retryResearchNotes, inputTokens: 0, outputTokens: 0, requestCount: 0 }
      : await trackedGroqChat([
          {
            role: "system",
            content: "You are FrameForge's research and fact-checking agent. Use browser search. Prefer primary sources, official technical documentation, standards bodies, universities and peer-reviewed research. Separate verified facts from estimates and disputed claims. Include source titles and direct URLs in the notes. Never invent citations, dates, measurements or source links. If evidence is insufficient, say so.",
          },
          {
            role: "user",
            content: `Research this educational/engineering video topic for a ${input.duration} ${input.aspectRatio} production: ${input.topic}. Return concise, source-linked research notes with: core explanation, 5-10 verifiable claims, the evidence and source URL for each claim, important caveats, common misconceptions, and concepts that need careful visual treatment. Use current sources where relevant.`,
          },
        ], true, 1700);

    if (!retryResearchNotes) {
      await pool.query(
        `UPDATE frameforge.cloud_production_jobs
         SET stage = 'script_storyboard', progress = 55, research_notes = $2, updated_at = now()
         WHERE id = $1::uuid AND user_id = $3::uuid`,
        [jobId, research.content, userId],
      );
      await recordProviderTokens(research.inputTokens, research.outputTokens);
    }

    const planningTokenBudget: Record<ProductionInput["duration"], number> = {
      "60–90 seconds": 2400,
      "2–3 minutes": 2600,
      "3–5 minutes": 2800,
      "5–10 minutes": 3000,
    };
    const planning = await trackedGroqChat([
      {
        role: "system",
        content: "You are FrameForge's scriptwriter, storyboard director and visual planner. Treat the supplied research notes as the only factual basis. Do not add unsupported facts. Return one complete, syntactically valid JSON object only: no markdown fences, no preamble. Required keys: title, narration, fact_check, storyboard, visual_plan. fact_check must contain verified_claims (3-4 concise objects with claim, source_urls, caveat) and open_questions (array). Each storyboard item must contain scene, duration_seconds, narration, visual_description, camera, motion, transition. Each visual_plan item must contain scene, method, assets (array), accuracy_checks (array). For a 60–90 second video create exactly 3 concise scenes and 3-4 fact-check claims. For longer videos scale scene count modestly to the duration. Keep the full JSON compact; use one concise sentence per scene field. Preserve source URLs found in the notes. Match the requested aspect ratio. Prioritize accurate airflow/force explanations; distinguish evidence from assumptions. Label scenes needing real simulation instead of implying a decorative model proves accuracy. Close every array and object before ending.",
      },
      {
        role: "user",
        content: `Topic: ${input.topic}\nTarget duration: ${input.duration}\nAspect ratio: ${input.aspectRatio}\n\nResearch notes and source evidence:\n${research.content}\n\nCreate the narration script, scene-by-scene storyboard, fact-check summary and visual production plan. Preserve source URLs from the research notes. Mark unsupported or uncertain points explicitly.`,
      },
    ], false, planningTokenBudget[input.duration], true);

    await recordProviderTokens(planning.inputTokens, planning.outputTokens);
    await recordExtraProviderRequests();

    const document = parseJsonObject(planning.content);
    const narration = cleanText(document.narration, 20_000);
    const storyboard = document.storyboard;
    const visualPlan = document.visual_plan;
    const factCheck = document.fact_check;
    if (!narration || !Array.isArray(storyboard) || storyboard.length < 1 || storyboard.length > 30 ||
        !Array.isArray(visualPlan) || visualPlan.length < 1 || visualPlan.length > 30 ||
        !factCheck || typeof factCheck !== "object") {
      throw new Error("The planning response did not include a complete script, storyboard and visual plan.");
    }

    const usageInput = research.inputTokens + planning.inputTokens;
    const usageOutput = research.outputTokens + planning.outputTokens;

    const saved = await pool.query(
      `UPDATE frameforge.cloud_production_jobs
       SET status = 'ready_for_render', stage = 'planning_complete', progress = 100,
           script = $2::jsonb, storyboard = $3::jsonb, visual_plan = $4::jsonb,
           input_tokens = $5, output_tokens = $6, updated_at = now(), error = NULL
       WHERE id = $1::uuid AND user_id = $7::uuid
       RETURNING id, project_id AS "projectId", status, stage, progress, provider, model,
                 research_notes AS "researchNotes", script, storyboard,
                 visual_plan AS "visualPlan", input_tokens AS "inputTokens",
                 output_tokens AS "outputTokens", updated_at AS "updatedAt"`,
      [jobId, JSON.stringify({ title: cleanText(document.title, 160) ?? title, narration, factCheck }),
        JSON.stringify(storyboard), JSON.stringify(visualPlan), usageInput, usageOutput, userId],
    );

    await pool.query(
      `UPDATE frameforge.cloud_projects SET updated_at = now() WHERE id = $1::uuid AND user_id = $2::uuid`,
      [projectId, userId],
    );

    return NextResponse.json(
      { projectId, job: saved.rows[0], renderStatus: "not_started", note: "Cloud research and planning are ready. MP4 rendering still requires the separate local Blender, Piper and FFmpeg worker." },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (client) {
      try { await client.query("ROLLBACK"); } catch { /* Preserve original error. */ }
    }
    try { await recordExtraProviderRequests(); } catch { /* Preserve the original provider or production error. */ }
    const message = error instanceof Error ? error.message : "Unknown Free Cloud production error.";
    if (jobId) {
      try { await updateFailed(jobId, message); } catch { /* Preserve original error. */ }
    }
    console.error("FrameForge Free Cloud production failed:", message);
    if (error instanceof ProviderError) {
      const status = error.status === 429 ? 429 : error.status === 503 ? 503 : 502;
      return jsonError(status === 429
        ? "The free provider quota is temporarily exhausted. Wait for its reset; paid fallback is disabled."
        : status === 503 ? message : "The free research provider failed. Your project and failure details were preserved; no paid fallback was used.", status);
    }
    return jsonError(jobId
      ? "The production plan could not be completed. The failed job was saved for review."
      : "The cloud production could not be started. Please try again.", 502);
  } finally {
    client?.release();
  }
}

export async function DELETE(request: Request) {
  let userId: string;
  try {
    userId = await requireNeonUser(request);
  } catch {
    return jsonError("Sign in to delete a production.", 401);
  }

  const projectId = new URL(request.url).searchParams.get("projectId")?.trim() ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) {
    return jsonError("A valid project identifier is required.", 400);
  }

  try {
    const result = await getFrameForgePool().query(
      `WITH owned_project AS MATERIALIZED (
         SELECT id FROM frameforge.cloud_projects
         WHERE id = $1::uuid AND user_id = $2::uuid
       ),
       active_jobs AS MATERIALIZED (
         SELECT id FROM frameforge.cloud_production_jobs
         WHERE project_id = (SELECT id FROM owned_project)
           AND user_id = $2::uuid AND status IN ('queued', 'running')
       ),
       deleted_jobs AS (
         DELETE FROM frameforge.cloud_production_jobs
         WHERE project_id = (SELECT id FROM owned_project)
           AND user_id = $2::uuid
           AND NOT EXISTS (SELECT 1 FROM active_jobs)
         RETURNING id
       ),
       deleted_project AS (
         DELETE FROM frameforge.cloud_projects
         WHERE id = (SELECT id FROM owned_project)
           AND user_id = $2::uuid
           AND NOT EXISTS (SELECT 1 FROM active_jobs)
           AND (SELECT count(*) FROM deleted_jobs) >= 0
         RETURNING id
       )
       SELECT (SELECT count(*)::int FROM deleted_jobs) AS "deletedJobs",
              (SELECT count(*)::int FROM deleted_project) AS "deletedProjects",
              EXISTS (SELECT 1 FROM active_jobs) AS "hasActiveJob"`,
      [projectId, userId],
    );

    const row = result.rows[0] as { deletedJobs: number; deletedProjects: number; hasActiveJob: boolean } | undefined;
    if (row?.hasActiveJob) return jsonError("This production is still running. Wait for it to finish before deleting it.", 409);
    if (!row?.deletedProjects) return jsonError("Production not found.", 404);
    return NextResponse.json({
      ok: true,
      projectId,
      deletedJobs: row.deletedJobs,
      deletedProjects: row.deletedProjects,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("FrameForge production deletion failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("The production could not be deleted. No files on your PC were changed.", 503);
  }
}
