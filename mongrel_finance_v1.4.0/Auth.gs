/**
 * Mongrel Finance v1.0.0 — Auth.gs (from Terra Finance v1.10.0)
 * Sign-in by emailed link, exactly as in terra_systems_contract.md ("Reference: sign-in by emailed link").
 * People are added in advance with a role; nobody signs in until an admin sends them a link,
 * and each person chooses their own password from that link.
 */

var SESSION_DAYS = 30;     // sessions made before v1.10.0 (kept until they run out)
var TRUST_DAYS = 180;      // v1.10.0: "Trust this device": 180 days, renewed each day the device is used
var SHORT_HOURS = 12;      // v1.10.0: not trusted: 12 hours, and the page keeps the token only until the browser closes
var LINK_DAYS = 7;
var MAX_FAILS = 8;
var LOCK_MINUTES = 15;
var HASH_ROUNDS = 300;

// What each role may do. What a role may not see is cut out on the server.
var ROLES = {
  'Super Admin': { edit: true, people: true, settings: true, lock: true, payroll: true },
  'Finance': { edit: true, payroll: true },
  'Management': {},
  'Viewer': {}
};

/* ---------- hashing ---------- */

function hex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function hash_(salt, pw) {
  var h = salt + ':' + pw;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    h = hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + ':' + salt, Utilities.Charset.UTF_8));
  }
  return h;
}

function safeEq_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function randomCode_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }

/* ---------- people ---------- */

function findUser_(email) {
  var e = lc_(email);
  if (!e) return null;
  return readTable_('Users').rows.filter(function (u) { return lc_(u.Email) === e; })[0] || null;
}

function me_(email) {
  var u = findUser_(email);
  if (!u || !isYes_(u.Active)) return null;
  var role = ROLES[s_(u.Role)] ? s_(u.Role) : 'Viewer';
  return { email: s_(u.Email), name: s_(u.Name) || s_(u.Email), role: role, perms: ROLES[role] };
}

function need_(me, perm) {
  if (!me || !me.perms[perm]) throw new Error('You don\'t have access to do that.');
}

/* ---------- sessions and links (Script Properties) ---------- */

function props_() { return PropertiesService.getScriptProperties(); }

/* ---------- sessions and trusted devices (v1.10.0) ---------- */
// A session is Script Property sess_<token> = { e: email, x: expires (ms), t: 1 trusted / 0 not,
// d: device name the page reported (e.g. "Mac · Chrome"), c: created (ms), u: last used (ms) }.
// Trusted: TRUST_DAYS, pushed forward at most once a day while the device is used. Not trusted: SHORT_HOURS, fixed.
// Sessions from before v1.10.0 have no t and keep their 30-day expiry.

function deviceName_(d) { return s_(d).replace(/[^\w .·()\/+-]/g, '').slice(0, 60) || 'Unknown device'; }

function newSession_(email, opt) {
  opt = opt || {};
  var token = randomCode_(), now = Date.now(), trust = opt.trust === true;
  props_().setProperty('sess_' + token, JSON.stringify({
    e: email, x: now + (trust ? TRUST_DAYS * 864e5 : SHORT_HOURS * 36e5), t: trust ? 1 : 0, d: deviceName_(opt.device), c: now, u: now
  }));
  return token;
}

function sessionEmail_(token) {
  token = s_(token);
  if (!/^[A-Za-z0-9]{32,80}$/.test(token)) return '';
  var raw = props_().getProperty('sess_' + token);
  if (!raw) return '';
  var s;
  try { s = JSON.parse(raw); } catch (e) { return ''; }
  var now = Date.now();
  if (!s || s.x < now) { props_().deleteProperty('sess_' + token); return ''; }
  // Keep a trusted device signed in while it's used; note when any device was last used (at most hourly).
  var renew = s.t === 1 && s.x - now < (TRUST_DAYS - 1) * 864e5;
  if (renew || !s.u || now - s.u > 36e5) {
    if (renew) s.x = now + TRUST_DAYS * 864e5;
    s.u = now;
    try { props_().setProperty('sess_' + token, JSON.stringify(s)); } catch (e) { }
  }
  return s.e;
}

/** A short public id for a session, so the page can name one without ever seeing another session's token. */
function sessionId_(token) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'sid:' + token, Utilities.Charset.UTF_8)).slice(0, 16); }

function mySessions_(email, token) {
  var all = props_().getProperties(), e = lc_(email), now = Date.now(), out = [];
  var fmt = function (ms) { return ms ? Utilities.formatDate(new Date(ms), TZ, 'yyyy-MM-dd HH:mm') : ''; };
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0) return;
    var v; try { v = JSON.parse(all[k]); } catch (x) { return; }
    if (!v || lc_(v.e) !== e || v.x < now) return;
    var tok = k.slice(5);
    out.push({
      id: sessionId_(tok), current: tok === s_(token), device: v.d || 'Signed in before trusted devices', trusted: v.t === 1,
      older: v.t == null, created: fmt(v.c), lastUsed: fmt(v.u), expires: fmt(v.x), _u: v.u || 0
    });
  });
  out.sort(function (a, b) { return (b.current - a.current) || (b._u - a._u); });
  out.forEach(function (o) { delete o._u; });
  return out;
}

/** Your devices: every place you're signed in, with when it was last used. */
function mySessionsApi_(me, a, token) { return mySessions_(me.email, token); }

/** Signs out one of your devices (a.id), or every other device (a.id = 'others'). */
function endMySessionApi_(me, a, token) {
  var id = s_(a.id);
  if (id === 'others') { endSessions_(me.email, s_(token)); return mySessions_(me.email, token); }
  var p = props_(), all = p.getProperties(), e = lc_(me.email);
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0) return;
    try { if (lc_(JSON.parse(all[k]).e) === e && sessionId_(k.slice(5)) === id) p.deleteProperty(k); } catch (x) { }
  });
  return mySessions_(me.email, token);
}

function endSessions_(email, keepToken) {
  var p = props_(), all = p.getProperties(), e = lc_(email);
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0 || k === 'sess_' + keepToken) return;
    try { if (lc_(JSON.parse(all[k]).e) === e) p.deleteProperty(k); } catch (x) { p.deleteProperty(k); }
  });
}

function cancelLinks_(email) {
  var p = props_(), all = p.getProperties(), e = lc_(email);
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('link_') !== 0) return;
    try { if (lc_(JSON.parse(all[k]).e) === e) p.deleteProperty(k); } catch (x) { p.deleteProperty(k); }
  });
}

function linkUntil_(email) {
  var all = props_().getProperties(), e = lc_(email), until = '';
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('link_') !== 0) return;
    try { var v = JSON.parse(all[k]); if (lc_(v.e) === e && v.x > Date.now()) until = Utilities.formatDate(new Date(v.x), TZ, 'yyyy-MM-dd HH:mm'); } catch (x) { }
  });
  return until;
}

function clearExpired_() {
  var p = props_(), all = p.getProperties(), now = Date.now();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('sess_') !== 0 && k.indexOf('link_') !== 0) return;
    try { if (JSON.parse(all[k]).x < now) p.deleteProperty(k); } catch (x) { p.deleteProperty(k); }
  });
}

/**
 * Sends a sign-in link. Also clears the person's password and ends their sessions, so the same
 * action is the first invite, the "forgot password" fix and an emergency lock.
 */
function sendLink_(email) {
  var u = findUser_(email);
  if (!u) throw new Error('No one with that email in Users.');
  if (!isYes_(u.Active)) throw new Error('That person is not active.');
  var url0 = props_().getProperty('WEBAPP_URL');
  if (!url0) throw new Error('Set the web app link first (spreadsheet menu Mongrel Finance > Set web app link…).');
  cancelLinks_(u.Email);
  endSessions_(u.Email, '');
  updateRow_('Users', u._row, { PassHash: '', Salt: '', PassSetDate: '' });
  var code = randomCode_();
  props_().setProperty('link_' + code, JSON.stringify({ e: s_(u.Email), x: Date.now() + LINK_DAYS * 864e5 }));
  var url = url0 + '?invite=' + code;
  var res = { email: s_(u.Email), url: url, emailed: false, error: '' };
  try {
    var name = s_(u.Name) || 'there';
    MailApp.sendEmail({
      to: s_(u.Email),
      subject: 'Your Mongrel Finance sign-in link',
      name: 'Mongrel Finance',
      body: 'Hi ' + name + ',\n\nChoose your Mongrel Finance password here (works once, valid 7 days):\n' + url + '\n',
      htmlBody: '<p>Hi ' + escHtml_(name) + ',</p><p>Choose your Mongrel Finance password here. The link works once and is valid for 7 days.</p>' +
        '<p><a href="' + url + '" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none;border-radius:6px">Choose my password</a></p>' +
        '<p style="color:#777;font-size:12px">If the button doesn\'t work, copy this address into your browser:<br>' + url + '</p>'
    });
    res.emailed = true;
  } catch (e) { res.error = e.message; }
  return res;
}

function escHtml_(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

/* ---------- public steps (no session needed) ---------- */

function pubSignIn_(a) {
  var email = lc_(a.email), pw = String(a.password || '');
  if (!email || !pw) throw new Error('Enter your email and password.');
  var cache = CacheService.getScriptCache(), fk = 'fail_' + email;
  var fails = num_(cache.get(fk));
  if (fails >= MAX_FAILS) throw new Error('Too many wrong tries. Try again in ' + LOCK_MINUTES + ' minutes.');
  var u = findUser_(email);
  if (!u || !isYes_(u.Active)) { cache.put(fk, String(fails + 1), LOCK_MINUTES * 60); throw new Error('Wrong email or password.'); }
  if (!s_(u.PassHash)) throw new Error('You don\'t have a password yet. Ask a Super Admin to send you a sign-in link.');
  if (!safeEq_(hash_(s_(u.Salt), pw), s_(u.PassHash))) {
    cache.put(fk, String(fails + 1), LOCK_MINUTES * 60);
    throw new Error('Wrong email or password.');
  }
  cache.remove(fk);
  clearExpired_();
  updateRow_('Users', u._row, { LastLogin: new Date() });
  var trust = a.trust === true;
  return { token: newSession_(s_(u.Email), { trust: trust, device: a.device }), email: s_(u.Email), trusted: trust };
}

function linkInfo_(code) {
  code = s_(code);
  if (!/^[A-Za-z0-9]{32,80}$/.test(code)) return null;
  var raw = props_().getProperty('link_' + code);
  if (!raw) return null;
  var v; try { v = JSON.parse(raw); } catch (e) { return null; }
  if (!v || v.x < Date.now()) { props_().deleteProperty('link_' + code); return null; }
  var u = findUser_(v.e);
  if (!u || !isYes_(u.Active)) return null;
  return { user: u, email: s_(u.Email), name: s_(u.Name) || s_(u.Email) };
}

function pubCheckLink_(a) {
  var i = linkInfo_(a.code);
  return i ? { ok: true, email: i.email, name: i.name } : { ok: false };
}

function pubSetPassword_(a) {
  var pw = String(a.password || '');
  if (pw.length < 8) throw new Error('Use at least 8 characters.');
  return withLock_(function () {
    var i = linkInfo_(a.code);
    if (!i) throw new Error('This link has been used or has expired. Ask a Super Admin for a new one.');
    var salt = Utilities.getUuid().replace(/-/g, '');
    updateRow_('Users', i.user._row, { PassHash: hash_(salt, pw), Salt: salt, PassSetDate: new Date(), LastLogin: new Date() });
    props_().deleteProperty('link_' + s_(a.code));
    endSessions_(i.email, '');
    var trust = a.trust === true;
    return { token: newSession_(i.email, { trust: trust, device: a.device }), email: i.email, trusted: trust };
  });
}

/* ---------- signed-in account actions ---------- */

function changePasswordApi_(me, a, token) {
  var u = findUser_(me.email);
  if (!u || !s_(u.PassHash) || !safeEq_(hash_(s_(u.Salt), String(a.current || '')), s_(u.PassHash))) {
    throw new Error('Your current password is wrong.');
  }
  var pw = String(a.password || '');
  if (pw.length < 8) throw new Error('Use at least 8 characters.');
  var salt = Utilities.getUuid().replace(/-/g, '');
  updateRow_('Users', u._row, { PassHash: hash_(salt, pw), Salt: salt, PassSetDate: new Date() });
  endSessions_(me.email, token);
  return true;
}

function signOutApi_(me, a, token) {
  props_().deleteProperty('sess_' + s_(token));
  return true;
}

/* ---------- people list (Super Admin) ---------- */

function listUsersApi_(me) {
  need_(me, 'people');
  return readTable_('Users').rows.map(function (u) {
    return {
      Email: s_(u.Email), Name: s_(u.Name), Role: s_(u.Role), Active: isYes_(u.Active), DateAdded: u.DateAdded || '',
      hasPw: !!s_(u.PassHash), PassSetDate: u.PassSetDate || '', LastLogin: u.LastLogin || '', linkUntil: linkUntil_(u.Email)
    };
  });
}

function saveUserApi_(me, a) {
  need_(me, 'people');
  return withLock_(function () {
    var email = s_(a.Email), orig = s_(a.orig);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Enter a valid email.');
    var role = s_(a.Role);
    if (!ROLES[role]) throw new Error('Choose a role.');
    var active = a.Active === true || isYes_(a.Active);
    var users = readTable_('Users').rows;
    var other = users.filter(function (u) { return lc_(u.Email) === lc_(email) && lc_(u.Email) !== lc_(orig); })[0];
    if (other) throw new Error('Someone with that email is already in the list.');
    if (orig) {
      var u = users.filter(function (x) { return lc_(x.Email) === lc_(orig); })[0];
      if (!u) throw new Error('Person not found.');
      if (lc_(orig) === lc_(me.email) && (role !== 'Super Admin' || !active || lc_(email) !== lc_(orig))) {
        throw new Error('You can\'t change your own email, role or active status. Ask another Super Admin.');
      }
      var before = { Email: u.Email, Name: u.Name, Role: u.Role, Active: u.Active };
      var patch = { Email: email, Name: s_(a.Name), Role: role, Active: active };
      if (lc_(email) !== lc_(orig)) { patch.PassHash = ''; patch.Salt = ''; patch.PassSetDate = ''; cancelLinks_(orig); endSessions_(orig, ''); }
      if (!active) { endSessions_(orig, ''); cancelLinks_(orig); }
      updateRow_('Users', u._row, patch);
      audit_(me, 'edit', 'Users', email, before, patch);
    } else {
      appendRows_('Users', [{ Email: email, Name: s_(a.Name), Role: role, Active: active, DateAdded: new Date() }]);
      audit_(me, 'add', 'Users', email, null, { Email: email, Name: a.Name, Role: role, Active: active });
    }
    return true;
  });
}

function sendLinkApi_(me, a) {
  need_(me, 'people');
  var res = sendLink_(a.email);
  audit_(me, 'send link', 'Users', res.email, null, { emailed: res.emailed });
  return res;
}

/* ---------- the one way in ---------- */

/**
 * The page calls only this. Without a valid session it runs nothing but the sign-in steps.
 * With one, the signed-in person (from the session, never from the Google account) is passed in.
 */
function api_call(token, fn, args) {
  try {
    args = args || {};
    var pub = { signIn: pubSignIn_, checkLink: pubCheckLink_, setPasswordFromLink: pubSetPassword_ };
    var out;
    if (pub[fn]) {
      out = pub[fn](args);
    } else {
      var email = sessionEmail_(token);
      var me = email ? me_(email) : null;
      if (!me) { if (email) props_().deleteProperty('sess_' + s_(token)); return JSON.stringify({ signin: true }); }
      var f = api_()[fn];
      if (!f) throw new Error('Unknown action: ' + fn);
      out = f(me, args, token);
    }
    return JSON.stringify({ ok: true, data: out }, noSecrets_);
  } catch (e) {
    return JSON.stringify({ ok: false, error: String(e && e.message || e) });
  }
}

function noSecrets_(k, v) {
  if (k === 'PassHash' || k === 'Salt') return undefined;
  return v;
}
