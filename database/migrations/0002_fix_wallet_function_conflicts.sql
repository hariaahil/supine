-- Fix PL/pgSQL name collisions in the wallet bootstrap function.
-- Its RETURNS TABLE output includes user_id, so ON CONFLICT target column
-- lists must use explicit constraint names to avoid output-variable ambiguity.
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
    ON CONFLICT ON CONSTRAINT credit_wallets_pkey DO NOTHING;

    INSERT INTO frameforge.credit_ledger
        (user_id, entry_type, direction, amount, balance_after, idempotency_key, description)
    VALUES
        (p_user_id, 'grant', 'credit', 5000, 5000, 'signup:welcome-5000',
         'Initial Free Cloud account allowance')
    ON CONFLICT ON CONSTRAINT credit_ledger_user_id_idempotency_key_key DO NOTHING
    RETURNING id INTO v_grant_id;

    IF v_grant_id IS NOT NULL THEN
        UPDATE frameforge.credit_wallets AS w
        SET balance = w.balance + 5000,
            lifetime_earned = w.lifetime_earned + 5000,
            updated_at = now()
        WHERE w.user_id = p_user_id;

        UPDATE frameforge.credit_ledger AS l
        SET balance_after = (
            SELECT w.balance
            FROM frameforge.credit_wallets AS w
            WHERE w.user_id = p_user_id
        )
        WHERE l.id = v_grant_id;
    END IF;

    RETURN QUERY
    SELECT w.user_id, w.balance, w.lifetime_earned, w.lifetime_spent, w.created_at, w.updated_at
    FROM frameforge.credit_wallets AS w
    WHERE w.user_id = p_user_id;
END;
$$;
