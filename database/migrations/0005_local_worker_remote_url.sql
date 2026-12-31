-- Persist the selected loopback or approved HTTPS-tunnel worker endpoint.
-- Existing credentials retain the safe same-PC loopback default.
ALTER TABLE frameforge.local_worker_credentials
    ADD COLUMN IF NOT EXISTS worker_url text NOT NULL
    DEFAULT 'http://127.0.0.1:8765';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'local_worker_credentials_worker_url_check'
          AND conrelid = 'frameforge.local_worker_credentials'::regclass
    ) THEN
        ALTER TABLE frameforge.local_worker_credentials
            ADD CONSTRAINT local_worker_credentials_worker_url_check
            CHECK (
                worker_url IN (
                    'http://127.0.0.1:8765',
                    'http://localhost:8765',
                    'http://[::1]:8765',
                    'https://frameforge-worker.targetbud.com'
                )
            );
    END IF;
END
$$;
