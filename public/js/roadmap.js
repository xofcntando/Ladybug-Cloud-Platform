/**
 * Roadmap 2027 — the two features that ship in the code but stay locked until
 * an admin activates them.
 *
 * The page is deliberately honest about state. A locked feature shows its pitch
 * and a countdown and nothing else. An activated one shows a working demo built
 * from the account's own uptime history, labelled as a simulation, because both
 * features are read-only projections: nothing here starts, stops or restarts a bot.
 */
(function () {
  'use strict';

  var LAST_USER = null;
  var STATE = null;      // publicOverview() payload
  var OPEN = null;       // id of the demo currently expanded
  var DEMO = null;       // fetched demo payload for OPEN

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  function api(path, opts) {
    return fetch(path, Object.assign({ credentials: 'same-origin', headers: { 'content-type': 'application/json' } }, opts || {}))
      .then(function (r) {
        return r.json().then(function (j) {
          if (!r.ok) { var e = new Error(j && j.error ? j.error : 'Request failed'); e.status = r.status; e.body = j; throw e; }
          return j;
        });
      });
  }

  /* ------------------------------------------------------------ formatting */

  function countdown(f) {
    if (f.daysLeft == null) return '';
    if (f.daysLeft > 1) return f.daysLeft + ' days to go';
    if (f.daysLeft === 1) return 'tomorrow';
    if (f.daysLeft === 0) return 'today';
    return 'released';
  }

  function stateBadge(f) {
    if (f.state === 'live') return '<span class="rm-badge rm-live">● Live</span>';
    if (f.state === 'demo') return '<span class="rm-badge rm-demo">◆ Demo</span>';
    return '<span class="rm-badge rm-locked">🔒 Locked</span>';
  }

  function bandClass(band) {
    return band === 'critical' ? 'rm-crit' : band === 'high' ? 'rm-high' : band === 'moderate' ? 'rm-mod' : 'rm-low';
  }

  function ago(t) {
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 60) return mins + 'm ago';
    var h = Math.round(mins / 60);
    if (h < 24) return h + 'h ago';
    return Math.round(h / 24) + 'd ago';
  }

  /* ------------------------------------------------------------- page shell */

  function card(f) {
    var open = OPEN === f.id;
    var head = ''
      + '<div class="rm-card-head">'
      +   '<div class="rm-emoji">' + f.emoji + '</div>'
      +   '<div class="rm-title">'
      +     '<h2>' + esc(f.name) + '</h2>'
      +     '<p>' + esc(f.tagline) + ' · ships ' + esc(f.releaseDate) + '</p>'
      +   '</div>'
      +   '<div class="rm-badges">' + stateBadge(f)
      +     (f.daysLeft > 0 ? '<span class="rm-badge rm-when">' + esc(countdown(f)) + '</span>' : '')
      +   '</div>'
      + '</div>';

    var body = '<p class="rm-summary">' + esc(f.summary) + '</p>'
      + '<ul class="rm-bullets">' + f.bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>';

    var foot;
    if (!f.available) {
      foot = '<div class="rm-locked-note">🔒 ' + esc(f.lockedNote || 'Not activated yet.')
        + ' An admin turns this on — it is already built and tested, just held back until release.</div>';
    } else {
      foot = '<div class="rm-actions">'
        + '<button class="btn btn-primary" data-demo="' + f.id + '">' + (open ? 'Hide demonstration' : '▶ Open demonstration') + '</button>'
        + '<span class="rm-mode">' + (f.state === 'demo' ? 'Demonstration mode' : 'Live') + '</span>'
        + '</div>';
      if (f.demoNote) foot += '<p class="rm-demonote">' + esc(f.demoNote) + '</p>';
    }

    var panel = open ? '<div class="rm-panel" id="rmPanel"><div class="rm-skel">Loading demonstration…</div></div>' : '';

    return '<article class="rm-card' + (f.available ? '' : ' is-locked') + '" data-id="' + f.id + '">'
      + head + body + foot + panel + '</article>';
  }

  function shell() {
    var active = STATE ? STATE.active : 0;
    return ''
      + '<div class="app"><div class="wrap rm-wrap">'
      +   '<div class="app-head">'
      +     '<div><h1>Roadmap 2027</h1>'
      +       '<p>Two features are already built and tested. They stay switched off until an admin activates them.</p></div>'
      +     '<span class="rm-count">' + active + ' of ' + (STATE ? STATE.features.length : 2) + ' activated</span>'
      +   '</div>'
      +   '<div class="rm-banner">'
      +     '<b>How this works.</b> Both features ship in this codebase today. An admin decides when they go on, '
      +     'and whether they run as a demonstration or for real. Until then nobody can use them — not even on a paid plan.'
      +   '</div>'
      +   '<div class="rm-grid">' + (STATE ? STATE.features.map(card).join('') : '') + '</div>'
      + '</div></div>';
  }

  /* ------------------------------------------------------- forecast demo UI */

  function forecastPanel(d) {
    if (!d.bots.length) {
      return '<div class="rm-empty">No bots on this account yet. Add one and the forecast will score it.</div>';
    }
    var rows = d.bots.map(function (b) {
      var drivers = b.drivers.length
        ? '<ul class="rm-drivers">' + b.drivers.map(function (x) {
            return '<li><b>' + esc(x.label) + '</b><span>' + esc(x.detail) + '</span></li>';
          }).join('') + '</ul>'
        : '<p class="rm-muted">No risk signals found.</p>';
      return ''
        + '<div class="rm-bot ' + bandClass(b.band) + '">'
        +   '<div class="rm-bot-top">'
        +     '<div><b>' + esc(b.name) + '</b> <span class="rm-muted">' + esc(b.status) + ' · confidence ' + esc(b.confidence) + '</span></div>'
        +     '<div class="rm-risk"><span class="rm-risk-n">' + b.risk + '</span><small>/100</small></div>'
        +   '</div>'
        +   '<div class="rm-bar"><i style="width:' + b.risk + '%"></i></div>'
        +   '<div class="rm-bot-meta">'
        +     '<span>Last 6h <b>' + (b.uptimeRecent == null ? '—' : b.uptimeRecent + '%') + '</b></span>'
        +     '<span>Earlier <b>' + (b.uptimeEarlier == null ? '—' : b.uptimeEarlier + '%') + '</b></span>'
        +     '<span>Horizon <b>' + esc(b.horizon) + '</b></span>'
        +   '</div>'
        +   drivers
        +   '<div class="rm-action">→ ' + esc(b.action) + '</div>'
        + '</div>';
    }).join('');

    return ''
      + '<div class="rm-sum">'
      +   '<div><span>' + d.summary.total + '</span><small>bots scored</small></div>'
      +   '<div><span>' + d.summary.critical + '</span><small>critical</small></div>'
      +   '<div><span>' + d.summary.high + '</span><small>high risk</small></div>'
      +   '<div><span>' + d.summary.averageRisk + '</span><small>average risk</small></div>'
      + '</div>'
      + '<div class="rm-bots">' + rows + '</div>';
  }

  /* ------------------------------------------------------- autoheal demo UI */

  function autohealPanel(d) {
    var policy = '<div class="rm-policy">'
      + '<b>Playbook</b>'
      + '<span>up to ' + d.policy.maxAttempts + ' attempts</span>'
      + '<span>backoff ' + d.policy.backoffMinutes.join(' / ') + ' min</span>'
      + '<span>loop window ' + esc(d.policy.loopWindow) + '</span>'
      + '<span>escalates to ' + esc(d.policy.escalateTo) + '</span>'
      + '</div>';

    if (!d.bots.length) {
      return policy + '<div class="rm-empty">No bots on this account yet.</div>';
    }

    var runs = d.bots.map(function (r) {
      var steps = r.steps.map(function (s) {
        var ic = s.kind === 'detect' ? '⚠' : s.kind === 'restart' ? '↻' : s.kind === 'escalate' ? '🚨' : s.kind === 'skip' ? '✓' : '·';
        return '<li class="rm-step rm-' + s.kind + '">'
          + '<i>' + ic + '</i>'
          + '<div><b>' + esc(s.title) + '</b><span>' + esc(s.detail) + '</span></div>'
          + '<time>' + esc(ago(s.at)) + '</time>'
          + '</li>';
      }).join('');
      return '<div class="rm-run">'
        + '<div class="rm-run-head"><b>' + esc(r.name) + '</b>'
        + '<span class="rm-muted">' + r.crashes + ' crashes · ' + r.restarts + ' restarts · ' + r.escalations + ' escalations</span></div>'
        + '<ol class="rm-steps">' + steps + '</ol>'
        + '</div>';
    }).join('');

    return policy
      + '<div class="rm-sum">'
      +   '<div><span>' + d.summary.crashes + '</span><small>crashes replayed</small></div>'
      +   '<div><span>' + d.summary.restarts + '</span><small>restarts it would do</small></div>'
      +   '<div><span>' + d.summary.escalations + '</span><small>escalations</small></div>'
      +   '<div><span>' + d.summary.downtimeSavedMin + 'm</span><small>downtime avoided</small></div>'
      + '</div>'
      + runs;
  }

  /* ------------------------------------------------------------------ wiring */

  function paintPanel() {
    var host = document.getElementById('rmPanel');
    if (!host || !DEMO) return;
    var d = DEMO;
    var sim = d.demo
      ? '<div class="rm-sim">Simulation — this is a projection from your real history. Nothing was started, stopped or restarted.</div>'
      : '';
    host.innerHTML = sim + (OPEN === 'forecast' ? forecastPanel(d) : autohealPanel(d));
  }

  function loadDemo(id) {
    var host = document.getElementById('rmPanel');
    if (host) host.innerHTML = '<div class="rm-skel">Loading demonstration…</div>';
    api('/api/releases/' + id)
      .then(function (d) { DEMO = d; paintPanel(); })
      .catch(function (e) {
        if (host) host.innerHTML = '<div class="rm-empty">' + esc(e.message) + '</div>';
      });
  }

  function bind() {
    document.querySelectorAll('[data-demo]').forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.dataset.demo;
        if (OPEN === id) { OPEN = null; DEMO = null; }
        else { OPEN = id; DEMO = null; }
        render(LAST_USER);
        if (OPEN) loadDemo(OPEN);
      };
    });
  }

  function render(user) {
    var view = document.getElementById('view');
    if (!view) return;
    if (user) LAST_USER = user;
    if (!LAST_USER) { location.hash = '#/login'; return; }

    // Paint the shell first so the page never sits blank, then fill in state.
    view.innerHTML = shell();
    bind();

    api('/api/releases').then(function (s) {
      STATE = s;
      view.innerHTML = shell();
      bind();
      if (OPEN) loadDemo(OPEN);
    }).catch(function (e) {
      view.innerHTML = '<div class="app"><div class="wrap rm-wrap"><div class="rm-empty">'
        + esc(e.message) + '</div></div></div>';
    });
  }

  window.LBROADMAP = { render: render };
})();
