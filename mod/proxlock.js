// ProxLock 2.1. Reads only what Deadlock's own interface shows this player.
(function () {
  "use strict";
  var TAG = "[ProxLock] ", VERSION = "2.1";
  var SITE = "PROXLOCK_SITE_~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~".replace(/\s+$/, "");
  var ready = SITE.indexOf("PROXLOCK_SITE_") !== 0;
  var ctx = $.GetContextPanel(), hud = ctx, cache = {}, ui = {}, bridge = null;
  var set = { range: 10, muted: false, team: true, ghost: 50, auto: true, off: false, remind: true, fun: false, theme: "proxlock", x: -1, y: -1 }, dirty = false, loaded = false;
  var page = null, pageAt = 0, lastTitle = "", sentHash = "", sentAt = 0, startedAt = Date.now(), autoTried = false;
  var room = { key: "", at: 0, code: "", gone: 0 }, end = { at: 0, off: 0 }, leftKey = "", ack = "";
  // Same names and colors as the themes in docs/index.html.
  var THEMES = {
    proxlock: { name: "ProxLock", bg: "#101614ee", bar: "#ffffff0a", btn: "#3a4a44", line: "#33443d", text: "#ffffff", soft: "#b8c7c0", go: "#8ff0c0", enemy: "#ff9d7a", warn: "#ffd75e", bad: "#ff8a80" },
    midnight: { name: "Midnight", bg: "#0e1424ee", bar: "#ffffff0a", btn: "#2c3a5c", line: "#33436a", text: "#f2f5ff", soft: "#b4bfd9", go: "#8ab8ff", enemy: "#ff9aa8", warn: "#ffd98a", bad: "#ff8f8f" },
    brass: { name: "Brass", bg: "#1d150eee", bar: "#ffffff0a", btn: "#4d3a22", line: "#5a4529", text: "#fbf1dd", soft: "#cdbb9b", go: "#e9b95c", enemy: "#f08a6c", warn: "#ffe08a", bad: "#ff8a70" },
    contrast: { name: "High contrast", bg: "#000000ff", bar: "#222222ff", btn: "#333333", line: "#777777", text: "#ffffff", soft: "#e6e6e6", go: "#00ff9c", enemy: "#ffb000", warn: "#ffff00", bad: "#ff8080" },
    ocean: { name: "Ocean", bg: "#0a1519ee", bar: "#ffffff0a", btn: "#1f4450", line: "#2a5564", text: "#f1fbff", soft: "#aecbd4", go: "#5fd0ec", enemy: "#ff9d7a", warn: "#ffd75e", bad: "#ff8a80" },
    ember: { name: "Ember", bg: "#1a0c08ee", bar: "#ffffff0a", btn: "#55281b", line: "#653323", text: "#fff5f1", soft: "#dbbcb0", go: "#ff9a70", enemy: "#ffd166", warn: "#fff0a0", bad: "#ff8a9a" },
    amber: { name: "Amber", bg: "#181108ee", bar: "#ffffff0a", btn: "#513a1d", line: "#61482a", text: "#fff8ec", soft: "#d6c3a8", go: "#ffbe70", enemy: "#ff8577", warn: "#ffe98a", bad: "#ff8a80" },
    emerald: { name: "Emerald", bg: "#07150fee", bar: "#ffffff0a", btn: "#1c4a38", line: "#285a47", text: "#f0fff8", soft: "#aed0c2", go: "#4fe0a4", enemy: "#ff9d7a", warn: "#ffd75e", bad: "#ff8a80" },
    violet: { name: "Violet", bg: "#130c19ee", bar: "#ffffff0a", btn: "#42294f", line: "#533562", text: "#fbf5ff", soft: "#cbb8d6", go: "#d6a3f5", enemy: "#ffb070", warn: "#ffe08a", bad: "#ff8a9a" },
    crimson: { name: "Crimson", bg: "#180a0fee", bar: "#ffffff0a", btn: "#4f2330", line: "#612e3d", text: "#fff3f6", soft: "#d8b5bf", go: "#ff8fab", enemy: "#ffc46b", warn: "#ffe98a", bad: "#ff9a80" },
    bubblegum: { name: "Bubblegum", bg: "#180a16ee", bar: "#ffffff0a", btn: "#4f2248", line: "#612d58", text: "#fff3fd", soft: "#d8b5d0", go: "#f585e4", enemy: "#ffc46b", warn: "#ffe98a", bad: "#ff9a80" },
    ice: { name: "Ice", bg: "#0c1318ee", bar: "#ffffff0a", btn: "#2b4350", line: "#385364", text: "#f4fbff", soft: "#b9cad5", go: "#b3dcf7", enemy: "#ffab8f", warn: "#ffe08a", bad: "#ff8a80" }
  };
  // The hero themes of 2.0 and the colors that replaced them.
  var RENAMED = { abrams: "ocean", infernus: "ember", seven: "amber", geist: "emerald", vyper: "violet", mina: "crimson", billy: "bubblegum", paige: "ice" };
  function T() { return THEMES[set.theme] || THEMES.proxlock; }
  var settings = false, dev = false, win = null, shown = { key: "", at: 0 }, party = { room: "", met: {}, want: false, at: 0 }, rows = [], last = {}, remindAt = 0, joined = "", drag = null, details = false, errors = 0, lastLog = 0;

  function ok(p) { try { return !!p && (typeof p.IsValid !== "function" || p.IsValid()); } catch (e) { return false; } }
  function has(p, c) { try { return ok(p) && p.BHasClass(c); } catch (e) { return false; } }
  function byClass(p, c) { try { return ok(p) ? Array.prototype.slice.call(p.FindChildrenWithClassTraverse(c) || []) : []; } catch (e) { return []; } }
  function kids(p) { try { return Array.prototype.slice.call(p.Children() || []); } catch (e) { return []; } }
  function text(p) { try { return ok(p) ? String(p.text || "").replace(/<[^>]*>/g, "").trim() : ""; } catch (e) { return ""; } }
  function log(s) { try { $.Msg(TAG + s + "\n"); } catch (e) {} }
  function now() { return Date.now(); }

  function findRoot() {
    var top = ctx;
    try {
      for (var q = ctx; q; q = q.GetParent()) {
        if (q.paneltype === "CitadelHud" || q.id === "Hud") return q;
        top = q;
      }
    } catch (e) {}
    return top;
  }
  function game(id) {
    var c = cache[id];
    if (c && ok(c.p)) return c.p;
    if (c && now() - c.t < 2000) return null;
    var p = null;
    try { p = hud.FindChildTraverse(id); } catch (e) {}
    cache[id] = { p: ok(p) ? p : null, t: now() };
    return cache[id].p;
  }

  // Icon centre as a fraction of the minimap. A flipped map flips every icon, so distances don't change.
  function centre(icon, map) {
    var x = 0, y = 0, p = icon;
    for (var i = 0; i < 12 && ok(p) && p !== map; i++) {
      x += Number(p.actualxoffset); y += Number(p.actualyoffset);
      p = p.GetParent();
    }
    if (p !== map) { x = Number(icon.actualxoffset); y = Number(icon.actualyoffset); }
    var w = Number(map.actuallayoutwidth), h = Number(map.actuallayoutheight);
    x = (x + Number(icon.actuallayoutwidth) / 2) / w;
    y = (y + Number(icon.actuallayoutheight) / 2) / h;
    return isFinite(x) && isFinite(y) && w > 0 && h > 0 ? { x: x, y: y } : null;
  }

  // Full volume up to 3.2% away, because players side by side still measure about 3% apart. Then it falls quickly
  // at first and slowly later, so nearby voices stand out in a fight. 5% is the quietest level inside the range.
  function volume(dist, range) {
    var full = Math.min(3.2, range * 0.5);
    if (dist >= range) return 0;
    if (dist <= full) return 1;
    return Math.max(0.05, Math.pow((range - dist) / (range - full), 2));
  }

  function inHideout() {
    return ["InHideout", "connectedToHideout", "HideoutViewing"].some(function (c) {
      for (var q = ctx; ok(q); q = q.GetParent()) if (has(q, c)) return true;
      return has(hud, c);
    });
  }
  function hudHas(list) {
    return list.some(function (c) {
      for (var q = ctx; ok(q); q = q.GetParent()) if (has(q, c)) return true;
      return has(hud, c) || has(game("TopBar"), c);
    });
  }

  var said = 0;
  // The game doesn't say which player an icon belongs to. So each icon gets a number here, and the voice page
  // works out who it is from the team and from how fast it moves. No positions are ever sent to other players.
  var icons = [], nextIcon = 1;
  function readMap() {
    var map = game("hud_minimap");
    if (!map) return null;
    var out = { me: null, mySpeed: 0, others: [], total: 0, all: [] }, t = now(), live = [];
    byClass(map, "player").forEach(function (panel) {
      if (!has(panel, "map_button")) return;
      var o = icons.filter(function (x) { return x.panel === panel; })[0] || { panel: panel, n: nextIcon++, track: [] };
      live.push(o); out.total++;
      var local = has(panel, "localplayer"), seen = local || has(panel, "active"), pos = seen ? centre(panel, map) : null;
      if (!local) out.all.push(o.n);
      if (!pos) { o.track = []; return; } // hidden from this player, so ignored
      o.track.push({ t: t, x: pos.x, y: pos.y });
      while (o.track.length > 2 && t - o.track[1].t >= 1000) o.track.shift();
      var a = o.track[0], dt = (t - a.t) / 1000;
      o.speed = dt >= 0.7 ? Math.sqrt(Math.pow(pos.x - a.x, 2) + Math.pow(pos.y - a.y, 2)) * 100 / dt : null;
      if (local) { out.me = pos; out.mySpeed = o.speed; return; }
      o.pos = pos;
      o.team = has(panel, "enemy") ? "enemy" : has(panel, "friend") ? "friend" : "";
      out.others.push(o);
    });
    icons = live;
    if (out.me) out.others.forEach(function (o) {
      var dx = o.pos.x - out.me.x, dy = o.pos.y - out.me.y;
      o.dist = Math.sqrt(dx * dx + dy * dy) * 100;
      o.off = o.team === "friend" && !set.team;
      o.vol = o.off ? 0 : volume(o.dist, set.range);
    });
    return out;
  }
  function prop(p, k) {
    var v;
    try { v = p[k]; } catch (e) {}
    if (v === undefined || v === null || v === "") { try { v = p.GetAttributeString(k, ""); } catch (e) {} }
    return typeof v === "string" || typeof v === "number" ? String(v) : "";
  }

  // SHA-256, so a room code can't be turned back into the list it was made from without guessing the list.
  function sha256(str) {
    var K = [], H = [], n = 0, bytes = [], i, j, bin;
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    for (var c = 2; n < 64; c++) {
      for (j = 2; j * j <= c && c % j; j++);
      if (j * j > c) { if (n < 8) H[n] = frac(Math.pow(c, 1 / 2)); K[n++] = frac(Math.pow(c, 1 / 3)); }
    }
    bin = encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
    for (i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i));
    var bits = bytes.length * 8;
    bytes.push(128); while (bytes.length % 64 !== 56) bytes.push(0);
    bytes.push(0, 0, 0, 0, bits >>> 24 & 255, bits >>> 16 & 255, bits >>> 8 & 255, bits & 255);
    function rot(x, k) { return x >>> k | x << (32 - k); }
    for (var o = 0; o < bytes.length; o += 64) {
      var w = [], v = H.slice();
      for (i = 0; i < 64; i++) {
        if (i < 16) { j = o + i * 4; w[i] = bytes[j] << 24 | bytes[j + 1] << 16 | bytes[j + 2] << 8 | bytes[j + 3]; }
        else {
          var a = w[i - 15], b = w[i - 2];
          w[i] = (w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10)) | 0;
        }
        var t1 = (v[7] + (rot(v[4], 6) ^ rot(v[4], 11) ^ rot(v[4], 25)) + (v[4] & v[5] ^ ~v[4] & v[6]) + K[i] + w[i]) | 0;
        var t2 = ((rot(v[0], 2) ^ rot(v[0], 13) ^ rot(v[0], 22)) + (v[0] & v[1] ^ v[0] & v[2] ^ v[1] & v[2])) | 0;
        v = [(t1 + t2) | 0, v[0], v[1], v[2], (v[3] + t1) | 0, v[4], v[5], v[6]];
      }
      for (i = 0; i < 8; i++) H[i] = (H[i] + v[i]) | 0;
    }
    return H.map(function (x) { return ("0000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }
  var heroNames = {};
  function readPlayers() {
    var bar = game("TopBar"), out = { list: [], me: "", hero: "", heroes: {}, dead: false }, mine = "";
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
      var team = null, box = null;
      try { team = bar && bar.FindChildTraverse(id); box = team && team.FindChildTraverse("PlayersContainer"); } catch (e) {}
      if (box) kids(box).forEach(function (p) {
        var n = text(byClass(p, "PlayerName")[0]), h = "";
        if (!n || n === "#" || n === "...") return;
        try { h = prop(p.FindChildTraverse("HeroBadge"), "heroid"); } catch (e) {}
        if (!/^[1-9]\d*$/.test(h)) h = "";
        var row = { n: n, h: h, s: id, k: id };
        if (has(p, "Dead")) row.d = 1; // the game's own mark for a dead player
        out.list.push(row);
        if (h) heroNames[h] = text(byClass(p, "HeroName")[0]);
        if (["IsLocalPlayer", "LocalPlayer", "localPlayer", "is_local_player", "isLocalPlayer", "local_player", "localplayer"].some(function (c) { return has(p, c); })) {
          out.me = n; out.hero = h; out.dead = !!row.d; mine = id;
        }
      });
    });
    // The two top bar sides are fixed teams, so work out which one is yours.
    out.list.forEach(function (x) { x.s = !mine ? "" : x.s === mine ? "friend" : "enemy"; if (x.h) out.heroes[x.h] = x.s; });
    return out;
  }
  // Room = every Steam account in the match plus the heroes on each team. If the accounts can't all be read
  // (bots have none), it uses the heroes alone after 30 seconds. Names can't be used: Deadlock shows a Steam nickname instead of the real name,
  // so two PCs can see different names in the same match.
  // The list must stay unchanged for 5 seconds first, so nobody joins while players are still loading.
  function lineup(list) {
    return ["TeamFriendly", "TeamEnemy"].map(function (k) {
      return list.filter(function (x) { return x.k === k; }).map(function (x) { return x.h || "?"; }).sort().join(",");
    }).sort().join("|");
  }
  function updateRoom(list) {
    if (list.length < 2) {
      // The top bar can blink for a moment. A real exit from the match is handled by the Hideout check.
      if (!room.gone) room.gone = now();
      if (now() - room.gone > 3000) { room.key = ""; room.code = ""; }
      return room.code;
    }
    room.gone = 0;
    var key = lineup(list);
    if (key !== room.key) { room.key = key; room.at = now(); room.kind = ""; }
    readAccounts(list, key);
    var all = acc.list.length >= list.length && key.indexOf("?") < 0, kind = now() - room.at < 5000 ? "" : all ? "accounts" : now() - room.at >= 30000 ? "heroes" : "";
    // Accounts that turn up late still win, so everyone ends up with the same code.
    if (kind && kind !== room.kind && room.kind !== "accounts") {
      var h = sha256("proxlock|7|" + kind + "|" + key + (all ? "|" + acc.list.join("|") : "")).toUpperCase();
      room.code = h.slice(0, 4) + "-" + h.slice(4, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16);
      room.kind = kind; log("room ready from " + kind + ": " + room.code);
    }
    return room.code;
  }
  // ---- Steam account numbers: public IDs, used on this PC to make the room code. Never shown, logged or sent. ----
  // The game's own player summary lists every account. It is made hidden, read, and deleted again.
  var acc = { key: "", list: [], names: 0, tries: 0, at: 0, panel: null, note: "" };
  function readAccounts(list, key) {
    if (key !== acc.key) { dropAccounts(); acc.key = key; acc.list = []; acc.names = 0; acc.tries = 0; acc.at = 0; }
    if (!key || !list.length) return;
    if (ok(acc.panel)) {
      var found = {}, rows = 0;
      ["Team1Players", "Team2Players"].forEach(function (id) {
        kids(acc.panel.FindChildTraverse(id)).forEach(function (row) {
          var u = null, a = "";
          rows++;
          try { u = row.FindChildTraverse("UserName"); a = u ? prop(u, "accountid") : ""; } catch (e) { acc.note = String(e); }
          if (/^[1-9]\d{0,9}$/.test(a)) found[a] = 1;
        });
      });
      acc.names = Math.max(acc.names, rows);
      if (Object.keys(found).length > acc.list.length) acc.list = Object.keys(found).sort();
      if (now() - acc.at > 4000 || acc.list.length >= list.length) dropAccounts();
    } else if (acc.list.length < list.length && acc.tries < 10 && now() - acc.at > 6000) {
      acc.tries++; acc.at = now();
      try {
        acc.panel = $.CreatePanel("CitadelHudRankedPlayerSummary", hud, "ProxLockAccounts");
        acc.panel.visible = false; acc.panel.hittest = false;
        var scene = acc.panel.FindChildTraverse("HeroScenePanelBacker");
        if (ok(scene)) scene.DeleteAsync(0);
      } catch (e) { acc.panel = null; acc.tries = 99; acc.note = String(e); }
    }
  }
  function dropAccounts() { if (ok(acc.panel)) acc.panel.DeleteAsync(0); acc.panel = null; }
  function accountText(total) {
    if (!acc.key) return "waiting for a match";
    return acc.list.length + " of " + total + " readable, rows " + acc.names + ", check " + (acc.list.length ? sha256("proxlock-accounts|" + acc.list.join("|")).slice(0, 4).toUpperCase() : "none") + ", tries " + acc.tries + (acc.note ? ", " + acc.note.slice(0, 60) : "");
  }

  // Street Brawl is first to 3. The dots at the top get a class such as "leftscore2" on a panel above them.
  function readScore() {
    var dots = game("StretBrawlContainer"), out = [0, 0], brawl = false;
    for (var p = dots; ok(p); p = p.GetParent()) {
      if (has(p, "gamemode_streetbrawl") || has(p, "gStreetBrawl")) brawl = true;
      for (var i = 1; i <= 3; i++) { if (has(p, "leftscore" + i)) out[0] = i; if (has(p, "rightscore" + i)) out[1] = i; }
    }
    return brawl || out[0] || out[1] ? out : null;
  }
  // Returns seconds left once the match is over, or null while it is running.
  function countdown(score, over) {
    if (!(over || (score && Math.max(score[0], score[1]) >= 3))) {
      if (end.at && !end.off) end.off = now();
      if (end.off && now() - end.off > 3000) end = { at: 0, off: 0 };
      return end.at && end.off ? Math.max(0, 15 - (now() - end.at) / 1000) : null;
    }
    end.off = 0;
    if (!end.at) { end.at = now(); log("match over, voice ends in 15 seconds"); }
    return Math.max(0, 15 - (now() - end.at) / 1000);
  }

  // ---- link to the voice page: a tiny web page inside the game passes messages both ways ----
  function startBridge() {
    if (!ready || ok(bridge)) return;
    try {
      bridge = $.CreatePanel("CitadelHTMLPanel", hud, "ProxLockLink");
      bridge.style.width = "2px"; bridge.style.height = "2px"; bridge.style.opacity = "0.01";
      bridge.hittest = false;
      $.RegisterEventHandler("HTMLTitle", bridge, function (a, b) { onTitle(typeof b === "string" ? b : a); });
      bridge.SetURL(SITE + "bridge.html?v=" + VERSION);
      sentHash = ""; log("link page opened");
    } catch (e) { log("link failed: " + e); }
  }
  function onTitle(t) {
    t = String(t || "");
    if (t === lastTitle || t.indexOf("PX|") !== 0) return;
    lastTitle = t;
    try { page = JSON.parse(t.slice(3)); } catch (e) { return; }
    pageAt = now();
    if (!loaded) {
      loaded = true;
      var saved = page.settings || {};
      ["range", "muted", "team", "ghost", "auto", "off", "remind", "fun", "theme", "x", "y"].forEach(function (k) { if (typeof saved[k] === typeof set[k]) set[k] = saved[k]; });
      if (RENAMED[set.theme]) { set.theme = RENAMED[set.theme]; dirty = true; }
      if (!THEMES[set.theme]) set.theme = "proxlock";
      restyle();
      set.range = Math.max(3, Math.min(15, Math.round(set.range)));
      if ([0, 50, 100].indexOf(set.ghost) < 0) set.ghost = 50;
      // Once per game start. fresh is false when the game only loaded its interface again.
      if (set.off && set.remind && page.fresh !== false) remindAt = now();
    }
  }
  // Mute and leave can also be pressed on the voice page. Each press has its own number and is used once.
  function runCommand() {
    var t = tab(), c = t && t.cmd;
    if (!c || !c.n || c.n === ack) return;
    ack = c.n;
    if (typeof c.mute === "boolean") { set.muted = c.mute; dirty = true; }
    if (typeof c.leave === "boolean") leftKey = c.leave ? room.code : "";
  }
  function linkUp() { return page && now() - pageAt < 8000; }
  function tab() { return linkUp() ? page.tab : null; }
  function send(state, opened) {
    if (!ok(bridge) || !linkUp()) return;
    var msg = { state: state };
    if (dirty) msg.settings = set;
    if (opened) msg.opened = 1;
    var hash = encodeURIComponent(JSON.stringify(msg));
    if (hash === sentHash || (now() - sentAt < 240 && !dirty && !opened)) return;
    sentHash = hash; sentAt = now(); dirty = false;
    try { bridge.SetURL(SITE + "bridge.html?v=" + VERSION + "#" + hash); } catch (e) { log("send failed: " + e); }
  }
  function openPage() {
    if (!linkUp()) return;
    try { $.DispatchEvent("ExternalBrowserGoToURL", SITE + "index.html#pair=" + page.pair); send(ui.state || {}, true); }
    catch (e) { log("could not open the voice page: " + e); }
  }

  var NOTE = "Point at a setting to see what it does.";
  function make(type, parent, id, style) {
    var p = $.CreatePanel(type, parent, id || "");
    Object.keys(style || {}).forEach(function (k) { try { p.style[k] = style[k]; } catch (e) {} });
    return p;
  }
  function button(parent, id, label, fn, note) {
    var b = make("Button", parent, id, { padding: "5px 10px", marginRight: "6px", backgroundColor: T().btn });
    var l = make("Label", b, "", { color: T().text, fontSize: "15px" });
    l.text = label;
    b.SetPanelEvent("onactivate", fn);
    if (note) {
      b.SetPanelEvent("onmouseover", function () { if (ok(ui.note)) ui.note.text = note; });
      b.SetPanelEvent("onmouseout", function () { if (ok(ui.note) && ui.note.text === note) ui.note.text = NOTE; });
    }
    return l;
  }
  // The game moves an invisible panel along with the mouse. The window follows it.
  function startDrag(source, info) {
    var host = ui.parent, at = where(ui.box), home = where(host), scale = Number(host.actualuiscale_x) || 1;
    if (!at || !home) return false;
    stopDrag();
    var proxy = make("Panel", host, "ProxLockDrag", { width: "4px", height: "4px", opacity: "0" });
    proxy.hittest = false;
    info.displayPanel = proxy; info.offsetX = 0; info.offsetY = 0;
    drag = { proxy: proxy, x: (at.x - home.x) / scale, y: (at.y - home.y) / scale, home: home, scale: scale, from: null };
    $.Schedule(0.02, dragStep);
    return true;
  }
  function where(p) {
    try { var w = p.GetPositionWithinWindow(), x = Number(w.x), y = Number(w.y); return Math.abs(x) < 1e7 && Math.abs(y) < 1e7 ? { x: x, y: y } : null; } catch (e) { return null; }
  }
  function dragStep() {
    if (!drag || !ok(drag.proxy) || !ok(ui.box)) { stopDrag(); return; }
    var p = where(drag.proxy);
    if (p && !(Math.abs(p.x - drag.home.x) < 0.5 && Math.abs(p.y - drag.home.y) < 0.5)) {
      if (!drag.from) drag.from = p;
      else { set.x = drag.x + (p.x - drag.from.x) / drag.scale; set.y = drag.y + (p.y - drag.from.y) / drag.scale; position(); }
    }
    $.Schedule(0.02, dragStep);
  }
  function stopDrag() {
    if (!drag) return;
    if (ok(drag.proxy)) drag.proxy.DeleteAsync(0);
    drag = null; dirty = true;
  }
  // Keeps the window on the screen, even after a change of resolution.
  function position() {
    if (set.x < 0 && set.y < 0) return;
    var scale = Number(ui.parent.actualuiscale_x) || 1, w = Number(ui.parent.actuallayoutwidth) / scale, h = Number(ui.parent.actuallayoutheight) / scale;
    if (!(w > 100 && h > 100)) return;
    set.x = Math.round(Math.max(0, Math.min(w - 460, set.x))); set.y = Math.round(Math.max(0, Math.min(h - 120, set.y)));
    var spot = set.x + "px " + set.y + "px 0px";
    [ui.box, ui.pill].forEach(function (p) {
      if (!ok(p)) return;
      p.style.horizontalAlign = "left"; p.style.verticalAlign = "top"; p.style.marginRight = "0px"; p.style.marginTop = "0px"; p.style.position = spot;
    });
  }
  function resetPosition() { set.x = set.y = -1; dirty = true; restyle(); }
  // Builds the window again on the next tick, with the current theme.
  function restyle() { [ui.box, ui.pill, ui.tab].forEach(function (p) { if (ok(p)) p.DeleteAsync(0); }); ui.box = ui.pill = ui.tab = null; }
  function nextTheme(step) { var k = Object.keys(THEMES); set.theme = k[(k.indexOf(set.theme) + step + k.length) % k.length]; restyle(); }
  // This menu can refuse the direct copy command, so copy through a text box as well.
  function copyDetails() {
    var t = report(), done = false;
    try { done = $.DispatchEvent("CopyStringToClipboard", t, t) !== false; } catch (e) {}
    if (!done) try {
      if (!ok(ui.entry)) ui.entry = make("TextEntry", ui.dev, "ProxCopyBox", { width: "100%", height: "28px", fontSize: "12px", marginTop: "6px" });
      ui.entry.text = t.replace(/\n/g, " | "); ui.entry.SetFocus(); ui.entry.SelectAll();
      done = $.DispatchEvent("TextEntryCopyToClipboard", ui.entry) !== false;
    } catch (e) { log("copy: " + e); }
    ui.copy.text = done ? "Copied" : "Press Ctrl+C";
    log(t);
    $.Schedule(2.5, function () { if (ok(ui.copy)) ui.copy.text = "Copy details"; });
  }
  function change(fn) { return function () { fn(); dirty = true; tick2(); }; } // tick2 also rebuilds the window if needed
  function label(parent, style) { style.whiteSpace = "normal"; return make("Label", parent, "", style); }
  function row(parent, id) { return make("Panel", parent, id || "", { flowChildren: "right", marginBottom: "6px" }); }
  function build(parent) {
    var c = T();
    rows = [];
    ui.box = make("Panel", parent, "ProxLock", { flowChildren: "down", width: "430px", padding: "12px", backgroundColor: c.bg, border: "1px solid " + c.line, borderRadius: "6px", horizontalAlign: "right", verticalAlign: "center", marginRight: "24px", zIndex: "900" });
    ui.bar = make("Panel", ui.box, "ProxDrag", { flowChildren: "right", width: "100%", backgroundColor: c.bar, padding: "2px 6px" });
    ui.bar.hittest = true;
    label(ui.bar, { color: c.go, fontSize: "20px" }).text = "ProxLock " + VERSION;
    ui.hint = label(ui.bar, { color: c.soft, fontSize: "13px", marginLeft: "12px", marginTop: "6px" });
    ui.hint.text = "Drag here to move";
    try {
      ui.bar.SetDraggable(true);
      $.RegisterEventHandler("DragStart", ui.bar, startDrag);
      $.RegisterEventHandler("DragEnd", ui.bar, function () { stopDrag(); return true; });
    } catch (e) { ui.hint.text = ""; log("window can't be moved: " + e); }
    ui.status = label(ui.box, { color: c.text, fontSize: "17px", width: "100%", marginTop: "4px" });
    ui.people = make("Panel", ui.box, "ProxPeople", { flowChildren: "down", width: "100%", marginTop: "6px" });

    ui.menu = make("Panel", ui.box, "ProxMenu", { flowChildren: "down", marginTop: "10px" });
    ui.update = label(ui.menu, { color: c.go, fontSize: "15px", width: "100%", marginBottom: "6px" });
    ui.power = button(row(ui.menu), "ProxPower", "", change(function () { set.off = !set.off; remindAt = 0; leftKey = ""; }));
    var main = ui.main = row(ui.menu, "ProxMain");
    ui.mute = button(main, "ProxMute", "", change(function () { set.muted = !set.muted; }));
    ui.leave = button(main, "ProxLeave", "", change(function () { leftKey = leftKey ? "" : room.code; }));
    button(main, "ProxOpen", "Open voice page", openPage);
    ui.more = button(row(ui.menu), "ProxSettings", "", function () { settings = !settings; tick2(); });

    ui.settings = make("Panel", ui.menu, "ProxSettingsBox", { flowChildren: "down", marginTop: "2px" });
    var a = row(ui.settings), b = row(ui.settings), k = row(ui.settings), g = row(ui.settings), h = row(ui.settings);
    ui.team = button(a, "ProxTeam", "", change(function () { set.team = !set.team; }), "Turn this off to never hear your own team through ProxLock.");
    ui.auto = button(a, "ProxAuto", "", change(function () { set.auto = !set.auto; }), "Opens the voice page by itself when you start Deadlock, while you are in the Hideout.");
    ui.ghost = button(b, "ProxGhost", "", change(function () { set.ghost = set.ghost === 50 ? 100 : set.ghost === 100 ? 0 : 50; }), "Only works while you are dead. Sets how loud your living teammates are: 50%, 100% or off.");
    ui.remind = button(k, "ProxRemind", "", change(function () { set.remind = !set.remind; }), "Reminds you once, when Deadlock starts, that ProxLock is off.");
    button(g, "ProxThemeBack", "<", change(function () { nextTheme(-1); }), "Previous color theme.");
    ui.theme = button(g, "ProxTheme", "", change(function () { nextTheme(1); }), "Changes the colors here and on the voice page.");
    button(g, "ProxThemeNext", ">", change(function () { nextTheme(1); }), "Next color theme.");
    button(h, "ProxReset", "Reset position", resetPosition, "Puts this window back in its normal place.");
    ui.devButton = button(h, "ProxDev", "", function () { dev = !dev; tick2(); }, "Extra tools for testing.");
    ui.dev = make("Panel", ui.settings, "ProxDevBox", { flowChildren: "down" });
    var d = row(ui.dev), e2 = row(ui.dev), f = row(ui.dev), far = "How far away you can hear people, as a share of the minimap's width. Default: 10%. Higher means you hear people from further away.";
    button(d, "ProxLess", "Range -", change(function () { set.range = Math.max(3, set.range - 1); }), far);
    button(d, "ProxMore", "Range +", change(function () { set.range = Math.min(15, set.range + 1); }), far);
    ui.range = label(d, { color: c.text, fontSize: "15px", marginTop: "5px" });
    button(e2, "ProxDetails", "Details", function () { details = !details; said = 0; tick2(); }, "Shows what ProxLock reads and hears, to find problems.");
    ui.copy = button(e2, "ProxCopy", "Copy details", copyDetails, "Copies the details, so you can send them to someone.");
    ui.fun = button(f, "ProxFunButton", "", change(function () { set.fun = !set.fun; }), "Turn this on to see something fun when ProxLock finds another player.");
    ui.note = label(ui.settings, { color: c.soft, fontSize: "14px", width: "100%", height: "58px", marginTop: "4px" });
    ui.note.text = NOTE;
    ui.details = label(ui.box, { color: c.soft, fontSize: "13px", width: "100%", marginTop: "8px" });
    ui.pill = make("Label", hud, "ProxLockPill", { fontSize: "15px", padding: "4px 10px", backgroundColor: c.bg, borderRadius: "4px", horizontalAlign: "right", verticalAlign: "top", marginTop: "150px", marginRight: "24px", zIndex: "890", transitionProperty: "opacity", transitionDuration: "0.6s" });
    ui.pill.hittest = false;
  }
  // The button in the Escape menu that opens and closes the window.
  function escButton(esc, color) {
    if (!ok(ui.tab)) {
      var c = T();
      ui.tab = make("Button", esc, "ProxLockButton", { padding: "8px 18px", backgroundColor: c.bg, border: "1px solid " + c.line, borderRadius: "6px", horizontalAlign: "center", verticalAlign: "bottom", marginBottom: "40px", zIndex: "890" });
      ui.tabText = make("Label", ui.tab, "", { fontSize: "18px" }); ui.tabText.text = "ProxLock";
      ui.tab.SetPanelEvent("onactivate", function () { win = !win; tick2(); });
    }
    ui.tabText.style.color = color;
  }

  // ---- Fun-EEE mode: a short, silly dance when someone new joins the room. Off by default. ----
  function funTick(t, quiet) {
    var on = t && t.room;
    if (!on) { party.room = ""; party.met = {}; party.want = false; }
    else {
      if (party.room !== t.room) { party.room = t.room; party.met = {}; }
      (t.peers || []).forEach(function (p) { var k = p.n + "|" + p.h; if (!party.met[k]) { party.met[k] = 1; if (set.fun && !party.at) party.want = true; } });
    }
    if (!on || !set.fun) { party.want = false; party.at = 0; if (ok(ui.party)) ui.party.DeleteAsync(0); ui.party = null; return; }
    if (!ok(ui.party)) buildParty(); // early, so the picture is loaded in time
    if (quiet) { endParty(); return; }
    if (party.want && !party.at) { party.want = false; party.at = now(); ui.party.visible = true; ui.party.style.opacity = "1"; danceStep(); }
  }
  // The picture stays in the middle with the words above it. The same words also bounce around the whole screen.
  function buildParty() {
    var p = ui.party = make("Panel", hud, "ProxParty", { width: "100%", height: "100%", opacity: "0", zIndex: "960" }), words = "OMFGGGGGG!!! Another PROXLOCKKKKK USERRRR", shadow = "0px 0px 6px 3.0 #000000";
    var mid = make("Panel", p, "ProxPartyMiddle", { flowChildren: "down", width: "700px", horizontalAlign: "center", verticalAlign: "center" });
    ui.partyText = make("Label", mid, "ProxPartyText", { fontSize: "38px", fontWeight: "bold", width: "100%", textAlign: "center", whiteSpace: "normal", textShadow: shadow, marginBottom: "10px" });
    ui.partyFrame = make("Panel", mid, "ProxPartyFrame", { width: "272px", height: "272px", border: "6px solid #ffffff", borderRadius: "12px", backgroundColor: "#24252a", horizontalAlign: "center" });
    try {
      var pic = make("CitadelHTMLPanel", ui.partyFrame, "ProxPartyPic", { width: "256px", height: "256px", horizontalAlign: "center", verticalAlign: "center" });
      pic.hittest = false; pic.SetURL(SITE + "fun.html?v=" + VERSION);
    } catch (e) { log("fun picture: " + e); }
    ui.partyFly = make("Label", p, "ProxPartyFly", { fontSize: "34px", fontWeight: "bold", width: "480px", textAlign: "center", whiteSpace: "normal", textShadow: shadow, horizontalAlign: "left", verticalAlign: "top" });
    ui.partyText.text = ui.partyFly.text = words;
    p.hittest = false; p.hittestchildren = false; // clicks go through it
  }
  function endParty() { if (!party.at) return; party.at = 0; if (ok(ui.party)) ui.party.visible = false; }
  function rainbow(turn) { // colors flow around the wheel and never flash
    return "#" + [0, 1 / 3, 2 / 3].map(function (k) {
      var v = Math.abs(((turn + k) % 1) * 6 - 3) - 1;
      return ("0" + Math.round(255 * (0.35 + 0.65 * Math.max(0, Math.min(1, v)))).toString(16)).slice(-2);
    }).join("");
  }
  function danceStep() {
    if (!party.at || !ok(ui.party)) return;
    var t = (now() - party.at) / 1000, scale = Number(hud.actualuiscale_x) || 1;
    if (t >= 5) { endParty(); return; }
    try {
      var w = Math.max(0, (Number(hud.actuallayoutwidth) / scale || 1920) - 500), h = Math.max(0, (Number(hud.actuallayoutheight) / scale || 1080) - 130);
      var bounce = function (x) { return 1 - Math.abs(x % 2 - 1); }, c = rainbow(t * 0.7);
      ui.partyFly.style.position = Math.round(w * bounce(0.6 + t * 1.3)) + "px " + Math.round(h * bounce(0.2 + t * 1.9)) + "px 0px";
      ui.partyFly.style.transform = "rotateZ(" + (12 * Math.sin(t * 9)).toFixed(1) + "deg)";
      ui.partyFrame.style.border = "6px solid " + c; ui.partyFly.style.color = c; ui.partyText.style.color = rainbow(t * 0.7 + 0.5);
    } catch (e) { log("fun: " + e); endParty(); return; }
    $.Schedule(0.02, danceStep);
  }
  // One line per player: portrait that glows while they talk, name, hero and a volume bar.
  function personRow(i) {
    var c = T(), o = rows[i];
    if (o && ok(o.el)) return o;
    o = rows[i] = { hero: "" };
    o.el = make("Panel", ui.people, "ProxPerson" + i, { flowChildren: "right", width: "100%", height: "50px", marginBottom: "4px" });
    o.frame = make("Panel", o.el, "", { width: "44px", height: "44px", borderRadius: "50%", border: "3px solid " + c.line, backgroundColor: c.btn, verticalAlign: "center" });
    try { o.pic = $.CreatePanel("CitadelHeroImage", o.frame, "", { heroimagestyle: "icon", scaling: "stretch-to-cover-preserve-aspect" }); }
    catch (e) { try { o.pic = $.CreatePanel("CitadelHeroImage", o.frame, ""); } catch (e2) { o.pic = null; log("no portraits: " + e2); } }
    if (o.pic) { o.pic.style.width = "100%"; o.pic.style.height = "100%"; o.pic.style.borderRadius = "50%"; }
    var mid = make("Panel", o.el, "", { flowChildren: "down", width: "210px", marginLeft: "10px", verticalAlign: "center" });
    o.name = make("Label", mid, "", { color: c.text, fontSize: "16px", whiteSpace: "nowrap", textOverflow: "ellipsis", width: "100%" });
    o.sub = make("Label", mid, "", { fontSize: "13px" });
    var bar = make("Panel", o.el, "", { width: "70px", height: "8px", backgroundColor: c.line, borderRadius: "4px", verticalAlign: "center" });
    o.fill = make("Panel", bar, "", { height: "100%", width: "0%", backgroundColor: c.go, borderRadius: "4px" });
    o.vol = make("Label", o.el, "", { color: c.soft, fontSize: "14px", marginLeft: "8px", verticalAlign: "center" });
    return o;
  }
  // Touches the game's panels only when something changed.
  function put(o, key, value, fn) { if (o[key] === value) return; o[key] = value; try { fn(value); } catch (e) { log("panel: " + e); } }
  function showPeople(t, who) {
    var c = T(), list = [];
    if (t && t.room) {
      list.push({ n: (who.me || "You") + " (you)", h: who.hero, s: "friend", v: set.muted ? 0 : 100, t: t.talking, note: set.muted ? "Muted" : "Mic live" });
      t.peers.slice(0, 11).sort(function (a, b) { return (a.s === "friend" ? 0 : 1) - (b.s === "friend" ? 0 : 1); }).forEach(function (p) {
        list.push({ n: p.n || "Player", h: p.h, s: p.s, alias: p.q, v: p.v, t: p.t, note: p.m ? "Muted by you" : (p.d ? "Ghost" + (p.v > 0 ? " " : "") : "") + (p.v > 0 ? p.v + "%" : p.d ? "" : p.a ? "Can't hear" : "Out of range") });
      });
    }
    list.forEach(function (p, i) {
      var o = personRow(i), side = p.s === "friend" ? c.go : p.s === "enemy" ? c.enemy : c.soft;
      o.el.visible = true;
      put(o, "kName", p.n, function (v) { o.name.text = v; });
      put(o, "kSub", ((heroNames[p.h] || (p.h ? "Hero " + p.h : "")) + (p.alias ? ", shown as " + p.alias : "")).replace(/\|/g, "/") + "|" + side, function (v) { o.sub.text = v.split("|")[0]; o.sub.style.color = side; });
      put(o, "kNote", p.note, function (v) { o.vol.text = v; });
      put(o, "kVol", p.v, function (v) { o.fill.style.width = v + "%"; });
      put(o, "kTalk", !!p.t, function (v) { o.frame.style.border = "3px solid " + (v ? c.go : c.line); o.frame.style.boxShadow = v ? c.go + " 0px 0px 10px 2px" : "none"; });
      put(o, "kHero", String(p.h || ""), function (v) { if (o.pic) { o.pic.visible = !!v; if (v) try { o.pic.SetHeroID(Number(v)); } catch (e) { o.pic.visible = false; log("portrait: " + e); } } });
    });
    for (var i = list.length; i < rows.length; i++) if (rows[i] && ok(rows[i].el)) rows[i].el.visible = false;
  }
  function place(esc, open, board) {
    var want = open ? esc : hud;
    if (!ok(ui.box) || !ok(ui.pill)) {
      [ui.box, ui.pill].forEach(function (p) { if (ok(p)) p.DeleteAsync(0); });
      cache = {}; build(want);
    } else if (ui.parent !== want) ui.box.SetParent(want);
    ui.parent = want;
    if (!drag) position();
    ui.hint.visible = open;
    // The window opens by itself only when something needs your attention. Otherwise the button opens it.
    if (!open) win = null;
    else if (win === null) win = ui.need !== false;
    ui.box.visible = open ? win : board;
    ui.menu.visible = open;
    ui.details.visible = details && (open || board);
  }
  // From 2.1 on, the voice page says when there is a newer mod that still works together with this one.
  function newer(t) { return !!t && t.ver === VERSION && /^\d{1,3}\.\d{1,3}$/.test(t.latest || "") && t.latest !== VERSION; }
  function status(code, away, left) {
    var t = tab(), st = ui.state || {};
    if (!ready) return ["Download the mod from your ProxLock page. This copy has no address in it.", T().bad];
    if (set.off) return ["ProxLock is off. Press Escape to turn it on.", T().soft];
    if (!linkUp()) return [now() - startedAt < 20000 ? "Connecting..." : "Can't reach the ProxLock page", T().warn];
    if (!t && page.opened && now() - page.opened < 300000) return ["Voice page opened. If it asks, the code is " + (page.check || "..."), T().warn];
    if (!t) return ["Voice page is not open. Press Escape, then Open voice page", T().warn];
    if (t.ver !== VERSION) return ["Versions differ: download the latest mod from the voice page", T().bad];
    if (t.mic === "ask" || t.mic === "blocked") return ["Allow the microphone on the voice page", T().warn];
    if (leftKey) return ["You left voice for this match", T().soft];
    if (t.room && left !== null) return ["Match over, voice ends in " + Math.ceil(left) + " s", T().warn];
    if (t.room && t.snd === false) return ["Click once on the voice page to turn on sound", T().warn];
    if (t.room) return [(t.peers.length ? t.peers.length + " in proximity room" : "In room, nobody else yet") + (st.open ? ", everyone can hear" : st.dead ? ", ghost chat" : "") + (t.muted ? ", mic muted" : ", mic live"), t.muted ? T().soft : T().go];
    if (away && newer(t)) return ["Update available: " + t.latest + ". Get it on the voice page", T().go];
    return [away || !code ? "Ready, waiting for a match" : "Joining room...", T().soft];
  }

  function tick2() {
    hud = findRoot();
    var esc = game("EscapeMenu"), open = false, away = inHideout() || set.off, over = hudHas(["GameStatePostGame", "inPostGame", "GameStatePostGamePlayOfTheGame"]);
    for (var q = esc; ok(q) && !open; q = q.GetParent()) open = has(q, "ShowEscapeMenu");
    // Turned off works like being in the Hideout: nothing is read, and there is no room.
    place(esc, open, !away && hudHas(["gScoreboardOpen"]));
    startBridge();

    var who = away ? { list: [], me: "", hero: "", heroes: {}, dead: false } : readPlayers(), round = function (x) { return Math.round(x * 100) / 100; };
    if (away) { room = { key: "", at: 0, code: "", gone: 0 }; end = { at: 0, off: 0 }; leftKey = ""; dropAccounts(); acc.key = ""; }
    var score = away ? null : readScore(), left = away ? null : countdown(score, over);
    // Once the match is over the room can't change any more. It only runs out.
    var code = left !== null ? room.code : updateRoom(who.list);
    runCommand();
    if (leftKey && leftKey !== room.code) leftKey = "";
    var m = code && left === null ? readMap() : null;
    ui.state = {
      ver: VERSION, room: left === 0 || leftKey ? "" : code, left: !!leftKey, muted: set.muted, ack: ack, hero: who.hero, name: who.me, heroes: who.heroes, roster: who.list, dead: who.dead, off: set.off, team: set.team, ghost: set.ghost,
      speed: m && m.mySpeed !== null ? round(m.mySpeed) : null,
      icons: m && m.me ? m.others.map(function (o) { return { n: o.n, t: o.team, v: o.off ? -1 : Math.round(o.vol * 100) / 100, s: o.speed === null ? null : round(o.speed) }; }) : [],
      range: set.range, all: m && m.me ? m.all : null,
      theme: set.theme, score: score, end: code && left !== null ? Math.ceil(left) : null,
      // Everyone hears everyone before the match, in every buying phase and in the last 15 seconds.
      open: left !== null || hudHas(["GameStatePreGame", "GameStatePreGameWait", "PreGameHeroDraft", "StreetBrawlBuyPhase"])
    };
    last = { m: m, code: code, who: who, score: score, left: left };
    send(ui.state, false);

    // Once per Deadlock start, and only in the Hideout, so it never interrupts a match.
    if (loaded && away && !set.off && set.auto && !autoTried && linkUp() && !page.tab && now() - startedAt > 15000) {
      autoTried = true;
      // The last opening must have worked, so a page that never links isn't opened again and again.
      if (page.opened && page.seen > page.opened) openPage();
    }

    var st = status(code, away, left), t = tab();
    ui.status.text = st[0]; ui.status.style.color = st[1];
    ui.pill.text = set.off ? st[0] : "ProxLock " + VERSION + ": " + st[0]; ui.pill.style.color = st[1];
    ui.pill.visible = !ui.box.visible && !over;
    // The label fades 6 seconds after a change, such as finding the first player. Problems get 10 seconds.
    // Only countdowns and problems during a call stay.
    ui.need = st[1] === T().warn || st[1] === T().bad;
    if (t && t.room) joined = t.room;
    if (away) joined = "";
    var inCall = !!(t && t.room) || (!!joined && joined === code && !leftKey);
    var key = (away ? "a " : "m ") + (!t || !t.room ? st[0] : (t.peers.length ? "with" : "alone") + (t.muted ? " muted" : "") + (leftKey ? " left" : ""));
    if (key !== shown.key) shown = { key: key, at: now() };
    var show = ui.need ? inCall || now() - shown.at < 10000 : now() - shown.at < 6000;
    if (set.off) show = remindAt > 0 && now() - remindAt < 10000;
    else if (!loaded && now() - startedAt < 20000) show = false; // still reading the settings
    ui.pill.style.opacity = show ? "1" : "0";
    if (open) escButton(esc, st[1]);
    funTick(set.off ? null : t, open || who.dead || over);
    if (ui.box.visible) showPeople(set.off ? null : t, who);
    ui.power.text = set.off ? "Turn on ProxLock" : "Turn off ProxLock";
    ui.main.visible = !set.off;
    ui.remind.text = "Off reminder: " + (set.remind ? "on" : "off");
    ui.update.visible = !set.off && newer(t);
    if (newer(t)) ui.update.text = "Update available: " + t.latest + ". Open the voice page to download it.";
    ui.leave.text = leftKey ? "Rejoin voice" : "Leave voice";
    ui.mute.text = set.muted ? "Unmute mic" : "Mute mic";
    ui.range.text = set.range + "% of map" + (set.range === 10 ? " (default)" : "");
    ui.team.text = "Teammates: " + (set.team ? "on" : "off");
    ui.theme.text = "Theme: " + T().name;
    ui.ghost.text = "Hear whole friendly team: " + (set.ghost ? set.ghost + "%" : "off");
    ui.fun.text = "Fun-EEE mode: " + (set.fun ? "on" : "off");
    ui.more.text = settings ? "Hide settings" : "Settings";
    ui.settings.visible = settings;
    ui.devButton.text = dev ? "Hide dev tools" : "Dev";
    ui.dev.visible = dev;
    ui.auto.text = "Auto-open: " + (set.auto ? "on" : "off");
    if (details && now() - said > 500) { said = now(); ui.details.text = report(); }
    if (now() - lastLog > 10000 && code) { lastLog = now(); log(report().replace(/\n/g, " | ")); }
  }
  function report() {
    var t = tab(), m = last.m, who = last.who || { list: [] };
    var L = ["ProxLock mod " + VERSION + (set.off ? " (off)" : "") + ", page " + (t ? (newer(t) ? t.latest : t.ver) : "not connected") + ", link code " + (linkUp() ? page.check : "?") + ", servers " + (linkUp() ? page.online : 0) + "/3",
      "Room: " + (last.code || "none") + (last.code && room.kind ? " from " + room.kind : "") + "   Score: " + (last.score ? last.score.join("-") : "none") + "   Open voice: " + !!(ui.state && ui.state.open) + "   Ending: " + (last.left === null || last.left === undefined ? "no" : Math.ceil(last.left) + " s"),
      "Players: " + who.list.map(function (x) { return x.n + "/" + (x.h || "?") + "/" + (x.s || "?"); }).join(", "),
      "Me: " + (who.me || "name not found") + "   hero " + (who.hero || "?") + "   " + (m && m.me ? (m.me.x * 100).toFixed(1) + ", " + (m.me.y * 100).toFixed(1) : "no position") + "   range " + set.range + "%",
      "Dead: " + (who.list.filter(function (x) { return x.d; }).map(function (x) { return x.n; }).join(", ") || "nobody") + "   Teammates while dead: " + set.ghost + "%",
      "Steam accounts: " + accountText(who.list.length),
      "Voice: " + (t && t.info || "none") + (t && t.refused ? "   refused " + t.refused : "") + (t && t.room ? "   Ranges: me " + set.range + "%" + t.peers.map(function (p) { return ", " + p.n + " " + (p.r || "?") + "%"; }).join("") : "")];
    if (m && m.me) m.others.slice().sort(function (a, b) { return a.dist - b.dist; }).slice(0, 7).forEach(function (o) {
      var owner = t && t.room ? t.peers.filter(function (p) { return p.i === o.n; })[0] : null;
      L.push((o.team || "unknown") + " icon " + o.n + ": " + o.dist.toFixed(1) + "% away, vol " + Math.round(o.vol * 100) + "%" + (owner ? " = " + owner.n : ""));
    });
    return L.join("\n");
  }
  function tick() {
    try { tick2(); } catch (e) { if (errors++ < 10) log("error: " + e + " " + (e && e.stack || "")); }
    $.Schedule(0.2, tick);
  }
  log("loaded");
  $.Schedule(1, tick);
})();
