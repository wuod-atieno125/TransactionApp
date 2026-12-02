BEGIN;

CREATE TABLE IF NOT EXISTS emergency_campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(160) NOT NULL,
    purpose TEXT NOT NULL,
    required_amount NUMERIC(12, 2) NOT NULL CHECK (required_amount > 0),
    announced_at TIMESTAMPTZ,
    deadline TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'active', 'completed', 'closed')),
    responsible_official_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    updated_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    closed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS emergency_contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    campaign_id UUID NOT NULL REFERENCES emergency_campaigns(id) ON DELETE RESTRICT,
    member_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    required_amount_at_time NUMERIC(12, 2) NOT NULL CHECK (required_amount_at_time > 0),
    payment_method VARCHAR(10) NOT NULL
        CHECK (payment_method IN ('cash', 'mpesa')),
    mpesa_reference VARCHAR(100),
    recorded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    notes TEXT,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    corrected_at TIMESTAMPTZ,
    corrected_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    correction_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_emergency_campaign_status
    ON emergency_campaigns(status, announced_at DESC);

CREATE INDEX IF NOT EXISTS idx_emergency_contribution_campaign
    ON emergency_contributions(campaign_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_emergency_contribution_member
    ON emergency_contributions(member_user_id, recorded_at DESC);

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
        'shares_withdrawal_completed',
        'emergency_announced',
        'emergency_required_amount_changed',
        'emergency_payment_recorded',
        'emergency_status_changed',
        'emergency_contribution_corrected'
    ));

COMMIT;
