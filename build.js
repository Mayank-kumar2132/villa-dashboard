// Run: node build.js
// Builds docs/index.html, the GitHub Pages demo: the same screen and the same
// calculations (app/Logic.gs), running in the browser. No API key, no real email.
const fs = require('fs');
const path = require('path');

const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
// The Apps Script web app that answers the Ask box (it holds the API key, not this page).
const ASK_URL = 'https://script.google.com/macros/s/AKfycbyL08TQhW0Mzc7IaC0Aqy5EHt80w_O_FgLNRVnXxoqSNtuqzJ1Ekf5TmlUUChq6A17G/exec';
const sample = {
  bookings: read('bookings_day1.csv'),
  payments: read('payments_day1.csv'),
  rules: read('house_rules.txt')
};

const local = `
var LOCAL = (function () {
  var sample = ${JSON.stringify(sample).replace(/</g, '\\u003c')};
  function get(k, d) { try { return JSON.parse(localStorage.getItem('villa.' + k)) || d; } catch (e) { return d; } }
  function set(k, v) { try { localStorage.setItem('villa.' + k, JSON.stringify(v)); } catch (e) {} mem[k] = v; }
  var mem = {};
  function data() { return mem.data || get('data', null); }
  function done() { return mem.done || get('done', {}); }
  function current() {
    var d = data();
    if (!d) return null;
    var a = analyze(d.bookings, d.payments, d.rules, d.today), ticked = done();
    a.problems.forEach(function (p) { p.done = !!ticked[p.id]; });
    return a;
  }
  function state() { var a = current(); return a ? viewOf(a) : { empty: true }; }
  // With an address typed, Apps Script sends a real email; without one, this is only a preview.
  function email(openOnly) {
    var a = current();
    if (!a) return 'Upload the files first.';
    var to = document.getElementById('pubto').value.trim();
    if (!to) return buildEmail(a, openOnly, location.href.split('?')[0]);
    var d = data();
    var body = { action: 'email', to: to, openOnly: openOnly, bookings: d.bookings, payments: d.payments, rules: d.rules, today: d.today, done: done() };
    return fetch(${JSON.stringify(ASK_URL)}, { method: 'POST', body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (r) { if (r.error) throw new Error(r.error); return r; })
      .catch(function (e) { throw new Error(e.name === 'Error' ? e.message : 'The email service cannot be reached right now.'); });
  }
  return {
    sample: sample,
    getState: state,
    upload: function (input) {
      var old = data() || {};
      if (input.bookings) toObjects(input.bookings, BOOKING_COLS, 'bookings');
      if (input.payments) toObjects(input.payments, PAYMENT_COLS, 'payments');
      var bookings = input.bookings || old.bookings, payments = input.payments || old.payments;
      if (!bookings || !payments) throw new Error('Choose both the bookings file and the payments file.');
      var rules = input.rules || old.rules || DEFAULT_RULES;
      if (input.addToExisting) {
        if (input.bookings) bookings = mergeCsv(old.bookings, input.bookings, 'booking_id');
        if (input.payments) payments = mergeCsv(old.payments, input.payments, null);
      }
      var today = input.today || (input.rules ? parseRules(input.rules).today : old.today) || parseRules(rules).today;
      analyze(bookings, payments, rules, today);
      set('data', { bookings: bookings, payments: payments, rules: rules, today: today });
      return state();
    },
    setDone: function (id, isDone) {
      var d = done();
      if (isDone) d[id] = true; else delete d[id];
      set('done', d);
      return state();
    },
    // The API key stays in Google Apps Script; the page only sends the question and the files.
    ask: function (question) {
      var d = data();
      if (!d) return { answer: ["I don't know. No files have been uploaded."] };
      var body = { question: question, bookings: d.bookings, payments: d.payments, rules: d.rules, today: d.today, done: done() };
      return fetch(${JSON.stringify(ASK_URL)}, { method: 'POST', body: JSON.stringify(body) })
        .then(function (r) { return r.json(); })
        .then(function (r) { if (r.error) throw new Error(r.error); return r; })
        .catch(function (e) { throw new Error(e.name === 'Error' ? e.message : 'The Ask box cannot be reached right now.'); });
    },
    sendMorningEmail: function () { return email(false); },
    sendOpenEmail: function () { return email(true); },
    reset: function () { try { localStorage.removeItem('villa.data'); localStorage.removeItem('villa.done'); } catch (e) {} mem = {}; }
  };
})();`;

const html = read('app/Index.html')
  .replace('<base target="_top">\n', '')
  .replace(/var TICK = <\?!=.*\?>;/, () => "var TICK = new URLSearchParams(location.search).get('done') || '';")
  .replace('<script>', () => '<script>\n' + read('app/Logic.gs') + local + '\n</script>\n<script>');

fs.mkdirSync(path.join(__dirname, 'docs'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'docs', 'index.html'), html);
console.log('Built docs/index.html');
