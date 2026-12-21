/*
 * Ladybug Cloud — Aurora / Command Center
 * ---------------------------------------------------------------------------
 * The advanced dashboard. One page that answers three questions in one glance:
 *
 *   1. Is my fleet healthy?      → a 0–100 score, with the factors behind it
 *   2. What changed?             → 24h uptime chart + 14-day activity chart
 *   3. What should I do next?    → a prioritised alert list with a fix link
 *
 * Everything is drawn from a single read-only call, `GET /api/insights`, and
 * every chart is hand-drawn on a canvas — no chart library, no CDN, no build
 * step. The page also hosts the Theme Studio (accent, density, motion) which
 * applies site-wide and is remembered in localStorage.
 *
 * Exposed as window.LBAURORA = { render, mountStudio, charts }.
 */
(function () {
  'use strict';

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var toast = function (m, k) {
    if (typeof window.toast === 'function') return window.toast(m, k);
    if (typeof toast === 'function') return window.toast(m, k);
  };
  var api = function (p, o) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 20000) : null;
    var opts = {
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      method: (o && o.method) || 'GET',
    };
    if (o && o.body) opts.body = JSON.stringify(o.body);
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(p, opts).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error((d && d.error) || 'Request failed (' + r.status + ')');
        return d;
      });
    }).catch(function (e) {
      if (e && e.name === 'AbortError') throw new Error('Request timed out');
      throw e;
    }).finally(function () { if (timer) clearTimeout(timer); });
  };

  var PREFS_KEY = 'lb_aurora_prefs';

  /* ------------------------------------------------------------- prefs */

  function loadPrefs() {
    try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (e) { /* private mode */ }
  }

  /** Apply the saved accent / density / motion to <html>. Called on every boot. */
  function applyPrefs() {
    var p = loadPrefs();
    var root = document.documentElement;
    if (p.accent) root.dataset.accent = p.accent; else delete root.dataset.accent;
    if (p.density) root.dataset.density = p.density; else delete root.dataset.density;
    if (p.motion === 'off') root.dataset.motion = 'off'; else delete root.dataset.motion;
  }

  var ACCENTS = [
    { id: '', label: 'Ladybug blue', css: 'linear-gradient(135deg,#4f7cff,#22d3ee)' },
    { id: 'cyan', label: 'Cyan', css: 'linear-gradient(135deg,#22d3ee,#4f7cff)' },
    { id: 'violet', label: 'Violet', css: 'linear-gradient(135deg,#a855f7,#f472b6)' },
    { id: 'mint', label: 'Mint', css: 'linear-gradient(135deg,#34d399,#22d3ee)' },
    { id: 'rose', label: 'Rose', css: 'linear-gradient(135deg,#f472b6,#a855f7)' },
    { id: 'amber', label: 'Amber', css: 'linear-gradient(135deg,#f0b43a,#f472b6)' },
  ];

  /* ----------------------------------------------------------- charts */

  /**
   * Draw a smooth area chart into a canvas.
   * @param {HTMLCanvasElement} cv
   * @param {Array<{t:number, v:number|null}>} points
   * @param {{color?:string, color2?:string, min?:number, max?:number, fill?:boolean}} opt
   */
  function areaChart(cv, points, opt) {
    if (!cv || !cv.getContext) return;
    opt = opt || {};
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth || 600;
    var h = cv.clientHeight || 190;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var pad = { l: 6, r: 6, t: 12, b: 18 };
    var iw = w - pad.l - pad.r;
    var ih = h - pad.t - pad.b;

    var vals = points.map(function (p) { return p.v; }).filter(function (v) { return v != null; });

    if (!vals.length) {
      ctx.fillStyle = 'rgba(96,119,171,.85)';
      ctx.font = '12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opt.empty || 'No samples yet', w / 2, h / 2);
      return;
    }
    var min = opt.min != null ? opt.min : Math.min.apply(null, vals.concat([0]));
    var max = opt.max != null ? opt.max : Math.max.apply(null, vals.concat([1]));
    if (max === min) max = min + 1;

    var X = function (i) { return pad.l + (points.length <= 1 ? iw / 2 : (i / (points.length - 1)) * iw); };
    var Y = function (v) { return pad.t + ih - ((v - min) / (max - min)) * ih; };

    // grid
    ctx.strokeStyle = 'rgba(140,180,255,.10)';
    ctx.lineWidth = 1;
    for (var g = 0; g <= 3; g++) {
      var gy = pad.t + (ih / 3) * g;
      ctx.beginPath();
      ctx.moveTo(pad.l, gy);
      ctx.lineTo(pad.l + iw, gy);
      ctx.stroke();
    }

    // split into runs of non-null values so gaps stay gaps
    var runs = [];
    var cur = [];
    points.forEach(function (p, i) {
      if (p.v == null) { if (cur.length) { runs.push(cur); cur = []; } }
      else cur.push({ i: i, v: p.v });
    });
    if (cur.length) runs.push(cur);

    var c1 = opt.color || '#4f7cff';
    var c2 = opt.color2 || '#22d3ee';

    runs.forEach(function (run) {
      if (!run.length) return;
      ctx.beginPath();
      run.forEach(function (p, k) {
        var x = X(p.i), y = Y(p.v);
        if (k === 0) ctx.moveTo(x, y);
        else {
          var px = X(run[k - 1].i), py = Y(run[k - 1].v);
          var cx = (px + x) / 2;
          ctx.bezierCurveTo(cx, py, cx, y, x, y);
        }
      });
      var stroke = ctx.createLinearGradient(pad.l, 0, pad.l + iw, 0);
      stroke.addColorStop(0, c1);
      stroke.addColorStop(1, c2);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      if (opt.fill !== false) {
        ctx.lineTo(X(run[run.length - 1].i), pad.t + ih);
        ctx.lineTo(X(run[0].i), pad.t + ih);
        ctx.closePath();
        var fill = ctx.createLinearGradient(0, pad.t, 0, pad.t + ih);
        fill.addColorStop(0, 'rgba(79,124,255,.30)');
        fill.addColorStop(1, 'rgba(79,124,255,0)');
        ctx.fillStyle = fill;
        ctx.fill();
      }

      // last point marker
      var last = run[run.length - 1];
      ctx.beginPath();
      ctx.arc(X(last.i), Y(last.v), 3.4, 0, Math.PI * 2);
      ctx.fillStyle = c2;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(X(last.i), Y(last.v), 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(34,211,238,.18)';
      ctx.fill();
    });

    // baseline labels
    ctx.fillStyle = 'rgba(96,119,171,.9)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    if (points.length) {
      ctx.textAlign = 'left';
      ctx.fillText(opt.leftLabel || '24h ago', pad.l, h - 14);
      ctx.textAlign = 'right';
      ctx.fillText(opt.rightLabel || 'now', pad.l + iw, h - 14);
    }
  }

  function barChart(cv, points, opt) {
    if (!cv || !cv.getContext) return;
    opt = opt || {};
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = cv.clientWidth || 600;
    var h = cv.clientHeight || 190;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var pad = { l: 6, r: 6, t: 12, b: 18 };
    var iw = w - pad.l - pad.r;
    var ih = h - pad.t - pad.b;
    var max = Math.max.apply(null, points.map(function (p) { return p.v || 0; }).concat([1]));
    if (max <= 1 && !points.some(function (p) { return p.v; })) {
      ctx.fillStyle = 'rgba(96,119,171,.85)';
      ctx.font = '12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(opt.empty || 'Nothing logged yet', w / 2, h / 2);
      return;
    }
    var n = points.length || 1;
    var gap = Math.max(3, iw / n * 0.32);
    var bw = (iw - gap * (n - 1)) / n;

    ctx.strokeStyle = 'rgba(140,180,255,.10)';
    for (var g = 0; g <= 3; g++) {
      var gy = pad.t + (ih / 3) * g;
      ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(pad.l + iw, gy); ctx.stroke();
    }

    points.forEach(function (p, i) {
      var bh = Math.max(2, ((p.v || 0) / max) * ih);
      var x = pad.l + i * (bw + gap);
      var y = pad.t + ih - bh;
      var grd = ctx.createLinearGradient(0, y, 0, pad.t + ih);
      grd.addColorStop(0, opt.color || '#a855f7');
      grd.addColorStop(1, 'rgba(168,85,247,.12)');
      ctx.fillStyle = grd;
      var r = Math.min(4, bw / 2);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, bw, bh, [r, r, 0, 0]);
      else ctx.rect(x, y, bw, bh);
      ctx.fill();
    });

    ctx.fillStyle = 'rgba(96,119,171,.9)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(opt.leftLabel || '14 days ago', pad.l, h - 14);
    ctx.textAlign = 'right';
    ctx.fillText(opt.rightLabel || 'today', pad.l + iw, h - 14);
  }

  /* ---------------------------------------------------------- counters */

  function countUp(el, to, suffix) {
    if (!el) return;
    var from = 0;
    var dur = 700;
    var t0 = performance.now();
    function step(t) {
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 3);
      var v = from + (to - from) * e;
      el.textContent = (to % 1 === 0 ? Math.round(v) : v.toFixed(1)) + (suffix || '');
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------- render */

  var CACHE = null;
  var LAST_USER = null;

  function kpi(k, v, d, cls, suffix) {
    return '<div class="os-kpi ' + (cls || '') + '">' +
      '<div class="k">' + esc(k) + '</div>' +
      '<div class="v" data-count="' + esc(v) + '" data-suffix="' + esc(suffix || '') + '">0</div>' +
      '<div class="d">' + d + '</div>' +
      '</div>';
  }

  function sevIcon(s) {
    return s === 'critical' ? '&#9888;' : s === 'warn' ? '&#9888;' : '&#8505;';
  }

  function when(ts) {
    if (!ts) return '';
    var s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return Math.floor(s / 3600) + 'h';
    return Math.floor(s / 86400) + 'd';
  }

  function shell(data) {
    var t = data.totals;
    var h = data.health;
    var up = t.avgUptime;
    var upCls = up == null ? '' : up >= 98 ? 'good' : up >= 90 ? '' : 'warn';
    var runCls = t.running === t.bots && t.bots > 0 ? 'good' : t.running === 0 ? 'bad' : 'warn';

    var alertsHtml = data.alerts.length
      ? data.alerts.map(function (a) {
          return '<div class="os-alert ' + a.severity + '">' +
            '<div class="dot">' + sevIcon(a.severity) + '</div>' +
            '<div><div class="t">' + esc(a.title) + '</div><div class="d">' + esc(a.detail) + '</div></div>' +
            '<a class="go" href="' + esc(a.href) + '">' + esc(a.action) + '</a>' +
            '</div>';
        }).join('')
      : '<div class="os-empty" style="padding:26px"><h3>Nothing needs you</h3><p>No crashes, no missing sessions, no billing surprises.</p></div>';

    var fleetHtml = data.fleet.length
      ? data.fleet.map(function (b) {
          var pill = b.running ? 'run' : b.status === 'crashed' ? 'crash' : 'stop';
          var label = b.running ? 'Live' : b.status === 'crashed' ? 'Crashed' : 'Stopped';
          var upPct = b.uptime24 == null ? null : b.uptime24;
          return '<div class="os-bot">' +
            '<div class="os-bot-top">' +
              '<div class="os-bot-ava">' + esc((b.name || '?').trim().charAt(0).toUpperCase()) + '</div>' +
              '<div style="min-width:0"><div class="os-bot-name">' + esc(b.name) + '</div>' +
              '<div class="os-bot-sub">' + (b.guardian ? 'Parental device' : 'WhatsApp bot') + '</div></div>' +
              '<span class="os-pill ' + pill + '">' + label + '</span>' +
            '</div>' +
            '<div class="os-bot-stats">' +
              '<div><div class="k">Uptime</div><div class="v">' + (upPct == null ? '&mdash;' : upPct + '%') + '</div></div>' +
              '<div><div class="k">Restarts</div><div class="v">' + b.restarts + '</div></div>' +
              '<div><div class="k">Memory</div><div class="v">' + (b.resources && b.resources.memMB ? Math.round(b.resources.memMB) + 'M' : '&mdash;') + '</div></div>' +
            '</div>' +
            '<div class="os-bot-bar"><i style="width:' + (upPct == null ? 0 : Math.max(3, upPct)) + '%"></i></div>' +
            '<div style="display:flex;gap:8px;margin-top:12px">' +
              '<a class="btn btn-sm" href="#/web?bot=' + encodeURIComponent(b.id) + '">Console</a>' +
              '<a class="btn btn-sm btn-ghost" href="#/dashboard">Manage</a>' +
            '</div>' +
          '</div>';
        }).join('')
      : '<div class="os-empty" style="grid-column:1/-1"><h3>No bots yet</h3><p>Create one and the Command Center fills itself in.</p><a class="btn btn-primary" href="#/dashboard" style="margin-top:12px">Create a bot</a></div>';

    var feedHtml = data.activity.length
      ? data.activity.map(function (i) {
          return '<div class="os-feed-item">' +
            '<div class="pip"></div>' +
            '<div><div class="tt">' + esc(i.title || i.type || 'Event') + '</div>' +
            (i.detail ? '<div class="dd">' + esc(String(i.detail).slice(0, 110)) + '</div>' : '') + '</div>' +
            '<div class="when">' + when(i.t) + '</div>' +
          '</div>';
        }).join('')
      : '<div class="os-empty" style="padding:22px"><p>Nothing logged yet.</p></div>';

    var usageHtml = '';
    if (data.usage && data.usage.meters) {
      usageHtml = Object.keys(data.usage.meters).map(function (k) {
        var m = data.usage.meters[k] || {};
        var pct = Math.min(100, m.pct || 0);
        return '<div class="os-factor">' +
          '<span class="lbl">' + esc(k) + '</span>' +
          '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
          '<span class="num">' + (m.used != null ? m.used : 0) + '/' + (m.cap != null ? m.cap : '&infin;') + '</span>' +
          '</div>';
      }).join('');
    }

    return '' +
    '<div class="os">' +
      '<aside class="os-side">' +
        '<div class="os-side-label">Command</div>' +
        '<a href="#/command" class="on"><span class="os-ico">&#9632;</span> Overview</a>' +
        '<a href="#/dashboard"><span class="os-ico">&#128225;</span> Bots</a>' +
        '<a href="#/web"><span class="os-ico">&#128172;</span> Console</a>' +
        '<a href="#/status"><span class="os-ico">&#128200;</span> Uptime</a>' +
        '<a href="#/plans"><span class="os-ico">&#128202;</span> Plan &amp; usage</a>' +
        '<a href="#/activity"><span class="os-ico">&#128276;</span> Activity</a>' +
        '<div class="os-side-label">Account</div>' +
        '<a href="#/security"><span class="os-ico">&#128274;</span> Security</a>' +
        '<a href="#/developers"><span class="os-ico">&#129513;</span> Developers</a>' +
        '<a href="#/settings"><span class="os-ico">&#9881;</span> Settings</a>' +
        '<div class="os-side-foot">' +
          '<b>' + esc(data.user.plan) + ' plan</b>' +
          esc(data.billing.coins) + ' coins &middot; ' + esc(data.billing.mode) +
        '</div>' +
      '</aside>' +

      '<div class="os-main">' +
        '<header class="os-head">' +
          '<div>' +
            '<h1>Command Center</h1>' +
            '<p>Everything about <b>' + esc(data.user.username) + '</b>&rsquo;s fleet, in one screen.</p>' +
          '</div>' +
          '<div class="os-head-actions">' +
            '<button class="btn btn-sm" id="osLive" aria-pressed="false">Live: off</button>' +
            '<button class="btn btn-sm" id="osRefresh">Refresh</button>' +
            '<button class="btn btn-sm" id="osPalette">&#8984; K &middot; Search</button>' +
            '<a class="btn btn-sm btn-primary" href="#/dashboard">New bot</a>' +
          '</div>' +
        '</header>' +

        '<div class="os-kpis">' +
          kpi('Health', h.score, '<span class="' + (h.score >= 80 ? 'up' : 'down') + '">grade ' + esc(h.grade) + '</span> &middot; live score', h.score >= 80 ? 'good' : h.score >= 60 ? 'warn' : 'bad') +
          kpi('Bots online', t.running, t.bots + ' total &middot; limit ' + t.botLimit, runCls) +
          kpi('Uptime 24h', up == null ? 0 : up, up == null ? 'no samples yet' : 'across every bot', upCls, up == null ? '' : '%') +
          kpi('Crashes', t.crashes24h, t.crashes24h ? 'in the last 24 hours' : 'clean day', t.crashes24h ? 'bad' : 'good') +
          kpi('Memory', t.memMB == null ? 0 : t.memMB, 'resident across the fleet', '', ' MB') +
        '</div>' +

        '<div class="os-hero">' +
          '<section class="os-card">' +
            '<div class="os-card-h"><h3>Fleet health</h3><span class="os-tag">' + esc(h.grade) + '</span></div>' +
            '<div class="os-gauge">' +
              '<div class="os-gauge-ring" style="--pct:' + h.score + '">' +
                '<div class="os-gauge-in"><div class="n" data-count="' + h.score + '">0</div><div class="g">/ 100</div></div>' +
              '</div>' +
              '<div class="os-gauge-cap">' + (h.score >= 85 ? 'Running beautifully' : h.score >= 65 ? 'Mostly fine — a few fixes' : 'Needs attention') + '</div>' +
            '</div>' +
            '<div class="os-factors">' +
              h.factors.map(function (f) {
                return '<div class="os-factor">' +
                  '<span class="lbl">' + esc(f.label) + '</span>' +
                  '<span class="bar"><i style="width:' + Math.round(f.score * 100) + '%"></i></span>' +
                  '<span class="num">' + Math.round(f.score * 100) + '</span>' +
                  '</div>';
              }).join('') +
            '</div>' +
          '</section>' +

          '<section class="os-card">' +
            '<div class="os-card-h"><h3>Uptime &mdash; last 24 hours</h3><span class="sub">every bot, hourly</span></div>' +
            '<div class="os-chart-wrap"><canvas class="os-chart" id="osUpChart"></canvas></div>' +
            '<div class="os-chart-legend"><span><i style="background:linear-gradient(90deg,#4f7cff,#22d3ee)"></i>uptime %</span>' +
            '<span><i style="background:rgba(140,180,255,.2)"></i>100% line</span></div>' +
          '</section>' +
        '</div>' +

        '<section class="os-card">' +
          '<div class="os-card-h"><h3>Needs your attention</h3><span class="os-tag">' + data.alerts.length + '</span></div>' +
          '<div class="os-alerts">' + alertsHtml + '</div>' +
        '</section>' +

        '<section class="os-card">' +
          '<div class="os-card-h"><h3>Your fleet</h3>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              (t.bots ? '<button class="btn btn-sm" data-fleet="start">Start all</button>' +
                        '<button class="btn btn-sm" data-fleet="restart">Restart all</button>' +
                        '<button class="btn btn-sm" data-fleet="stop">Stop all</button>' : '') +
              '<button class="btn btn-sm btn-ghost" id="osExport">Export</button>' +
            '</div>' +
          '</div>' +
          '<div class="os-fleet">' + fleetHtml + '</div>' +
        '</section>' +

        '<div class="os-hero" style="grid-template-columns:minmax(0,1fr) minmax(260px,340px)">' +
          '<section class="os-card">' +
            '<div class="os-card-h"><h3>Activity &mdash; 14 days</h3><span class="sub">events per day</span></div>' +
            '<div class="os-chart-wrap"><canvas class="os-chart" id="osActChart"></canvas></div>' +
            '<div class="os-card-h" style="margin:16px 0 10px"><h3 style="font-size:13px">Latest</h3><a class="sub" href="#/activity">See all</a></div>' +
            '<div class="os-feed">' + feedHtml + '</div>' +
          '</section>' +

          '<section class="os-card">' +
            '<div class="os-card-h"><h3>Theme studio</h3><span class="os-tag">live</span></div>' +
            '<div class="os-studio" id="osStudio"></div>' +
            (usageHtml ? '<div class="os-card-h" style="margin:18px 0 10px"><h3 style="font-size:13px">This month</h3><span class="sub">' + esc(data.usage.monthLabel || '') + '</span></div><div class="os-factors">' + usageHtml + '</div>' : '') +
          '</section>' +
        '</div>' +

        '<section class="os-card">' +
          '<div class="os-card-h"><h3>Quick actions</h3><span class="sub">keyboard: press ? anywhere</span></div>' +
          '<div class="os-actions">' +
            '<a class="os-action" href="#/dashboard"><span class="ic">&#9889;</span><span class="lb">Start a bot</span><span class="hint">Bring one online</span></a>' +
            '<a class="os-action" href="#/web"><span class="ic">&#128172;</span><span class="lb">Open console</span><span class="hint">Chats, groups, status</span></a>' +
            '<a class="os-action" href="#/pay"><span class="ic">&#129689;</span><span class="lb">Claim coins</span><span class="hint">Free daily hosting</span></a>' +
            '<a class="os-action" href="#/plans"><span class="ic">&#128202;</span><span class="lb">Plan &amp; usage</span><span class="hint">Meters and invoices</span></a>' +
            '<a class="os-action" href="#/security"><span class="ic">&#128274;</span><span class="lb">Turn on 2FA</span><span class="hint">Protect the account</span></a>' +
            '<a class="os-action" href="#/developers"><span class="ic">&#129513;</span><span class="lb">API keys</span><span class="hint">Automate everything</span></a>' +
          '</div>' +
        '</section>' +
      '</div>' +
    '</div>';
  }

  /* ------------------------------------------------------------- studio */

  function mountStudio(host) {
    if (!host) return;
    var p = loadPrefs();
    var accent = p.accent || '';
    var density = p.density || 'compact';
    var motion = p.motion || 'on';

    host.innerHTML =
      '<div><div class="os-side-label" style="padding:0 0 8px">Accent</div>' +
      '<div class="os-swatches">' +
        ACCENTS.map(function (a) {
          return '<button class="os-swatch ' + (a.id === accent ? 'on' : '') + '" data-accent="' + a.id +
            '" title="' + esc(a.label) + '" aria-label="' + esc(a.label) + '" style="background:' + a.css + '"></button>';
        }).join('') +
      '</div></div>' +
      '<div><div class="os-side-label" style="padding:0 0 8px">Density</div>' +
        '<div class="os-seg" data-seg="density">' +
          '<button data-v="compact" class="' + (density === 'compact' ? 'on' : '') + '">Compact</button>' +
          '<button data-v="comfort" class="' + (density === 'comfort' ? 'on' : '') + '">Comfort</button>' +
        '</div></div>' +
      '<div><div class="os-side-label" style="padding:0 0 8px">Motion</div>' +
        '<div class="os-seg" data-seg="motion">' +
          '<button data-v="on" class="' + (motion === 'on' ? 'on' : '') + '">On</button>' +
          '<button data-v="off" class="' + (motion === 'off' ? 'on' : '') + '">Reduced</button>' +
        '</div></div>' +
      '<div class="os-side-foot" style="margin:0">Saved on this device. Applies to every page.</div>';

    host.querySelectorAll('.os-swatch').forEach(function (b) {
      b.onclick = function () {
        var v = b.dataset.accent;
        host.querySelectorAll('.os-swatch').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        var prefs = loadPrefs();
        prefs.accent = v;
        savePrefs(prefs);
        applyPrefs();
        if (toast) toast('Accent updated');
      };
    });

    host.querySelectorAll('.os-seg').forEach(function (seg) {
      seg.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          seg.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          var prefs = loadPrefs();
          prefs[seg.dataset.seg] = b.dataset.v;
          savePrefs(prefs);
          applyPrefs();
        };
      });
    });
  }

  /* ------------------------------------------------------- fleet actions */

  var LIVE = false;
  var liveTimer = null;

  function startLive() {
    stopLive();
    liveTimer = setInterval(function () {
      if (document.visibilityState === 'visible' && location.hash.indexOf('/command') !== -1) render();
    }, 30000);
  }
  function stopLive() {
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = null;
  }

  async function fleetAction(action, btn) {
    var label = { start: 'Start', stop: 'Stop', restart: 'Restart' }[action] || action;
    if (action === 'stop' && !confirm('Stop every bot on this account?')) return;
    var old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '&middot;&middot;&middot;';
    try {
      var ids = (CACHE && CACHE.fleet ? CACHE.fleet : []).map(function (b) { return b.id; });
      var r = await api('/api/bots/bulk', { method: 'POST', body: { action: action, ids: ids } });
      var failed = (r.results || []).filter(function (x) { return !x.ok; });
      if (toast) toast(failed.length ? label + ': ' + r.succeeded + ' done, ' + r.failed + ' failed' : label + ': ' + r.succeeded + ' bot(s)',
                       failed.length ? 'err' : 'ok');
      setTimeout(render, 900);
    } catch (e) {
      if (toast) toast(e.message || 'Action failed', 'err');
      btn.disabled = false;
      btn.innerHTML = old;
    }
  }

  /* ------------------------------------------------------------- render */

  async function render(user) {
    var view = document.getElementById('view');
    if (!view) return;
    // `state` is a top-level const in app.js, so it is NOT a window property —
    // the router passes the user in explicitly instead of us guessing.
    if (user) LAST_USER = user;
    var me = user || LAST_USER || (window.state && window.state.user) || null;
    if (!me) { location.hash = '#/login'; return; }

    view.innerHTML =
      '<div class="os"><div></div><div class="os-main">' +
      '<div class="os-skel" style="height:64px"></div>' +
      '<div class="os-kpis">' +
        '<div class="os-skel" style="height:104px"></div><div class="os-skel" style="height:104px"></div>' +
        '<div class="os-skel" style="height:104px"></div><div class="os-skel" style="height:104px"></div>' +
      '</div>' +
      '<div class="os-skel" style="height:300px"></div>' +
      '</div></div>';

    var data;
    try {
      data = await api('/api/insights');
    } catch (e) {
      view.innerHTML = '<div class="os"><div></div><div class="os-main"><div class="os-empty">' +
        '<h3>Could not load insights</h3><p>' + esc(e.message) + '</p>' +
        '<button class="btn btn-primary" onclick="location.reload()" style="margin-top:12px">Try again</button>' +
        '</div></div></div>';
      return;
    }
    CACHE = data;
    view.innerHTML = shell(data);

    // animated numbers
    view.querySelectorAll('[data-count]').forEach(function (el) {
      var n = Number(el.dataset.count) || 0;
      countUp(el, n, el.dataset.suffix || '');
    });

    // charts
    var upPts = (data.series.uptime || []).map(function (p) { return { t: p.t, v: p.pct }; });
    areaChart(document.getElementById('osUpChart'), upPts, { min: 0, max: 100, empty: 'No uptime samples yet \u2014 start a bot and check back in a few minutes' });
    var actPts = (data.series.activity || []).map(function (p) { return { t: p.t, v: p.n }; });
    barChart(document.getElementById('osActChart'), actPts, { color: '#a855f7', empty: 'No activity logged yet' });

    // studio + header buttons
    mountStudio(document.getElementById('osStudio'));
    var rf = document.getElementById('osRefresh');
    if (rf) rf.onclick = function () { render(); if (toast) toast('Refreshed'); };
    var pal = document.getElementById('osPalette');
    if (pal) pal.onclick = function () { if (window.LBPAL) window.LBPAL.toggle(); };

    // Fleet-wide actions, reusing the existing bulk endpoint.
    view.querySelectorAll('[data-fleet]').forEach(function (b) {
      b.onclick = function () { fleetAction(b.dataset.fleet, b); };
    });

    // Export the whole insight payload as a JSON file — handy for support.
    var ex = document.getElementById('osExport');
    if (ex) ex.onclick = function () {
      try {
        var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'ladybug-insights-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
        if (toast) toast('Report downloaded');
      } catch (e) { if (toast) toast('Could not export', 'err'); }
    };

    // Live mode: re-render every 30s while the tab is visible.
    var liveBtn = document.getElementById('osLive');
    if (liveBtn) {
      liveBtn.onclick = function () {
        LIVE = !LIVE;
        liveBtn.textContent = 'Live: ' + (LIVE ? 'on' : 'off');
        liveBtn.setAttribute('aria-pressed', LIVE ? 'true' : 'false');
        liveBtn.classList.toggle('btn-primary', LIVE);
        if (LIVE) startLive(); else stopLive();
      };
      if (LIVE) { liveBtn.textContent = 'Live: on'; liveBtn.classList.add('btn-primary'); startLive(); }
    }

    // redraw on resize (debounced)
    var t;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        areaChart(document.getElementById('osUpChart'), upPts, { min: 0, max: 100, empty: 'No uptime samples yet \u2014 start a bot and check back in a few minutes' });
        barChart(document.getElementById('osActChart'), actPts, { color: '#a855f7', empty: 'No activity logged yet' });
      }, 180);
    }, { once: true });
  }

  /* --------------------------------------------------------- shortcuts */

  var KEYMAP = { c: '#/command', d: '#/dashboard', w: '#/web', p: '#/plans', a: '#/activity', s: '#/settings', y: '#/pay' };
  var pendingG = false;

  document.addEventListener('keydown', function (e) {
    var tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || (e.target && e.target.isContentEditable)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'g') { pendingG = true; setTimeout(function () { pendingG = false; }, 900); return; }
    if (pendingG && KEYMAP[e.key]) {
      pendingG = false;
      location.hash = KEYMAP[e.key];
      e.preventDefault();
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      var lines = Object.keys(KEYMAP).map(function (k) { return 'g then ' + k + '  →  ' + KEYMAP[k]; }).join('\n');
      alert('Ladybug shortcuts\n\nCtrl/⌘ K  open the command palette\n' + lines);
    }
  });

  /* ------------------------------------------------------- nav "More" menu */

  // <details> gives us the open/close behaviour for free, but it does not
  // dismiss itself when you click elsewhere or pick a link. Wire that up once.
  document.addEventListener('click', function (e) {
    var more = document.getElementById('navMore');
    if (!more || !more.open) return;
    if (more.contains(e.target)) {
      if (e.target.closest('.nav-more-menu a')) more.open = false;
      return;
    }
    more.open = false;
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var more = document.getElementById('navMore');
    if (more && more.open) { more.open = false; more.querySelector('summary').focus(); }
  });

  /* --------------------------------------------------------------- boot */

  applyPrefs();
  window.addEventListener('storage', function (e) { if (e.key === PREFS_KEY) applyPrefs(); });

  window.LBAURORA = {
    render: render,
    mountStudio: mountStudio,
    applyPrefs: applyPrefs,
    charts: { area: areaChart, bars: barChart },
    get data() { return CACHE; },
  };
})();
