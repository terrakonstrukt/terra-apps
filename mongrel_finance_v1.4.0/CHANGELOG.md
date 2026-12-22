# Mongrel Finance change log

## v1.4.0 (2026-12-22): Mongrel Finance on the Terra Apps site

Same move as Terra Finance v1.22.0 (contract Link 10). Mongrel Finance now also opens at **https://terrakonstrukt.github.io/terra-apps/mongrel-finance/**, so it stays signed in on the iPhone. Nothing changes in the books, the sheet, its tabs or its links.

- **Code.gs:** new **`doPost`**, next to `doGet`. It passes `{token, fn, args}` straight to `api_call` and answers with its JSON; nothing else can be reached through it (without a session only the sign-in steps run). `doGet` is unchanged (it keeps the ALLOWALL line), so the old Apps Script address still works.
- **Set web app link…** also accepts the Terra Apps page (`https://<name>.github.io/…/`), as well as `/exec` and `/dev`. Sign-in links are built from it, so emailed links open `…/mongrel-finance/?invite=…`.
- **App.html:** on the site the page talks to `doPost` with `fetch` (served by Apps Script it still uses `google.script.run`). It reads `invite` from its own address (letters and digits, at most 80) and removes it after checking. **‹ Apps** (back to the launcher) at the top left of the top bar, before the name, and on the sign-in and choose-password cards. Without a connection: "Can't reach Mongrel Finance. Check your connection and try again." Storage keys stay `mf_token`, `mf_email`, `mf_trust`.
- **Styles.html:** `.apps-top`, `.apps-back`.
- **New: build_pages.py** (copied from Terra Finance's): writes `mongrel-finance/index.html` (talks to `config.mongrelFinance`; shows "Not set up yet" until that address is set) and `icons/mongrel-180.png`. It never writes `config.js` or the launcher.
- **The launcher** (`index.html` on GitHub) is edited by hand on GitHub: the Mongrel Finance button opens `mongrel-finance/` on the site, the note names Mongrel Finance, and a line "Launcher updated 22 Dec 2026 (Mongrel Finance)" shows which launcher GitHub is serving. `launcher_reference.html` is the whole file as it should look afterwards (not for uploading).
- **No test deployment or test page** (Ge). A release goes to the main deployment; undo by picking the previous version in Manage deployments.
- Changed: **Code.gs**, **App.html**, **Styles.html**. New: **build_pages.py**, **launcher_reference.html**, and the GitHub files `mongrel-finance/index.html` and `icons/mongrel-180.png`. **Index.html does not change.**

## v1.3.2 (2026-12-22): phone layout of the top bar; Terra Launcher

- **Phone layout (screens up to 760px wide):** the top bar has two rows. Row 1: *Mongrel Finance*, the Framework status as a small ✓ (a yellow dot while sending), and the account button. Row 2: the tabs, the full width of the screen, scrolling sideways. On a computer nothing changes.
- **Terra Launcher:** `doGet` sets `XFrameOptionsMode.ALLOWALL`, so the launcher on the iPhone can show the app inside itself (contract Link 10). Keep it in every release.
- Changed: **Code.gs**, **Styles.html**. No sheet, setup or link changes.

## v1.3.1 (2026-12-10): owners by date (Framework v2.16.0)

- The Framework's `CompanyPartners` rows can now carry `from` and `until` months. Mongrel Finance lists each owner's name once (past owners too, so old capital and dividend rows still find their name) and shows the % they hold this month; a past owner shows no %.
- Changed: Links.gs and the version in Code.gs. No sheet or setup changes.

## v1.3.0 (2026-12-10): design fees from Terra, BooksStatus

For the Framework v2.13 – v2.15 changes on design projects whose money Terra handles (Terra brought the client and the client pays Terra; YCCSC, Cortez so far). Contract: "Design projects whose money Terra handles", Links 6, 6b and 7.

- **Mongrel's invoices to Terra** (`DMS-` dues with `Direction = From Terra`, `Source = Design milestone`, party Terra) are Mongrel receiving its design fee from Terra. Dues lists them as "Design milestone to Terra". **Record payment → New money** files the money under **Design fees** with the project (kind of fee from the milestone: Signing / downpayment, Milestone, CA fee or Change order), party Terra, with the due's VAT.
- **Record payment → Already in the books** (and Match to dues from an entry), on any design milestone: if the entry has one line and it isn't under Design fees on that project (for example entered by hand as *Recharge from Terra*), the line is moved to Design fees on the project, amount and VAT kept, and logged. An entry with several lines and none under Design fees on that project is refused with what to fix.
- **Skipped, not Mongrel's money:** consultant invoices (`DCI-`, Terra pays them) and Terra's invoices to the client (`DTC-`). Until now any `From Terra` row would have shown as money in for Mongrel. Mongrel Finance now lists only recharge invoices, inter-company items and design milestones.
- **ProjectTerms** (the Framework's Link 6b) is read, kept 10 minutes: Setup › Project names shows **Money handled by** (Terra / Mongrel) for each project. Refresh project and owner lists reads it again (and the Framework's dues).
- **BooksStatus** (Link 7), same as Terra Finance's: `Year | Month | Locked | LockedOn | LockedBy`, one row per month from the first month of the books to the current month (or the locked month, if later). Rewritten when Reconcile › Set lock changes, at setup and nightly. The Framework closes Mongrel's year only once all 12 of its months read Locked = Y: to close 2027, set the lock to 2027-12.
- Changed: Code.gs, Links.gs, Data.gs, Reports.gs, App.html. **Run setup once** after pasting (it adds the BooksStatus tab).

## v1.2.0 (2026-12-04): dues from before the books are left out

- The books start on the **earliest account opening date** (Setup › Accounts). A due from the Framework issued before that day is no longer listed in Dues, nor offered when matching or in the aging report: those invoices belong to the time before the company (the sole proprietorship).
- A due that money in these books was already matched to is always listed, whatever its date.
- Dues shows a note saying how many were left out and from which date.
- Changed: Links.gs, App.html and the version in Code.gs. No sheet or setup changes.

## v1.1.0 (2026-12-04): VAT choice on each line, as in the Framework

- The Non-VAT tick on entry lines is now a choice, worded like the Framework's "Amounts are":
  - **VAT-inclusive:** the amount typed has VAT in it (VAT = amount × 12 ÷ 112). Same as before.
  - **Plus VAT:** the amount typed is before VAT; 12% is added on top, and the line is saved gross (amount + VAT).
  - **Non-VAT:** no VAT, for private clients who don't take VAT, salaries, loans and the like.
- New lines start as before: Non-VAT for payroll, taxes, insurance, partner shares, bonuses, CA fee and financing; VAT-inclusive for everything else. The choice can always be changed on the line.
- Lines are still saved gross with their VAT, so nothing changes in the sheet, the reports or the Framework. A saved Plus VAT line reopens as VAT-inclusive showing its gross.
- Recording payment against a design due still takes the VAT from the due, so it follows the project's VAT setting in the Framework.
- Page change (App.html, Styles.html) plus the version in Code.gs. No sheet or setup changes.

## v1.0.0 (2026-12-04): first release

Built from Terra Finance v1.15.0, for Mongrel's own books from 2027-01-01.

**Same as Terra Finance**
- Sign-in by emailed link, with trusted devices.
- Entries with lines, transfers and receipts.
- Dues and matching, loans, capital and dividends.
- Reports, reconciling and month locks, bulk edit with undo.
- Hover tips and the suggestion lists.
- Shared tabs for the Framework, with exactly the same names and headers as Terra Finance: `Settlements`, `MonthlyActuals`, `Loans`, `LoanDues`, `LoanPayments`, `Capital`, `Dividends`.

**Mongrel's own**
- **Categories:** Mongrel's list, from the MONGREL categories of the old finance app (Crypto left out).
  - Operating: Payroll (Principal's salary), Office, Equipment, Software & web, Marketing, Insurance, Professional fees, Taxes.
  - Project costs (each line needs a project): Consultants, Design expenses, Reimbursables, Partner shares, Bonuses, Principal's CA fee, Referral fees.
  - Money in: Design fees (Signing / downpayment, Milestone, Change order, CA fee), Client reimbursements, Recharge from Terra, Inter-company from Terra and the usual financing rows.
- **Accounts:** MONGREL BDO, UB, GCash, Cash, GoTyme and Maya, opening date 2027-01-01, added by setup.
- **Projects** come from Terra Tracker: Design only, Design & build and Lab. Build only and Operations are left out.
- **Owners** come from the Framework's `CompanyPartners` where the company is blank (or Mongrel).
- **Dues are read from Mongrel's side.**
  - `To Terra` (recharge invoice, inter-company) means Mongrel pays.
  - `From Terra` means Mongrel receives.
  - `To Mongrel` (design milestones `DMS-…`, once the Framework writes them) means a client pays Mongrel. Paying one records Design fees with the project, and the kind of fee comes from the milestone (CA months give "CA fee").
  - Build milestones are skipped.
- Loans, capital and dividends are written with `company` = `Mongrel`.
- **Cost by project** report (in place of Terra's job cost): collected, consultants, partner shares, bonuses, CA fee, design expenses, reimbursables, referrals, other, total and net.
- The **Tax withheld** report also lists 2307s withheld on money in recorded directly on entry lines.
- A charcoal accent instead of Terra Finance's green, so the two apps are easy to tell apart.

**Editing lists in Setup (new; Terra Finance can't do this)**
- **Rename even when entries use it:** a category or subcategory, an account, or a party. Every entry follows the new name.
  - For an account, transfers and reconciliations follow too. For a party, a lender name on Loans follows too.
  - Every rename is recorded in AuditLog.
  - Entries in locked months need a Super Admin.
- **Delete:**
  - A category in use: its lines move to the category you pick first (as in Terra Finance).
  - An account in use: its entries move to another account first. This is refused if the two have transfers between them, or if the deleted account has an opening balance (move that first). Super Admin only.
  - A party in use: merged into another name.
- **Adding happens only in Setup.** Entry lines no longer offer "+ New category…" or "+ New subcategory…".

**Left out**
- The Excel/CSV importer (the books start fresh), shared resources, the build-cost categories and rules, and the owner menu item that copied Terra's loans from the Framework.

**Setup**
- The web app link may be the Test deployment's `/dev` address while trying it, and the `/exec` address after going live.

**Files:** Code.gs, Auth.gs, Api.gs, Data.gs, Links.gs, Reports.gs, Index.html, Styles.html, App.html, appsscript.json. Terra Finance's Import.gs is not used.
