/**
 * Mongrel Finance v1.0.0 — Reports.gs (from Terra Finance v1.1.0)
 * Home screen, reports, and reconciling accounts against bank statements.
 */

function balanceOf_(acct, txns, upTo) {
  var b = num_(acct.OpeningBalance), from = s_(acct.OpeningDate);
  txns.forEach(function (t) {
    if (s_(t.Status) !== 'Posted') return;
    if (from && t.Date < from) return;
    if (upTo && t.Date > upTo) return;
    var a = num_(t.Amount);
    if (t.Account === acct.Name) b += t.Type === 'In' ? a : -a;
    if (t.Type === 'Transfer' && t.ToAccount === acct.Name) b += a;
  });
  return r2_(b);
}

function daysBetween_(a, b) {
  var x = toDate_(a), y = toDate_(b);
  if (!x || !y) return 0;
  return Math.round((y.getTime() - x.getTime()) / 864e5);
}

function addMonths_(m, n) {
  var p = m.split('-'), d = new Date(+p[0], +p[1] - 1 + n, 1);
  return Utilities.formatDate(d, TZ, 'yyyy-MM');
}

function monthRange_(from, to) {
  var out = [], m = from, guard = 0;
  while (m <= to && guard++ < 240) { out.push(m); m = addMonths_(m, 1); }
  return out;
}

/* ---------- home ---------- */

function dashboardApi_(me) {
  var accts = readTable_('Accounts').rows.map(acctOut_);
  var ix = txnIndex_();
  var txns = ix.T.rows;
  var today = todayStr_(), month = today.slice(0, 7);
  var warnings = [];

  var accounts = accts.filter(function (a) { return a.Active; }).map(function (a) {
    return { Name: a.Name, Type: a.Type, balance: balanceOf_(a, txns, ''), hasOpening: s_(a.OpeningDate) !== '' || s_(a.OpeningBalance) !== '' };
  });
  if (!accounts.length) warnings.push('Add Mongrel\'s bank and cash accounts in Setup > Accounts to start.');
  else if (accounts.some(function (a) { return !a.hasOpening; })) warnings.push('Some accounts have no opening balance yet, so their balances count only the entries made here.');

  var mIn = 0, mOut = 0;
  txns.forEach(function (t) {
    if (s_(t.Status) !== 'Posted' || monthOf_(t.Date) !== month) return;
    if (t.Type === 'In') mIn += num_(t.Amount);
    if (t.Type === 'Out') mOut += num_(t.Amount);
  });

  var ds = duesState_();
  if (ds.warning) warnings.push(ds.warning);
  function aging(dir) {
    var b = { notDue: 0, d30: 0, d60: 0, over: 0, total: 0, count: 0 };
    ds.dues.forEach(function (d) {
      if (d.flow !== dir || (d.status !== 'Open' && d.status !== 'Part paid')) return;
      var late = daysBetween_(d.DueOn || d.IssuedOn, today);
      var k = !(d.DueOn || d.IssuedOn) || late <= 0 ? 'notDue' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : 'over';
      b[k] += d.outstanding; b.total += d.outstanding; b.count++;
    });
    Object.keys(b).forEach(function (k) { if (k !== 'count') b[k] = r2_(b[k]); });
    return b;
  }

  var dueCats = {};
  // Design fees are listed only once the Framework sends design milestones as dues (DMS-…).
  var hasDesignDues = ds.dues.some(function (d) { return lc_(d.Source) === 'design milestone'; });
  DUE_CATS_.forEach(function (c) { if (c !== CAT.DESIGN_FEE || hasDesignDues) dueCats[lc_(c)] = 1; });
  var stl = settledByTxn_();
  var unmatched = [];
  txns.forEach(function (t) {
    if (s_(t.Status) !== 'Posted' || t.Type === 'Transfer') return;
    var lines = ix.lines[s_(t.TxnID)] || [];
    var dueAmt = lines.reduce(function (s, l) { return s + (dueCats[lc_(l.Category)] ? num_(l.Amount) - num_(l.Withheld) : 0); }, 0);
    if (dueAmt <= 0) return;
    var left = r2_(Math.min(dueAmt, num_(t.Amount)) - (stl[s_(t.TxnID)] || 0));
    if (left > 0.005) unmatched.push({ TxnID: t.TxnID, Date: t.Date, Type: t.Type, Party: t.Party, Description: t.Description, left: left });
  });
  unmatched.sort(function (a, b) { return a.Date < b.Date ? 1 : -1; });

  var recs = {};
  readTable_('Reconciliations').rows.forEach(function (r) { recs[s_(r.Account) + '|' + monthOf_(r.Month)] = Math.abs(num_(r.Difference)) < 0.005; });
  var lastMonth = addMonths_(month, -1), unrec = [];
  accts.filter(function (a) { return a.Active && a.Type === 'Bank'; }).forEach(function (a) {
    // Reconciling starts at the opening date; history before it is not reconciled.
    var first = s_(a.OpeningDate) ? monthOf_(a.OpeningDate) : '';
    if (!first) txns.forEach(function (t) { if ((t.Account === a.Name || t.ToAccount === a.Name) && (!first || monthOf_(t.Date) < first)) first = monthOf_(t.Date); });
    if (!first) return;
    var from = first < addMonths_(lastMonth, -5) ? addMonths_(lastMonth, -5) : first;
    monthRange_(from, lastMonth).forEach(function (m) { if (!recs[a.Name + '|' + m]) unrec.push({ Account: a.Name, Month: m }); });
  });

  return {
    month: month, accounts: accounts, totalBalance: r2_(accounts.reduce(function (s, a) { return s + a.balance; }, 0)),
    monthIn: r2_(mIn), monthOut: r2_(mOut), toCollect: aging('In'), toPay: aging('Out'),
    unmatched: unmatched.slice(0, 30), unmatchedCount: unmatched.length, unreconciled: unrec, warnings: warnings,
    lockedThrough: settings_().locked_through || ''
  };
}

/* ---------- reports ---------- */

function reportApi_(me, a) {
  var kind = s_(a.kind);
  var from = monthOf_(a.from) || addMonths_(todayStr_().slice(0, 7), -5);
  var to = monthOf_(a.to) || todayStr_().slice(0, 7);
  if (from > to) { var x = from; from = to; to = x; }
  var months = monthRange_(from, to);
  var ix = txnIndex_();
  var posted = ix.T.rows.filter(function (t) { return s_(t.Status) === 'Posted'; });
  var inRange = function (t) { var m = monthOf_(t.Date); return m >= from && m <= to; };
  var cats = catRows_();

  if (kind === 'monthly') {
    var agg = {};
    posted.filter(inRange).forEach(function (t) {
      if (t.Type === 'Transfer') return;
      (ix.lines[s_(t.TxnID)] || []).forEach(function (l) {
        var k = t.Type + '\u0001' + s_(l.Category);
        if (!agg[k]) agg[k] = { dir: t.Type, cat: s_(l.Category), m: {} };
        var m = monthOf_(t.Date);
        agg[k].m[m] = (agg[k].m[m] || 0) + num_(l.Amount);
      });
    });
    var keys = Object.keys(agg).sort(function (p, q) { var A = agg[p], B = agg[q]; return A.dir !== B.dir ? (A.dir === 'In' ? -1 : 1) : A.cat < B.cat ? -1 : 1; });
    var rows = keys.map(function (k) {
      var r = agg[k], tot = 0;
      var vals = months.map(function (m) { var v = r2_(r.m[m] || 0); tot += v; return v; });
      return [r.dir === 'In' ? 'Money in' : 'Money out', r.cat].concat(vals, [r2_(tot)]);
    });
    ['In', 'Out'].forEach(function (d) {
      var vals = months.map(function (m) { return r2_(keys.filter(function (k) { return agg[k].dir === d; }).reduce(function (s, k) { return s + (agg[k].m[m] || 0); }, 0)); });
      rows.push([d === 'In' ? 'Total in' : 'Total out', ''].concat(vals, [r2_(vals.reduce(function (s, v) { return s + v; }, 0))]));
    });
    return { title: 'Money in and out by category, ' + from + ' to ' + to, columns: ['', 'Category'].concat(months, ['Total']), rows: rows, money: 2,
      note: 'Gross line amounts (before any tax withheld). Transfers between Mongrel\'s accounts are left out.' };
  }

  if (kind === 'cashflow') {
    var accts = readTable_('Accounts').rows.map(acctOut_);
    var rowsC = months.map(function (m) {
      var i = 0, o = 0;
      posted.forEach(function (t) { if (monthOf_(t.Date) !== m) return; if (t.Type === 'In') i += num_(t.Amount); if (t.Type === 'Out') o += num_(t.Amount); });
      var close = accts.reduce(function (s, ac) { return s + balanceOf_(ac, posted, monthEnd_(m)); }, 0);
      return [m, r2_(i), r2_(o), r2_(i - o), r2_(close)];
    });
    return { title: 'Cash flow, ' + from + ' to ' + to, columns: ['Month', 'In', 'Out', 'Net', 'Closing balance (all accounts)'], rows: rowsC, money: 1,
      note: 'Cash actually received and paid. Closing balance includes opening balances where set.' };
  }

  if (kind === 'projectcost') {
    // Mongrel: money collected and spent per project, by what each cost is sent to the Framework as.
    var COLS = ['Consultants', 'Partner shares', 'Bonuses', 'CA fee', 'Design expenses', 'Reimbursables', 'Referrals'];
    var jobs = {};
    var job = function (n) { if (!jobs[n]) { jobs[n] = { coll: 0, ops: 0, c: {} }; COLS.forEach(function (k) { jobs[n].c[k] = 0; }); } return jobs[n]; };
    posted.filter(function (t) { return !a.allTime ? inRange(t) : true; }).forEach(function (t) {
      (ix.lines[s_(t.TxnID)] || []).forEach(function (l) {
        var p = s_(l.ProjectName);
        if (!p || (a.project && p !== a.project)) return;
        var j = job(p), amt = num_(l.Amount);
        if (t.Type === 'In') { j.coll += amt; return; }
        if (t.Type !== 'Out') return;
        var c = catFind_(cats, l.Category, l.Subcategory) || catFind_(cats, l.Category, '');
        var ac = c ? s_(c.ActualsCategory) : '';
        if (COLS.indexOf(ac) >= 0) j.c[ac] += amt; else j.ops += amt;
      });
    });
    var rowsJ = Object.keys(jobs).sort().map(function (n) {
      var j = jobs[n], cost = j.ops + COLS.reduce(function (s, k) { return s + j.c[k]; }, 0);
      return [n, r2_(j.coll)].concat(COLS.map(function (k) { return r2_(j.c[k]); }), [r2_(j.ops), r2_(cost), r2_(j.coll - cost)]);
    });
    var known = {};
    (trackerProjects_().list || []).forEach(function (p) { known[lc_(p.name)] = 1; });
    var unknown = rowsJ.filter(function (r) { return !known[lc_(r[0])]; }).map(function (r) { return r[0]; });
    return { title: 'Project cost ' + (a.allTime ? '(all time)' : from + ' to ' + to), money: 1,
      columns: ['Project', 'Collected'].concat(COLS, ['Other costs tagged', 'Total cost', 'Collected less cost']),
      rows: rowsJ, note: unknown.length ? 'Not in Terra Tracker\'s project list: ' + unknown.join(', ') + '. Fix them in Setup > Project names.' : 'Every project name matches Terra Tracker.' };
  }

  if (kind === 'statement') {
    var acct = acctIndex_()[s_(a.account)];
    if (!acct) throw new Error('Choose an account.');
    var startDate = from + '-01';
    var opening = r2_(balanceOf_(acct, posted, fmtDate_(new Date(toDate_(startDate).getTime() - 864e5))));
    var bal = opening, sal = salaryCats_();
    var rowsS = [['', '', 'Opening balance', '', '', '', r2_(opening)]];
    posted.filter(function (t) { return (t.Account === acct.Name || t.ToAccount === acct.Name) && inRange(t) && (!s_(acct.OpeningDate) || t.Date >= s_(acct.OpeningDate)); })
      .sort(function (p, q) { return p.Date < q.Date ? -1 : p.Date > q.Date ? 1 : String(p.EnteredAt) < String(q.EnteredAt) ? -1 : 1; })
      .forEach(function (t) {
        var o = txnOut_(t, ix.lines[s_(t.TxnID)], 0, me, sal);
        var inflow = t.Type === 'In' || (t.Type === 'Transfer' && t.ToAccount === acct.Name);
        var amt = num_(t.Amount);
        bal += inflow ? amt : -amt;
        var who = t.Type === 'Transfer' ? (inflow ? 'From ' + t.Account : 'To ' + t.ToAccount) : o.Party;
        rowsS.push([t.Date, t.TxnID, who + (o.Description ? ' · ' + o.Description : ''), s_(t.RefNo), inflow ? r2_(amt) : '', inflow ? '' : r2_(amt), r2_(bal)]);
      });
    return { title: 'Statement: ' + acct.Name + ', ' + from + ' to ' + to, columns: ['Date', 'Entry', 'Who / what', 'Ref', 'In', 'Out', 'Balance'], rows: rowsS, money: 4 };
  }

  if (kind === 'actuals') {
    var rowsA = readTable_('MonthlyActuals').rows.filter(function (r) { var m = monthOf_(r.Month); return m >= from && m <= to; })
      .map(function (r) { return [monthOf_(r.Month), s_(r.Category), s_(r.ProjectName), r2_(r.Amount), s_(r.Note)]; });
    return { title: 'MonthlyActuals (what the Framework reads), ' + from + ' to ' + to, columns: ['Month', 'Category', 'ProjectName', 'Amount', 'Note'], rows: rowsA, money: 3,
      note: 'Rebuilt after every change and every night at 2 am.' };
  }

  if (kind === 'withheld') {
    var rowsW = [];
    readTable_('Settlements').rows.forEach(function (s) {
      var m = monthOf_(s.Date);
      if (num_(s.Withheld) > 0 && m >= from && m <= to) {
        var t = txnById_(s.TxnID);
        rowsW.push([s_(s.Date), 'Withheld from Mongrel (ask for a 2307)', t ? s_(t.Party) : '', s_(s.DueID), r2_(s.Withheld)]);
      }
    });
    posted.filter(inRange).forEach(function (t) {
      if (t.Type !== 'Out' && t.Type !== 'In') return;
      var w = (ix.lines[s_(t.TxnID)] || []).reduce(function (s, l) { return s + num_(l.Withheld); }, 0);
      if (w > 0) rowsW.push([s_(t.Date), t.Type === 'Out' ? 'Withheld by Mongrel (to remit to BIR)' : 'Withheld from Mongrel (ask for a 2307)', s_(t.Party), s_(t.TxnID), r2_(w)]);
    });
    rowsW.sort(function (p, q) { return p[0] < q[0] ? -1 : 1; });
    return { title: 'Tax withheld, ' + from + ' to ' + to, columns: ['Date', 'Kind', 'Party', 'Due / entry', 'Amount'], rows: rowsW, money: 4 };
  }

  throw new Error('Unknown report.');
}

/* ---------- reconciling ---------- */

function reconViewApi_(me, a) {
  var acct = acctIndex_()[s_(a.account)];
  if (!acct) throw new Error('Choose an account.');
  var txns = readTable_('Transactions').rows;
  var first = s_(acct.OpeningDate) ? monthOf_(acct.OpeningDate) : '';
  if (!first) txns.forEach(function (t) { if ((t.Account === acct.Name || t.ToAccount === acct.Name) && (!first || monthOf_(t.Date) < first)) first = monthOf_(t.Date); });
  var now = todayStr_().slice(0, 7);
  if (!first) first = now;
  if (first < addMonths_(now, -23)) first = addMonths_(now, -23);
  var recs = {};
  readTable_('Reconciliations').rows.forEach(function (r) { if (s_(r.Account) === acct.Name) recs[monthOf_(r.Month)] = r; });
  var months = monthRange_(first, now).reverse().map(function (m) {
    var book = balanceOf_(acct, txns, monthEnd_(m));
    var r = recs[m];
    return { Month: m, BookBalance: book, StatementBalance: r ? num_(r.StatementBalance) : '', Difference: r ? r2_(num_(r.StatementBalance) - book) : '',
      CheckedBy: r ? s_(r.CheckedBy) : '', CheckedOn: r ? s_(r.CheckedOn) : '', Note: r ? s_(r.Note) : '', savedBook: r ? num_(r.BookBalance) : '' };
  });
  return { account: acct.Name, months: months, lockedThrough: settings_().locked_through || '' };
}

function saveReconApi_(me, a) {
  need_(me, 'edit');
  return withLock_(function () {
    var acct = acctIndex_()[s_(a.account)];
    if (!acct) throw new Error('Choose an account.');
    var m = monthOf_(a.month);
    if (!m) throw new Error('Choose a month.');
    if (s_(a.statement) === '') throw new Error('Enter the statement\'s closing balance.');
    var book = balanceOf_(acct, readTable_('Transactions').rows, monthEnd_(m));
    var stmt = r2_(a.statement);
    var row = { Account: acct.Name, Month: m, StatementBalance: stmt, BookBalance: book, Difference: r2_(stmt - book), CheckedBy: me.email, CheckedOn: new Date(), Note: s_(a.note) };
    var cur = readTable_('Reconciliations').rows.filter(function (r) { return s_(r.Account) === acct.Name && monthOf_(r.Month) === m; })[0];
    if (cur) updateRow_('Reconciliations', cur._row, row); else appendRows_('Reconciliations', [row]);
    audit_(me, 'reconcile', 'Reconciliations', acct.Name + ' ' + m, cur ? stripRow_(cur) : null, row);
    return row;
  });
}

function lockMonthApi_(me, a) {
  need_(me, 'lock');
  var m = s_(a.month) ? monthOf_(a.month) : '';
  if (s_(a.month) && !m) throw new Error('Choose a month (YYYY-MM).');
  var before = settings_().locked_through || '';
  setSetting_('locked_through', m);
  audit_(me, 'lock', 'Settings', 'locked_through', before, m);
  writeBooksStatus_(me, true);   // v1.3.0: the Framework reads which months are locked (Link 7)
  return m;
}
