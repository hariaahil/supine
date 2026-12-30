-- One encrypted local worker credential per FrameForge account.
-- Plaintext bearer tokens are never stored in PostgreSQL.
CREATE TABLE IF NOT EXISTS frameforge.local_worker_credentials (
    user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    device_label text NOT NULL DEFAULT 'My PC'
        CHECK (length(device_label) BETWEEN 1 AND 64),
    token_ciphertext bytea NOT NULL,
    token_iv bytea NOT NULL CHECK (octet_length(token_iv) = 12),
    token_auth_tag bytea NOT NULL CHECK (octet_length(token_auth_tag) = 16),
    token_fingerprint char(12) NOT NULL
        CHECK (token_fingerprint ~ '^[0-9a-f]{12}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz
);

ALTER TABLE frameforge.local_worker_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON frameforge.local_worker_credentials FROM PUBLIC;
