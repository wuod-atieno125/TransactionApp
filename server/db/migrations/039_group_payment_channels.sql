BEGIN;

ALTER TABLE group_payment_destination
    ADD COLUMN IF NOT EXISTS till_number VARCHAR(20)
        CHECK (till_number IS NULL OR till_number ~ '^[0-9]{5,20}$'),
    ADD COLUMN IF NOT EXISTS paybill_number VARCHAR(20)
        CHECK (paybill_number IS NULL OR paybill_number ~ '^[0-9]{5,20}$');

COMMIT;
