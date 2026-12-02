BEGIN;

ALTER TABLE welfare_transactions
    ADD COLUMN IF NOT EXISTS payment_method VARCHAR(10);

ALTER TABLE welfare_transactions
    DROP CONSTRAINT IF EXISTS welfare_transactions_payment_method_check;

ALTER TABLE welfare_transactions
    ADD CONSTRAINT welfare_transactions_payment_method_check
        CHECK (payment_method IS NULL OR payment_method IN ('cash', 'mpesa'));

ALTER TABLE welfare_ledger_entries
    ADD COLUMN IF NOT EXISTS payment_method VARCHAR(10);

ALTER TABLE welfare_ledger_entries
    DROP CONSTRAINT IF EXISTS welfare_ledger_entries_payment_method_check;

ALTER TABLE welfare_ledger_entries
    ADD CONSTRAINT welfare_ledger_entries_payment_method_check
        CHECK (payment_method IS NULL OR payment_method IN ('cash', 'mpesa'));

CREATE OR REPLACE FUNCTION welfare_transactions_compat_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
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
        created_by = NEW.created_by,
        updated_by = NEW.updated_by,
        created_at = NEW.created_at,
        updated_at = NEW.updated_at
    WHERE id = OLD.id;
    RETURN NEW;
END;
$$;

COMMIT;
