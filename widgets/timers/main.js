// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Mise en Place's theme, icons and the units helpers, shared by every widget in the pack.
var MP = (function () {
  var root = document.documentElement;
  function theme(f) {
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--acc', f.accent || '#C8402C');
    set('--s', String((+f.textSize || 100) / 100));
    set('--pa', String((f.plateOpacity == null ? 96 : +f.plateOpacity) / 100));
  }
  Kit.onFields(theme);

  var paths = {
    follow: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
    sub: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
    paid: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5v9M9.6 10.4c0-1.6 4.8-1.6 4.8 0S9.6 12.4 9.6 14s4.8 1.6 4.8 0',
    coin: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5v9',
    cheer: 'M12 3l8 6-8 12L4 9zM4 9h16M9 9l3 12 3-12',
    raid: 'M5 21V4M5 5h13l-3 4.5 3 4.5H5',
    redeem: 'M4 11h16v9H4zM3 7.5h18V11H3zM12 7.5V20M12 7.5C8.5 7.5 8 3.5 11 4.5c1 .5 1 3 1 3zM12 7.5c3.5 0 4-4 1-3-1 .5-1 3-1 3z',
    bell: 'M12 3a1 1 0 0 1 1 1v1.1A6 6 0 0 1 18 11v4l2 2.5H4L6 15v-4a6 6 0 0 1 5-5.9V4a1 1 0 0 1 1-1zM10 20a2 2 0 0 0 4 0',
    chat: 'M4 5h16v11H11l-4 4v-4H4z'
  };
  function icon(name, size, stroke, w) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="' + (stroke || 'currentColor') + '" stroke-width="' + (w || 1.9) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + (paths[name] || '') + '"/></svg>';
  }
  var NAMES = ['#B03423', '#2F5F7A', '#3F6B2E', '#7D5200', '#6A2F7A', '#8A2B45'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  // what an order says: "follow", "sub, 7 mo.", "$12.00", "500 bits", "raid, 84"
  function what(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return 'follow';
      case 'sub': return a ? 'sub, ' + a.replace(/ months?$/, ' mo.') : 'sub';
      case 'paid': return a || 'tip';
      case 'cheer': return a || 'cheer';
      case 'raid': return 'raid, ' + (e.kind.viewers || 0);
      case 'redeem': return 'redeem';
      default: return '';
    }
  }
  // units: "{200 g|7 oz}" in a line is the metric amount, then the US one; "Name | 200 g | 7 oz"
  // for an ingredient. The Units setting picks.
  function us() { return Kit.fields().units === 'us'; }
  function pick(text) {
    return String(text || '').replace(/\{([^{}|]*)\|([^{}]*)\}/g, function (_, m, u) { return us() ? u : m; });
  }
  function lines(text, max) {
    return String(text || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, max);
  }
  return { icon: icon, nameColour: nameColour, what: what, pick: pick, lines: lines, us: us };
})();

// Mise en Place kitchen timers: up to four at once. Lines of "name, minutes"; a button each
// (start, pause, reset once it has rung). Each timer's state is kept in Lightair's storage
// (t1..t4: running, endAt, remaining), so they keep going when the page reloads.
function defs() {
  return MP.lines(Kit.fields().timers, 4).map(function (l) {
    var i = l.lastIndexOf(','), name = i >= 0 ? l.slice(0, i).trim() : l, m = i >= 0 ? parseFloat(l.slice(i + 1)) : 5;
    return { name: name || 'Timer', ms: Math.max(1, m > 0 ? m : 5) * 60000 };
  });
}
function stateOf(i, d, now) {
  var s = Kit.get('t' + (i + 1), null) || {}, ms, kind;
  if (s.running && s.endAt) { ms = s.endAt - now; kind = ms <= 0 ? 'done' : 'run'; }
  else if (s.remaining != null) { ms = s.remaining; kind = ms <= 0 ? 'done' : 'pause'; }
  else { ms = d.ms; kind = 'ready'; }
  return { ms: Math.max(0, ms), kind: kind };
}
var LABEL = { run: 'running', done: 'done, ring!', pause: 'paused', ready: 'ready' };
function draw() {
  var f = Kit.fields(), now = Date.now(), reduce = document.documentElement.classList.contains('reduce-motion');
  document.getElementById('title').textContent = f.title || 'Kitchen timers';
  document.getElementById('rows').innerHTML = defs().map(function (d, i) {
    var s = stateOf(i, d, now), frac = Math.max(0, Math.min(1, 1 - s.ms / d.ms));
    var col = s.kind === 'done' ? '#FF8A73' : '#F4F1E8';
    return '<div class="tr ' + s.kind + '"><div class="bellw">' + MP.icon('bell', 42, col, 1.7) + '</div><div class="mid"><div class="ch nm ell">' + Kit.esc(d.name) +
      '</div><div class="st"><span class="stag ' + s.kind + '">' + (reduce && s.kind === 'done' ? 'done' : LABEL[s.kind]) + '</span><div class="bar"><i style="width:' + Math.round(frac * 100) + '%"></i></div></div></div>' +
      '<div class="ch tm">' + (reduce && s.kind === 'done' ? 'DONE' : clk(Math.ceil(s.ms / 1000))) + '</div></div>';
  }).join('');
}
lightair.on('button', function (name) {
  var ds = defs(), now = Date.now(), m = /^t(\d)$/.exec(name);
  if (m && ds[+m[1] - 1]) {
    var i = +m[1] - 1, st = stateOf(i, ds[i], now), key = 't' + (i + 1);
    if (st.kind === 'run') Kit.put(key, { running: false, remaining: st.ms });
    else if (st.kind === 'done') Kit.put(key, null);
    else Kit.put(key, { running: true, endAt: now + st.ms });
  }
  if (name === 'resetAll') for (var j = 1; j <= 4; j++) Kit.put('t' + j, null);
  draw();
});
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 250);

// minutes always two digits: 04:32
function clk(s) { var c = Kit.clock(s); return /^\d:/.test(c) ? "0" + c : c; }
