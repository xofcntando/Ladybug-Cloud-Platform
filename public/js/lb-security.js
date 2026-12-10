/*
 * Ladybug Shield — the #/security screen.
 *
 * One page for the things a hosting platform owes its users: a second lock on
 * the door (TOTP), a list of the browsers that were told to remember them, a
 * "sign out everywhere else" button, a download of everything we hold, and a
 * delete-my-account flow that waits a week instead of firing on the first click.
 *
 * The page is deliberately plain: no dependencies, no build step, and every
 * action talks to an endpoint in app.js that re-checks the password (or the
 * code) server-side. Nothing here is trusted on its own.
 */
(function () {
  'use strict';

  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (ts) => (ts ? new Date(ts).toLocaleString() : '—');

  let S = { twoFactor: null, devices: [], deletion: null, graceDays: 7, username: '' };

  async function load() {
    const r = await api('/api/account/security');
    S = {
      twoFactor: r.twoFactor || { enabled: false, devices: [], backupCodesLeft: 0 },
      deletion: r.deletion || null,
      graceDays: r.graceDays || 7,
      username: r.username || (window.state && window.state.user ? window.state.user.username : ''),
    };
    const d = await api('/api/account/devices').catch(() => ({ devices: [] }));
    S.devices = d.devices || [];
    return S;
  }

  /* ------------------------------------------------------------ 2FA card */

  function twoFactorCard() {
    const tf = S.twoFactor || {};
    if (!tf.enabled) {
      return `
      <div class="card" id="tfCard">
        <h3>Two-factor authentication <span class="chip">Off</span></h3>
        <p class="pay-note">A password alone is one mistake away from a stranger holding your WhatsApp number. With two-factor on, signing in also needs a six-digit code from an authenticator app (Google Authenticator, Authy, 1Password, Microsoft Authenticator — any TOTP app works). Free on every plan.</p>
        <div id="tfSetup">
          <button class="btn btn-primary" id="tfStart">Set up two-factor</button>
        </div>
        <div id="tfFlow" style="display:none"></div>
      </div>`;
    }
    return `
    <div class="card" id="tfCard">
      <h3>Two-factor authentication <span class="chip on">On</span></h3>
      <p class="pay-note">Signing in needs your password and a code from your authenticator app. Switched on ${esc(when(tf.enabledAt))}.</p>
      <p style="margin:10px 0"><b>${tf.backupCodesLeft}</b> of ${tf.backupCodesTotal} backup code(s) left.
        ${tf.backupCodesLeft <= 2 ? '<span class="chip" style="background:#4a1d24;color:#ffb3bf">Running low — generate a new set</span>' : ''}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" id="tfCodes">New backup codes</button>
        <button class="btn" id="tfOff" style="border-color:#5a2530;color:#ff9aa9">Turn off</button>
      </div>
      <div id="tfFlow" style="display:none"></div>
    </div>`;
  }

  function bindTwoFactor() {
    const start = el('tfStart');
    if (start) {
      start.onclick = async () => {
        start.disabled = true;
        try {
          const r = await api('/api/account/2fa/setup', { method: 'POST' });
          showSetup(r);
        } catch (e) {
          toast(e.message, 'err');
          start.disabled = false;
        }
      };
    }
    const codes = el('tfCodes');
    if (codes) codes.onclick = () => showCodePrompt('regenerate');
    const off = el('tfOff');
    if (off) off.onclick = () => showDisable();
  }

  function showSetup(setup) {
    const box = el('tfFlow');
    el('tfSetup').style.display = 'none';
    box.style.display = 'block';
    box.innerHTML = `
      <div class="alert alert-error" id="tfErr"></div>
      <ol class="pay-note" style="padding-left:18px;line-height:1.9">
        <li>Open your authenticator app and choose <b>Add account → Enter a setup key</b>.</li>
        <li>Account name: <code>${esc(setup.issuer)}:${esc(S.username)}</code></li>
        <li>Paste this key (it is the only time it is shown):</li>
      </ol>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0 14px">
        <code id="tfSecret" style="font-family:var(--mono,monospace);font-size:15px;letter-spacing:1px;background:#0b1226;padding:10px 12px;border-radius:8px;border:1px solid #1d2a4a">${esc(setup.secret.replace(/(.{4})/g, '$1 ').trim())}</code>
        <button class="btn btn-sm" id="tfCopySecret">Copy key</button>
        <button class="btn btn-sm" id="tfCopyUri">Copy link</button>
      </div>
      <p class="pay-note">The key uses letters <b>A–Z</b> and digits <b>2–7</b> only — an <b>O</b> is always the letter O, never a zero. Type: time-based · 6 digits · 30 seconds. If your app asks for a link instead, use <code>${esc(setup.otpauth)}</code>.</p>
      <div class="field"><label>Enter the 6-digit code your app shows</label><input class="input" id="tfCode" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123456" /></div>
      <button class="btn btn-primary" id="tfConfirm">Verify and turn on</button>`;
    el('tfCopySecret').onclick = () => copy(setup.secret, 'Setup key copied');
    el('tfCopyUri').onclick = () => copy(setup.otpauth, 'Link copied');
    el('tfCode').focus();
    el('tfConfirm').onclick = async () => {
      const btn = el('tfConfirm');
      btn.disabled = true;
      try {
        const r = await api('/api/account/2fa/enable', { method: 'POST', body: { code: el('tfCode').value } });
        showBackupCodes(r.backupCodes, 'Two-factor is on. Save these backup codes now.');
        await load();
        render();
      } catch (e) {
        const err = el('tfErr');
        err.textContent = e.message;
        err.className = 'alert alert-error show';
        btn.disabled = false;
      }
    };
  }

  function showBackupCodes(codes, note) {
    const box = el('tfFlow');
    box.style.display = 'block';
    box.innerHTML = `
      <div class="alert alert-ok show" style="margin-bottom:12px">${esc(note || 'Here are your new backup codes.')}</div>
      <p class="pay-note">Each code works once, and only instead of an app code. Keep them somewhere that is not your phone — a password manager or a printed sheet. They are not shown again.</p>
      <pre id="bcList" style="font-family:var(--mono,monospace);font-size:15px;line-height:1.8;background:#0b1226;padding:14px 16px;border-radius:10px;border:1px solid #1d2a4a;overflow:auto">${esc(codes.join('\n'))}</pre>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" id="bcCopy">Copy all</button>
        <button class="btn" id="bcDownload">Download .txt</button>
        <button class="btn" id="bcDone">I saved them</button>
      </div>`;
    el('bcCopy').onclick = () => copy(codes.join('\n'), 'Backup codes copied');
    el('bcDownload').onclick = () => {
      const blob = new Blob([`Ladybug Cloud backup codes for ${S.username}\nGenerated ${new Date().toISOString()}\nEach code works once.\n\n${codes.join('\n')}\n`], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `ladybug-backup-codes-${S.username}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
    el('bcDone').onclick = () => { box.style.display = 'none'; box.innerHTML = ''; };
  }

  function showCodePrompt(kind) {
    const box = el('tfFlow');
    box.style.display = 'block';
    box.innerHTML = `
      <div class="alert alert-error" id="tfErr"></div>
      <p class="pay-note">${kind === 'regenerate' ? 'Enter a current code to replace every backup code. The old ones stop working immediately.' : ''}</p>
      <div class="field"><label>Code from your authenticator app (or a backup code)</label><input class="input" id="tfCode" autocomplete="one-time-code" placeholder="123456" /></div>
      <button class="btn btn-primary" id="tfGo">Continue</button>`;
    el('tfCode').focus();
    el('tfGo').onclick = async () => {
      const btn = el('tfGo');
      btn.disabled = true;
      try {
        const r = await api('/api/account/2fa/backup-codes', { method: 'POST', body: { code: el('tfCode').value } });
        showBackupCodes(r.backupCodes, 'New backup codes generated. The old ones no longer work.');
        await load();
      } catch (e) {
        const err = el('tfErr');
        err.textContent = e.message;
        err.className = 'alert alert-error show';
        btn.disabled = false;
      }
    };
  }

  function showDisable() {
    const box = el('tfFlow');
    box.style.display = 'block';
    box.innerHTML = `
      <div class="alert alert-error" id="tfErr"></div>
      <p class="pay-note">Turning two-factor off makes your account password-only again. Confirm with your password and a current code.</p>
      <div class="field"><label>Password</label><input class="input" id="tfPw" type="password" autocomplete="current-password" /></div>
      <div class="field"><label>Code</label><input class="input" id="tfCode" autocomplete="one-time-code" placeholder="123456" /></div>
      <button class="btn" id="tfGo" style="border-color:#5a2530;color:#ff9aa9">Turn off two-factor</button>`;
    el('tfGo').onclick = async () => {
      const btn = el('tfGo');
      btn.disabled = true;
      try {
        await api('/api/account/2fa/disable', { method: 'POST', body: { password: el('tfPw').value, code: el('tfCode').value } });
        toast('Two-factor is off');
        await load();
        render();
      } catch (e) {
        const err = el('tfErr');
        err.textContent = e.message;
        err.className = 'alert alert-error show';
        btn.disabled = false;
      }
    };
  }

  /* ------------------------------------------------------------ devices */

  function devicesCard() {
    const rows = S.devices.length
      ? S.devices.map((d) => `
        <tr>
          <td>${esc(d.label)}${d.current ? ' <span class="chip on">this browser</span>' : ''}</td>
          <td class="muted">${esc(when(d.lastUsedAt || d.createdAt))}</td>
          <td class="muted">${esc(when(d.expiresAt))}</td>
          <td><button class="btn btn-sm" data-revoke="${esc(d.id)}">Remove</button></td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="muted">No browsers are remembered. Every sign-in asks for a code.</td></tr>';
    return `
    <div class="card">
      <h3>Remembered browsers</h3>
      <p class="pay-note">When you tick <b>Remember this browser</b> at sign-in, that browser skips the code for ${S.twoFactor.deviceDays || 30} days. Removing one forces a code next time — do it for any device you no longer use.</p>
      <div style="overflow:auto"><table class="tbl" style="width:100%;font-size:14px">
        <thead><tr><th align="left">Browser</th><th align="left">Last used</th><th align="left">Expires</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <div style="margin-top:14px"><button class="btn" id="signOutAll">Sign out everywhere else</button></div>
    </div>`;
  }

  function bindDevices() {
    document.querySelectorAll('[data-revoke]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        try {
          await api(`/api/account/devices/${encodeURIComponent(b.dataset.revoke)}`, { method: 'DELETE' });
          toast('Browser removed');
          await load();
          render();
        } catch (e) {
          toast(e.message, 'err');
          b.disabled = false;
        }
      };
    });
    const all = el('signOutAll');
    if (all) {
      all.onclick = async () => {
        if (!confirm('Sign out of every other browser and device? This one stays signed in.')) return;
        all.disabled = true;
        try {
          const r = await api('/api/account/sessions/signout', { method: 'POST' });
          toast(r.signedOut ? `${r.signedOut} other session(s) signed out` : 'No other sessions were active');
        } catch (e) {
          toast(e.message, 'err');
        }
        all.disabled = false;
      };
    }
  }

  /* --------------------------------------------------------- data rights */

  function dataCard() {
    return `
    <div class="card">
      <h3>Your data</h3>
      <p class="pay-note">Download everything Ladybug Cloud holds for this account as one JSON file: profile, bots, payments, support messages, saved replies, activity, usage and security settings. Passwords, WhatsApp session ids, API keys and two-factor secrets are never included.</p>
      <button class="btn" id="dlData">Download my data</button>
    </div>`;
  }

  function deleteCard() {
    if (S.deletion) {
      return `
      <div class="card" style="border-color:#5a2530">
        <h3 style="color:#ff9aa9">Account deletion is scheduled</h3>
        <p class="pay-note">Everything — bots, files, saved chats, payments history — is removed on <b>${esc(when(S.deletion.purgeAt))}</b> (${S.deletion.daysLeft} day(s) left). Until then the account works normally.</p>
        <button class="btn btn-primary" id="cancelDelete">Keep my account</button>
      </div>`;
    }
    const codeField = S.twoFactor.enabled
      ? '<div class="field"><label>Two-factor code</label><input class="input" id="delCode" autocomplete="one-time-code" placeholder="123456" /></div>'
      : '';
    return `
    <div class="card" style="border-color:#5a2530">
      <h3 style="color:#ff9aa9">Delete my account</h3>
      <p class="pay-note">This starts a ${S.graceDays}-day countdown. Your bots keep running until it ends, and you can cancel from any device. After that the account, its bots, its files and its saved chat history are gone for good.</p>
      <div class="alert alert-error" id="delErr"></div>
      <div class="field"><label>Why are you leaving? (optional)</label><input class="input" id="delReason" maxlength="200" placeholder="Too expensive / not what I needed / ..." /></div>
      <div class="field"><label>Password</label><input class="input" id="delPw" type="password" autocomplete="current-password" /></div>
      ${codeField}
      <div class="field"><label>Type <b>${esc(S.username)}</b> to confirm</label><input class="input" id="delConfirm" autocomplete="off" /></div>
      <button class="btn" id="delGo" style="border-color:#5a2530;color:#ff9aa9">Schedule deletion</button>
    </div>`;
  }

  function bindData() {
    const dl = el('dlData');
    if (dl) dl.onclick = () => { window.location.href = '/api/account/export'; toast('Preparing your download…'); };

    const cancel = el('cancelDelete');
    if (cancel) {
      cancel.onclick = async () => {
        cancel.disabled = true;
        try {
          await api('/api/account/delete/cancel', { method: 'POST' });
          toast('Deletion cancelled — welcome back');
          await load();
          render();
        } catch (e) { toast(e.message, 'err'); cancel.disabled = false; }
      };
    }

    const go = el('delGo');
    if (go) {
      go.onclick = async () => {
        const err = el('delErr');
        err.className = 'alert alert-error';
        go.disabled = true;
        try {
          const r = await api('/api/account/delete', {
            method: 'POST',
            body: {
              password: el('delPw').value,
              code: el('delCode') ? el('delCode').value : '',
              confirm: el('delConfirm').value,
              reason: el('delReason').value,
            },
          });
          toast(`Deletion scheduled for ${new Date(r.purgeAt).toLocaleDateString()}`);
          await load();
          render();
        } catch (e) {
          err.textContent = e.message;
          err.className = 'alert alert-error show';
          go.disabled = false;
        }
      };
    }
  }

  /* ---------------------------------------------------------------- page */

  function render() {
    const view = el('view');
    view.innerHTML = `
    <div class="app"><div class="wrap">
      <div class="app-head">
        <div><h1>Security</h1><p>Two-factor, remembered browsers and the data we hold for <b>${esc(S.username)}</b>.</p></div>
        <a class="btn" href="#/settings">Settings</a>
      </div>
      <div class="pay-grid">
        ${twoFactorCard()}
        ${devicesCard()}
        ${dataCard()}
        ${deleteCard()}
      </div>
      <p class="hint" style="margin-top:18px">Security events also appear on your <a href="#/activity">Activity</a> page. Admins can see the platform-wide trail under Admin → Security.</p>
    </div></div>`;
    bindTwoFactor();
    bindDevices();
    bindData();
  }

  function copy(text, msg) {
    const done = () => toast(msg);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallback());
    } else fallback();
    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed — select the text manually', 'err'); }
      ta.remove();
    }
  }

  window.LBSEC = {
    async render() {
      const view = el('view');
      view.innerHTML = '<div class="app"><div class="wrap"><div class="empty">Loading security settings…</div></div></div>';
      try {
        await load();
        render();
      } catch (e) {
        view.innerHTML = `<div class="app"><div class="wrap"><div class="alert alert-error show">${esc(e.message)}</div></div></div>`;
      }
    },
    // Exposed for the login screen: it needs the same "remember" wording.
    graceDays: () => S.graceDays,
  };
})();
