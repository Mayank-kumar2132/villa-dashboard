// Run: node build.js
// Builds docs/index.html, the GitHub Pages demo: the same screen and the same
// calculations (app/Logic.gs), running in the browser. No API key, no real email.
const fs = require('fs');
const path = require('path');

const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n');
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
  function email(openOnly) {
    var a = current();
    if (!a) return 'Upload the files first.';
    return buildEmail(a, openOnly, location.href.split('?')[0]);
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
    ask: function () {
      return { answer: ['The AI Ask box is not part of this online demo, because an API key cannot be put on a public page. It runs in the private Google Apps Script version.'] };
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
