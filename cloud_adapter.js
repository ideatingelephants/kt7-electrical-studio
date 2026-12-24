/*
 * KT7/2402 Electrical Planning Studio — Cloud Mode Adapter (GitHub Pages + Apps Script Bridge).
 * Automatically activates on non-localhost hosts (or when ?cloud=1 is present).
 * - Option A PIN Lock Screen (VIEW_PIN unlocks full read + local sandbox; PUSH_PIN unlocks live Push + Gemini AI)
 * - Runs all reactive calculations, mutators, diffs & Gemini tools locally at 60fps via KT7Engine
 * - Stores local staged draft in localStorage (isolated per user when 2 people work simultaneously!)
 * - Handles cell-level concurrency conflicts cleanly on Push!
 */
(() => {
  'use strict';

  const LS = {
    URL: 'kt7_cloud_gas_url',
    MODEL: 'kt7_cloud_model',
    BYOK: 'kt7_cloud_byok_key',
    ACTOR: 'kt7_cloud_actor',
    BASE: 'kt7_cloud_v74_baseline',
    DRAFT: 'kt7_cloud_v74_draft',
    REV: 'kt7_cloud_v74_revision',
  };
  const SS = {
    PIN: 'kt7_cloud_session_pin',
    ROLE: 'kt7_cloud_session_role',
    HAS_SERVER_KEY: 'kt7_cloud_has_server_key',
  };

  function isCloudMode() {
    const h = window.location.hostname;
    const params = new URLSearchParams(window.location.search);
    if (params.get('cloud') === '1') return true;
    if (params.get('cloud') === '0') return false;
    return h !== '127.0.0.1' && h !== 'localhost' && h !== '';
  }

  function getGasUrl() {
    return (localStorage.getItem(LS.URL) || (window.KT7_CLOUD_CONFIG && window.KT7_CLOUD_CONFIG.appsScriptUrl) || '').trim();
  }
  function setGasUrl(url) {
    const clean = String(url || '').trim();
    if (clean) localStorage.setItem(LS.URL, clean);
    else localStorage.removeItem(LS.URL);
  }
  function getSessionPin() { return sessionStorage.getItem(SS.PIN) || ''; }
  function getSessionRole() { return sessionStorage.getItem(SS.ROLE) || ''; }
  function hasServerKey() { return sessionStorage.getItem(SS.HAS_SERVER_KEY) === '1'; }
  function getModel() { return localStorage.getItem(LS.MODEL) || (window.KT7_CLOUD_CONFIG && window.KT7_CLOUD_CONFIG.defaultModel) || 'gemini-4-hydrogen'; }
  function getByokKey() { return (localStorage.getItem(LS.BYOK) || '').trim(); }
  function getActor() { return (localStorage.getItem(LS.ACTOR) || 'Vinayak').trim(); }

  let memBaseline = null;
  let memDraft = null;
  let memRevision = localStorage.getItem(LS.REV) || '';

  function loadStoredStates() {
    if (!memBaseline) {
      try {
        const b = localStorage.getItem(LS.BASE);
        if (b) memBaseline = JSON.parse(b);
      } catch (_) {}
    }
    if (!memDraft) {
      try {
        const d = localStorage.getItem(LS.DRAFT);
        if (d) memDraft = JSON.parse(d);
      } catch (_) {}
    }
    if (memBaseline && !memDraft) memDraft = window.KT7Engine.deepClone(memBaseline);
  }

  function persistBaselineAndDraft(baseline, draft, revision) {
    memBaseline = baseline;
    memDraft = draft;
    if (revision !== undefined) {
      memRevision = revision;
      localStorage.setItem(LS.REV, revision);
    }
    localStorage.setItem(LS.BASE, JSON.stringify(memBaseline));
    localStorage.setItem(LS.DRAFT, JSON.stringify(memDraft));
  }

  function persistDraftOnly() {
    if (memDraft) localStorage.setItem(LS.DRAFT, JSON.stringify(memDraft));
  }

  // CORS-safe POST to Google Apps Script (text/plain avoids OPTIONS preflight!)
  async function callGas(payload) {
    const url = getGasUrl();
    if (!url) throw new Error('Apps Script Web App URL is not configured yet.');
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const text = await resp.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error(`Apps Script returned unexpected response (HTTP ${resp.status}). Verify deployment access is set to "Anyone".`);
    }
    return json;
  }

  function buildFullPayload() {
    loadStoredStates();
    if (!memBaseline || !memDraft) throw new Error('Session locked — enter PIN to load live sheet.');
    const E = window.KT7Engine;
    const derived = E.computeDerived(memDraft, memBaseline);
    const diff = E.computeSheetDiff(memBaseline, memDraft);
    return {
      state: memDraft,
      derived,
      diff: {
        totalChanges: diff.totalChanges,
        totalOps: diff.totalOps,
        tabsTouched: diff.tabsTouched,
        changes: diff.changes,
      },
      settings: {
        isCloud: true,
        role: getSessionRole(),
        canPush: getSessionRole() === 'push',
        actor: getActor(),
        appsScriptUrl: getGasUrl(),
        revision: memRevision,
        hasApiKey: hasServerKey() || Boolean(getByokKey()),
        hasServerApiKey: hasServerKey(),
        hasByokKey: Boolean(getByokKey()),
        model: getModel(),
        models: E.AVAILABLE_MODELS,
        spreadsheetId: memBaseline.spreadsheetId || '',
      },
    };
  }

  async function pullFromGas(pin, keepLocalDraftIfUnchanged = false) {
    const res = await callGas({ action: 'pull', pin });
    if (!res.ok) {
      const err = new Error(res.error || 'Failed to pull from Google Sheet.');
      err.authError = Boolean(res.authError);
      throw err;
    }
    sessionStorage.setItem(SS.PIN, pin);
    sessionStorage.setItem(SS.ROLE, res.role || 'view');
    sessionStorage.setItem(SS.HAS_SERVER_KEY, res.hasServerApiKey ? '1' : '0');

    const E = window.KT7Engine;
    const parsed = E.parseRawTabs(res.raw, res.spreadsheetId || '');
    loadStoredStates();
    let nextDraft = E.deepClone(parsed);
    if (keepLocalDraftIfUnchanged && memBaseline && memDraft) {
      const oldDiff = E.computeSheetDiff(memBaseline, memDraft);
      if (oldDiff.totalChanges > 0 && res.revision === memRevision) {
        nextDraft = memDraft;
        nextDraft.legrandCatalog = parsed.legrandCatalog;
        nextDraft.schemaVersion = parsed.schemaVersion;
      }
    }
    persistBaselineAndDraft(parsed, nextDraft, res.revision || '');
    return buildFullPayload();
  }

  // Prompt modal for Push PIN (when logged in with View PIN)
  function promptForPushPin(title = 'Enter Push PIN to Continue', subtitle = 'Your Push PIN is required to write to the live Google Sheet.') {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'fixed inset-0 bg-black/70 backdrop-blur-[2px] z-[70] flex items-center justify-center p-3';
      overlay.innerHTML = `
        <div class="card rounded-xl shadow-2xl w-full max-w-sm p-4 space-y-3 text-xs">
          <div class="font-bold text-sm">🔒 ${title}</div>
          <p class="text-[var(--muted)]">${subtitle}</p>
          <input id="pinPromptInp" type="password" inputmode="numeric" autocomplete="off" placeholder="Enter 4-digit Push PIN…" class="inp w-full font-mono text-center text-base tracking-[0.4em] py-2" />
          <div class="flex justify-end gap-2 pt-1">
            <button id="pinPromptCancel" class="btn text-xs">Cancel</button>
            <button id="pinPromptOk" class="btn-primary text-xs">Unlock &amp; Continue</button>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const inp = overlay.querySelector('#pinPromptInp');
      inp.focus();
      const finish = (val) => { overlay.remove(); resolve(val); };
      overlay.querySelector('#pinPromptCancel').onclick = () => finish(null);
      overlay.querySelector('#pinPromptOk').onclick = () => finish(inp.value.trim() || null);
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') finish(inp.value.trim() || null);
        if (e.key === 'Escape') finish(null);
      });
    });
  }

  // Conflict Resolution Modal when 2 people edited the same cell concurrently!
  function showConflictDialog(conflicts) {
    return new Promise((resolve) => {
      const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const overlay = document.createElement('div');
      overlay.className = 'fixed inset-0 bg-black/75 backdrop-blur-[2px] z-[70] flex items-center justify-center p-3';
      overlay.innerHTML = `
        <div class="card rounded-xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden text-xs">
          <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between bg-amber-500/10">
            <span class="font-bold text-sm text-amber-400">⚠️ Concurrent Edit Conflict (${conflicts.length} cell${conflicts.length === 1 ? '' : 's'})</span>
            <button id="cfClose" class="btn-ghost text-xs">✕</button>
          </div>
          <div class="p-4 overflow-y-auto space-y-3">
            <p class="text-[var(--muted)] leading-relaxed">
              Someone else pushed changes to these cell(s) while you were editing. Your local draft was <strong>not</strong> written yet so nothing was overwritten.
            </p>
            <div class="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table class="w-full text-left border-collapse font-mono text-[11px]">
                <thead class="card2 text-[var(--muted)]">
                  <tr>
                    <th class="py-1.5 px-2">Cell</th>
                    <th class="py-1.5 px-2">Target</th>
                    <th class="py-1.5 px-2">You Expected</th>
                    <th class="py-1.5 px-2 text-amber-400">Live Sheet Now</th>
                    <th class="py-1.5 px-2 text-emerald-400">Your New Value</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[var(--border)]">
                  ${conflicts.map(c => `
                    <tr>
                      <td class="py-1.5 px-2 font-semibold">${esc(c.tab)}!${esc(c.cell)}</td>
                      <td class="py-1.5 px-2 truncate max-w-[140px]">${esc(c.targetId)}</td>
                      <td class="py-1.5 px-2 text-[var(--muted)]">${esc(c.yourExpected)}</td>
                      <td class="py-1.5 px-2 text-amber-400 font-semibold">${esc(c.liveNow)}</td>
                      <td class="py-1.5 px-2 text-emerald-400 font-semibold">${esc(c.yourNew)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="px-4 py-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <button id="cfForce" class="btn-danger text-xs">Force Overwrite With My Values</button>
            <div class="flex gap-2">
              <button id="cfCancel" class="btn text-xs">Cancel</button>
              <button id="cfPull" class="btn-primary text-xs">↻ Pull Latest Sheet (Recommended)</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      const done = (choice) => { overlay.remove(); resolve(choice); };
      overlay.querySelector('#cfClose').onclick = overlay.querySelector('#cfCancel').onclick = () => done('cancel');
      overlay.querySelector('#cfPull').onclick = () => done('pull');
      overlay.querySelector('#cfForce').onclick = () => {
        if (confirm('Overwrite the live sheet cells shown above with your local draft values?')) done('force');
      };
    });
  }

  // Option A Entry PIN Lock Screen (runs before loading any apartment data!)
  function showPinLockScreen(onUnlocked, initialErr = '') {
    let existing = document.getElementById('kt7PinGate');
    if (existing) existing.remove();
    const curUrl = getGasUrl();
    const curActor = getActor();

    const gate = document.createElement('div');
    gate.id = 'kt7PinGate';
    gate.className = 'fixed inset-0 z-[60] bg-[var(--bg)] flex items-center justify-center p-4';
    gate.innerHTML = `
      <div class="card rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-5">
        <div class="flex items-center gap-3">
          <span class="w-10 h-10 rounded-xl bg-blue-600 text-white font-mono font-bold flex items-center justify-center text-sm">KT7</span>
          <div>
            <h1 class="font-bold text-base tracking-tight">KT7/2402 Electrical Studio</h1>
            <p class="text-xs text-[var(--muted)]">PIN-protected live sheet viewer &amp; planner (v7.3)</p>
          </div>
        </div>

        <form id="pinGateForm" class="space-y-3.5 text-xs">
          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Your Name (for Change_Log audit)</span>
            <input id="pgActor" type="text" value="${curActor.replace(/"/g, '&quot;')}" placeholder="e.g. Vinayak or Contractor" class="inp w-full" />
          </label>

          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Access PIN</span>
            <input id="pgPin" type="password" inputmode="numeric" autocomplete="off" placeholder="Enter PIN" class="inp w-full font-mono text-center text-lg tracking-[0.45em] py-2.5" autofocus />
            <div class="text-[11px] text-[var(--muted)]">View PIN opens full read + local sandbox · Push PIN unlocks live sheet push &amp; Gemini AI.</div>
          </label>

          <details ${curUrl ? '' : 'open'} class="rounded-lg card2 p-2.5">
            <summary class="cursor-pointer font-medium text-[var(--muted)] select-none">Sync Bridge URL ${curUrl ? '(configured ✓)' : '(required)'}</summary>
            <input id="pgUrl" type="url" value="${curUrl.replace(/"/g, '&quot;')}" placeholder="https://script.google.com/macros/s/…/exec" class="inp w-full font-mono text-[11px] mt-2" />
          </details>

          <div id="pgErr" class="${initialErr ? '' : 'hidden'} p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-400 text-xs">${initialErr}</div>

          <button id="pgSubmit" type="submit" class="btn-primary w-full py-2.5 text-sm">Unlock Live Studio</button>
        </form>

        <div class="text-[11px] text-[var(--muted)] text-center leading-relaxed">
          Zero apartment data or API keys are stored in GitHub. All sheet data is fetched live after PIN verification.
        </div>
      </div>
    `;
    document.body.appendChild(gate);
    const pinInp = gate.querySelector('#pgPin');
    const urlInp = gate.querySelector('#pgUrl');
    const actorInp = gate.querySelector('#pgActor');
    const errEl = gate.querySelector('#pgErr');
    const btn = gate.querySelector('#pgSubmit');
    pinInp.focus();

    gate.querySelector('#pinGateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = pinInp.value.trim();
      const url = urlInp.value.trim();
      const actor = actorInp.value.trim() || 'Vinayak';
      if (!url) { errEl.textContent = 'Paste your Apps Script Web App URL first.'; errEl.classList.remove('hidden'); return; }
      if (!pin) { errEl.textContent = 'Enter your PIN.'; errEl.classList.remove('hidden'); return; }
      setGasUrl(url);
      localStorage.setItem(LS.ACTOR, actor);
      errEl.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Verifying PIN & Loading Live Sheet…';
      try {
        const payload = await pullFromGas(pin, true);
        gate.remove();
        onUnlocked(payload);
      } catch (err) {
        errEl.textContent = err.message || 'Could not unlock studio.';
        errEl.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = 'Unlock Live Studio';
        pinInp.select();
      }
    });
  }

  // Client-side Gemini Interactions API multi-turn tool loop (proxies HTTP via Apps Script!)
  async function runCloudChatTurn(body) {
    const E = window.KT7Engine;
    loadStoredStates();
    let pin = getSessionPin();
    const byok = getByokKey();

    if (!byok && getSessionRole() !== 'push') {
      const entered = await promptForPushPin(
        'Unlock Gemini AI Co-Pilot',
        'Enter your Push PIN to use the shared server-side Gemini API key, or add your own key in Settings.'
      );
      if (!entered) throw new Error('Cancelled Gemini AI unlock.');
      pin = entered;
    }

    const model = body.model || getModel();
    const sysInst = E.buildSystemInstruction(memDraft, body.context || {});
    const tools = E.buildToolsSchema(memDraft);
    const draftSnapshot = E.deepClone(memDraft);

    const callProxy = async (payload) => {
      const res = await callGas({ action: 'gemini', pin, userApiKey: byok, payload });
      if (!res.ok) throw new Error(res.error || 'Gemini proxy call failed.');
      if (!byok && pin) {
        sessionStorage.setItem(SS.PIN, pin);
        sessionStorage.setItem(SS.ROLE, 'push');
      }
      return res.interaction;
    };

    try {
      const firstPayload = { model, system_instruction: sysInst, tools, input: body.message };
      if (body.previousInteractionId) firstPayload.previous_interaction_id = body.previousInteractionId;
      let interaction = await callProxy(firstPayload);

      const toolActions = [];
      let mutated = false;

      for (let round = 0; round < 10; round++) {
        const funcCalls = (interaction.steps || []).filter(s => s.type === 'function_call');
        if (!funcCalls.length) break;
        const resultsInput = [];
        for (const fc of funcCalls) {
          let res, didMut = false, isErr = false;
          try {
            [res, didMut] = E.executeTool(memDraft, fc.name, fc.arguments || {});
            if (didMut) mutated = true;
            if (res && res.error) isErr = true;
          } catch (ex) {
            res = { error: ex.message || String(ex) };
            isErr = true;
          }
          toolActions.push({ name: fc.name, args: fc.arguments || {}, result: res });
          const item = {
            type: 'function_result',
            name: fc.name,
            call_id: fc.id || '',
            result: [{ type: 'text', text: JSON.stringify(res) }],
          };
          if (isErr) item.is_error = true;
          resultsInput.push(item);
        }
        interaction = await callProxy({
          model, system_instruction: sysInst, tools,
          previous_interaction_id: interaction.id,
          input: resultsInput,
        });
      }

      if (mutated) persistDraftOnly();
      const texts = [];
      for (const step of (interaction.steps || [])) {
        if (step.type === 'model_output') {
          for (const it of (step.content || [])) {
            if (it.type === 'text' && it.text) texts.push(it.text);
          }
        }
      }
      const reply = texts.join('\n').trim() || interaction.output_text || (toolActions.length ? `Completed ${toolActions.length} tool action(s).` : 'Done.');
      return {
        ok: true,
        chat: { reply, toolActions, stateChanged: mutated, interactionId: interaction.id },
        payload: buildFullPayload(),
      };
    } catch (err) {
      memDraft = draftSnapshot;
      throw err;
    }
  }

  // Public Cloud Adapter API consumed by app.js
  window.KT7Cloud = {
    isCloudMode,
    showPinLockScreen,
    lockSession() {
      sessionStorage.removeItem(SS.PIN);
      sessionStorage.removeItem(SS.ROLE);
      window.location.reload();
    },

    async initState(onLoaded) {
      const savedPin = getSessionPin();
      if (savedPin && getGasUrl()) {
        try {
          const payload = await pullFromGas(savedPin, true);
          onLoaded(payload);
          return;
        } catch (_) {
          sessionStorage.removeItem(SS.PIN);
        }
      }
      showPinLockScreen(onLoaded);
    },

    async handlePost(url, body = {}) {
      const E = window.KT7Engine;
      loadStoredStates();

      if (url === '/api/mutate') {
        const snap = E.deepClone(memDraft);
        try {
          const result = E.dispatchMutation(memBaseline, memDraft, body.action, body.params || {});
          persistDraftOnly();
          return { ok: true, result, payload: buildFullPayload() };
        } catch (err) {
          memDraft = snap;
          throw err;
        }
      }

      if (url === '/api/draft/reset') {
        memDraft = E.deepClone(memBaseline);
        persistDraftOnly();
        return { ok: true, payload: buildFullPayload() };
      }

      if (url === '/api/sync/pull') {
        const pin = getSessionPin();
        if (!pin) throw new Error('Session locked — refresh to enter PIN.');
        const payload = await pullFromGas(pin, false);
        return { ok: true, payload };
      }

      if (url === '/api/sync/push') {
        let pin = getSessionRole() === 'push' ? getSessionPin() : null;
        if (!pin) {
          pin = await promptForPushPin(
            'Enter Push PIN',
            'PIN verification is enforced server-side before writing to your live KT7/2402 Google Sheet.'
          );
          if (!pin) throw new Error('Push cancelled.');
        }

        const diff = E.computeSheetDiff(memBaseline, memDraft);
        if (!diff.updates.length && !diff.appends.length) {
          return { ok: true, pushResult: { ok: true, pushedOps: 0 }, payload: buildFullPayload() };
        }

        const attemptPush = async (forceFlag) => callGas({
          action: 'push',
          pin,
          force: forceFlag,
          why: body.why || 'KT7 Web Studio staged push',
          actor: getActor(),
          totalChanges: diff.totalChanges,
          updates: diff.updates,
          appends: diff.appends,
        });

        let res = await attemptPush(false);
        if (!res.ok && res.conflict && Array.isArray(res.conflicts)) {
          const choice = await showConflictDialog(res.conflicts);
          if (choice === 'pull') {
            const freshPayload = await pullFromGas(pin, false);
            return {
              ok: true,
              pushResult: { ok: true, pushedOps: 0, errorsCount: '0', conflictResolvedByPull: true },
              payload: freshPayload,
            };
          }
          if (choice === 'force') {
            res = await attemptPush(true);
          } else {
            throw new Error('Push cancelled due to concurrent edit conflict.');
          }
        }

        if (!res.ok) throw new Error(res.error || 'Push failed.');
        sessionStorage.setItem(SS.PIN, pin);
        sessionStorage.setItem(SS.ROLE, 'push');

        const freshParsed = E.parseRawTabs(res.raw, memBaseline.spreadsheetId || '');
        persistBaselineAndDraft(freshParsed, E.deepClone(freshParsed), res.revision || '');
        return { ok: true, pushResult: res.pushResult, payload: buildFullPayload() };
      }

      if (url === '/api/settings') {
        if (body.GEMINI_MODEL) localStorage.setItem(LS.MODEL, body.GEMINI_MODEL);
        if (body.ACTOR !== undefined) localStorage.setItem(LS.ACTOR, String(body.ACTOR).trim() || 'Vinayak');
        if (body.APPS_SCRIPT_URL !== undefined) setGasUrl(body.APPS_SCRIPT_URL);

        if (body.GEMINI_API_KEY) {
          const saveMode = body.KEY_STORAGE_MODE || 'server';
          if (saveMode === 'server') {
            let pin = getSessionRole() === 'push' ? getSessionPin() : null;
            if (!pin) {
              pin = await promptForPushPin(
                'Save Shared Gemini Key on Server',
                'Enter your Push PIN to store GEMINI_API_KEY privately in Apps Script Properties (never in GitHub).'
              );
              if (!pin) throw new Error('Cancelled saving server API key.');
            }
            const res = await callGas({ action: 'save_api_key', pin, apiKey: body.GEMINI_API_KEY });
            if (!res.ok) throw new Error(res.error || 'Failed to save server API key.');
            sessionStorage.setItem(SS.PIN, pin);
            sessionStorage.setItem(SS.ROLE, 'push');
            sessionStorage.setItem(SS.HAS_SERVER_KEY, res.hasServerApiKey ? '1' : '0');
          } else {
            localStorage.setItem(LS.BYOK, body.GEMINI_API_KEY);
          }
        }
        return { ok: true, payload: buildFullPayload() };
      }

      if (url === '/api/chat') {
        return runCloudChatTurn(body);
      }

      throw new Error(`Unsupported cloud endpoint ${url}`);
    },
  };
})();
