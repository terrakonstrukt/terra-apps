/**
 * Mongrel Finance v1.0.0 — Data.gs (from Terra Finance v1.14.0)
 * Start-up data, setup lists (accounts, categories, parties, settings), transactions and their lines,
 * receipts, and loans / capital / dividends.
 */

// VAT (v1.4; kept here from v1.5.1): line amounts are gross; VAT is worked out as amount × rate ÷ (1 + rate) unless the line is ticked Non-VAT.
var VAT_RATE = 0.12;
// Categories and groups that start as Non-VAT on a new line (the tick can still be changed).
var NONVAT_GROUPS = ['Financing out', 'Financing in', 'Inter-company'];
var NONVAT_CATS = ['Payroll', 'Taxes', 'Interest income', 'Insurance', 'Partner shares', 'Bonuses', 'Principal\'s CA fee'];


/* ---------- start-up ---------- */

function bootApi_(me) {
  var st = settings_();
  return {
    me: me, version: APP_VERSION,
    accounts: readTable_('Accounts').rows.map(acctOut_),
    categories: readTable_('Categories').rows.map(stripRow_),
    parties: readTable_('Parties').rows.map(stripRow_),
    projects: trackerProjects_(),
    owners: mongrelOwners_(),
    settings: me.perms.settings ? pick_(st, SETTING_KEYS) : {},
    lockedThrough: st.locked_through || '',
    actuals: actualsStatus_(),
    system: CAT, vat: { rate: VAT_RATE, nonVatGroups: NONVAT_GROUPS, nonVatCats: NONVAT_CATS }, methods: METHODS, roles: Object.keys(ROLES), accountTypes: ACCOUNT_TYPES, partyTypes: PARTY_TYPES
  };
}

/** v1.9.0: just the setup lists, after a change to one of them (instead of reloading everything). */
function lists_() {
  forget_('Accounts'); forget_('Categories'); forget_('Parties');
  return {
    accounts: readTable_('Accounts').rows.map(acctOut_),
    categories: readTable_('Categories').rows.map(stripRow_),
    parties: readTable_('Parties').rows.map(stripRow_)
  };
}
function listsApi_(me) { return lists_(); }

function refreshLinksApi_(me) {
  CacheService.getScriptCache().removeAll(['tracker_projects', 'mongrel_owners', 'project_terms', 'dues_cache']);
  return { projects: trackerProjects_(), owners: mongrelOwners_(), terms: projectTerms_().warning || '' };
}

/* ---------- accounts ---------- */

function acctOut_(r) {
  return {
    AccountID: s_(r.AccountID), Name: s_(r.Name), Type: s_(r.Type), Bank: s_(r.Bank), Last4: s_(r.Last4),
    Custodian: s_(r.Custodian), OpeningBalance: r.OpeningBalance === '' ? '' : num_(r.OpeningBalance),
    OpeningDate: s_(r.OpeningDate), Active: isYes_(r.Active), Note: s_(r.Note)
  };
}

function acctIndex_() {
  var o = {};
  readTable_('Accounts').rows.forEach(function (r) { var a = acctOut_(r); o[a.Name] = a; if (a.AccountID) o[a.AccountID] = a; });
  return o;
}

function nameUsed_(field, value) {
  var v = lc_(value);
  return readTable_('Transactions').rows.some(function (t) {
    return field === 'Account' ? (lc_(t.Account) === v || lc_(t.ToAccount) === v) : lc_(t[field]) === v;
  });
}

function saveAccountApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var name = s_(a.Name);
    if (!name) throw new Error('Give the account a name.');
    if (ACCOUNT_TYPES.indexOf(s_(a.Type)) < 0) throw new Error('Choose a type.');
    var last4 = s_(a.Last4).replace(/\D/g, '').slice(-4);
    var rows = readTable_('Accounts').rows;
    var cur = s_(a.AccountID) ? rows.filter(function (r) { return s_(r.AccountID) === s_(a.AccountID); })[0] : null;
    if (rows.some(function (r) { return lc_(r.Name) === lc_(name) && r !== cur; })) throw new Error('Another account has that name.');
    var od = s_(a.OpeningDate) ? toDate_(a.OpeningDate) : '';
    if (s_(a.OpeningDate) && !od) throw new Error('Opening date is not a valid date.');
    var patch = {
      Name: name, Type: s_(a.Type), Bank: s_(a.Bank), Last4: last4, Custodian: s_(a.Custodian),
      OpeningBalance: s_(a.OpeningBalance) === '' ? '' : r2_(num_(a.OpeningBalance)), OpeningDate: od ? fmtDate_(od) : '',
      Active: a.Active === true || isYes_(a.Active), Note: s_(a.Note)
    };
    if (cur) {
      var renamedN = 0;
      if (s_(cur.Name) !== name) {
        // Mongrel Finance: renamed everywhere (entries, transfers, reconciliations).
        var old = lc_(cur.Name);
        var tx = rewriteCells_('Transactions', ['Account', 'ToAccount'], function (r, k) { return lc_(r[k]) === old; }, name, true);
        lockedGuard_(me, tx.txnIds);
        renamedN = rewriteCells_('Transactions', ['Account', 'ToAccount'], function (r, k) { return lc_(r[k]) === old; }, name).txnIds.length;
        rewriteCells_('Reconciliations', ['Account'], function (r) { return lc_(r.Account) === old; }, name);
        if (renamedN) markActualsDirty_();
      }
      updateRow_('Accounts', cur._row, patch);
      audit_(me, 'edit', 'Accounts', cur.AccountID, stripRow_(cur), Object.assign({ entriesRenamed: renamedN }, patch));
      return { id: cur.AccountID, renamed: renamedN, lists: lists_() };
    }
    var id = newId_('ACC');
    patch.AccountID = id;
    appendRows_('Accounts', [patch]);
    audit_(me, 'add', 'Accounts', id, null, patch);
    return { id: id, lists: lists_() };
  });
}

/**
 * Deletes an account. Unused: deleted. Used: without a.mergeInto returns { used: n } and changes nothing;
 * with a.mergeInto (another account's name), its entries move to that account first (Mongrel Finance).
 */
function deleteAccountApi_(me, a) {
  need_(me, 'settings');
  return withLock_(function () {
    var rows = readTable_('Accounts').rows;
    var cur = rows.filter(function (r) { return s_(r.AccountID) === s_(a.AccountID); })[0];
    if (!cur) throw new Error('Account not found.');
    var old = lc_(cur.Name);
    var hit = function (r, k) { return lc_(r[k]) === old; };
    var used = rewriteCells_('Transactions', ['Account', 'ToAccount'], hit, '', true);
    var moved = 0;
    if (used.txnIds.length) {
      if (!s_(a.mergeInto)) return { used: used.txnIds.length };
      var into = rows.filter(function (r) { return lc_(r.Name) === lc_(a.mergeInto) && r !== cur; })[0];
      if (!into) throw new Error('Pick the account to move the entries to.');
      var both = readTable_('Transactions').rows.some(function (t) {
        return t.Type === 'Transfer' && ((lc_(t.Account) === old && lc_(t.ToAccount) === lc_(into.Name)) || (lc_(t.ToAccount) === old && lc_(t.Account) === lc_(into.Name)));
      });
      if (both) throw new Error('Some transfers go between these two accounts, so they can\'t be merged. Void those transfers first.');
      if (num_(cur.OpeningBalance) !== 0) throw new Error('This account has an opening balance of ' + r2_(cur.OpeningBalance) + '. Add it to ' + into.Name + '\'s opening balance and set this one to 0 first, so no money goes missing.');
      lockedGuard_(me, used.txnIds);
      moved = rewriteCells_('Transactions', ['Account', 'ToAccount'], hit, s_(into.Name)).txnIds.length;
      markActualsDirty_();
    }
    var recs = readTable_('Reconciliations').rows.filter(function (r) { return lc_(r.Account) === old; });
    deleteRows_('Reconciliations', recs.map(function (r) { return r._row; }));
    deleteRows_('Accounts', [cur._row]);
    audit_(me, 'delete', 'Accounts', cur.AccountID, stripRow_(cur), moved ? { movedEntries: moved, to: s_(a.mergeInto), reconciliationsRemoved: recs.length } : null);
    return { moved: moved, lists: lists_() };
  });
}

/* ---------- categories ---------- */

function catRows_() { return readTable_('Categories').rows; }

/**
 * Repair (from Terra Finance v1.7.1): a subcategory whose group differs from its category's takes its category's group,
 * MonthlyActuals name and project rule, so it reaches the Framework the same way. For a project cost (a category that
 * needs a project) the MonthlyActuals name and project rule must match too. Returns how many rows were fixed.
 */

function repairSubcats_() {
  var cats = catRows_(), fixed = 0;
  cats.forEach(function (c) {
    if (!s_(c.Subcategory)) return;
    var p = catParent_(cats, c.Category, c);
    if (!p) return;
    // Fix it when its group differs, or when its category is a project cost and it doesn't send the same name with
    // the project. Other subcategories may send different names on purpose (e.g. Office > Supplies, remittances).
    var build = isYes_(p.NeedsProject) && s_(p.Direction) === 'Out' && !!s_(p.ActualsCategory);
    var off = s_(p.Group) !== s_(c.Group) ||
      (build && (s_(c.ActualsCategory) !== s_(p.ActualsCategory) || isYes_(c.NeedsProject) !== isYes_(p.NeedsProject)));
    if (!off) return;
    updateRow_('Categories', c._row, { Category: s_(p.Category), Group: s_(p.Group), ActualsCategory: s_(p.ActualsCategory), NeedsProject: isYes_(p.NeedsProject) ? 'Y' : '' });
    fixed++;
  });
  if (fixed) forget_('Categories');
  return fixed;
}

/**
 * The row that stands for a category's settings: its plain row (no subcategory) if there is one, otherwise the
 * setting (group, MonthlyActuals name, project rule) shared by most of its other subcategories, when at least two agree.
 */
function catParent_(cats, cat, except) {
  var rows = cats.filter(function (x) { return lc_(x.Category) === lc_(cat) && x !== except; });
  var plain = rows.filter(function (x) { return !s_(x.Subcategory); })[0];
  if (plain) return plain;
  var tally = {}, best = null;
  rows.forEach(function (x) {
    var k = s_(x.Group) + '|' + s_(x.ActualsCategory) + '|' + (isYes_(x.NeedsProject) ? 'Y' : '');
    tally[k] = (tally[k] || 0) + 1;
    if (!best || tally[k] > tally[best.k]) best = { k: k, row: x };
  });
  return best && tally[best.k] >= 2 ? best.row : null;
}

function catFind_(cats, cat, sub) {
  var rows = cats.filter(function (c) { return lc_(c.Category) === lc_(cat); });
  if (!rows.length) return null;
  if (s_(sub)) return rows.filter(function (c) { return lc_(c.Subcategory) === lc_(sub); })[0] || null;
  return rows.filter(function (c) { return !s_(c.Subcategory); })[0] || rows[0];
}

function isSystemCat_(name) {
  return Object.keys(CAT).some(function (k) { return lc_(CAT[k]) === lc_(name); });
}

/* ---------- renaming and merging (Mongrel Finance) ---------- */
// Terra Finance refuses to rename a category, account or party once entries use it. Mongrel Finance renames it
// everywhere instead: every cell that carries the old name is rewritten in one write per column, and the AuditLog keeps
// what changed. Lines in locked months can only be changed by someone with the settings permission (Super Admin).

/** Txn ids in locked months, as a lookup, or null when nothing is locked. */
function lockedTxns_() {
  var lt = settings_().locked_through;
  if (!lt) return null;
  var o = {};
  readTable_('Transactions').rows.forEach(function (t) { if (monthOf_(t.Date) && monthOf_(t.Date) <= lt) o[s_(t.TxnID)] = 1; });
  return o;
}

function lockedGuard_(me, txnIds) {
  if (me.perms.settings) return;
  var locked = lockedTxns_();
  if (!locked) return;
  var n = txnIds.filter(function (id) { return locked[id]; }).length;
  if (n) throw new Error(n + ' entr' + (n > 1 ? 'ies' : 'y') + ' using it ' + (n > 1 ? 'are' : 'is') + ' in a locked month (through ' + settings_().locked_through + '). Ask a Super Admin.');
}

/**
 * Rewrites cells in one tab. cols: column names; hit(rowValues, colName) says whether that cell changes; to: new value.
 * Returns { count, txnIds } (txnIds from the TxnID column when the tab has one).
 */
function rewriteCells_(table, cols, hit, to, dry) {
  var sh = sheet_(table), h = headerRow_(sh), last = sh.getLastRow();
  var out = { count: 0, txnIds: [] };
  if (last < 2) return out;
  var all = sh.getRange(2, 1, last - 1, h.length).getValues();
  var tix = h.indexOf('TxnID'), seen = {};
  cols.forEach(function (name) {
    var ci = h.indexOf(name);
    if (ci < 0) return;
    var changed = false;
    var col = all.map(function (r) {
      var rowObj = {}; h.forEach(function (k, i) { rowObj[k] = r[i]; });
      if (hit(rowObj, name)) {
        changed = true; out.count++;
        if (tix >= 0 && !seen[s_(r[tix])]) { seen[s_(r[tix])] = 1; out.txnIds.push(s_(r[tix])); }
        return [typeof to === 'function' ? to(rowObj, name) : to];
      }
      return [r[ci]];
    });
    if (changed && !dry) sh.getRange(2, ci + 1, col.length, 1).setValues(col);
  });
  if (!dry) forget_(table);
  return out;
}

/**
 * Renames a category everywhere (when cat differs: every Categories row of that category and every line), and/or one
 * subcategory (when sub differs: that subcategory's lines). Returns how many entry lines changed.
 */
function renameCatEverywhere_(me, cur, cat, sub) {
  var oldCat = s_(cur.Category), oldSub = s_(cur.Subcategory);
  var catChanged = cat !== oldCat, subChanged = sub !== oldSub;
  var inCat = function (l) { return lc_(l.Category) === lc_(oldCat); };
  var hit = function (l, k) {
    if (k === 'Category') return catChanged && inCat(l);
    return subChanged && inCat(l) && !!oldSub && lc_(l.Subcategory) === lc_(oldSub);
  };
  var cols = [].concat(catChanged ? ['Category'] : [], subChanged ? ['Subcategory'] : []);
  if (!cols.length) return 0;
  var dry = rewriteCells_('TxnLines', cols, hit, '', true);
  lockedGuard_(me, dry.txnIds);
  var res = dry.count ? rewriteCells_('TxnLines', cols, hit, function (l, k) { return k === 'Category' ? cat : sub; }) : { count: 0 };
  if (catChanged) rewriteCells_('Categories', ['Category'], function (r) { return lc_(r.Category) === lc_(oldCat); }, cat);
  return res.count;
}

function saveCategoryApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var dir = s_(a.Direction), cat = s_(a.Category), sub = s_(a.Subcategory);
    if (dir !== 'In' && dir !== 'Out') throw new Error('Direction must be In or Out.');
    if (!cat) throw new Error('Enter a category name.');
    var rows = catRows_();
    var orig = a.orig || null;
    var cur = orig ? rows.filter(function (r) { return lc_(r.Category) === lc_(orig.Category) && lc_(r.Subcategory) === lc_(orig.Subcategory); })[0] : null;
    if (orig && !cur) throw new Error('Category not found.');
    var clash = rows.filter(function (r) { return lc_(r.Category) === lc_(cat) && lc_(r.Subcategory) === lc_(sub) && r !== cur; })[0];
    if (clash) throw new Error('That category and subcategory already exist.');
    var sibling = rows.filter(function (r) { return lc_(r.Category) === lc_(cat) && r !== cur; })[0];
    if (sibling && s_(sibling.Direction) !== dir && !(cur && lc_(sibling.Category) === lc_(cur.Category))) throw new Error('"' + cat + '" is already a money-' + lc_(sibling.Direction) + ' category.');
    var patch = {
      Direction: dir, Group: s_(a.Group), Category: cat, Subcategory: sub, ActualsCategory: s_(a.ActualsCategory),
      NeedsProject: isYes_(a.NeedsProject) ? 'Y' : '', Active: (a.Active === true || isYes_(a.Active)) ? 'Y' : ''
    };
    if (cur) {
      var catChanged = cat !== s_(cur.Category), subChanged = sub !== s_(cur.Subcategory);
      if (isSystemCat_(cur.Category) && (catChanged || dir !== s_(cur.Direction) || !patch.Active)) {
        throw new Error('"' + cur.Category + '" is used by the app itself. You can change its group, subcategories and actuals name, but not rename it, change its direction or switch it off.');
      }
      if (catChanged && lc_(cat) !== lc_(cur.Category) && rows.some(function (r) { return lc_(r.Category) === lc_(cat); })) {
        throw new Error('"' + cat + '" is already a category. To move these entries into it, use Delete and pick it as the place to move them.');
      }
      if (!s_(cur.Subcategory) && sub) throw new Error('This row is the category itself. To add a subcategory, use + Add instead.');
      if (s_(cur.Subcategory) && !sub) throw new Error('Give the subcategory a name (to remove it, use Delete).');
      if (dir !== s_(cur.Direction)) {
        var usedBy = readTable_('TxnLines').rows.some(function (l) { return lc_(l.Category) === lc_(cur.Category); });
        if (usedBy) throw new Error('Entries use this category, so it can\'t switch between money in and money out.');
      }
      // Mongrel Finance: renaming is allowed even when entries use it; every line follows the new name.
      var moved = renameCatEverywhere_(me, cur, cat, sub);
      updateRow_('Categories', cur._row, patch);
      audit_(me, 'edit', 'Categories', cat + (sub ? ' > ' + sub : ''), stripRow_(cur), Object.assign({ linesRenamed: moved }, patch));
    } else {
      // A new subcategory of an existing category takes that category's group, MonthlyActuals name and project rule (v1.6),
      // so "Design expenses > X" stays a project cost and keeps its project, whatever the add form said.
      var parent = catParent_(rows, cat, null) || sibling;
      if (parent) {
        patch.Category = s_(parent.Category); patch.Group = s_(parent.Group); patch.ActualsCategory = s_(parent.ActualsCategory);
        patch.NeedsProject = isYes_(parent.NeedsProject) ? 'Y' : '';
      }
      appendRows_('Categories', [patch]);
      audit_(me, 'add', 'Categories', cat + (sub ? ' > ' + sub : ''), null, patch);
    }
    markActualsDirty_();
    return { lists: lists_() };
  });
}

/**
 * Deletes a category row. Deleting a category (blank subcategory) also deletes its subcategories.
 * If entries use it: without a.moveTo, returns { used: n } and changes nothing; with a.moveTo ("Category" or
 * "Category > Subcategory", same direction), moves those lines there first, then deletes (v1.6).
 */
function deleteCategoryApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var rows = catRows_();
    var cur = rows.filter(function (r) { return lc_(r.Category) === lc_(a.Category) && lc_(r.Subcategory) === lc_(a.Subcategory); })[0];
    if (!cur) throw new Error('Category not found.');
    var whole = !s_(cur.Subcategory);
    if (isSystemCat_(cur.Category) && whole) throw new Error('"' + cur.Category + '" is used by the app itself and can\'t be deleted.');
    var hit = function (l) { return lc_(l.Category) === lc_(cur.Category) && (whole || lc_(l.Subcategory) === lc_(cur.Subcategory)); };
    var L = readTable_('TxnLines');
    var usedRows = L.rows.filter(hit);
    var target = null;
    if (usedRows.length) {
      if (!s_(a.moveTo)) return { used: usedRows.length };
      var mt = s_(a.moveTo).split(' > ');
      target = rows.filter(function (r) { return lc_(r.Category) === lc_(mt[0]) && lc_(r.Subcategory) === lc_(mt[1] || ''); })[0]
        || (mt.length < 2 ? rows.filter(function (r) { return lc_(r.Category) === lc_(mt[0]); })[0] : null);
      if (!target) throw new Error('Pick a category to move the entries to.');
      if (s_(target.Direction) !== s_(cur.Direction)) throw new Error('Move them to a money-' + lc_(cur.Direction) + ' category.');
      if (lc_(target.Category) === lc_(cur.Category) && (whole || lc_(target.Subcategory) === lc_(cur.Subcategory))) throw new Error('Pick a different category to move them to.');
      // Lines in locked months: only someone who can change settings (Super Admin) may move them.
      var lt = settings_().locked_through;
      if (lt && !me.perms.settings) {
        var dates = {};
        readTable_('Transactions').rows.forEach(function (t) { dates[s_(t.TxnID)] = monthOf_(t.Date); });
        if (usedRows.some(function (l) { return dates[s_(l.TxnID)] && dates[s_(l.TxnID)] <= lt; })) throw new Error('Some of these entries are in locked months. Ask a Super Admin.');
      }
      var sh = sheet_('TxnLines'), h = headerRow_(sh), ci = h.indexOf('Category'), si = h.indexOf('Subcategory'), last = sh.getLastRow();
      var rng = sh.getRange(2, 1, last - 1, h.length), v = rng.getValues();
      var newSub = mt.length > 1 ? s_(target.Subcategory) : '';
      v.forEach(function (r) {
        if (lc_(r[ci]) === lc_(cur.Category) && (whole || lc_(r[si]) === lc_(cur.Subcategory))) { r[ci] = s_(target.Category); r[si] = newSub; }
      });
      rng.setValues(v);
      forget_('TxnLines');
    }
    var del = whole ? rows.filter(function (r) { return lc_(r.Category) === lc_(cur.Category); }) : [cur];
    deleteRows_('Categories', del.map(function (r) { return r._row; }));
    audit_(me, 'delete', 'Categories', cur.Category + (whole ? '' : ' > ' + cur.Subcategory), del.map(stripRow_),
      target ? { movedLines: usedRows.length, to: s_(a.moveTo) } : null);
    if (usedRows.length) markActualsDirty_();
    return { deleted: del.length, moved: usedRows.length, lists: lists_() };
  });
}

/* ---------- parties ---------- */

function savePartyApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var name = s_(a.Name);
    if (!name) throw new Error('Enter a name.');
    var rows = readTable_('Parties').rows;
    var cur = s_(a.PartyID) ? rows.filter(function (r) { return s_(r.PartyID) === s_(a.PartyID); })[0] : null;
    if (rows.some(function (r) { return lc_(r.Name) === lc_(name) && r !== cur; })) throw new Error('Someone with that name is already in the list.');
    var patch = { Name: name, Type: s_(a.Type), TIN: s_(a.TIN), Contact: s_(a.Contact), Active: (a.Active === true || isYes_(a.Active)) ? 'Y' : '', Note: s_(a.Note) };
    if (cur) {
      var renamedN = 0;
      if (s_(cur.Name) !== name) {
        // Mongrel Finance: renamed on every entry (and as a lender on Loans).
        var old = lc_(cur.Name);
        var tx = rewriteCells_('Transactions', ['Party'], function (r) { return lc_(r.Party) === old; }, name, true);
        lockedGuard_(me, tx.txnIds);
        renamedN = rewriteCells_('Transactions', ['Party'], function (r) { return lc_(r.Party) === old; }, name).count;
        rewriteCells_('Loans', ['lender'], function (r) { return lc_(r.lender) === old; }, name);
      }
      updateRow_('Parties', cur._row, patch);
      audit_(me, 'edit', 'Parties', cur.PartyID, stripRow_(cur), Object.assign({ entriesRenamed: renamedN }, patch));
      return { id: cur.PartyID, renamed: renamedN, lists: lists_() };
    }
    var id = newId_('PTY');
    patch.PartyID = id;
    appendRows_('Parties', [patch]);
    audit_(me, 'add', 'Parties', id, null, patch);
    return { id: id, lists: lists_() };
  });
}

/** Deletes a party; with a.mergeInto, its entries move to that name first (Mongrel Finance). */
function deletePartyApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var rows = readTable_('Parties').rows;
    var cur = rows.filter(function (r) { return s_(r.PartyID) === s_(a.PartyID); })[0];
    if (!cur) throw new Error('Not found.');
    var old = lc_(cur.Name), hit = function (r) { return lc_(r.Party) === old; };
    var used = rewriteCells_('Transactions', ['Party'], hit, '', true);
    var lent = readTable_('Loans').rows.some(function (r) { return lc_(r.lender) === old; });
    var moved = 0;
    if (used.count || lent) {
      if (!s_(a.mergeInto)) return { used: used.count, lender: lent };
      var into = rows.filter(function (r) { return lc_(r.Name) === lc_(a.mergeInto) && r !== cur; })[0];
      if (!into) throw new Error('Pick the name to move the entries to.');
      lockedGuard_(me, used.txnIds);
      moved = rewriteCells_('Transactions', ['Party'], hit, s_(into.Name)).count;
      rewriteCells_('Loans', ['lender'], function (r) { return lc_(r.lender) === old; }, s_(into.Name));
    }
    deleteRows_('Parties', [cur._row]);
    audit_(me, 'delete', 'Parties', cur.PartyID, stripRow_(cur), moved || lent ? { movedEntries: moved, to: s_(a.mergeInto) } : null);
    return { moved: moved, lists: lists_() };
  });
}

function ensureParties_(names, type) {
  var have = {};
  readTable_('Parties').rows.forEach(function (r) { have[lc_(r.Name)] = 1; });
  var add = [];
  names.forEach(function (n) {
    n = s_(n);
    if (n && !have[lc_(n)]) { have[lc_(n)] = 1; add.push({ PartyID: newId_('PTY'), Name: n, Type: type || 'Other', Active: 'Y', Note: 'Added from an entry' }); }
  });
  appendRows_('Parties', add);
}

/* ---------- settings ---------- */

function saveSettingsApi_(me, a) {
  need_(me, 'settings');
  return withLock_(function () {
    var before = settings_();
    ['framework_sheet_id', 'tracker_sheet_id', 'receipts_folder_id'].forEach(function (k) {
      if (!(k in a)) return;
      var v = s_(a[k]);
      var m = v.match(/\/d\/([A-Za-z0-9_-]{20,})/) || v.match(/\/folders\/([A-Za-z0-9_-]{20,})/);
      if (m) v = m[1];
      if (v && !/^[A-Za-z0-9_-]{20,}$/.test(v)) throw new Error(k + ' doesn\'t look like a Google ID.');
      if (v && k !== 'receipts_folder_id') { try { SpreadsheetApp.openById(v); } catch (e) { throw new Error('Could not open the spreadsheet for ' + k + ': ' + e.message); } }
      if (v && k === 'receipts_folder_id') { try { DriveApp.getFolderById(v); } catch (e) { throw new Error('Could not open that Drive folder.'); } }
      setSetting_(k, v);
    });
    CacheService.getScriptCache().removeAll(['tracker_projects', 'terra_owners']);
    audit_(me, 'edit', 'Settings', '', pick_(before, SETTING_KEYS), a);
    return pick_(settings_(), SETTING_KEYS);
  });
}

/* ---------- transactions ---------- */

function lockCheck_(me, date) {
  var lt = settings_().locked_through;
  if (lt && monthOf_(date) && monthOf_(date) <= lt && me.role !== 'Super Admin') {
    throw new Error('Months up to ' + lt + ' are locked. Ask a Super Admin to make this change.');
  }
}

/** Checks an entry and returns it cleaned up. Throws a plain-language error when something is wrong. */
function normalizeTxn_(t, cats, accts) {
  var type = s_(t.Type);
  if (['In', 'Out', 'Transfer'].indexOf(type) < 0) throw new Error('Choose In, Out or Transfer.');
  var d = toDate_(t.Date);
  if (!d) throw new Error('Enter a valid date.');
  var acct = accts[s_(t.Account)];
  if (!acct) throw new Error('Choose an account' + (s_(t.Account) ? ' ("' + s_(t.Account) + '" isn\'t one).' : '.'));
  var out = {
    Date: fmtDate_(d), Type: type, Account: acct.Name, ToAccount: '', Party: s_(t.Party), Description: s_(t.Description),
    RefNo: s_(t.RefNo), Method: s_(t.Method), ReceiptURL: s_(t.ReceiptURL), lines: []
  };
  if (type === 'Transfer') {
    var to = accts[s_(t.ToAccount)];
    if (!to) throw new Error('Choose the account the money went to.');
    if (to.Name === acct.Name) throw new Error('A transfer needs two different accounts.');
    var amt = r2_(t.Amount);
    if (!(amt > 0)) throw new Error('Enter the amount transferred.');
    out.ToAccount = to.Name;
    out.Amount = amt;
    return out;
  }
  var lines = (t.lines || []).filter(function (l) { return s_(l.Category) || s_(l.Amount) || s_(l.Qty); });
  if (!lines.length) throw new Error('Add at least one line.');
  var gross = 0, wh = 0;
  lines.forEach(function (l, i) {
    var n = 'Line ' + (i + 1) + ': ';
    if (!s_(l.Category)) throw new Error(n + 'choose a category.');
    var c = catFind_(cats, l.Category, l.Subcategory);
    if (!c) {
      if (catFind_(cats, l.Category, '')) throw new Error(n + '"' + s_(l.Subcategory) + '" isn\'t a subcategory of ' + s_(l.Category) + '.');
      throw new Error(n + '"' + s_(l.Category) + '" isn\'t a category.');
    }
    if (s_(c.Direction) !== type) throw new Error(n + '"' + c.Category + '" is a money-' + lc_(c.Direction) + ' category.');
    var qty = num_(l.Qty), uc = num_(l.UnitCost);
    var amt = s_(l.Amount) === '' ? r2_(qty * uc) : r2_(l.Amount);
    if (!amt) throw new Error(n + 'enter an amount.');
    var w = r2_(l.Withheld);
    if (w < 0) throw new Error(n + 'withheld tax can\'t be negative.');
    var proj = s_(l.ProjectName);
    if (isYes_(c.NeedsProject) && !proj) throw new Error(n + c.Category + ' needs a project.');
    out.lines.push({
      Category: s_(c.Category), Subcategory: s_(l.Subcategory) ? s_(c.Subcategory) : '', ProjectName: proj,
      Description: s_(l.Description), Qty: s_(l.Qty) === '' ? '' : qty, Unit: s_(l.Unit), UnitCost: s_(l.UnitCost) === '' ? '' : uc,
      Amount: amt, VAT: s_(l.VAT) === '' ? '' : r2_(l.VAT), Withheld: w || '', Note: s_(l.Note)
    });
    gross += amt; wh += w;
  });
  out.Amount = r2_(gross - wh);
  if (!(out.Amount > 0)) throw new Error('The total paid must be more than zero.');
  return out;
}

function txnRowPatch_(c) {
  return { Date: c.Date, Type: c.Type, Account: c.Account, ToAccount: c.ToAccount, Amount: c.Amount, Party: c.Party,
    Description: c.Description, RefNo: c.RefNo, Method: c.Method, ReceiptURL: c.ReceiptURL };
}

function settledByTxn_() {
  var o = {};
  readTable_('Settlements').rows.forEach(function (s) { o[s_(s.TxnID)] = r2_((o[s_(s.TxnID)] || 0) + num_(s.Amount)); });
  return o;
}

function replaceLines_(txnId, lines) {
  var old = readTable_('TxnLines').rows.filter(function (l) { return s_(l.TxnID) === txnId; }).map(function (l) { return l._row; });
  deleteRows_('TxnLines', old);
  appendRows_('TxnLines', lines.map(function (l, i) { return Object.assign({ LineID: txnId + '-' + (i + 1), TxnID: txnId }, l); }));
}

/** Writes a new entry, or replaces an existing one. Used by every screen that moves money. */
function writeTxn_(me, t, opts) {
  opts = opts || {};
  var clean = normalizeTxn_(t, catRows_(), acctIndex_());
  lockCheck_(me, clean.Date);
  var now = new Date();
  if (s_(t.TxnID)) {
    var cur = readTable_('Transactions').rows.filter(function (r) { return s_(r.TxnID) === s_(t.TxnID); })[0];
    if (!cur) throw new Error('Entry not found.');
    if (cur.Status === 'Void') throw new Error('This entry is void.');
    lockCheck_(me, cur.Date);
    if (LINKED[s_(cur.LinkType)] && !opts.allowLinked) {
      throw new Error('This entry was made from Loans, capital & dividends. Only its description, reference, method and receipt can be edited; to change the amount, void it and enter it again.');
    }
    var settled = settledByTxn_()[s_(t.TxnID)] || 0;
    if (settled > 0) {
      if (clean.Type !== cur.Type) throw new Error('This entry is matched to dues. Unmatch it before changing In / Out.');
      if (clean.Amount + 0.005 < settled) throw new Error('This entry is matched to dues for ' + settled + '. Unmatch first, or keep the amount at least that.');
    }
    var oldLines = readTable_('TxnLines').rows.filter(function (l) { return s_(l.TxnID) === s_(t.TxnID); }).map(stripRow_);
    updateRow_('Transactions', cur._row, Object.assign(txnRowPatch_(clean), { UpdatedBy: me.email, UpdatedAt: now }));
    replaceLines_(s_(t.TxnID), clean.lines);
    audit_(me, 'edit', 'Transactions', s_(t.TxnID), { txn: stripRow_(cur), lines: oldLines }, clean);
    if (clean.Party) ensureParties_([clean.Party]);
    return s_(t.TxnID);
  }
  var id = newId_('TXN');
  appendRows_('Transactions', [Object.assign({ TxnID: id }, txnRowPatch_(clean), {
    Status: 'Posted', LinkType: opts.LinkType || '', LinkID: opts.LinkID || '', Source: opts.source || 'Manual',
    ImportBatch: opts.batch || '', SourceRef: opts.sourceRef || '', EnteredBy: me.email, EnteredAt: now
  })]);
  appendRows_('TxnLines', clean.lines.map(function (l, i) { return Object.assign({ LineID: id + '-' + (i + 1), TxnID: id }, l); }));
  audit_(me, 'add', 'Transactions', id, null, clean);
  if (clean.Party) ensureParties_([clean.Party]);
  return id;
}

function saveTxnApi_(me, t) {
  need_(me, 'edit');
  return withLock_(function () {
    var id = writeTxn_(me, t, {});
    markActualsDirty_();
    // v1.9.0: the saved entry comes back, so the page updates its list without reloading.
    return { id: id, txn: txnFull_(me, id), parties: s_(t.Party) ? (forget_('Parties'), readTable_('Parties').rows.map(stripRow_)) : null };
  });
}

function editTxnInfoApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var cur = readTable_('Transactions').rows.filter(function (r) { return s_(r.TxnID) === s_(a.TxnID); })[0];
    if (!cur) throw new Error('Entry not found.');
    lockCheck_(me, cur.Date);
    var patch = { Description: s_(a.Description), RefNo: s_(a.RefNo), Method: s_(a.Method), ReceiptURL: s_(a.ReceiptURL), UpdatedBy: me.email, UpdatedAt: new Date() };
    updateRow_('Transactions', cur._row, patch);
    audit_(me, 'edit info', 'Transactions', cur.TxnID, { Description: cur.Description, RefNo: cur.RefNo, Method: cur.Method, ReceiptURL: cur.ReceiptURL }, patch);
    return { txn: txnFull_(me, cur.TxnID) };
  });
}

function voidTxnApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var cur = readTable_('Transactions').rows.filter(function (r) { return s_(r.TxnID) === s_(a.id); })[0];
    if (!cur) throw new Error('Entry not found.');
    if (cur.Status === 'Void') throw new Error('Already void.');
    var reason = s_(a.reason);
    if (!reason) throw new Error('Give a reason for voiding.');
    lockCheck_(me, cur.Date);
    unlinkFinance_(me, cur);
    removeSettlements_(me, function (s) { return s_(s.TxnID) === s_(cur.TxnID); });
    updateRow_('Transactions', cur._row, { Status: 'Void', VoidReason: reason, UpdatedBy: me.email, UpdatedAt: new Date() });
    audit_(me, 'void', 'Transactions', cur.TxnID, { Status: cur.Status }, { Status: 'Void', VoidReason: reason });
    markActualsDirty_();
    return { txn: txnFull_(me, cur.TxnID), linked: !!LINKED[s_(cur.LinkType)] };
  });
}

/** Payroll per person is shown only to roles with the payroll permission; others get one total per entry. */
function salaryCats_() {
  var o = {};
  catRows_().forEach(function (c) { if (s_(c.ActualsCategory) === 'Salaries' || lc_(c.Category) === 'salaries & benefits') o[lc_(c.Category)] = 1; });
  return o;
}

function txnOut_(r, lines, settled, me, salCats) {
  var o = stripRow_(r);
  o.Amount = num_(r.Amount);
  o.settled = settled || 0;
  o.lines = (lines || []).map(function (l) {
    var x = stripRow_(l);
    x.Amount = num_(l.Amount); x.Withheld = num_(l.Withheld); x.VAT = l.VAT === '' ? '' : num_(l.VAT);
    return x;
  });
  if (!me.perms.payroll && o.lines.some(function (l) { return salCats[lc_(l.Category)]; })) {
    var g = 0, w = 0;
    o.lines.forEach(function (l) { g += l.Amount; w += l.Withheld; });
    o.lines = [{ Category: o.lines[0].Category, Subcategory: '', ProjectName: '', Description: 'Payroll (detail hidden)', Amount: r2_(g), Withheld: r2_(w), VAT: '' }];
    o.Party = 'Payroll';
    o.masked = true;
  }
  return o;
}

/* ---------- project names on entries vs Terra Tracker (from Terra Finance v1.5) ---------- */

/** Every project name used on entry lines, with how it matches the Tracker's list (read fresh). */
function projectNamesApi_(me) {
  need_(me, 'edit');
  CacheService.getScriptCache().removeAll(['tracker_projects', 'project_terms']);
  var tp = trackerProjects_(), exact = {}, lower = {};
  var terms = projectTerms_();   // v1.3.0: who handles each design project's money (Framework, Link 6b)
  (tp.list || []).forEach(function (p) { exact[p.name] = p; lower[lc_(p.name)] = p.name; });
  var ix = txnIndex_(), type = {}, status = {}, names = {};
  ix.T.rows.forEach(function (t) { type[s_(t.TxnID)] = t.Type; status[s_(t.TxnID)] = s_(t.Status) || 'Posted'; });
  ix.L.rows.forEach(function (l) {
    var n = s_(l.ProjectName);
    if (!n) return;
    var o = names[n] = names[n] || { name: n, lines: 0, moneyIn: 0, moneyOut: 0 };
    o.lines++;
    var id = s_(l.TxnID);
    if (status[id] === 'Void') return;
    if (type[id] === 'In') o.moneyIn += num_(l.Amount); else if (type[id] === 'Out') o.moneyOut += num_(l.Amount);
  });
  var list = Object.keys(names).map(function (n) {
    var o = names[n];
    o.moneyIn = r2_(o.moneyIn); o.moneyOut = r2_(o.moneyOut);
    o.match = exact[n] ? 'exact' : lower[lc_(n)] ? 'case' : 'none';
    o.suggest = o.match === 'case' ? lower[lc_(n)] : '';
    var pt = terms.map[lc_(n)];
    o.moneyBy = pt ? pt.moneyBy : '';
    return o;
  }).sort(function (a, b) { var r = { none: 0, 'case': 1, exact: 2 }; return (r[a.match] == null ? 3 : r[a.match]) - (r[b.match] == null ? 3 : r[b.match]) || (lc_(a.name) < lc_(b.name) ? -1 : 1); });
  return { names: list, tracker: tp.list || [], warning: tp.warning || '', termsWarning: terms.warning || '' };
}

/** Renames a project on every entry line (posted, void and locked months alike: it is a label), then rebuilds MonthlyActuals. */
function renameProjectApi_(me, a) {
  need_(me, 'edit');
  var from = s_(a && a.from), to = s_(a && a.to);
  if (!from || !to) throw new Error('Give both the old and the new project name.');
  if (from === to) throw new Error('The new name is the same as the old one.');
  return withLock_(function () {
    var sh = sheet_('TxnLines'), h = headerRow_(sh), col = h.indexOf('ProjectName') + 1, last = sh.getLastRow();
    if (col < 1 || last < 2) return { count: 0 };
    var rng = sh.getRange(2, col, last - 1, 1), v = rng.getValues(), count = 0;
    v.forEach(function (r) { if (s_(r[0]) === from) { r[0] = to; count++; } });
    if (!count) throw new Error('No entry lines carry "' + from + '".');
    rng.setValues(v);
    forget_('TxnLines');
    audit_(me, 'renameProject', 'TxnLines', from, { ProjectName: from, lines: count }, { ProjectName: to });
    markActualsDirty_();
    return { count: count };
  });
}

function txnIndex_() {
  var T = readTable_('Transactions'), L = readTable_('TxnLines');
  var lines = {};
  L.rows.forEach(function (l) { var k = s_(l.TxnID); (lines[k] = lines[k] || []).push(l); });
  return { T: T, L: L, lines: lines };
}

/** v1.9.0: drops blank fields, so the whole book is small enough to send to the page in one go. */
function compact_(o) {
  var r = {};
  Object.keys(o).forEach(function (k) {
    var v = o[k];
    if (v === '' || v === null || v === undefined) return;
    if (k === 'lines') v = v.map(compact_);
    else if (k === 'settlements') v = v.map(stripRow_);
    r[k] = v;
  });
  return r;
}

/**
 * v1.9.0, all = true: every entry (void ones too), each with its lines and its matches to dues, for the page to
 * filter and open without asking the server again.
 */
function allTxns_(me) {
  var ix = txnIndex_(), sal = salaryCats_(), stl = {}, by = {};
  readTable_('Settlements').rows.forEach(function (s) {
    var k = s_(s.TxnID);
    (by[k] = by[k] || []).push(stripRow_(s));
    stl[k] = r2_((stl[k] || 0) + num_(s.Amount));
  });
  var out = [];
  ix.T.rows.forEach(function (r) {
    if (!s_(r.TxnID)) return;
    var o = txnOut_(r, ix.lines[s_(r.TxnID)], stl[s_(r.TxnID)], me, sal);
    if (by[s_(r.TxnID)]) o.settlements = by[s_(r.TxnID)];
    out.push(compact_(o));
  });
  return { all: true, rows: out, at: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm') };
}

/** One entry as the page keeps it (same shape as allTxns_), after a save. */
function txnFull_(me, id) {
  forget_('Transactions'); forget_('TxnLines'); forget_('Settlements');
  return compact_(getTxnApi_(me, { id: id }));
}

function listTxnsApi_(me, f) {
  f = f || {};
  if (f.all) return allTxns_(me);
  var ix = txnIndex_(), stl = settledByTxn_(), sal = salaryCats_();
  var q = lc_(f.q), out = [], sumIn = 0, sumOut = 0;
  ix.T.rows.forEach(function (r) {
    if (!s_(r.TxnID)) return;
    var st = s_(r.Status) || 'Posted';
    if (f.status === 'Void') { if (st !== 'Void') return; }
    else if (f.status !== 'All' && st === 'Void') return;
    if (f.from && r.Date < f.from) return;
    if (f.to && r.Date > f.to) return;
    if (f.type && r.Type !== f.type) return;
    if (f.account && r.Account !== f.account && r.ToAccount !== f.account) return;
    if (f.party && lc_(r.Party) !== lc_(f.party)) return;
    if (f.batch && s_(r.ImportBatch) !== s_(f.batch)) return;
    var lines = ix.lines[s_(r.TxnID)] || [];
    if (f.category) {
      // "Category" or, from v1.3, "Category > Subcategory"
      var fc = String(f.category).split(' > ');
      if (!lines.some(function (l) { return l.Category === fc[0] && (fc.length < 2 || l.Subcategory === fc[1]); })) return;
    }
    if (f.project && !lines.some(function (l) { return l.ProjectName === f.project; })) return;
    if (q) {
      var hay = [r.TxnID, r.Party, r.Description, r.RefNo, r.SourceRef].concat(lines.map(function (l) { return l.Description + ' ' + l.Category + ' ' + l.ProjectName; })).join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return;
    }
    var o = txnOut_(r, lines, stl[s_(r.TxnID)], me, sal);
    if (o.Status !== 'Void') { if (o.Type === 'In') sumIn += o.Amount; if (o.Type === 'Out') sumOut += o.Amount; }
    out.push(o);
  });
  out.sort(function (a, b) {
    if (a.Date !== b.Date) return a.Date < b.Date ? 1 : -1;
    return String(a.EnteredAt) < String(b.EnteredAt) ? 1 : -1;
  });
  var lim = Math.min(num_(f.limit) || 300, 3000);
  return { rows: out.slice(0, lim), total: out.length, sumIn: r2_(sumIn), sumOut: r2_(sumOut) };
}

function getTxnApi_(me, a) {
  var ix = txnIndex_();
  var r = ix.T.rows.filter(function (x) { return s_(x.TxnID) === s_(a.id); })[0];
  if (!r) throw new Error('Entry not found.');
  var stl = readTable_('Settlements').rows.filter(function (s) { return s_(s.TxnID) === s_(r.TxnID); }).map(stripRow_);
  var o = txnOut_(r, ix.lines[s_(r.TxnID)], stl.reduce(function (t, s) { return t + num_(s.Amount); }, 0), me, salaryCats_());
  o.settlements = stl;
  return o;
}

/** The most recent payroll entry, to copy its lines into a new one. */
function lastPayrollApi_(me) {
  need_(me, 'payroll');
  var ix = txnIndex_(), sal = salaryCats_();
  var best = null;
  ix.T.rows.forEach(function (r) {
    if (r.Status === 'Void' || r.Type !== 'Out') return;
    var lines = ix.lines[s_(r.TxnID)] || [];
    if (!lines.length || !lines.every(function (l) { return sal[lc_(l.Category)]; })) return;
    if (!best || r.Date > best.Date) best = r;
  });
  if (!best) return null;
  return txnOut_(best, ix.lines[s_(best.TxnID)], 0, me, sal);
}

/* ---------- receipts (Drive) ---------- */

function uploadReceiptApi_(me, a) {
  need_(me, 'edit');
  var data = s_(a.data);
  if (!data) throw new Error('No file received.');
  if (data.length > 14000000) throw new Error('That file is too big (over 10 MB).');
  var mime = s_(a.mime) || 'application/octet-stream';
  if (!/^(image\/|application\/pdf)/.test(mime)) throw new Error('Upload a photo or a PDF.');
  var folder = DriveApp.getFolderById(ensureReceiptsFolder_());
  var base = (s_(a.txnId) || 'receipt') + '_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd-HHmmss') + '_' + s_(a.name).replace(/[^\w.\-]+/g, '_').slice(-60);
  var file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(data), mime, base));
  var url = file.getUrl();
  if (s_(a.txnId)) {
    withLock_(function () {
      var cur = readTable_('Transactions').rows.filter(function (r) { return s_(r.TxnID) === s_(a.txnId); })[0];
      if (!cur) return;
      var urls = s_(cur.ReceiptURL) ? s_(cur.ReceiptURL) + ' ' + url : url;
      updateRow_('Transactions', cur._row, { ReceiptURL: urls });
      audit_(me, 'receipt', 'Transactions', cur.TxnID, null, { ReceiptURL: url });
    });
  }
  return url;
}

/* ---------- loans, capital, dividends (Link 7 tabs) ---------- */

function findBy_(table, key, val) {
  return readTable_(table).rows.filter(function (r) { return s_(r[key]) === s_(val); })[0] || null;
}

function dateOrThrow_(x, what) {
  var d = toDate_(x);
  if (!d) throw new Error('Enter a valid ' + (what || 'date') + '.');
  return fmtDate_(d);
}

/** When a transaction made from this screen is voided, its Link 7 row goes with it. */
function unlinkFinance_(me, txn) {
  var type = s_(txn.LinkType), id = s_(txn.LinkID);
  if (!LINKED[type] || !id) return;
  if (type === 'Loan') {
    var ln0 = findBy_('Loans', 'id', id);
    // A loan drawn down in several parts has several entries linked to it: voiding one part only lowers the principal.
    var others = readTable_('Transactions').rows.filter(function (t) {
      return s_(t.LinkType) === 'Loan' && s_(t.LinkID) === id && s_(t.TxnID) !== s_(txn.TxnID) && s_(t.Status) !== 'Void';
    });
    if (ln0 && others.length) {
      var patch = { principal: r2_(num_(ln0.principal) - num_(txn.Amount)) };
      if (s_(ln0.txn_id) === s_(txn.TxnID)) { patch.txn_id = s_(others[0].TxnID); patch.received_on = s_(others[0].Date); }
      updateRow_('Loans', ln0._row, patch);
      audit_(me, 'drawdown voided', 'Loans', id, { principal: ln0.principal }, patch);
      return;
    }
    var pays = readTable_('LoanPayments').rows.filter(function (p) { return s_(p.loan_id) === id; });
    if (pays.length) throw new Error('This loan has payments recorded. Void those first.');
    var ln = findBy_('Loans', 'id', id);
    var dues = readTable_('LoanDues').rows.filter(function (d) { return s_(d.loan_id) === id; }).map(function (d) { return d._row; });
    deleteRows_('LoanDues', dues);
    if (ln) { deleteRows_('Loans', [findBy_('Loans', 'id', id)._row]); audit_(me, 'delete', 'Loans', id, stripRow_(ln), null); }
  } else if (type === 'LoanPayment') {
    var p = findBy_('LoanPayments', 'id', id);
    if (p) { deleteRows_('LoanPayments', [p._row]); audit_(me, 'delete', 'LoanPayments', id, stripRow_(p), null); }
  } else if (type === 'Capital') {
    var c = findBy_('Capital', 'id', id);
    if (c) { deleteRows_('Capital', [c._row]); audit_(me, 'delete', 'Capital', id, stripRow_(c), null); }
  } else if (type === 'Dividend') {
    var d = findBy_('Dividends', 'id', id);
    if (d) { updateRow_('Dividends', d._row, { paid_on: '', status: 'Declared', txn_id: '' }); audit_(me, 'unpay', 'Dividends', id, stripRow_(d), { status: 'Declared' }); }
  }
}

function financeViewApi_(me) {
  var loans = readTable_('Loans').rows.map(stripRow_);
  var dues = readTable_('LoanDues').rows.map(stripRow_);
  var pays = readTable_('LoanPayments').rows.map(stripRow_);
  var draws = {};
  readTable_('Transactions').rows.forEach(function (t) {
    if (s_(t.LinkType) === 'Loan' && s_(t.Status) !== 'Void') draws[s_(t.LinkID)] = (draws[s_(t.LinkID)] || 0) + 1;
  });
  loans.forEach(function (l) {
    l.dues = dues.filter(function (d) { return s_(d.loan_id) === s_(l.id); }).sort(function (a, b) { return a.due_on < b.due_on ? -1 : 1; });
    l.payments = pays.filter(function (p) { return s_(p.loan_id) === s_(l.id); }).sort(function (a, b) { return a.paid_on < b.paid_on ? -1 : 1; });
    var prin = 0, intr = 0;
    l.payments.forEach(function (p) { prin += num_(p.amount) - num_(p.interest); intr += num_(p.interest); });
    l.principalPaid = r2_(prin); l.interestPaid = r2_(intr);
    l.balance = s_(l.principal) === '' ? '' : r2_(num_(l.principal) - prin);
    l.drawdowns = draws[s_(l.id)] || 0;
    var next = l.dues.filter(function (d) { return d.due_on >= todayStr_(); })[0];
    l.nextDue = next ? next.due_on + ' · ' + num_(next.amount) : '';
  });
  return {
    loans: loans,
    capital: readTable_('Capital').rows.map(stripRow_).sort(function (a, b) { return a.date < b.date ? 1 : -1; }),
    dividends: readTable_('Dividends').rows.map(stripRow_).sort(function (a, b) { return String(a.declared_on) < String(b.declared_on) ? 1 : -1; }),
    owners: mongrelOwners_()
  };
}

function saveLoanReceivedApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var lender = s_(a.lender);
    if (!lender) throw new Error('Enter the lender.');
    var principal = r2_(a.principal);
    if (!(principal > 0)) throw new Error('Enter the amount borrowed.');
    var date = dateOrThrow_(a.date, 'date received');
    var dueOn = s_(a.due_on) ? dateOrThrow_(a.due_on, 'final due date') : '';
    var id = newId_('LN'), txnId = '';
    if (!isYes_(a.noTxn)) {
      txnId = writeTxn_(me, {
        Date: date, Type: 'In', Account: a.account, Party: lender, Description: 'Loan from ' + lender, RefNo: a.refno, Method: a.method,
        lines: [{ Category: CAT.LOAN_IN, Amount: principal, Note: s_(a.note) }]
      }, { LinkType: 'Loan', LinkID: id });
    }
    var row = { id: id, company: COMPANY, lender: lender, principal: principal, received_on: date, rate_pct: s_(a.rate_pct) === '' ? '' : num_(a.rate_pct),
      due_on: dueOn, status: 'Active', note: s_(a.note), txn_id: txnId };
    appendRows_('Loans', [row]);
    ensureParties_([lender], 'Lender');
    audit_(me, 'add', 'Loans', id, null, row);
    return id;
  });
}

function saveLoanPaymentApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var loan = findBy_('Loans', 'id', a.loan_id);
    if (!loan) throw new Error('Choose a loan.');
    var amount = r2_(a.amount), interest = r2_(a.interest), other = r2_(a.other);
    if (!(amount > 0)) throw new Error('Enter the total amount paid.');
    if (interest < 0 || other < 0) throw new Error('Amounts can\'t be negative.');
    if (interest + other > amount + 0.005) throw new Error('Interest and other costs can\'t be more than the total paid.');
    // v1.2: part of the payment can be something other than principal or interest (fees, representation),
    // booked under its own money-out category. LoanPayments.amount is then principal + interest only.
    var otherLine = null;
    if (other > 0) {
      var parts = s_(a.otherCategory).split(' > ');
      var oc = catFind_(catRows_(), parts[0], parts[1] || '');
      if (!oc || s_(oc.Direction) !== 'Out') throw new Error('Choose the category for the other costs.');
      if ([CAT.LOAN_PRIN, CAT.LOAN_INT].indexOf(s_(oc.Category)) >= 0) throw new Error('Other costs need a category other than principal or interest.');
      if (isYes_(oc.NeedsProject) && !s_(a.otherProject)) throw new Error(oc.Category + ' needs a project.');
      otherLine = { Category: s_(oc.Category), Subcategory: parts[1] ? s_(oc.Subcategory) : '', ProjectName: s_(a.otherProject), Amount: other,
        Description: 'Part of loan payment to ' + s_(loan.lender) };
    }
    var principal = r2_(amount - interest - other);
    if (isYes_(a.noTxn) && otherLine) throw new Error('Other costs are money that left an account: untick "Before these books started" or leave other costs at 0.');
    var date = dateOrThrow_(a.date);
    var id = newId_('LP'), txnId = '';
    if (!isYes_(a.noTxn)) {
      var lines = [];
      if (principal > 0) lines.push({ Category: CAT.LOAN_PRIN, Amount: principal });
      if (interest > 0) lines.push({ Category: CAT.LOAN_INT, Amount: interest });
      if (otherLine) lines.push(otherLine);
      txnId = writeTxn_(me, { Date: date, Type: 'Out', Account: a.account, Party: s_(loan.lender), Description: 'Loan payment, ' + s_(loan.lender),
        RefNo: a.refno, Method: a.method, lines: lines }, { LinkType: 'LoanPayment', LinkID: id });
    }
    var note = [s_(a.note), otherLine ? 'Paid with it: ' + other + ' ' + otherLine.Category + ' (not principal)' : ''].filter(String).join('; ');
    var row = { id: id, loan_id: s_(loan.id), paid_on: date, amount: r2_(principal + interest), interest: interest, note: note, txn_id: txnId };
    appendRows_('LoanPayments', [row]);
    audit_(me, 'add', 'LoanPayments', id, null, row);
    markActualsDirty_();
    return id;
  });
}

function saveLoanDueApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    if (!findBy_('Loans', 'id', a.loan_id)) throw new Error('Choose a loan.');
    var amt = r2_(a.amount);
    if (!(amt > 0)) throw new Error('Enter the amount due.');
    var row = { id: newId_('LD'), loan_id: s_(a.loan_id), due_on: dateOrThrow_(a.due_on, 'due date'), amount: amt, note: s_(a.note) };
    appendRows_('LoanDues', [row]);
    audit_(me, 'add', 'LoanDues', row.id, null, row);
    return row.id;
  });
}

function deleteLoanDueApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var d = findBy_('LoanDues', 'id', a.id);
    if (!d) throw new Error('Schedule row not found.');
    deleteRows_('LoanDues', [d._row]);
    audit_(me, 'delete', 'LoanDues', a.id, stripRow_(d), null);
    return true;
  });
}

/** Edits a loan's terms. Principal and date received can only be typed in for a loan with no bank entry
 *  (one received before these books started); otherwise they come from its entries. */
function editLoanApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var l = findBy_('Loans', 'id', a.id);
    if (!l) throw new Error('Loan not found.');
    var patch = { lender: s_(a.lender) || s_(l.lender), rate_pct: s_(a.rate_pct) === '' ? '' : num_(a.rate_pct),
      due_on: s_(a.due_on) ? dateOrThrow_(a.due_on, 'final due date') : '', note: s_(a.note) };
    if (!s_(l.txn_id)) {
      patch.principal = s_(a.principal) === '' ? '' : r2_(a.principal);
      patch.received_on = s_(a.received_on) ? dateOrThrow_(a.received_on, 'date received') : '';
    }
    updateRow_('Loans', l._row, patch);
    audit_(me, 'edit', 'Loans', a.id, stripRow_(l), patch);
    return true;
  });
}

function setLoanStatusApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var l = findBy_('Loans', 'id', a.id);
    if (!l) throw new Error('Loan not found.');
    var st = s_(a.status) === 'Closed' ? 'Closed' : 'Active';
    updateRow_('Loans', l._row, { status: st });
    audit_(me, 'status', 'Loans', a.id, { status: l.status }, { status: st });
    return true;
  });
}

function saveCapitalApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var owner = s_(a.owner);
    if (!owner) throw new Error('Choose the owner.');
    var amt = r2_(a.amount);
    if (!(amt > 0)) throw new Error('Enter the amount.');
    var out = s_(a.kind) === 'out';
    var date = dateOrThrow_(a.date);
    var id = newId_('CAP'), txnId = '';
    if (!isYes_(a.noTxn)) {
      txnId = writeTxn_(me, { Date: date, Type: out ? 'Out' : 'In', Account: a.account, Party: owner,
        Description: (out ? 'Capital withdrawn by ' : 'Capital put in by ') + owner, RefNo: a.refno, Method: a.method,
        lines: [{ Category: out ? CAT.CAP_OUT : CAT.CAP_IN, Amount: amt, Note: s_(a.note) }] }, { LinkType: 'Capital', LinkID: id });
    }
    var row = { id: id, company: COMPANY, owner: owner, date: date, amount: out ? -amt : amt, note: s_(a.note), txn_id: txnId };
    appendRows_('Capital', [row]);
    ensureParties_([owner], 'Owner');
    audit_(me, 'add', 'Capital', id, null, row);
    return id;
  });
}

function declareDividendApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var partner = s_(a.partner);
    if (!partner) throw new Error('Choose the owner.');
    var amt = r2_(a.amount);
    if (!(amt > 0)) throw new Error('Enter the amount.');
    var year = Math.round(num_(a.year));
    if (year < 2000 || year > 2100) throw new Error('Enter the year the dividend is for.');
    var row = { id: newId_('DIV'), year: year, partner: partner, amount: amt, declared_on: dateOrThrow_(a.declared_on, 'declaration date'),
      paid_on: '', status: 'Declared', note: s_(a.note), company: COMPANY, txn_id: '' };
    appendRows_('Dividends', [row]);
    audit_(me, 'add', 'Dividends', row.id, null, row);
    return row.id;
  });
}

function payDividendApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var d = findBy_('Dividends', 'id', a.id);
    if (!d) throw new Error('Dividend not found.');
    if (s_(d.status) === 'Paid') throw new Error('Already paid.');
    var date = dateOrThrow_(a.date);
    var txnId = '';
    if (!isYes_(a.noTxn)) {
      txnId = writeTxn_(me, { Date: date, Type: 'Out', Account: a.account, Party: s_(d.partner), Description: 'Dividend ' + s_(d.year) + ', ' + s_(d.partner),
        RefNo: a.refno, Method: a.method, lines: [{ Category: CAT.DIV, Amount: num_(d.amount) }] }, { LinkType: 'Dividend', LinkID: s_(d.id) });
    }
    updateRow_('Dividends', d._row, { paid_on: date, status: 'Paid', txn_id: txnId });
    audit_(me, 'pay', 'Dividends', d.id, { status: d.status }, { status: 'Paid', paid_on: date, txn_id: txnId });
    return true;
  });
}

/** Deletes a Link 7 row that has no bank entry (one recorded as "before these books started", or a declared dividend). */
function deleteFinanceRowApi_(me, a) {
  need_(me, 'edit');
  var tables = { Loans: 1, LoanPayments: 1, Capital: 1, Dividends: 1 };
  if (!tables[a.table]) throw new Error('Unknown table.');
  return withLock_(function () {
    var r = findBy_(a.table, 'id', a.id);
    if (!r) throw new Error('Row not found.');
    if (s_(r.txn_id)) throw new Error('This has a bank entry (' + r.txn_id + '). Void that entry instead.');
    if (a.table === 'Loans') {
      if (readTable_('LoanPayments').rows.some(function (p) { return s_(p.loan_id) === s_(r.id); })) throw new Error('Delete this loan\'s payments first.');
      deleteRows_('LoanDues', readTable_('LoanDues').rows.filter(function (d) { return s_(d.loan_id) === s_(r.id); }).map(function (d) { return d._row; }));
      r = findBy_('Loans', 'id', a.id);
    }
    deleteRows_(a.table, [r._row]);
    audit_(me, 'delete', a.table, a.id, stripRow_(r), null);
    markActualsDirty_();
    return true;
  });
}


/* ================= Bulk edit (from Terra Finance v1.14.0) ================= */
// Changes the category, subcategory and/or project on chosen lines of many entries at once (cleaning up the books).
// Only those three fields change; amounts, VAT, dates and accounts never do. Every run is checked first (dryRun), and
// any error stops the whole batch: nothing is saved unless every entry passes. Warnings need { accept: true }.
// Each batch is kept in the AuditLog (Action "bulk edit", ID = the batch id) so it can be undone.

var BULK_MAX = 1000;
var DUE_CATS_ = [CAT.DESIGN_FEE, CAT.RECHARGE_OUT, CAT.RECHARGE_IN, CAT.IC_IN, CAT.IC_OUT];

function bulkPlan_(me, a) {
  var txnIds = (a.txnIds || []).map(s_).filter(Boolean);
  if (!txnIds.length) throw new Error('Tick at least one entry.');
  if (txnIds.length > BULK_MAX) throw new Error('At most ' + BULK_MAX + ' entries at a time. Narrow the filter.');
  var f = a.only || {}, set = a.set || {};
  var setCat = s_(set.category), setSub = s_(set.subcategory), projMode = s_(set.projectMode) || 'keep', setProj = s_(set.project);
  if (!setCat && !setSub && projMode === 'keep') throw new Error('Choose something to change: a category, a subcategory or the project.');
  if (setSub && !setCat && !s_(f.category)) throw new Error('To change only the subcategory, limit the lines to one category first (Only lines in category).');
  if (projMode === 'set' && !setProj) throw new Error('Type the project to set.');
  var cats = catRows_(), tp = trackerProjects_(), inTracker = {};
  (tp.list || []).forEach(function (p) { inTracker[p.name] = 1; });
  var ix = txnIndex_(), byId = {}, stl = settledByTxn_(), lt = settings_().locked_through;
  ix.T.rows.forEach(function (t) { byId[s_(t.TxnID)] = t; });
  var errors = [], warnings = [], changes = [], skipped = [], seen = {};
  var err = function (t, m) { errors.push({ txnId: t, msg: m }); }, warn = function (t, m) { warnings.push({ txnId: t, msg: m }); };
  if (projMode === 'set' && !inTracker[setProj]) warn('', '"' + setProj + '" is not a Terra Tracker project. The Framework won\'t find a project by that name.');
  txnIds.forEach(function (id) {
    if (seen[id]) return; seen[id] = 1;
    var t = byId[id];
    if (!t) return err(id, 'not found');
    if ((s_(t.Status) || 'Posted') === 'Void') return err(id, 'is void');
    if (t.Type === 'Transfer') return err(id, 'is a transfer (it has no category or project)');
    if (LINKED[s_(t.LinkType)] && setCat) return err(id, 'was made from Loans, capital & dividends; its category can\'t change here');
    if (lt && monthOf_(t.Date) <= lt && me.role !== 'Super Admin') return err(id, 'is in a locked month (' + monthOf_(t.Date) + ')');
    var lines = (ix.lines[id] || []).filter(function (l) {
      if (s_(f.category) && lc_(l.Category) !== lc_(f.category)) return false;
      if (s_(f.subcategory) && lc_(l.Subcategory) !== lc_(f.subcategory)) return false;
      if (f.projectMode === 'blank' && s_(l.ProjectName)) return false;
      if (f.projectMode === 'is' && s_(l.ProjectName) !== s_(f.project)) return false;
      return true;
    });
    if (!lines.length) { skipped.push(id); return; }
    lines.forEach(function (l) {
      var cat = setCat || s_(l.Category), sub = setCat ? setSub : (setSub || s_(l.Subcategory));
      var proj = projMode === 'set' ? setProj : projMode === 'clear' ? '' : s_(l.ProjectName);
      var c = catFind_(cats, cat, sub);
      if (!c) return err(id, setCat ? '"' + cat + (sub ? ' › ' + sub : '') + '" isn\'t a category' : '"' + sub + '" isn\'t a subcategory of ' + cat);
      if (s_(c.Direction) !== s_(t.Type)) return err(id, 'is money ' + lc_(t.Type) + ', but ' + c.Category + ' is a money-' + lc_(c.Direction) + ' category');
      if (isYes_(c.NeedsProject) && !proj) return err(id, c.Category + ' needs a project, and this line would have none');
      if (stl[id] > 0 && DUE_CATS_.indexOf(s_(l.Category)) >= 0 && DUE_CATS_.indexOf(s_(c.Category)) < 0) return err(id, 'is matched to dues; unmatch it before moving it out of ' + l.Category);
      if (proj && !isYes_(c.NeedsProject) && projMode === 'set') warn(id, c.Category + ' doesn\'t carry a project to the Framework; the project is kept for reports only');
      var after = { Category: s_(c.Category), Subcategory: sub ? s_(c.Subcategory) : '', ProjectName: proj };
      var before = { Category: s_(l.Category), Subcategory: s_(l.Subcategory), ProjectName: s_(l.ProjectName) };
      if (before.Category === after.Category && before.Subcategory === after.Subcategory && before.ProjectName === after.ProjectName) return;
      changes.push({ txnId: id, lineId: s_(l.LineID), row: l._row, date: s_(t.Date), party: s_(t.Party), amount: num_(l.Amount), before: before, after: after });
    });
    if (lt && monthOf_(t.Date) <= lt && me.role === 'Super Admin') warn(id, 'is in a locked month (' + monthOf_(t.Date) + '); you can change it as Super Admin');
  });
  // the same warning for many entries is shown once, with a count
  var wmap = {};
  warnings.forEach(function (w) { var k = w.msg.replace(/\(\d{4}-\d{2}\)/, '(…)'); (wmap[k] = wmap[k] || []).push(w.txnId); });
  var wl = Object.keys(wmap).map(function (k) { var ids = wmap[k].filter(Boolean); return { msg: k, count: ids.length, txnIds: ids.slice(0, 20) }; });
  return { errors: errors, warnings: wl, changes: changes, skipped: skipped,
    entries: Object.keys(changes.reduce(function (o, c) { o[c.txnId] = 1; return o; }, {})).length };
}

/** a = { txnIds, only: {category, subcategory, projectMode: any|blank|is, project}, set: {category, subcategory, projectMode: keep|set|clear, project}, dryRun, accept } */
function bulkEditApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    forget_('TxnLines'); forget_('Transactions');
    var p = bulkPlan_(me, a);
    var out = { errors: p.errors, warnings: p.warnings, entries: p.entries, lines: p.changes.length, skipped: p.skipped.length,
      sample: p.changes.slice(0, 12).map(function (c) { return { txnId: c.txnId, date: c.date, party: c.party, amount: c.amount, before: c.before, after: c.after }; }) };
    if (a.dryRun || p.errors.length) return out;
    if (!p.changes.length) throw new Error('Nothing to change: every ticked line already reads that way.');
    if (p.warnings.length && !a.accept) { out.needAccept = true; return out; }
    // write the three columns in one go
    var sh = sheet_('TxnLines'), h = headerRow_(sh), last = sh.getLastRow();
    var cols = ['Category', 'Subcategory', 'ProjectName'].map(function (k) { return h.indexOf(k) + 1; });
    var c0 = Math.min.apply(null, cols), c1 = Math.max.apply(null, cols);
    var rng = sh.getRange(2, c0, last - 1, c1 - c0 + 1), v = rng.getValues();
    p.changes.forEach(function (c) {
      var r = v[c.row - 2];
      r[cols[0] - c0] = c.after.Category; r[cols[1] - c0] = c.after.Subcategory; r[cols[2] - c0] = c.after.ProjectName;
    });
    rng.setValues(v);
    forget_('TxnLines');
    // touched entries: UpdatedBy / UpdatedAt
    var tsh = sheet_('Transactions'), th = headerRow_(tsh), ub = th.indexOf('UpdatedBy') + 1, ua = th.indexOf('UpdatedAt') + 1, now = new Date();
    var hit = p.changes.reduce(function (o, c) { o[c.txnId] = 1; return o; }, {}), tl = tsh.getLastRow(), tid = th.indexOf('TxnID');
    if (ub > 0 && ua > 0 && tl > 1) {
      var idv = tsh.getRange(2, tid + 1, tl - 1, 1).getValues();
      [[ub, me.email], [ua, now]].forEach(function (x) {
        var r = tsh.getRange(2, x[0], tl - 1, 1), vv = r.getValues();
        idv.forEach(function (row, i) { if (hit[s_(row[0])]) vv[i][0] = x[1]; });
        r.setValues(vv);
      });
    }
    forget_('Transactions');
    // the batch, kept for Undo (in chunks, so each AuditLog cell stays small)
    var batch = newId_('BLK'), recs = p.changes.map(function (c) { return { t: c.txnId, l: c.lineId, b: c.before, a: c.after }; }), audit = [];
    for (var i = 0; i < recs.length; i += 150) {
      audit.push({ When: now, Who: me.email, Action: 'bulk edit', Table: 'TxnLines', ID: batch, Before: JSON.stringify({ set: a.set, only: a.only }), After: JSON.stringify(recs.slice(i, i + 150)) });
    }
    appendRows_('AuditLog', audit);
    markActualsDirty_();
    var ids = Object.keys(p.changes.reduce(function (o, c) { o[c.txnId] = 1; return o; }, {}));
    out.batch = batch;
    out.txns = ids.length <= 400 ? ids.map(function (id) { return compact_(getTxnApi_(me, { id: id })); }) : null;
    return out;
  });
}

/** The latest bulk edits, newest first, for Undo. */
function bulkBatchesApi_(me) {
  var b = {};
  readTable_('AuditLog').rows.forEach(function (r) {
    if (s_(r.Action) !== 'bulk edit' && s_(r.Action) !== 'bulk edit undone') return;
    var x = b[s_(r.ID)] = b[s_(r.ID)] || { batch: s_(r.ID), when: '', who: s_(r.Who), lines: 0, undone: false, set: null };
    if (s_(r.Action) === 'bulk edit undone') { x.undone = true; return; }
    x.when = r.When instanceof Date ? Utilities.formatDate(r.When, TZ, 'yyyy-MM-dd HH:mm') : s_(r.When);
    try { x.lines += JSON.parse(s_(r.After)).length; x.set = JSON.parse(s_(r.Before)).set; } catch (e) { }
  });
  return Object.keys(b).map(function (k) { return b[k]; }).sort(function (x, y) { return x.when < y.when ? 1 : -1; }).slice(0, 15);
}

/** Puts a bulk edit's lines back as they were. A line changed again since then is left alone and reported. */
function bulkUndoApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var batch = s_(a.batch), recs = [], undone = false;
    readTable_('AuditLog').rows.forEach(function (r) {
      if (s_(r.ID) !== batch) return;
      if (s_(r.Action) === 'bulk edit undone') undone = true;
      if (s_(r.Action) === 'bulk edit') { try { recs = recs.concat(JSON.parse(s_(r.After))); } catch (e) { throw new Error('This batch\'s record is damaged; it can\'t be undone automatically.'); } }
    });
    if (!recs.length) throw new Error('Batch not found.');
    if (undone) throw new Error('This batch was already undone.');
    forget_('TxnLines');
    var sh = sheet_('TxnLines'), h = headerRow_(sh), last = sh.getLastRow();
    var ci = { id: h.indexOf('LineID'), tx: h.indexOf('TxnID'), c: h.indexOf('Category'), s: h.indexOf('Subcategory'), p: h.indexOf('ProjectName') };
    var rng = sh.getRange(2, 1, last - 1, h.length), v = rng.getValues(), byLine = {};
    v.forEach(function (r, i) { byLine[s_(r[ci.tx]) + '|' + s_(r[ci.id])] = i; });
    var done = 0, left = [], lt = settings_().locked_through, txns = {};
    recs.forEach(function (x) {
      var i = byLine[x.t + '|' + x.l];
      if (i == null) { left.push(x.t); return; }
      var r = v[i];
      if (s_(r[ci.c]) !== x.a.Category || s_(r[ci.s]) !== x.a.Subcategory || s_(r[ci.p]) !== x.a.ProjectName) { left.push(x.t); return; }
      r[ci.c] = x.b.Category; r[ci.s] = x.b.Subcategory; r[ci.p] = x.b.ProjectName; done++; txns[x.t] = 1;
    });
    if (lt && me.role !== 'Super Admin') {
      var T = {}; readTable_('Transactions').rows.forEach(function (t) { T[s_(t.TxnID)] = t; });
      var locked = Object.keys(txns).filter(function (id) { return T[id] && monthOf_(T[id].Date) <= lt; });
      if (locked.length) throw new Error(locked.length + ' entr' + (locked.length > 1 ? 'ies are' : 'y is') + ' in a locked month. Ask a Super Admin to undo this batch.');
    }
    // write back only the three columns
    [ci.c, ci.s, ci.p].forEach(function (k) { sh.getRange(2, k + 1, v.length, 1).setValues(v.map(function (r) { return [r[k]]; })); });
    forget_('TxnLines');
    appendRows_('AuditLog', [{ When: new Date(), Who: me.email, Action: 'bulk edit undone', Table: 'TxnLines', ID: batch, Before: '', After: JSON.stringify({ restored: done, left: left.length }) }]);
    markActualsDirty_();
    var uniq = {}; left.forEach(function (t) { uniq[t] = 1; });
    return { restored: done, left: Object.keys(uniq), txns: Object.keys(txns).slice(0, 400).map(function (id) { return compact_(getTxnApi_(me, { id: id })); }) };
  });
}
