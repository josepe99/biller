# Graph Report - biller  (2026-12-08)

## Corpus Check
- 315 files · ~108,618 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: (none) 3, .css 2, .example 1)

## Summary
- 2167 nodes · 5869 edges · 156 communities (106 shown, 50 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 98 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Auth Shell & Login
- Seeding, Storage & Uploads
- User Management
- Roles & Permissions
- UI Primitives (menus)
- Sales Reports
- Dialog Components
- POS Terminal Integration
- Settings Admin Page
- Credit Notes UI
- Billing Module (Home)
- Invoice PDF & Report Types
- Payment Dialog & Inputs
- Cash Register Detail & Labels
- Sidebar & Tooltip UI
- PDF Builders
- Session Controller & Validation
- Checkout Management
- Categories Backend
- Sale Actions & Controller
- Settings Backend & Secrets
- Invoice Detail View
- Permission Utilities
- UI Dependencies (Radix)
- Table & Checkout Admin
- Invoice Management & PDF Actions
- Barcode Scanner & Inventory Filters
- Card & Sale Edit Modal
- Invoice Numbering & Checkout Detail
- Customers Page
- Inactivity Auto-Close
- Reports Backend
- Prisma & Data Layer
- Core Dependencies
- Reports Datasource & Debug Scripts
- Cash Register Backend
- Login Action & Auth Utils
- Credit Note Backend
- Products Backend
- Customers Backend
- Admin Page Headers
- Form Controls UI
- TypeScript Config
- shadcn Config
- Customer Form & RUC Lookup
- Legacy Auth (auth-fixed)
- Navigation & Toggle UI
- Sales History Page
- History Invoice Page & Navigation
- Toast System (ui)
- Seeds & Permission Constants
- Category Management UI
- Dev Dependencies
- Edge Auth (legacy)
- Carousel UI
- Toast Hook
- Sale Datasource
- Domain Types
- Product Units
- npm Scripts
- Server Permissions & Stock Page
- Legacy Session Utils
- Environment Variables
- Auth System Docs
- Cart Logic & Types
- Form Field UI
- Session Manager & Auth Docs
- Admin Overview & Gs Icon
- Chart UI
- Toast UI
- Backlog & Paraguayan Formatting
- Breadcrumb UI
- Settings Page & Email Actions
- pagination.tsx (small group)
- command.tsx (small group)
- sheet.tsx (small group)
- Biller POS/Billing System (small group)
- SEC-01 Enforce authorization in every server action (P0) (small group)
- inventory-module.tsx (small group)
- environment (small group)
- app (small group)
- minio (small group)
- FIN-04 Cash register movements end-to-end (P1) (small group)
- InventoryModule (small group)
- price-input.tsx (small group)
- drawer.tsx (small group)
- soft-delete.ts (small group)
- app (small group)
- minio-init (small group)
- init (small group)
- volumes (small group)
- healthcheck (small group)
- healthcheck (small group)
- Biller Structure and Routes (small group)
- next-themes (small group)
- next (small group)
- user-form-dialog.tsx (small group)
- minio (small group)
- next.config.mjs (small group)
- sample-data.ts (small group)
- utils/storage.ts (small group)
- services (small group)
- depends_on (small group)
- mongo (small group)
- environment (small group)
- mongo (small group)
- clean-invalid-checkouts.js (small group)
- getPaymentMethodLabel() (small group)
- UserRoleAssignmentDatasource (small group)
- test-product-creation.js (small group)
- WithdrawButtonClient.tsx (small group)
- settings-table-section.tsx (small group)
- UserSalesReportRow (small group)
- FIN-02 Atomic and idempotent sale creation (P0) (small group)
- @radix-ui/react-aspect-ratio (small group)
- @radix-ui/react-collapsible (small group)
- postcss.config.mjs (small group)
- FIN-03 Inventory movements and stock updates (P0) (small group)
- QLT-02 Remove build error suppression (P0) (small group)
- autoprefixer@^10.4.20 (small group)
- @aws-sdk/client-s3 (small group)
- date-fns (small group)
- embla-carousel-react (small group)
- @hookform/resolvers@^3.9.1 (small group)
- input-otp (small group)
- pdfkit (small group)
- @radix-ui/react-accordion (small group)
- @radix-ui/react-alert-dialog (small group)
- @radix-ui/react-context-menu (small group)
- @radix-ui/react-dialog (small group)
- @radix-ui/react-hover-card (small group)
- @radix-ui/react-label (small group)
- @radix-ui/react-menubar (small group)
- @radix-ui/react-popover (small group)
- @radix-ui/react-scroll-area (small group)
- @radix-ui/react-separator (small group)
- @radix-ui/react-switch (small group)
- @radix-ui/react-tabs (small group)
- @radix-ui/react-toggle-group (small group)
- @radix-ui/react-tooltip (small group)
- react-dom@^18 (small group)
- recharts (small group)
- tailwind-merge (small group)
- @types/bcryptjs@^2.4.6 (small group)
- vaul (small group)
- zod@^3.24.1 (small group)
- @zxing/library@^0.23.0 (small group)
- DEP-01 Choose and provision hosting (P0) (small group)
- OPS-01 Database backup and restore (P0) (small group)
- OPS-02 Schema change strategy (P0) (small group)
- QLT-01 Automated tests (P0) (small group)
- RPT-01 Date/timezone correctness (America/Asuncion) (P1) (small group)

## God Nodes (most connected - your core abstractions)
1. `cn()` - 241 edges
2. `Button` - 137 edges
3. `react` - 117 edges
4. `Input` - 71 edges
5. `lucide-react` - 70 edges
6. `PDFController` - 60 edges
7. `DialogContent` - 51 edges
8. `next` - 50 edges
9. `@prisma/client` - 48 edges
10. `DialogHeader()` - 48 edges

## Surprising Connections (you probably didn't know these)
- `Auth Middleware` --semantically_similar_to--> `middleware.ts (route protection)`  [INFERRED] [semantically similar]
  docs/AUTHENTICATION_README.md → README.md
- `Biller Structure and Routes` --semantically_similar_to--> `Layered Architecture (UI -> actions -> controllers -> datasources -> Prisma)`  [INFERRED] [semantically similar]
  docs/RESTRUCTURE_README.md → README.md
- `Demo Accounts (Admin/Manager/Cashier)` --shares_data_with--> `Server-Action Login Flow`  [INFERRED]
  README.md → docs/LOGIN_README.md
- `/stock Inventory route` --references--> `InventoryModule`  [INFERRED]
  docs/RESTRUCTURE_README.md → src/components/features/inventory/README.md
- `PriceInput` --shares_data_with--> `ProductForm`  [INFERRED]
  docs/formateo-paraguayo.md → src/components/features/inventory/README.md

## Import Cycles
- 2-file cycle: `src/lib/actions/auth.ts -> src/lib/utils/auth.ts -> src/lib/actions/auth.ts`
- 3-file cycle: `src/lib/actions/auth.ts -> src/lib/utils/auth.ts -> src/lib/utils/session-fetch.ts -> src/lib/actions/auth.ts`

## Hyperedges (group relationships)
- **Login/Logout Session Flow** — docs_login_readme_loginaction, docs_login_readme_logoutaction, docs_login_readme_loginform, docs_login_readme_logoutbutton, docs_login_readme_storage_utils [EXTRACTED 0.95]
- **Route Protection Components** — docs_authentication_readme_authwrapper, docs_authentication_readme_protectedroute, docs_authentication_readme_middleware, docs_authentication_readme_rbac [INFERRED 0.85]
- **Inventory Module Components** — src_components_features_inventory_readme_productfilters, src_components_features_inventory_readme_productform, src_components_features_inventory_readme_producttable, src_components_features_inventory_readme_productactions, src_components_features_inventory_readme_deleteconfirmdialog [EXTRACTED 0.95]

## Communities (156 total, 50 thin omitted)

### Community 0 - "Auth Shell & Login"
Cohesion: 0.05
Nodes (46): CashRegister, CashRegisterPage(), CashRegisterPageProps, editableFields, LoginPage(), metadata, AuthContext, useAuth() (+38 more)

### Community 1 - "Seeding, Storage & Uploads"
Cohesion: 0.05
Nodes (48): CATALOG, CatalogItem, Category, chunk(), CITIES, COMPANIES, dayBase(), dayOfWeek() (+40 more)

### Community 2 - "User Management"
Cohesion: 0.06
Nodes (22): dynamic, UsersPage(), UserFormValues, mapRolesResponse(), mapUsersResponse(), UsersPageClient(), UsersPageClientProps, createUserAction() (+14 more)

### Community 3 - "Roles & Permissions"
Cohesion: 0.08
Nodes (19): RolesPage(), RoleFormDialogProps, RoleFormValues, RolesTableSectionProps, PermissionOption, RoleWithPermissions, getPermissionsBySessionIdAction(), getAllPermissions() (+11 more)

### Community 4 - "UI Primitives (menus)"
Cohesion: 0.07
Nodes (42): AccordionContent, AccordionItem, AccordionTrigger, Avatar, AvatarFallback, AvatarImage, CardFooter, ContextMenuCheckboxItem (+34 more)

### Community 5 - "Sales Reports"
Cohesion: 0.12
Nodes (33): BestSellersReportPage(), FiltersState, STATUS_LABELS, FiltersState, STATUS_LABELS, TopCashiersReportPage(), buildRangeDate(), formatCurrency() (+25 more)

### Community 6 - "Dialog Components"
Cohesion: 0.22
Nodes (28): ACTIVITY_EVENTS, InactivityWatcher(), WithdrawModal(), WithdrawModalProps, RoleFormDialog(), SettingsModule(), SettingsViewDialog(), SettingsViewDialogProps (+20 more)

### Community 7 - "POS Terminal Integration"
Cohesion: 0.11
Nodes (29): Props, chargeWithPosAction(), getPosPublicConfigAction(), hasSession(), testPosConnectionAction(), updatePosConfigAction(), clamp(), DEFAULT_POS_CONFIG (+21 more)

### Community 8 - "Settings Admin Page"
Cohesion: 0.16
Nodes (30): BusinessSettingsCard(), BusinessValues, EMPTY, ErrorKey, isEmail(), isRuc(), Props, validate() (+22 more)

### Community 9 - "Credit Notes UI"
Cohesion: 0.11
Nodes (32): CreditNotesPage(), dynamic, CreateCreditNoteDialog(), CreateCreditNoteDialogProps, CreditNoteDetailsDialog(), CreditNoteDetailsDialogProps, CreditNoteFormItem, CreditNoteManagement() (+24 more)

### Community 10 - "Billing Module (Home)"
Cohesion: 0.09
Nodes (28): HomePage(), metadata, roboto, RootLayout(), AuthProvider(), CashRegisterContext, CashRegisterContextType, CashRegisterProvider() (+20 more)

### Community 11 - "Invoice PDF & Report Types"
Cohesion: 0.06
Nodes (31): BuildDailySalesReportPDFParams, BuildInvoiceListPDFParams, CashRegisterBreakdownItem, CashRegisterDetail, CashRegisterResult, currencyFormatter, DailyReportFiltersInput, DailyReportSummary (+23 more)

### Community 12 - "Payment Dialog & Inputs"
Cohesion: 0.12
Nodes (23): react, BillingSummary(), BillingSummaryProps, Figure(), CustomerInfo(), CustomerInfoProps, SelectedCustomer(), Suggestion (+15 more)

### Community 13 - "Cash Register Detail & Labels"
Cohesion: 0.09
Nodes (32): CashRegister, CashRegisterForm(), handleSaveNotes(), CashRegisterFormProps, dateTime, EditableFields, formatDate(), Info() (+24 more)

### Community 14 - "Sidebar & Tooltip UI"
Cohesion: 0.07
Nodes (28): Separator, SidebarContent, SidebarContext, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel (+20 more)

### Community 16 - "Session Controller & Validation"
Cohesion: 0.10
Nodes (8): validateSessionAction(), SessionController, SessionResponse, CreateSessionData, SessionDatasource, SessionFilters, SessionSelectFields, UpdateSessionData

### Community 17 - "Checkout Management"
Cohesion: 0.09
Nodes (4): checkoutController, BaseController, CheckoutController, CheckoutDatasource

### Community 18 - "Categories Backend"
Cohesion: 0.11
Nodes (7): CategoryController, CategoryResponse, CategoryDatasource, categoryDatasource, CategoryFilters, CreateCategoryData, UpdateCategoryData

### Community 19 - "Sale Actions & Controller"
Cohesion: 0.12
Nodes (15): getInvoiceCashiersAction(), getInvoiceHistoryAction(), getSalesHistoryAction(), getSaleViewAction(), InvoiceHistoryRow, SaleViewItem, searchSalesAction(), updateSaleAction() (+7 more)

### Community 20 - "Settings Backend & Secrets"
Cohesion: 0.11
Nodes (13): getSettingsByIdAction(), updateSettingsByNameAction(), SettingsController, settingsController, CreateSettingsData, SettingsDatasource, settingsDatasource, UpdateSettingsData (+5 more)

### Community 21 - "Invoice Detail View"
Cohesion: 0.11
Nodes (21): currency, Figure(), money(), Sale, SaleDetailClient(), STATUS_VARIANT, SaleDetails(), SaleDetailsProps (+13 more)

### Community 22 - "Permission Utilities"
Cohesion: 0.08
Nodes (24): assignPermissionToRole(), createDefaultPermissions(), createDefaultRoles(), hasAnyPermission(), hasPermission(), PermissionAction, CREATE, DELETE (+16 more)

### Community 23 - "UI Dependencies (Radix)"
Cohesion: 0.07
Nodes (27): dependencies, cmdk@1.0.4, lucide-react@^0.454.0, next@15.2.4, @prisma/client@^6.13.0, @radix-ui/react-checkbox@1.1.3, @radix-ui/react-dropdown-menu@2.1.4, @radix-ui/react-progress@1.1.1 (+19 more)

### Community 24 - "Table & Checkout Admin"
Cohesion: 0.32
Nodes (17): AdminCheckoutsPage(), Loading(), CheckoutManagement(), RolesTableSection(), date(), UsersTableSection(), CustomersTable(), ProductTable() (+9 more)

### Community 25 - "Invoice Management & PDF Actions"
Cohesion: 0.10
Nodes (21): dynamic, InvoicesPage(), FiltersState, formatCurrency(), formatDate(), initialFilters, InvoiceManagement(), InvoiceManagementProps (+13 more)

### Community 26 - "Barcode Scanner & Inventory Filters"
Cohesion: 0.12
Nodes (18): @zxing/browser@^0.2.1, @zxing/browser, ProductSearchModalProps, DeleteConfirmDialogProps, InventoryModuleProps, ProductActions(), ProductActionsProps, ProductFilters() (+10 more)

### Community 27 - "Card & Sale Edit Modal"
Cohesion: 0.24
Nodes (18): lucide-react, dynamic, reportItems, ReportsPage(), metadata, UnauthorizedPage(), SaleDetailWrapper(), SaleDetailWrapperProps (+10 more)

### Community 28 - "Invoice Numbering & Checkout Detail"
Cohesion: 0.13
Nodes (11): CheckoutDetailPage(), Props, useInvoiceManager(), checkoutController, getCheckoutByIdAction(), getCheckoutTotalsAction(), getCurrentInvoiceNumberFromCheckout(), generateInvoiceData() (+3 more)

### Community 29 - "Customers Page"
Cohesion: 0.17
Nodes (16): CustomersPage(), dynamic, CustomerDeleteDialogProps, CustomerFormDialog(), CustomerFormDialogProps, CustomersHeader(), CustomersHeaderProps, CustomersPageClient() (+8 more)

### Community 30 - "Inactivity Auto-Close"
Cohesion: 0.16
Nodes (20): Props, SettingsPageClientProps, register(), getInactivityConfigAction(), logoutForInactivityAction(), touchSessionAction(), updateInactivityConfigAction(), AUTO_CLOSE_NOTE (+12 more)

### Community 31 - "Reports Backend"
Cohesion: 0.16
Nodes (16): DailyReportInput, normalizeStatusArray(), ProductReportInput, StatusInput, UserReportInput, BuildProductSalesReportPDFParams, normalizeStatusArray(), ReportsController (+8 more)

### Community 32 - "Prisma & Data Layer"
Cohesion: 0.15
Nodes (9): @prisma/client, userRoleAssignmentController, HISTORY_SUMMARY_SELECT, saleDatasource, SaleWithRelations, userRoleAssignmentDatasource, globalForPrisma, prisma (+1 more)

### Community 33 - "Core Dependencies"
Cohesion: 0.09
Nodes (21): bcryptjs@^3.0.2, clsx@^2.1.1, geist@^1.3.1, prisma@^6.13.0, @radix-ui/react-avatar@1.1.2, @radix-ui/react-navigation-menu@1.2.3, @radix-ui/react-radio-group@1.2.2, @radix-ui/react-select@2.1.4 (+13 more)

### Community 34 - "Reports Datasource & Debug Scripts"
Cohesion: 0.18
Nodes (12): buildSaleMatch(), DateInput, endOfDay(), ensureNumber(), formatDateKey(), parseDate(), prefixMatch(), ReportsDatasource (+4 more)

### Community 35 - "Cash Register Backend"
Cohesion: 0.13
Nodes (4): deleteCashRegister(), getCashRegistersByUser(), CashRegisterController, CashRegisterDatasource

### Community 36 - "Login Action & Auth Utils"
Cohesion: 0.19
Nodes (14): getSessionByIdAction(), logoutAction(), SESSION_COOKIE_MAX_AGE_S, SESSION_DURATION_MS, SESSION_REFRESH_AFTER_MS, calculateRefreshBeforeDate(), createSession(), invalidateSession() (+6 more)

### Community 37 - "Credit Note Backend"
Cohesion: 0.11
Nodes (5): CreditNoteController, CreateCreditNoteInput, CreditNoteDatasource, creditNoteDatasource, CreditNoteItemInput

### Community 39 - "Customers Backend"
Cohesion: 0.12
Nodes (4): CustomerController, customerController, BaseDatasource, CustomerDataSource

### Community 40 - "Admin Page Headers"
Cohesion: 0.18
Nodes (13): AdminPage(), dynamic, AdminModule(), OverviewModule(), ReportsDashboard, ReportsModule(), ReportsModuleProps, SettingsHeader() (+5 more)

### Community 41 - "Form Controls UI"
Cohesion: 0.11
Nodes (11): Calendar(), CalendarDayButton(), Checkbox, HoverCardContent, InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot (+3 more)

### Community 42 - "TypeScript Config"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 43 - "shadcn Config"
Cohesion: 0.11
Nodes (17): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+9 more)

### Community 44 - "Customer Form & RUC Lookup"
Cohesion: 0.19
Nodes (12): CustomerEditCell(), CustomerEditDialog(), CustomerForm(), handleSubmit(), CustomerFormProps, LookupState, rucTerm(), createCustomer() (+4 more)

### Community 45 - "Legacy Auth (auth-fixed)"
Cohesion: 0.15
Nodes (8): createSession(), extendSession(), getSessionById(), getUserBySessionId(), isAccountLocked(), loginUser(), needsRefresh(), verifyPassword()

### Community 46 - "Navigation & Toggle UI"
Cohesion: 0.16
Nodes (14): class-variance-authority@^0.7.1, class-variance-authority, NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuList, NavigationMenuTrigger, navigationMenuTriggerStyle (+6 more)

### Community 47 - "Sales History Page"
Cohesion: 0.23
Nodes (14): dateTime, dynamic, first(), HistoryPage(), SP, Stat(), STATUS_VARIANT, getSalesHistory() (+6 more)

### Community 48 - "History Invoice Page & Navigation"
Cohesion: 0.22
Nodes (13): first(), SaleDetailPage(), SearchParams, SaleDetailClientProps, CashierOption, Props, SaleReviewFilters(), getSaleBySaleNumber() (+5 more)

### Community 49 - "Toast System (ui)"
Cohesion: 0.17
Nodes (16): ToastActionElement, Action, ActionType, actionTypes, addToRemoveQueue(), dispatch(), genId(), listeners (+8 more)

### Community 51 - "Seeds & Permission Constants"
Cohesion: 0.14
Nodes (9): main(), prisma, Permission, PermissionAction, PermissionCategory, PermissionName, PermissionResource, permissions (+1 more)

### Community 52 - "Category Management UI"
Cohesion: 0.24
Nodes (10): CategoriesPage(), dynamic, CategoryManagement(), fetchCategories(), CategoryManagementProps, createCategoryAction(), deleteCategoryAction(), getCategoriesAction() (+2 more)

### Community 53 - "Dev Dependencies"
Cohesion: 0.13
Nodes (14): devDependencies, postcss@^8.5, tailwindcss@^3.4.17, @types/node@^22, @types/react@^18, @types/react-dom@^18, typescript@^5, postcss (+6 more)

### Community 54 - "Edge Auth (legacy)"
Cohesion: 0.20
Nodes (7): extendSessionAction(), extendSession(), getUserBySessionId(), sessionController, clearSessionCookie(), getSessionIdFromRequest(), requireAuth()

### Community 55 - "Carousel UI"
Cohesion: 0.19
Nodes (13): Carousel, CarouselApi, CarouselContent, CarouselContext, CarouselContextProps, CarouselItem, CarouselNext, CarouselOptions (+5 more)

### Community 56 - "Toast Hook"
Cohesion: 0.18
Nodes (13): ToastProps, Action, ActionType, actionTypes, addToRemoveQueue(), dispatch(), genId(), listeners (+5 more)

### Community 58 - "Domain Types"
Cohesion: 0.18
Nodes (13): AuthUser, CartItem, CashRegister, Category, Checkout, CheckoutSummary, CheckoutWithSales, LoginRequest (+5 more)

### Community 59 - "Product Units"
Cohesion: 0.14
Nodes (14): ProductUnity, CAJA, CM, DOC, G, KG, L, M (+6 more)

### Community 60 - "npm Scripts"
Cohesion: 0.15
Nodes (13): scripts, build, db:generate, db:push, db:seed, db:seed:dev, db:seed:dev:reset, db:studio (+5 more)

### Community 61 - "Server Permissions & Stock Page"
Cohesion: 0.26
Nodes (10): AppLayout(), dynamic, first(), SearchParams, StockPage(), fetchProducts(), getProductsAction(), accessFor() (+2 more)

### Community 62 - "Legacy Session Utils"
Cohesion: 0.27
Nodes (7): refreshSessionAction(), validateSessionAction(), extendSession(), getUserBySessionId(), clearSessionCookie(), getSessionIdFromRequest(), requireAuth()

### Community 63 - "Environment Variables"
Cohesion: 0.17
Nodes (12): environment, CHOKIDAR_USEPOLLING, DATABASE_URL, DEV_ALLOWED_ORIGINS, NEXT_TELEMETRY_DISABLED, S3_ACCESS_KEY, S3_BUCKET, S3_ENDPOINT (+4 more)

### Community 64 - "Auth System Docs"
Cohesion: 0.23
Nodes (12): Session-based Authentication System, AuthWrapper, Auth Middleware, ProtectedRoute, Role-based Access Control (ADMIN, MANAGER, CASHIER), Expired Session Cleanup Job, Session and Cookie Security Policy (1h, HTTP-only, renew at 80%), SEC-02 Validate sessions in middleware (P0) (+4 more)

### Community 65 - "Cart Logic & Types"
Cohesion: 0.35
Nodes (8): AuthContextType, useCartManager(), UseAuthReturn, AuthUser, CartItem, Session, calculateCartTotals(), calculateItemDetails()

### Community 66 - "Form Field UI"
Cohesion: 0.23
Nodes (10): FormControl, FormDescription, FormFieldContext, FormFieldContextValue, FormItem, FormItemContext, FormItemContextValue, FormLabel (+2 more)

### Community 67 - "Session Manager & Auth Docs"
Cohesion: 0.18
Nodes (10): POST /api/auth/refresh-session, SessionManager (5-minute validation singleton), useSessionValidation hook, POST /api/auth/validate-session, SEC-03 Harden login and session lifecycle (P0), SEC-04 Remove duplicated auth implementations (P0), Account Lockout, loginAction (+2 more)

### Community 68 - "Admin Overview & Gs Icon"
Cohesion: 0.25
Nodes (8): ENTRIES, Entry, OverviewModuleProps, SaleSummary(), SaleSummaryProps, GsIcon(), GsIconProps, getSaleStatusLabel()

### Community 69 - "Chart UI"
Cohesion: 0.27
Nodes (10): ChartConfig, ChartContainer, ChartContext, ChartContextProps, ChartLegendContent, ChartStyle(), ChartTooltipContent, getPayloadConfigFromPayload() (+2 more)

### Community 70 - "Toast UI"
Cohesion: 0.38
Nodes (8): Toast, ToastAction, ToastClose, ToastDescription, ToastTitle, toastVariants, ToastViewport, Toaster()

### Community 71 - "Backlog & Paraguayan Formatting"
Cohesion: 0.24
Nodes (10): FIN-01 Stop using Float for money (P0), Suggested First Sprint (pilot in one store), FIS-01 Define legal invoicing requirement (SIFEN/SET) (P0), FIS-05 Electronic invoicing integration (P2), Production Readiness Backlog, formatNumberWithDots, formatParaguayanCurrency, Paraguayan Number Formatting (Gs) (+2 more)

### Community 72 - "Breadcrumb UI"
Cohesion: 0.20
Nodes (9): @radix-ui/react-slot@1.1.1, @radix-ui/react-slot, Breadcrumb, BreadcrumbEllipsis(), BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage (+1 more)

### Community 73 - "Settings Page & Email Actions"
Cohesion: 0.36
Nodes (8): dynamic, SettingsPage(), getEmailSenderAction(), isInvoiceEmailConfiguredAction(), readEmailSetting(), saveEmailSenderAction(), getPosAdminConfigAction(), getSettingsAction()

### Community 74 - "pagination.tsx (small group)"
Cohesion: 0.24
Nodes (9): ButtonProps, Pagination(), PaginationContent, PaginationEllipsis(), PaginationItem, PaginationLink(), PaginationLinkProps, PaginationNext() (+1 more)

### Community 75 - "command.tsx (small group)"
Cohesion: 0.22
Nodes (9): Command, CommandDialog(), CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator (+1 more)

### Community 76 - "sheet.tsx (small group)"
Cohesion: 0.24
Nodes (9): SheetContent, SheetContentProps, SheetDescription, SheetFooter(), SheetHeader(), SheetOverlay, SheetTitle, sheetVariants (+1 more)

### Community 77 - "Biller POS/Billing System (small group)"
Cohesion: 0.25
Nodes (9): AuthProvider, useAuth hook, Server-Action Login Flow, logoutAction, LogoutButton, Biller POS/Billing System, Demo Accounts (Admin/Manager/Cashier), Dev Seed Data (Gs/PYG dataset) (+1 more)

### Community 78 - "SEC-01 Enforce authorization in every server action (P0) (small group)"
Cohesion: 0.28
Nodes (9): PAY-02 Decide payment integrations (P1), SEC-01 Enforce authorization in every server action (P0), Bancard POS/card terminal integration (blocked), BancardAdapter (placeholder), Encrypt stored credentials at rest, Invoice by email (notice only, not sent), Pendings (external-dependency open points), POS simulator provider (+1 more)

### Community 79 - "inventory-module.tsx (small group)"
Cohesion: 0.42
Nodes (6): InventoryModule(), getCategoriesAction(), addProductAction(), editProductAction(), productController, removeProductAction()

### Community 80 - "environment (small group)"
Cohesion: 0.25
Nodes (8): environment, DATABASE_URL, S3_ACCESS_KEY, S3_ENDPOINT, S3_FORCE_PATH_STYLE, S3_REGION, S3_SECRET_KEY, environment

### Community 81 - "app (small group)"
Cohesion: 0.25
Nodes (8): build, command, init, ports, volumes, context, dockerfile, app

### Community 82 - "minio (small group)"
Cohesion: 0.25
Nodes (8): MINIO_DEFAULT_BUCKETS, MINIO_ROOT_PASSWORD, MINIO_ROOT_USER, environment, image, ports, volumes, minio

### Community 83 - "FIN-04 Cash register movements end-to-end (P1) (small group)"
Cohesion: 0.29
Nodes (8): CashRegisterForm.tsx (TODO save), FIN-04 Cash register movements end-to-end (P1), Known Incomplete Code Markers, POS-01 Cash register open/close gate (P0), WithdrawButtonClient.tsx (simulated withdrawal), Category API (REST contract), Category Soft Delete and Restore, /cash-registers route

### Community 84 - "InventoryModule (small group)"
Cohesion: 0.25
Nodes (8): /stock Inventory route, DeleteConfirmDialog, Inventory Module Components, InventoryModule, ProductActions, ProductFilters, ProductForm, ProductTable

### Community 85 - "price-input.tsx (small group)"
Cohesion: 0.36
Nodes (6): testNumbers, testStrings, PriceInput(), PriceInputProps, formatNumberWithDots(), parseParaguayanCurrency()

### Community 86 - "drawer.tsx (small group)"
Cohesion: 0.29
Nodes (6): DrawerContent, DrawerDescription, DrawerFooter(), DrawerHeader(), DrawerOverlay, DrawerTitle

### Community 87 - "soft-delete.ts (small group)"
Cohesion: 0.25
Nodes (4): excludeDeleted, onlyDeleted, QueryWithDeleted, SoftDeletableModel

### Community 88 - "app (small group)"
Cohesion: 0.29
Nodes (7): build, depends_on, ports, restart, minio-init, condition, app

### Community 89 - "minio-init (small group)"
Cohesion: 0.29
Nodes (7): minio, condition, depends_on, entrypoint, image, restart, minio-init

### Community 90 - "init (small group)"
Cohesion: 0.29
Nodes (7): mongo, build, command, depends_on, profiles, condition, init

### Community 91 - "volumes (small group)"
Cohesion: 0.29
Nodes (6): services, volumes, app_next, app_node_modules, minio_dev_data, mongo_dev_data

### Community 92 - "healthcheck (small group)"
Cohesion: 0.48
Nodes (7): interval, retries, start_period, test, timeout, healthcheck, healthcheck

### Community 93 - "healthcheck (small group)"
Cohesion: 0.43
Nodes (7): interval, retries, start_period, test, timeout, healthcheck, healthcheck

### Community 94 - "Biller Structure and Routes (small group)"
Cohesion: 0.29
Nodes (6): /admin Administration route, / Billing (Facturar) route, /customers route, /[saleNumber] Sale detail route, Biller Structure and Routes, Server Actions (src/lib/actions)

### Community 95 - "next-themes (small group)"
Cohesion: 0.29
Nodes (5): next-themes@^0.4.4, sonner@^1.7.1, next-themes, sonner, ToasterProps

### Community 96 - "next (small group)"
Cohesion: 0.29
Nodes (3): next, config, publicRoutes

### Community 97 - "user-form-dialog.tsx (small group)"
Cohesion: 0.48
Nodes (5): RoleOption, UserListItem, UserDeleteDialogProps, UserFormDialogProps, UsersTableSectionProps

### Community 98 - "minio (small group)"
Cohesion: 0.33
Nodes (6): command, image, ports, restart, volumes, minio

### Community 99 - "next.config.mjs (small group)"
Cohesion: 0.33
Nodes (3): extraOrigins, localIps, nextConfig

### Community 100 - "sample-data.ts (small group)"
Cohesion: 0.33
Nodes (3): sampleCategories, sampleProducts, sampleUsers

### Community 101 - "utils/storage.ts (small group)"
Cohesion: 0.47
Nodes (3): getSessionIdFromStorage(), getUserFromStorage(), isAuthenticated()

### Community 102 - "services (small group)"
Cohesion: 0.40
Nodes (4): services, volumes, minio_data, mongo_data

### Community 103 - "depends_on (small group)"
Cohesion: 0.40
Nodes (5): depends_on, minio, mongo, condition, condition

### Community 104 - "mongo (small group)"
Cohesion: 0.40
Nodes (5): command, image, ports, volumes, mongo

### Community 105 - "environment (small group)"
Cohesion: 0.50
Nodes (5): MINIO_ROOT_PASSWORD, MINIO_ROOT_USER, S3_BUCKET, environment, environment

### Community 106 - "mongo (small group)"
Cohesion: 0.40
Nodes (5): command, image, restart, volumes, mongo

### Community 108 - "getPaymentMethodLabel() (small group)"
Cohesion: 0.50
Nodes (4): PAYMENT_METHODS, getPaymentMethodLabel(), PAYMENT_METHOD_LABELS, toPaymentMethodKey()

### Community 112 - "settings-table-section.tsx (small group)"
Cohesion: 0.67
Nodes (3): date(), SettingsTableSection(), SettingsTableSectionProps

### Community 115 - "FIN-02 Atomic and idempotent sale creation (P0) (small group)"
Cohesion: 0.67
Nodes (3): FIN-02 Atomic and idempotent sale creation (P0), FIN-06 Invoice numbering rules (P1), SaleController.create

## Knowledge Gaps
- **69 isolated node(s):** `UN`, `KG`, `G`, `L`, `ML` (+64 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 685 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **50 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `@prisma/client` connect `Prisma & Data Layer` to `Seeding, Storage & Uploads`, `User Management`, `Sales Reports`, `Dialog Components`, `Settings Admin Page`, `Credit Notes UI`, `Invoice PDF & Report Types`, `Session Controller & Validation`, `Categories Backend`, `Settings Backend & Secrets`, `UI Dependencies (Radix)`, `Invoice Management & PDF Actions`, `Customers Page`, `Reports Backend`, `Core Dependencies`, `Reports Datasource & Debug Scripts`, `Credit Note Backend`, `Customer Form & RUC Lookup`, `Sales History Page`, `Seeds & Permission Constants`, `Category Management UI`, `Domain Types`, `inventory-module.tsx (small group)`, `soft-delete.ts (small group)`, `user-form-dialog.tsx (small group)`, `test-product-creation.js (small group)`, `settings-table-section.tsx (small group)`?**
  _High betweenness centrality (0.184) - this node is a cross-community bridge._
- **What connects `UN`, `KG`, `G` to the rest of the system?**
  _69 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Auth Shell & Login` be split into smaller, more focused modules?**
  _Cohesion score 0.0532724505327245 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Payment Dialog & Inputs` to `Auth Shell & Login`, `User Management`, `Roles & Permissions`, `UI Primitives (menus)`, `Sales Reports`, `Dialog Components`, `Settings Admin Page`, `Credit Notes UI`, `Billing Module (Home)`, `Cash Register Detail & Labels`, `Sidebar & Tooltip UI`, `Invoice Detail View`, `UI Dependencies (Radix)`, `Table & Checkout Admin`, `Invoice Management & PDF Actions`, `Barcode Scanner & Inventory Filters`, `Card & Sale Edit Modal`, `Invoice Numbering & Checkout Detail`, `Customers Page`, `Core Dependencies`, `Admin Page Headers`, `Form Controls UI`, `Customer Form & RUC Lookup`, `Navigation & Toggle UI`, `History Invoice Page & Navigation`, `Toast System (ui)`, `Category Management UI`, `Carousel UI`, `Toast Hook`, `Cart Logic & Types`, `Form Field UI`, `Admin Overview & Gs Icon`, `Chart UI`, `Toast UI`, `Breadcrumb UI`, `pagination.tsx (small group)`, `command.tsx (small group)`, `sheet.tsx (small group)`, `inventory-module.tsx (small group)`, `price-input.tsx (small group)`, `drawer.tsx (small group)`, `user-form-dialog.tsx (small group)`, `WithdrawButtonClient.tsx (small group)`?**
  _High betweenness centrality (0.129) - this node is a cross-community bridge._
- **Should `Seeding, Storage & Uploads` be split into smaller, more focused modules?**
  _Cohesion score 0.05201636469900643 - nodes in this community are weakly interconnected._
- **Why does `cn()` connect `UI Primitives (menus)` to `Auth Shell & Login`, `Sales Reports`, `Dialog Components`, `Settings Admin Page`, `Credit Notes UI`, `Payment Dialog & Inputs`, `Cash Register Detail & Labels`, `Sidebar & Tooltip UI`, `Table & Checkout Admin`, `Card & Sale Edit Modal`, `Form Controls UI`, `Navigation & Toggle UI`, `Carousel UI`, `Form Field UI`, `Admin Overview & Gs Icon`, `Chart UI`, `Toast UI`, `Breadcrumb UI`, `pagination.tsx (small group)`, `command.tsx (small group)`, `sheet.tsx (small group)`, `drawer.tsx (small group)`?**
  _High betweenness centrality (0.117) - this node is a cross-community bridge._
- **Should `User Management` be split into smaller, more focused modules?**
  _Cohesion score 0.056107539450613676 - nodes in this community are weakly interconnected._