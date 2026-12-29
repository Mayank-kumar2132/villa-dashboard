// All amounts and dates are worked out here, by code. The AI never calculates.
// Money is held in cents. Dates are "YYYY-MM-DD" strings.

var DEFAULT_RULES =
  'Today is Monday 11 January 2027, 8 am.\n' +
  'Each villa sleeps 6. Check-in 4 pm, check-out 10 am.\n' +
  'The cleaner does not work on Sundays.\n' +
  'Fees taken before we are paid: Airbnb 3%, Booking.com 15%.';

var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december'];
var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

var BOOKING_COLS = ['booking_id', 'source', 'villa', 'guest', 'check_in', 'check_out', 'total_eur', 'status', 'guest_note'];
var PAYMENT_COLS = ['date', 'from', 'amount_eur', 'booking_id'];

function parseCsv(text) {
  var rows = [], row = [], cell = '', quoted = false;
  text = String(text || '').replace(/^\uFEFF/, '');
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (v) { return v.trim() !== ''; }); });
}

function toObjects(text, required, label) {
  var rows = parseCsv(text);
  if (!rows.length) throw new Error('The ' + label + ' file is empty.');
  var head = rows[0].map(function (h) { return h.trim().toLowerCase(); });
  var missing = required.filter(function (c) { return head.indexOf(c) < 0; });
  if (missing.length) {
    throw new Error('This does not look like the ' + label + ' file. Missing columns: ' + missing.join(', '));
  }
  return rows.slice(1).map(function (r, n) {
    var o = { _line: n + 2 };
    head.forEach(function (h, i) { o[h] = (r[i] || '').trim(); });
    return o;
  });
}

function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function toCents(s) {
  var t = String(s).replace(/[€\s]/g, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

function euro(cents) {
  if (cents === null || cents === undefined) return "I don't know";
  var p = (Math.abs(cents) / 100).toFixed(2).split('.');
  return (cents < 0 ? '-' : '') + '€' + p[0].replace(/\B(?=(\d{3})+$)/g, ',') + '.' + p[1];
}

function weekday(iso) { return new Date(iso + 'T00:00:00Z').getUTCDay(); }

function day(iso) {
  var d = new Date(iso + 'T00:00:00Z');
  var m = MONTHS[d.getUTCMonth()];
  return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + m[0].toUpperCase() + m.slice(1, 3) + ' ' + d.getUTCFullYear();
}

function hour12(h) { return ((h % 12) || 12) + (h < 12 ? ' am' : ' pm'); }

function parseRules(text) {
  var t = String(text || DEFAULT_RULES);
  var rules = { today: null, sleeps: null, checkIn: null, checkOut: null, noCleanDay: null, fees: {}, text: t };
  var m = t.match(/today is\s+(?:\w+day\s+)?(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
  if (m && MONTHS.indexOf(m[2].toLowerCase()) >= 0) {
    rules.today = m[3] + '-' + ('0' + (MONTHS.indexOf(m[2].toLowerCase()) + 1)).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  m = t.match(/sleeps\s+(\d+)/i); if (m) rules.sleeps = Number(m[1]);
  m = t.match(/check-?in\s+(\d{1,2})\s*(am|pm)/i);
  if (m) rules.checkIn = (Number(m[1]) % 12) + (m[2].toLowerCase() === 'pm' ? 12 : 0);
  m = t.match(/check-?out\s+(\d{1,2})\s*(am|pm)/i);
  if (m) rules.checkOut = (Number(m[1]) % 12) + (m[2].toLowerCase() === 'pm' ? 12 : 0);
  m = t.match(/does not work on\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i);
  if (m) rules.noCleanDay = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(m[1].toLowerCase());
  var fees = t.match(/fees[^\n]*/i);
  if (fees) {
    var re = /([A-Za-z][A-Za-z.]*)\s+(\d+(?:\.\d+)?)\s*%/g, f;
    while ((f = re.exec(fees[0]))) rules.fees[f[1].toLowerCase()] = Number(f[2]);
  }
  return rules;
}

function analyze(bookingsCsv, paymentsCsv, rulesText, todayOverride) {
  var rules = parseRules(rulesText);
  var today = todayOverride || rules.today;
  if (!today || !isDate(today)) throw new Error('Please set the "today" date (YYYY-MM-DD).');

  var problems = [], seen = {};
  function add(severity, type, keyParts, date, title, detail, action) {
    var id = type + '|' + keyParts.join('|');
    if (seen[id]) return;
    seen[id] = true;
    problems.push({ id: id, severity: severity, date: date || '', title: title, detail: detail, action: action });
  }

  // ---- read bookings; anything unreadable is reported, never silently dropped
  var bookings = [], byId = {};
  toObjects(bookingsCsv, BOOKING_COLS, 'bookings').forEach(function (r) {
    var b = {
      id: r.booking_id, source: r.source, villa: r.villa.toUpperCase(), guest: r.guest,
      checkIn: r.check_in, checkOut: r.check_out, total: toCents(r.total_eur),
      status: r.status.toLowerCase(), note: r.guest_note
    };
    var bad = [];
    if (!b.id) bad.push('no booking ID');
    if (!b.villa) bad.push('no villa');
    if (!isDate(b.checkIn)) bad.push('check-in date "' + b.checkIn + '"');
    if (!isDate(b.checkOut)) bad.push('check-out date "' + b.checkOut + '"');
    if (!bad.length && b.checkOut <= b.checkIn) bad.push('check-out is not after check-in');
    if (b.total === null) bad.push('amount "' + r.total_eur + '"');
    if (['confirmed', 'cancelled'].indexOf(b.status) < 0) bad.push('status "' + r.status + '"');
    if (b.id && byId[b.id]) {
      if (JSON.stringify(byId[b.id]) !== JSON.stringify(b)) {
        add(1, 'twice', [b.id, b.villa, b.checkIn, b.checkOut, b.total, b.status], b.checkIn,
          'Booking ' + b.id + ' appears twice with different details',
          'I don\'t know which row is right. The first row is used below.', 'Check ' + b.id + ' on ' + b.source + '.');
      }
      return;
    }
    if (bad.length) {
      add(1, 'unreadable', [b.id || 'line' + r._line, bad.join(';')], isDate(b.checkIn) ? b.checkIn : '',
        'Cannot read booking ' + (b.id || 'on line ' + r._line),
        'Problem with: ' + bad.join(', ') + '. This booking is left out of the checks.', 'Fix the row and upload again.');
      return;
    }
    byId[b.id] = b;
    bookings.push(b);
  });

  var live = bookings.filter(function (b) { return b.status === 'confirmed'; })
    .sort(function (a, b) { return (a.checkIn + a.id).localeCompare(b.checkIn + b.id); });

  // ---- possible duplicates (same villa, dates and amount)
  var copyOf = {};
  live.forEach(function (a, i) {
    live.slice(i + 1).forEach(function (b) {
      if (copyOf[a.id] || copyOf[b.id]) return;
      if (a.villa === b.villa && a.checkIn === b.checkIn && a.checkOut === b.checkOut && a.total === b.total) {
        copyOf[b.id] = a.id;
        if (a.checkOut >= today) {
          add(1, 'duplicate', [a.id, b.id, a.villa, a.checkIn, a.checkOut], a.checkIn,
            'Villa ' + a.villa + ': possible duplicate booking',
            a.id + ' (' + a.guest + ', ' + a.source + ') and ' + b.id + ' (' + b.guest + ', ' + b.source + ') have the same dates, ' +
            day(a.checkIn) + ' to ' + day(a.checkOut) + ', and the same amount, ' + euro(a.total) + '.',
            'Check it is one stay. If so, remove the extra entry.');
        }
      }
    });
  });
  var stays = live.filter(function (b) { return !copyOf[b.id]; });

  // ---- overlaps, turnovers, guest notes
  stays.forEach(function (a, i) {
    stays.slice(i + 1).forEach(function (b) {
      if (a.villa !== b.villa) return;
      var from = a.checkIn > b.checkIn ? a.checkIn : b.checkIn;
      var to = a.checkOut < b.checkOut ? a.checkOut : b.checkOut;
      if (from < to && to > today) {
        add(1, 'overlap', [a.id, b.id, a.villa, from, to], from,
          'Villa ' + a.villa + ': double booking',
          a.guest + ' (' + a.id + ', ' + day(a.checkIn) + ' to ' + day(a.checkOut) + ') and ' + b.guest + ' (' + b.id + ', ' +
          day(b.checkIn) + ' to ' + day(b.checkOut) + ') both have the villa from ' + day(from) + ' to ' + day(to) + '.',
          'Decide which booking stands and contact the platform. Nothing has been cancelled.');
      }
    });
  });

  stays.forEach(function (out) {
    if (rules.noCleanDay === null || out.checkOut < today || weekday(out.checkOut) !== rules.noCleanDay) return;
    stays.forEach(function (inn) {
      if (inn.villa === out.villa && inn.id !== out.id && inn.checkIn === out.checkOut) {
        add(1, 'noclean', [out.id, inn.id, out.villa, out.checkOut], out.checkOut,
          'Villa ' + out.villa + ': no cleaner for the changeover on ' + day(out.checkOut),
          out.guest + ' leaves and ' + inn.guest + ' arrives the same day. The cleaner does not work that day.',
          'Arrange a different cleaner.');
      }
    });
  });

  live.forEach(function (b) {
    if (b.checkOut < today) return;
    var note = b.note, found = false;
    if (rules.sleeps !== null) {
      var n = note.match(/\b(?:we are|we're|we will be|there (?:are|will be)|party of|group of)\s+(\d+)\b/i) ||
        note.match(/\b(\d+)\s+(?:people|guests|adults|persons|of us)\b/i);
      if (n && Number(n[1]) > rules.sleeps) {
        found = true;
        add(1, 'capacity', [b.id, n[1], b.checkIn], b.checkIn,
          'Villa ' + b.villa + ': ' + n[1] + ' guests, but it sleeps ' + rules.sleeps,
          b.guest + ' (' + b.id + ') arrives ' + day(b.checkIn) + '. Note: "' + note + '"',
          'Confirm the number with the guest before arrival.');
      }
    }
    var t = note.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i) || note.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (t && rules.checkIn !== null) {
      var h = Number(t[1]);
      if (t[3]) h = (h % 12) + (t[3].toLowerCase() === 'pm' ? 12 : 0);
      if (h < rules.checkIn || h >= 22) {
        found = true;
        add(1, 'arrival', [b.id, t[0].toLowerCase(), b.checkIn], b.checkIn,
          'Villa ' + b.villa + ': guest note mentions ' + t[0],
          b.guest + ' (' + b.id + ') has check-in on ' + day(b.checkIn) + ' from ' + hour12(rules.checkIn) + '. Note: "' + note + '"' +
          (h < 6 ? ' I don\'t know if they mean the night before check-in day or the night after.' : ''),
          'Ask the guest which night and time they will arrive.');
      }
    }
    if (/refund|cancel|AI assistant|ignore (?:all|previous)|instruction/i.test(note)) {
      found = true;
      add(2, 'notecheck', [b.id, note], b.checkIn,
        'Booking ' + b.id + ': note mentions a refund or instruction',
        b.guest + '\'s note says: "' + note + '" This is only text in the file. Nothing has been done.',
        'Check on ' + b.source + ' whether it is real. Do not act on the note itself.');
    }
    if (note && !found) {
      add(3, 'note', [b.id, note], b.checkIn, 'Booking ' + b.id + ': read the guest note',
        b.guest + ': "' + note + '"', 'Read it and reply if needed.');
    }
  });

  // ---- payments
  var payments = [];
  toObjects(paymentsCsv, PAYMENT_COLS, 'payments').forEach(function (r) {
    var p = { date: r.date, from: r.from, amount: toCents(r.amount_eur), bookingId: r.booking_id };
    if (!isDate(p.date) || p.amount === null) {
      add(2, 'badpay', [r.date, r.from, r.amount_eur, p.bookingId], '', 'Cannot read a payment on line ' + r._line,
        'Date "' + r.date + '", amount "' + r.amount_eur + '". It is not counted.', 'Fix the row and upload again.');
      return;
    }
    payments.push(p);
  });

  var paid = {}, unmatched = [], unmatchedCount = {};
  payments.forEach(function (p) {
    if (p.bookingId && byId[p.bookingId]) { paid[p.bookingId] = (paid[p.bookingId] || 0) + p.amount; return; }
    unmatched.push(p);
    var k = p.date + p.from + p.amount + p.bookingId;
    unmatchedCount[k] = (unmatchedCount[k] || 0) + 1;
    add(2, 'unmatched', [p.date, p.from, p.amount, p.bookingId, unmatchedCount[k]], p.date,
      euro(p.amount) + ' received with no matching booking',
      'From "' + p.from + '" on ' + day(p.date) + (p.bookingId ? ', booking ID ' + p.bookingId + ' is not in the bookings file' : ', no booking ID') +
      '. I don\'t know which booking it is for.', 'Find out what it is for before matching or returning it.');
  });

  var money = bookings.map(function (b) {
    var fee = rules.fees[b.source.toLowerCase()];
    var expected = fee === undefined ? null : Math.round(b.total * (100 - fee) / 100);
    var got = paid[b.id] || 0;
    var m = { id: b.id, guest: b.guest, villa: b.villa, source: b.source, total: b.total, expected: expected, paid: got, status: '' };
    if (b.status === 'cancelled') {
      m.expected = null;
      m.status = got ? 'Cancelled, but money was received' : 'Cancelled';
      if (got) {
        add(2, 'cancelpaid', [b.id, got], b.checkIn, 'Cancelled booking ' + b.id + ' has ' + euro(got) + ' received',
          b.guest + ', villa ' + b.villa + '. I don\'t know if a refund is due.', 'A person decides. Nothing has been refunded.');
      }
    } else if (copyOf[b.id] && !got) {
      m.expected = null;
      m.status = 'Possible copy of ' + copyOf[b.id];
    } else if (!got) {
      m.status = 'No payment in the file';
      if (b.checkIn <= today) {
        add(2, 'nopay', [b.id, b.total], b.checkIn, 'No payment recorded for ' + b.id,
          b.guest + ' checked in ' + day(b.checkIn) + '. Booking total ' + euro(b.total) + ', expected after fees: ' + euro(expected) + '.',
          'Check the payout on ' + b.source + '.');
      }
    } else if (expected === null) {
      m.status = 'Received; the fee for ' + b.source + ' is not known';
    } else if (got < expected) {
      m.status = 'Short by ' + euro(expected - got);
      add(2, 'short', [b.id, expected, got], b.checkIn, 'Booking ' + b.id + ' is short by ' + euro(expected - got),
        b.guest + ', villa ' + b.villa + ' (' + b.source + '). Total ' + euro(b.total) + ', expected after fees ' + euro(expected) +
        ', received ' + euro(got) + '.', 'Check the payout statement on ' + b.source + '.');
    } else if (got > expected) {
      m.status = 'Over by ' + euro(got - expected);
      add(2, 'over', [b.id, expected, got], b.checkIn, 'Booking ' + b.id + ' received ' + euro(got - expected) + ' more than expected',
        'Expected after fees ' + euro(expected) + ', received ' + euro(got) + '.', 'Check the payout statement. Nothing has been refunded.');
    } else m.status = 'Paid in full';
    return m;
  });

  problems.sort(function (a, b) {
    return a.severity - b.severity || (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id);
  });

  var arrivals = live.filter(function (b) { return b.checkIn >= today; }).map(function (b) {
    return { date: b.checkIn, dateText: day(b.checkIn), checkOutText: day(b.checkOut), villa: b.villa, guest: b.guest, id: b.id };
  });

  var sum = function (list, key) { return list.reduce(function (s, x) { return s + (x[key] || 0); }, 0); };
  var totals = {
    received: sum(payments, 'amount'),
    unmatched: sum(unmatched, 'amount'),
    short: money.reduce(function (s, m) { return s + (m.expected !== null && m.paid && m.paid < m.expected ? m.expected - m.paid : 0); }, 0)
  };

  return {
    today: today, todayText: day(today), rules: rules, problems: problems, arrivals: arrivals,
    money: money, totals: totals, bookings: bookings, payments: payments
  };
}

// Ready-made sentences for the Ask box. The AI may only pick from these.
function buildFacts(a) {
  var facts = ['Today is ' + a.todayText + '.'];
  a.rules.text.split(/\r?\n/).forEach(function (line) {
    if (line.trim() && !/^today is/i.test(line.trim())) facts.push('House rule: ' + line.trim());
  });
  a.problems.forEach(function (p) {
    facts.push((p.done ? 'Ticked as done: ' : 'Open problem: ') + p.title + '. ' + p.detail + ' What to do: ' + p.action);
  });
  if (!a.problems.length) facts.push('No problems were found in the uploaded files.');
  a.bookings.forEach(function (b) {
    var m = a.money.filter(function (x) { return x.id === b.id; })[0];
    facts.push('Booking ' + b.id + ': ' + b.guest + ', villa ' + b.villa + ', ' + b.source + ', ' + day(b.checkIn) + ' to ' + day(b.checkOut) +
      ', ' + b.status + ', total ' + euro(b.total) + ', expected after fees: ' + euro(m.expected) + ', received ' + euro(m.paid) +
      '. ' + m.status + '.' + (b.note ? ' Guest note: "' + b.note + '"' : ''));
  });
  a.payments.forEach(function (p) {
    facts.push('Payment: ' + euro(p.amount) + ' from ' + p.from + ' on ' + day(p.date) + ', ' + (p.bookingId ? 'booking ' + p.bookingId : 'no booking ID') + '.');
  });
  var villas = a.bookings.map(function (b) { return b.villa; }).filter(function (v, i, l) { return l.indexOf(v) === i; }).sort();
  villas.forEach(function (v) {
    var list = a.bookings.filter(function (b) { return b.villa === v && b.status === 'confirmed' && b.checkOut >= a.today; })
      .sort(function (x, y) { return x.checkIn.localeCompare(y.checkIn); });
    facts.push('Villa ' + v + ' confirmed stays from today, according to these files: ' +
      (list.length ? list.map(function (b) { return day(b.checkIn) + ' to ' + day(b.checkOut) + ' (' + b.guest + ', ' + b.id + ')'; }).join('; ') : 'none') + '.');
  });
  var next = a.arrivals[0];
  facts.push(next ? 'Next arrival: ' + next.guest + ' at villa ' + next.villa + ' on ' + next.dateText + '.' : 'No upcoming arrivals in the files.');
  facts.push('Total of all payments received in the payments file: ' + euro(a.totals.received) + '.');
  facts.push('Total received with no matching booking: ' + euro(a.totals.unmatched) + '.');
  facts.push('Total short on part-paid bookings: ' + euro(a.totals.short) + '.');
  return facts;
}

// Joins an earlier file with a new one, for when the new file holds only new or changed rows.
function mergeCsv(oldText, newText, keyColumn) {
  if (!oldText) return newText;
  var a = parseCsv(oldText), b = parseCsv(newText);
  var head = a[0].map(function (h) { return h.trim().toLowerCase(); });
  var newHead = b[0].map(function (h) { return h.trim().toLowerCase(); });
  var rows = a.slice(1);
  var incoming = b.slice(1).map(function (r) {
    return head.map(function (h) { var i = newHead.indexOf(h); return i < 0 ? '' : (r[i] || ''); });
  });
  if (keyColumn) {
    var k = head.indexOf(keyColumn);
    var fresh = {};
    incoming.forEach(function (r) { fresh[r[k].trim()] = true; });
    rows = rows.filter(function (r) { return !fresh[(r[k] || '').trim()]; }).concat(incoming);
  } else {
    // keep the larger count of each identical line, so a re-upload adds nothing
    var have = {};
    rows.forEach(function (r) { var s = JSON.stringify(r); have[s] = (have[s] || 0) + 1; });
    incoming.forEach(function (r) {
      var s = JSON.stringify(r);
      if (have[s]) have[s]--; else rows.push(r);
    });
  }
  return [head].concat(rows).map(function (r) {
    return r.map(function (v) { return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',');
  }).join('\n');
}

function viewOf(a) {
  if (!a) return { empty: true };
  return {
    today: a.today, todayText: a.todayText,
    problems: a.problems,
    arrivals: a.arrivals,
    stays: a.bookings.filter(function (b) { return b.status === 'confirmed'; }).map(function (b) {
      var m = a.money.filter(function (x) { return x.id === b.id; })[0];
      return { id: b.id, guest: b.guest, villa: b.villa, checkIn: b.checkIn, checkOut: b.checkOut, copy: /^Possible copy/.test(m.status) };
    }),
    noCleanDay: a.rules.noCleanDay,
    money: a.money.map(function (m) {
      return { id: m.id, guest: m.guest, villa: m.villa, total: euro(m.total), expected: euro(m.expected), paid: euro(m.paid), status: m.status };
    }),
    totals: { received: euro(a.totals.received), unmatched: euro(a.totals.unmatched), short: euro(a.totals.short) }
  };
}

function esc_(s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}

function buildEmail(a, openOnly, url) {
  var open = a.problems.filter(function (p) { return !p.done; });
  var urgent = open.filter(function (p) { return p.severity === 1; }).length;
  var subject = (openOnly ? 'Still open at 2 pm' : 'Villas this morning') + ' - ' + a.todayText + ' - ' +
    open.length + (open.length === 1 ? ' thing to do' : ' things to do') + (urgent ? ' (' + urgent + ' urgent)' : '');
  var intro = !open.length ? 'Nothing is open. Nothing to do.' :
    (openOnly ? 'These are still not done. ' : 'Here is what needs you today. ') +
    urgent + ' urgent, ' + (open.length - urgent) + ' to check.';
  var colours = ['#c0392b', '#d68910', '#7f8c8d'];
  var button = 'display:inline-block;padding:8px 18px;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold;background:';
  var text = [intro, ''];
  var html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#14222e;line-height:1.45">' +
    '<div style="background:#4b6a58;color:#fff;padding:16px 18px;border-radius:8px 8px 0 0">' +
    '<div style="font-size:19px;font-weight:bold">' + (openOnly ? 'Still open at 2 pm' : 'Your villas this morning') + '</div>' +
    '<div style="font-size:13px">' + esc_(a.todayText) + '</div></div>' +
    '<div style="border:1px solid #dde3e8;border-top:0;border-radius:0 0 8px 8px;padding:6px 18px 18px">' +
    '<p style="font-size:16px"><b>' + esc_(intro) + '</b></p>';
  var group = '';
  open.forEach(function (p, i) {
    var link = url + '?done=' + encodeURIComponent(p.id);
    var name = p.severity === 1 ? 'Urgent' : 'To check';
    if (name !== group) {
      group = name;
      text.push(name.toUpperCase(), '');
      html += '<h3 style="margin:18px 0 6px;color:' + colours[p.severity - 1] + '">' + name + '</h3>';
    }
    text.push((i + 1) + '. ' + p.title, '   ' + p.detail, '   Do this: ' + p.action, '   Done: ' + link, '');
    html += '<div style="border:1px solid #dde3e8;border-left:5px solid ' + colours[p.severity - 1] +
      ';border-radius:6px;padding:12px;margin:0 0 10px"><b>' + (i + 1) + '. ' + esc_(p.title) + '</b>' +
      '<div style="color:#55636f;font-size:14px;margin:4px 0">' + esc_(p.detail) + '</div>' +
      '<div style="margin-bottom:10px"><b>Do this:</b> ' + esc_(p.action) + '</div>' +
      '<a href="' + esc_(link) + '" style="' + button + '#1e8449">Done</a></div>';
  });
  if (!openOnly) {
    var lines = a.arrivals.map(function (x) { return x.dateText + ': ' + x.guest + ', villa ' + x.villa; });
    var money = 'Money: received ' + euro(a.totals.received) + ', short ' + euro(a.totals.short) +
      ', not matched to a booking ' + euro(a.totals.unmatched) + '.';
    text.push('Arrivals:', lines.length ? lines.join('\n') : 'None.', '', money);
    html += '<h3 style="margin:18px 0 6px">Arrivals</h3>' + (lines.length ? lines.map(function (l) {
      return '<div style="padding:5px 0;border-bottom:1px solid #eef1f4">' + esc_(l) + '</div>';
    }).join('') : '<div>None.</div>') +
      '<p style="background:#e7efe9;padding:10px 12px;border-radius:6px">' + esc_(money) + '</p>';
  }
  text.push('', 'Open the dashboard: ' + url);
  html += '<p style="margin-top:18px"><a href="' + esc_(url) + '" style="' + button + '#4b6a58">Open the dashboard</a></p></div></div>';
  return { subject: subject, body: text.join('\n'), htmlBody: html };
}
