# Mongrel Finance v1.4.0: setup and install

Mongrel's books as a web app: every peso in and out of Mongrel's bank and cash accounts, starting 2027-01-01. It is built from Terra Finance v1.15.0, with the same screens, sign-in and shared tabs, so the Framework can later read Mongrel's money the same way it reads Terra's.

It runs on Google Apps Script, bound to its own spreadsheet **mongrel_finance**. Do every step while signed in to Google as **terrakonstrukt@gmail.com**: that account owns the Framework and Terra Tracker, so the three spreadsheets can read each other with no sharing to set up.

Nobody signed in to Terra Finance can see these books. Mongrel Finance has its own people list, and its spreadsheet is not shared with anyone.

## Moving to the Terra Apps site (v1.4.0, 2026-12-22)

Afterwards Mongrel Finance opens at **https://terrakonstrukt.github.io/terra-apps/mongrel-finance/** and stays signed in on the iPhone. Do the parts in order. Each step is one thing to do and one thing to check.

**What you need from this release:**
- For Apps Script: **Code.gs**, **App.html**, **Styles.html** (nothing else changes there).
- For GitHub: the folder **terra_apps_upload_v1.4.0** (unzip `terra_apps_upload_v1.4.0.zip`). It holds a folder **mongrel-finance** (with one `index.html` inside) and a folder **icons** (with `mongrel-180.png`).

**About the three files called index:** Apps Script has **Index** (capital I). It does **not** change: don't open or paste anything into it. GitHub has two files called `index.html`: the launcher at the top of the repository (you **edit two lines** in it, Part 2, steps 11–12) and the new page inside the `mongrel-finance` folder (you **upload** it with its folder, step 8). Nothing else is uploaded as index.html.

### Part 1: In Apps Script

1. Open the **mongrel_finance** spreadsheet, then **Extensions → Apps Script**.
   Check: the project name at the top left reads **Mongrel Finance**.
2. Click **Code.gs** in the file list. Press **Cmd+A**, then paste the whole of the new **Code.gs**.
   Check: near the top, the line reads `var APP_VERSION = '1.4.0';`.
3. Click **App.html**. Press **Cmd+A**, then paste the whole of the new **App.html**.
   Check: the first line reads `<!-- Mongrel Finance v1.4.0 — App.html …`.
4. Click **Styles.html**. Press **Cmd+A**, then paste the whole of the new **Styles.html**.
   Check: the first line reads `<!-- Mongrel Finance v1.4.0 — Styles.html …`.
5. Click **Save** (the disk icon).
   Check: no file in the list still shows the "unsaved" dot. (Index, Auth, Api, Data, Links, Reports are untouched.)
6. **Deploy → Manage deployments →** pencil (**Edit**) on the main deployment **→ Version: New version →** description `v1.4.0` **→ Deploy**.
   Check: it says the deployment was updated. Copy the **Web app URL** (it starts with `https://script.google.com/` and ends with `/exec`); you need it in step 10. The address is the same as before.
7. Open that `/exec` address in a browser tab.
   Check: the old Mongrel Finance page still opens, and after signing in its top bar shows **v1.4.0**. (No "‹ Apps" here: that only shows on the Terra Apps site.)

### Part 2: On GitHub (github.com/terrakonstrukt/terra-apps)

8. **The page.** On the repository's main page: **Add file → Upload files**, drag the **mongrel-finance** folder (from `terra_apps_upload_v1.4.0`) into the box, then **Commit changes**.
   Check: the repository's top level now shows a **mongrel-finance** folder. Inside it there is one `index.html` of about 185 KB, whose first lines read "Mongrel Finance v1.4.0 on the Terra Apps site".
9. **The icon.** Click the **icons** folder on GitHub first. Then **Add file → Upload files**, drag **mongrel-180.png** (from the upload folder's `icons`) into the box, then **Commit changes**.
   Check: the `icons` folder now holds **mongrel-180.png** next to `finance-180.png`.
10. **config.js.** Click **config.js**, then the pencil (**Edit**). Paste the `/exec` address from step 6 between the quotes after `mongrelFinance:`, then **Commit changes**.
    Check: the line reads `mongrelFinance: 'https://script.google.com/macros/s/…/exec',` (the comma at the end stays).
11. **The launcher, change 1 (the Mongrel Finance button).** Go back to the repository's main page and click **index.html** at the top level (not the one inside `mongrel-finance`). Click the pencil (**Edit**). Press **Cmd+F** and paste this into the search box:
    ```
    href: A.mongrelFinance, on: ok(A.mongrelFinance) }
    ```
    Press **Enter** (the text is highlighted), press **Esc** (it stays selected), then paste this over it with **Cmd+V**:
    ```
    href: 'mongrel-finance/', on: ok(A.mongrelFinance), here: true }
    ```
    Check: the Mongrel Finance line now ends with `href: 'mongrel-finance/', on: ok(A.mongrelFinance), here: true },`. Don't commit yet.
12. **The launcher, change 2 (the note and the "updated" line).** Still editing, press **Cmd+F** and paste this into the search box:
    ```
    Terra Tracker and Terra Finance open here and stay signed in when you tick Trust this device. The other apps still open in Safari until they move here.</p>
    ```
    Press **Enter**, then **Esc**, then paste this over it with **Cmd+V**, then **Commit changes**:
    ```
    Terra Tracker, Terra Finance and Mongrel Finance open here and stay signed in when you tick Trust this device. The Framework still opens in Safari until it moves here.</p><p class="note">Launcher updated 22 Dec 2026 (Mongrel Finance)</p>
    ```
    Check: after committing, the file shows `Launcher updated 22 Dec 2026 (Mongrel Finance)` near the bottom. If the search in step 11 or 12 finds nothing, don't change anything: send me the line that search for `Mongrel Finance` or `class="note"` finds, and I'll give you the exact text.
    (`launcher_reference.html` in the release is the whole launcher as it should look afterwards, for comparing only. Don't upload it.)

### Part 3: Check it works

GitHub takes **1–3 minutes** to publish after a commit. On the Mac, reload with **Cmd+Shift+R**. On the iPhone, close the Terra Apps home-screen app completely (swipe it away) and open it again.

13. On the Mac, open **https://terrakonstrukt.github.io/terra-apps/mongrel-finance/** directly.
    Check: the Mongrel Finance sign-in card with **‹ Apps** above the name means it's working. **"Not set up yet"** means config.js is wrong (step 10). A **404** means the folder upload failed (step 8).
14. Sign in, with **Trust this device** ticked.
    Check: the top bar reads **‹ Apps · Mongrel Finance v1.4.0**.
15. Open **https://terrakonstrukt.github.io/terra-apps/**.
    Check: the bottom line reads **Launcher updated 22 Dec 2026 (Mongrel Finance)**, the note above it names Mongrel Finance, and tapping **Mongrel Finance** opens the new page in the same tab (not a Safari sheet). If the bottom line is missing, GitHub is still serving the old launcher: wait a minute and reload, then check step 12.
16. On the iPhone, open Terra Apps, tap **Mongrel Finance** and sign in with **Trust this device** ticked. Then close the app completely and open it again.
    Check: Mongrel Finance opens still signed in.

### Part 4: Sign-in links

17. In the **mongrel_finance** spreadsheet: menu **Mongrel Finance → Set web app link…**, paste `https://terrakonstrukt.github.io/terra-apps/mongrel-finance/` (with the `/` at the end), **OK**.
    Check: open **Set web app link…** again: the box says **Now: https://terrakonstrukt.github.io/terra-apps/mongrel-finance/**. Click Cancel. From now on, emailed sign-in links open the Terra Apps page.

### Undo

- **Apps Script:** Deploy → Manage deployments → pencil → **Version:** pick the previous version (v1.3.2) → Deploy.
- **GitHub:** in config.js, clear the address after `mongrelFinance:` (leave the two quotes). The launcher then shows Mongrel Finance as "Not set up yet".
- **Sign-in links:** Set web app link… back to the `/exec` address.

---

**Update to v1.3.2 (2026-12-22, phone layout of the top bar):**

1. In the Apps Script editor of **mongrel_finance**, paste **Code.gs** and **Styles.html** over the old ones. (Code.gs already has the Terra Launcher line in `doGet`, so you don't need to add it again.)
2. Click **Save**.
3. **Deploy → Manage deployments → pencil → Version: New version → Deploy.** No setup run needed.
4. On the iPhone, open Mongrel Finance in Terra Launcher and tap **↻**. Check that the footer or top bar shows v1.3.2 on a computer.

**From v1.3.0 to v1.3.1:** paste **Code.gs** and **Links.gs** over the old ones, click **Save**, reload `/dev`. No setup run needed.

**From an earlier version, update to v1.3.x like this:**

1. In the Apps Script editor of **mongrel_finance**, paste these five files over the old ones: **Code.gs**, **Links.gs**, **Data.gs**, **Reports.gs**, **App.html**.
2. Click **Save** (the disk icon).
3. In the function box choose **setup**, then click **Run**. It adds the new **BooksStatus** tab; nothing else changes. Wait for "Mongrel Finance v1.3.1 is set up." in the log.
4. Reload the `/dev` page.
5. Optional check: Setup › Settings › **Refresh project and owner lists**, then Setup › Project names shows a **Money handled by** column (YCCSC should read Terra).

(From v1.0.0 or v1.1.0, also paste **Styles.html**.)

**Books start on the company's first day.** Set every account's opening date (Setup › Accounts) to the day the company's books begin. Invoices from the Framework dated before that are not listed in Dues.

---

## A. Create the spreadsheet and the script

1. In Google Drive, create a new Google Sheet and name it **mongrel_finance**.
2. In that sheet, open **Extensions > Apps Script**. A script editor opens in a new tab.
3. Rename the project (top left, "Untitled project") to **Mongrel Finance**.
4. Click **Project Settings** (the gear icon on the left).
   1. Tick **Show "appsscript.json" manifest file in editor**.
   2. Set **Time zone** to **(GMT+08:00) Manila**.
5. Go back to **Editor** (the `< >` icon). Delete everything in `Code.gs`, then paste in the contents of **Code.gs**.
6. Add the other script files. For each one, click **+ > Script**, type the name without `.gs`, delete the sample text, and paste the file's contents:
   1. `Auth`, from **Auth.gs**
   2. `Api`, from **Api.gs**
   3. `Data`, from **Data.gs**
   4. `Links`, from **Links.gs**
   5. `Reports`, from **Reports.gs**
7. Add the three page files. For each one, click **+ > HTML**, type the name without `.html`, delete the sample text, and paste the file's contents:
   1. `Index`, from **Index.html**
   2. `Styles`, from **Styles.html**
   3. `App`, from **App.html**
8. Click **appsscript.json** and replace its contents with **appsscript.json**.
9. Click **Save** (the disk icon).

## B. Run setup once

10. In the function box at the top (next to **Run**), choose **setup**, then click **Run**.
11. Google asks for permission.
    1. Click **Review permissions** and choose **terrakonstrukt@gmail.com**.
    2. If you see "Google hasn't verified this app", click **Advanced > Go to Mongrel Finance (unsafe)**. This is your own script.
    3. Click **Allow**. The app needs the spreadsheets, Drive (receipt photos), email (sign-in links) and triggers (a nightly rebuild, and a check every 5 minutes that MonthlyActuals is up to date).
12. Wait until the log shows "Mongrel Finance v1.3.1 is set up. Added … standard categories. Added 6 starting accounts…" and then "Execution completed". Setup has:
    - created every tab, including the ones the Framework will read: Settlements, MonthlyActuals, Loans, LoanDues, LoanPayments, Capital, Dividends and BooksStatus
    - filled in Mongrel's categories
    - added the six MONGREL accounts: BDO, UB, GCash, Cash, GoTyme, Maya
    - added **terrakonstrukt@gmail.com** as Super Admin
    - created the Drive folder **Mongrel Finance receipts** and the two background jobs

    Setup is safe to run again. It never deletes anything.

## C. Try it on the Test deployment first

13. Click **Deploy > Test deployments**. Next to **Web app**, copy the URL. It ends in `/dev`.
14. Go back to the **mongrel_finance** spreadsheet tab and reload the page. A **Mongrel Finance** menu appears after a few seconds.
15. Click **Mongrel Finance > Set web app link…**, paste the `/dev` URL, and click **OK**.
16. Click **Mongrel Finance > Send a sign-in link…**, type `terrakonstrukt@gmail.com`, and click **OK**.
17. A box shows the link, and it is also emailed to that inbox. Open it in the browser where you're signed in to Google as terrakonstrukt@gmail.com. Only the owner can open a `/dev` address.
18. Type a password twice (at least 8 characters), tick **Trust this device** if it's your own computer, and click **Save and sign in**.

## D. Connect the Framework and Terra Tracker

19. In the app, go to **Setup > Settings**.
20. **Framework spreadsheet ID or URL:** open the Framework sheet, copy its address from the browser bar, and paste it here.
21. **Terra Tracker spreadsheet ID or URL:** do the same with **terra_tracker-admin**.
22. Click **Save settings**. The page then says how many projects it found: Design only, Design & build and Lab projects. Build only jobs are Terra's and aren't listed.
23. Check **Loans, capital & dividends**. It lists Mongrel's owners from the Framework's company partners where the company is blank.

## E. Set up the accounts and lists

24. Go to **Setup > Accounts**.
    - Click each MONGREL account and type its **Opening balance**: the balance at the start of 1 Jan 2027. The opening date is already 2027-01-01.
    - Rename an account if you like: entries follow the new name.
    - Delete any account Mongrel won't use.
25. Look through **Setup > Categories**. It is Mongrel's list, taken from your old app's MONGREL categories and grouped as Operating, Project costs, Financing, Inter-company and Money in. Here you can:
    - **Add:** press **Add a category or subcategory**, or **+ sub** on a row.
    - **Rename:** click the row and change the name. Entries that use it follow.
      - Changing the **Category** name renames the whole category, with all its subcategories.
      - Changing the **Subcategory** renames only that one.
    - **Delete:** press **×**, or **Delete** in the row's window. If entries use it, you pick where they move first.
    - **Change what the Framework receives:** use **Sent to the Framework as**. Project costs carry their project.
26. **Setup > Parties** works the same way. Click a name to rename it (entries follow), or to delete it or merge it into another name, for example the same client spelled two ways.

## F. Go live when you're happy

27. Click **Deploy > New deployment**, then the gear next to **Select type**, and choose **Web app**.
28. Fill in:
    - **Description:** `v1.2.0`
    - **Execute as:** **Me (terrakonstrukt@gmail.com)**
    - **Who has access:** **Anyone** (plain "Anyone", **not** "Anyone with Google account"). The app does its own sign-in.
29. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.
30. In the spreadsheet, click **Mongrel Finance > Set web app link…** again and paste the `/exec` URL. Sign-in links now use it.
31. Bookmark the `/exec` address. Start entering from 1 January 2027.

---

## Day to day

- **Money in or out:** go to **Transactions > New entry**, then choose Money in, Money out or Transfer.
  - Under **VAT**, pick how the amount is typed, the same choices as the Framework: **VAT-inclusive** (VAT is inside the amount), **Plus VAT** (the amount is before VAT; 12% is added on top) or **Non-VAT** (for clients who don't take VAT).
  - The line is always saved gross. **Withheld** is tax kept back: by the client on a design fee (they give you a 2307), or by Mongrel on a payment.
  - The app works out the money that actually moved: amount minus withheld.
- **Design fees:** Money in under **Design fees**, with the project and the kind of fee (Signing / downpayment, Milestone, Change order, CA fee).
  - Once the Framework sends design invoices as dues, use **Dues > Record payment** instead. It records the money and marks the Framework's milestone paid.
- **Your CA fee:**
  - The client pays it into Mongrel: Money in, **Design fees > CA fee**, with the project.
  - Mongrel pays it to you: Money out, **Principal's CA fee**, with the project.
- **Project costs** (consultants, design expenses, reimbursables, partner shares, bonuses, your CA fee, referral fees) always name the project. The Framework then puts them on that project.
- **Your monthly salary:** **Payroll > Principal's salary**. That counts as overhead.
  - End-of-year profit goes out as **Dividends paid**, from **Loans, capital & dividends**.
- **Paying Terra** (the monthly recharge invoice) or **money from Terra** (inter-company items): go to **Dues** and press **Record payment**, so both companies' books match the same due.
- **Each month:** on **Reconcile**, enter each bank account's statement closing balance. Once a month checks out, a Super Admin can lock it there.
- **Mistakes:** void the entry with a reason. Every change, including renames and merges, is recorded in the **AuditLog** tab.

## Updating to a new version later

1. Paste the changed files over the old ones in the script editor and click **Save**.
2. Try it first on the Test deployment (`/dev`).
3. Then click **Deploy > Manage deployments**, then the pencil (Edit).
4. Under **Version**, choose **New version**, type the version in **Description**, and click **Deploy**.
5. The `/exec` address stays the same.
6. If the release notes say so, run **setup** again from the editor. It's safe to run.

## Who can do what

| Access | Can | Sees |
|---|---|---|
| Super Admin | Everything: people, settings, locking months, changing locked months, deleting accounts | Everything |
| Finance | Enter, edit, void, match, reconcile; add, rename and merge categories and parties | Everything, including payroll per person |
| Management | Read only | Everything except payroll per person |
| Viewer | Read only | Everything except payroll per person |

To add someone later (for example a bookkeeper, or a partner as Viewer), go to **Setup > People > Add a person**, then press **Send sign-in link**.
