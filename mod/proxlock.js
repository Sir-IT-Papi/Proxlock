// ProxLock 1.2. Reads only what Deadlock's own interface shows this player.
(function () {
  "use strict";
  var TAG = "[ProxLock] ", VERSION = "1.2";
  var SITE = "PROXLOCK_SITE_~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~".replace(/\s+$/, "");
  var ready = SITE.indexOf("PROXLOCK_SITE_") !== 0;
  var ctx = $.GetContextPanel(), hud = ctx, cache = {}, ui = {}, bridge = null;
  var set = { range: 10, muted: false, team: true, auto: true }, dirty = false, loaded = false;
  var page = null, pageAt = 0, lastTitle = "", sentHash = "", sentAt = 0, startedAt = Date.now(), autoTried = false;
  var room = { key: "", at: 0, code: "" }, match = { id: "", at: 0 }, details = false, errors = 0, lastLog = 0;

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

  // Full volume in the inner quarter of the range, then a squared fade to silence at the edge.
  function volume(dist, range) {
    var full = range * 0.25;
    if (dist >= range) return 0;
    if (dist <= full) return 1;
    var v = (range - dist) / (range - full);
    return v * v;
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

  // The game doesn't say which player an icon belongs to. So each icon gets a number here, and the voice page
  // works out who it is from the team and from how fast it moves. No positions are ever sent to other players.
  var icons = [], nextIcon = 1;
  function readMap() {
    var map = game("hud_minimap");
    if (!map) return null;
    var out = { me: null, mySpeed: 0, others: [], total: 0 }, t = now(), live = [];
    byClass(map, "player").forEach(function (panel) {
      if (!has(panel, "map_button")) return;
      var o = icons.filter(function (x) { return x.panel === panel; })[0] || { panel: panel, n: nextIcon++, track: [] };
      live.push(o); out.total++;
      var local = has(panel, "localplayer"), seen = local || has(panel, "active"), pos = seen ? centre(panel, map) : null;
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
      o.vol = o.team === "friend" && !set.team ? 0 : volume(o.dist, set.range);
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
  function readPlayers() {
    var bar = game("TopBar"), out = { names: [], me: "", hero: "", heroes: {} }, mine = "";
    ["TeamFriendly", "TeamEnemy"].forEach(function (id) {
      var team = null, box = null;
      try { team = bar && bar.FindChildTraverse(id); box = team && team.FindChildTraverse("PlayersContainer"); } catch (e) {}
      if (box) kids(box).forEach(function (p) {
        var n = text(byClass(p, "PlayerName")[0]), h = "";
        if (!n || n === "#" || n === "...") return;
        try { h = prop(p.FindChildTraverse("HeroBadge"), "heroid"); } catch (e) {}
        if (!/^[1-9]\d*$/.test(h)) h = "";
        out.names.push(n);
        if (h) out.heroes[h] = id;
        if (["IsLocalPlayer", "LocalPlayer", "localPlayer", "is_local_player", "isLocalPlayer", "local_player", "localplayer"].some(function (c) { return has(p, c); })) {
          out.me = n; out.hero = h; mine = id;
        }
      });
    });
    // The two top bar sides are fixed teams, so work out which one is yours.
    Object.keys(out.heroes).forEach(function (h) { out.heroes[h] = !mine ? "" : out.heroes[h] === mine ? "friend" : "enemy"; });
    return out;
  }
  // Room = match ID (when the interface shows one) + every player name. Same match, same code, no typing.
  // The list must stay unchanged for 5 seconds first, so nobody joins while players are still loading.
  function updateRoom(names, matchId) {
    if (names.length < 2) { room.key = ""; room.code = ""; return ""; }
    var key = "proxlock|2|" + matchId + "|" + names.map(function (n) { return n.normalize("NFC"); }).sort().join("\n");
    if (key !== room.key) { room.key = key; room.at = now(); room.code = ""; }
    if (!room.code) {
      if (now() - room.at < 5000) return "";
      var h = sha256(key).toUpperCase();
      room.code = h.slice(0, 4) + "-" + h.slice(4, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16);
      log("room ready: " + room.code);
    }
    return room.code;
  }
  // Only a number that the interface labels as a match counts, so both PCs can't pick up different numbers.
  function findMatchId() {
    var stack = [{ p: findRoot(), d: 0 }], seen = 0;
    while (stack.length && seen < 15000) {
      var it = stack.pop(); seen++;
      if (it.p === ui.box) continue;
      var t = text(it.p), m = /(?:^|\D)(\d{7,12})(?!\d)/.exec(t);
      if (m && /match/i.test(t + " " + (it.p.id || ""))) return m[1];
      if (it.d < 30) kids(it.p).forEach(function (k) { stack.push({ p: k, d: it.d + 1 }); });
    }
    return "";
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
      ["range", "muted", "team", "auto"].forEach(function (k) { if (typeof saved[k] === typeof set[k]) set[k] = saved[k]; });
      set.range = Math.max(3, Math.min(100, Math.round(set.range)));
    }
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

  function make(type, parent, id, style) {
    var p = $.CreatePanel(type, parent, id || "");
    Object.keys(style || {}).forEach(function (k) { try { p.style[k] = style[k]; } catch (e) {} });
    return p;
  }
  function button(parent, id, label, fn) {
    var b = make("Button", parent, id, { padding: "5px 10px", marginRight: "6px", backgroundColor: "#3a4a44" });
    var l = make("Label", b, "", { color: "#ffffff", fontSize: "15px" });
    l.text = label;
    b.SetPanelEvent("onactivate", fn);
    return l;
  }
  function change(fn) { return function () { fn(); dirty = true; tick2(); }; }
  function label(parent, style) { style.whiteSpace = "normal"; return make("Label", parent, "", style); }
  function build(parent) {
    ui.box = make("Panel", parent, "ProxLock", { flowChildren: "down", width: "430px", padding: "12px", backgroundColor: "#101614ee", horizontalAlign: "right", verticalAlign: "center", marginRight: "24px", zIndex: "900" });
    label(ui.box, { color: "#8ff0c0", fontSize: "20px" }).text = "ProxLock " + VERSION;
    ui.status = label(ui.box, { color: "#ffffff", fontSize: "17px", width: "100%", marginTop: "4px" });
    ui.list = label(ui.box, { color: "#c8d6d0", fontSize: "15px", width: "100%", marginTop: "4px" });
    ui.menu = make("Panel", ui.box, "", { flowChildren: "down", marginTop: "8px" });
    ui.rowA = make("Panel", ui.menu, "", { flowChildren: "right", marginBottom: "6px" });
    ui.rowB = make("Panel", ui.menu, "", { flowChildren: "right", marginBottom: "6px" });
    ui.rowC = make("Panel", ui.menu, "", { flowChildren: "right" });
    button(ui.rowA, "ProxOpen", "Open voice page", openPage);
    ui.mute = button(ui.rowA, "ProxMute", "", change(function () { set.muted = !set.muted; }));
    button(ui.rowB, "ProxLess", "Range -", change(function () { set.range = Math.max(3, set.range - (set.range > 20 ? 5 : 1)); }));
    button(ui.rowB, "ProxMore", "Range +", change(function () { set.range = Math.min(100, set.range + (set.range >= 20 ? 5 : 1)); }));
    ui.range = label(ui.rowB, { color: "#ffffff", fontSize: "15px", marginTop: "5px" });
    ui.team = button(ui.rowC, "ProxTeam", "", change(function () { set.team = !set.team; }));
    ui.auto = button(ui.rowC, "ProxAuto", "", change(function () { set.auto = !set.auto; }));
    button(ui.rowC, "ProxDetails", "Details", function () { details = !details; });
    ui.details = label(ui.box, { color: "#a9b9b2", fontSize: "13px", width: "100%", marginTop: "8px" });
    ui.pill = make("Label", hud, "ProxLockPill", { fontSize: "15px", padding: "4px 10px", backgroundColor: "#101614cc", horizontalAlign: "right", verticalAlign: "top", marginTop: "150px", marginRight: "24px", zIndex: "890" });
  }
  function place(esc, open, board) {
    var want = open ? esc : hud;
    if (!ok(ui.box) || !ok(ui.pill)) {
      [ui.box, ui.pill].forEach(function (p) { if (ok(p)) p.DeleteAsync(0); });
      cache = {}; build(want);
    } else if (ui.parent !== want) ui.box.SetParent(want);
    ui.parent = want;
    ui.box.visible = open || board;
    ui.menu.visible = open;
    ui.details.visible = details && (open || board);
  }
  function status(code, away) {
    var t = tab();
    if (!ready) return ["Download the mod from your ProxLock page. This copy has no address in it.", "#ff8a80"];
    if (!linkUp()) return [now() - startedAt < 20000 ? "Connecting..." : "Can't reach the ProxLock page", "#ffd75e"];
    if (!t) return ["Voice page is not open. Press Escape, then Open voice page", "#ffd75e"];
    if (t.ver !== VERSION) return ["Versions differ: download the latest mod from the voice page", "#ff8a80"];
    if (t.mic === "ask" || t.mic === "blocked") return ["Allow the microphone on the voice page", "#ffd75e"];
    if (t.room && t.snd === false) return ["Click once on the voice page to turn on sound", "#ffd75e"];
    if (t.room) return [(t.peers.length ? t.peers.length + " in proximity room" : "In room, nobody else yet") + (t.muted ? ", mic muted" : ", mic live"), t.muted ? "#c8d6d0" : "#8ff0c0"];
    return [away || !code ? "Ready, waiting for a match" : "Joining room...", "#c8d6d0"];
  }

  function tick2() {
    hud = findRoot();
    var esc = game("EscapeMenu"), open = false, away = inHideout(), over = hudHas(["GameStatePostGame", "inPostGame", "GameStatePostGamePlayOfTheGame"]);
    for (var q = esc; ok(q) && !open; q = q.GetParent()) open = has(q, "ShowEscapeMenu");
    place(esc, open, !away && hudHas(["gScoreboardOpen"]));
    startBridge();

    var who = away || over ? { names: [], me: "", hero: "" } : readPlayers();
    if (who.names.length < 2) { match.id = ""; match.at = 0; }
    else if (!match.id && now() - match.at > 10000) { match.at = now(); match.id = findMatchId(); }
    var code = updateRoom(who.names, match.id), m = code ? readMap() : null, round = function (x) { return Math.round(x * 100) / 100; };
    ui.state = {
      ver: VERSION, room: code, muted: set.muted, hero: who.hero, name: who.me, heroes: who.heroes,
      speed: m && m.mySpeed !== null ? round(m.mySpeed) : null,
      icons: m && m.me ? m.others.map(function (o) { return { n: o.n, t: o.team, v: Math.round(o.vol * 20) / 20, s: o.speed === null ? null : round(o.speed) }; }) : [],
      pre: hudHas(["GameStatePreGame", "GameStatePreGameWait", "PreGameHeroDraft"])
    };
    send(ui.state, false);

    // Once per Deadlock start, and only in the Hideout, so it never interrupts a match.
    if (loaded && away && set.auto && !autoTried && linkUp() && !page.tab && now() - startedAt > 15000) {
      autoTried = true;
      if (page.opened && now() - page.opened > 1800000) openPage();
    }

    var st = status(code, away), t = tab();
    ui.status.text = st[0]; ui.status.style.color = st[1];
    ui.pill.text = "ProxLock: " + st[0]; ui.pill.style.color = st[1];
    ui.pill.visible = !ui.box.visible && !over;
    ui.list.text = t && t.room ? t.peers.slice(0, 11).map(function (p) { return (p.n || "Player") + "   " + p.v + "%"; }).join("\n") : "";
    ui.mute.text = set.muted ? "Unmute mic" : "Mute mic";
    ui.range.text = set.range + "% of map";
    ui.team.text = "Teammates: " + (set.team ? "on" : "off");
    ui.auto.text = "Auto-open: " + (set.auto ? "on" : "off");
    if (details) {
      var L = ["Room: " + (code || "none") + "   Match ID: " + (match.id || "not readable") + "   Brokers: " + (linkUp() ? page.online : 0),
        "Names: " + who.names.slice().sort().join(", "),
        "Me: " + (who.me || "name not found") + "   hero " + (who.hero || "?") + "   " + (m && m.me ? (m.me.x * 100).toFixed(1) + ", " + (m.me.y * 100).toFixed(1) : "no position"),
        "Connection: " + (t && t.info || "none")];
      if (m && m.me) m.others.sort(function (a, b) { return a.dist - b.dist; }).slice(0, 7).forEach(function (o) {
        var owner = t && t.room ? t.peers.filter(function (p) { return p.i === o.n; })[0] : null;
        L.push((o.team || "unknown") + " icon " + o.n + ": " + o.dist.toFixed(1) + "% away, vol " + Math.round(o.vol * 100) + "%" + (owner ? " = " + owner.n : ""));
      });
      ui.details.text = L.join("\n");
      if (now() - lastLog > 10000) { lastLog = now(); log(L.join(" | ")); }
    }
  }
  function tick() {
    try { tick2(); } catch (e) { if (errors++ < 10) log("error: " + e + " " + (e && e.stack || "")); }
    $.Schedule(0.2, tick);
  }
  log("loaded");
  $.Schedule(1, tick);
})();
