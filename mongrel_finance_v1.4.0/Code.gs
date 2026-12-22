/**
 * Mongrel Finance v1.4.0 — Code.gs
 * Mongrel's books: every peso in and out of Mongrel's bank and cash accounts, from 2027-01-01.
 * Google Apps Script bound to the spreadsheet "mongrel_finance" (owner terrakonstrukt@gmail.com).
 * Built from Terra Finance v1.15.0. How it links with the Mongrel | Terra Framework and Terra Tracker:
 * terra_systems_contract.md ("Mongrel Finance", Links 3, 6, 7).
 *
 * This file: constants, sheet helpers, settings, setup, the owner's spreadsheet menu.
 */

var APP_NAME = 'Mongrel Finance';
var APP_VERSION = '1.4.0';
var TZ = 'Asia/Manila';

// Every tab and its columns. Columns are always found by header NAME; missing ones are added at the end.
var HEADERS = {
  Settings: ['key', 'value', 'note'],
  Users: ['Email', 'Name', 'Role', 'Active', 'DateAdded', 'PassHash', 'Salt', 'PassSetDate', 'LastLogin'],
  Accounts: ['AccountID', 'Name', 'Type', 'Bank', 'Last4', 'Custodian', 'OpeningBalance', 'OpeningDate', 'Active', 'Note'],
  Categories: ['Direction', 'Group', 'Category', 'Subcategory', 'ActualsCategory', 'NeedsProject', 'Active'],
  Parties: ['PartyID', 'Name', 'Type', 'TIN', 'Contact', 'Active', 'Note'],
  Transactions: ['TxnID', 'Date', 'Type', 'Account', 'ToAccount', 'Amount', 'Party', 'Description', 'RefNo', 'Method',
    'Status', 'LinkType', 'LinkID', 'ReceiptURL', 'Source', 'ImportBatch', 'SourceRef', 'EnteredBy', 'EnteredAt',
    'ApprovedBy', 'ApprovedAt', 'UpdatedBy', 'UpdatedAt', 'VoidReason'],
  TxnLines: ['LineID', 'TxnID', 'Category', 'Subcategory', 'ProjectName', 'Description', 'Qty', 'Unit', 'UnitCost',
    'Amount', 'VAT', 'Withheld', 'Note'],
  Reconciliations: ['Account', 'Month', 'StatementBalance', 'BookBalance', 'Difference', 'CheckedBy', 'CheckedOn', 'Note'],
  AuditLog: ['When', 'Who', 'Action', 'Table', 'ID', 'Before', 'After'],
  // Shared with the Framework (Link 7): same names and headers as Terra Finance's. Mongrel Finance writes; the Framework reads.
  Settlements: ['SettlementID', 'DueID', 'Date', 'Amount', 'TxnID', 'Note', 'Withheld'],
  MonthlyActuals: ['Month', 'Category', 'ProjectName', 'Amount', 'Note'],
  Loans: ['id', 'company', 'lender', 'principal', 'received_on', 'rate_pct', 'due_on', 'status', 'note', 'txn_id'],
  LoanDues: ['id', 'loan_id', 'due_on', 'amount', 'note'],
  LoanPayments: ['id', 'loan_id', 'paid_on', 'amount', 'interest', 'note', 'txn_id'],
  Capital: ['id', 'company', 'owner', 'date', 'amount', 'note', 'txn_id'],
  Dividends: ['id', 'year', 'partner', 'amount', 'declared_on', 'paid_on', 'status', 'note', 'company', 'txn_id'],
  // v1.3.0: which months are locked, as Terra Finance's BooksStatus (Link 7). Written by Mongrel Finance; the Framework reads it.
  BooksStatus: ['Year', 'Month', 'Locked', 'LockedOn', 'LockedBy']
};

// Written as real dates.
var DATE_FIELDS = {
  Date: 1, OpeningDate: 1, DateAdded: 1, PassSetDate: 1, LastLogin: 1, EnteredAt: 1, ApprovedAt: 1, UpdatedAt: 1,
  CheckedOn: 1, When: 1, received_on: 1, due_on: 1, paid_on: 1, declared_on: 1, date: 1
};
// Kept as plain text so Sheets doesn't turn them into dates or numbers.
var TEXT_FIELDS = {
  Month: 1, Year: 1, Locked: 1, LockedOn: 1, Last4: 1, TIN: 1, PassHash: 1, Salt: 1, value: 1, RefNo: 1, Before: 1, After: 1
};

// Categories the app itself uses. They can't be renamed or switched off.
var CAT = {
  LOAN_IN: 'Loan proceeds', LOAN_PRIN: 'Loan principal repaid', LOAN_INT: 'Loan interest',
  CAP_IN: 'Capital in', CAP_OUT: 'Capital withdrawn', DIV: 'Dividends paid',
  DESIGN_FEE: 'Design fees', RECHARGE_OUT: 'Recharge to Terra', RECHARGE_IN: 'Recharge from Terra',
  IC_IN: 'Inter-company from Terra', IC_OUT: 'Inter-company to Terra'
};
// The company written on Loans, Capital and Dividends (the Framework reads blank or Mongrel as Mongrel).
var COMPANY = 'Mongrel';
// VAT settings (VAT_RATE, NONVAT_GROUPS, NONVAT_CATS) live at the top of Data.gs from v1.5.1.
var LINKED = { Loan: 1, LoanPayment: 1, Capital: 1, Dividend: 1 };

var SETTING_KEYS = ['framework_sheet_id', 'tracker_sheet_id', 'locked_through', 'receipts_folder_id'];
var METHODS = ['Bank transfer', 'Check', 'PDC', 'Cash', 'Online / e-wallet', 'Card', 'Auto-debit', 'Reimbursement', 'Other'];
// 'Personal (on Mongrel's behalf)': a partner's own account that Mongrel's money passes through.
var ACCOUNT_TYPES = ['Bank', 'Cash', 'Petty cash', 'E-wallet', 'Personal (on Mongrel\'s behalf)', 'Credit card', 'Other'];
var PARTY_TYPES = ['Client', 'Consultant', 'Supplier', 'Partner architect', 'Employee', 'Lender', 'Owner', 'Government', 'Terra', 'Other'];

/* ---------- small helpers ---------- */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }
function s_(x) { return x === undefined || x === null ? '' : String(x).trim(); }
function lc_(x) { return s_(x).toLowerCase(); }
function num_(x) {
  if (typeof x === 'number') return isNaN(x) ? 0 : x;
  var n = parseFloat(s_(x).replace(/[,₱\s]/g, ''));
  return isNaN(n) ? 0 : n;
}
function r2_(n) { return Math.round((num_(n) + Number.EPSILON) * 100) / 100; }
function isYes_(x) { return x === true || /^(true|yes|y|1)$/i.test(s_(x)); }
function fmtDate_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }
function toDate_(x) {
  if (x instanceof Date) return isNaN(x.getTime()) ? '' : x;
  var s = s_(x);
  if (!s) return '';
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  var d = new Date(s);
  return isNaN(d.getTime()) ? '' : d;
}
function monthOf_(x) {
  if (x instanceof Date) return Utilities.formatDate(x, TZ, 'yyyy-MM');
  var s = s_(x);
  var m = s.match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) : '';
}
function monthEnd_(m) {
  var p = m.split('-');
  return fmtDate_(new Date(+p[0], +p[1], 0));
}
function todayStr_() { return fmtDate_(new Date()); }
function newId_(prefix) {
  return prefix + '-' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 6).toUpperCase();
}
function pick_(o, keys) { var r = {}; keys.forEach(function (k) { r[k] = o[k] === undefined ? '' : o[k]; }); return r; }
function stripRow_(r) { var o = {}; Object.keys(r).forEach(function (k) { if (k !== '_row') o[k] = r[k]; }); return o; }

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/** Refuses unless the owner runs it from the script editor or the spreadsheet menu (never a web visitor). */
function ownerOnly_() {
  var a = '', e = '';
  try { a = Session.getActiveUser().getEmail(); } catch (x) { }
  try { e = Session.getEffectiveUser().getEmail(); } catch (x) { }
  if (!a || a.toLowerCase() !== String(e).toLowerCase()) {
    throw new Error('Only the owner can run this, from the script editor or the spreadsheet menu.');
  }
}

/* ---------- sheet helpers (read and write by header name) ---------- */

// Per-request memory (v1.2.1). Apps Script starts fresh for every request, so these only live for one click:
// each tab is read once per click, and the header check runs only when a tab is new or setup is running.
var ENSURED_ = {};
var ENSURE_ALL_ = false;
var MEMO_ = {};
var HEAD_MEMO_ = {};
var SETTINGS_MEMO_ = null;

/** Forgets what this request has read from a tab, after writing to it. */
function forget_(name) {
  delete MEMO_[name];
  delete HEAD_MEMO_[name];
  if (name === 'Settings') SETTINGS_MEMO_ = null;
}

function sheet_(name) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  var created = false;
  if (!sh) {
    sh = ss.insertSheet(name);
    created = true;
    if (HEADERS[name]) {
      sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  if (HEADERS[name] && (created || ENSURE_ALL_) && !ENSURED_[name]) {
    var have = headerRow_(sh);
    var missing = HEADERS[name].filter(function (h) { return have.indexOf(h) < 0; });
    if (missing.length) {
      var start = have.filter(String).length ? sh.getLastColumn() + 1 : 1;
      sh.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight('bold');
      delete HEAD_MEMO_[name];
      have = headerRow_(sh);
    }
    have.forEach(function (h, i) {
      if (TEXT_FIELDS[h]) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
    });
    ENSURED_[name] = true;
  }
  return sh;
}

function headerRow_(sh) {
  var key = sh.getName();
  if (HEAD_MEMO_[key]) return HEAD_MEMO_[key];
  var lc = sh.getLastColumn();
  if (lc < 1) return [];
  var h = sh.getRange(1, 1, 1, lc).getValues()[0].map(function (x) { return s_(x); });
  HEAD_MEMO_[key] = h;
  return h;
}

function cell_(x) {
  if (x instanceof Date) {
    if (isNaN(x.getTime())) return '';
    var t = Utilities.formatDate(x, TZ, 'HH:mm:ss');
    return t === '00:00:00' ? fmtDate_(x) : Utilities.formatDate(x, TZ, 'yyyy-MM-dd HH:mm');
  }
  return x;
}

/** Reads a tab into objects keyed by header name. Works on another spreadsheet when ss is given. */
function readTable_(name, ss) {
  if (!ss && MEMO_[name]) return MEMO_[name];
  var t = readTableRaw_(name, ss);
  if (!ss) MEMO_[name] = t;
  return t;
}

function readTableRaw_(name, ss) {
  var sh = ss ? ss.getSheetByName(name) : (HEADERS[name] ? sheet_(name) : ss_().getSheetByName(name));
  if (!sh) return { headers: [], rows: [], sheet: null };
  var v = sh.getDataRange().getValues();
  if (!v.length) return { headers: [], rows: [], sheet: sh };
  var h = v[0].map(function (x) { return s_(x); });
  var rows = [];
  for (var i = 1; i < v.length; i++) {
    var blank = true;
    for (var j = 0; j < v[i].length; j++) { if (v[i][j] !== '' && v[i][j] !== null) { blank = false; break; } }
    if (blank) continue;
    var o = { _row: i + 1 };
    for (var k = 0; k < h.length; k++) { if (h[k]) o[h[k]] = cell_(v[i][k]); }
    rows.push(o);
  }
  return { headers: h, rows: rows, sheet: sh };
}

function outVal_(k, v) {
  if (v === undefined || v === null) return '';
  if (DATE_FIELDS[k] && v !== '' && !(v instanceof Date)) return toDate_(v) || '';
  if (TEXT_FIELDS[k]) return String(v);
  return v;
}

function appendRows_(name, objs) {
  if (!objs || !objs.length) return;
  var sh = sheet_(name);
  var h = headerRow_(sh);
  var rows = objs.map(function (o) { return h.map(function (k) { return k ? outVal_(k, o[k]) : ''; }); });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, h.length).setValues(rows);
  forget_(name);
}

function updateRow_(name, row, patch) {
  var sh = sheet_(name);
  var h = headerRow_(sh);
  var cur = sh.getRange(row, 1, 1, h.length).getValues()[0];
  Object.keys(patch).forEach(function (k) {
    var i = h.indexOf(k);
    if (i >= 0) cur[i] = outVal_(k, patch[k]);
  });
  sh.getRange(row, 1, 1, h.length).setValues([cur]);
  forget_(name);
}

function deleteRows_(name, rows) {
  var sh = sheet_(name);
  rows.slice().sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
  forget_(name);
}

function audit_(me, action, table, id, before, after) {
  function j(x) { if (x === null || x === undefined) return ''; var t = JSON.stringify(x); return t.length > 45000 ? t.slice(0, 45000) + '…' : t; }
  appendRows_('AuditLog', [{ When: new Date(), Who: me ? me.email : 'owner', Action: action, Table: table, ID: id, Before: j(before), After: j(after) }]);
}

/* ---------- settings ---------- */

function settings_() {
  if (SETTINGS_MEMO_) return SETTINGS_MEMO_;
  var o = {};
  readTable_('Settings').rows.forEach(function (r) { if (s_(r.key)) o[s_(r.key)] = s_(r.value); });
  if (o.locked_through) o.locked_through = monthOf_(o.locked_through);
  SETTINGS_MEMO_ = o;
  return o;
}

function setSetting_(k, v) {
  var r = readTable_('Settings').rows.filter(function (x) { return s_(x.key) === k; })[0];
  if (r) updateRow_('Settings', r._row, { value: v });
  else appendRows_('Settings', [{ key: k, value: v }]);
}

var SETTING_NOTES = {
  framework_sheet_id: 'Mongrel | Terra Framework spreadsheet ID (from its URL, between /d/ and /edit). Dues and Mongrel\'s owners are read from it.',
  tracker_sheet_id: 'terra_tracker-admin spreadsheet ID. Project names are read from its Projects tab (Link 3).',
  locked_through: 'YYYY-MM. Entries in this month and earlier can only be changed by a Super Admin.',
  receipts_folder_id: 'Drive folder for receipt photos (made by setup).'
};

/* ---------- setup (owner only, safe to repeat) ---------- */

function setup() {
  ownerOnly_();
  ENSURE_ALL_ = true; // check every tab's headers and text formats (only setup does this)
  var ss = ss_();
  Object.keys(HEADERS).forEach(function (n) { sheet_(n); });

  var st = settings_();
  SETTING_KEYS.forEach(function (k) {
    if (!(k in st)) appendRows_('Settings', [{ key: k, value: '', note: SETTING_NOTES[k] || '' }]);
  });

  var addedCats = ensureCategories_();
  var addedAccts = ensureAccounts_();

  var owner = Session.getEffectiveUser().getEmail();
  if (!findUser_(owner)) {
    appendRows_('Users', [{ Email: owner, Name: 'Mongrel', Role: 'Super Admin', Active: true, DateAdded: new Date() }]);
  }

  ensureReceiptsFolder_();
  installNightly_();
  ensureActualsTick_(true);   // v1.9.0: the 5-minute safety net for MonthlyActuals

  var s1 = ss.getSheetByName('Sheet1');
  if (s1 && s1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(s1);

  rebuildActuals_();
  actualsBuilt_();
  writeBooksStatus_(null, false);   // v1.3.0
  // No pop-up here: run from the script editor, a pop-up waits in the spreadsheet tab until someone clicks OK,
  // and the run times out ("Exceeded maximum execution time"). The menu item shows the message instead.
  var msg = 'Mongrel Finance v' + APP_VERSION + ' is set up.' + (addedCats ? ' Added ' + addedCats + ' standard categories.' : '') +
    (addedAccts ? ' Added ' + addedAccts + ' starting accounts (type their opening balances in Setup > Accounts).' : '');
  Logger.log(msg);
  return msg;
}

/** Spreadsheet menu: run setup, then say so. */
function menuSetup() {
  ownerOnly_();
  var msg = setup();
  SpreadsheetApp.getUi().alert(msg);
}

function ensureReceiptsFolder_() {
  var id = settings_().receipts_folder_id;
  if (id) { try { DriveApp.getFolderById(id); return id; } catch (e) { } }
  var f = DriveApp.createFolder('Mongrel Finance receipts');
  setSetting_('receipts_folder_id', f.getId());
  return f.getId();
}

function installNightly_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'nightlyRebuild') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('nightlyRebuild').timeBased().atHour(2).everyDays(1).inTimezone(TZ).create();
}

/** Runs nightly: rebuilds MonthlyActuals and BooksStatus (v1.3.0), and clears expired sessions and links. */
function nightlyRebuild(e) {
  if (!isTriggerCall_(e)) ownerOnly_();
  var lock = LockService.getDocumentLock();
  lock.waitLock(60000);
  try { rebuildActuals_(); actualsBuilt_(); writeBooksStatus_(null, false); } finally { lock.releaseLock(); }
  clearExpired_();
  try { ensureActualsTick_(true); } catch (x) { }
}

function isTriggerCall_(e) {
  if (!e || !e.triggerUid) return false;
  return ScriptApp.getProjectTriggers().some(function (t) { return t.getUniqueId() === String(e.triggerUid); });
}

/**
 * The standard category list for Mongrel (from the MONGREL categories of Ge's old finance app, plus what a company needs).
 * Everything here can be renamed, moved, switched off or deleted in Setup > Categories, except the app's own (CAT).
 * Group "Project costs": the line must name a Terra Tracker project, and the project is sent to the Framework.
 */
function seedRows_() {
  var rows = [];
  function add(dir, group, cat, subs, actuals, needsProject, subActuals) {
    if (!subs.length) { rows.push([dir, group, cat, '', actuals, needsProject ? 'Y' : '', 'Y']); return; }
    subs.forEach(function (s) {
      var a = subActuals && (s in subActuals) ? subActuals[s] : actuals;
      rows.push([dir, group, cat, s, a, needsProject ? 'Y' : '', 'Y']);
    });
  }
  // Money out: operating (overhead)
  add('Out', 'Operating', 'Payroll', ['Principal\'s salary', '13th month', 'Contributions & tax remitted'], 'Salaries');
  add('Out', 'Operating', 'Office', ['Supplies', 'Meals & representation', 'Transport', 'Utilities', 'Repairs', 'Staff benefits', 'Fees & licenses'],
    'Other', false, { 'Supplies': 'Office supplies', 'Meals & representation': 'Representation', 'Transport': 'Transport', 'Utilities': 'Utilities',
      'Repairs': 'Repairs', 'Staff benefits': 'Staff welfare', 'Fees & licenses': 'Taxes & fees' });
  add('Out', 'Operating', 'Equipment', ['Hardware', 'External device', 'Others'], 'Equipment');
  add('Out', 'Operating', 'Software & web', ['Dropbox', 'Namecheap', 'Squarespace'], 'Software');
  add('Out', 'Operating', 'Marketing', ['Advertising'], 'Marketing');
  add('Out', 'Operating', 'Insurance', ['Studio', 'Health'], 'Insurance');
  add('Out', 'Operating', 'Professional fees', ['Accounting', 'Legal', 'Notarial'], 'Professional fees');
  add('Out', 'Operating', 'Taxes', ['Income tax', 'Percentage tax', 'VAT', 'DST', 'EWT remitted'], 'Taxes & fees', false, { 'EWT remitted': '' });
  add('Out', 'Operating', 'Bank charges', [], 'Other');
  add('Out', 'Operating', 'Other expenses', [], 'Other');
  // Money out: project costs (project required; sent to the Framework with the project)
  add('Out', 'Project costs', 'Consultants', [], 'Consultants', true);
  add('Out', 'Project costs', 'Design expenses', ['Printing', 'Meals', 'Transport', 'Others'], 'Design expenses', true);
  add('Out', 'Project costs', 'Reimbursables', [], 'Reimbursables', true);
  add('Out', 'Project costs', 'Partner shares', [], 'Partner shares', true);
  add('Out', 'Project costs', 'Bonuses', [], 'Bonuses', true);
  add('Out', 'Project costs', 'Principal\'s CA fee', [], 'CA fee', true);
  add('Out', 'Project costs', 'Referral fees', [], 'Referrals', true);
  // Money out: financing and inter-company (not sent to MonthlyActuals, except interest)
  add('Out', 'Financing out', CAT.LOAN_PRIN, [], '');
  add('Out', 'Financing out', CAT.LOAN_INT, [], 'Interest');
  add('Out', 'Financing out', CAT.DIV, [], '');
  add('Out', 'Financing out', CAT.CAP_OUT, [], '');
  add('Out', 'Financing out', 'Owner advance repaid', [], '');
  add('Out', 'Inter-company', CAT.RECHARGE_OUT, [], '');
  add('Out', 'Inter-company', CAT.IC_OUT, [], '');
  // Money in
  add('In', 'Money in', CAT.DESIGN_FEE, ['Signing / downpayment', 'Milestone', 'Change order', 'CA fee'], '', true);
  add('In', 'Money in', 'Client reimbursements', [], '', true);
  add('In', 'Money in', 'Refunds', [], '');
  add('In', 'Money in', 'Interest income', [], '');
  add('In', 'Money in', 'Other income', [], '');
  add('In', 'Inter-company', CAT.RECHARGE_IN, [], '');
  add('In', 'Inter-company', CAT.IC_IN, [], '');
  add('In', 'Financing in', CAT.LOAN_IN, [], '');
  add('In', 'Financing in', CAT.CAP_IN, [], '');
  add('In', 'Financing in', 'Owner advance received', [], '');
  return rows;
}

/** Adds any standard category or subcategory that is missing. Never changes or removes existing rows. */
function ensureCategories_() {
  var have = {};
  readTable_('Categories').rows.forEach(function (c) { have[lc_(c.Category) + '|' + lc_(c.Subcategory)] = 1; });
  var order = HEADERS.Categories;
  var missing = seedRows_().filter(function (r) { return !have[lc_(r[2]) + '|' + lc_(r[3])]; });
  if (!missing.length) return 0;
  var sh = sheet_('Categories');
  var h = headerRow_(sh);
  var out = missing.map(function (r) { return h.map(function (k) { var i = order.indexOf(k); return i >= 0 ? r[i] : ''; }); });
  sh.getRange(sh.getLastRow() + 1, 1, out.length, h.length).setValues(out);
  forget_('Categories');
  return missing.length;
}

/** Mongrel's starting accounts, added once (only when the Accounts tab is empty). Opening balances are typed in Setup. */
var SEED_ACCOUNTS = [['MONGREL BDO', 'Bank', 'BDO'], ['MONGREL UB', 'Bank', 'Union Bank'], ['MONGREL GCash', 'E-wallet', 'GCash'],
  ['MONGREL Cash', 'Cash', ''], ['MONGREL GoTyme', 'Bank', 'GoTyme'], ['MONGREL Maya', 'E-wallet', 'Maya']];

function ensureAccounts_() {
  if (readTable_('Accounts').rows.length) return 0;
  appendRows_('Accounts', SEED_ACCOUNTS.map(function (a) {
    return { AccountID: newId_('ACC'), Name: a[0], Type: a[1], Bank: a[2], OpeningBalance: '', OpeningDate: '2027-01-01', Active: true, Note: '' };
  }));
  return SEED_ACCOUNTS.length;
}

/* ---------- the owner's spreadsheet menu ---------- */

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('Mongrel Finance')
      .addItem('Set web app link…', 'menuSetWebAppUrl')
      .addItem('Send a sign-in link…', 'menuSendLink')
      .addItem('Who has signed in', 'menuWhoSignedIn')
      .addItem('Sign everyone out', 'menuSignEveryoneOut')
      .addSeparator()
      .addItem('Run setup (safe to repeat)', 'menuSetup')
      .addItem('Rebuild MonthlyActuals now', 'menuRebuildActuals')
      .addToUi();
  } catch (e) { }
}

function menuSetWebAppUrl() {
  ownerOnly_();
  var ui = SpreadsheetApp.getUi();
  var cur = PropertiesService.getScriptProperties().getProperty('WEBAPP_URL') || '';
  // v1.4.0: the Terra Apps page (contract Link 10), or a web app URL (/exec, or /dev on a first try). Sign-in links are built from it (…?invite=).
  var r = ui.prompt('Web app link', 'Paste the address people open Mongrel Finance at: the Terra Apps page ' +
    '(https://terrakonstrukt.github.io/terra-apps/mongrel-finance/) or the web app URL (it ends in /exec, or /dev while trying it).' + (cur ? '\nNow: ' + cur : ''), ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var url = s_(r.getResponseText());
  // Mongrel Finance: /dev is accepted too, so a first install can be tried on the Test deployment (only the owner can open /dev).
  if (!/^https:\/\/script\.google\.com\/.+\/(exec|dev)$/.test(url) && !/^https:\/\/[a-z0-9-]+\.github\.io\/[A-Za-z0-9._\/-]*\/$/.test(url)) {
    ui.alert('That is not a Mongrel Finance link. Use the Terra Apps page (https://<name>.github.io/terra-apps/mongrel-finance/, ending in /) or the web app URL (https://script.google.com/\u2026/exec).'); return;
  }
  PropertiesService.getScriptProperties().setProperty('WEBAPP_URL', url);
  ui.alert('Saved. Sign-in links will use:\n' + url);
}

function menuSendLink() {
  ownerOnly_();
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Send a sign-in link', 'Email of the person (they must be in Users and Active):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  try {
    var res = sendLink_(s_(r.getResponseText()));
    ui.alert((res.emailed ? 'Emailed to ' + res.email + '.' : 'Could not email it (' + res.error + ').') +
      '\n\nThe link (valid 7 days, works once):\n' + res.url);
  } catch (e) { ui.alert(e.message); }
}

function menuWhoSignedIn() {
  ownerOnly_();
  var lines = readTable_('Users').rows.filter(function (u) { return isYes_(u.Active); }).map(function (u) {
    return u.Email + ' (' + u.Role + '): ' + (s_(u.PassHash) ? 'password set ' + (u.PassSetDate || '') : 'no password yet') +
      (u.LastLogin ? ', last signed in ' + u.LastLogin : '');
  });
  SpreadsheetApp.getUi().alert('Who has signed in', lines.join('\n') || 'Nobody yet.', SpreadsheetApp.getUi().ButtonSet.OK);
}

function menuSignEveryoneOut() {
  ownerOnly_();
  var p = PropertiesService.getScriptProperties();
  var n = 0;
  Object.keys(p.getProperties()).forEach(function (k) { if (k.indexOf('sess_') === 0) { p.deleteProperty(k); n++; } });
  SpreadsheetApp.getUi().alert('Ended ' + n + ' session(s). Passwords are unchanged.');
}

function menuRebuildActuals() {
  ownerOnly_();
  var n = rebuildActuals_();
  actualsBuilt_();
  SpreadsheetApp.getUi().alert('MonthlyActuals rebuilt: ' + n + ' row(s).');
}

/* ---------- page ---------- */

function doGet(e) {
  var t = HtmlService.createTemplateFromFile('Index');
  t.invite = s_(e && e.parameter && e.parameter.invite).replace(/[^A-Za-z0-9]/g, '').slice(0, 80);
  t.version = APP_VERSION;
  return t.evaluate()
    .setTitle('Mongrel Finance')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // v1.3.2: lets Terra Launcher show the app (contract Link 10)
}

/**
 * v1.4.0: the Terra Apps site (GitHub Pages, contract Link 10). Its page sends {token, fn, args} as text/plain (no CORS
 * preflight); this passes it straight to api_call, the one way in, and returns api_call's JSON text. Nothing else is
 * reachable through it: without a valid session api_call runs only the sign-in steps, exactly as for the old page.
 */
function doPost(e) {
  var req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {}; } catch (err) { req = {}; }
  var args = req.args && typeof req.args === 'object' && !Array.isArray(req.args) ? req.args : {};
  var out = api_call(s_(req.token), s_(req.fn), args);
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.JSON);
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }
