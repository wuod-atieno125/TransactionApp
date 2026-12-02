

# PATUMAS Database Inventory

## 1. Purpose

This document records the existing PostgreSQL structure before modularisation.

## 2. Known Database Information

- Database: PostgreSQL
- Migration directory: `server/db/migrations/`
- Database access is managed by the backend.

## 3. Areas to Inspect

The database review must identify existing tables and relationships for:

- Users and roles
- Member records
- Transactions
- Audit logs
- Notifications
- Group rules
- Meetings and minutes
- Sessions
- Password recovery
- Role transfers
- Other existing application records

These are areas to inspect, not a confirmed list of existing database tables.

## 4. Inventory Format

| Field | Description |
|---|---|
| Table | Existing database table |
| Purpose | What it stores |
| Columns | Column names and data types |
| Primary key | Main record identifier |
| Foreign keys | Relationships with other tables |
| Constraints | Required database rules |
| Indexes | Existing indexes |
| Module owner | Responsible module |

## 5. Database Migration Rules

1. Preserve existing records.
2. Do not remove columns or tables without approval.
3. Review foreign keys before changing relationships.
4. Preserve transaction reference uniqueness.
5. Use migrations for structural changes.
6. Back up the database before risky changes.
7. Test migrations and rollback procedures.

## 6. Current Status

**Database inventory: Pending migration and schema inspection.**

No database structure changes are approved by this document.

## 7. Shares Management

Migration `032_shares_management.sql` adds the separate shares register:

- `shares_ledger_entries` records each deposit and completed withdrawal, its unique reference, recorder, and before/after balances.
- `shares_withdrawal_requests` records the member's reason, request status, chairperson decision, actual withdrawal date, and treasurer responsible for completion.
- `shares_withdrawal_reasons` stores chairperson-managed reason options; requests keep a reason snapshot and distinguish a listed reason from member-entered “Other” text.
- Approved requests reserve funds; only a completed payout creates a withdrawal ledger entry and changes the member's shares balance.
- Notification event types for shares activity are added to the existing notification constraint.

Migration `033_shares_withdrawal_reasons.sql` adds chairperson-managed reason options and stores whether each request used a listed reason or member-entered “Other” text.

Migration `034_shares_payment_methods.sql` adds a `payment_method` field to shares ledger entries, supporting `cash` and `mpesa`. Existing entries may have no method; new Treasurer-recorded deposits and completed payouts require one.

Migrations `035_welfare_payment_methods.sql` and `036_refresh_welfare_transactions_view.sql` add `payment_method` to welfare transactions and ledger entries, support `cash` and `mpesa`, and refresh the legacy `transactions` view.

Migration `037_emergency_contributions.sql` adds `emergency_campaigns` and `emergency_contributions`. Campaigns preserve purpose, fixed requirement, deadline, status, closure details and responsible official. Individual payments preserve the required amount at payment time, Cash/M-Pesa method, reference, recorder and correction history.

No scheduled withdrawal date is calculated until the group's holding-period policy is approved.

Migration `038_daraja_payments.sql` defines the Daraja payment lifecycle and reconciliation safeguards:

- `daraja_payment_obligations` and `daraja_stk_requests` separate an obligation from each STK attempt, verification, allocation, and posting state. A partial unique index prevents multiple unresolved attempts for one obligation.
- `daraja_callback_events` stores callback payload hashes for idempotent processing; `payment_reconciliation_exceptions` holds unresolved, mismatched, conflicting, or unallocated payments.
- `mpesa_reference_registry` enforces normalized reference uniqueness across supported ledgers. Database triggers preserve conflicts for reconciliation rather than silently creating a duplicate fund entry.
- Welfare, shares, emergency, and fine-payment records retain payment origin and Daraja request linkage. The legacy `transactions` view rejects manual updates to Daraja-originated welfare records.
- Existing M-Pesa references are normalized and registered; historical duplicates are retained in the reconciliation exception table.

The migration has not been applied to a database. Apply it only after review and testing against an authorized disposable PostgreSQL database and a backup of any existing data.

