BEGIN;

CREATE TABLE IF NOT EXISTS daraja_payment_obligations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    fund_type VARCHAR(20) NOT NULL
        CHECK (fund_type IN ('welfare', 'shares', 'emergency', 'other')),
    fund_key VARCHAR(100) NOT NULL,
    obligation_key VARCHAR(120) NOT NULL,
    purpose VARCHAR(200) NOT NULL CHECK (length(trim(purpose)) BETWEEN 3 AND 200),
    target_amount NUMERIC(12, 2) NOT NULL CHECK (target_amount > 0),
    policy_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    collected_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (collected_amount >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'pending', 'partial', 'exception', 'paid')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (member_user_id, fund_type, fund_key, obligation_key)
);

CREATE TABLE IF NOT EXISTS daraja_stk_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    obligation_id UUID NOT NULL REFERENCES daraja_payment_obligations(id) ON DELETE RESTRICT,
    attempt INTEGER NOT NULL CHECK (attempt > 0),
    amount_requested NUMERIC(12, 2) NOT NULL CHECK (amount_requested > 0),
    phone_number VARCHAR(12) NOT NULL,
    merchant_request_id VARCHAR(100),
    checkout_request_id VARCHAR(100),
    request_status VARCHAR(20) NOT NULL DEFAULT 'initiating'
        CHECK (request_status IN ('initiating', 'pending', 'succeeded', 'failed', 'cancelled')),
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (verification_status IN ('pending', 'verified', 'failed', 'unverifiable', 'conflict')),
    allocation_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (allocation_status IN ('pending', 'ready', 'exception', 'allocated')),
    posting_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (posting_status IN ('pending', 'posted', 'not_posted')),
    actual_amount NUMERIC(12, 2) CHECK (actual_amount > 0),
    mpesa_reference VARCHAR(100),
    normalized_mpesa_reference VARCHAR(150),
    verified_phone_number VARCHAR(12),
    transaction_at TIMESTAMPTZ,
    result_code VARCHAR(30),
    result_description TEXT,
    provider_response JSONB,
    provider_call_started_at TIMESTAMPTZ,
    verification_evidence JSONB,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    verified_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    posted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (obligation_id, attempt)
);

CREATE UNIQUE INDEX IF NOT EXISTS daraja_stk_checkout_request_unique
    ON daraja_stk_requests(checkout_request_id)
    WHERE checkout_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS daraja_stk_merchant_request_unique
    ON daraja_stk_requests(merchant_request_id)
    WHERE merchant_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS daraja_stk_one_unresolved_request_per_obligation
    ON daraja_stk_requests(obligation_id)
    WHERE request_status IN ('initiating', 'pending')
       OR (request_status = 'succeeded' AND posting_status = 'pending');

CREATE TABLE IF NOT EXISTS daraja_callback_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stk_request_id UUID REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT,
    checkout_request_id VARCHAR(100),
    merchant_request_id VARCHAR(100),
    payload_hash CHAR(64) NOT NULL UNIQUE,
    payload JSONB NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'received'
        CHECK (status IN ('received', 'processed', 'duplicate', 'quarantined')),
    result_note TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS daraja_callback_events_checkout_received
    ON daraja_callback_events(checkout_request_id, received_at DESC);

CREATE TABLE IF NOT EXISTS payment_reconciliation_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stk_request_id UUID REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT,
    fund_type VARCHAR(20) NOT NULL
        CHECK (fund_type IN ('welfare', 'shares', 'emergency', 'other')),
    fund_key VARCHAR(100) NOT NULL,
    member_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
    exception_type VARCHAR(40) NOT NULL,
    normalized_mpesa_reference VARCHAR(150),
    status VARCHAR(20) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'resolved', 'dismissed')),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolution_note TEXT,
    resolved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS payment_reconciliation_open_created
    ON payment_reconciliation_exceptions(created_at DESC)
    WHERE status = 'open';

CREATE UNIQUE INDEX IF NOT EXISTS payment_reconciliation_open_request_type_unique
    ON payment_reconciliation_exceptions(stk_request_id, exception_type)
    WHERE status = 'open' AND stk_request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS mpesa_reference_registry (
    normalized_reference VARCHAR(150) PRIMARY KEY,
    raw_reference VARCHAR(150) NOT NULL,
    payment_origin VARCHAR(12) NOT NULL CHECK (payment_origin IN ('manual', 'daraja')),
    fund_type VARCHAR(20) NOT NULL
        CHECK (fund_type IN ('welfare', 'shares', 'emergency', 'other')),
    source_table VARCHAR(80) NOT NULL,
    source_id UUID NOT NULL,
    member_user_id UUID REFERENCES users(id) ON DELETE RESTRICT,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    paid_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE welfare_transactions
    ADD COLUMN IF NOT EXISTS payment_origin VARCHAR(12) NOT NULL DEFAULT 'manual'
        CHECK (payment_origin IN ('manual', 'daraja')),
    ADD COLUMN IF NOT EXISTS daraja_stk_request_id UUID
        REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT;

ALTER TABLE welfare_ledger_entries
    ADD COLUMN IF NOT EXISTS payment_origin VARCHAR(12) NOT NULL DEFAULT 'manual'
        CHECK (payment_origin IN ('manual', 'daraja')),
    ADD COLUMN IF NOT EXISTS daraja_stk_request_id UUID
        REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT;

ALTER TABLE shares_ledger_entries
    ADD COLUMN IF NOT EXISTS mpesa_reference VARCHAR(100),
    ADD COLUMN IF NOT EXISTS normalized_mpesa_reference VARCHAR(100),
    ADD COLUMN IF NOT EXISTS payment_origin VARCHAR(12) NOT NULL DEFAULT 'manual'
        CHECK (payment_origin IN ('manual', 'daraja')),
    ADD COLUMN IF NOT EXISTS daraja_stk_request_id UUID
        REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT;

ALTER TABLE emergency_contributions
    ADD COLUMN IF NOT EXISTS normalized_mpesa_reference VARCHAR(100),
    ADD COLUMN IF NOT EXISTS payment_origin VARCHAR(12) NOT NULL DEFAULT 'manual'
        CHECK (payment_origin IN ('manual', 'daraja')),
    ADD COLUMN IF NOT EXISTS daraja_stk_request_id UUID
        REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT;

ALTER TABLE fine_payments
    ADD COLUMN IF NOT EXISTS normalized_mpesa_reference VARCHAR(150),
    ADD COLUMN IF NOT EXISTS payment_origin VARCHAR(12) NOT NULL DEFAULT 'manual'
        CHECK (payment_origin IN ('manual', 'daraja')),
    ADD COLUMN IF NOT EXISTS daraja_stk_request_id UUID
        REFERENCES daraja_stk_requests(id) ON DELETE RESTRICT;

ALTER TABLE welfare_transactions
    ADD CONSTRAINT welfare_transactions_daraja_origin_check
        CHECK (payment_origin = 'manual' OR daraja_stk_request_id IS NOT NULL);

ALTER TABLE welfare_ledger_entries
    ADD CONSTRAINT welfare_ledger_daraja_origin_check
        CHECK (payment_origin = 'manual' OR daraja_stk_request_id IS NOT NULL);

ALTER TABLE shares_ledger_entries
    ADD CONSTRAINT shares_ledger_daraja_origin_check
        CHECK (payment_origin = 'manual' OR daraja_stk_request_id IS NOT NULL);

ALTER TABLE emergency_contributions
    ADD CONSTRAINT emergency_contributions_daraja_origin_check
        CHECK (payment_origin = 'manual' OR daraja_stk_request_id IS NOT NULL);

ALTER TABLE fine_payments
    ADD CONSTRAINT fine_payments_daraja_origin_check
        CHECK (payment_origin = 'manual' OR daraja_stk_request_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS welfare_transactions_daraja_request_unique
    ON welfare_transactions(daraja_stk_request_id)
    WHERE daraja_stk_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS welfare_ledger_daraja_request_unique
    ON welfare_ledger_entries(daraja_stk_request_id)
    WHERE daraja_stk_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS shares_ledger_daraja_request_unique
    ON shares_ledger_entries(daraja_stk_request_id)
    WHERE daraja_stk_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS emergency_contributions_daraja_request_unique
    ON emergency_contributions(daraja_stk_request_id)
    WHERE daraja_stk_request_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS fine_payments_daraja_request_unique
    ON fine_payments(daraja_stk_request_id)
    WHERE daraja_stk_request_id IS NOT NULL;

CREATE OR REPLACE VIEW transactions AS
SELECT id, member_user_id, entered_member_name, amount, paid_at,
       mpesa_reference, normalized_mpesa_reference, status, notes,
       created_by, updated_by, created_at, updated_at, payment_method,
       payment_origin, daraja_stk_request_id
FROM welfare_transactions;

CREATE OR REPLACE FUNCTION welfare_transactions_compat_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    inserted_id UUID;
BEGIN
    INSERT INTO welfare_transactions (
        member_user_id, entered_member_name, amount, paid_at,
        mpesa_reference, normalized_mpesa_reference, status, notes,
        created_by, updated_by, created_at, updated_at, payment_method,
        payment_origin
    )
    VALUES (
        NEW.member_user_id, NEW.entered_member_name, NEW.amount, NEW.paid_at,
        NEW.mpesa_reference, NEW.normalized_mpesa_reference, NEW.status,
        NEW.notes, NEW.created_by, NEW.updated_by,
        COALESCE(NEW.created_at, NOW()), COALESCE(NEW.updated_at, NOW()),
        NEW.payment_method, 'manual'
    )
    RETURNING id INTO inserted_id;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    NEW.id := inserted_id;
    NEW.payment_origin := 'manual';
    NEW.daraja_stk_request_id := NULL;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION welfare_transactions_compat_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    updated_id UUID;
BEGIN
    IF OLD.payment_origin = 'daraja' THEN
        RAISE EXCEPTION 'Daraja-originated payments cannot be edited through the manual transaction workflow.'
            USING ERRCODE = '23514';
    END IF;

    UPDATE welfare_transactions
    SET member_user_id = NEW.member_user_id,
        entered_member_name = NEW.entered_member_name,
        amount = NEW.amount,
        paid_at = NEW.paid_at,
        mpesa_reference = NEW.mpesa_reference,
        normalized_mpesa_reference = NEW.normalized_mpesa_reference,
        status = NEW.status,
        notes = NEW.notes,
        payment_method = NEW.payment_method,
        updated_by = NEW.updated_by,
        updated_at = NEW.updated_at
    WHERE id = OLD.id
    RETURNING id INTO updated_id;
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN NEW;
END;
$$;

UPDATE emergency_contributions
SET normalized_mpesa_reference =
    UPPER(REGEXP_REPLACE(BTRIM(mpesa_reference), '[^[:alnum:]]', '', 'g'))
WHERE mpesa_reference IS NOT NULL
  AND BTRIM(mpesa_reference) <> '';

UPDATE fine_payments
SET normalized_mpesa_reference =
    UPPER(REGEXP_REPLACE(BTRIM(payment_reference), '[^[:alnum:]]', '', 'g'))
WHERE LOWER(payment_method) = 'mpesa'
  AND payment_reference IS NOT NULL
  AND BTRIM(payment_reference) <> '';

WITH payment_refs AS (
    SELECT 'welfare'::varchar AS fund_type, 'welfare'::varchar AS fund_key,
           'welfare_transactions'::varchar AS source_table, id AS source_id,
           member_user_id, amount, paid_at AS paid_at, mpesa_reference,
           payment_origin
    FROM welfare_transactions
    WHERE mpesa_reference IS NOT NULL AND BTRIM(mpesa_reference) <> ''
    UNION ALL
    SELECT 'emergency', campaign_id::varchar, 'emergency_contributions', id,
           member_user_id, amount, recorded_at, mpesa_reference, payment_origin
    FROM emergency_contributions
    WHERE mpesa_reference IS NOT NULL AND BTRIM(mpesa_reference) <> ''
    UNION ALL
    SELECT 'other', fine_id::varchar, 'fine_payments', id,
           member_id, amount, payment_date, payment_reference, payment_origin
    FROM fine_payments
    WHERE LOWER(payment_method) = 'mpesa'
      AND payment_reference IS NOT NULL
      AND BTRIM(payment_reference) <> ''
),
normalized AS (
    SELECT UPPER(REGEXP_REPLACE(BTRIM(mpesa_reference), '[^[:alnum:]]', '', 'g'))
             AS normalized_reference,
           payment_refs.*
    FROM payment_refs
),
ranked AS (
    SELECT normalized.*,
           ROW_NUMBER() OVER (
             PARTITION BY normalized_reference
             ORDER BY paid_at, source_table, source_id
           ) AS position
    FROM normalized
    WHERE normalized_reference <> ''
)
INSERT INTO mpesa_reference_registry (
    normalized_reference, raw_reference, payment_origin, fund_type,
    source_table, source_id, member_user_id, amount, paid_at
)
SELECT normalized_reference, mpesa_reference, payment_origin, fund_type,
       source_table, source_id, member_user_id, amount, paid_at
FROM ranked
WHERE position = 1
ON CONFLICT (normalized_reference) DO NOTHING;

WITH payment_refs AS (
    SELECT 'welfare'::varchar AS fund_type, 'welfare'::varchar AS fund_key,
           'welfare_transactions'::varchar AS source_table, id AS source_id,
           member_user_id, amount, paid_at, mpesa_reference
    FROM welfare_transactions
    WHERE mpesa_reference IS NOT NULL AND BTRIM(mpesa_reference) <> ''
    UNION ALL
    SELECT 'emergency', campaign_id::varchar, 'emergency_contributions', id,
           member_user_id, amount, recorded_at, mpesa_reference
    FROM emergency_contributions
    WHERE mpesa_reference IS NOT NULL AND BTRIM(mpesa_reference) <> ''
    UNION ALL
    SELECT 'other', fine_id::varchar, 'fine_payments', id,
           member_id, amount, payment_date, payment_reference
    FROM fine_payments
    WHERE LOWER(payment_method) = 'mpesa'
      AND payment_reference IS NOT NULL
      AND BTRIM(payment_reference) <> ''
),
normalized AS (
    SELECT UPPER(REGEXP_REPLACE(BTRIM(mpesa_reference), '[^[:alnum:]]', '', 'g'))
             AS normalized_reference,
           payment_refs.*
    FROM payment_refs
),
ranked AS (
    SELECT normalized.*,
           ROW_NUMBER() OVER (
             PARTITION BY normalized_reference
             ORDER BY paid_at, source_table, source_id
           ) AS position
    FROM normalized
    WHERE normalized_reference <> ''
)
INSERT INTO payment_reconciliation_exceptions (
    fund_type, fund_key, member_user_id, exception_type,
    normalized_mpesa_reference, details
)
SELECT fund_type, fund_key, member_user_id, 'historical_duplicate_reference',
       normalized_reference,
       JSONB_BUILD_OBJECT(
           'source_table', source_table,
           'source_id', source_id,
           'amount', amount,
           'paid_at', paid_at,
           'mpesa_reference', mpesa_reference
       )
FROM ranked
WHERE position > 1;

CREATE OR REPLACE FUNCTION reserve_mpesa_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    row_data JSONB;
    payment_method TEXT;
    raw_reference TEXT;
    normalized_reference TEXT;
    member_id UUID;
    payment_amount NUMERIC(14, 2);
    payment_date TIMESTAMPTZ;
    payment_actor UUID;
    payment_origin TEXT;
    stk_request_id UUID;
    fund_key TEXT;
    registry_row mpesa_reference_registry%ROWTYPE;
    inserted_reference TEXT;
BEGIN
    row_data := TO_JSONB(NEW);
    payment_method := row_data ->> TG_ARGV[0];

    IF TG_TABLE_NAME = 'shares_ledger_entries'
       AND row_data ->> 'entry_type' <> 'deposit' THEN
        RETURN NEW;
    END IF;

    IF LOWER(COALESCE(payment_method, '')) <> 'mpesa' THEN
        RETURN NEW;
    END IF;

    raw_reference := NULLIF(BTRIM(row_data ->> TG_ARGV[1]), '');
    IF raw_reference IS NULL THEN
        RAISE EXCEPTION 'M-Pesa reference is required.'
            USING ERRCODE = '23514';
    END IF;

    normalized_reference :=
        UPPER(REGEXP_REPLACE(raw_reference, '[^[:alnum:]]', '', 'g'));
    IF normalized_reference = '' OR LENGTH(normalized_reference) > 150 THEN
        RAISE EXCEPTION 'M-Pesa reference is invalid.'
            USING ERRCODE = '23514';
    END IF;

    NEW := JSONB_POPULATE_RECORD(
        NEW, JSONB_BUILD_OBJECT(TG_ARGV[2], normalized_reference)
    );
    row_data := TO_JSONB(NEW);
    member_id := NULLIF(row_data ->> TG_ARGV[4], '')::UUID;
    payment_amount := (row_data ->> TG_ARGV[5])::NUMERIC(12, 2);
    payment_date := (row_data ->> TG_ARGV[6])::TIMESTAMPTZ;
    payment_actor := NULLIF(row_data ->> TG_ARGV[7], '')::UUID;
    payment_origin := COALESCE(row_data ->> TG_ARGV[8], 'manual');
    stk_request_id := NULLIF(row_data ->> TG_ARGV[9], '')::UUID;
    fund_key := COALESCE(row_data ->> TG_ARGV[10], TG_ARGV[3]);

    IF member_id IS NULL AND TG_ARGV[3] = 'welfare' THEN
        INSERT INTO payment_reconciliation_exceptions (
            fund_type, fund_key, exception_type, normalized_mpesa_reference, details
        )
        VALUES (
            TG_ARGV[3], fund_key, 'unmatched_till', normalized_reference,
            JSONB_BUILD_OBJECT(
                'attempted', row_data,
                'source_table', TG_TABLE_NAME
            )
        );
        RETURN NULL;
    END IF;

    INSERT INTO mpesa_reference_registry (
        normalized_reference, raw_reference, payment_origin, fund_type,
        source_table, source_id, member_user_id, amount, paid_at
    )
    VALUES (
        normalized_reference, raw_reference, payment_origin, TG_ARGV[3],
        TG_TABLE_NAME, (row_data ->> 'id')::UUID, member_id,
        payment_amount, payment_date
    )
    ON CONFLICT (normalized_reference) DO UPDATE
       SET raw_reference = EXCLUDED.raw_reference,
           payment_origin = EXCLUDED.payment_origin,
           fund_type = EXCLUDED.fund_type,
           source_table = EXCLUDED.source_table,
           source_id = EXCLUDED.source_id,
           member_user_id = EXCLUDED.member_user_id,
           amount = EXCLUDED.amount,
           paid_at = EXCLUDED.paid_at
     WHERE mpesa_reference_registry.source_table = EXCLUDED.source_table
       AND mpesa_reference_registry.source_id = EXCLUDED.source_id
    RETURNING normalized_reference INTO inserted_reference;

    IF inserted_reference IS NULL THEN
        SELECT * INTO registry_row
        FROM mpesa_reference_registry
        WHERE mpesa_reference_registry.normalized_reference =
              normalized_reference;

        INSERT INTO payment_reconciliation_exceptions (
            stk_request_id, fund_type, fund_key, member_user_id,
            exception_type, normalized_mpesa_reference, details
        )
        VALUES (
            stk_request_id, TG_ARGV[3], fund_key, member_id,
            'duplicate_mpesa_reference', normalized_reference,
            JSONB_BUILD_OBJECT(
                'attempted', row_data,
                'existing', TO_JSONB(registry_row),
                'source_table', TG_TABLE_NAME,
                'recorded_by', payment_actor
            )
        );
        RETURN NULL;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS welfare_transactions_mpesa_registry ON welfare_transactions;
CREATE TRIGGER welfare_transactions_mpesa_registry
BEFORE INSERT OR UPDATE OF payment_method, mpesa_reference, payment_origin
ON welfare_transactions
FOR EACH ROW EXECUTE FUNCTION reserve_mpesa_reference(
    'payment_method', 'mpesa_reference', 'normalized_mpesa_reference',
    'welfare', 'member_user_id', 'amount', 'paid_at', 'created_by',
    'payment_origin', 'daraja_stk_request_id', 'fund_key'
);

DROP TRIGGER IF EXISTS shares_ledger_mpesa_registry ON shares_ledger_entries;
CREATE TRIGGER shares_ledger_mpesa_registry
BEFORE INSERT OR UPDATE OF payment_method, mpesa_reference, payment_origin
ON shares_ledger_entries
FOR EACH ROW EXECUTE FUNCTION reserve_mpesa_reference(
    'payment_method', 'mpesa_reference', 'normalized_mpesa_reference',
    'shares', 'member_user_id', 'amount', 'created_at', 'recorded_by',
    'payment_origin', 'daraja_stk_request_id', 'fund_key'
);

DROP TRIGGER IF EXISTS emergency_contributions_mpesa_registry ON emergency_contributions;
CREATE TRIGGER emergency_contributions_mpesa_registry
BEFORE INSERT OR UPDATE OF payment_method, mpesa_reference, payment_origin
ON emergency_contributions
FOR EACH ROW EXECUTE FUNCTION reserve_mpesa_reference(
    'payment_method', 'mpesa_reference', 'normalized_mpesa_reference',
    'emergency', 'member_user_id', 'amount', 'recorded_at', 'recorded_by',
    'payment_origin', 'daraja_stk_request_id', 'campaign_id'
);

DROP TRIGGER IF EXISTS fine_payments_mpesa_registry ON fine_payments;
CREATE TRIGGER fine_payments_mpesa_registry
BEFORE INSERT OR UPDATE OF payment_method, payment_reference, payment_origin
ON fine_payments
FOR EACH ROW EXECUTE FUNCTION reserve_mpesa_reference(
    'payment_method', 'payment_reference', 'normalized_mpesa_reference',
    'other', 'member_id', 'amount', 'payment_date', 'recorded_by',
    'payment_origin', 'daraja_stk_request_id', 'fine_id'
);

COMMIT;
