BEGIN;

CREATE TABLE IF NOT EXISTS shares_withdrawal_reasons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    label VARCHAR(160) NOT NULL
        CHECK (length(trim(label)) BETWEEN 3 AND 160),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS shares_withdrawal_reasons_active_label_unique
    ON shares_withdrawal_reasons (LOWER(TRIM(label)))
    WHERE is_active;

ALTER TABLE shares_withdrawal_requests
    ADD COLUMN IF NOT EXISTS reason_option_id UUID
        REFERENCES shares_withdrawal_reasons(id) ON DELETE RESTRICT;

ALTER TABLE shares_withdrawal_requests
    ADD COLUMN IF NOT EXISTS reason_type VARCHAR(10) NOT NULL DEFAULT 'other'
        CHECK (reason_type IN ('listed', 'other'));

ALTER TABLE shares_withdrawal_requests
    ADD CONSTRAINT shares_withdrawal_reason_consistency CHECK (
        (reason_type = 'listed' AND reason_option_id IS NOT NULL)
        OR
        (reason_type = 'other' AND reason_option_id IS NULL)
    );

CREATE INDEX IF NOT EXISTS idx_shares_withdrawal_reason_option
    ON shares_withdrawal_requests (reason_option_id);

COMMIT;
