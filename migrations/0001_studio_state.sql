-- Studio workspace persistence. Existing project state is migrated from Durable Object KV
-- by StudioStateDO on the first request after the Neon-backed Worker is deployed.
CREATE SCHEMA IF NOT EXISTS frameforge;

CREATE TABLE IF NOT EXISTS frameforge.studio_state (
  workspace_id text PRIMARY KEY,
  active_project_id text NOT NULL,
  projects jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT studio_state_projects_is_array CHECK (jsonb_typeof(projects) = 'array')
);
