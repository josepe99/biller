# admin-list-page

Objective: one reusable list layout (header, filters, search, list + URL pagination) used by every admin list module, server-rendered with URL pagination/search.
Branch: `feat/admin-list-page` · Delivery: ask-on-risk · Test runner: none in repo (checks: `npx tsc --noEmit`, manual render).

## Specs

- **S1** Reusable component. User: "create a reusable component / this component receive the following props / backwardHref, header, newHref, list (list must contain all information about pagination too), and a prop for search input". Agreed adaptation: `newHref` becomes an `action` slot (create opens a dialog in most modules); `list` = `Paginated<T>` (`items, page, pageSize, totalCount, totalPages`).
- **S2** Filters + search in every admin module. User: "only try to create a reusable component, filters and search input, please add this components to every modules of the admin" and "filters maybe can be different between the modules".
- **S3** Remove nothing. User: "does not remove nothing". Existing features stay (e.g. users Activos / Inactivos tabs become that module's filter).
- **S4** Server-side URL pagination + search for all modules. User answered "actually yes" to: standardise all five modules on server-side URL pagination and search (`?page=`, `?pageSize=`, `?search=`, module filters in the URL).
- **S5** Modules (user list): "roles, users, categories, credit notes, cajas". Assumption: other admin list screens (checkouts, invoices) are follow-ups, not in this scope.
- **S6** No internal table scroll (earlier user requests for stock/users): list grows with its rows.
- **S7** (project rule, CLAUDE.md) Server Actions resolve the user from the session cookie and check permissions on the server; never trust ids sent by the client.

## Tasks

| ID | Specs | Route | Status | Evidence |
|----|-------|-------|--------|----------|
| T1 | S1 S2 S6 | inline | done | `src/components/features/admin/shared/` (AdminListPage, AdminSearchInput, AdminFilterTabs, useUrlParams); tsc clean |
| T2 | S2 S4 S5 | inline | done | cajas page on AdminListPage, `?status=` open/closed + `?search=` checkout name; tsc clean; not rendered |
| T3 | S2 S3 S4 S5 S7 | delegated (parallel, Writer trigger a) | done | users on AdminListPage, `?status=inactive` + `?search=` name/email, counts follow search; `getUsersPageAction` checks session perms; tsc: only pre-existing `create()` error; not rendered |
| T4 | S2 S4 S5 S7 | delegated (parallel) | done | categories on AdminListPage, Activas/Eliminadas (`?status=deleted`) + search by name; `getCategoriesPageAction` checks session perms; tsc: only pre-existing sample-data error; not rendered |
| T5 | S2 S4 S5 S7 | delegated (parallel) | done | roles page now server-rendered on AdminListPage, `?module=` (permission resource) + search name/description; `getRolesPageAction` reads session cookie; tsc clean for role files (parent re-ran); not rendered |
| T6 | S2 S4 S5 S7 | delegated (parallel) | done | credit notes server-rendered on AdminListPage, status tabs Todas/Emitidas/Borradores/Anuladas + search number/sale/customer/RUC; `getCreditNotesPageAction` checks session perms; split into `credit-notes/components/`; tsc clean for credit files; not rendered |

## Log

- **L1** (2026-12-12) User: "is possible the designs are equals for admin modules, I mean roles, users, categories, credit notes, cajas, maybe is neccesary create a reusable component this component receive the following props backwardHref, header, newHref, list (list must contain all information about pagination too), and a prop for search input"
- **L2** User: "actually yes, I dont know if is necessary other aspect?" (accepts server-side URL pagination/search for all five).
- **L3** User: "does not remove nothing, only try to create a reusable component, filters and search input, please add this components to every modules of the admin / filters maybe can be different between the modules"
- **L4** Findings: `getAllUsersAction` has no session/permission check; roles/categories actions take `sessionId` from the client. New paginated actions read the session on the server (S7). Working tree holds staged, uncommitted user work (settings/users split, roles/admin padding); no commits made on this branch until the user decides how to commit it.
- **L5** T1/T2 done inline. Cajas `getCashRegistersPage` still has no permission check (pre-existing; permission name unknown) — follow-up. T3-T6 launched as 4 parallel writers: independent modules, disjoint edit surfaces, each several files.
- **L6** User: "the @src/app/(app)/admin/invoices/page.tsx is not necessary, remove it please I am using @history page now". Removed `admin/invoices` page, `features/admin/invoices/invoice-management.tsx` (no other importers) and the "Facturas" card in `overview-module.tsx`; tsc clean for those files. S5 assumption updated: invoices is out (history replaces it).
- **L7** T3/T4 returned. Open follow-ups: category create/update/delete and role mutations still take sessionId from the client (S7, signatures kept for other callers); `restoreCategoryAction` can never succeed (`getById` skips deleted rows); deleted category names stay `@unique` in DB; user create/update `{ success:false }` results ignored by the client (pre-existing).
- **L8** T5 returned. Follow-ups: module tab labels show raw resource names (untranslated); `roles-header.tsx` now unused (kept, S3).
- **L9** T6 returned. Seam check (parent): full tsc has errors in 11 files, the only changed one is `user.datasource.ts` `create()` (unchanged code, pre-existing); no files changed outside the declared surfaces. Follow-ups: `createCreditNoteAction` takes `issuedById` from the client and checks no permission (S7); creating a note keeps the current page. Nothing rendered in a browser yet.
- **L10** Independent verifier (risk item 2): no candidate blockers; S1-S6 PASS, S7 PARTIAL. Fixed now: credit-note `issuedBy` includes limited to `{ id, name }` (password hash was reaching the client, pre-existing, now in SSR payload); cajas `getCashRegistersPage` requires `cashRegister:read|manage` from the session cookie and validates status; cajas page passes `canRead`. tsc clean for those files. Remaining follow-ups: mutations taking sessionId/issuedById from the client (categories, roles, credit notes); public `getCreditNotesAction`/`getCreditNoteByIdAction`; `restoreCategoryAction`; role tab labels; no browser render yet.
- **L11** User: "for the list i dont like table view, I want list view, I mean, only horizontal borders for separate the items of list, is not necessary external table borders". Removed the outer `rounded-lg border` frame in AdminListPage (applies to all 5 modules); rows keep their `border-b` separators.
- **L12** User: "@src/app/(app)/admin/roles/page.tsx  no need filtesr". Removed the roles module filter end to end (page, client, `getRolesPageAction` now returns the page only, datasource `module` param and `getModules`); search kept. tsc clean for role files.
- **L13** User: "@src/app/(app)/admin/checkouts/page.tsx  still looking different". Checkouts list (T7, inline) now server-rendered on AdminListPage with `?search=` (name/description) + URL pagination; new `getCheckoutsPageAction` checks session perms via `canListCheckouts` (`src/lib/constants/checkout-permissions.ts`, same permissions the old screen used); old client `checkout-management.tsx` removed (only importer was this page); fixed the old keyboard link `/admin/checkout/` typo by using Links. tsc: only pre-existing `@/lib/types` import errors in checkout.datasource.ts line 1. Not rendered.
