-- FrameForge Cloud account wallet foundation.
-- Application data is kept in a private schema. No Neon Data API is enabled.
CREATE SCHEMA IF NOT EXISTS frameforge;
REVOKE ALL ON SCHEMA frameforge FROM PUBLIC;

CREATE TABLE IF NOT EXISTS frameforge.credit_wallets (
    user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    balance bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
    lifetime_earned bigint NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
    lifetime_spent bigint NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS frameforge.credit_ledger (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    reservation_id uuid,
    entry_type text NOT NULL CHECK (entry_type IN ('grant', 'reserve', 'usage', 'refund', 'release', 'adjustment')),
    direction text NOT NULL CHECK (direction IN ('credit', 'debit')),
    amount bigint NOT NULL CHECK (amount > 0),
    balance_after bigint NOT NULL CHECK (balance_after >= 0),
    idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
    description text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS frameforge.usage_reservations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
    request_key text NOT NULL CHECK (length(request_key) BETWEEN 1 AND 160),
    provider text NOT NULL CHECK (length(provider) BETWEEN 1 AND 100),
    model text NOT NULL CHECK (length(model) BETWEEN 1 AND 160),
    reserved_credits bigint NOT NULL CHECK (reserved_credits > 0),
    actual_credits bigint CHECK (actual_credits IS NULL OR actual_credits >= 0),
    input_tokens bigint CHECK (input_tokens IS NULL OR input_tokens >= 0),
    output_tokens bigint CHECK (output_tokens IS NULL OR output_tokens >= 0),
    status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'released')),
    created_at timestamptz NOT NULL DEFAULT now(),
    settled_at timestamptz,
    UNIQUE (user_id, request_key)
);

ALTER TABLE frameforge.credit_ledger
    DROP CONSTRAINT IF EXISTS credit_ledger_reservation_id_fkey;
ALTER TABLE frameforge.credit_ledger
    ADD CONSTRAINT credit_ledger_reservation_id_fkey
    FOREIGN KEY (reservation_id) REFERENCES frameforge.usage_reservations(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS frameforge.model_pricing (
    provider text NOT NULL,
    model text NOT NULL,
    input_usd_per_million numeric(20, 10) NOT NULL CHECK (input_usd_per_million >= 0),
    output_usd_per_million numeric(20, 10) NOT NULL CHECK (output_usd_per_million >= 0),
    credits_per_usd integer NOT NULL DEFAULT 1000 CHECK (credits_per_usd > 0),
    currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
    source_url text NOT NULL,
    verified_at timestamptz NOT NULL,
    enabled boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, model)
);

CREATE INDEX IF NOT EXISTS credit_ledger_user_created_idx
    ON frameforge.credit_ledger (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reservations_user_created_idx
    ON frameforge.usage_reservations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS reservations_status_created_idx
    ON frameforge.usage_reservations (status, created_at);

ALTER TABLE frameforge.credit_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.usage_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE frameforge.model_pricing ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION frameforge.ensure_wallet(p_user_id uuid)
RETURNS TABLE(user_id uuid, balance bigint, lifetime_earned bigint, lifetime_spent bigint,
              created_at timestamptz, updated_at timestamptz)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, frameforge, neon_auth
AS $$
DECLARE
    v_verified boolean;
    v_grant_id uuid;
BEGIN
    SELECT u."emailVerified" INTO v_verified
    FROM neon_auth."user" AS u
    WHERE u.id = p_user_id;

    IF NOT FOUND OR NOT COALESCE(v_verified, false) THEN
        RAISE EXCEPTION 'A verified account is required to create a FrameForge wallet'
            USING ERRCODE = '42501';
    END IF;

    INSERT INTO frameforge.credit_wallets (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO frameforge.credit_ledger
        (user_id, entry_type, direction, amount, balance_after, idempotency_key, description)
    VALUES
        (p_user_id, 'grant', 'credit', 5000, 5000, 'signup:welcome-5000',
         'Initial Free Cloud account allowance')
    ON CONFLICT (user_id, idempotency_key) DO NOTHING
    RETURNING id INTO v_grant_id;

    IF v_grant_id IS NOT NULL THEN
        UPDATE frameforge.credit_wallets AS w
        SET balance = w.balance + 5000,
            lifetime_earned = w.lifetime_earned + 5000,
            updated_at = now()
        WHERE w.user_id = p_user_id;
        UPDATE frameforge.credit_ledger AS l
        SET balance_after = (SELECT w.balance FROM frameforge.credit_wallets AS w WHERE w.user_id = p_user_id)
        WHERE l.id = v_grant_id;
    END IF;

    RETURN QUERY
    SELECT w.user_id, w.balance, w.lifetime_earned, w.lifetime_spent, w.created_at, w.updated_at
    FROM frameforge.credit_wallets AS w
    WHERE w.user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION frameforge.reserve_credits(
    p_user_id uuid, p_request_key text, p_provider text, p_model text, p_reserved_credits bigint
)
RETURNS TABLE(reservation_id uuid, reserved_credits bigint, status text, balance bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, frameforge, neon_auth
AS $$
DECLARE
    v_id uuid;
    v_reserved bigint;
    v_status text;
    v_balance bigint;
BEGIN
    IF p_request_key IS NULL OR length(p_request_key) NOT BETWEEN 1 AND 160
       OR p_provider IS NULL OR length(p_provider) NOT BETWEEN 1 AND 100
       OR p_model IS NULL OR length(p_model) NOT BETWEEN 1 AND 160
       OR p_reserved_credits IS NULL OR p_reserved_credits <= 0 THEN
        RAISE EXCEPTION 'Invalid credit reservation request' USING ERRCODE = '22023';
    END IF;

    PERFORM * FROM frameforge.ensure_wallet(p_user_id);

    SELECT r.id, r.reserved_credits, r.status
    INTO v_id, v_reserved, v_status
    FROM frameforge.usage_reservations AS r
    WHERE r.user_id = p_user_id AND r.request_key = p_request_key
    FOR UPDATE;

    IF FOUND THEN
        IF v_reserved <> p_reserved_credits OR NOT EXISTS (
            SELECT 1 FROM frameforge.usage_reservations AS r
            WHERE r.id = v_id AND r.provider = p_provider AND r.model = p_model
        ) THEN
            RAISE EXCEPTION 'Idempotency key was already used with different reservation details'
                USING ERRCODE = '23505';
        END IF;
        SELECT w.balance INTO v_balance FROM frameforge.credit_wallets AS w WHERE w.user_id = p_user_id;
        RETURN QUERY SELECT v_id, v_reserved, v_status, v_balance;
        RETURN;
    END IF;

    SELECT w.balance INTO v_balance
    FROM frameforge.credit_wallets AS w
    WHERE w.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR v_balance < p_reserved_credits THEN
        RAISE EXCEPTION 'Insufficient credits' USING ERRCODE = 'P0001';
    END IF;

    UPDATE frameforge.credit_wallets AS w
    SET balance = w.balance - p_reserved_credits,
        lifetime_spent = w.lifetime_spent + p_reserved_credits,
        updated_at = now()
    WHERE w.user_id = p_user_id
    RETURNING w.balance INTO v_balance;

    INSERT INTO frameforge.usage_reservations
        (user_id, request_key, provider, model, reserved_credits)
    VALUES
        (p_user_id, p_request_key, p_provider, p_model, p_reserved_credits)
    RETURNING id INTO v_id;

    INSERT INTO frameforge.credit_ledger
        (user_id, reservation_id, entry_type, direction, amount, balance_after, idempotency_key, description)
    VALUES
        (p_user_id, v_id, 'reserve', 'debit', p_reserved_credits, v_balance,
         'reserve:' || p_request_key, 'Credits reserved for cloud model usage');

    RETURN QUERY SELECT v_id, p_reserved_credits, 'reserved'::text, v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION frameforge.settle_usage(
    p_user_id uuid, p_reservation_id uuid, p_actual_credits bigint,
    p_input_tokens bigint, p_output_tokens bigint
)
RETURNS TABLE(reservation_status text, charged_credits bigint, balance bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, frameforge, neon_auth
AS $$
DECLARE
    v_reserved bigint;
    v_actual bigint;
    v_status text;
    v_input bigint;
    v_output bigint;
    v_delta bigint;
    v_balance bigint;
BEGIN
    IF p_actual_credits IS NULL OR p_actual_credits < 0
       OR p_input_tokens IS NULL OR p_input_tokens < 0
       OR p_output_tokens IS NULL OR p_output_tokens < 0 THEN
        RAISE EXCEPTION 'Invalid usage settlement values' USING ERRCODE = '22023';
    END IF;

    SELECT r.reserved_credits, r.actual_credits, r.status, r.input_tokens, r.output_tokens
    INTO v_reserved, v_actual, v_status, v_input, v_output
    FROM frameforge.usage_reservations AS r
    WHERE r.id = p_reservation_id AND r.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Credit reservation not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_status = 'settled' THEN
        IF v_actual <> p_actual_credits OR v_input <> p_input_tokens OR v_output <> p_output_tokens THEN
            RAISE EXCEPTION 'Reservation was already settled with different usage' USING ERRCODE = '23505';
        END IF;
        SELECT w.balance INTO v_balance FROM frameforge.credit_wallets AS w WHERE w.user_id = p_user_id;
        RETURN QUERY SELECT 'settled'::text, v_actual, v_balance;
        RETURN;
    END IF;

    IF v_status <> 'reserved' THEN
        RAISE EXCEPTION 'Released reservations cannot be settled' USING ERRCODE = '55000';
    END IF;

    SELECT w.balance INTO v_balance
    FROM frameforge.credit_wallets AS w
    WHERE w.user_id = p_user_id
    FOR UPDATE;

    IF p_actual_credits < v_reserved THEN
        v_delta := v_reserved - p_actual_credits;
        UPDATE frameforge.credit_wallets AS w
        SET balance = w.balance + v_delta,
            lifetime_spent = GREATEST(0, w.lifetime_spent - v_delta),
            updated_at = now()
        WHERE w.user_id = p_user_id
        RETURNING w.balance INTO v_balance;

        INSERT INTO frameforge.credit_ledger
            (user_id, reservation_id, entry_type, direction, amount, balance_after, idempotency_key, description)
        VALUES
            (p_user_id, p_reservation_id, 'refund', 'credit', v_delta, v_balance,
             'settle-refund:' || p_reservation_id::text, 'Unused reserved credits returned after settlement');
    ELSIF p_actual_credits > v_reserved THEN
        v_delta := p_actual_credits - v_reserved;
        UPDATE frameforge.credit_wallets AS w
        SET balance = w.balance - v_delta,
            lifetime_spent = w.lifetime_spent + v_delta,
            updated_at = now()
        WHERE w.user_id = p_user_id AND w.balance >= v_delta
        RETURNING w.balance INTO v_balance;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Insufficient credits to settle usage above the reserved amount'
                USING ERRCODE = 'P0001';
        END IF;

        INSERT INTO frameforge.credit_ledger
            (user_id, reservation_id, entry_type, direction, amount, balance_after, idempotency_key, description)
        VALUES
            (p_user_id, p_reservation_id, 'usage', 'debit', v_delta, v_balance,
             'settle-overage:' || p_reservation_id::text, 'Additional credits charged for actual usage');
    END IF;

    UPDATE frameforge.usage_reservations AS r
    SET actual_credits = p_actual_credits,
        input_tokens = p_input_tokens,
        output_tokens = p_output_tokens,
        status = 'settled',
        settled_at = now()
    WHERE r.id = p_reservation_id;

    RETURN QUERY SELECT 'settled'::text, p_actual_credits, v_balance;
END;
$$;

CREATE OR REPLACE FUNCTION frameforge.release_reservation(
    p_user_id uuid, p_reservation_id uuid
)
RETURNS TABLE(reservation_status text, balance bigint)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, frameforge, neon_auth
AS $$
DECLARE
    v_reserved bigint;
    v_status text;
    v_balance bigint;
BEGIN
    SELECT r.reserved_credits, r.status
    INTO v_reserved, v_status
    FROM frameforge.usage_reservations AS r
    WHERE r.id = p_reservation_id AND r.user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Credit reservation not found' USING ERRCODE = 'P0002';
    END IF;

    IF v_status = 'settled' THEN
        RAISE EXCEPTION 'Settled reservations cannot be released' USING ERRCODE = '55000';
    END IF;

    IF v_status = 'released' THEN
        SELECT w.balance INTO v_balance FROM frameforge.credit_wallets AS w WHERE w.user_id = p_user_id;
        RETURN QUERY SELECT 'released'::text, v_balance;
        RETURN;
    END IF;

    UPDATE frameforge.credit_wallets AS w
    SET balance = w.balance + v_reserved,
        lifetime_spent = GREATEST(0, w.lifetime_spent - v_reserved),
        updated_at = now()
    WHERE w.user_id = p_user_id
    RETURNING w.balance INTO v_balance;

    UPDATE frameforge.usage_reservations AS r
    SET status = 'released', settled_at = now()
    WHERE r.id = p_reservation_id;

    INSERT INTO frameforge.credit_ledger
        (user_id, reservation_id, entry_type, direction, amount, balance_after, idempotency_key, description)
    VALUES
        (p_user_id, p_reservation_id, 'release', 'credit', v_reserved, v_balance,
         'release:' || p_reservation_id::text, 'Reserved credits returned after failed or cancelled usage');

    RETURN QUERY SELECT 'released'::text, v_balance;
END;
$$;

REVOKE ALL ON ALL TABLES IN SCHEMA frameforge FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA frameforge FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA frameforge REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
