BEGIN;

ALTER TABLE shares_ledger_entries
    ADD COLUMN IF NOT EXISTS payment_method VARCHAR(10)
        CHECK (payment_method IN ('cash', 'mpesa'));

COMMIT;
