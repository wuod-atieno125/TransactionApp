


# PATUMAS API Inventory

## 1. Purpose

This document records the existing backend API endpoints and maps them to their responsible modules. Routes are registered by `server/src/modules/index.js`.

## 2. Known Route Files

The existing backend contains these route files:

- `authRoutes.js`
- `dashboardRoutes.js`
- `technicalAdminRoutes.js`
- `reportRoutes.js`
- `settingsRoutes.js`
- `memberRoutes.js`
- `groupMembershipRoutes.js`
- `adminRoutes.js`
- `auditRoutes.js`
- `healthRoutes.js`
- `meetingRoutes.js`
- `groupRulesRoutes.js`
- `paymentDestinationRoutes.js`
- `meetingMinutesRoutes.js`
- `notificationRoutes.js`
- `transactionRoutes.js`
- `index.js`

## 3. Planned Module Mapping

| Route area | Planned module |
|---|---|
| Authentication | Authentication |
| Dashboard | Dashboard |
| Members | Members |
| Group membership | Group Management |
| Admin and approvals | Approvals / Technical Administration, after inspection |
| Transactions | Transactions |
| Reports | Reports |
| Notifications | Notifications |
| Meetings | Meetings |
| Meeting minutes | Meetings |
| Group rules | Group Rules |
| Audit | Audit |
| Settings and payment destinations | Group Management |
| Health | Shared application infrastructure |
| Technical administration | Technical Administration |

## 4. Endpoint Inventory Format

Each endpoint must be documented with:

- HTTP method and URL
- Purpose
- Responsible module
- Authentication requirement
- Required role or permission
- Request fields
- Response format
- Validation rules
- Current tests

## 5. Migration Rules

- Preserve existing endpoint behaviour.
- Preserve authentication and permission checks.
- Update route registration carefully.
- Test every affected endpoint.
- Document approved API changes.

## 6. Current Status

**API inventory: Pending endpoint-level inspection.**

The route filenames are known, but the actual URLs, methods, permissions and request/response formats must be extracted from the source code.

## 7. Shares Management API

All shares endpoints require an authenticated, approved account. Shares are stored in a dedicated ledger and do not use welfare contribution records.

| Method and URL | Purpose | Roles |
|---|---|---|
| `GET /api/shares/members/:memberId/statement` | Read a member's share totals, balance and ledger transactions | Member (own statement), treasurer, secretary |
| `GET /api/shares/transactions` | Retrieve the combined, paginated transaction ledger across all members | Chairperson |
| `GET /api/shares/withdrawal-requests` | List the member's requests or all requests for officials | Member, treasurer, chairperson, secretary |
| `GET /api/shares/withdrawal-reasons` | List active member-selectable reasons; chairperson and officials can also see inactive reasons | Member, treasurer, chairperson, secretary |
| `POST /api/shares/withdrawal-reasons` | Add a selectable withdrawal reason | Chairperson |
| `PATCH /api/shares/withdrawal-reasons/:id` | Activate or deactivate a selectable reason | Chairperson |
| `POST /api/shares/deposits` | Record an individually referenced share deposit with `paymentMethod` (`cash` or `mpesa`) | Treasurer |
| `POST /api/shares/withdrawal-requests` | Submit a request for the signed-in member using a listed reason or required “Other” text | Member |
| `PATCH /api/shares/withdrawal-requests/:id/decision` | Approve or reject a pending request | Chairperson |
| `POST /api/shares/withdrawal-requests/:id/complete` | Record the actual payment date, reference, and `paymentMethod` (`cash` or `mpesa`) for an approved withdrawal | Treasurer |

Scheduled eligibility is intentionally not exposed until the chairperson sets the holding-period rule after member consultation.

The chairperson cannot access member-specific statements. Individual withdrawal requests remain visible to the chairperson for approval or rejection.
Cash or M-Pesa is recorded manually for deposits and completed payouts. Selecting M-Pesa does not initiate a Safaricom Daraja payment.

## 8. Emergency Contributions API

Emergency contributions are separate from welfare, shares, fines and ordinary contribution ledgers.

| Method and URL | Purpose | Roles |
|---|---|---|
| `GET /api/emergency-contributions` | List campaigns and collection dashboards | Member, treasurer, chairperson, secretary |
| `POST /api/emergency-contributions` | Create a draft emergency campaign | Chairperson |
| `PATCH /api/emergency-contributions/:id/activate` | Activate and announce a draft campaign | Chairperson |
| `PATCH /api/emergency-contributions/:id/required-amount` | Change the fixed amount per member and notify members | Chairperson |
| `PATCH /api/emergency-contributions/:id/status` | Mark an emergency completed or closed | Chairperson |
| `POST /api/emergency-contributions/:id/payments` | Record a member payment using Cash or M-Pesa | Treasurer |
| `GET /api/emergency-contributions/:id/payments` | View complete campaign payments or the signed-in member's own payments | Treasurer, chairperson, secretary, member |
| `PATCH /api/emergency-contributions/payments/:paymentId` | Correct a payment with an audited reason and member notification | Treasurer |

## 9. M-Pesa Daraja Payments

Daraja STK requests are distinct from manual Till records. A request remains pending until verified, allocated to its intended fund, and posted. Pending or unresolved requests do not change balances.

| Method and URL | Purpose | Roles |
|---|---|---|
| `GET /api/payments/availability` | Report whether STK initiation is configured and available; manual Till flows remain available when unavailable | Member, treasurer |
| `GET /api/payments/readiness` | Check server-side Daraja configuration without initiating a payment | Technical administrator |
| `POST /api/payments/stk` | Initiate a request for welfare, shares, or an active emergency campaign; includes member, amount, purpose, and stable obligation reference as applicable | Member, treasurer |
| `GET /api/payments/requests` | List request, verification, allocation, and posting states; members only see their own requests | Member, treasurer, chairperson |
| `POST /api/payments/requests/:id/investigate` | Query an unresolved Daraja request and, where required, submit receipt evidence for Treasurer verification | Treasurer |
| `GET /api/payments/reconciliation` | List open payment exceptions | Treasurer, chairperson |
| `POST /api/payments/reconciliation/:id/resolve` | Record an audited resolution, including approved mismatch posting, unsuccessful-request confirmation, authorized Till allocation, or manual duplicate resolution | Treasurer, chairperson; action-specific checks apply |
| `POST /api/payments/daraja/callback` | Receive provider callbacks, correlate them to the stored request, and verify status before any posting | Daraja callback; no user session |

Callback events are idempotently stored and matched to the original request; the service re-queries transaction status before accepting callback results. The callback endpoint does not currently implement a cryptographic signature check. Verify callback authenticity and status-query behavior against Safaricom's current documentation and sandbox before production use.

## 10. Group Payment Destinations API

The group's legacy transaction account remains available while Till and Paybill numbers are configured separately.

| Method and URL | Purpose | Request/response fields | Roles |
|---|---|---|---|
| `GET /api/payment-destination` | Read the group's payment destinations | Returns `paymentNumber`, `tillNumber`, and `paybillNumber` | Member, treasurer, chairperson |
| `PUT /api/payment-destination` | Save at least one group payment channel | `tillNumber` and/or `paybillNumber`; each must contain 5–20 digits | Treasurer |

Migration `039_group_payment_channels.sql` adds the separate Till and Paybill fields. Existing `paymentNumber` values are preserved and are not automatically assigned to either channel.
