-- Per-user cloud storage connections and object metadata.
-- Object bytes remain in the user's own S3-compatible bucket; this database stores metadata only.
CREATE TABLE IF NOT EXISTS frameforge.asset_storage_connections (
    user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('r2', 's3')),
    endpoint text NOT NULL,
    bucket text NOT NULL,
    region text NOT NULL DEFAULT 'auto',
    access_key_id text NOT NULL,
    encrypted_secret text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS frameforge.assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    provider text NOT NULL CHECK (provider IN ('r2', 's3')),
    object_key text NOT NULL,
    filename text NOT NULL CHECK (length(filename) BETWEEN 1 AND 255),
    content_type text NOT NULL CHECK (length(content_type) BETWEEN 1 AND 160),
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, provider, object_key)
);

CREATE INDEX IF NOT EXISTS assets_user_created_idx
    ON frameforge.assets (user_id, created_at DESC);

ALTER TABLE frameforge.asset_storage_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON frameforge.asset_storage_connections FROM PUBLIC;
REVOKE ALL ON frameforge.assets FROM PUBLIC;
