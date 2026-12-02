BEGIN;

CREATE OR REPLACE VIEW transactions AS
SELECT * FROM welfare_transactions;

COMMIT;
