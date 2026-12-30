-- Persistent Free Cloud planning projects and jobs.
-- This migration stores only production metadata and generated planning artifacts.
-- It does not store provider credentials or charge the credit wallet.

CREATE TABLE IF NOT EXISTS frameforge.cloud_projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(title) BETWEEN 3 AND 160),
    topic text NOT NULL CHECK (length(topic) BETWEEN 3 AND 2000),
    aspect_ratio text NOT NULL CHECK (aspect_ratio IN ('16:9', '9:16', '1:1')),
    duration_label text NOT NULL CHECK (length(duration_label) BETWEEN 1 AND 40),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS frameforge.cloud_production_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES frameforge.cloud_projects(id) ON DELETE CASCADE,
    request_key text NOT NULL CHECK (length(request_key) BETWEEN 8 AND 160),
    status text NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'ready_for_render', 'failed')),
    stage text NOT NULL DEFAULT 'queued',
    progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    provider text NOT NULL DEFAULT 'groq',
    model text NOT NULL DEFAULT 'openai/gpt-oss-20b',
    research_notes text,
    script jsonb,
    storyboard jsonb,
    visual_plan jsonb,
    input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, request_key)
);

-- A conservative shared-key daily cap keeps the app below the provider's
-- documented Free-plan request ceiling. The provider remains the final quota authority.
CREATE TABLE IF NOT EXISTS frameforge.free_provider_daily_usage (
    provider text NOT NULL,
    usage_date date NOT NULL DEFAULT CURRENT_DATE,
    request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
    input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
    output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, usage_date)
);

CREATE INDEX IF NOT EXISTS cloud_projects_user_updated_idx
    ON frameforge.cloud_projects (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS cloud_jobs_user_created_idx
    ON frameforge.cloud_production_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cloud_jobs_project_created_idx
    ON frameforge.cloud_production_jobs (project_id, created_at DESC);

ALTER TABLE frameforge.cloud_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.cloud_production_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.free_provider_daily_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA frameforge FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA frameforge FROM PUBLIC;
