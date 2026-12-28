(function () {
  "use strict";

  // A time range: "17.00-20.00", "17:00-20:00", hours only "18-20", mixed "18-20.00",
  // or with ถึง ("to") in place of the dash, "18 ถึง 20". A "*" marker may follow the start, "18.00*-20.00".
  var RANGE = "(\\d{1,2})(?:[.:](?:(\\d{2})|(?=[-–])))?\\s*\\*?\\s*(?:[-–]|ถึง)\\s*(\\d{1,2})(?:[.:](\\d{2}))?(?!\\d)";
  var PLAYER_RE = /^(\d+)[.)]?\s*(.*)$/;
  var COURT_RE = /^(?:คอร์ท|คอร์ด|คนร์ท|สนาม|court)\s*(\d+)(.*)$/i;
  var TIME_ONLY_RE = new RegExp("^" + RANGE);
  var DIVIDER_RE = /^[—–\-_=~\s]+$/;
  // A slot crossed out with dashes/slashes (e.g. "1 ———-/-") is a cancellation: an open slot.
  var CANCELLED_RE = /^[—–\-_=~\/\\.\s]*$/;
  // Skipped lines: the "members full" marker (e.g. —สมาชิกเต็ม—) and comments starting with **.
  var SKIP_RE = /สมาชิกเต็ม|^\*\*/;
  // The note starts at its "member sign-up" title; anything pasted above it is ignored.
  var START_RE = /^ลงชื่อสมาชิกเล่น/;
  // A line with สำรอง ("reserve") and a time range is a reserve seat, however it starts ("**สำรอง 18-19").
  var RESERVE_RE = /สำรอง/;
  var DAY_RE = /วัน(จันทร์|อังคาร|พุธ|พฤหัสบดี|พฤหัส|ศุกร์|เสาร์|อาทิตย์)/;

  // The reserve list is pasted in its own box; it is read as more lines after the main note.
  // This line goes between them, so parseNote knows everyone after it is reserve.
  var RESERVE_BREAK = "\f";
  function combineNotes(main, reserve) {
    return reserve && reserve.trim() ? main + "\n" + RESERVE_BREAK + "\n" + reserve : main;
  }

  function hm(h, m) { return { h: +h, m: +(m || 0) }; }
  function toMin(t) { return t.h * 60 + t.m; }
  function fmt(t) { return String(t.h).padStart(2, "0") + ":" + String(t.m).padStart(2, "0"); }

  // Every valid range in a string, e.g. "17.00-18.00,19.00-20.00 เพิ่มเวลา" gives two.
  // A range written after สำรอง ("19.00-20.00 สำรอง 18.00-19.00") is marked reserve.
  function ranges(str) {
    var out = [], re = new RegExp(RANGE, "g"), m;
    while ((m = re.exec(str))) {
      var r = { start: hm(m[1], m[2]), end: hm(m[3], m[4]), index: m.index, reserve: RESERVE_RE.test(str.slice(0, m.index)) };
      if (r.end.h <= 24 && r.start.m < 60 && r.end.m < 60 && toMin(r.start) < toMin(r.end)) out.push(r);
    }
    return out;
  }

  function parseNote(text) {
    var data = { title: "", day: "", players: [], openSlots: [], courts: [], unknown: [] };
    // The court or named player on the previous line; a bare time-range line adds to it.
    // inReserve: reading the reserve box, where every hour is a reserve hour.
    var lastCourt = null, lastPlayer = null, inReserve = false;
    function addCourt(rs) {
      rs.forEach(function (r) { data.courts.push({ court: lastCourt, start: r.start, end: r.end }); });
    }
    var lines = text.split(/\r?\n/);
    var start = lines.findIndex(function (l) { return START_RE.test(l.trim()); });
    if (start > 0) lines = lines.slice(start);
    // "<slot> <name> <range>[,<range>...] <free text>". The name ends where the first range starts.
    function addPlayer(slotNo, rest) {
      var rs = ranges(rest);
      var name = (rs.length ? rest.slice(0, rs[0].index) : rest).trim();
      if (CANCELLED_RE.test(name)) name = "";
      var slot = { slot: slotNo, name: name, ranges: rs, reserve: inReserve || RESERVE_RE.test(rest) };
      if (inReserve) rs.forEach(function (r) { r.reserve = true; });
      (name ? data.players : data.openSlots).push(slot);
      lastPlayer = name ? slot : null;
      lastCourt = null;
    }
    lines.forEach(function (raw) {
      if (raw === RESERVE_BREAK) { inReserve = true; return; }
      var line = raw.trim();
      if (!line || DIVIDER_RE.test(line)) return;
      if (RESERVE_RE.test(line) && ranges(line).length && !PLAYER_RE.test(line))
        return addPlayer(null, line.replace(/^[^\dก-๙A-Za-z]+/, ""));
      if (SKIP_RE.test(line)) return;

      var c = line.match(COURT_RE);
      if (c) {
        lastCourt = +c[1];
        lastPlayer = null;
        addCourt(ranges(c[2]));
        return;
      }
      // A bare time range continues the line above: another booking for that court,
      // or another range for that player (e.g. 17.00-18.00 then 19.00-20.00 on the next line).
      if (TIME_ONLY_RE.test(line)) {
        var more = ranges(line);
        if (lastPlayer) {
          if (lastPlayer.reserve || inReserve) more.forEach(function (r) { r.reserve = true; });
          lastPlayer.ranges = lastPlayer.ranges.concat(more);
        } else if (lastCourt !== null) addCourt(more);
        else data.unknown.push(line);
        return;
      }
      var p = line.match(PLAYER_RE);
      if (p) return addPlayer(+p[1], p[2]);
      // Members sometimes leave out the running number ("Kim 18.00-19.00"). Any other line with
      // a time range is a player, unless it's a title line (sign-up header or a day name).
      if (ranges(line).length && !START_RE.test(line) && !DAY_RE.test(line)) return addPlayer(null, line);
      if (!data.title) {
        data.title = line;
        var d = line.match(DAY_RE);
        if (d) data.day = d[0];
        return;
      }
      data.unknown.push(line);
    });
    data.courts.sort(function (a, b) { return a.court - b.court; });
    return data;
  }

  var CAPACITY = 6;
  var RESERVE_CAPACITY = 4;

  function overlaps(r, h) {
    return toMin(r.start) < (h + 1) * 60 && toMin(r.end) > h * 60;
  }
  function anyOverlap(rs, h) {
    return rs.some(function (r) { return overlaps(r, h); });
  }

  // Shade step for a player's circles: hours booked, rounded up, 1 to 4+.
  // Only booked hours count, never reserve hours; a player with no booked hours gets step 1.
  // สำรอง with no range after it ("18.00-20.00 สำรอง") makes the ranges before it reserve.
  // A player with no time plays every hour of the grid.
  var MAX_LEVEL = 4;
  function playerLevel(p, nHours) {
    var booked = p.ranges.filter(function (r) { return !r.reserve; });
    if (p.reserve && booked.length === p.ranges.length) return 1;
    var mins = booked.reduce(function (s, r) { return s + toMin(r.end) - toMin(r.start); }, 0);
    var h = p.ranges.length ? Math.ceil(mins / 60) : nHours;
    return Math.max(1, Math.min(MAX_LEVEL, h));
  }

  // Hourly columns from the earliest to the latest court time, no gaps.
  // One row per court number, even when it is booked in several ranges.
  // Players present in each hour fill the courts booked that hour, in court order.
  // A cancelled court cell (cancelled["court@hour"]) takes nobody, so its players move on
  // to the next booked court and then to สำรอง.
  function buildGrid(data, cancelled) {
    cancelled = cancelled || {};
    var bookings = data.courts;
    if (!bookings.length) return null;
    var lo = Math.min.apply(null, bookings.map(function (c) { return Math.floor(toMin(c.start) / 60); }));
    var hi = Math.max.apply(null, bookings.map(function (c) { return Math.ceil(toMin(c.end) / 60); }));
    var hours = [];
    for (var h = lo; h < hi; h++) hours.push(h);

    // bookings are sorted by court number, so rows come out sorted too.
    var courts = [];
    bookings.forEach(function (b) {
      var row = courts[courts.length - 1];
      if (!row || row.court !== b.court) courts.push(row = { court: b.court, ranges: [] });
      row.ranges.push(b);
    });

    // levels[i][j] lists the shade step of each player seated in that cell. Each hour's
    // seated players are sorted most hours first across all courts, then dealt out in
    // court order, so the darkest circles lead the hour rather than each cell.
    var cells = courts.map(function () { return []; });
    var levels = courts.map(function () { return []; });
    var overflow = hours.map(function (h) {
      var here = data.players.filter(function (p) { return !p.ranges.length || anyOverlap(p.ranges, h); });
      var open = courts.filter(function (c) { return anyOverlap(c.ranges, h) && !cancelled[c.court + "@" + h]; });
      var hourLevels = here.slice(0, open.length * CAPACITY)
        .map(function (p) { return playerLevel(p, hours.length); })
        .sort(function (a, b) { return b - a; });
      var k = 0;
      courts.forEach(function (c, i) {
        if (!anyOverlap(c.ranges, h)) { cells[i].push(null); levels[i].push(null); return; }
        if (cancelled[c.court + "@" + h]) { cells[i].push(0); levels[i].push([]); return; }
        var filled = Math.min(CAPACITY, hourLevels.length - k);
        cells[i].push(filled);
        levels[i].push(hourLevels.slice(k, k + filled));
        k += filled;
      });
      return here.length - k;
    });
    return { hours: hours, courts: courts, cells: cells, levels: levels, overflow: overflow };
  }

  function esc(s) {
    return s.replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  // kind "reserve" draws the สำรอง cell: 4 red-tone circles in a 2×2 block instead of 6 in 3×2.
  // levels (court cells only) adds a shade class h1–h4 to each filled circle: darker for more hours.
  function spotsSvg(filled, kind, levels) {
    var total = kind === "reserve" ? RESERVE_CAPACITY : CAPACITY;
    var cols = total / 2, x0 = (68 - (cols - 1) * 22) / 2, out = "";
    for (var i = 0; i < total; i++) {
      var x = x0 + (i % cols) * 22, y = 12 + Math.floor(i / cols) * 22;
      out += '<circle class="spot ' + (i < filled ? "filled" + (levels ? " h" + levels[i] : "") : "open") + '" cx="' + x + '" cy="' + y + '" r="8"/>';
    }
    return '<svg class="spots' + (kind ? " " + kind : "") + '" viewBox="0 0 68 46" role="img" aria-label="' + filled + "/" + total + '">' + out + "</svg>";
  }

  function dot(kind, reserve) {
    return '<svg class="dot' + (reserve ? " reserve" : "") + '" viewBox="0 0 20 20" aria-hidden="true"><circle class="spot ' + kind + '" cx="10" cy="10" r="7"/></svg>';
  }

  // A red X drawn over a cancelled court cell.
  function crossSvg(cls) {
    return '<svg class="' + (cls || "cross") + '" viewBox="0 0 68 46" aria-hidden="true">' +
      '<line x1="12" y1="6" x2="56" y2="40"/><line x1="56" y1="6" x2="12" y2="40"/></svg>';
  }

  // A cloud and three rain drops on a 24×24 grid, shared by the rain-out badge and the forecast icons.
  var CLOUD = '<path class="cloud" d="M7 15a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17 7.5a3.75 3.75 0 0 1 0 7.5z"/>';
  var DROPS = '<line class="drop" x1="8" y1="18" x2="7" y2="21"/><line class="drop" x1="12" y1="18" x2="11" y2="21"/>' +
    '<line class="drop" x1="16" y1="18" x2="15" y2="21"/>';

  // A rain cloud for the rained-out badge.
  function rainSvg() {
    return '<svg class="rain-icon" viewBox="0 0 24 24" aria-hidden="true">' + CLOUD + DROPS + "</svg>";
  }

  // A booked cell can be tapped to mark it cancelled (keyed "court@hour"); unbooked cells can't,
  // and neither can any cell when the whole day is rained out (locked).
  function spotsCell(f, court, hour, cancelled, locked, levels) {
    if (f === null) return '<td class="off">–</td>';
    var key = court + "@" + hour, off = !!cancelled[key];
    return "<td" + (locked ? "" : ' data-cell="' + key + '" tabindex="0" title="แตะเพื่อยกเลิก/คืนคอร์ท"') +
      (off ? ' class="cancelled" aria-label="ยกเลิก"' : "") + ">" +
      spotsSvg(f, "", levels) + (off ? crossSvg() : "") + "</td>";
  }
  // A สำรอง cell: 4 red-tone circles, one filled per reserve player, then +N beside them for the rest.
  // With nobody in reserve the cell is only tinted (none).
  function overCell(n) {
    return '<td class="over-cell' + (n > RESERVE_CAPACITY ? " has-more" : n ? "" : " none") + '">' + spotsSvg(Math.min(RESERVE_CAPACITY, n), "reserve") +
      (n > RESERVE_CAPACITY ? '<span class="more">+' + (n - RESERVE_CAPACITY) + "</span>" : "") + "</td>";
  }

  // When the card was rendered, e.g. "27 กันยายน 2569 เวลา 18:05 น." (Buddhist year).
  function thaiNow() {
    return new Date().toLocaleString("th-TH", {
      day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"
    }) + " น.";
  }

  // A forecast line under an hour label: temperature, then a small icon. w is {code, temp}: TMD's
  // cond (1 clear, 2 partly cloudy, 3 mostly cloudy, 4 overcast, 5–7 light/moderate/heavy rain,
  // 8 thunderstorm, 9–12 very cold/cold/cool/very hot, all clear skies) and °C; h picks a moon over
  // the sun after dark. No forecast, no line.
  function wxSvg(w, h) {
    if (!w || w.code == null) return "";
    var c = w.code, night = h >= 18 || h < 6, kind, body;
    var sky = night ? '<path class="sun" d="M14 3a8 8 0 1 0 7 11.5A6.5 6.5 0 0 1 14 3z"/>' :
      '<circle class="sun" cx="12" cy="12" r="4.5"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) {
        var r = a * Math.PI / 180, x = Math.cos(r), y = Math.sin(r);
        return '<line class="ray" x1="' + (12 + 7 * x).toFixed(1) + '" y1="' + (12 + 7 * y).toFixed(1) +
          '" x2="' + (12 + 9.5 * x).toFixed(1) + '" y2="' + (12 + 9.5 * y).toFixed(1) + '"/>';
      }).join("");
    if (c === 1 || c >= 9) { kind = "ท้องฟ้าแจ่มใส"; body = sky; }
    else if (c === 2) {
      kind = "มีเมฆบางส่วน";
      body = '<g transform="translate(-1.5 -1.5) scale(.7)">' + sky + '</g><g transform="translate(3 7) scale(.85)">' + CLOUD + "</g>";
    }
    else if (c === 8) { kind = "พายุฝนฟ้าคะนอง"; body = CLOUD + '<path class="bolt" d="M13 15l-2.5 4h3l-2 4"/>'; }
    else if (c >= 5 && c <= 7) { kind = "ฝนตก"; body = CLOUD + DROPS; }
    else { kind = "เมฆมาก"; body = '<g transform="translate(0 3)">' + CLOUD + "</g>"; }
    var hasTemp = w.temp != null, tip = kind + (hasTemp ? " · " + w.temp + "°C" : "");
    return '<span class="wx-line">' + (hasTemp ? '<span class="wx-temp">' + w.temp + "°</span>" : "") +
      '<svg class="wx" viewBox="0 0 24 24" role="img" aria-label="' + tip + '"><title>' + tip + "</title>" + body + "</svg></span>";
  }

  // Explorer-style icon switch. Each icon is a 3×3 mini card: green court cells, with the red
  // สำรอง line where that view puts it (last column in Court view, last row in Time view).
  function viewIcon(v) {
    var out = "";
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 3; col++) {
        var reserve = v === "court" ? col === 2 : row === 2;
        out += '<rect class="' + (reserve ? "r" : "c") + '" x="' + (1 + col * 5) + '" y="' + (1 + row * 5) +
          '" width="4" height="4" rx="1"/>';
      }
    }
    return '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">' + out + "</svg>";
  }
  function viewSwitch(view) {
    return '<div class="views" role="group" aria-label="View">' +
      [["court", "Court view"], ["time", "Time view"]].map(function (v) {
        return '<button type="button" data-view="' + v[0] + '" aria-pressed="' + (v[0] === view) +
          '" title="' + v[1] + '" aria-label="' + v[1] + '">' + viewIcon(v[0]) + "</button>";
      }).join("") + "</div>";
  }

  // view "time": one column per hour, one row per court, สำรอง as the last row.
  // view "court": the same grid turned sideways, one column per court, one row per hour.
  // cancelled marks court cells as cancelled, e.g. {"3@19": true}: drawn grey under a red X,
  // and their players move to the other courts booked that hour, then to สำรอง.
  // rain marks the whole day called off: a งดเล่น ฝนตก badge over a dimmed grid that can't be tapped.
  // wx is the forecast per hour, {18: {code, temp}}: a temperature + icon line under each hour label.
  // With a forecast, the hour labels can be tapped to hide/show it; hideWx hides it.
  function renderCard(data, view, cancelled, rain, wx, hideWx) {
    cancelled = cancelled || {};
    var g = buildGrid(data, cancelled);
    var head = '<div class="card-head"><div class="ball" aria-hidden="true"></div><div>' +
      '<p class="day">' + esc(data.day ? "สมาชิก" + data.day : data.title || "ตารางเล่นเทนนิส") + "</p>" +
      '<p class="title">' + thaiNow() + "</p>" +
      "</div>" + (g ? viewSwitch(view) : "") + "</div>";
    if (!g) return head + '<p class="empty">ยังไม่มีคอร์ท</p>';

    wx = wx || {};
    var hasWx = g.hours.some(function (h) { return wx[h] && wx[h].code != null; });
    function hourTh(j, row) {
      var h = g.hours[j];
      return "<th" + (row ? ' scope="row"' : "") +
        (hasWx ? ' data-wx="' + h + '" tabindex="0" role="button" aria-pressed="' + !hideWx +
          '" title="แตะเพื่อซ่อน/แสดงพยากรณ์อากาศ"' : "") + ">" +
        fmt({ h: h, m: 0 }) + (hideWx ? "" : wxSvg(wx[h], h)) + "</th>";
    }
    var courtLabels = g.courts.map(function (c) { return "คอร์ท " + c.court; });
    var th, rows;
    if (view === "court") {
      th = courtLabels.concat(["สำรอง"]).map(function (l) { return "<th>" + l + "</th>"; }).join("");
      rows = g.hours.map(function (h, j) {
        return "<tr>" + hourTh(j, true) +
          g.cells.map(function (row, i) { return spotsCell(row[j], g.courts[i].court, g.hours[j], cancelled, rain, g.levels[i][j]); }).join("") +
          overCell(g.overflow[j]) +
          "</tr>";
      }).join("");
    } else {
      th = g.hours.map(function (h, j) { return hourTh(j); }).join("");
      rows = courtLabels.map(function (l, i) {
        return '<tr><th scope="row">' + l + "</th>" + g.cells[i].map(function (f, j) {
          return spotsCell(f, g.courts[i].court, g.hours[j], cancelled, rain, g.levels[i][j]);
        }).join("") + "</tr>";
      }).join("") +
        '<tr><th scope="row">สำรอง</th>' + g.overflow.map(overCell).join("") + "</tr>";
    }

    var anyCancelled = g.courts.some(function (c, i) {
      return g.hours.some(function (h, j) { return g.cells[i][j] !== null && cancelled[c.court + "@" + h]; });
    });
    // Capacity gauge, in seat-hours: seats are booked, non-cancelled court cells × 6; demand is
    // everyone seated plus สำรอง, summed over the hours. Red past 100%.
    // The bar stacks seated seat-hours by shade step, most hours first (same colours as the
    // circles), then สำรอง in red, scaled to whichever is bigger of seats and demand.
    var n = data.players.length, seats = 0, demand = 0, byLevel = [0, 0, 0, 0, 0], reserve = 0;
    g.courts.forEach(function (c, i) {
      g.hours.forEach(function (h, j) {
        var f = g.cells[i][j];
        if (f === null) return;
        if (!cancelled[c.court + "@" + h]) seats += CAPACITY;
        demand += f;
        g.levels[i][j].forEach(function (l) { byLevel[l]++; });
      });
    });
    g.overflow.forEach(function (o) { demand += o; reserve += o; });
    var pct = seats ? Math.round(demand / seats * 100) : 0, over = seats ? pct > 100 : demand > 0;
    // Every seat filled exactly: confetti, unless the day is rained out.
    var full = seats > 0 && demand === seats && !rain;
    var scale = Math.max(seats, demand) || 1;
    function seg(cls, count) {
      return count ? '<span class="' + cls + '" style="width:' + (count / scale * 100).toFixed(2) + '%"></span>' : "";
    }
    var segs = "";
    for (var l = MAX_LEVEL; l >= 1; l--) segs += seg("h" + l, byLevel[l]);
    segs += seg("res", reserve);
    var gauge = '<span class="gauge' + (over ? " over" : "") + (full ? " full" : "") + '" role="meter" aria-valuemin="0" aria-valuemax="100"' +
      ' aria-valuenow="' + pct + '" aria-label="ความจุ ' + demand + "/" + seats + '" title="' + demand + "/" + seats + '">' +
      '<span class="gauge-bar">' + segs + "</span><b>" +
      (seats ? pct + "%" : "–") + "</b></span>";
    return (full ? confettiHtml() : "") + head +
      '<p class="summary"><span class="count"><b>' + n + "</b> คน · <b>" + g.courts.length + "</b> คอร์ท</span>" + gauge + "</p>" +
      '<div class="grid-area' + (rain ? " rained" : "") + '"><div class="grid-wrap"><table class="grid"><thead><tr><th></th>' + th + "</tr></thead>" +
      "<tbody>" + rows + "</tbody></table></div>" +
      // Over the grid, outside the scrolling wrapper so it stays centred on what is visible.
      (rain ? '<div class="rainout"><div class="rain-badge">' + rainSvg() + "งดเล่น ฝนตก</div></div>" : "") +
      "</div>" +
      '<p class="legend">' + dot("filled") + " จองแล้ว " + dot("open") + " ว่าง " + dot("filled", true) + " สำรอง" +
      (anyCancelled ? '<span class="dot cancelled">' + crossSvg("mini") + "</span> ยกเลิก" : "") + "</p>";
  }

  // Paper confetti for a card at exactly 100%: two poppers at the sides shoot pieces that settle
  // across the header band, above the grid. A fixed seed keeps re-renders and the Share image
  // the same. Each piece rests at --x (% of the card) / --y (px); --r is its final spin and --d
  // its delay. It only animates while the card has .confetti-play (see update()).
  var CONFETTI_COLORS = ["--ball-1", "--ball-2", "--ball-3", "--accent", "--reserve-ball", "--confetti-gold", "--confetti-blue"];
  var CONFETTI_SHAPES = ["", " s", " q"];
  function confettiHtml() {
    var seed = 7, out = "";
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    for (var i = 0; i < 36; i++) {
      var left = i % 2 === 0, x = left ? 2 + rnd() * 50 : 48 + rnd() * 50;
      out += '<i class="' + (left ? "l" : "r") + CONFETTI_SHAPES[i % 3] + '" style="--x:' + x.toFixed(1) +
        "%;--y:" + Math.round(4 + rnd() * 92) + "px;--r:" + Math.round(rnd() * 720 - 360) + "deg;--d:" +
        Math.round(rnd() * 250) + "ms;--c:var(" + CONFETTI_COLORS[Math.floor(rnd() * CONFETTI_COLORS.length)] + ')"></i>';
    }
    return '<div class="confetti" aria-hidden="true">' + out + "</div>";
  }

  function renderUnknown(lines) {
    if (!lines.length) return "";
    return "อ่านไม่ออก " + lines.length + " บรรทัด:<ul>" +
      lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul>";
  }

  var note = document.getElementById("note");
  var reserve = document.getElementById("reserve");
  var card = document.getElementById("card");
  var unknown = document.getElementById("unknown");
  var save = document.getElementById("save");
  var clear = document.getElementById("clear");
  var clearNote = document.getElementById("clear-note");
  var clearReserve = document.getElementById("clear-reserve");
  var rainBtn = document.getElementById("rain");
  var view = "court";
  var cancelled = {};
  var rain = false;
  var showWx = true;
  var timer;
  var wasFull = false, confettiTimer;
  try { if (localStorage.getItem("pa-view") === "time") view = "time"; } catch (e) {}
  try { showWx = localStorage.getItem("pa-wx") !== "0"; } catch (e) {}

  // Hourly forecast for the courts at Wachirabenchathat Park, from the Thai Meteorological
  // Department's NWP API through our PHP proxy (server/tmd.php, which holds the token). It covers
  // today through today+2. Keyed "2026-11-05T18" in Bangkok time. If the fetch fails, the card
  // just has no icons.
  var WX_URL = "https://diewland.com/apis/tmd/";
  var forecast = {}, forecastAt = 0;
  function loadWeather() {
    if (typeof fetch !== "function" || Date.now() - forecastAt < 3600e3) return;
    forecastAt = Date.now();
    fetch(WX_URL).then(function (r) { return r.json(); }).then(function (j) {
      var f = {};
      j.time.forEach(function (t, i) {
        f[t] = { code: j.cond[i], temp: j.temp[i] == null ? null : Math.round(j.temp[i]) };
      });
      forecast = f;
      update();
    }).catch(function () { forecastAt = 0; });
  }
  // The day the note is for: today if its day name is today (or it has none), otherwise the
  // next date with that day name. In Bangkok time, "2026-11-05".
  var WEEKDAY = { "อาทิตย์": 0, "จันทร์": 1, "อังคาร": 2, "พุธ": 3, "พฤหัส": 4, "พฤหัสบดี": 4, "ศุกร์": 5, "เสาร์": 6 };
  function playDate(day) {
    var d = new Date(Date.now() + 7 * 3600e3), want = WEEKDAY[(day || "").replace(/^วัน/, "")];
    if (want != null) d.setUTCDate(d.getUTCDate() + (want - d.getUTCDay() + 7) % 7);
    return d.toISOString().slice(0, 10);
  }
  function hourlyWx(data) {
    var date = playDate(data.day), wx = {};
    for (var h = 0; h < 24; h++) {
      var w = forecast[date + "T" + String(h).padStart(2, "0")];
      if (w) wx[h] = w;
    }
    return wx;
  }

  function update() {
    var data = parseNote(combineNotes(note.value, reserve.value));
    var html = renderCard(data, view, cancelled, rain, hourlyWx(data), !showWx);
    card.innerHTML = html;
    // Play the confetti burst only when the card turns full, not on every re-render while full.
    var full = html.indexOf('class="confetti"') >= 0;
    if (full && !wasFull) {
      card.classList.add("confetti-play");
      clearTimeout(confettiTimer);
      confettiTimer = setTimeout(function () { card.classList.remove("confetti-play"); }, 2000);
    }
    wasFull = full;
    save.disabled = !data.courts.length;
    rainBtn.disabled = !data.courts.length;
    clear.disabled = !note.value && !reserve.value;
    showClearX();
    unknown.innerHTML = renderUnknown(data.unknown);
  }

  card.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest("[data-view]");
    if (!btn || btn.getAttribute("data-view") === view) return;
    view = btn.getAttribute("data-view");
    try { localStorage.setItem("pa-view", view); } catch (e) {}
    update();
    card.querySelector('[data-view="' + view + '"]').focus();
  });

  function setRain(on) {
    rain = on;
    rainBtn.setAttribute("aria-pressed", String(on));
  }
  rainBtn.addEventListener("click", function () {
    setRain(!rain);
    update();
  });

  // Empty the given boxes and focus the first. Emptying the note also drops cancelled cells and
  // the rain-out, which belonged to it; the courts come from the note, so emptying only the
  // reserve list keeps them as they are.
  function empty(boxes) {
    clearTimeout(timer);
    boxes.forEach(function (b) { b.value = ""; });
    if (boxes.indexOf(note) >= 0) { cancelled = {}; setRain(false); }
    update();
    boxes[0].focus();
  }
  clear.addEventListener("click", function () { empty([note, reserve]); });
  clearNote.addEventListener("click", function () { empty([note]); });
  clearReserve.addEventListener("click", function () { empty([reserve]); });

  // The × in each box's corner clears that box only, and shows only while it has text.
  function showClearX() {
    clearNote.hidden = !note.value;
    clearReserve.hidden = !reserve.value;
  }

  // The element matching sel that a click, or Enter/Space, landed on; null for anything else.
  function activated(e, sel) {
    var el = e.target.closest && e.target.closest(sel);
    if (!el) return null;
    if (e.type === "keydown") {
      if (e.key !== "Enter" && e.key !== " ") return null;
      e.preventDefault();
    }
    return el;
  }

  // Tap (or Enter/Space on) a booked court cell to toggle it cancelled.
  function toggleCell(e) {
    var td = activated(e, "td[data-cell]");
    if (!td) return;
    var key = td.getAttribute("data-cell");
    if (cancelled[key]) delete cancelled[key];
    else cancelled[key] = true;
    update();
    var again = card.querySelector('td[data-cell="' + key + '"]');
    if (again && e.type === "keydown") again.focus();
  }
  card.addEventListener("click", toggleCell);
  card.addEventListener("keydown", toggleCell);

  // Tap (or Enter/Space on) any hour label to hide/show the forecast under every hour.
  function toggleWx(e) {
    var th = activated(e, "th[data-wx]");
    if (!th) return;
    var hour = th.getAttribute("data-wx");
    showWx = !showWx;
    try { localStorage.setItem("pa-wx", showWx ? "1" : "0"); } catch (err) {}
    update();
    loadWeather(); // a card left open never changes visibility; refresh here too (1-hour gate)
    var again = card.querySelector('th[data-wx="' + hour + '"]');
    if (again && e.type === "keydown") again.focus();
  }
  card.addEventListener("click", toggleWx);
  card.addEventListener("keydown", toggleWx);

  function pngName() {
    var d = new Date();
    function p(n) { return String(n).padStart(2, "0"); }
    return "court-card-" + d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) +
      "-" + p(d.getHours()) + p(d.getMinutes()) + ".png";
  }

  // Phones get the share sheet (straight to chat); desktops download the file.
  // If the browser refuses to share (e.g. the click is too long ago), download instead.
  function deliver(blob) {
    var file = new File([blob], pngName(), { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file] }).catch(function (e) {
        if (e.name === "AbortError") return;
        if (e.name === "NotAllowedError") return download(file);
        throw e;
      });
    }
    download(file);
  }

  function download(file) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // html-to-image drops CSS paint on SVG shapes, so inline the computed values while capturing.
  var PAINT = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity"];
  function inlinePaint(on) {
    [].forEach.call(card.querySelectorAll("circle, line, path"), function (c) {
      var cs = on && getComputedStyle(c);
      PAINT.forEach(function (k) {
        if (on) c.style.setProperty(k, cs.getPropertyValue(k));
        else c.style.removeProperty(k);
      });
    });
  }

  save.addEventListener("click", function () {
    var label = save.textContent;
    save.disabled = true;
    save.textContent = "กำลังสร้าง…";
    function done(err) {
      card.classList.remove("capture");
      inlinePaint(false);
      save.textContent = label;
      save.disabled = false;
      if (err) { console.error(err); alert("บันทึกรูปไม่สำเร็จ"); }
    }
    if (!window.htmlToImage) return done(new Error("html-to-image not loaded"));
    card.classList.add("capture");
    inlinePaint(true);
    document.fonts.ready
      .then(function () { return htmlToImage.toBlob(card, { pixelRatio: 2 }); })
      .then(function (blob) { card.classList.remove("capture"); inlinePaint(false); return deliver(blob); })
      .then(function () { done(); }, done);
  });
  function scheduleUpdate() {
    showClearX();
    clearTimeout(timer);
    timer = setTimeout(update, 250);
  }
  note.addEventListener("input", scheduleUpdate);
  reserve.addEventListener("input", scheduleUpdate);
  // Browsers can put the note back (tab restore, back/forward) without an input event.
  window.addEventListener("pageshow", update);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { update(); loadWeather(); }
  });
  update();
  loadWeather();

  window.combineNotes = combineNotes;
  window.parseNote = parseNote;
  window.buildGrid = buildGrid;
  window.renderCard = renderCard;
})();
