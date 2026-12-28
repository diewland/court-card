// Renders each note in tests/notes/ with docs/app.js and checks the card the page would show.
// Usage: node tests/run.js [case-name ...]
"use strict";
var fs = require("fs");
var path = require("path");
var vm = require("vm");

var APP = fs.readFileSync(path.join(__dirname, "../docs/app.js"), "utf8");

// Expected card per note. Rows are keyed by court number, one value per hour column:
// a number is the count of solid circles, "-" is an hour the court isn't booked.
// reserve is the สำรอง row: people shown per hour (solid circles plus the +N badge).
// reserve-note (optional) names a note file pasted into the reserve box; it's read after the main note.
// levels (optional) maps "court@hour" to the shade step of each solid circle in that cell.
var CASES = {
  "friday-basic": {
    day: "วันศุกร์", players: 10, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: [3, 4] }, reserve: [0, 0]
  },
  // "คนร์ท" (a typo of คอร์ท) still reads as a court line.
  "friday-court-typo": {
    day: "วันศุกร์", players: 10, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: [3, 4] }, reserve: [0, 0]
  },
  // "สนาม" ("field") also reads as a court line.
  "friday-court-sanam": {
    day: "วันศุกร์", players: 6, hours: ["18:00", "19:00"],
    rows: { 3: [6, 6] }, reserve: [0, 0]
  },
  "friday-preamble": {
    day: "วันศุกร์", players: 10, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: [3, 4] }, reserve: [0, 0]
  },
  "thursday-split-court": {
    day: "วันพฤหัส", players: 11, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [5, "-", 2] }, reserve: [0, 2, 0],
    // Shade step per seated player (hours booked, 1–4+), most hours first.
    levels: { "3@17": [3, 3, 2, 2, 1], "2@18": [3, 3, 2, 2, 2, 2], "3@19": [1, 1] }
  },
  "wednesday-levels-across-courts": {
    day: "วันพุธ", players: 8, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: ["-", 2] }, reserve: [0, 0],
    // Shades are sorted across the hour's courts: court 2 takes all the 2h players first.
    levels: { "2@18": [2, 2, 2, 2, 2, 2], "2@19": [2, 2, 2, 2, 2, 2], "3@19": [1, 1] }
  },
  "thursday-pm-suffix": {
    day: "วันพฤหัส", players: 12, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [6, "-", 3] }, reserve: [0, 3, 0]
  },
  "saturday-members-full": {
    day: "วันเสาร์", players: 14, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: [6, 6, 6], 3: [6, 6, 6] }, reserve: [0, 2, 0]
  },
  // "17.00-19.00 สำรอง 19.-20 น": a second range after สำรอง, its start with a dot but no minutes.
  // 17:00 and 18:00 have 18 (not 13), 19:00 has 13 (1-11, 13, 19) for 12 seats.
  "saturday-dot-no-minutes": {
    day: "วันเสาร์", players: 19, hours: ["17:00", "18:00", "19:00"],
    rows: { 1: [6, 6, "-"], 2: [6, 6, 6], 3: [6, 6, 6] }, reserve: [0, 0, 1]
  },
  "sunday-court-continuation": {
    day: "วันอาทิตย์", players: 15, hours: ["16:00", "17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6, 6], 3: [6, "-", 6, 4] }, reserve: [0, 2, 1, 0]
  },
  "monday-comma-ranges": {
    day: "วันจันทร์", players: 16, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [6, 6, 6] }, reserve: [0, 1, 0]
  },
  // Today's note: a name stuck to its time ("Eve17.00"), a slot number stuck to the name
  // ("10พี่Judy"), a name ending in "." and a skipped hour joined with "+".
  // 17:00 has 11 players (not 9, 11), 18:00 has 12 (not 13), 19:00 has 10 (not 4, 10, 11).
  "monday-plus-split": {
    day: "วันจันทร์", players: 13, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: [6, 6, 6], 3: [5, 6, 4] }, reserve: [0, 0, 0]
  },
  // An indented "**สำรอง 18-19" is a reserve seat, not a ** comment: 18:00 has 13 (12 + สำรอง).
  // Also "10พี่Judy17.00-19.00" and "พี่Mia17-18,19-20", all written together.
  "monday-starred-reserve": {
    day: "วันจันทร์", players: 14, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: [6, 6, 6], 3: [5, 6, 4] }, reserve: [0, 1, 0]
  },
  // Mia (13) and Noah (14) each book 1 hour and are สำรอง for another, Noah's on the next line:
  // their circles are 1h (yellow), not 2h. 18:00 has 13 (not 14), 19:00 has 13 (not 9).
  "monday-booked-plus-reserve": {
    day: "วันจันทร์", players: 14, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [5, 6, 6] }, reserve: [0, 1, 1],
    levels: {
      "3@17": [3, 3, 3, 3, 1],
      "2@18": [3, 3, 3, 3, 2, 2], "3@18": [2, 2, 2, 2, 2, 1],
      "2@19": [3, 3, 3, 3, 2, 2], "3@19": [2, 2, 2, 2, 2, 1]
    }
  },
  "monday-hours-only": {
    day: "วันจันทร์", players: 16, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [5, 6, 6] }, reserve: [0, 1, 0]
  },
  // Bare start hour with minutes only on the end ("18-20.00"), and the reverse ("18.00-20").
  "wednesday-mixed-ranges": {
    day: "วันพุธ", players: 8, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [2, 0, 0] }, reserve: [0, 0, 0]
  },
  "friday-thai-to": {
    day: "วันศุกร์", players: 11, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [4, 4, 3] }, reserve: [0, 0, 0]
  },
  "thursday-range-next-line": {
    day: "วันพฤหัส", players: 15, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [6, 6, 5] }, reserve: [0, 1, 0]
  },
  "tuesday-reserve-cap": {
    day: "วันอังคาร", players: 14, hours: ["18:00"],
    rows: { 2: [6] }, reserve: [8]
  },
  "thursday-cancelled-slot": {
    day: "วันพฤหัส", players: 13, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: ["-", 6], 4: [6, "-"] }, reserve: [0, 0]
  },
  // Some lines have no running number; Grace's second hour is on the next line.
  // 18:00 has 8 (all but สำรอง), 19:00 has 9.
  "friday-no-number": {
    day: "วันศุกร์", players: 9, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: [2, 3] }, reserve: [0, 0]
  },
  // A "*" between the start time and the dash ("18.00*-20.00") is a marker, not part of the time.
  "thursday-star-time": {
    day: "วันพฤหัส", players: 15, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 6], 3: [6, 6, 5] }, reserve: [0, 1, 0]
  },
  // friday-basic plus a reserve box: 18:00 has 9 + 2 = 11, 19:00 has 10 + 4 = 14 for 12 seats.
  "friday-reserve-list": {
    note: "friday-basic", "reserve-note": "friday-reserve-list",
    day: "วันศุกร์", players: 14, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: [5, 6] }, reserve: [0, 2],
    // Kim and Liam (2h, reserve box) get seats but have no booked hours, so they're step 1, like Judy (1h).
    levels: { "3@18": [2, 2, 2, 1, 1], "3@19": [2, 2, 2, 1, 1, 1] }
  },
  // Court 2 cancelled at 19:00: its 6 players fill court 3 (which had 2), and 2 go to สำรอง.
  "thursday-split-court-cancel": {
    note: "thursday-split-court", cancel: { "2@19": true },
    day: "วันพฤหัส", players: 11, hours: ["17:00", "18:00", "19:00"],
    rows: { 2: ["-", 6, 0], 3: [5, "-", 6] }, reserve: [0, 2, 2]
  },
  // Court 3 cancelled at 19:00: court 4 isn't booked then, so 6 go to สำรอง (4 circles + 2).
  "thursday-cancelled-slot-cancel": {
    note: "thursday-cancelled-slot", cancel: { "3@19": true },
    day: "วันพฤหัส", players: 13, hours: ["18:00", "19:00"],
    rows: { 2: [6, 6], 3: ["-", 0], 4: [6, "-"] }, reserve: [0, 6]
  }
};

function render(main, reserveNote) {
  var els = {};
  var document = {
    getElementById: function (id) {
      var value = id === "note" ? main : id === "reserve" ? reserveNote || "" : "";
      return els[id] || (els[id] = {
        value: value, innerHTML: "", addEventListener: function () {},
        classList: { add: function () {}, remove: function () {} }
      });
    },
    addEventListener: function () {}
  };
  var window = { addEventListener: function () {} };
  vm.runInNewContext(APP, { document: document, window: window, setTimeout: setTimeout, clearTimeout: clearTimeout });
  var note = window.combineNotes(main, reserveNote || "");
  return {
    card: window.renderCard(window.parseNote(note), "time"),
    courtCard: els.card.innerHTML,
    unknown: els.unknown.innerHTML,
    window: window,
    data: window.parseNote(note)
  };
}

function all(re, s) {
  var out = [], m;
  re = new RegExp(re.source, "g");
  while ((m = re.exec(s))) out.push(m);
  return out;
}

// The forecast line (temperature + icon) sits inside the hour labels; the readers look past it.
function noTap(html) { return html.replace(/ data-wx="[^"]*" tabindex="0" role="button" aria-pressed="[^"]*" title="[^"]*"/g, ""); }
function noWx(html) { return noTap(html).replace(/<span class="wx-line">.*?<\/svg><\/span>/g, ""); }

function solid(td) { return (td.match(/spot filled/g) || []).length; }
// People a สำรอง cell shows: solid circles plus the +N badge.
function shown(td) { return solid(td) + +((td.match(/class="more">\+(\d+)/) || [])[1] || 0); }

function cellValues(rowHtml, read) {
  return all(/<td[^>]*>(.*?)<\/td>/, rowHtml).map(function (c) { return c[1] === "–" ? "-" : read(c[1]); });
}

// Read back what the card shows, in the same shape as CASES.
function readCard(html) {
  html = noWx(html);
  var rows = {};
  all(/<tr><th scope="row">คอร์ท (\d+)<\/th>(.*?)<\/tr>/, html).forEach(function (m) {
    rows[m[1]] = cellValues(m[2], solid);
  });
  var reserve = html.match(/<tr><th scope="row">สำรอง<\/th>(.*?)<\/tr>/);
  var thead = html.match(/<thead>(.*?)<\/thead>/);
  return {
    day: (html.match(/<p class="day">สมาชิก(.*?)<\/p>/) || [])[1],
    players: +(html.match(/<p class="summary"><span class="count"><b>(\d+)<\/b>/) || [])[1],
    hours: thead ? all(/<th>([^<]+)<\/th>/, thead[1]).map(function (m) { return m[1]; }) : [],
    rows: rows,
    reserve: reserve ? cellValues(reserve[1], shown) : null
  };
}

// Read back the court view (one column per court, one row per hour) in the same shape as CASES.
function readCourtCard(html) {
  html = noWx(html);
  var thead = html.match(/<thead>(.*?)<\/thead>/);
  var cols = thead ? all(/<th>([^<]+)<\/th>/, thead[1]).map(function (m) { return m[1]; }) : [];
  var hours = [], rows = {}, reserve = cols[cols.length - 1] === "สำรอง" ? [] : null;
  cols.forEach(function (c) { var m = c.match(/^คอร์ท (\d+)$/); if (m) rows[m[1]] = []; });
  all(/<tr><th scope="row">(\d\d:\d\d)<\/th>(.*?)<\/tr>/, html).forEach(function (m) {
    hours.push(m[1]);
    all(/<td[^>]*>(.*?)<\/td>/, m[2]).forEach(function (td, i) {
      var court = (cols[i].match(/^คอร์ท (\d+)$/) || [])[1];
      var v = td[1] === "–" ? "-" : (court ? solid : shown)(td[1]);
      if (court) rows[court].push(v);
      else reserve.push(v);
    });
  });
  return { hours: hours, rows: rows, reserve: reserve };
}

var names = process.argv.slice(2);
if (!names.length) names = Object.keys(CASES);
var failed = 0;

names.forEach(function (name) {
  if (!CASES[name]) { console.log("?    " + name + ": no such case"); failed++; return; }
  var exp = CASES[name];
  function read(f) { return fs.readFileSync(path.join(__dirname, "notes", f + ".txt"), "utf8"); }
  var out = render(read(exp.note || name), exp["reserve-note"] && read(exp["reserve-note"]));
  // A case with "cancel" renders its note with those court cells cancelled.
  if (exp.cancel) {
    out.card = out.window.renderCard(out.data, "time", exp.cancel);
    out.courtCard = out.window.renderCard(out.data, "court", exp.cancel);
  }
  var want = { day: exp.day, players: exp.players, hours: exp.hours, rows: exp.rows, reserve: exp.reserve };
  var got = readCard(out.card);
  var errors = [];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    errors.push("expected " + JSON.stringify(want) + "\n       got      " + JSON.stringify(got));
  }
  var courtWant = { hours: exp.hours, rows: exp.rows, reserve: exp.reserve };
  var courtGot = readCourtCard(out.courtCard);
  if (JSON.stringify(courtGot) !== JSON.stringify(courtWant)) {
    errors.push("court view: expected " + JSON.stringify(courtWant) + "\n       got      " + JSON.stringify(courtGot));
  }
  if (out.unknown) errors.push("unreadable lines: " + out.unknown.replace(/<[^>]+>/g, " ").trim());
  all(/<svg class="spots[^"]*".*?<\/svg>/, out.card + out.courtCard).forEach(function (s, i) {
    var n = (s[0].match(/<circle/g) || []).length;
    var want = / reserve"/.test(s[0]) ? 4 : 6;
    if (n !== want) errors.push("cell " + i + " has " + n + " circles, expected " + want);
    // Court circles carry a shade step h1–h4; reserve circles don't.
    var filled = all(/class="spot filled([^"]*)"/, s[0]).map(function (m) { return m[1]; });
    var shaded = / reserve"/.test(s[0]) ? /^$/ : /^ h[1-4]$/;
    if (!filled.every(function (f) { return shaded.test(f); })) errors.push("cell " + i + " has wrong shade classes: " + filled.join(","));
  });
  if (exp.levels) {
    Object.keys(exp.levels).forEach(function (key) {
      var td = out.card.match(new RegExp('<td data-cell="' + key + '"[^>]*>(.*?)</td>'));
      var got = td ? all(/class="spot filled h(\d)"/, td[1]).map(function (m) { return +m[1]; }) : null;
      if (JSON.stringify(got) !== JSON.stringify(exp.levels[key])) {
        errors.push("levels " + key + ": expected " + JSON.stringify(exp.levels[key]) + ", got " + JSON.stringify(got));
      }
    });
  }

  // Cancelling the first booked cell (on cases without their own "cancel"): that cell drops
  // to 0 under a red X, and every hour still places the same number of players.
  if (!exp.cancel) {
    var first = (out.card.match(/data-cell="([^"]+)"/) || [])[1];
    if (!first) errors.push("no tappable court cell");
    var c = {}; c[first] = true;
    var cut = out.window.renderCard(out.data, "time", c), cutCourt = out.window.renderCard(out.data, "court", c);
    [cut, cutCourt].forEach(function (html) {
      var tds = all(/<td data-cell="([^"]+)"[^>]*class="cancelled"[^>]*>(.*?)<\/td>/, html);
      if (tds.length !== 1 || tds[0][1] !== first || !/<svg class="cross"/.test(tds[0][2]) || solid(tds[0][2])) {
        errors.push("expected exactly " + first + " cancelled, empty, with a red X");
      }
      if (!/class="mini"/.test(html)) errors.push("legend has no cancelled swatch");
    });
    var before = out.window.buildGrid(out.data), after = out.window.buildGrid(out.data, c);
    function placed(g, j) { return g.cells.reduce(function (n, row) { return n + (row[j] || 0); }, g.overflow[j]); }
    before.hours.forEach(function (h, j) {
      if (placed(before, j) !== placed(after, j)) errors.push("cancelling " + first + " lost players at " + h + ":00");
    });
    if (/class="mini"/.test(out.card + out.courtCard)) errors.push("cancelled swatch shown with nothing cancelled");
  }
  // Rained out: a badge, the same numbers, and no tappable cell.
  var wet = out.window.renderCard(out.data, "time", exp.cancel, true);
  var wetCourt = out.window.renderCard(out.data, "court", exp.cancel, true);
  if (!/class="rainout"/.test(wet) || !/class="rainout"/.test(wetCourt)) errors.push("rain: no badge");
  if (/class="rainout"/.test(out.card + out.courtCard)) errors.push("rain badge shown without rain");
  if (JSON.stringify(readCard(wet)) !== JSON.stringify(got)) errors.push("rain changed the time view numbers");
  if (JSON.stringify(readCourtCard(wetCourt)) !== JSON.stringify(courtGot)) errors.push("rain changed the court view numbers");
  if (/data-cell/.test(wet + wetCourt)) errors.push("rain: court cell still tappable");
  // Confetti exactly when demand fills every seat (the gauge's title is "demand/seats"), never rained out.
  [out.card, out.courtCard].forEach(function (html) {
    var ds = (html.match(/class="gauge[^"]*"[^>]*title="(\d+)\/(\d+)"/) || []).slice(1).map(Number);
    var full = ds.length === 2 && ds[1] > 0 && ds[0] === ds[1];
    if (/class="confetti"/.test(html) !== full) errors.push(full ? "full card without confetti" : "confetti on a card that isn't full");
    if (/class="gauge[^"]* full"/.test(html) !== full) errors.push("gauge full class doesn't match");
  });
  if (/class="confetti"/.test(wet + wetCourt)) errors.push("confetti on a rained-out card");

  // Forecast: one temperature + icon line per hour label in both views, and the same numbers. None without a forecast.
  var wx = {};
  for (var h = 0; h < 24; h++) wx[h] = { code: [1, 2, 3, 5, 8][h % 5], temp: 30 };
  var sunny = out.window.renderCard(out.data, "time", exp.cancel, false, wx);
  var sunnyCourt = out.window.renderCard(out.data, "court", exp.cancel, false, wx);
  var line = '\\d\\d:00<span class="wx-line"><span class="wx-temp">30°</span><svg class="wx"';
  var labelled = new RegExp("<th>" + line, "g"), rowLabelled = new RegExp('<th scope="row">' + line, "g");
  if ((noTap(sunny).match(labelled) || []).length !== exp.hours.length) errors.push("forecast: time view hours without an icon");
  if ((noTap(sunnyCourt).match(rowLabelled) || []).length !== exp.hours.length) errors.push("forecast: court view hours without an icon");
  if (JSON.stringify(readCard(sunny)) !== JSON.stringify(got)) errors.push("forecast changed the time view numbers");
  if (JSON.stringify(readCourtCard(sunnyCourt)) !== JSON.stringify(courtGot)) errors.push("forecast changed the court view numbers");
  if (/class="wx/.test(out.card + out.courtCard)) errors.push("forecast shown without a forecast");
  if (/data-wx/.test(out.card + out.courtCard)) errors.push("hour labels tappable without a forecast");
  [sunny, sunnyCourt].forEach(function (html) {
    if ((html.match(/<th[^>]* data-wx="\d+"[^>]*aria-pressed="true"/g) || []).length !== exp.hours.length) errors.push("forecast: not every hour label is tappable");
  });
  // Hidden: plain hour labels that can still be tapped, and the same numbers.
  var hid = out.window.renderCard(out.data, "time", exp.cancel, false, wx, true);
  var hidCourt = out.window.renderCard(out.data, "court", exp.cancel, false, wx, true);
  if (/wx-line/.test(hid + hidCourt)) errors.push("forecast hidden but still shown");
  if (((hid + hidCourt).match(/<th[^>]* data-wx="\d+"[^>]*aria-pressed="false"/g) || []).length !== 2 * exp.hours.length) errors.push("hidden forecast: hour labels not tappable");
  if (JSON.stringify(readCard(hid)) !== JSON.stringify(got)) errors.push("hiding the forecast changed the time view numbers");
  if (JSON.stringify(readCourtCard(hidCourt)) !== JSON.stringify(courtGot)) errors.push("hiding the forecast changed the court view numbers");
  var noTemp = out.window.renderCard(out.data, "time", exp.cancel, false, Object.keys(wx).reduce(function (o, k) { o[k] = { code: 3 }; return o; }, {}));
  if (/wx-temp/.test(noTemp) || (noTemp.match(/<svg class="wx"/g) || []).length !== exp.hours.length) errors.push("forecast without a temperature: expected the icon alone");

  if (/class="off"[^>]*data-cell|data-cell[^>]*class="off"/.test(out.card + out.courtCard)) errors.push("unbooked cell is tappable");

  if (errors.length) {
    failed++;
    console.log("FAIL " + name + "\n       " + errors.join("\n       "));
  } else {
    console.log("ok   " + name);
  }
});

console.log(failed ? "\n" + failed + " of " + names.length + " failed" : "\nall " + names.length + " passed");
process.exit(failed ? 1 : 0);
