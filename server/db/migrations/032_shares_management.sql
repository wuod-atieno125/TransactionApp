BEGIN;

CREATE TABLE IF NOT EXISTS shares_withdrawal_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    requested_amount NUMERIC(12, 2) NOT NULL CHECK (requested_amount > 0),
    reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 1000),
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'completed')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_at TIMESTAMPTZ,
    decision_note TEXT,
    completed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    completed_at TIMESTAMPTZ,
    actual_withdrawal_date DATE,
    withdrawal_reference VARCHAR(100),
    CONSTRAINT shares_withdrawal_review_consistency CHECK (
        (status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR
        (status IN ('approved', 'rejected', 'completed')
         AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    ),
    CONSTRAINT shares_withdrawal_completion_consistency CHECK (
        (status IN ('pending', 'approved', 'rejected')
         AND completed_by IS NULL AND completed_at IS NULL
         AND actual_withdrawal_date IS NULL AND withdrawal_reference IS NULL)
        OR
        (status = 'completed' AND completed_by IS NOT NULL AND completed_at IS NOT NULL
         AND actual_withdrawal_date IS NOT NULL AND withdrawal_reference IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS shares_ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    entry_type VARCHAR(20) NOT NULL CHECK (entry_type IN ('deposit', 'withdrawal')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    balance_before NUMERIC(12, 2) NOT NULL CHECK (balance_before >= 0),
    balance_after NUMERIC(12, 2) NOT NULL CHECK (balance_after >= 0),
    reference VARCHAR(100) NOT NULL UNIQUE,
    withdrawal_request_id UUID UNIQUE
        REFERENCES shares_withdrawal_requests(id) ON DELETE RESTRICT,
    recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT shares_ledger_entry_scope CHECK (
        (entry_type = 'deposit' AND withdrawal_request_id IS NULL)
        OR
        (entry_type = 'withdrawal' AND withdrawal_request_id IS NOT NULL)
    ),
    CONSTRAINT shares_ledger_balance_direction CHECK (
        (entry_type = 'deposit' AND balance_after = balance_before + amount)
        OR
        (entry_type = 'withdrawal' AND balance_after = balance_before - amount)
    )
);

CREATE INDEX IF NOT EXISTS idx_shares_ledger_member_created
    ON shares_ledger_entries (member_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shares_withdrawal_member_status
    ON shares_withdrawal_requests (member_user_id, status, requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_shares_withdrawal_status_created
    ON shares_withdrawal_requests (status, requested_at DESC);

ALTER TABLE notifications
    DROP CONSTRAINT IF EXISTS notifications_event_type_check;

ALTER TABLE notifications
    ADD CONSTRAINT notifications_event_type_check
    CHECK (event_type IN (
        'transaction_created',
        'transaction_updated',
        'pending_approval',
        'member_deletion_requested',
        'member_deletion_approved',
        'member_deletion_rejected',
        'transaction_reversal_requested',
        'app_update_announcement',
        'official_role_removal_request',
        'user_role_changed',
        'audit_logs_cleared',
        'welfare_contribution_recorded',
        'welfare_requirement_changed',
        'welfare_withdrawal_requested',
        'welfare_withdrawal_decided',
        'welfare_withdrawal_executed',
        'fine_issued',
        'fine_payment_recorded',
        'fine_withdrawal_pending',
        'fine_withdrawal_approved',
        'fine_withdrawal_rejected',
        'fine_withdrawal_completed',
        'shares_deposit_recorded',
        'shares_balance_changed',
        'shares_withdrawal_requested',
        'shares_withdrawal_decided',
        'shares_withdrawal_completed'
    ));

COMMIT;
