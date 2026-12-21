/* =====================================================================
   Ladybug Cloud — BETA EXPERIENCE runtime  ·  v1.4.0-beta.1
   ---------------------------------------------------------------------
   One small, dependency-free script that turns "the site has a beta skin"
   into "the product is a beta programme":

     · marks the document as beta (html[data-beta="1"]) for CSS hooks
     · a dismissible beta ribbon at the top of every marketing/console page
     · a first-run welcome sheet that explains what beta means here
     · a floating feedback launcher that files a prefilled GitHub issue
     · window.LB_BETA — version, channel, build stamp, and the openers

   Rules it follows:
     - never runs inside the installed app or the full-screen WhatsApp client
     - never blocks the page: it waits for DOMContentLoaded, injects after paint
     - every dismissal is remembered per device in localStorage
     - every string is set with textContent; no untrusted innerHTML
   ===================================================================== */
(function () {
  'use strict';

  var VERSION = '1.4.0-beta.1';
  var CHANNEL = 'beta';
  var REPO = 'xofcntando/Ladybug-Cloud-Platform';
  var ISSUES = 'https://github.com/' + REPO + '/issues/new';
  var KEY_RIBBON = 'lb.beta.ribbon.v140';
  var KEY_WELCOME = 'lb.beta.welcome.v140';

  if (window.LB_BETA && window.LB_BETA.__ready) return;

  /* ---------------------------------------------------------- tiny helpers */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function store(key) {
    return {
      get: function () {
        try { return localStorage.getItem(key); } catch (e) { return null; }
      },
      set: function (v) {
        try { localStorage.setItem(key, v); } catch (e) {}
      }
    };
  }
  function isChromeFree() {
    var html = document.documentElement;
    var body = document.body;
    return (
      html.getAttribute('data-app') === '1' ||
      html.getAttribute('data-appweb') === '1' ||
      (body && body.getAttribute('data-page') === '/web') ||
      /(^|\/)web(\/|$)/.test(location.hash.replace(/^#\/?/, ''))
    );
  }
  function buildStamp() {
    return (window.LB_BUILD || 'dev').slice(0, 40);
  }
  function issueUrl(kind, body) {
    var title = '[beta] ' + (kind || 'Feedback') + ' · v' + VERSION;
    var text =
      (body ? body + '\n\n---\n' : '') +
      '**Channel:** ' + CHANNEL + ' v' + VERSION + '\n' +
      '**Page:** ' + location.pathname + location.hash + '\n' +
      '**Build:** ' + buildStamp() + '\n' +
      '**When:** ' + new Date().toISOString() + '\n' +
      '**Browser:** ' + navigator.userAgent + '\n';
    return ISSUES + '?labels=beta-feedback&title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(text);
  }

  /* ------------------------------------------------------------- the ribbon */
  function ribbon() {
    var s = store(KEY_RIBBON);
    if (s.get() === 'off') return null;

    var bar = el('div', 'bx-ribbon');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Beta programme notice');

    bar.appendChild(el('span', 'bx-ribbon-dot'));
    bar.appendChild(el('strong', null, 'Beta'));

    var txt = el('span', 'bx-ribbon-text');
    txt.appendChild(document.createTextNode('You are on the '));
    txt.appendChild(el('b', null, 'beta channel'));
    txt.appendChild(document.createTextNode(' — everything is live, some things may still change.'));
    bar.appendChild(txt);

    var whats = el('button', 'bx-ribbon-act', "What's new");
    whats.type = 'button';
    whats.addEventListener('click', function () { openWelcome(true); });
    bar.appendChild(whats);

    var fb = el('button', 'bx-ribbon-act', 'Send feedback');
    fb.type = 'button';
    fb.addEventListener('click', openFeedback);
    bar.appendChild(fb);

    var close = el('button', 'bx-ribbon-close', '\u00d7');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss beta notice');
    close.addEventListener('click', function () {
      s.set('off');
      bar.remove();
    });
    bar.appendChild(close);
    return bar;
  }

  /* ------------------------------------------------------ the welcome sheet */
  var HIGHLIGHTS = [
    ['\ud83e\uddea', 'A calmer, deeper console', 'Indigo ink, violet brand and amber beta accents — one visual language from the landing page to the last panel.'],
    ['\u26a1', 'Faster surfaces', 'Glass headers, hairline focus rings and a single accent system instead of five competing ones.'],
    ['\ud83e\udd16', 'AI that stays on-brand', 'Ladybug Brain, the Business Agent and auto-replies all speak in the same beta voice.'],
    ['\ud83d\udee1\ufe0f', 'Beta means guarded', 'Every beta feature ships behind a pass or an admin gate — nothing turns itself on.'],
    ['\ud83d\udce3', 'Your feedback steers it', 'The button in the corner files a prefilled issue with the build stamp attached.']
  ];

  var openLayer = null;

  function onKey(e) {
    if (e.key === 'Escape') close();
  }
  function close() {
    if (!openLayer) return;
    openLayer.remove();
    openLayer = null;
    document.removeEventListener('keydown', onKey);
  }
  function sheetShell(label) {
    var back = el('div', 'bx-back');
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-label', label);
    var sheet = el('div', 'bx-sheet');
    sheet.tabIndex = -1;
    sheet.style.outline = 'none';
    back.appendChild(sheet);
    back.addEventListener('mousedown', function (e) { if (e.target === back) close(); });
    return { back: back, sheet: sheet };
  }
  function mount(layer) {
    close();
    document.body.appendChild(layer.back);
    openLayer = layer.back;
    document.addEventListener('keydown', onKey);
    var sheet = layer.back.querySelector('.bx-sheet');
    if (sheet) setTimeout(function () { try { sheet.focus({ preventScroll: true }); } catch (e) {} }, 40);
  }

  function openWelcome(force) {
    if (!force && isChromeFree()) return;
    var s = store(KEY_WELCOME);
    var L = sheetShell('Welcome to the Ladybug Cloud beta');
    var sh = L.sheet;

    var kicker = el('span', 'bx-sheet-kicker');
    kicker.appendChild(el('span', null, '\u25cf'));
    kicker.appendChild(document.createTextNode(' Beta channel · v' + VERSION));
    sh.appendChild(kicker);

    sh.appendChild(el('h2', null, 'Everything you use, now on the beta channel'));
    sh.appendChild(el('p', 'bx-sheet-lead',
      'This build is the beta experience end to end: the new identity, the calmer console, the AI surfaces and the beta programme around them. It is live and it is real — treat it as software that is still being tuned, not as a demo.'));

    var ul = el('ul', 'bx-list');
    HIGHLIGHTS.forEach(function (h) {
      var li = el('li');
      li.appendChild(el('span', 'bx-ico', h[0]));
      var box = el('div');
      box.appendChild(el('b', null, h[1]));
      box.appendChild(el('span', null, h[2]));
      li.appendChild(box);
      ul.appendChild(li);
    });
    sh.appendChild(ul);

    var foot = el('div', 'bx-sheet-foot');
    var fb = el('button', 'bx-btn', 'Send feedback');
    fb.type = 'button';
    fb.addEventListener('click', function () { close(); openFeedback(); });
    var go = el('button', 'bx-btn bx-btn-beta', 'Explore the beta');
    go.type = 'button';
    go.addEventListener('click', function () { s.set('seen'); close(); });
    foot.appendChild(fb);
    foot.appendChild(go);
    foot.appendChild(el('span', 'bx-spacer'));
    foot.appendChild(el('span', 'bx-sheet-note', 'build ' + buildStamp()));
    sh.appendChild(foot);

    mount(L);
    s.set('seen');
    return L.back;
  }

  /* --------------------------------------------------------- feedback sheet */
  function openFeedback() {
    var L = sheetShell('Send beta feedback');
    var sh = L.sheet;

    var kicker = el('span', 'bx-sheet-kicker');
    kicker.appendChild(el('span', null, '\u25cf'));
    kicker.appendChild(document.createTextNode(' Beta feedback · v' + VERSION));
    sh.appendChild(kicker);

    sh.appendChild(el('h2', null, 'What broke, what felt slow, what felt good?'));
    sh.appendChild(el('p', 'bx-sheet-lead',
      'Write it however you like. The build stamp, page and browser are attached automatically, so it can be reproduced without a back-and-forth.'));

    var ta = el('textarea');
    ta.rows = 5;
    ta.placeholder = 'e.g. The bot cards on #/command flicker when the live toggle refreshes…';
    ta.style.cssText = 'width:100%;box-sizing:border-box;padding:13px 14px;border-radius:12px;' +
      'border:1px solid rgba(167,139,250,.3);background:rgba(11,6,24,.72);color:#f1ecff;' +
      'font:14px/1.55 var(--sans,system-ui);resize:vertical;min-height:118px;outline:none';
    ta.addEventListener('focus', function () { ta.style.borderColor = 'rgba(245,158,11,.7)'; });
    ta.addEventListener('blur', function () { ta.style.borderColor = 'rgba(167,139,250,.3)'; });
    sh.appendChild(ta);

    var strip = el('div', 'bx-strip');
    strip.style.margin = '12px 0 0';
    strip.appendChild(el('b', null, CHANNEL));
    strip.appendChild(el('span', 'bx-sep'));
    strip.appendChild(el('span', null, 'v' + VERSION));
    strip.appendChild(el('span', 'bx-sep'));
    strip.appendChild(el('span', null, 'build ' + buildStamp()));
    sh.appendChild(strip);

    var foot = el('div', 'bx-sheet-foot');
    foot.style.marginTop = '18px';

    var send = el('button', 'bx-btn bx-btn-primary', 'Open GitHub issue \u2197');
    send.type = 'button';
    send.addEventListener('click', function () {
      window.open(issueUrl('Feedback', ta.value.trim()), '_blank', 'noopener');
      close();
    });

    var copy = el('button', 'bx-btn', 'Copy report');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      var text = (ta.value.trim() ? ta.value.trim() + '\n\n---\n' : '') +
        'Channel: ' + CHANNEL + ' v' + VERSION + '\nPage: ' + location.pathname + location.hash +
        '\nBuild: ' + buildStamp() + '\nWhen: ' + new Date().toISOString() +
        '\nBrowser: ' + navigator.userAgent;
      var done = function () {
        copy.textContent = 'Copied \u2713';
        setTimeout(function () { copy.textContent = 'Copy report'; }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, function () {});
      } else {
        var t = el('textarea');
        t.value = text;
        document.body.appendChild(t);
        t.select();
        try { document.execCommand('copy'); done(); } catch (e) {}
        t.remove();
      }
    });

    var cancel = el('button', 'bx-btn bx-btn-ghost', 'Not now');
    cancel.type = 'button';
    cancel.addEventListener('click', close);

    foot.appendChild(send);
    foot.appendChild(copy);
    foot.appendChild(el('span', 'bx-spacer'));
    foot.appendChild(cancel);
    sh.appendChild(foot);

    mount(L);
    setTimeout(function () { try { ta.focus({ preventScroll: true }); } catch (e) {} }, 60);
    return L.back;
  }

  /* -------------------------------------------------------------- the FAB */
  function fab() {
    var b = el('button', 'bx-fab');
    b.type = 'button';
    b.id = 'bxFab';
    b.setAttribute('aria-label', 'Send beta feedback');
    b.appendChild(el('span', 'bx-fab-ico', '\u270e'));
    b.appendChild(el('span', 'bx-fab-label', 'Beta feedback'));
    b.addEventListener('click', openFeedback);
    return b;
  }

  /* The PWA "Install app" pill also lives bottom-right. When it is on screen the
     feedback button steps up above it instead of hiding underneath it. */
  function stackFab(node) {
    var queued = false;
    var check = function () {
      queued = false;
      var pill = document.querySelector('.pwa-install');
      /* fixed-position elements have no offsetParent, so measure the box */
      var visible = false;
      if (pill) {
        var cs = getComputedStyle(pill);
        var r = pill.getBoundingClientRect();
        visible = cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      }
      node.classList.toggle('bx-fab-stacked', !!visible);
    };
    var schedule = function () {
      if (queued) return;
      queued = true;
      if (window.requestAnimationFrame) requestAnimationFrame(check);
      else setTimeout(check, 16);
    };
    schedule();
    setTimeout(schedule, 700);
    if (window.MutationObserver) {
      try {
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
      } catch (e) {}
    }
  }

  /* ------------------------------------------------------------- bootstrap */
  function markAttrs() {
    var html = document.documentElement;
    html.setAttribute('data-beta', '1');
    html.setAttribute('data-beta-channel', CHANNEL);
    html.setAttribute('data-beta-version', VERSION);
  }

  function bootChrome() {
    if (isChromeFree()) return;
    var bar = ribbon();
    if (bar) document.body.insertBefore(bar, document.body.firstChild);
    var f = fab();
    document.body.appendChild(f);
    stackFab(f);

    var s = store(KEY_WELCOME);
    if (!s.get()) {
      var open = function () { if (!isChromeFree()) openWelcome(true); };
      if (window.requestIdleCallback) window.requestIdleCallback(open, { timeout: 2200 });
      else setTimeout(open, 1200);
    }
  }

  function scheduleBoot() {
    var run = function () {
      if (window.requestIdleCallback) window.requestIdleCallback(bootChrome, { timeout: 900 });
      else setTimeout(bootChrome, 60);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', run, { once: true });
    } else {
      run();
    }
  }

  // Cheap attribute marking happens immediately; DOM chrome waits for idle.
  try { markAttrs(); } catch (e) {}

  window.LB_BETA = {
    __ready: true,
    version: VERSION,
    channel: CHANNEL,
    repo: REPO,
    build: {
      stamp: buildStamp(),
      at: new Date().toISOString(),
      ua: navigator.userAgent
    },
    welcome: function () { return openWelcome(true); },
    feedback: openFeedback,
    issueUrl: issueUrl,
    reset: function () {
      store(KEY_RIBBON).set('');
      store(KEY_WELCOME).set('');
      location.reload();
    }
  };

  scheduleBoot();
})();
