// Run: node test/test.js
// Loads the Apps Script files with Google services faked, then checks the rules in the brief.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const store = {}, sent = [], triggers = [];
let aiReply = null, aiRequest = null, visitor = 'me@example.test';
const app = vm.createContext({
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: k => (k in store ? store[k] : null),
      setProperty: (k, v) => { store[k] = String(v); },
      deleteProperty: k => { delete store[k]; }
    })
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Session: {
    getEffectiveUser: () => ({ getEmail: () => 'me@example.test' }),
    getActiveUser: () => ({ getEmail: () => visitor })
  },
  MailApp: { sendEmail: m => sent.push(m) },
  ScriptApp: {
    getService: () => ({ getUrl: () => 'https://example.test/exec' }),
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
    newTrigger: name => {
      const t = { name, getHandlerFunction: () => name };
      const b = { timeBased: () => b, everyDays: () => b, atHour: h => (t.hour = h, b), nearMinute: m => (t.minute = m, b), create: () => triggers.push(t) };
      return b;
    }
  },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }) },
  console: { log() {} },
  UrlFetchApp: {
    fetch: (url, o) => {
      aiRequest = JSON.parse(o.payload);
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(aiReply) };
    }
  }
});
for (const f of ['app/Logic.gs', 'app/Code.gs']) vm.runInContext(read(f), app, { filename: f });

const files = {
  bookings: read('bookings_day1.csv'),
  payments: read('payments_day1.csv'),
  rules: read('house_rules.txt')
};
const types = s => s.problems.map(p => p.id.split('|')[0]).sort();
const byType = (s, t) => s.problems.filter(p => p.id.startsWith(t + '|'));
let passed = 0;
function check(name, fn) { fn(); passed++; console.log('ok   ' + name); }

let s = app.upload_({ ...files });

check('finds exactly the day 1 problems', () => {
  assert.deepStrictEqual([...types(s)],['arrival', 'capacity', 'duplicate', 'noclean', 'notecheck', 'overlap', 'short', 'unmatched']);
});
check('amounts are exact', () => {
  const m = Object.fromEntries(s.money.map(x => [x.id, x]));
  assert.strictEqual(m['AB-6P9'].expected, '€485.00');
  assert.strictEqual(m['AB-7Q2'].expected, '€1,154.30');
  assert.strictEqual(m['BK-4410'].status, 'Short by €40.00');
  assert.strictEqual(m['BK-5531'].expected, '€544.00');
  assert.strictEqual(m['BK-5590'].expected, '€833.00');
  assert.strictEqual(m['VR-219'].expected, "I don't know");
  assert.strictEqual(s.totals.received, '€2,259.30');
  assert.strictEqual(s.totals.unmatched, '€150.00');
});
check('dates are exact', () => {
  assert.strictEqual(s.todayText, 'Mon 11 Jan 2027');
  assert.match(byType(s, 'noclean')[0].title, /Sun 17 Jan 2027/);
  assert.match(byType(s, 'overlap')[0].detail, /from Mon 18 Jan 2027 to Thu 21 Jan 2027/);
});
check('cancelled booking causes no clash', () => {
  assert.ok(!s.problems.some(p => p.id.includes('AB-8K1')));
});

check('uploading the same files again repeats nothing and keeps ticks', () => {
  const id = byType(s, 'short')[0].id;
  app.setDone_(id, true);
  for (const addToExisting of [false, true]) {
    const again = app.upload_({ ...files, addToExisting });
    assert.strictEqual(again.problems.length, s.problems.length);
    assert.strictEqual(again.totals.received, '€2,259.30');
    assert.strictEqual(again.problems.find(p => p.id === id).done, true);
  }
});

check('both emails go only to the owner; 2 pm lists only open items', () => {
  app.sendMorningEmail();
  app.sendOpenEmail();
  assert.strictEqual(sent.length, 2);
  assert.ok(sent.every(m => m.to === 'me@example.test' && !m.cc && !m.bcc));
  assert.ok(!sent[1].body.includes('BK-4410 is short'));
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'out', 'morning.html'), '<meta charset="utf-8">' + sent[0].htmlBody);
  fs.writeFileSync(path.join(__dirname, 'out', '2pm.html'), '<meta charset="utf-8">' + sent[1].htmlBody);
});

check('a wrong file changes nothing', () => {
  const before = JSON.stringify(app.getState_());
  assert.throws(() => app.upload_({ bookings: files.payments }), /Missing columns/);
  assert.strictEqual(JSON.stringify(app.getState_()), before);
});

check('a changed amount shows up again as a new problem', () => {
  const next = app.upload_({ payments: files.payments.replace('470.00', '460.00') });
  assert.strictEqual(byType(next, 'short')[0].done, false);
  assert.match(byType(next, 'short')[0].title, /€50\.00/);
});

check('next-day file with only new rows can be added', () => {
  app.upload_({ ...files });
  const next = app.upload_({
    bookings: 'booking_id,source,villa,guest,check_in,check_out,total_eur,status,guest_note\nAB-8K1,Airbnb,C,P. Dubois,2027-01-19,2027-01-22,420,cancelled,\n',
    payments: 'date,from,amount_eur,booking_id\n2027-01-11,Booking.com,544.00,BK-5531\n',
    today: '2027-01-12',
    addToExisting: true
  });
  assert.strictEqual(next.money.length, 9);
  assert.strictEqual(next.money.find(m => m.id === 'BK-5531').status, 'Paid in full');
  assert.strictEqual(next.totals.received, '€2,803.30');
  assert.strictEqual(next.todayText, 'Tue 12 Jan 2027');
});

check('unreadable rows are reported, not guessed', () => {
  const r = app.analyze(files.bookings.replace('2027-01-13,2027-01-17', '13/01/2027,2027-01-17'), files.payments, files.rules);
  assert.ok(r.problems.some(p => p.title === 'Cannot read booking BK-5531'));
});

check('Ask: the answer is only ever text written by code', () => {
  app.upload_({ ...files });
  store.OPENAI_API_KEY = 'fake';
  const reply = text => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }] });
  aiReply = reply('{"answerable":true,"fact_numbers":[1,999]}');
  assert.strictEqual(JSON.stringify(app.ask_('What day is it?').answer), JSON.stringify(['Today is Mon 11 Jan 2027.']));
  aiReply = reply('{"answerable":false,"fact_numbers":[]}');
  assert.match(app.ask_('What is the wifi password?').answer[0], /^I don't know/);
  aiReply = { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] };
  assert.match(app.ask_('x').answer[0], /^I don't know/);
  assert.strictEqual(aiRequest.text.format.type, 'json_schema');
});

check('a visitor needs the access code and cannot run owner functions', () => {
  visitor = '';
  assert.throws(() => app.api('', 'getState', []), /ACCESS_CODE_NEEDED/);
  store.ACCESS_CODE = 'sun-42';
  assert.throws(() => app.api('wrong', 'getState', []), /ACCESS_CODE_NEEDED/);
  assert.ok(app.api('sun-42', 'getState', []).problems.length);
  for (const f of ['setup', 'resetAll', 'sendMorningEmail', 'sendOpenEmail']) assert.throws(() => app[f](), /Only the owner/);
  assert.throws(() => app.api('sun-42', 'toString', []), /Unknown action/);
  visitor = 'me@example.test';
});

check('public Ask: off by default, answers only from the sent files, and is limited', () => {
  const post = o => app.doPost({ postData: { contents: JSON.stringify(o) } });
  const sentFiles = { ...files, today: '2027-01-11', question: 'What day is it?' };
  assert.match(post(sentFiles).error, /switched off/);
  store.PUBLIC_ASK = 'on';
  aiReply = { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"answerable":true,"fact_numbers":[1]}' }] }] };
  assert.strictEqual(post(sentFiles).answer[0], 'Today is Mon 11 Jan 2027.');
  assert.match(post({ question: 'x' }).error, /did not work/);
  store.PUBLIC_ASK_USED = JSON.stringify({ day: new Date().toISOString().slice(0, 10), n: 100 });
  assert.match(post(sentFiles).error, /limit is used up/);
});

check('owner can choose who gets the emails and when; others cannot', () => {
  const chosen = { to: 'manager@example.test', morning: '07:30', followUp: '15:00' };
  app.api('', 'saveSettings', [chosen]);
  app.api('', 'saveSettings', [chosen]);
  assert.strictEqual(triggers.map(t => t.name + ' ' + t.hour + ':' + t.minute).join(), 'sendMorningEmail 7:30,sendOpenEmail 15:0');
  app.sendMorningEmail();
  assert.strictEqual(sent[sent.length - 1].to, 'manager@example.test');
  for (const bad of [{ ...chosen, to: 'a@b.ie,c@d.ie' }, { ...chosen, to: '' }, { ...chosen, followUp: '06:00' }]) {
    assert.throws(() => app.api('', 'saveSettings', [bad]));
  }
  visitor = '';
  assert.strictEqual(app.api('sun-42', 'getSettings', []), null);
  assert.throws(() => app.api('sun-42', 'saveSettings', [chosen]), /Only the owner/);
  visitor = 'me@example.test';
});

check('public email: approved addresses only, then locked in for 30 minutes', () => {
  const post = to => app.doPost({ postData: { contents: JSON.stringify({ ...files, today: '2027-01-11', action: 'email', to }) } });
  const before = sent.length;
  assert.match(post('a@example.test').error, /switched off/);
  store.PUBLIC_MAIL_TO = 'a@example.test, b@example.test';
  assert.match(post('stranger@example.test').error, /approved list/);
  assert.strictEqual(post('A@example.test').to, 'a@example.test');
  assert.match(post('b@example.test').error, /is locked/);
  assert.strictEqual(sent.length, before + 1);
  store.PUBLIC_MAIL = JSON.stringify({ to: 'a@example.test', until: Date.now() - 1 });
  assert.strictEqual(post('b@example.test').to, 'b@example.test');
});

console.log('\n' + passed + ' checks passed');
