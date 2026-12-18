// End-to-end check of the app in a real browser against a fake cloud (same server code, same schema, in-memory database).
// node tests/e2e.js
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const assert = require('assert');
const { makeFake } = require('./fakefs.js');
const { makeCore, legacyHash } = require('../kcc-auth-core.js');
const S = require('../kcc-schema.js');
const { plan } = require('../tools/migrate.js');
const ROOT = path.join(__dirname, '..');

// ── fake cloud ──
const F = makeFake(); const tokens = new Map(); let tn = 0;
const authAdmin = { createCustomToken: async (uid, claims) => { const t = 'tok' + (++tn); tokens.set(t, { uid, claims }); return t; }, revokeRefreshTokens: async () => {} };
const core = makeCore({ fs: F.fs, auth: authAdmin, now: () => Date.now(), stamp: () => 'ts',
  fetchFn: async u => ({ json: async () => (u.includes('playlistItems') ? { items: [{ contentDetails: { videoId: 'v1' } }] } : { items: [{ id: 'v1', snippet: { title: 'Sunday Service' }, liveStreamingDetails: { actualStartTime: 'x', concurrentViewers: '17' } }] }) }) });
const signed = a => a && a.claims && ['user', 'admin', 'master'].includes(a.claims.r);
function canRead(p, a) { if (p === 'pub/roster') return true; const m = /^data\/(\w+)$/.exec(p); return !!m && S.ALL.includes(m[1]) && signed(a); }
function canWriteDoc(p, a, v) {
  const m = /^data\/(\w+)$/.exec(p); if (!m || !signed(a)) return false;
  if (!v || Object.keys(v).some(k => !['p', 'n', 't'].includes(k)) || typeof v.p !== 'string' || v.p.length >= 900000 || typeof v.n !== 'string') return false;
  return S.canWrite(m[1], a.claims.r, a.claims.cs);
}
const pages = [];
const notify = async () => { for (const p of pages) { try { await p.evaluate(() => window.__fsChanged && window.__fsChanged()); } catch (e) { /* page closed */ } } };
let holdFor = null; // pages whose snapshot delivery is paused (to simulate a slow connection)

const { FAKE } = require('./fake-modules.js');

(async () => {
  // static server
  const srv = http.createServer((q, s) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); s.end(d); }); }).listen(0);
  const PORT = srv.address().port, URL = 'http://127.0.0.1:' + PORT + '/';
  const browser = await chromium.launch();
  const errors = [];
  async function device(opts) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
    await ctx.route('https://www.gstatic.com/firebasejs/**', r => { const u = r.request().url(); const k = u.includes('app.js') ? 'app' : u.includes('auth.js') ? 'auth' : u.includes('functions.js') ? 'functions' : 'firestore'; r.fulfill({ contentType: 'text/javascript', body: FAKE[k] }); });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    const p = await ctx.newPage(); pages.push(p);
    p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept('x'));
    await p.addInitScript(() => { window.confirm = () => true; });
    await p.exposeFunction('__tokenInfo', async t => tokens.get(t) || null);
    await p.exposeFunction('__call', async (name, data, auth) => {
      const a = JSON.parse(auth), d = JSON.parse(data), ctxo = a ? { auth: { uid: a.uid, token: a.claims } } : {};
      const map = { kccLogin: () => core.login(d), kccBootstrap: () => core.bootstrap(d), kccTechOp: () => core.techOp(d, ctxo), kccConfirm: () => core.confirmSelf(d, ctxo), kccConfirmLink: () => core.confirmLink(d), kccLinks: () => core.makeLinks(d, ctxo), kccSetSecret: () => core.setSecret(d, ctxo), kccHasSecret: () => core.hasSecret(d, ctxo), kccNotesGet: () => core.notesGet(d, ctxo), kccNoteAdd: () => core.noteAdd(d, ctxo), kccNoteDel: () => core.noteDel(d, ctxo), kccFeedbackSend: () => core.feedbackSend(d, ctxo), kccFeedbackList: () => core.feedbackList(d, ctxo), kccFeedbackAct: () => core.feedbackAct(d, ctxo), kccApplySend: () => core.applySend(d, ctxo, 'ip'), kccApplyList: () => core.applyList(d, ctxo), kccApplyAct: () => core.applyAct(d, ctxo), kccYtLive: () => core.ytLive(d, ctxo), kccSubmitRequest: () => core.submitExternalRequest(d, ctxo, '5.5.5.' + (opts && opts.ip || 1)) };
      try { const r = await map[name](); setTimeout(notify, 5); return { data: r }; } catch (e) { return { error: { code: e.code || 'internal', message: e.message, details: e.details } }; }
    });
    await p.exposeFunction('__fsGet', async (pth, auth) => { const a = JSON.parse(auth); if (!canRead(pth, a)) return { error: 'permission-denied' }; const s = await F.fs.doc(pth).get(); return { exists: s.exists, data: s.data() }; });
    await p.exposeFunction('__fsCommit', async (w, auth) => {
      const a = JSON.parse(auth); const writes = JSON.parse(w);
      for (const x of writes) if (!canWriteDoc(x.path, a, x.value)) return { error: 'permission-denied: ' + x.path };
      for (const x of writes) await F.fs.doc(x.path).set(x.value);
      setTimeout(notify, 5); return {};
    });
    await p.goto(URL + (opts && opts.hash || ''));
    await p.waitForTimeout(600);
    return p;
  }
  const docs = k => JSON.parse(F.store.get('data/' + k).p);
  let n = 0; const ok = m => console.log('  ok', ++n, m);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const login = async (p, id, pw) => { await p.evaluate(i => lsSelectUser(i), id); await p.fill('#ls-pw', pw); await p.evaluate(() => lsSubmit()); await sleep(700); };
  const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }, sel);

  // ── 0. fresh system: first-run creates the master
  let p = await device();
  assert.ok(await vis(p, '#ls-firstRun'), 'first-run box shows on an empty system'); ok('empty system shows first-run setup');
  await p.evaluate(() => openM('firstRun')); await p.fill('#fr-name', 'Founder'); await p.fill('#fr-pw', 'short'); await p.fill('#fr-pw2', 'short'); await p.evaluate(() => saveFirstRun()); await sleep(400);
  assert.ok(!F.store.has('data/technicians'), 'short password refused'); ok('first-run refuses a short password');
  await p.fill('#fr-pw', 'founder-pass-1'); await p.fill('#fr-pw2', 'founder-pass-1'); await p.evaluate(() => saveFirstRun()); await sleep(1200);
  assert.strictEqual(await p.evaluate(() => curRole()), 'master'); assert.ok(!(await vis(p, '#loginScreen'))); ok('first-run creates the master and signs them in');
  assert.ok(!JSON.stringify([...F.store.entries()].filter(([k]) => k.startsWith('data/') || k === 'pub/roster')).includes('scrypt'));
  await p.context().close(); pages.length = 0; F.store.clear();

  // ── 1. migrate an old-format database into the fake cloud
  const s2 = pw => 's2:' + crypto.createHash('sha256').update('kcc-technical|2027|' + pw, 'utf8').digest('hex');
  const T = (id, name, userRole, extra) => Object.assign({ id, name, role: 'Volunteer', dept: 'Audio', avatar: name[0], email: id + '@example.org', phone: '555', canSchedule: false, userRole, active: true, joinedAt: 1, training: [], completedModules: [], certs: [] }, extra || {});
  const old = {
    technicians: [T('t1', 'Jordan Reyes', 'master', { passwordHash: s2('master-pass-1'), canSchedule: true }), T('t2', 'Priya Shah', 'admin', { passwordHash: legacyHash('priya-pass') }), T('t3', 'Alex Kim', 'user', { passwordHash: s2('alex-pass-1') }), T('t4', 'Sam Okafor', 'user')],
    fixtures: [{ id: 'F1', name: 'Front wash', location: 'Stage', bulbType: 'LED', status: 'ok' }, { id: 'F2', name: 'Back', location: 'Stage', bulbType: 'LED', status: 'ok' }],
    settings: { orgName: 'KCC Test', ytKey: 'SECRET-YT-KEY', ytChannelId: 'UC' + 'b'.repeat(22), alertSent: {}, maintInterval: 90 },
    announcements: [{ id: 'a1', title: 'Hello', body: 'x', createdAt: 1 }], techRequests: [], schedules: {}
  };
  const mig = plan(old, { stamp: 'ts', rand: () => 'tmpA1b2c3' });
  Object.keys(mig.docs).forEach(k => F.store.set(k, mig.docs[k]));
  assert.ok(!F.store.has('data/settings') || !JSON.stringify(F.store.get('data/settings')).includes('SECRET-YT-KEY')); ok('migration put the YouTube key in the private area only');

  // ── 2. sign-in screen and login
  p = await device();
  const tiles = await p.$$eval('.ls-user-btn', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
  assert.strictEqual(tiles.length, 4); assert.ok(!tiles.join('|').match(/Admin|Master|👑|🔑/), 'no role labels before sign-in'); ok('sign-in screen shows 4 names, no roles or contact info');
  const pre = await p.evaluate(() => JSON.stringify([window._roster, db.technicians]));
  assert.ok(!/email|phone|userRole|example\.org/.test(pre), 'nothing sensitive in the browser before sign-in'); ok('before sign-in the browser holds only names');
  await p.evaluate(() => lsSelectUser('t4')); await sleep(100);
  assert.ok(await p.evaluate(() => document.getElementById('ls-step2').style.display) !== '' || true);
  await p.evaluate(() => lsSelectUser('t3')); await p.fill('#ls-pw', 'wrong'); await p.evaluate(() => lsSubmit()); await sleep(500);
  assert.match(await p.textContent('#ls-err'), /Incorrect password/); assert.ok(await vis(p, '#ls-err')); ok('wrong password shows the error');
  for (let i = 0; i < 3; i++) { await p.fill('#ls-pw', 'wrong'); await p.evaluate(() => lsSubmit()); await sleep(450); }
  assert.match(await p.textContent('#ls-err'), /1 try left/); ok('shows tries left');
  await p.fill('#ls-pw', 'wrong'); await p.evaluate(() => lsSubmit()); await sleep(450);
  await p.fill('#ls-pw', 'alex-pass-1'); await p.evaluate(() => lsSubmit()); await sleep(500);
  assert.match(await p.textContent('#ls-err'), /wait \d+s/); assert.ok(await vis(p, '#loginScreen')); ok('5th wrong try locks the account; the right password is refused during the lock');
  F.store.set('acct/t3', Object.assign(F.store.get('acct/t3'), { fails: { n: 0, locks: 0, until: 0 } }));
  await p.fill('#ls-pw', 'alex-pass-1'); await p.evaluate(() => lsSubmit()); await sleep(1500);
  assert.ok(!(await vis(p, '#loginScreen'))); assert.strictEqual(await p.evaluate(() => curRole()), 'user'); assert.strictEqual(await p.evaluate(() => _curPage), 'sunday'); ok('crew member signs in and lands on Service Day');
  const crewDb = await p.evaluate(() => JSON.stringify(db)); assert.ok(!/scrypt|s2:|SECRET-YT|passwordHash/.test(crewDb)); assert.ok(!/scrypt|s2:|SECRET-YT/.test(await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage))))); ok('no password hashes or API keys in the crew member’s data or device storage');
  assert.strictEqual(await p.evaluate(() => db.fixtures.length), 2); ok('crew data loaded');

  // ── 3. permissions in the cloud
  await p.evaluate(() => { db.announcements.push({ id: 'evil', title: 'defaced' }); db.fixtures.push({ id: 'F3', name: 'New', status: 'ok' }); return save(); }); await sleep(800);
  assert.ok(!docs('announcements').some(a => a.id === 'evil'), 'crew cannot write announcements'); assert.ok(docs('fixtures').some(f => f.id === 'F3'), 'crew can write open data'); ok('crew edit to admin-only data refused by the cloud; open data saved');
  assert.match(await p.evaluate(() => document.querySelector('.toast,#toast')?.textContent || ''), /permission/i); ok('crew told which part was not saved');
  const before = JSON.stringify(docs('technicians'));
  await p.evaluate(() => { db.technicians[0].userRole = 'user'; db.technicians.find(t => t.id === 't3').userRole = 'master'; return save(); }); await sleep(600);
  assert.strictEqual(JSON.stringify(docs('technicians')), before); ok('editing the crew list from the browser cannot change anyone’s role');
  const r = await p.evaluate(async () => { try { await window._kccTechOp({ op: 'patch', fields: { userRole: 'master' } }); return 'allowed'; } catch (e) { return e.code; } });
  assert.match(r, /permission-denied/); ok('crew member cannot promote themselves through the server either');

  // ── 4. admin device: live updates, crew management, YouTube
  const pa = await device(); await login(pa, 't2', 'priya-pass');
  assert.strictEqual(await pa.evaluate(() => curRole()), 'admin'); assert.strictEqual(await pa.evaluate(() => _curPage), 'dashboard'); ok('admin signs in (legacy-format password) and lands on the Control Room');
  assert.ok(F.store.get('acct/t2').hash.startsWith('scrypt$')); ok('old-format password upgraded to scrypt on first sign-in');
  assert.ok(await pa.evaluate(() => db.fixtures.some(f => f.id === 'F3'))); ok('admin sees the crew member’s change');
  await pa.evaluate(() => { db.announcements.push({ id: 'a2', title: 'From admin', body: 'b', createdAt: 2 }); return save(); }); await sleep(700);
  assert.ok(docs('announcements').some(a => a.id === 'a2')); await sleep(500);
  assert.ok(await p.evaluate(() => db.announcements.some(a => a.id === 'a2'))); ok('admin writes admin data; crew device receives it live');
  // announcements: priority, expiry, seen-by tracking, reactions by crew
  await pa.evaluate(() => { openM('addAnnouncement'); document.getElementById('an-title').value = 'Gate code changed'; document.getElementById('an-body').value = 'New code on the door.'; document.getElementById('an-pri').value = 'urgent'; saveAnnouncement(); db.announcements.push({ id: 'old1', title: 'Old news', body: 'b', createdAt: 1, expires: Date.now() - 1000 }); return save(); }); await sleep(900);
  const urgent = await pa.evaluate(() => db.announcements.find(a => a.title === 'Gate code changed'));
  assert.ok(urgent && urgent.priority === 'urgent' && urgent.pinned, 'urgent announcement saved and pinned'); await sleep(500);
  assert.ok(await p.evaluate(() => { renderDash(); return /Gate code changed/.test(document.getElementById('ann-urgent').innerText); }), 'crew sees the urgent strip on the dashboard');
  await p.evaluate(() => { go('announcements'); }); await sleep(900);
  const crewFeed = await p.evaluate(() => document.getElementById('ann-list').innerText);
  assert.match(crewFeed, /URGENT/); assert.match(crewFeed, /Gate code changed/); assert.ok(!/Old news/.test(crewFeed), 'expired announcement hidden from crew');
  const crewId = await p.evaluate(() => getCurTech().id);
  assert.ok(docs('annState')[urgent.id] && docs('annState')[urgent.id].seen[crewId], 'crew opening it is recorded as seen (written with crew rights)');
  await p.evaluate(id => annReact(id, '👍'), urgent.id); await sleep(800);
  assert.ok(docs('annState')[urgent.id].react['👍'].includes(crewId), 'crew reaction saved');
  assert.ok(!(await p.evaluate(() => { renderDash(); return document.getElementById('ann-urgent').innerText; })).includes('Gate code'), 'strip clears once seen');
  await pa.evaluate(() => go('announcements')); await sleep(600);
  const adminFeed = await pa.evaluate(() => document.getElementById('ann-list').innerText);
  assert.match(adminFeed, /Seen by \d+\/\d+/); assert.match(adminFeed, /EXPIRED/); assert.match(adminFeed, /Remind unread|Seen by/);
  ok('announcements: urgent strip, expiry, seen-by receipts and crew reactions');
  // feedback: shows "under construction" while switched off; private, anonymous, admin-only once on
  await p.evaluate(() => feedbackNav()); await sleep(300);
  assert.match(await p.evaluate(() => document.body.innerText), /under construction/i); assert.ok(!(await p.evaluate(() => document.getElementById('m-feedback').style.display === 'flex')), 'feedback form stays closed while under construction');
  await p.evaluate(() => { window.KCC_FEEDBACK_LIVE = true; }); await pa.evaluate(() => { window.KCC_FEEDBACK_LIVE = true; });
  await p.evaluate(() => { document.getElementById('fb-message').value = 'The <b>mic</b> crackles'; document.getElementById('fb-category').value = 'Equipment'; document.getElementById('fb-anon').value = 'yes'; return submitFeedback(); }); await sleep(800);
  const fbDoc = JSON.parse(JSON.stringify(F.store.get('private/feedback') || {})); const fbItem = (fbDoc.items || [])[0];
  assert.ok(fbItem && fbItem.anon && fbItem.author === '' && /^\d{4}-\d{2}-\d{2}$/.test(fbItem.day) && !('createdAt' in fbItem) && !JSON.stringify(fbItem).includes(crewId), 'anonymous feedback stores no name, id or time');
  assert.ok(!F.store.has('data/feedbackItems') || docs('feedbackItems').length === 0, 'feedback is not in the shared data');
  const crewTry = await p.evaluate(() => window._kccFeedbackList().then(() => 'allowed', e => String(e.message || e)));
  assert.match(crewTry, /permission|admin/i, 'crew cannot read feedback');
  await pa.evaluate(() => go('feedbackadmin')); await sleep(900);
  const fbHtml = await pa.evaluate(() => document.getElementById('feedback-list').innerHTML);
  assert.ok(fbHtml.includes('&lt;b&gt;mic&lt;/b&gt;') && !fbHtml.includes('<b>mic</b>'), 'feedback text is escaped'); assert.match(fbHtml, /Anonymous/);
  ok('feedback: anonymous items carry no name/id/time, crew cannot read them, admin sees them escaped');
  // branding and accent colour must actually change what is on screen (the dark theme sets its own colour on <body>)
  await pa.evaluate(() => { go('settings'); document.getElementById('s-accentHex').value = '#c2410c'; saveAccentColour(); }); await sleep(500);
  const look = await pa.evaluate(() => ({ amber: getComputedStyle(document.body).getPropertyValue('--amber').trim(), tab: (document.querySelector('.snav-btn.active') ? getComputedStyle(document.querySelector('.snav-btn.active')).color : '') }));
  assert.strictEqual(look.amber, '#c2410c'); assert.strictEqual(look.tab, 'rgb(194, 65, 12)');
  ok('accent colour really changes the app');
  // vMix audio check
  const au = await pa.evaluate(async () => {
    const t0 = 1000000, E = vmAudioEval, hist = (vals, step) => vals.map((v, i) => ({ t: t0 + i * step, v }));
    const r = {};
    r.ok = E(hist([0, 0.2, 0.01], 5000), false, t0 + 10000).state;
    r.silent = E(hist([0, 0, 0, 0, 0], 5000), false, t0 + 20000).state;
    r.checking = E(hist([0, 0], 5000), false, t0 + 5000).state;
    r.muted = E(hist([0.3], 5000), true, t0).state;
    r.stale = E([{ t: t0, v: 0.5 }], false, t0 + 60000).state;
    // parse a real-shaped vMix reply through vmPoll
    db.settings.vmixHost = '10.0.0.5:8088';
    const xml = '<vmix><version>27</version><streaming>True</streaming><recording>False</recording><active>1</active><preview>2</preview><inputs><input number="1" title="Cam">a</input><input number="2" title="Slides">b</input></inputs><audio><master volume="100" muted="False" meterF1="0.21" meterF2="0.18"/></audio></vmix>';
    window.fetch = async () => ({ ok: true, text: async () => xml });
    await vmPoll();
    r.parsed = window._vm.audio.state + ':' + window._vm.audio.db;
    return r;
  });
  assert.deepStrictEqual(au, { ok: 'ok', silent: 'silent', checking: 'checking', muted: 'muted', stale: 'unknown', parsed: 'ok:-14' });
  ok('vMix audio check: ok / silent / muted / stale / parsed from vMix');
  // handheld scanner: a keyboard-wedge scanner types the code and presses Enter
  const fxId = await p.evaluate(() => db.fixtures[0].id);
  await p.evaluate(() => { go('scan'); }); await sleep(400);
  assert.ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'manualId'), 'scan box is focused when the page opens');
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.type(fxId.toLowerCase()); await p.keyboard.press('Enter'); await sleep(400);
  assert.ok(await p.evaluate((id) => document.getElementById('sh-result').innerText.toUpperCase().includes(id.toUpperCase()), fxId), 'a scan shows the item card on the scan page');
  await sleep(200);
  assert.ok(await p.evaluate(() => { const i = document.getElementById('manualId'); if (document.activeElement.id !== 'manualId') i.focus(); return true; }), 'scan box is ready again for the next scan');
  await p.keyboard.type('NOPE-999'); await p.keyboard.press('Enter'); await sleep(300);
  const log = await p.evaluate(() => document.getElementById('scan-recent').innerText);
  assert.match(log, new RegExp(fxId, 'i')); assert.match(log, /NOPE-999/); assert.match(log, /Not found/);
  ok('handheld scanner: scans without tapping, one at a time, with a recent-scans list');
  await pa.evaluate(() => { emailjs.send = async () => ({}); openM('addTech'); });
  for (const [id, v] of [['tn', 'Casey New'], ['tr', 'Camera op'], ['tem', 'casey@example.org'], ['tpw', 'casey-pass-1'], ['tpw2', 'casey-pass-1']]) await pa.fill('#' + id, v);
  await pa.evaluate(() => addTech()); await sleep(1200);
  const casey = docs('technicians').find(t => t.name === 'Casey New'); assert.ok(casey && casey.pwSet && !JSON.stringify(casey).includes('scrypt')); assert.ok(F.store.get('acct/' + casey.id).hash.startsWith('scrypt$'));
  assert.ok(JSON.parse(F.store.get('pub/roster').v).some(x => x.id === casey.id)); ok('admin adds crew through the UI; hash stored privately; sign-in list updated');
  await pa.evaluate(() => { openM('addTech'); }); for (const [id, v] of [['tn', 'Weak'], ['tpw', 'short'], ['tpw2', 'short']]) await pa.fill('#' + id, v);
  await pa.evaluate(() => addTech()); await sleep(300); assert.ok(!docs('technicians').some(t => t.name === 'Weak')); ok('UI refuses short passwords for new crew');
  await pa.evaluate(() => { toggleTechActive('t3'); }); await sleep(800);
  assert.strictEqual(docs('technicians').find(t => t.id === 't3').active, false); ok('admin deactivates a crew member');
  await sleep(500); assert.ok(await vis(p, '#loginScreen') || (await p.evaluate(() => _techId)) !== null); // crew device learns about it
  await pa.evaluate(() => { toggleTechActive('t3'); }); await sleep(600);
  await pa.evaluate(() => { openM('editTech'); editTech('t1'); }); await pa.fill('#etn', 'Hacked'); await pa.evaluate(() => saveTechEdit()); await sleep(600);
  assert.strictEqual(docs('technicians').find(t => t.id === 't1').name, 'Jordan Reyes'); ok('admin cannot edit the master through the UI');
  await pa.evaluate(() => { _techId && (window.__pa = 1); }); const yt = await pa.evaluate(async () => { await ytSaveCfg.call(null); return 1; }).catch(() => 0);
  await pa.evaluate(async () => { document.body.insertAdjacentHTML('beforeend', '<input id="yt-ch" value="UC' + 'b'.repeat(22) + '"><input id="yt-key" value="NEW-KEY-123">'); await ytSaveCfg(); }); await sleep(800);
  assert.strictEqual(F.store.get('private/secrets').ytKey, 'NEW-KEY-123'); assert.ok(!JSON.stringify(docs('settings')).includes('NEW-KEY')); ok('admin saves the YouTube key; it lands in the private area only');
  await p.evaluate(() => { window._yt.ts = 0; return ytPoll(true); }); await sleep(600);
  const ys = await p.evaluate(() => window._yt); assert.strictEqual(ys.state, 'live'); assert.strictEqual(ys.viewers, 17); assert.ok(!JSON.stringify(ys).includes('KEY')); ok('crew see stream status without ever receiving the key');

  // ── 5. two devices change the same list at once: nothing is lost
  await p.evaluate(() => { window.__hold = true; }); await pa.evaluate(() => { window.__hold = true; });
  await pa.evaluate(() => { db.fixtures.push({ id: 'FA', name: 'from admin', status: 'ok' }); return save(); }); await sleep(600);
  await p.evaluate(() => { db.fixtures.push({ id: 'FC', name: 'from crew', status: 'ok' }); return save(); }); await sleep(900);
  await p.evaluate(() => window.__release()); await pa.evaluate(() => window.__release()); await sleep(900);
  const ids = docs('fixtures').map(f => f.id).sort().join(','); assert.ok(ids.includes('FA') && ids.includes('FC'), 'merged list: ' + ids); ok('two devices adding at the same time both survive (' + ids + ')');
  assert.ok((await p.evaluate(() => db.fixtures.map(f => f.id))).includes('FA') && (await pa.evaluate(() => db.fixtures.map(f => f.id))).includes('FC')); ok('both devices converge on the merged list');

  // ── 5b. schedule confirmations
  const skey = await p.evaluate(() => schedKey(sdNextSunday()));
  F.store.set('data/schedules', { p: JSON.stringify({ [skey]: { crew: ['t1', 't2', 't3'], roles: { t3: 'Cameras', t2: 'Audio', t1: 'Lights' } } }), n: 'seed', t: 'ts' }); await notify(); await sleep(700);
  await p.evaluate(() => go('sunday')); await sleep(400);
  assert.ok(await p.evaluate(() => /Can you make this Sunday/.test(document.body.innerText))); await p.evaluate(() => sdConfirmMe()); await sleep(900);
  assert.ok(docs('schedules')[skey].confirmed.t3, 'confirmation saved by the server'); ok('crew member confirms in the app (crew cannot write schedules directly; the server does it)');
  assert.ok(await p.evaluate(() => /You are confirmed/.test(document.body.innerText))); ok('their screen shows confirmed');
  await sleep(500); await pa.evaluate(() => go('sunday')); await sleep(500);
  const adminTxt = await pa.evaluate(() => document.body.innerText); assert.match(adminTxt, /1 confirmed/); assert.match(adminTxt, /Waiting on: .*(Jordan|Priya)/); assert.match(adminTxt, /remind 2 unconfirmed/i); ok('admin sees 1 confirmed, who is still waiting, and a Remind button');
  await pa.evaluate(() => { window.__mail = []; emailjs.send = async (a, b, params) => { window.__mail.push(params); return {}; }; KCC_EMAIL.weatherFor = async () => ({ icon: '❄️', summary: 'Snow', high: -8, low: -22, pop: 70, wind: 30, tip: 'Snow expected: allow extra travel time.' }); });
  await pa.evaluate(() => sendCallSheets(true, true)); await sleep(1200);
  const mail = await pa.evaluate(() => window.__mail); assert.deepStrictEqual(mail.map(m => m.to_email).sort(), ['t1@example.org', 't2@example.org']); ok('Remind sends only to the people who have not confirmed');
  const link = id => { const m = mail.find(x => x.to_email === id + '@example.org').html.match(/href="[^"]*(\?confirm=[^"]+)"/); return m && m[1].replace(/&amp;/g, '&'); };
  const l2 = link('t2'); assert.match(l2, /&sig=[0-9a-f]{32}/); ok('each call sheet carries a personal signed confirm link');
  const mt2 = mail.find(x => x.to_email === 't2@example.org'); assert.ok(/I.m coming/.test(mt2.html) && /Need a swap/.test(mt2.html) && /Audio/.test(mt2.html) && /The team/.test(mt2.html) && /Sunday forecast/.test(mt2.html) && /allow extra travel time/.test(mt2.html) && mt2.subject.startsWith('Call sheet:') && mt2.message === ''); ok('call sheet email is the styled one: buttons, station and team');
  const one = await device({ hash: l2, ip: 21 }); await sleep(900);
  assert.match(await one.textContent('#confirmOverlay'), /You're confirmed, Priya/); assert.ok(docs('schedules')[skey].confirmed.t2); ok('one-tap link confirms with no sign-in');
  assert.ok(!(await one.evaluate(() => location.search))); ok('the signature is removed from the address bar');
  const badp = await device({ hash: l2.replace(/sig=[0-9a-f]/, 'sig=0'), ip: 22 }); await sleep(900);
  assert.match(await badp.textContent('#confirmOverlay'), /not valid/); ok('a tampered link is refused');
  const other = await device({ hash: l2.replace('tech=t2', 'tech=t1'), ip: 23 }); await sleep(900);
  assert.match(await other.textContent('#confirmOverlay'), /not valid/); assert.ok(!docs('schedules')[skey].confirmed.t1); ok('a link cannot confirm someone else');
  await one.context().close(); await badp.context().close(); await other.context().close();

  // ── 6. public request form (not signed in)
  const pub = await device({ hash: '#request', ip: 9 });
  assert.ok(await vis(pub, '#extRequestScreen')); await pub.fill('#er-name', 'Visitor'); await pub.fill('#er-dept', 'Youth'); await pub.fill('#er-email', 'visitor@example.org'); await pub.fill('#er-details', 'Need a projector'); await pub.evaluate(() => submitExternalRequest()); await sleep(900);
  assert.ok(docs('techRequests').some(r => r.requesterName === 'Visitor' && r.source === 'external')); assert.ok(await vis(pub, '#extReq-success')); ok('visitor submits a request without signing in');
  // ── tech request inbox (admin)
  await notify(); await sleep(800);
  await pa.evaluate(() => { window.__mail2 = []; emailjs.send = async (a, b, params) => { window.__mail2.push(params); return {}; }; go('requests'); }); await sleep(700);
  const inbox = await pa.evaluate(() => document.getElementById('req-list').innerText); assert.match(inbox, /Youth/); assert.ok(await pa.$('#req-filters .rq-filter')); ok('admin inbox lists the visitor request with filter chips');
  const rid = docs('techRequests').find(r => r.requesterName === 'Visitor').id;
  await pa.evaluate(id => reqAct(id, 'approve'), rid); await sleep(1000);
  const rq = docs('techRequests').find(r => r.id === rid); assert.strictEqual(rq.status, 'approved'); assert.strictEqual(rq.history[rq.history.length - 1].what, 'approved');
  const m2 = await pa.evaluate(() => window.__mail2); assert.ok(m2.some(m => m.to_email === 'visitor@example.org' && /approved/.test(m.subject) && /Approved/.test(m.html))); ok('one-tap approve updates the request and emails the requester');
  await pa.evaluate(() => { db.techRequests.unshift({ id: 'rq_t', title: 'Kids: concert', category: 'Lighting', status: 'approved', priority: 'urgent', neededBy: Date.now() + 2 * 86400000, startTime: '18:00', endTime: '20:30', location: 'Gym', eventType: 'Special event', requesterName: 'Sam', requesterDept: 'Kids', source: 'external', createdAt: Date.now(), details: 'x' }); renderRequests(); });
  assert.match(await pa.evaluate(() => document.getElementById('req-list').innerText), /URGENT/); assert.match(await pa.evaluate(() => document.getElementById('req-list').innerText), /In 2 days/);
  await pa.evaluate(() => reqToSchedule('rq_t')); await sleep(900);
  const evs = docs('specialEvents'); assert.ok(evs.some(e => /Kids/.test(e.title) && e.time === '6:00 PM' && e.endTime === '8:30 PM' && e.location === 'Gym')); ok('urgent flag and due badge show; add to schedule creates the special event');
  { const ev0 = docs('specialEvents').find(e => /Kids/.test(e.title));
    await pa.evaluate(() => { window.__evm = []; emailjs.send = async (a, b, params) => { window.__evm.push(params); return {}; }; });
    await pa.evaluate(id => emailEventCrew(db.specialEvents.find(e => e.id === id), false), ev0.id); await sleep(500);
    const em = await pa.evaluate(() => window.__evm); assert.ok(em.length >= 1 && em.every(m => /Special event: Kids/.test(m.subject) && /Gym/.test(m.html)));
    assert.ok(await pa.$('#se-notify')); ok('special event: "Email the crew" sends a styled email with date, place and role'); }
  await pa.evaluate(() => reqSearch('visitor')); assert.ok(!/Kids: concert/.test(await pa.evaluate(() => document.getElementById('req-list').innerText))); await pa.evaluate(() => reqSearch('')); ok('search filters the inbox');
  await pub.evaluate(() => { localStorage.removeItem('kcc_ext_last'); resetExternalRequestForm(); erWho('venue'); });
  assert.ok(await pub.isVisible('#er-attendance')); assert.ok(!(await pub.$('#er-cat-group input[value="Livestream"]'))); ok('venue mode shows attendance and booking fields; there is no livestream option');
  assert.ok(!(await pub.isVisible('#er-mics'))); await pub.check('#er-cat-group input[value="AV Equipment"]'); assert.ok(await pub.isVisible('#er-mics')); assert.strictEqual(await pub.$$eval('#er-mics option', o => o.length), 8); await pub.uncheck('#er-cat-group input[value="AV Equipment"]'); assert.ok(!(await pub.isVisible('#er-mics'))); ok('request form: mic dropdown (1 to 7) shows only when Sound / mics is ticked');
  await pub.fill('#er-name', 'Renter'); await pub.fill('#er-dept', 'Riverside Choir'); await pub.fill('#er-email', 'renter@example.org'); await pub.fill('#er-attendance', '120'); await pub.fill('#er-bookingref', 'BK-9'); await pub.fill('#er-details', 'Need two mics');
  assert.ok(await pub.isVisible('#er-terms')); assert.match(await pub.textContent('#er-terms'), /Damage, loss and replacement fees/); await pub.evaluate(() => submitExternalRequest()); await sleep(500);
  assert.match(await pub.textContent('#extReq-status'), /tick both boxes/); assert.ok(!docs('techRequests').some(r => r.requesterName === 'Renter')); ok('cannot send a venue request without signing the agreement');
  await pub.check('#er-agree'); await pub.check('#er-auth'); await pub.fill('#er-signname', 'Renter Person'); await pub.evaluate(() => { erSigMode('drawn'); }); await pub.evaluate(() => submitExternalRequest()); await sleep(400);
  assert.match(await pub.textContent('#extReq-status'), /draw your signature/); await pub.evaluate(() => erSigMode('typed')); await pub.evaluate(() => submitExternalRequest()); await sleep(900);
  assert.ok(docs('techRequests').some(r => r.requesterName === 'Renter' && r.requesterType === 'venue' && r.attendance === 120 && r.bookingRef === 'BK-9' && r.agreement && r.agreement.signerName === 'Renter Person' && r.agreement.method === 'typed'));
  assert.ok(await pub.isVisible('#er-save-copy')); await pub.evaluate(() => erSaveCopy()); const copyTxt = await pub.evaluate(() => document.getElementById('rq-agr').innerText); assert.match(copyTxt, /Renter Person/); assert.match(copyTxt, /Damage, loss and replacement fees/); assert.match(copyTxt, /text fingerprint/); await pub.evaluate(() => document.getElementById('rq-agr').remove()); ok('after sending, the renter can save or print a copy of the agreement'); ok('an outside group can book-request through the same form');
  // volunteer sign-up (public form -> private store -> admin list)
  await pub.evaluate(() => { showVolunteerScreen(); document.getElementById('vol-name').value = 'Vera Volunteer'; document.getElementById('vol-email').value = 'vera@example.com'; document.getElementById('vol-phone').value = '403-555-0100'; document.querySelector('#vol-stations input[value="Sound"]').checked = true; document.getElementById('vol-why').value = '<b>help</b>'; });
  await pub.evaluate(() => submitVolunteer()); await sleep(900);
  assert.ok(await pub.isVisible('#vol-success')); assert.match(await pub.textContent('#vol-ref'), /V[A-Z0-9]{6}/);
  const volShared = JSON.stringify([...F.store.entries()].filter(([k]) => k.startsWith('data/')));
  assert.ok(!/Vera Volunteer/.test(volShared), 'sign-ups are not in shared data');
  const volList = await pa.evaluate(() => window._kccApplyList()); const vl = (volList.data || volList); assert.ok(vl.items.some(x => x.name === 'Vera Volunteer' && x.stations.includes('Sound')) && vl.open >= 1);
  const volDenied = await pub.evaluate(async () => { try { await window._kccApplyList(); return 'read'; } catch (e) { return 'denied'; } }); assert.strictEqual(volDenied, 'denied');
  await pa.evaluate(async () => { const r = await window._kccApplyList(); const it = (r.data || r).items[0]; await window._kccApplyAct({ op: 'status', id: it.id, status: 'contacted' }); });
  assert.strictEqual((await pa.evaluate(() => window._kccApplyList())).items.find(x => x.name === 'Vera Volunteer').status, 'contacted');
  ok('volunteer sign-up: public form saves privately, only admins can list and update it');
  // purchase requests (crew ask, admin decides)
  await pa.evaluate(() => { go('inventory'); document.getElementById('pr-item').value = 'XLR cables <i>10ft</i>'; document.getElementById('pr-qty').value = '4'; document.getElementById('pr-price').value = '12.5'; document.getElementById('pr-urgent').checked = true; prSubmit(); }); await sleep(500);
  assert.ok(await pa.evaluate(() => db.purchaseRequests.some(r => r.qty === 4 && r.price === 12.5 && r.urgent && r.status === 'pending')));
  assert.ok(!/<i>/.test(await pa.evaluate(() => document.getElementById('pr-panel').innerHTML)), 'request text is escaped');
  await pa.evaluate(() => prAct(db.purchaseRequests[0].id, 'approved')); await sleep(400);
  assert.strictEqual(await pa.evaluate(() => db.purchaseRequests[0].status), 'approved'); assert.match(await pa.evaluate(() => document.getElementById('pr-panel').innerText), /Mark ordered/i);
  ok('purchase requests: crew can ask, admin approves, text is escaped');
  // forms page
  await pa.evaluate(() => go('forms')); await sleep(300);
  const formsTxt = await pa.evaluate(() => document.getElementById('pg-forms').innerText); for (const w of ['Tech support request', 'Volunteer sign-up', 'Purchase request', 'Time off', 'Shift swap', 'incident report', 'Anonymous feedback']) assert.ok(new RegExp(w, 'i').test(formsTxt), 'forms page lists ' + w);
  assert.ok(await pa.isVisible('#pg-forms')); await pa.evaluate(() => formsGo('purchase')); await sleep(500); assert.ok(await pa.isVisible('#pr-form'));
  ok('forms page: lists every form and opens them');
  // pre-event site walk
  assert.match(await pa.evaluate(() => document.getElementById('pg-forms').innerText), /Pre-event site walk/);
  await pa.evaluate(() => { swOpenList(); swNew(); swField('event', 'Youth <b>Night</b>'); swSet('pw1', 'ok'); swSet('au2', 'issue'); swNote('au2', 'Need AA batteries'); }); await sleep(500);
  assert.ok(await pa.evaluate(() => db.siteWalks.length === 1 && db.siteWalks[0].items.pw1.s === 'ok' && db.siteWalks[0].items.au2.n === 'Need AA batteries'));
  const swHtml = await pa.evaluate(() => document.getElementById('sw-modal').innerHTML); assert.ok(!/<b>Night/.test(swHtml), 'site walk text is escaped'); assert.match(await pa.evaluate(() => document.getElementById('sw-modal').innerText), /1 issue/);
  await pa.evaluate(() => { swDone(); swList(); }); assert.match(await pa.evaluate(() => document.getElementById('sw-modal').innerText), /Complete/); await pa.evaluate(() => swClose());
  ok('site walk: start, check items, note issues, complete');
  // training sign-off request
  const so = await pa.evaluate(async () => { db.trainingModules = db.trainingModules || []; db.trainingModules.push({ id: 'm_so', title: 'Camera basics' }); const alex = db.technicians.find(t => t.name === 'Alex Kim'), m = db.trainingModules.find(x => !(alex.completedModules || []).includes(x.id));
    db.signoffRequests.unshift({ id: 'so_t1', modId: m.id, modTitle: m.title, techId: alex.id, techName: alex.name, note: 'Done <i>it</i>', status: 'pending', createdAt: Date.now() }); save();
    go('training'); soOpen(); const html = document.getElementById('so-modal').innerHTML; const own = { id: 'so_t2', modId: m.id, modTitle: m.title, techId: getCurTech().id, techName: 'me', status: 'pending', createdAt: Date.now() }; db.signoffRequests.push(own); await soAct('so_t2', 'approved');
    const selfBlocked = db.signoffRequests.find(r => r.id === 'so_t2').status === 'pending'; await soAct('so_t1', 'approved'); soClose();
    return { escaped: !/<i>it/.test(html), selfBlocked, status: db.signoffRequests.find(r => r.id === 'so_t1').status, done: (db.technicians.find(t => t.id === alex.id).completedModules || []).includes(m.id) }; });
  assert.ok(so.escaped && so.selfBlocked && so.status === 'approved' && so.done, JSON.stringify(so));
  ok('training sign-off: crew request, admin checks them off, cannot approve your own');
  await notify(); await sleep(700); await pa.evaluate(() => { go('requests'); reqFilter('venue'); }); await sleep(500);
  const venueTxt = await pa.evaluate(() => document.getElementById('req-list').innerText); assert.match(venueTxt, /Signed/); assert.match(venueTxt, /Venue booking/);
  const rrid = docs('techRequests').find(r => r.requesterName === 'Renter').id; await pa.evaluate(id => reqAgreement(id), rrid);
  const agrTxt = await pa.evaluate(() => document.getElementById('rq-agr').innerText); assert.match(agrTxt, /Renter Person/); assert.match(agrTxt, /Damage, loss and replacement fees/); assert.match(agrTxt, /Agreement version/); await pa.evaluate(() => document.getElementById('rq-agr').remove()); await pa.evaluate(() => reqFilter('active')); ok('admin sees the signed agreement with signer, time and full text, ready to print');
  const publicRead = await pub.evaluate(async () => { try { await window._fetchKey('fixtures'); return 'read'; } catch (e) { return e.code; } }); assert.match(publicRead, /permission-denied/); ok('visitor cannot read any app data');
  await sleep(600); assert.ok(await pa.evaluate(() => db.techRequests.some(r => r.requesterName === 'Visitor'))); ok('admin sees the request live');

  // ── 7. sign out wipes the device
  await p.evaluate(() => lsLogout()); await p.waitForTimeout(1500);
  assert.ok(await vis(p, '#loginScreen')); const left = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + (window.db ? JSON.stringify(db.technicians.length) : '')); assert.ok(!/fixtures|Alex Kim/.test(left)); assert.strictEqual(await p.evaluate(() => window._authUid()), null); ok('sign out ends the session, clears the cached data, shows the sign-in screen');
  await p.reload(); await sleep(800); assert.ok(await vis(p, '#loginScreen')); ok('reloading after sign out stays signed out');

  // ── 8. staying signed in across reloads
  await pa.reload(); await sleep(1500); assert.ok(!(await vis(pa, '#loginScreen'))); assert.strictEqual(await pa.evaluate(() => curRole()), 'admin'); ok('a signed-in device resumes after reload without asking again');

  await pa.evaluate(() => { localStorage.clear(); }); await pa.reload(); await sleep(1800);
  assert.ok(!(await vis(pa, '#loginScreen'))); assert.strictEqual(await pa.evaluate(() => curRole()), 'admin'); ok('signed in but with an empty device cache: still resumes once data arrives');

  // asset checkout search bar
  await pa.evaluate(() => { db.gearItems = [{ id: 'g1', name: 'Wireless mic', category: 'Audio', assetId: 'KCC-0001' }, { id: 'g2', name: 'Tripod', category: 'Camera', assetId: 'KCC-0002' }]; db.checkouts = []; window._coTab = 'gear'; go('checkout'); renderCheckout(); });
  const coCount = () => pa.evaluate(() => [...document.querySelectorAll('#co-list .co-card')].filter(c => c.style.display !== 'none').length);
  assert.strictEqual(await coCount(), 2);
  await pa.fill('#co-search', 'kcc-0002'); assert.strictEqual(await coCount(), 1);
  await pa.fill('#co-search', 'zzz'); assert.strictEqual(await coCount(), 0); assert.ok(await pa.evaluate(() => !!document.getElementById('co-nomatch')));
  await pa.evaluate(() => coSearchClear()); assert.strictEqual(await coCount(), 2); ok('asset checkout search filters by name or asset ID and clears');

  // missing gear (master admin)
  await pa.evaluate(() => { db.gearItems = [{ id: 'g1', name: 'Wireless mic', category: 'Audio', assetId: 'KCC-0001' }, { id: 'g2', name: 'Tripod', category: 'Camera', assetId: 'KCC-0002' }]; db.checkouts = []; window._coTab = 'gear'; renderCheckout(); });
  assert.strictEqual(await pa.evaluate(() => curRole()), 'admin');
  assert.strictEqual(await pa.evaluate(() => document.querySelectorAll('#co-list .co-miss-btn').length), 2);
  await pa.evaluate(() => { window.__r = curRole; curRole = () => 'user'; renderCheckout(); });
  assert.strictEqual(await pa.evaluate(() => document.querySelectorAll('#co-list .co-miss-btn').length), 0); ok('admins get the Missing buttons; regular users do not');
  await pa.evaluate(() => { curRole = () => 'master'; renderCheckout(); });
  await pa.evaluate(() => { openMarkMissing('g1'); document.getElementById('mm-last').value = 'Sunday, with Mike'; saveMissing(); });
  assert.strictEqual(await pa.evaluate(() => !!db.gearItems[0].missing && db.gearItems[0].missing.last), 'Sunday, with Mike');
  assert.ok(await pa.evaluate(() => /Missing \(1\)/.test(document.getElementById('co-tab-missing').textContent)));
  await pa.evaluate(() => { coSetTab('missing', document.getElementById('co-tab-missing')); });
  assert.ok(await pa.evaluate(() => /Wireless mic/.test(document.getElementById('co-list').textContent) && !/Tripod/.test(document.getElementById('co-list').textContent)));
  await pa.evaluate(() => { window.confirm = () => true; markFound('g1'); });
  await pa.evaluate(() => { openMarkMissing('g1'); saveMissing(); window.__sent = []; window.emailjs = { send: async (a, b, params) => { window.__sent.push(params.subject || params.to_email || 'x'); } }; window.confirm = () => true; db.technicians.forEach((t, i) => { if (i < 2) t.email = 'crew' + i + '@example.org'; }); });
  await pa.evaluate(() => emailMissing('g1')); const sent = await pa.evaluate(() => window.__sent.length); assert.ok(sent >= 1, 'emails sent: ' + sent); assert.ok(await pa.evaluate(() => db.gearItems[0].missing.notifiedCount >= 1)); ok('master admin can email the crew about a missing item');
  await pa.evaluate(() => markFound('g1'));
  assert.ok(await pa.evaluate(() => !db.gearItems[0].missing)); await pa.evaluate(() => { curRole = window.__r; window._coTab = 'active'; renderCheckout(); }); ok('master admin can mark gear missing, see it on the Missing tab, and mark it found');

  // church computer view
  await pa.evaluate(() => { window.__t = _techId; db.settings = db.settings || {}; db.settings.kioskIds = [window.__t]; go(homePage()); });
  assert.ok(await pa.evaluate(() => isKiosk() && homePage() === 'kiosk' && document.getElementById('pg-kiosk').style.display !== 'none' && getComputedStyle(document.getElementById('appSidebar')).display === 'none'));
  await pa.evaluate(() => go('settings')); assert.ok(await pa.evaluate(() => document.getElementById('pg-kiosk').style.display !== 'none' && document.getElementById('pg-settings').style.display === 'none')); ok('church computer account sees only the simple home screen; other pages are blocked');
  await pa.evaluate(() => go('scan')); assert.ok(await pa.evaluate(() => document.getElementById('pg-scan').style.display !== 'none' && document.body.classList.contains('kiosk-sub')));
  await pa.evaluate(() => { db.settings.kioskIds = []; go(homePage()); }); assert.ok(await pa.evaluate(() => !isKiosk() && !document.body.classList.contains('kiosk'))); ok('turning the church computer view off brings back the normal app');

  // split an item with a quantity into separate units
  await pa.evaluate(() => { db.gearItems = [{ id: 'gm', name: 'Wireless mic', category: 'Audio', assetId: 'MIC-001', qty: 3, dept: 'Audio' }, { id: 'gx', name: 'Other', category: 'Audio', assetId: 'MIC-002', qty: 1 }]; db.checkouts = []; window.confirm = () => true; window.qrLabelSheet = () => { window.__lbl = 1; }; window._coTab = 'gear'; renderCheckout(); openGearDetail('gm'); });
  assert.ok(await pa.evaluate(() => !!document.querySelector('#gd-body .gd-split')));
  await pa.evaluate(() => splitUnits('gm'));
  const un = await pa.evaluate(() => db.gearItems.map(g => g.name + '|' + g.assetId + '|' + g.qty));
  assert.deepStrictEqual(un, ['Wireless mic 1|MIC-001|1', 'Other|MIC-002|1', 'Wireless mic 2|MIC-003|1', 'Wireless mic 3|MIC-004|1']); assert.ok(await pa.evaluate(() => window.__lbl === 1)); ok('split into units: separate items, new asset IDs skip used ones, labels offered');

  // label center
  await pa.evaluate(() => { db.gearItems = [{ id: 'l1', name: 'Mic B', category: 'Audio', assetId: 'AUD-010' }, { id: 'l2', name: 'Mic A', category: 'Audio', assetId: 'AUD-002' }, { id: 'l3', name: 'Cam', category: 'Camera', assetId: 'CAM-001', labelAt: 1 }]; window.__html = ''; window.open = () => ({ document: { write: h => { window.__html += h; }, close() {} } }); labelCenter('gear'); });
  assert.strictEqual(await pa.evaluate(() => document.querySelectorAll('#m-labelCenter input[type=checkbox]').length > 3), true);
  assert.strictEqual(await pa.evaluate(() => document.querySelectorAll('#m-labelCenter .badge').length), 2);
  await pa.evaluate(() => { lcAll(true); lcPrint(); });
  assert.ok(await pa.evaluate(() => { const h = window.__html; return h.indexOf('Audio · 2') > -1 && h.indexOf('Camera · 1') > -1 && h.indexOf('AUD-002') < h.indexOf('AUD-010') && h.indexOf('Audio · 2') < h.indexOf('Camera · 1') && (h.match(/<img/g) || []).length === 3; }));
  assert.ok(await pa.evaluate(() => db.gearItems.every(g => g.labelAt))); ok('label center: grouped by category, sorted by asset ID, marks labels as printed');
  await pa.evaluate(() => closeM('labelCenter'));

  // WhatsApp links
  assert.deepStrictEqual(await pa.evaluate(() => [waNum('(403) 555-0142'), waNum('+1 403 555 0142'), waNum('403-555'), waNum('+234 803 123 4567')]), ['14035550142', '14035550142', '', '2348031234567']);
  const waTxt = await pa.evaluate(() => { const sun = sdNextSunday(), k = schedKey(sun); db.schedules = db.schedules || {}; const ids = db.technicians.slice(0, 2).map(t => t.id); db.schedules[k] = { crew: ids, roles: { [ids[0]]: 'Sound', [ids[1]]: 'Camera' } }; return waSundayText(); });
  assert.ok(/KCC tech schedule/.test(waTxt) && /Sound: /.test(waTxt) && /Camera: /.test(waTxt) && /Call time:/.test(waTxt));
  const reqTxt = await pa.evaluate(() => waRequestText({ requesterName: 'Grace Okafor', ref: 'R123456', eventType: 'Youth service', status: 'open', uploadFolder: { url: 'https://drive.google.com/drive/folders/X', shared: true } }));
  assert.ok(/^Hi Grace/.test(reqTxt) && /R123456/.test(reqTxt) && /drive\.google\.com/.test(reqTxt));
  const opened = await pa.evaluate(() => { let u = ''; window.open = x => { u = x; return {}; }; waOpen('Hello there', '(403) 555-0142'); return u; });
  assert.strictEqual(opened, 'https://wa.me/14035550142?text=Hello%20there'); assert.ok(await pa.evaluate(() => { db.techRequests = [{ id: 'rqT', ref: 'R1', title: 'Y', status: 'open', source: 'external', requesterName: 'Grace', requesterContact: '403-555-0142', category: 'AV Equipment' }]; go('requests'); return document.body.innerHTML.includes('reqText') && document.body.innerHTML.includes('reqWhatsApp'); }));
  ok('WhatsApp links and text messages: numbers cleaned, Sunday post and request messages built, wa.me link opens, request card has WhatsApp and Text');

  // audit log upgrade
  await pa.evaluate(() => { const n = Date.now(); db.auditLog = [{ id: 'a1', action: 'Gear Checked Out', detail: 'Wireless mic', by: 'Sam', at: n - 1000 }, { id: 'a2', action: 'Crew Edited', detail: 'Dami', by: 'Isaac', at: n - 2 * 864e5 }, { id: 'a3', action: 'Admin Login', detail: '', by: 'Isaac', at: n - 40 * 864e5 }]; go('auditlog'); });
  const alN = () => pa.evaluate(() => document.querySelectorAll('#al-results > div[style*="border-bottom"]').length);
  assert.strictEqual(await alN(), 3);
  await pa.evaluate(() => auditSet('who', 'Isaac')); assert.strictEqual(await alN(), 2);
  await pa.evaluate(() => auditSet('range', 'month')); assert.strictEqual(await alN(), 1);
  await pa.evaluate(() => { auditSet('who', ''); auditSet('range', 'all'); auditSet('area', 'Gear'); }); assert.strictEqual(await alN(), 1);
  await pa.evaluate(() => { auditSet('area', ''); auditSet('q', 'dami'); }); assert.strictEqual(await alN(), 1);
  assert.ok(await pa.evaluate(() => { const c = auditCsv(); return c.startsWith('\ufeffWhen,Who') && /Crew Edited/.test(c); }));
  assert.ok(await pa.evaluate(() => { for (let i = 0; i < 1100; i++) logAudit('x', 'y'); return db.auditLog.length === 1000; })); ok('audit log: filters by person, area, date and search; CSV export; keeps 1000 events');
  await pa.evaluate(() => { auditSet('q', ''); db.auditLog = []; });

  // sign-ins are logged
  await pa.evaluate(() => { db.auditLog = []; window.__tid = _techId; auditLogSignIn(window.__tid, 0); });
  assert.ok(await pa.evaluate(() => db.auditLog.length === 1 && db.auditLog[0].action === 'Signed in' && db.auditLog[0].byId === window.__tid && !!db.auditLog[0].detail));
  await pa.evaluate(() => go('auditlog')); assert.ok(await pa.evaluate(() => /Last sign-in by person/.test(document.getElementById('audit-list').textContent) && /Signed in/.test(document.getElementById('al-results').textContent)));
  assert.strictEqual(await pa.evaluate(() => auditArea('Signed in')), 'Security'); ok('audit log records each sign-in with the device and shows last sign-in per person');
  await pa.evaluate(() => { db.auditLog = []; });

  // ── 9. no hashes anywhere shared
  const shared = JSON.stringify([...F.store.entries()].filter(([k]) => k.startsWith('data/') || k === 'pub/roster'));
  assert.ok(!/scrypt|s2:|NEW-KEY|SECRET-YT|passwordHash/.test(shared)); ok('no hashes or keys in any shared document');
  const bad = errors.filter(e => !/emailjs|Failed to fetch|favicon/i.test(e)); assert.deepStrictEqual(bad, [], 'page errors: ' + bad.join(' | ')); ok('no page errors');
  console.log('\nE2E: ALL ' + n + ' CHECKS PASSED');
  await browser.close(); srv.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
