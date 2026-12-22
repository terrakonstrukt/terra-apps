/**
 * Mongrel Finance v1.3.1 — Links.gs (from Terra Finance v1.9.0)
 * Everything shared with the other apps (terra_systems_contract.md, "Mongrel Finance"):
 *  - reads Terra Tracker Projects (Link 3) for project names: design projects and Lab (not Build only, not Operations)
 *  - reads the Framework's Dues (Link 6), seen from Mongrel's side, CompanyPartners (Mongrel's owners)
 *    and, from v1.3.0, ProjectTerms (Link 6b: who handles each design project's money)
 *  - writes Settlements, MonthlyActuals and, from v1.3.0, BooksStatus (Link 7), with the same headers as Terra Finance
 * Other spreadsheets are only ever read, by header name.
 */

function openOther_(key) {
  var id = settings_()[key];
  if (!id) return { ss: null, warning: key === 'framework_sheet_id' ? 'Set the Framework spreadsheet ID in Setup > Settings.' : 'Set the Terra Tracker spreadsheet ID in Setup > Settings.' };
  try { return { ss: SpreadsheetApp.openById(id), warning: '' }; }
  catch (e) { return { ss: null, warning: 'Could not open the ' + (key === 'framework_sheet_id' ? 'Framework' : 'Tracker') + ' spreadsheet: ' + e.message }; }
}

function cached_(key, seconds, fn) {
  var c = CacheService.getScriptCache();
  var hit = c.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) { } }
  var v = fn();
  try { c.put(key, JSON.stringify(v), seconds); } catch (e) { }
  return v;
}

/* ---------- Link 3: Tracker projects ---------- */

function trackerProjects_() {
  return cached_('tracker_projects', 600, function () {
    var o = openOther_('tracker_sheet_id'), out = { list: [], warning: o.warning };
    if (!o.ss) return out;
    var t = readTable_('Projects', o.ss);
    if (!t.sheet) { out.warning = 'Terra Tracker has no Projects tab.'; return out; }
    var seen = {};
    t.rows.forEach(function (r) {
      var n = s_(r.ProjectName);
      // Mongrel's projects: Design only (or blank), Design & build, and Lab. Build only jobs are Terra's alone.
      if (!n || lc_(r.Category) === 'operations' || lc_(r.Delivery) === 'build only' || seen[lc_(n)]) return;
      seen[lc_(n)] = 1;
      out.list.push({ name: n, delivery: s_(r.Delivery) || 'Design only', status: s_(r.ProjectStatus) || 'Active', category: s_(r.Category) });
    });
    out.list.sort(function (a, b) {
      var ra = lc_(a.status) === 'active' ? 0 : 1, rb = lc_(b.status) === 'active' ? 0 : 1;
      return ra - rb || (lc_(a.name) < lc_(b.name) ? -1 : 1);
    });
    return out;
  });
}

/* ---------- Framework: Mongrel's owners (CompanyPartners, company blank or Mongrel) ---------- */

function pickCol_(row, names) {
  for (var i = 0; i < names.length; i++) { if (names[i] in row) return row[names[i]]; }
  return '';
}

function mongrelOwners_() {
  return cached_('mongrel_owners', 600, function () {
    var o = openOther_('framework_sheet_id'), out = { list: [], warning: o.warning };
    if (!o.ss) return out;
    var t = readTable_('CompanyPartners', o.ss);
    if (!t.sheet) { out.warning = 'The Framework has no CompanyPartners tab.'; return out; }
    // v1.3.1 (Framework v2.16.0): rows can carry from / until (YYYY-MM, both included; blank = from the start / still an owner).
    // Every owner's name is listed (past owners too, for old capital and dividend rows), once; pct is this month's.
    var now = monthOf_(new Date()), byName = {};
    t.rows.forEach(function (r) {
      var co = lc_(pickCol_(r, ['company', 'Company']));
      if (co && co !== 'mongrel') return;
      var name = s_(pickCol_(r, ['partner', 'name', 'owner', 'Partner', 'Name', 'Owner']));
      if (!name) return;
      // The Framework keeps ownership_pct as a fraction (0.6 = 60%); older names are read as whole percents.
      var frac = pickCol_(r, ['ownership_pct']);
      var pct = s_(frac) !== '' ? r2_(num_(frac) * 100) : num_(pickCol_(r, ['pct', 'share_pct', 'percent', 'share', 'Pct', 'Share']));
      var f = monthOf_(pickCol_(r, ['from'])), u = monthOf_(pickCol_(r, ['until']));
      var o = byName[lc_(name)];
      if (!o) { o = byName[lc_(name)] = { name: name, pct: 0, current: false }; out.list.push(o); }
      if ((!f || f <= now) && (!u || now <= u)) { o.pct = r2_(o.pct + pct); o.current = true; }
    });
    if (!out.list.length) out.warning = 'No Mongrel owners found in the Framework\'s CompanyPartners tab (company blank).';
    return out;
  });
}

/* ---------- Link 6b: ProjectTerms (v1.3.0): who handles each design project's money ---------- */

/** { map: { lower-case name: { name, moneyBy, broughtBy, terraSharePct } }, warning }. Read by header name, kept 10 minutes. */
function projectTerms_() {
  return cached_('project_terms', 600, function () {
    var o = openOther_('framework_sheet_id'), out = { map: {}, warning: o.warning };
    if (!o.ss) return out;
    var t = readTable_('ProjectTerms', o.ss);
    if (!t.sheet) { out.warning = 'The Framework has no ProjectTerms tab yet (Link 6b).'; return out; }
    t.rows.forEach(function (r) {
      var n = s_(r.ProjectName);
      if (!n) return;
      var by = s_(pickCol_(r, ['MoneyBy', 'Money handled by']));
      out.map[lc_(n)] = { name: n, moneyBy: /^terra$/i.test(by) ? 'Terra' : /^mongrel$/i.test(by) ? 'Mongrel' : by,
        broughtBy: s_(r.BroughtBy), terraSharePct: s_(r.TerraSharePct) === '' ? '' : num_(r.TerraSharePct) };
    });
    return out;
  });
}

/* ---------- Link 6: Dues, seen from Mongrel's side, with what Settlements say is paid ---------- */
// The Framework writes Dues from Terra's side. Mongrel Finance reads the same rows the other way round:
//   To Terra   (Recharge invoice, Inter-company): Mongrel pays   -> flow Out
//   From Terra (Recharge invoice, Inter-company): Mongrel receives -> flow In
//   From Terra (Design milestone, DMS-…; v1.3.0): Mongrel's own invoice to Terra on a design project whose money Terra
//              handles. Terra pays Mongrel its design fee -> flow In, filed under Design fees with the project, party Terra
//   To Mongrel (Design milestone, DMS-…): a client pays Mongrel -> flow In
//   From Mongrel (reserved): Mongrel pays someone -> flow Out
// Skipped, because they aren't Mongrel's money (v1.3.0 lists only the rows above):
//   Build milestone (BMS-…), between Terra and its build clients;
//   Consultant invoice (DCI-…), From Terra: Terra pays the consultant;
//   Design client invoice (DTC-…), To Terra: Terra's own invoice to the client.
// Each company records its own side of the same payment against the same DueID, in its own Settlements tab.

/** Mongrel's direction for a Framework due: 'In', 'Out', or '' (not Mongrel's). */
function flowOf_(direction, source) {
  var d = lc_(direction), src = lc_(source);
  // v1.3.0: only the Sources that are Mongrel's money. Before, any From Terra row was taken as money in for Mongrel,
  // so a consultant invoice (DCI-) would have shown as something Terra owes Mongrel.
  var interCo = src === 'recharge invoice' || src === 'inter-company';
  if (d === 'to mongrel') return src === 'design milestone' ? 'In' : '';
  if (d === 'from mongrel') return src === 'design milestone' ? 'Out' : '';
  if (d === 'from terra') return interCo || src === 'design milestone' ? 'In' : '';
  if (d === 'to terra') return interCo ? 'Out' : '';
  return '';
}

/** v1.3.0: a design milestone Mongrel invoiced to Terra (Terra handles that project's money). */
function isDesignFromTerra_(d) { return lc_(d.Source) === 'design milestone' && lc_(d.Direction) === 'from terra'; }

/** Kind of design fee for a design milestone, from its Ref (or the end of its DueID): SIGN, SD, DD, CD, BID, CA… or a change order. */
function designFeeSub_(d) {
  var ref = s_(d.Ref) || s_(d.DueID).split('-').slice(2).join('-');
  var k = ref.toUpperCase();
  if (/^SIGN|^DP|DOWN/.test(k)) return 'Signing / downpayment';
  if (/^CA\b|^CA-|^CA$/.test(k)) return 'CA fee';
  if (/^(SD|DD|CD|BID)$/.test(k)) return 'Milestone';
  return 'Change order';
}

/** The Framework's Dues, kept 2 minutes (v1.2.1). fresh = true reads the Framework now (matching, Refresh). */
function readDues_(fresh) {
  var c = CacheService.getScriptCache();
  if (!fresh) { var hit = c.get('dues_cache'); if (hit) { try { return JSON.parse(hit); } catch (e) { } } }
  var out = readDuesRaw_();
  try { c.put('dues_cache', JSON.stringify(out), 120); } catch (e) { }
  return out;
}

function readDuesRaw_() {
  var o = openOther_('framework_sheet_id'), out = { dues: [], warning: o.warning };
  if (!o.ss) return out;
  var t = readTable_('Dues', o.ss);
  if (!t.sheet) { out.warning = 'The Framework has no Dues tab yet (Link 6).'; return out; }
  t.rows.forEach(function (r) {
    var id = s_(r.DueID);
    if (!id) return;
    var flow = flowOf_(r.Direction, r.Source);
    if (!flow) return;
    out.dues.push({
      DueID: id, Direction: s_(r.Direction), flow: flow, Source: s_(r.Source), Ref: s_(r.Ref),
      Party: s_(r.Party), ProjectName: s_(r.ProjectName), Description: s_(r.Description), Net: num_(r.Net), VAT: num_(r.VAT),
      Total: num_(r.Total), IssuedOn: s_(r.IssuedOn), DueOn: s_(r.DueOn), FwStatus: s_(r.Status),
      // v1.9.0: tax the client is expected to withhold (BIR 2307), when the Framework sends it. Optional column.
      WHT: r2_(num_(pickCol_(r, ['WHT', 'Withholding', 'ExpectedWHT', 'EWT'])))
    });
  });
  return out;
}

function duesState_(fresh) {
  var d = readDues_(fresh);
  var stl = readTable_('Settlements').rows.map(stripRow_);
  var byDue = {};
  stl.forEach(function (s) { (byDue[s_(s.DueID)] = byDue[s_(s.DueID)] || []).push(s); });
  // v1.2.0: the books start on the earliest account opening date. A due issued before that (an invoice from before the
  // company, e.g. the sole proprietorship's) is left out, unless money in these books was already matched to it.
  var start = booksStart_(), before = 0;
  if (start) d = { dues: d.dues.filter(function (x) {
    var iss = toDate_(x.IssuedOn), keep = !iss || fmtDate_(iss) >= start || !!byDue[x.DueID];
    if (!keep) before++;
    return keep;
  }), warning: d.warning };
  var known = {};
  d.dues.forEach(function (x) {
    known[x.DueID] = 1;
    var ss = byDue[x.DueID] || [];
    x.paid = r2_(ss.reduce(function (t, s) { return t + num_(s.Amount); }, 0));
    x.withheld = r2_(ss.reduce(function (t, s) { return t + num_(s.Withheld); }, 0));
    x.outstanding = r2_(x.Total - x.paid - x.withheld);
    // Withholding still expected (v1.9.0): what the Framework says will be withheld, less what's already been withheld.
    x.whtLeft = Math.max(0, Math.min(r2_(x.WHT - x.withheld), x.outstanding));
    x.settlements = ss;
    if (lc_(x.FwStatus) === 'cancelled') x.status = 'Cancelled';
    else if (x.outstanding <= 0.005) x.status = 'Paid';
    else if (x.paid + x.withheld > 0) x.status = 'Part paid';
    else x.status = 'Open';
  });
  var orphans = stl.filter(function (s) { return !known[s_(s.DueID)]; });
  return { dues: d.dues, warning: d.warning, orphans: d.warning ? [] : orphans, booksStart: start, before: before };
}

/** v1.2.0: the first day of these books: the earliest opening date of any account ('' if none is set). */
function booksStart_() {
  var ds = readTable_('Accounts').rows.map(function (r) { var d = toDate_(r.OpeningDate); return d ? fmtDate_(d) : ''; })
    .filter(function (x) { return x; }).sort();
  return ds[0] || '';
}

function listDuesApi_(me, a) { return duesState_(!!(a && a.fresh)); }

function txnById_(id) {
  return readTable_('Transactions').rows.filter(function (r) { return s_(r.TxnID) === s_(id); })[0] || null;
}

function suggestDuesApi_(me, a) {
  var t = txnById_(a.txnId);
  if (!t) throw new Error('Entry not found.');
  if (t.Type === 'Transfer' || t.Status === 'Void') return { txn: stripRow_(t), unallocated: 0, dues: [], warning: '' };
  var settled = settledByTxn_()[s_(t.TxnID)] || 0;
  var dir = t.Type;
  var st = duesState_();
  var party = lc_(t.Party);
  var dues = st.dues.filter(function (d) { return d.flow === dir && (d.status === 'Open' || d.status === 'Part paid'); });
  dues.sort(function (x, y) {
    var px = lc_(x.Party) === party ? 0 : 1, py = lc_(y.Party) === party ? 0 : 1;
    if (px !== py) return px - py;
    var dx = x.DueOn || x.IssuedOn, dy = y.DueOn || y.IssuedOn;
    return dx < dy ? -1 : dx > dy ? 1 : 0;
  });
  return { txn: stripRow_(t), unallocated: r2_(num_(t.Amount) - settled), dues: dues, warning: st.warning };
}

function matchTxnApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var t = txnById_(a.txnId);
    if (!t) throw new Error('Entry not found.');
    if (t.Status === 'Void') throw new Error('This entry is void.');
    if (t.Type === 'Transfer') throw new Error('Transfers between Mongrel\'s accounts can\'t be matched to dues.');
    lockCheck_(me, t.Date);
    var dir = t.Type;
    var st = duesState_(true);
    var byId = {};
    st.dues.forEach(function (d) { byId[d.DueID] = d; });
    var allocs = (a.allocations || []).map(function (x) { return { DueID: s_(x.DueID), Amount: r2_(x.Amount), Withheld: r2_(x.Withheld), Note: s_(x.Note) }; })
      .filter(function (x) { return x.Amount > 0 || x.Withheld > 0; });
    if (!allocs.length) throw new Error('Enter an amount against at least one due.');
    var unalloc = r2_(num_(t.Amount) - (settledByTxn_()[s_(t.TxnID)] || 0));
    var sum = 0;
    allocs.forEach(function (x) {
      var d = byId[x.DueID];
      if (!d) throw new Error('Due ' + x.DueID + ' is not in the Framework\'s Dues tab.');
      if (d.flow !== dir) throw new Error(x.DueID + ' is money ' + lc_(d.flow) + ' for Mongrel, but this entry is money ' + lc_(t.Type) + '.');
      if (d.status === 'Cancelled') throw new Error(x.DueID + ' is cancelled.');
      if (x.Amount < 0 || x.Withheld < 0) throw new Error('Amounts can\'t be negative.');
      if (x.Amount + x.Withheld > d.outstanding + 0.005 && !a.allowOver) {
        throw new Error(x.DueID + ' has ' + d.outstanding + ' left; you entered ' + r2_(x.Amount + x.Withheld) + '. Tick "allow overpayment" if that\'s right.');
      }
      sum += x.Amount;
    });
    if (sum > unalloc + 0.005) throw new Error('You assigned ' + r2_(sum) + ', but only ' + unalloc + ' of this entry is not yet matched.');
    // v1.3.0: money matched to a design milestone must sit under Design fees with that project (from a client, or from
    // Terra on a project whose money Terra handles). A one-line entry under another category is moved there.
    var moves = designLineMoves_(t, allocs.map(function (x) { return byId[x.DueID]; }), settledByTxn_()[s_(t.TxnID)] || 0);
    moves.forEach(function (mv) {
      updateRow_('TxnLines', mv.row, mv.after);
      audit_(me, 'move to due category', 'TxnLines', mv.lineId, mv.before, mv.after);
    });
    if (moves.length) markActualsDirty_();
    var rows = allocs.map(function (x) {
      return { SettlementID: newId_('STL'), DueID: x.DueID, Date: s_(t.Date), Amount: x.Amount, TxnID: s_(t.TxnID), Note: x.Note, Withheld: x.Withheld || '' };
    });
    appendRows_('Settlements', rows);
    audit_(me, 'match', 'Settlements', s_(t.TxnID), null, rows);
    return { count: rows.length, txn: txnFull_(me, t.TxnID) };
  });
}

/**
 * v1.3.0: what has to change on an entry's lines before it is matched to design milestones.
 * Fine when a line is already under Design fees with the due's project. Otherwise a one-line entry, not yet matched to
 * anything, has its line moved to Design fees (kind from the milestone, the due's project), amount and VAT kept.
 * Anything else is refused with what to fix. Returns [{ row, lineId, before, after }].
 */
function designLineMoves_(t, dues, settled) {
  var designs = dues.filter(function (d) { return d && lc_(d.Source) === 'design milestone'; });
  if (!designs.length) return [];
  var lines = (txnIndex_().lines[s_(t.TxnID)] || []).map(function (l) {
    return { row: l._row, lineId: s_(l.LineID), Category: s_(l.Category), Subcategory: s_(l.Subcategory), ProjectName: s_(l.ProjectName) };
  });
  var moves = [];
  designs.forEach(function (d) {
    if (!d.ProjectName) throw new Error(d.DueID + ' has no project name in the Framework.');
    var ok = lines.some(function (l) { return l.Category === CAT.DESIGN_FEE && lc_(l.ProjectName) === lc_(d.ProjectName); });
    if (ok) return;
    var from = isDesignFromTerra_(d) ? 'Terra\'s payment for Mongrel\'s invoice' : 'the client\'s payment';
    if (lines.length !== 1) throw new Error('This entry has ' + lines.length + ' lines and none is under ' + CAT.DESIGN_FEE + ' on ' + d.ProjectName +
      '. Edit the entry so ' + from + ' is one line under ' + CAT.DESIGN_FEE + ' on that project, then match it.');
    var l = lines[0];
    if (l.Category === CAT.DESIGN_FEE) throw new Error('This entry\'s ' + CAT.DESIGN_FEE + ' line is on ' + (l.ProjectName || 'no project') +
      ', not ' + d.ProjectName + '. Change its project first if it is this money.');
    if (settled > 0) throw new Error('This entry is already matched to other dues under ' + l.Category + '. Unmatch it first, or split it.');
    var before = { Category: l.Category, Subcategory: l.Subcategory, ProjectName: l.ProjectName };
    var after = { Category: CAT.DESIGN_FEE, Subcategory: designFeeSub_(d), ProjectName: d.ProjectName };
    l.Category = after.Category; l.Subcategory = after.Subcategory; l.ProjectName = after.ProjectName;
    moves.push({ row: l.row, lineId: l.lineId, before: before, after: after });
  });
  return moves;
}

/**
 * v1.9.0: entries already in the books that could be the money for this due ("Already recorded" on the Dues screen).
 * Same direction, posted, not fully matched. Best guesses first: a line on the due's project, then the same party,
 * then an amount close to what's left, then the nearest date.
 */
function dueCandidatesApi_(me, a) {
  var st = duesState_();
  var d = st.dues.filter(function (x) { return x.DueID === s_(a.dueId); })[0];
  if (!d) throw new Error('Due not found in the Framework\'s Dues tab. Try Refresh.');
  var type = d.flow;
  var ix = txnIndex_(), stl = settledByTxn_(), sal = salaryCats_();
  var proj = lc_(d.ProjectName), party = lc_(d.Party), want = r2_(d.outstanding - d.whtLeft);
  var ref = toDate_(d.IssuedOn || d.DueOn);
  var out = [];
  ix.T.rows.forEach(function (r) {
    if (r.Type !== type || (s_(r.Status) || 'Posted') !== 'Posted') return;
    var left = r2_(num_(r.Amount) - (stl[s_(r.TxnID)] || 0));
    if (left <= 0.005) return;
    var lines = ix.lines[s_(r.TxnID)] || [];
    var onProj = !!proj && lines.some(function (l) { return lc_(l.ProjectName) === proj; });
    var dueCat = lines.some(function (l) { return DUE_CATS_.indexOf(s_(l.Category)) >= 0; });
    var sameParty = !!party && lc_(r.Party) === party;
    var dt = toDate_(r.Date);
    var days = ref && dt ? Math.abs(Math.round((dt - ref) / 864e5)) : 9999;
    var score = (onProj ? 1000 : 0) + (sameParty ? 400 : 0) + (dueCat ? 150 : 0) +
      (Math.abs(left - want) < 1 ? 300 : Math.abs(left - d.outstanding) < 1 ? 250 : 0) - Math.min(days, 365) / 4;
    if (proj && !onProj && !sameParty && !dueCat) return;   // a design milestone: only entries that look related
    var o = txnOut_(r, lines, stl[s_(r.TxnID)], me, sal);
    o.left = left; o.score = score; o.onProject = onProj; o.sameParty = sameParty;
    out.push(o);
  });
  out.sort(function (x, y) { return y.score - x.score; });
  return { due: d, entries: out.slice(0, 40), total: out.length };
}

/** Records the money for one due and matches it in one step (from the Dues screen). */
function recordDuePaymentApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var st = duesState_(true);
    var d = st.dues.filter(function (x) { return x.DueID === s_(a.dueId); })[0];
    if (!d) throw new Error('Due not found in the Framework\'s Dues tab.');
    if (d.status === 'Cancelled') throw new Error('This due is cancelled.');
    var cash = r2_(a.cash), wh = r2_(a.withheld);
    if (!(cash > 0)) throw new Error('Enter the amount of money that moved.');
    if (wh < 0) throw new Error('Withheld tax can\'t be negative.');
    if (cash + wh > d.outstanding + 0.005 && !a.allowOver) throw new Error('Only ' + d.outstanding + ' is left on this due. Tick "allow overpayment" if that\'s right.');
    var into = d.flow === 'In';
    var line, design = lc_(d.Source) === 'design milestone';
    if (design) {
      if (!into) throw new Error('A design milestone is money in for Mongrel.');
      if (!d.ProjectName) throw new Error('This milestone has no project name in the Framework.');
      line = { Category: CAT.DESIGN_FEE, Subcategory: designFeeSub_(d), ProjectName: d.ProjectName };
    } else if (d.Source === 'Recharge invoice') {
      line = into ? { Category: CAT.RECHARGE_IN } : { Category: CAT.RECHARGE_OUT };
    } else {
      line = into ? { Category: CAT.IC_IN } : { Category: CAT.IC_OUT };
    }
    if (s_(a.subcategory) && design) line.Subcategory = s_(a.subcategory);
    line.Amount = cash;
    // The due's VAT is split onto the money in the same proportion (Framework v2.5.9: milestones can carry VAT).
    if (d.VAT && d.Total) line.VAT = r2_(cash * d.VAT / d.Total);
    line.Description = (d.Ref ? d.Ref + ' ' : '') + d.Description;
    var txnId = writeTxn_(me, {
      Date: a.date, Type: into ? 'In' : 'Out', Account: a.account, Party: design ? d.Party : 'Terra',
      Description: d.Description || d.Ref || d.DueID, RefNo: a.refno, Method: a.method, ReceiptURL: a.receiptUrl, lines: [line]
    }, { LinkType: 'Due', LinkID: d.DueID });
    var t = txnById_(txnId);
    var row = { SettlementID: newId_('STL'), DueID: d.DueID, Date: s_(t.Date), Amount: cash, TxnID: txnId, Note: s_(a.note), Withheld: wh || '' };
    appendRows_('Settlements', [row]);
    audit_(me, 'match', 'Settlements', txnId, null, [row]);
    markActualsDirty_();
    return { id: txnId, txn: txnFull_(me, txnId) };
  });
}

function removeSettlements_(me, pred) {
  var rows = readTable_('Settlements').rows.filter(pred);
  if (!rows.length) return 0;
  audit_(me, 'unmatch', 'Settlements', rows.map(function (r) { return r.SettlementID; }).join(','), rows.map(stripRow_), null);
  deleteRows_('Settlements', rows.map(function (r) { return r._row; }));
  return rows.length;
}

function unmatchApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var s = findBy_('Settlements', 'SettlementID', a.settlementId);
    if (!s) throw new Error('Match not found.');
    lockCheck_(me, s.Date);
    var n = removeSettlements_(me, function (r) { return s_(r.SettlementID) === s_(a.settlementId); });
    return { count: n, txnId: s_(s.TxnID), txn: txnById_(s.TxnID) ? txnFull_(me, s.TxnID) : null };
  });
}

/* ---------- Link 7: MonthlyActuals ---------- */

/**
 * Mongrel's actual money out per month, by the ActualsCategory set on each category (same rules as Terra Finance).
 * Cash basis (payment date), posted entries only, money out only, gross line amounts.
 * Lines whose category has a blank ActualsCategory are left out (transfers, loan principal, dividends, capital,
 * payments against Framework dues, remittances of amounts already counted gross).
 * ProjectName is written only for categories that need a project (project costs).
 */
function rebuildActuals_() {
  repairSubcats_();   // v1.7.1
  var cats = catRows_();
  var ix = txnIndex_();
  var agg = {};
  ix.T.rows.forEach(function (t) {
    if (s_(t.Status) !== 'Posted' || t.Type !== 'Out') return;
    var m = monthOf_(t.Date);
    if (!m) return;
    (ix.lines[s_(t.TxnID)] || []).forEach(function (l) {
      var c = catFind_(cats, l.Category, l.Subcategory) || catFind_(cats, l.Category, '');
      var ac = c ? s_(c.ActualsCategory) : 'Other';
      if (!ac) return;
      var proj = c && isYes_(c.NeedsProject) ? s_(l.ProjectName) : '';
      var k = m + '\u0001' + ac + '\u0001' + proj;
      if (!agg[k]) agg[k] = { Month: m, Category: ac, ProjectName: proj, Amount: 0, n: 0 };
      agg[k].Amount += num_(l.Amount);
      agg[k].n++;
    });
  });
  var rows = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) {
    return a.Month < b.Month ? -1 : a.Month > b.Month ? 1 : a.Category < b.Category ? -1 : a.Category > b.Category ? 1 : a.ProjectName < b.ProjectName ? -1 : 1;
  }).map(function (r) { return { Month: r.Month, Category: r.Category, ProjectName: r.ProjectName, Amount: r2_(r.Amount), Note: r.n + ' line' + (r.n === 1 ? '' : 's') }; });
  var sh = sheet_('MonthlyActuals');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(1, sh.getLastColumn())).clearContent();
  forget_('MonthlyActuals');
  appendRows_('MonthlyActuals', rows);
  return rows.length;
}

function rebuildActualsApi_(me) {
  need_(me, 'edit');
  var lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try { var n = rebuildActuals_(); actualsBuilt_(); return n; } finally { lock.releaseLock(); }
}

/* ---------- v1.9.0: MonthlyActuals is rebuilt after the save, not during it ---------- */
// A save only marks MonthlyActuals as out of date (Script Property actuals_dirty). Then, in this order:
//  1. the page asks for flushActuals a moment after the save, in its own server call, so the person isn't kept waiting;
//  2. the actualsTick trigger (every 5 minutes) rebuilds it if a flush was missed (page closed straight after saving);
//  3. the nightly trigger rebuilds it in full anyway.

function markActualsDirty_() { props_().setProperty('actuals_dirty', String(Date.now())); }

function actualsBuilt_() {
  var p = props_();
  p.deleteProperty('actuals_dirty');
  p.setProperty('actuals_built', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'));
}

function actualsStatus_() {
  var p = props_();
  return { dirty: !!p.getProperty('actuals_dirty'), builtAt: p.getProperty('actuals_built') || '' };
}

/**
 * Rebuilds MonthlyActuals if a save marked it out of date. Uses the document lock, not the script lock that saves
 * use, so a save made while it runs isn't held up. If a save lands during the rebuild, the flag stays and the
 * next flush or tick rebuilds again.
 */
function rebuildIfDirty_(waitMs) {
  var p = props_();
  var mark = p.getProperty('actuals_dirty');
  if (!mark) return { rebuilt: false, rows: null };
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(waitMs || 0)) return { rebuilt: false, rows: null, busy: true };
  try {
    mark = p.getProperty('actuals_dirty');
    if (!mark) return { rebuilt: false, rows: null };
    var n = rebuildActuals_();
    if (p.getProperty('actuals_dirty') === mark) actualsBuilt_();
    else p.setProperty('actuals_built', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'));
    return { rebuilt: true, rows: n };
  } finally { lock.releaseLock(); }
}

function flushActualsApi_(me) {
  var r = rebuildIfDirty_(20000);
  var st = actualsStatus_();
  st.rebuilt = r.rebuilt; st.rows = r.rows;
  try { ensureActualsTick_(); } catch (e) { }
  return st;
}

/** Installs the 5-minute safety-net trigger once (remembered in Script Properties). */
function ensureActualsTick_(force) {
  var p = props_();
  if (!force && p.getProperty('actuals_tick') === 'on') return;
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'actualsTick'; });
  if (!has) ScriptApp.newTrigger('actualsTick').timeBased().everyMinutes(5).create();
  p.setProperty('actuals_tick', 'on');
}

/** Trigger only (or the owner from the editor): rebuilds MonthlyActuals if a save left it out of date. */
function actualsTick(e) {
  if (!isTriggerCall_(e)) ownerOnly_();
  rebuildIfDirty_(0);
}

/* ---------- Link 7: BooksStatus (v1.3.0), as Terra Finance's ---------- */

/**
 * Rewrites BooksStatus: one row per month from the first month in the books (the earliest account opening date or
 * entry, whichever is earlier) to the current month (or the locked month, if later). Locked = Y for months up to
 * locked_through. LockedOn / LockedBy are kept in Script Properties (books_lock_stamps): when a lock change locks a
 * month that has none, it gets this change's time and person; a month that is unlocked loses them. Months locked
 * before v1.3.0 get theirs at the first lock change after it.
 * lockChanged = true only from Reconcile > Set lock; setup and the nightly run just rewrite the tab.
 */
function writeBooksStatus_(me, lockChanged) {
  var lt = settings_().locked_through || '';
  var p = props_(), stamps = {};
  try { stamps = JSON.parse(p.getProperty('books_lock_stamps') || '{}') || {}; } catch (e) { stamps = {}; }
  var first = '';
  var bs = booksStart_();
  if (bs) first = monthOf_(bs);
  readTable_('Transactions').rows.forEach(function (t) { var m = monthOf_(t.Date); if (m && (!first || m < first)) first = m; });
  var last = monthOf_(new Date());
  if (lt && lt > last) last = lt;
  var months = first && first <= last ? monthRange_(first, last) : [];
  if (lockChanged) {
    var now = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), who = me ? me.email : 'owner';
    Object.keys(stamps).forEach(function (m) { if (!lt || m > lt) delete stamps[m]; });
    months.forEach(function (m) { if (lt && m <= lt && !stamps[m]) stamps[m] = { on: now, by: who }; });
    p.setProperty('books_lock_stamps', JSON.stringify(stamps));
  }
  var rows = months.map(function (m) {
    var locked = !!lt && m <= lt, st = locked ? stamps[m] : null;
    return { Year: m.slice(0, 4), Month: m, Locked: locked ? 'Y' : '', LockedOn: st ? st.on : '', LockedBy: st ? st.by : '' };
  });
  var sh = sheet_('BooksStatus');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(1, sh.getLastColumn())).clearContent();
  forget_('BooksStatus');
  appendRows_('BooksStatus', rows);
  return rows.length;
}
