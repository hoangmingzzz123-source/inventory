# WarehouseOS Deployment Guide

## 1. Database rollout

Use a dedicated Supabase staging project with PostgreSQL 15 or later. Take a verified
backup first. Compare the remote migration history with the timestamped files in
`supabase/migrations` and apply only pending versions in order. Test both a fresh
database and an upgrade from the deployed schema. The initial bootstrap file fixes
the policy loop for fresh installs. Never replay that file on a populated database.

For a project already at `20261104010000`, apply these files in order before releasing
the updated frontend. Older projects must first apply every intervening migration.

1. `20261229000000_workflow_integrity.sql`
2. `20261229010000_demo_procurement.sql`
3. `20261229020000_reporting.sql`
4. `20261229030000_reset_mfa.sql`

Coordinate the cutover in a maintenance window. Existing browser sessions should
reload after deployment. Editing a draft now requires `save_quotation_v2` with
`p_metadata.expectedVersion`. Older clients can still create quotes using the original
RPC. A stale edit must return `QUOTATION_VERSION_CONFLICT` without changing any line.
Roll back the frontend and schema together using the tested backup if checks fail.
Regenerate the TypeScript database definitions from staging after verification.

The production-readiness migration adds the missing columns, atomic workflow RPCs, corrected RLS policies,
organization invitations, audit and permission guards, ledger reconciliation, balance cache
synchronization, indexes, and realtime publication entries.

The lot-costing migration adds receipt batch metadata, FIFO/moving-average cost layers,
server-computed COGS allocations, supplier-specific pricing history, and layer reconciliation. It
creates one `LEGACY_BASELINE` cost layer for each positive existing product/warehouse balance because
historical data cannot safely reconstruct exact old FIFO consumption.

The category-allocation migration changes new quotations from product lines to category promises.
Accepted quotations allocate existing and newly procured SKUs. New-stock allocations create one
purchase order per supplier; actual partial receipts create inventory movements and reservations.
The quotation moves to `Awaiting Delivery` only after every linked purchase order is fully received
and every allocation is reserved. Only delivery creates the outbound ledger movement and invoice;
cancellation releases reservations and voids unused open POs. An open PO with a receipt
or payment blocks cancellation atomically (`PO_SETTLEMENT_REQUIRED`). Completed POs stay
payable. Review historical cancelled orders with receipts, payments or nonzero balances
manually. This update never rewrites their payments or writes off a historical balance.

The Demo/lookup migration adds authenticated, tenant-scoped dropdown read models, filters Demo data
out of normal selection flows, and introduces tracked `demo_runs`. Demo scenarios reuse the real
quotation status/allocation/delivery RPCs, stamp every generated row with `source=dataDemo` and a
`demo_run_id`, and provide administrator-only transactional cleanup for the current user's runs or
one explicitly selected run in the same organization.

## 2. Configure the frontend

Set these values in the deployment environment:

```dotenv
VITE_SUPABASE_PROJECT_ID=your-project-id
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_DEMO_FEATURE_ENABLED=false
VITE_ENABLE_ORG_RESET=false
```

Both switches default to false and control frontend visibility. Keep reset hidden until
admins have enrolled a verified TOTP factor and the team has tested recovery. The reset
RPC checks the tenant, admin role, aal2 and recent TOTP, independently of the UI.
It retains the organization, roles, permissions and profiles, and clears business data
and pending invitations. It records a new RESET audit event. Use only a disposable
tenant to test reset. Use a dedicated demo tenant for Business Demo.
When enabled, each authenticated user can also hide or restore the tab from Settings. Scenario RPCs
remain authenticated and permission-checked regardless of menu visibility.

Use the public anon key only. Never expose the service-role key in the frontend or commit it
to the repository.

In Supabase Authentication URL Configuration, set the deployed application as the Site URL
and add its login/invitation URL to Redirect URLs. Test both a normal signup and an invited
signup with email confirmation enabled.

## 3. Run local checks

Use Node 22.18+ in the 22.x series and pnpm 10.34.3.

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm run build
pnpm audit --audit-level high
```

The PGlite suite runs the migration chain with mock auth in memory. It exercises
the four demo scenarios, receipt and payment guards, the stock view, reversal,
repeatable fixtures and reset. The static test suite validates the migration contract and the frontend's guarded RPC usage.
The live test is skipped until staging credentials are supplied.

## 4. Run the authenticated staging workflow test

1. Run `supabase/seed_workflow_test.sql` only in an isolated test database as its owner. It deletes previous fixtures and takes a table lock for the protected PO lines.
2. Create a dedicated test user and update its profile as described at the top of the seed file.
3. Obtain that user's access token and run:

```bash
VITE_SUPABASE_PROJECT_ID=your-staging-project-id \
VITE_SUPABASE_ANON_KEY=your-staging-anon-key \
SUPABASE_TEST_ACCESS_TOKEN=your-admin-access-token \
pnpm run test:live
```

The live test verifies authenticated organization context, category allocation, receipt costing,
reservation lifecycle, delivery-only stock issue, actor anti-spoofing, legacy conversion rejection,
direct-ledger-write rejection, balance cache synchronization, and reconciliation.

Never run the seed file against production and never commit access tokens.

## 5. Reconcile existing data

Call `reconciliation_summary` as an authenticated administrator for each organization. All ten
values should be zero:

- `negative_stock_rows`
- `legacy_products_without_ledger`
- `invoice_payment_mismatches`
- `purchase_payment_mismatches`
- `inventory_balance_mismatches`
- `cost_layer_quantity_mismatches`
- `unlinked_product_categories`
- `unlinked_quotation_categories`
- `allocation_quantity_mismatches`
- `over_reserved_stock_rows`

For a legacy product reported without ledger history, first identify its real opening warehouse,
then call `backfill_legacy_product_opening_stock(product_id, warehouse_id)` once as an authorized
administrator. Do not guess the warehouse and do not backfill a product that already has ledger
history.

Review the generated `LEGACY_BASELINE` layer values before production cutover. The baseline cost uses
the available historical ledger value and falls back to the product reference cost when that value is
not usable. New receipts preserve their own actual unit cost and batch metadata exactly.

If either category-link count is nonzero, review the legacy product/quotation labels and map them to
the correct organization category before allowing conversion. Do not guess ambiguous categories;
quotation category snapshots are part of the commercial history.

## 6. Manual release matrix

Before production, test these flows with real staging accounts:

- Two independent sessions receiving the final two supplier POs concurrently.
  Both receipts must commit and the quote must reach Awaiting Delivery once.
- A second organization with independent documents, stock, reservations and users.
  Confirm each login sees its own totals. Exercise the reset switch on a disposable copy only.
- Admin, manager, and staff permissions for view/create/update/delete/approve/export.
- A second organization that cannot read or change the first organization's data.
- New organization signup and a seven-day, email-bound, single-use invitation.
- Product opening stock with an explicit warehouse.
- Draft/approval, partial PO receipt, and over-receipt rejection.
- Receipt unit cost changes, batch-number enforcement, manufacture/expiry dates, FIFO allocation, and
  moving-average allocation after changing the Company Settings option.
- Category quotation with mixed existing/new stock, supplier-grouped POs, partial receipts, blocked
  early delivery, exact allocation validation, reservation release, and delivery-only inventory issue.
- Adjustment, warehouse transfer, delivery, purchase return, sales return, and every reversal.
- Customer receipt, supplier payment, invoice/PO outstanding amount, and cash-book balance.
- Concurrent stock-out attempts for the same product and warehouse.
- Dashboard, report filters, Excel/CSV export, dark mode, and realtime notification refresh.
- Lookup search, category/product dependency, warehouse-specific available stock, and empty/error
  dropdown states.
- Every Demo scenario, idempotent retry, per-run cleanup, Demo badges, and verification that normal
  dropdowns do not expose `source=dataDemo` records.

The Users screen currently creates and copies a secure invitation link; an administrator must
send that link through the company's approved communication channel. Automated invitation email
delivery requires a separately configured server-side email/Edge Function integration.

## 7. Production cutover

1. Apply the verified pending migrations to production in timestamp order during a maintenance window.
2. Run reconciliation for every organization.
3. Deploy the frontend only after database and permission checks pass.
4. Monitor Supabase database logs, authentication failures, RPC errors, and reconciliation counts
   during the first release window.
