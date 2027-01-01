/* KT7/2402 Electrical Planning Studio (v7.4) — Clean Interactive Frontend */
(() => {
  const UI = {
    tab: 'routes',         // 'routes' | 'circuits' | 'plates' | 'phases' | 'boq'
    floorFilter: 'Floor 24',
    dbFilter: 'ALL',
    routeOnlyUnreviewed: false,
    routeSearch: '',
    selectedRouteKey: null,
    editingRouteTitle: false,
    cktDbFilter: 'ALL',
    cktSupplyFilter: 'ALL',
    cktQuickFilter: 'ALL', // 'ALL' | 'ALERTS' | 'EST_ONLY' | 'EMPTY'
    cktSearch: '',
    plateFloor: 'ALL',
    plateQuickFilter: 'ALL', // 'ALL' | 'ZERO_SPARE' | 'INV_MAINS' | 'ALERTS'
    plateSearch: '',
    selectedPlateBoard: 'KIT_App',
    phaseDbFilter: 'ALL',
    phaseSupplyFilter: 'ALL',
    keepSameBoardPhase: true,
    diffTabFilter: 'ALL',
    aiOpen: false,          // Collapsed by default so workbenches get full width
    aiInteractionId: null,
    aiMessages: [
      { role: 'bot', text: 'Ready! Loaded with your full live v7.4 AI_Skills rules, 726-SKU Legrand Catalog, and 20 tools connected to your local staged draft. Ask me to swap Legrand SKUs, bulk-swap dimmers/USB chargers, split boards, rename circuits, isolate a dedicated circuit, switch board finishes, edit distances, or balance R/Y/B phases.' }
    ],
    aiBusy: false,
    data: null,
  };

  // Restore saved theme
  if (localStorage.getItem('kt7_theme') === 'light') {
    document.documentElement.classList.remove('dark');
  }

  // === API & FORMATTING HELPERS ===
  async function apiGet(url) {
    const r = await fetch(url);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  async function apiPost(url, body) {
    if (window.KT7Cloud && window.KT7Cloud.isCloudMode()) {
      return window.KT7Cloud.handlePost(url, body);
    }
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const j = await r.json();
    if (!r.ok || j.ok === false) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }

  let toastTimer = null;
  function showToast(msg, kind = 'ok') {
    const el = document.getElementById('toastBar');
    el.textContent = msg;
    el.className = `fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-lg text-xs font-medium shadow-xl pointer-events-none border ${
      kind === 'err' ? 'bg-red-950/95 text-red-200 border-red-500/60'
      : kind === 'warn' ? 'bg-amber-950/95 text-amber-200 border-amber-500/60'
      : 'bg-emerald-950/95 text-emerald-200 border-emerald-500/60'
    }`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 4000);
  }

  async function mutate(action, params, toastMsg) {
    try {
      const res = await apiPost('/api/mutate', { action, params });
      UI.data = res.payload;
      renderAll();
      if (toastMsg) showToast(toastMsg, 'ok');
      return res.result;
    } catch (err) {
      showToast(err.message, 'err');
      throw err;
    }
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escAttr(s) { return esc(s).replace(/'/g, '&#39;'); }
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function fmtRs(n) {
    const num = Math.round(Number(n) || 0);
    return '₹' + num.toLocaleString('en-IN');
  }
  function fmtRsDec(n) {
    const num = Number(n) || 0;
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtRsShort(n) {
    const num = Number(n) || 0;
    if (Math.abs(num) >= 100000) return '₹' + (num / 100000).toFixed(2) + 'L';
    if (Math.abs(num) >= 1000) return '₹' + (num / 1000).toFixed(1) + 'k';
    return fmtRs(num);
  }
  function fmtDeltaRs(n) {
    const num = Math.round(Number(n) || 0);
    if (num === 0) return '₹0';
    return (num > 0 ? '+' : '−') + '₹' + Math.abs(num).toLocaleString('en-IN');
  }
  function calcPointName(board, suffix) {
    const s = String(suffix || '').trim().replace(/\s+/g, '_');
    if (!s) return board;
    return s.includes('_') ? s : `${board}_${s}`;
  }
  function parseOptNum(raw) {
    const s = String(raw ?? '').trim();
    if (s === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  // Legrand series visual helpers
  function seriesThemeClass(seriesName) {
    const s = (seriesName || '').toLowerCase();
    if (s.includes('matt black')) return 'plate-mb';
    if (s.includes('white')) return 'plate-white';
    if (s.includes('magnesium') || s.includes('charcoal')) return 'plate-mag';
    return 'plate-mt';
  }
  function seriesShortBadge(seriesName) {
    const s = seriesName || '';
    if (s.includes('Matt Titanium')) return { code: 'Adv·MT', dot: '#4b5563' };
    if (s.includes('Matt White')) return { code: 'Adv·MW', dot: '#e2e8f0' };
    if (s.includes('Matt Black')) return { code: 'Adv·MB', dot: '#111827' };
    if (s.includes('Arteor · White')) return { code: 'Art·W', dot: '#f8fafc' };
    if (s.includes('Arteor · Magnesium')) return { code: 'Art·Mg', dot: '#64748b' };
    if (s.includes('Myrius · White')) return { code: 'Myr·W', dot: '#f1f5f9' };
    if (s.includes('Myrius · Charcoal')) return { code: 'Myr·CG', dot: '#374151' };
    return { code: s.slice(0, 6) || '—', dot: '#64748b' };
  }

  function closePopovers() {
    document.getElementById('healthPopover')?.classList.add('hidden');
    document.getElementById('utilMenu')?.classList.add('hidden');
  }

  // === ROUTE GROUPING BUILDER ===
  function buildRouteGroups() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const groupsMap = new Map();

    const activeFinals = st.circuits.filter(c => {
      if (c.status === 'Removed') return false;
      const cd = der.circuitsDerived[c.id];
      return cd && !cd.isFeeder;
    });

    activeFinals.forEach(c => {
      const cd = der.circuitsDerived[c.id];
      const key = (c.routeGroup && c.routeGroup.trim()) ? c.routeGroup.trim() : `${c.originDb} · ${c.endBoard}`;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          isAssignedGroup: !!(c.routeGroup && c.routeGroup.trim()),
          originDb: c.originDb,
          floor: cd.floor,
          circuits: [],
        });
      }
      groupsMap.get(key).circuits.push(c);
    });

    const list = Array.from(groupsMap.values()).map(g => {
      const cids = new Set(g.circuits.map(c => c.id));
      const hops = st.trunkHops.filter(h => h.status === 'Active' && cids.has(h.circuitId));
      const rep7 = der.conduitGroups.find(cg => cg.name === g.key);
      let peakArea = 0, peakWires = 0, conduitM = 0, recPipe = '20 mm PVC HMS', fillPct = 0, pipeCost = 0, source = 'Circuit-level';
      if (rep7) {
        ({ peakAreaMm2: peakArea, peakWires, conduitM, recPipe, fillPct, pipeCost, source } = rep7);
      } else {
        peakArea = g.circuits.reduce((s, c) => s + (der.circuitsDerived[c.id]?.wireAreaMm2 || 0), 0);
        peakWires = g.circuits.reduce((s, c) => s + (der.circuitsDerived[c.id]?.wireCount || 0), 0);
        conduitM = Math.max(...g.circuits.map(c => der.circuitsDerived[c.id]?.effectiveTrunkM || 0), 0);
        const bore = peakArea <= 84 ? 211 : peakArea <= 141 ? 353 : peakArea <= 239 ? 598 : 706;
        const rate = peakArea <= 84 ? 28 : peakArea <= 141 ? 42 : peakArea <= 239 ? 68 : 84;
        recPipe = peakArea <= 84 ? '20 mm PVC HMS' : peakArea <= 141 ? '25 mm PVC HMS' : peakArea <= 239 ? '32 mm PVC HMS' : '⚠️ Split 2×25 mm';
        fillPct = Math.round((peakArea / bore) * 1000) / 10;
        pipeCost = Math.round(conduitM * rate);
      }
      const connW = g.circuits.reduce((s, c) => s + (der.circuitsDerived[c.id]?.connectedW || 0), 0);
      const realW = g.circuits.reduce((s, c) => s + (der.circuitsDerived[c.id]?.activeRealisticW || 0), 0);
      const supplies = new Set(g.circuits.map(c => der.circuitsDerived[c.id]?.supplyBucket));
      const supplyNote = (supplies.has('Inverter') && supplies.has('Mains')) ? '⚠️ Inv + Mains' : (supplies.has('Inverter') ? 'Inverter Only' : 'Mains Only');
      const hasAlerts = g.circuits.some(c => (der.circuitsDerived[c.id]?.alerts || []).length > 0);
      return { ...g, hops, peakArea, peakWires, conduitM, recPipe, fillPct, pipeCost, source, connW, realW, supplyNote, hasAlerts };
    });

    list.sort((a, b) => a.originDb.localeCompare(b.originDb) || a.key.localeCompare(b.key));
    return list;
  }

  function jumpToBoardRoute(boardName) {
    const groups = buildRouteGroups();
    const der = UI.data.derived;
    const match = groups.find(g => g.circuits.some(c => (der.circuitsDerived[c.id]?.boardsTouched || []).includes(boardName)));
    if (match) {
      UI.tab = 'routes';
      UI.floorFilter = match.floor;
      UI.dbFilter = 'ALL';
      UI.routeOnlyUnreviewed = false;
      UI.routeSearch = '';
      UI.selectedRouteKey = match.key;
      renderAll();
    } else {
      showToast(`No active final route touches ${boardName}`, 'warn');
    }
  }

  function jumpToPlateBoard(boardName) {
    UI.tab = 'plates';
    UI.plateFloor = 'ALL';
    UI.plateQuickFilter = 'ALL';
    UI.plateSearch = '';
    UI.selectedPlateBoard = boardName;
    renderAll();
  }

  // === TOP COMMAND BAR ===
  function renderTopBar() {
    const { state, derived, diff, settings } = UI.data;
    const t = derived.totals;
    const d = derived.delta || { grandTotalCost: 0 };

    const roleTag = settings.isCloud ? (settings.canPush ? ' · Push' : ' · View') : '';
    document.getElementById('schemaPill').textContent = (state.schemaVersion || 'v7.3') + roleTag;
    document.getElementById('btnLockSession')?.classList.toggle('hidden', !settings.isCloud);
    document.getElementById('syncSubtitle').textContent = `Synced ${state.syncedAt} · ${t.activeBoards} boards · ${t.activeCircuits} ckts · ${t.activePoints} pts`;

    // Health trigger badge
    const hBtn = document.getElementById('btnHealthPop');
    const hTxt = document.getElementById('healthBadgeText');
    hTxt.textContent = t.errors > 0 ? `${t.errors} 🔴 · ${t.warnings} ⚠️` : `0 🔴 · ${t.warnings} ⚠️`;
    hBtn.className = `btn text-xs font-mono tnum flex items-center gap-1.5 px-2 py-1 ${
      t.errors > 0 ? 'border-red-500/60 text-red-400' : 'text-[var(--fg)]'
    }`;

    // Health popover contents
    const sancOver = t.demandKw > t.sanctionedLimitKw;
    const topAlerts = derived.alerts.slice(0, 8);
    document.getElementById('healthPopover').innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold">Apartment Health &amp; Load</span>
        <span class="font-mono text-[11px] whitespace-nowrap shrink-0 ${t.errors > 0 ? 'text-red-400' : 'text-emerald-400'}">${t.errors} Errors · ${t.warnings} Warnings</span>
      </div>
      <div class="grid grid-cols-2 gap-1.5 font-mono tnum text-[11px]">
        <div class="card2 rounded-lg p-2">
          <div class="text-[var(--muted)]">Peak Demand (@${Math.round(state.diversityFactor*100)}%)</div>
          <div class="font-bold ${sancOver ? 'text-amber-400' : 'text-emerald-400'}">${t.demandKw} / ${t.sanctionedLimitKw} kW</div>
          <div class="text-[10px] text-[var(--muted)]">Real ${t.realisticKw} · Conn ${t.connectedKw} kW</div>
        </div>
        <div class="card2 rounded-lg p-2">
          <div class="text-[var(--muted)]">⚡ 3-Ph Inverter</div>
          <div class="font-bold text-emerald-400">${t.invKva} kVA</div>
          <div class="text-[10px] text-[var(--muted)]">${t.invRealisticKw} kW peak (${t.invDemandKw} kW dem)</div>
        </div>
      </div>
      <div class="text-[11px] text-[var(--muted)] font-mono flex items-center justify-between gap-2">
        <span class="whitespace-nowrap">${t.activeBoards} Boards · ${t.activeCircuits} Ckts · ${t.activePoints} Pts</span>
        <span class="truncate text-right">${esc(state.legrandCatalog?.defaults?.tier1Series?.split(' · ')[1] || 'Legrand')}</span>
      </div>
      ${topAlerts.length ? `
        <div class="border-t border-[var(--border)] pt-2 space-y-1 max-h-40 overflow-y-auto">
          <div class="text-[10px] uppercase tracking-wider text-[var(--muted)] font-semibold">Active Alerts (${derived.alerts.length})</div>
          ${topAlerts.map(a => `
            <div class="flex items-start gap-1.5 text-[11px] leading-snug">
              <span class="font-mono font-semibold shrink-0 ${a.level === 'error' ? 'text-red-400' : 'text-amber-400'}">${esc(a.target.split(' · ')[0].slice(0, 18))}</span>
              <span class="text-[var(--muted)] truncate">${esc(a.msg)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;

    // BoQ Pill
    const deltaCls = d.grandTotalCost > 0 ? 'text-amber-400' : d.grandTotalCost < 0 ? 'text-emerald-400' : 'text-[var(--muted)]';
    document.getElementById('boqPillText').innerHTML = `${fmtRsShort(derived.boq.grandTotalCost)}${
      d.grandTotalCost !== 0 ? ` <span class="${deltaCls}">(${fmtDeltaRs(d.grandTotalCost)})</span>` : ''
    }`;

    // Push CTA
    const pushBtn = document.getElementById('btnGoDiff');
    const pill = document.getElementById('diffCountPill');
    pill.textContent = String(diff.totalChanges);
    if (diff.totalChanges > 0) {
      pushBtn.className = 'btn-primary text-xs font-semibold flex items-center gap-1.5 px-2.5 py-1';
      pill.className = 'px-1.5 py-0.2 rounded-full text-[11px] font-mono bg-white/20 text-white';
    } else {
      pushBtn.className = 'btn text-xs font-medium flex items-center gap-1.5 px-2.5 py-1';
      pill.className = 'px-1.5 py-0.2 rounded-full text-[11px] font-mono card2 text-[var(--muted)]';
    }

    // Tabs
    const tabs = [
      { id: 'routes',   label: 'Routes' },
      { id: 'circuits', label: 'Circuits' },
      { id: 'plates',   label: 'Boards' },
      { id: 'phases',   label: 'Phases' },
      { id: 'boq',      label: 'BoQ & Push', badge: diff.totalChanges },
    ];
    document.getElementById('mainTabs').innerHTML = tabs.map(tb => `
      <button data-tab="${tb.id}" class="main-tab-btn px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition flex items-center gap-1.5 whitespace-nowrap ${
        UI.tab === tb.id ? 'bg-[var(--surface)] text-[var(--fg)] shadow-sm font-semibold' : 'text-[var(--muted)] hover:text-[var(--fg)]'
      }">${tb.label}${tb.badge > 0 ? `<span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span>` : ''}</button>
    `).join('');
    document.querySelectorAll('.main-tab-btn').forEach(b => b.addEventListener('click', () => {
      UI.tab = b.dataset.tab;
      UI.editingRouteTitle = false;
      renderAll();
    }));

    // Theme menu label
    document.getElementById('themeMenuLabel').textContent = document.documentElement.classList.contains('dark')
      ? '☀️ Switch to Light Mode' : '🌙 Switch to Dark Mode';

    // AI Drawer toggle state
    const drawer = document.getElementById('aiDrawer');
    drawer.classList.toggle('hidden', !UI.aiOpen);
    const aiBtn = document.getElementById('btnToggleAI');
    aiBtn.className = UI.aiOpen
      ? 'btn-primary text-xs font-medium flex items-center gap-1 px-2.5 py-1'
      : 'btn text-xs font-medium flex items-center gap-1 px-2.5 py-1';
    document.getElementById('aiModelPill').textContent = settings.model;
    document.getElementById('aiKeyBanner').classList.toggle('hidden', settings.hasApiKey);
  }

  // =========================================================================
  // WORKBENCH 1: ROUTES & BOARDS STUDIO (Full-Width, Zero-Clutter, All Remote Boxes)
  // =========================================================================
  function getFilteredRoutes(allGroups) {
    const der = UI.data.derived;
    const q = UI.routeSearch.trim().toLowerCase();
    return allGroups.filter(g => {
      if (UI.floorFilter !== 'ALL' && g.floor !== UI.floorFilter) return false;
      if (UI.dbFilter !== 'ALL' && g.originDb !== UI.dbFilter) return false;
      if (UI.routeOnlyUnreviewed && g.source === 'Hop-verified') return false;
      if (q) {
        const matchKey = g.key.toLowerCase().includes(q);
        const matchCkt = g.circuits.some(c => c.way.toLowerCase().includes(q) || c.id.toLowerCase().includes(q));
        const matchBd = g.circuits.some(c => (der.circuitsDerived[c.id]?.boardsTouched || []).some(b => b.toLowerCase().includes(q)));
        if (!matchKey && !matchCkt && !matchBd) return false;
      }
      return true;
    });
  }

  function renderRouteSidebarList(filtered, activeGroup) {
    const verifiedCount = filtered.filter(g => g.source === 'Hop-verified').length;
    const statsEl = document.getElementById('routeListStats');
    if (statsEl) {
      statsEl.innerHTML = `<span class="whitespace-nowrap">${filtered.length} routes · ${filtered.reduce((s, g) => s + g.circuits.length, 0)} ckts</span><span class="text-emerald-400 whitespace-nowrap">${verifiedCount} hop-ok</span>`;
    }
    const listEl = document.getElementById('routeListItems');
    if (!listEl) return;
    if (!filtered.length) {
      listEl.innerHTML = `<div class="p-4 text-center text-xs text-[var(--muted)]">No routes match filter.</div>`;
      return;
    }
    listEl.innerHTML = filtered.map(g => {
      const sel = activeGroup && g.key === activeGroup.key;
      const shortPipe = g.recPipe.includes('Split') ? '2×25mm' : g.recPipe.split(' ')[0] + 'mm';
      const dotCls = g.hasAlerts ? 'bg-amber-400' : g.source === 'Hop-verified' ? 'bg-emerald-400' : 'bg-slate-500';
      const dotTitle = g.hasAlerts ? 'Has circuit alert' : g.source === 'Hop-verified' ? 'Hop-verified' : 'Unreviewed (circuit-level est.)';
      return `
        <button data-rkey="${escAttr(g.key)}" class="route-list-btn w-full text-left px-2.5 py-2 rounded-lg border transition cursor-pointer ${
          sel ? 'border-blue-500/80 bg-blue-600/12' : 'border-transparent hover:bg-[var(--surface2)]'
        }">
          <div class="flex items-center justify-between gap-1.5">
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="w-1.5 h-1.5 rounded-full ${dotCls} shrink-0" title="${dotTitle}"></span>
              <span class="font-medium truncate">${esc(g.key.replace(/^DB\d · /, ''))}</span>
            </span>
            <span class="text-[10px] font-mono tnum px-1.5 py-0.2 rounded card2 text-[var(--muted)] shrink-0">${g.originDb}·${g.circuits.length}c</span>
          </div>
          <div class="flex items-center justify-between gap-1 mt-0.5 pl-3 text-[11px] font-mono tnum text-[var(--muted)]">
            <span>${shortPipe} · ${g.fillPct}% · ${g.conduitM}m</span>
            <span>${(g.realW/1000).toFixed(2)} kW</span>
          </div>
        </button>
      `;
    }).join('');

    document.querySelectorAll('.route-list-btn').forEach(b => b.addEventListener('click', () => {
      UI.selectedRouteKey = b.dataset.rkey;
      UI.editingRouteTitle = false;
      updateRoutesContent();
    }));
  }

  function updateRoutesContent() {
    const allGroups = buildRouteGroups();
    const filtered = getFilteredRoutes(allGroups);
    let activeGroup = filtered.find(g => g.key === UI.selectedRouteKey) || filtered[0] || null;
    if (activeGroup) UI.selectedRouteKey = activeGroup.key;

    renderRouteSidebarList(filtered, activeGroup);

    const detailEl = document.getElementById('routeDetailPane');
    if (!detailEl) return;
    const activeIdx = activeGroup ? filtered.findIndex(g => g.key === activeGroup.key) : -1;
    detailEl.innerHTML = activeGroup
      ? renderActiveRouteDetail(activeGroup, allGroups, filtered, activeIdx)
      : '<div class="card rounded-xl p-8 text-center text-[var(--muted)]">No routes match your current filter.</div>';
    if (activeGroup) wireActiveRouteEvents(activeGroup, filtered, activeIdx);
  }

  function formatModuleDisplay(item) {
    const isCtrl = item.kind === 'control';
    const spot = String(item.spotLabel || '').trim();
    const idTag = isCtrl ? (item.controlsPoint || item.controlName || '') : (item.pointName || '');
    const equip = String(item.equipment || '').trim();
    const preset = String(item.preset || '').trim();
    const title = spot || idTag || equip || preset || 'Module';
    const titleLow = title.toLowerCase();
    let equipSub = '';
    if (equip && equip.toLowerCase() !== titleLow) {
      equipSub = equip;
    } else if (isCtrl && preset) {
      equipSub = preset;
    } else if (!equip && preset && !titleLow.includes('socket') && preset.toLowerCase() !== titleLow) {
      equipSub = preset;
    }
    const showId = Boolean(idTag && idTag.toLowerCase() !== titleLow);
    const fullTip = [title, showId ? idTag : '', equip, preset].filter(Boolean).join(' · ');
    return { title, idTag: showId ? idTag : '', equipSub, fullTip };
  }

  function renderRoutesWorkbench() {
    const wb = document.getElementById('workbench');
    wb.innerHTML = `
      <div class="flex flex-col lg:flex-row gap-3 h-full min-h-0">
        <!-- Left Sidebar (Fixed clean width, never resets search focus!) -->
        <aside class="w-full lg:w-72 shrink-0 card rounded-xl p-2.5 flex flex-col gap-2 max-h-[calc(100vh-76px)]">
          <div class="grid grid-cols-3 gap-1">
            ${['Floor 24', 'Floor 25', 'ALL'].map(fl => `
              <button data-fl="${fl}" class="fl-btn py-1 rounded-md text-xs cursor-pointer transition ${
                UI.floorFilter === fl ? 'bg-blue-600 text-white font-semibold' : 'card2 text-[var(--muted)] hover:text-[var(--fg)]'
              }">${fl === 'ALL' ? 'All Flr' : fl.replace('Floor ', 'Flr ')}</button>
            `).join('')}
          </div>
          <div class="grid grid-cols-5 gap-1">
            ${['ALL', 'DB1', 'DB2', 'DB3', 'DB4'].map(db => `
              <button data-db="${db}" class="db-btn py-1 rounded-md text-[11px] font-mono cursor-pointer transition ${
                UI.dbFilter === db ? 'bg-blue-600/20 text-blue-400 border border-blue-500/40 font-semibold' : 'card2 text-[var(--muted)] hover:text-[var(--fg)]'
              }">${db}</button>
            `).join('')}
          </div>
          <div class="flex gap-1.5 min-w-0">
            <input id="routeSearchInp" type="text" value="${escAttr(UI.routeSearch)}" placeholder="Filter board, DB1-08…" class="inp flex-1 min-w-0 text-xs" />
            <button id="btnAddBoardGlobal" class="btn text-xs px-2 shrink-0" title="Add New Switchboard or Remote Box">+SB</button>
          </div>
          <div class="flex items-center justify-between gap-2 text-[11px]">
            <button id="btnToggleUnrev" class="px-2 py-0.5 rounded-full border cursor-pointer transition whitespace-nowrap shrink-0 ${
              UI.routeOnlyUnreviewed ? 'border-amber-500/60 bg-amber-500/15 text-amber-400 font-medium' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
            }">Unreviewed</button>
            <div id="routeListStats" class="font-mono tnum text-[10px] text-[var(--muted)] flex items-center gap-2 whitespace-nowrap"></div>
          </div>
          <div id="routeListItems" class="flex-1 overflow-y-auto space-y-0.5 pr-0.5"></div>
        </aside>

        <!-- Right Canvas -->
        <section id="routeDetailPane" class="flex-1 min-w-0 space-y-3 overflow-y-auto pb-4"></section>
      </div>
    `;

    // Wire static sidebar controls ONCE per tab render (preserves search focus!)
    document.querySelectorAll('.fl-btn').forEach(b => b.addEventListener('click', () => {
      UI.floorFilter = b.dataset.fl;
      renderRoutesWorkbench();
    }));
    document.querySelectorAll('.db-btn').forEach(b => b.addEventListener('click', () => {
      UI.dbFilter = b.dataset.db;
      renderRoutesWorkbench();
    }));
    document.getElementById('btnToggleUnrev').addEventListener('click', () => {
      UI.routeOnlyUnreviewed = !UI.routeOnlyUnreviewed;
      renderRoutesWorkbench();
    });
    document.getElementById('routeSearchInp').addEventListener('input', e => {
      UI.routeSearch = e.target.value;
      updateRoutesContent(); // Only refreshes list & detail — NEVER recreates input!
    });
    document.getElementById('btnAddBoardGlobal').addEventListener('click', () => openAddBoardModal());

    updateRoutesContent();
  }

  function shortPlaceLabel(name, area) {
    if (!name) return '';
    if (area && name.startsWith(area + '_')) return name.slice(area.length + 1);
    return name;
  }

  function inferPointFeedSource(pt, activePlaces, fallbackSb = '') {
    if (!pt) return { from: fallbackSb, isChain: false };
    // Plan!J set -> switch sits on Switchboard (Plan!B) and drops directly to Remote Box (Plan!J)
    if (pt.remoteBox) return { from: pt.board, isChain: false };

    const boxPl = activePlaces.find(p => p.name === pt.board);
    const boxArea = boxPl?.area || '';
    const notes = String(pt.notes || '');

    const resolveToken = (tok) => {
      if (!tok) return null;
      const low = tok.toLowerCase();
      const others = activePlaces.filter(p => p.name !== pt.board);
      // 1. Exact full name match
      let hit = others.find(p => p.name.toLowerCase() === low);
      if (hit) return hit;
      // 2. Same-area suffix or stripped-area label match (e.g. "BuffetRight" -> "DLR_BuffetRight", "W1" -> "DLR_W1")
      if (boxArea) {
        hit = others.find(p => p.area === boxArea && (
          String(p.suffix || '').toLowerCase() === low ||
          shortPlaceLabel(p.name, boxArea).toLowerCase() === low
        ));
        if (hit) return hit;
      }
      // 3. Unique suffix match anywhere
      const sufHits = others.filter(p => String(p.suffix || '').toLowerCase() === low);
      if (sufHits.length === 1) return sufHits[0];
      return null;
    };

    // Prefer explicit structured feed clauses first ("Daisy-chained +Xm from <Box>" / "Direct drop Xm from <Box>")
    const explicitRe = /(?:Daisy-chained\s+(?:\+[0-9.]+\s*m\s+)?from|Direct\s+drop\s+(?:[0-9.]+\s*m\s+)?from)\s+([A-Za-z0-9_]+)/gi;
    let match, bestPlace = null;
    while ((match = explicitRe.exec(notes)) !== null) {
      const pl = resolveToken(match[1]);
      if (pl) bestPlace = pl;
    }
    if (!bestPlace) {
      const genericRe = /\bfrom\s+([A-Za-z0-9_]+)/gi;
      while ((match = genericRe.exec(notes)) !== null) {
        const pl = resolveToken(match[1]);
        if (pl) bestPlace = pl;
      }
    }
    if (bestPlace) {
      return { from: bestPlace.name, isChain: bestPlace.kind === 'Remote Socket Box' };
    }
    return { from: fallbackSb || '', isChain: false };
  }

  function renderActiveRouteDetail(group, allGroups, filtered, activeIdx) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const activePlaces = st.places.filter(p => p.status !== 'Removed');
    const sameDbOthers = allGroups.filter(g => g.originDb === group.originDb && g.key !== group.key);
    const fillPct = Math.min(100, group.fillPct);
    const fillColor = group.fillPct > 40 ? 'var(--err)' : group.fillPct > 32 ? 'var(--warn)' : 'var(--inv)';

    const cids = new Set(group.circuits.map(c => c.id));
    const sbNames = [];
    const seen = new Set();

    // Order switchboards by Trunk_Hops order first, then remaining Plan switchboards
    const orderedHops = [...group.hops].sort((a, b) => a.hopNum - b.hopNum);
    orderedHops.forEach(h => {
      for (const bn of [h.fromPlace, h.toPlace]) {
        const pl = st.places.find(p => p.name === bn && p.status !== 'Removed');
        if (pl && pl.kind === 'Switchboard' && !seen.has(bn)) { seen.add(bn); sbNames.push(bn); }
      }
    });
    group.circuits.forEach(c => {
      if (c.endBoard) {
        const epl = st.places.find(p => p.name === c.endBoard && p.status !== 'Removed');
        if (epl && epl.kind === 'Switchboard' && !seen.has(c.endBoard)) { seen.add(c.endBoard); sbNames.push(c.endBoard); }
      }
      (der.circuitsDerived[c.id]?.boardsTouched || []).forEach(bn => {
        const pl = st.places.find(p => p.name === bn && p.status !== 'Removed');
        if (pl && pl.kind === 'Switchboard' && !seen.has(bn)) { seen.add(bn); sbNames.push(bn); }
      });
    });

    // Collect ALL unswitched Remote Socket Boxes touched by circuits in this route
    // (Points whose Plan!B is a Remote Socket Box, e.g. DLR_BuffetBack, DLR_BuffetLeft, DLR_W1_2, DLR_W2)
    const directRemBoxPts = new Map(); // boxName -> [pt, ...]
    st.plan.forEach(p => {
      if (p.status === 'Removed' || !cids.has(p.circuitId)) return;
      const bpl = st.places.find(x => x.name === p.board && x.status !== 'Removed');
      if (bpl && bpl.kind === 'Remote Socket Box') {
        if (!directRemBoxPts.has(p.board)) directRemBoxPts.set(p.board, []);
        directRemBoxPts.get(p.board).push(p);
      }
    });

    // Build hop edges
    const hopEdges = new Map();
    orderedHops.forEach(h => {
      const k = `${h.fromPlace}→${h.toPlace}`;
      if (!hopEdges.has(k)) hopEdges.set(k, { from: h.fromPlace, to: h.toPlace, lenM: (h.lengthMm || 0) / 1000, hops: [] });
      hopEdges.get(k).hops.push(h);
    });

    // Track which direct unswitched remote boxes have already been attached to a switchboard
    const attachedDirectRemBoxes = new Set();

    // Identify switchboards on this route that are fed purely via Controls!J from another
    // switchboard on the SAME route (no Trunk_Hops edge, not a circuit endBoard):
    //   1) Control-only boards (0 Plan points on this route, e.g. DLN_Main on DB2-12, PAN_Staircase on DB1-04)
    //      → suppress duplicate top-level board card; keep only the amber Controls!J branch card.
    //   2) Sub-fed switchboards (non-2-way / Moved Switch feed + own Plan points, e.g. DLR_CabinetSpots on DB1-01)
    //      → suppress duplicate top-level board card & render ONE unified full Switchboard card
    //        attached directly to the amber Controls!J connector from its parent board.
    const routeControls = st.controls.filter(ct => ct.status !== 'Removed' && cids.has(der.ctrlCalc[ct.name]?.effectiveCircuit));
    const hopTargets = new Set(Array.from(hopEdges.values()).map(e => e.to));
    const endBoardsInGroup = new Set(group.circuits.map(c => c.endBoard).filter(Boolean));
    const subordinatedCtrlOnlyBoards = new Set();
    const subFedBoardByCtrl = new Map(); // hostBoard -> { parentSb, ctrls: [...] }

    for (const bn of sbNames) {
      if (hopTargets.has(bn) || endBoardsInGroup.has(bn)) continue;
      const incomingCtrls = routeControls.filter(ct => {
        if (ct.hostBoard !== bn) return false;
        const src = der.ctrlCalc[ct.name]?.sourceBoard;
        return src && src !== bn && seen.has(src);
      });
      if (!incomingCtrls.length) continue;
      const routePtsOnBn = st.plan.filter(p => p.status !== 'Removed' && p.board === bn && cids.has(p.circuitId));
      if (routePtsOnBn.length === 0) {
        subordinatedCtrlOnlyBoards.add(bn);
      } else {
        const subFeedCtrls = incomingCtrls.filter(ct => !/2-?way/i.test(ct.action || ''));
        if (subFeedCtrls.length) {
          const parentSb = der.ctrlCalc[subFeedCtrls[0].name]?.sourceBoard;
          subFedBoardByCtrl.set(bn, { parentSb, ctrls: incomingCtrls });
        }
      }
    }

    const topLevelSbNames = sbNames.filter(bn => !subordinatedCtrlOnlyBoards.has(bn) && !subFedBoardByCtrl.has(bn));
    const topLevelSbSet = new Set(topLevelSbNames);
    const renderedSbs = new Set();

    const renderRemoteBoxNode = (rbox, rpts, feedByPt, sbArea) => {
      const rpd = der.placesDerived[rbox];
      const rBadge = seriesShortBadge(rpd?.activeSeries);

      // Group points into distinct upstream legs by (from, isChain, distMm)
      const legsMap = new Map();
      rpts.forEach(rp => {
        const f = feedByPt.get(rp.pointName) || { from: '', isChain: false };
        const dMm = rp.distMm ?? 0;
        const key = `${f.from}|${f.isChain ? 1 : 0}|${dMm}`;
        if (!legsMap.has(key)) legsMap.set(key, { from: f.from, isChain: f.isChain, distMm: dMm, pts: [] });
        legsMap.get(key).pts.push(rp);
      });
      const legs = Array.from(legsMap.values());
      const hasMultiLegs = legs.length > 1;

      let connectorHtml = '';
      if (!hasMultiLegs) {
        const leg = legs[0] || { from: '', isChain: false, distMm: 0, pts: rpts };
        const segM = round2((leg.distMm || 0) / 1000);
        const fromLbl = shortPlaceLabel(leg.from, sbArea);
        const isCh = leg.isChain;
        const tip = `${isCh ? 'Daisy-chained leg' : 'Direct drop'} from ${leg.from || 'Switchboard'} (${segM}m · Plan!M)`;
        connectorHtml = `
          <div class="shrink-0 flex flex-col items-center pt-1.5 min-w-[78px]" title="${escAttr(tip)}">
            ${fromLbl ? `<div class="text-[9px] font-mono ${isCh ? 'text-[var(--inv)] font-medium' : 'text-[var(--muted)]'} mb-0.5 max-w-[120px] truncate whitespace-nowrap">from ${esc(fromLbl)}</div>` : ''}
            <div class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border ${isCh ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-[var(--border)] bg-[var(--surface)]'}">
              ${isCh ? `<span class="text-[10px] font-mono text-[var(--inv)] font-semibold">+</span>` : ''}
              <input type="number" step="0.1" min="0" value="${segM}" data-rbox-pts="${escAttr(leg.pts.map(x => x.pointName).join(','))}"
                class="rbox-dist-inp w-10 font-mono tnum text-center bg-transparent font-semibold text-[11px] outline-none" title="${escAttr(tip)}" />
              <span class="text-[10px] font-mono text-[var(--muted)]">m</span>
            </div>
            <div class="flex items-center w-16 my-0.5">
              <div class="flex-1 border-t-2 border-dashed ${isCh ? 'border-emerald-500/70' : 'border-[var(--muted)]/60'}"></div>
              <div class="${isCh ? 'text-[var(--inv)]' : 'text-[var(--muted)]'} text-[10px] leading-none">▸</div>
            </div>
            <span class="text-[9px] font-mono ${isCh ? 'text-[var(--inv)] font-medium' : 'text-[var(--muted)]'}">${isCh ? 'Chain · Plan!M' : 'Direct · Plan!M'}</span>
          </div>
        `;
      } else {
        // Multi-leg connector: each distinct (upstream, distance) gets its own independent editable leg pill!
        const pillsHtml = legs.map(leg => {
          const segM = round2((leg.distMm || 0) / 1000);
          const fromLbl = shortPlaceLabel(leg.from, sbArea);
          const isCh = leg.isChain;
          const ways = [...new Set(leg.pts.map(p => st.circuits.find(c => c.id === p.circuitId)?.way).filter(Boolean))];
          const firstCd = der.circuitsDerived[leg.pts[0]?.circuitId];
          const dot = firstCd?.supplyBucket === 'Inverter' ? 'bg-emerald-400' : 'bg-blue-400';
          const tip = `${ways.join('/')} · ${isCh ? 'Daisy-chained' : 'Direct drop'} from ${leg.from || 'Switchboard'} (${segM}m · Plan!M) — edits only ${leg.pts.map(x => x.pointName).join(', ')}`;
          return `
            <div class="flex items-center gap-1" title="${escAttr(tip)}">
              <div class="flex items-center gap-1 px-1.5 py-0.5 rounded-md border ${isCh ? 'border-emerald-500/50 bg-emerald-500/5' : 'border-[var(--border)] bg-[var(--surface)]'}">
                <span class="w-1.5 h-1.5 rounded-full ${dot} shrink-0"></span>
                <span class="text-[10px] font-mono text-[var(--muted)] whitespace-nowrap">${esc(ways.join('/') || 'Leg')}</span>
                <span class="text-[10px] font-mono ${isCh ? 'text-[var(--inv)] font-medium' : 'text-[var(--muted)]'} whitespace-nowrap">← ${esc(fromLbl || 'SB')}</span>
                <div class="flex items-center border-l border-[var(--border)]/70 pl-1 ml-0.5">
                  ${isCh ? `<span class="text-[10px] font-mono text-[var(--inv)] font-semibold">+</span>` : ''}
                  <input type="number" step="0.1" min="0" value="${segM}" data-rbox-pts="${escAttr(leg.pts.map(x => x.pointName).join(','))}"
                    class="rbox-dist-inp w-9 font-mono tnum text-center bg-transparent font-semibold text-[11px] outline-none" />
                  <span class="text-[10px] font-mono text-[var(--muted)]">m</span>
                </div>
              </div>
              <div class="flex items-center w-4 shrink-0">
                <div class="flex-1 border-t-2 border-dashed ${isCh ? 'border-emerald-500/70' : 'border-[var(--muted)]/60'}"></div>
                <div class="${isCh ? 'text-[var(--inv)]' : 'text-[var(--muted)]'} text-[10px] leading-none">▸</div>
              </div>
            </div>
          `;
        }).join('');
        connectorHtml = `
          <div class="shrink-0 flex flex-col items-end gap-1 pt-2">
            ${pillsHtml}
            <span class="text-[9px] font-mono text-[var(--inv)] font-medium pr-4">Split legs · Plan!M</span>
          </div>
        `;
      }

      return `
        <div class="flex items-start gap-1.5 shrink-0">
          ${connectorHtml}
          <div class="w-56 shrink-0 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface2)]/70 p-2 space-y-1">
            <div class="flex items-center justify-between gap-1">
              <button data-jump-plate="${escAttr(rbox)}" class="jump-plate-btn font-mono font-semibold text-xs truncate hover:text-blue-400 cursor-pointer text-left" title="Open ${rbox} in Plate Slot Designer">${esc(rbox)}</button>
              <div class="flex items-center gap-1 shrink-0">
                <span class="text-[10px] font-mono text-[var(--muted)]" title="${escAttr(rpd?.activeSeries || '')}">${rBadge.code}</span>
                <span class="text-[10px] font-mono tnum px-1 rounded card text-[var(--muted)]">${rpd ? `${rpd.usedM}/${rpd.recPlateM}M` : ''}</span>
              </div>
            </div>
            <div class="pt-1 border-t border-[var(--border)]/70 space-y-0.5">
              ${rpts.map(rp => {
                const rpc = der.planCalc[rp.pointName];
                const rcd = der.circuitsDerived[rp.circuitId];
                const rckt = st.circuits.find(c => c.id === rp.circuitId);
                const f = feedByPt.get(rp.pointName);
                const dot = rcd?.supplyBucket === 'Inverter' ? 'bg-emerald-400' : 'bg-blue-400';
                const disp = formatModuleDisplay(rp);
                const rowTip = `${disp.fullTip} · ${rckt?.way || ''}${f?.from ? ` · ${f.isChain ? 'Chain' : 'Direct'} from ${f.from} (${round2((rp.distMm || 0) / 1000)}m)` : ''}`;
                return `
                  <div class="flex items-start justify-between gap-1 text-xs py-0.5">
                    <button data-edit-pt="${escAttr(rp.pointName)}" class="open-editpt-btn flex items-start gap-1.5 min-w-0 text-left hover:text-blue-400 cursor-pointer flex-1" title="${escAttr(rowTip)}">
                      <span class="w-1.5 h-1.5 rounded-full ${dot} shrink-0 mt-1.5"></span>
                      <span class="min-w-0 flex-1">
                        <span class="flex items-baseline gap-1 min-w-0">
                          <span class="font-medium truncate">${esc(disp.title)}</span>
                          ${disp.idTag ? `<span class="font-mono text-[10px] text-[var(--muted)] shrink-0">${esc(disp.idTag)}</span>` : ''}
                        </span>
                        ${disp.equipSub ? `<span class="block text-[10px] text-[var(--muted)] truncate leading-tight">${esc(disp.equipSub)}</span>` : ''}
                      </span>
                    </button>
                    <div class="flex items-center gap-1 shrink-0 font-mono tnum text-[11px] text-[var(--muted)] pt-0.5">
                      ${hasMultiLegs && rckt?.way ? `<span class="text-[9px] opacity-75">${esc(rckt.way)}</span>` : ''}
                      <span>${rpc.totalWatts}W</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    };

    const renderRemoteForest = (boxPtsMap, fallbackSb, sbArea) => {
      if (!boxPtsMap.size) return '';
      const feedByPt = new Map();
      for (const [, rpts] of boxPtsMap.entries()) {
        rpts.forEach(rp => feedByPt.set(rp.pointName, inferPointFeedSource(rp, activePlaces, fallbackSb)));
      }
      // Compute upstream remote boxes within this SB's remote forest
      const upstreamMap = new Map();
      for (const [rbox, rpts] of boxPtsMap.entries()) {
        const ups = [...new Set(
          rpts.map(p => feedByPt.get(p.pointName))
            .filter(f => f && f.isChain && boxPtsMap.has(f.from) && f.from !== rbox)
            .map(f => f.from)
        )];
        upstreamMap.set(rbox, ups);
      }
      // Cycle-safe depth for each box so multi-source boxes attach visually after their deepest upstream node
      const depthMemo = new Map();
      const getDepth = (box, visiting = new Set()) => {
        if (depthMemo.has(box)) return depthMemo.get(box);
        if (visiting.has(box)) return 1;
        visiting.add(box);
        const ups = upstreamMap.get(box) || [];
        const d = ups.length ? 1 + Math.max(...ups.map(u => getDepth(u, visiting))) : 1;
        visiting.delete(box);
        depthMemo.set(box, d);
        return d;
      };
      for (const rbox of boxPtsMap.keys()) getDepth(rbox);

      const childrenMap = new Map();
      const roots = [];
      for (const rbox of boxPtsMap.keys()) {
        const ups = upstreamMap.get(rbox) || [];
        if (!ups.length) {
          roots.push(rbox);
        } else {
          const parent = ups.reduce((best, u) => (getDepth(u) > getDepth(best) ? u : best), ups[0]);
          if (!childrenMap.has(parent)) childrenMap.set(parent, []);
          childrenMap.get(parent).push(rbox);
        }
      }

      const rendered = new Set();
      const renderBranch = (rbox) => {
        if (rendered.has(rbox)) return '';
        rendered.add(rbox);
        const rpts = boxPtsMap.get(rbox) || [];
        const kids = (childrenMap.get(rbox) || []).filter(k => !rendered.has(k));
        return `
          <div class="flex items-start gap-2">
            ${renderRemoteBoxNode(rbox, rpts, feedByPt, sbArea)}
            ${kids.length ? `<div class="flex flex-col gap-2">${kids.map(k => renderBranch(k)).join('')}</div>` : ''}
          </div>
        `;
      };

      let html = roots.map(r => renderBranch(r)).join('');
      // Cycle fallback: render any unvisited boxes at root level
      for (const rbox of boxPtsMap.keys()) {
        if (!rendered.has(rbox)) html += renderBranch(rbox);
      }
      return html;
    };

    const renderSwitchboardBlock = (bn, opts = {}) => {
      if (renderedSbs.has(bn)) return '';
      renderedSbs.add(bn);

      const { isSubFed = false, fedByCtrls = [], isLastTopLevel = false } = opts;
      const pl = st.places.find(p => p.name === bn);
      const pd = der.placesDerived[bn];
      const sbArea = pl?.area || '';
      const incoming = Array.from(hopEdges.values()).find(e => e.to === bn);
      const endCkt = group.circuits.find(c => c.endBoard === bn && c.estTrunkMm > 0);
      const isHopVerified = !!incoming;
      const hasEstLen = !isHopVerified && !!endCkt;
      const hopLenVal = isHopVerified ? incoming.lenM : (hasEstLen ? round2(endCkt.estTrunkMm / 1000) : '');
      const hopFrom = incoming ? incoming.from : group.originDb;

      // Separate points on this SB belonging to THIS route vs OTHER routes
      const allSbPoints = st.plan.filter(p => p.status !== 'Removed' && p.board === bn);
      const routeSbPoints = allSbPoints.filter(p => cids.has(p.circuitId));
      const otherRoutePoints = allSbPoints.filter(p => !cids.has(p.circuitId));

      const localPoints = routeSbPoints.filter(p => !der.planCalc[p.pointName]?.isRemoteBox);
      const sbRemBoxes = new Map();
      routeSbPoints.forEach(p => {
        const pc = der.planCalc[p.pointName];
        if (pc?.isRemoteBox) {
          if (!sbRemBoxes.has(pc.resolvedSockBox)) sbRemBoxes.set(pc.resolvedSockBox, []);
          sbRemBoxes.get(pc.resolvedSockBox).push(p);
        }
      });
      // Merge any unswitched points residing directly in a switched remote box (e.g. DLR_W1_2 on DLR_W1!)
      for (const [rbox, rpts] of sbRemBoxes.entries()) {
        if (directRemBoxPts.has(rbox)) {
          directRemBoxPts.get(rbox).forEach(up => {
            if (!rpts.some(x => x.pointName === up.pointName)) rpts.push(up);
          });
          attachedDirectRemBoxes.add(rbox);
        }
      }
      // Iteratively attach unswitched remote boxes chaining off this SB or any box already in sbRemBoxes
      let addedAny = true;
      while (addedAny) {
        addedAny = false;
        for (const [rbox, rpts] of directRemBoxPts.entries()) {
          if (attachedDirectRemBoxes.has(rbox)) continue;
          const feedsIntoHere = rpts.some(up => {
            const f = inferPointFeedSource(up, activePlaces, '');
            return f.from === bn || sbRemBoxes.has(f.from);
          });
          const endBoardHere = rpts.some(up => {
            const c = st.circuits.find(x => x.id === up.circuitId);
            return c && c.endBoard === bn;
          });
          if (feedsIntoHere || endBoardHere || isLastTopLevel) {
            sbRemBoxes.set(rbox, [...rpts]);
            attachedDirectRemBoxes.add(rbox);
            addedAny = true;
          }
        }
      }

      const sbControls = routeControls.filter(ct => der.ctrlCalc[ct.name]?.sourceBoard === bn);
      const sbWays = (pd?.circuits || []).map(cid => st.circuits.find(c => c.id === cid)).filter(Boolean);

      const usedPct = pd.recPlateM ? Math.min(100, Math.round((pd.usedM / pd.recPlateM) * 100)) : 0;
      const barCol = pd.spareM < 0 ? 'bg-red-500' : pd.spareM === 0 ? 'bg-amber-500' : 'bg-emerald-500';
      const sBadge = seriesShortBadge(pd.activeSeries);

      const renderPtRow = (p) => {
        const pc = der.planCalc[p.pointName];
        const ckt = st.circuits.find(c => c.id === p.circuitId);
        const cd = der.circuitsDerived[p.circuitId];
        const dot = cd?.supplyBucket === 'Inverter' ? 'bg-emerald-400' : 'bg-blue-400';
        const disp = formatModuleDisplay(p);
        return `
          <div class="flex items-start justify-between gap-1 py-0.5 px-1 rounded hover:bg-[var(--surface2)]">
            <button data-edit-pt="${escAttr(p.pointName)}" class="open-editpt-btn flex items-start gap-1.5 min-w-0 text-left flex-1 cursor-pointer" title="${escAttr(disp.fullTip + ' · ' + (ckt?.way || ''))}">
              <span class="w-1.5 h-1.5 rounded-full ${dot} shrink-0 mt-1.5"></span>
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline gap-1 min-w-0">
                  <span class="font-medium truncate">${esc(disp.title)}</span>
                  ${disp.idTag ? `<span class="font-mono text-[10px] text-[var(--muted)] shrink-0">${esc(disp.idTag)}</span>` : ''}
                </span>
                ${disp.equipSub ? `<span class="block text-[10px] text-[var(--muted)] truncate leading-tight">${esc(disp.equipSub)}</span>` : ''}
              </span>
            </button>
            <div class="flex items-center gap-1 shrink-0 pt-0.5">
              ${!pc.isOnBoardSocket ? `
                <input type="number" step="0.1" min="0" value="${round2((p.distMm || 0) / 1000)}" data-pt-dist="${escAttr(p.pointName)}"
                  class="pt-dist-inp w-11 px-1 py-0.2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono tnum text-right text-[11px]" title="Wire run from SB to fixture (m)" />
              ` : `
                <button data-mkrem-pt="${escAttr(p.pointName)}" class="open-mkrem-btn px-1.5 py-0.2 rounded border border-[var(--border)] bg-[var(--surface)] hover:border-blue-500 hover:text-blue-400 text-[10px] font-mono cursor-pointer whitespace-nowrap" title="Move ${p.pointName} into a Remote Socket Box">↗ Rem</button>
              `}
              <span class="font-mono tnum text-[11px] text-[var(--muted)] w-10 text-right">${pc.totalWatts}W</span>
            </div>
          </div>
        `;
      };

      const hopEditWay = (sbWays.find(c => cids.has(c.id)) || sbWays[0])?.way || '';
      const primaryFeedCtrl = isSubFed ? fedByCtrls[0] : null;
      const incomingConnectorHtml = isSubFed && primaryFeedCtrl ? `
          <!-- Incoming Sub-Feed Control Connector (Controls!J) -->
          <div class="shrink-0 flex flex-col items-center pt-5 px-0.5" title="Sub-fed from ${escAttr(der.ctrlCalc[primaryFeedCtrl.name]?.sourceBoard || '')} via ${escAttr(primaryFeedCtrl.name)} (${round2((primaryFeedCtrl.linkDistMm || 0) / 1000)}m · Controls!J)">
            <div class="text-[10px] font-mono text-amber-500/90 mb-0.5 max-w-[96px] truncate">${esc(shortPlaceLabel(der.ctrlCalc[primaryFeedCtrl.name]?.sourceBoard || '', sbArea))} →</div>
            <div class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-amber-500/60 bg-amber-500/5">
              <input type="number" step="0.1" min="0" value="${round2((primaryFeedCtrl.linkDistMm || 0) / 1000)}" data-ctrl-dist="${escAttr(primaryFeedCtrl.name)}"
                class="ctrl-dist-inp w-11 font-mono tnum text-center bg-transparent font-semibold text-xs outline-none" title="Sub-feed link distance saved in Controls!J (${escAttr(primaryFeedCtrl.name)})" />
              <span class="text-[10px] font-mono text-[var(--muted)]">m</span>
            </div>
            <div class="flex items-center w-20 my-1">
              <div class="flex-1 border-t-2 border-dashed border-amber-500/70"></div>
              <div class="text-amber-500 text-[10px] leading-none">▸</div>
            </div>
            <span class="text-[9px] font-mono text-amber-500/90">Controls!J</span>
          </div>
      ` : `
          <!-- Incoming Trunk Cable Run Connector -->
          <div class="shrink-0 flex flex-col items-center pt-5 px-0.5">
            <div class="text-[10px] font-mono text-[var(--muted)] mb-0.5 max-w-[92px] truncate" title="Cable runs from ${escAttr(hopFrom)} to ${escAttr(bn)}">${esc(hopFrom)} →</div>
            <div class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border ${isHopVerified ? 'border-blue-500/80 bg-[var(--surface)]' : hasEstLen ? 'border-dashed border-[var(--border)] bg-[var(--surface)]' : 'border-dashed border-amber-500/50 bg-amber-500/5'}">
              <input type="number" step="0.1" min="0" value="${hopLenVal}" placeholder="?" data-hop-from="${escAttr(hopFrom)}" data-hop-to="${escAttr(bn)}"
                class="trunk-hop-inp w-11 font-mono tnum text-center bg-transparent font-semibold text-xs outline-none" title="${isHopVerified ? `Verified cable run ${hopFrom} → ${bn} (m) · saved in Trunk_Hops` : hasEstLen ? `Estimated circuit length ${hopFrom} → ${bn} from Circuits!L (m) · edit to verify in Trunk_Hops` : `No Trunk_Hops segment set for ${bn} yet (provisional multi-board circuit) — enter meters to verify in Trunk_Hops`}" />
              <span class="text-[10px] font-mono text-[var(--muted)]">m</span>
            </div>
            <div class="flex items-center w-20 my-1">
              <div class="h-0.5 flex-1 ${isHopVerified ? 'bg-blue-500' : hasEstLen ? 'border-t border-dashed border-blue-400/70' : 'border-t border-dashed border-amber-500/60'}"></div>
              <div class="${isHopVerified || hasEstLen ? 'text-blue-500' : 'text-amber-500'} text-[10px] leading-none">▶</div>
            </div>
            <div class="flex items-center gap-1 text-[9px] font-mono text-[var(--muted)]">
              <span title="${isHopVerified ? 'Verified segment length saved in Trunk_Hops' : hasEstLen ? 'Estimated circuit length from Circuits!L' : 'Provisional multi-board circuit — add Trunk_Hops length to verify'}">${isHopVerified ? 'Cable run' : hasEstLen ? 'Est. run' : 'Unset hop'}</span>
              ${hopEditWay ? `<button type="button" data-edit-ckt="${escAttr(hopEditWay)}" class="open-editckt-btn text-blue-400 hover:underline cursor-pointer" title="Edit cable path order, upstream board, or conduit pipe for ${escAttr(hopEditWay)}">✎</button>` : ''}
            </div>
          </div>
      `;

      // Render downstream Controls branches (either full sub-fed Switchboard card or amber control stub)
      const renderedSubFedHere = new Set();
      const controlsBranchHtml = sbControls.map(ct => {
        const subEntry = subFedBoardByCtrl.get(ct.hostBoard);
        if (subEntry && subEntry.parentSb === bn) {
          if (renderedSubFedHere.has(ct.hostBoard)) return '';
          renderedSubFedHere.add(ct.hostBoard);
          return renderSwitchboardBlock(ct.hostBoard, { isSubFed: true, fedByCtrls: subEntry.ctrls });
        }
        const isOnSameRoute = topLevelSbSet.has(ct.hostBoard);
        return `
                <div class="flex items-start gap-1.5">
                  <div class="shrink-0 flex flex-col items-center pt-3">
                    <div class="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md border border-amber-500/40 bg-[var(--surface)]">
                      <input type="number" step="0.1" min="0" value="${round2((ct.linkDistMm || 0) / 1000)}" data-ctrl-dist="${escAttr(ct.name)}"
                        class="ctrl-dist-inp w-10 font-mono tnum text-center bg-transparent font-semibold text-[11px] outline-none" />
                      <span class="text-[10px] font-mono text-[var(--muted)]">m</span>
                    </div>
                    <div class="flex items-center w-14 my-0.5">
                      <div class="flex-1 border-t-2 border-dashed border-amber-500/60"></div>
                      <div class="text-amber-500 text-[10px] leading-none">▸</div>
                    </div>
                    <span class="text-[9px] font-mono text-[var(--muted)]">Controls!J</span>
                  </div>
                  <button data-edit-ctrl="${escAttr(ct.name)}" class="open-editctrl-btn w-56 text-left rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 hover:border-amber-500 p-2 space-y-0.5 cursor-pointer transition">
                    <div class="flex items-center justify-between gap-1">
                      <span class="font-mono font-semibold text-xs truncate">${esc(ct.hostBoard)}</span>
                      ${isOnSameRoute ? `<span class="text-[9px] font-mono text-amber-500/90 shrink-0" title="2-way / control link to sibling board on this route">⇄ link</span>` : ''}
                    </div>
                    <div class="text-[11px] text-[var(--muted)] truncate">${esc(ct.action)} → ${esc(ct.controlsPoint)}</div>
                  </button>
                </div>
        `;
      }).join('');

      return `
        <div class="flex items-start gap-2 shrink-0">
          ${incomingConnectorHtml}

          <!-- Switchboard Card -->
          <div class="w-72 rounded-xl border ${isSubFed ? 'border-amber-500/50' : 'border-[var(--border)]'} bg-[var(--bg)] overflow-hidden shadow-sm">
            <!-- Micro Plate Capacity Bar -->
            <div class="h-1 w-full bg-[var(--surface2)]">
              <div class="h-full ${barCol}" style="width:${usedPct}%"></div>
            </div>
            <div class="p-2.5 space-y-2">
              <div class="flex items-start justify-between gap-1">
                <div class="min-w-0">
                  <button data-jump-plate="${escAttr(bn)}" class="jump-plate-btn font-mono font-bold text-sm truncate hover:text-blue-400 cursor-pointer block max-w-full text-left" title="Open ${bn} in Plate Slot Designer">${esc(bn)}</button>
                  <div class="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono tnum text-[var(--muted)]">
                    <span>${pd.usedM}/${pd.recPlateM}M (${pd.spareM} sp) · ${pl.heightMm ? pl.heightMm + 'mm' : 'TBD'}</span>
                    <span class="inline-flex items-center gap-1 px-1 py-0.2 rounded card2 text-[10px] shrink-0" title="${escAttr(pd.activeSeries)}">
                      <span class="w-1.5 h-1.5 rounded-full border border-slate-500/40" style="background:${sBadge.dot}"></span>${sBadge.code}
                    </span>
                  </div>
                </div>
                <div class="flex items-center gap-0.5 shrink-0">
                  <button data-split-sb="${escAttr(bn)}" class="open-split-btn btn-ghost text-xs px-1.5 py-0.5" title="Split board (Chain / Y-Branch / New Circuit)">✂</button>
                  <button data-addpt-sb="${escAttr(bn)}" class="open-addpt-btn btn-ghost text-xs px-1.5 py-0.5" title="Add point/module on ${bn}">+</button>
                  <button data-edit-sb="${escAttr(bn)}" class="open-editsb-btn btn-ghost text-xs px-1.5 py-0.5" title="Edit board, Series, or archive">✎</button>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-1">
                ${sbWays.map(c => {
                  const cd = der.circuitsDerived[c.id];
                  const inRoute = cids.has(c.id);
                  const col = cd.supplyBucket === 'Inverter'
                    ? (inRoute ? 'border-emerald-500/50 text-emerald-400 bg-emerald-500/10' : 'border-[var(--border)] text-emerald-400/60')
                    : (inRoute ? 'border-blue-500/50 text-blue-400 bg-blue-500/10' : 'border-[var(--border)] text-blue-400/60');
                  return `<span class="px-1.5 py-0.2 rounded border text-[10px] font-mono ${col}">${c.way} ${cd.token}</span>`;
                }).join('')}
                ${isSubFed ? `<span class="px-1.5 py-0.2 rounded border border-amber-500/40 bg-amber-500/10 text-amber-500 text-[10px] font-mono" title="Fed via Controls!J sub-feed from parent board">Sub-feed</span>` : ''}
                ${pd.invMainsWarn ? `<span class="text-[10px] text-amber-400 font-medium" title="Keep Inverter and Mains Neutrals separate">⚠️ Inv+M</span>` : ''}
                ${pd.mixedPhasesWarn ? `<span class="text-[10px] text-amber-400 font-medium" title="Mixed 415V phases in box">⚠️ 415V</span>` : ''}
                ${pd.arteor9MWarn ? `<span class="text-[10px] text-amber-400 font-medium" title="Arteor has no 9M plate">⚠️ 9M</span>` : ''}
              </div>

              ${fedByCtrls.length ? `
                <div class="pt-1 border-t border-dashed border-amber-500/30 space-y-0.5">
                  ${fedByCtrls.map(ct => `
                    <button data-edit-ctrl="${escAttr(ct.name)}" class="open-editctrl-btn w-full flex items-center justify-between gap-1.5 py-0.5 px-1 rounded bg-amber-500/5 hover:bg-amber-500/10 text-left cursor-pointer transition" title="Edit control ${escAttr(ct.name)} (${round2((ct.linkDistMm || 0) / 1000)}m · Controls!J)">
                      <span class="flex items-center gap-1.5 min-w-0">
                        <span class="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"></span>
                        <span class="text-[11px] font-medium truncate">${esc(ct.action)} → ${esc(ct.controlsPoint)}</span>
                      </span>
                      <span class="font-mono text-[10px] text-amber-500 shrink-0">Ctrl</span>
                    </button>
                  `).join('')}
                </div>
              ` : ''}

              <div class="pt-1.5 border-t border-[var(--border)]/70 space-y-0.5">
                ${localPoints.length === 0
                  ? `<div class="text-[11px] text-[var(--muted)] italic">Master switches for remote boxes ▸</div>`
                  : localPoints.map(renderPtRow).join('')}
              </div>

              ${otherRoutePoints.length > 0 ? `
                <details class="pt-1 border-t border-dashed border-[var(--border)]/70 text-[11px]">
                  <summary class="text-[var(--muted)] cursor-pointer hover:text-[var(--fg)] select-none">+ ${otherRoutePoints.length} pt${otherRoutePoints.length === 1 ? '' : 's'} on other routes</summary>
                  <div class="mt-1 space-y-0.5 opacity-80">
                    ${otherRoutePoints.map(renderPtRow).join('')}
                  </div>
                </details>
              ` : ''}
            </div>
          </div>

          <!-- Branching Remote Socket Boxes (Direct + Horizontal Daisy-Chains) & Controls -->
          ${(sbRemBoxes.size > 0 || sbControls.length > 0) ? `
            <div class="flex flex-col gap-2">
              ${renderRemoteForest(sbRemBoxes, bn, sbArea)}
              ${controlsBranchHtml}
            </div>
          ` : ''}
        </div>
      `;
    };

    let boardCardsHtml = topLevelSbNames.map((bn, idx) =>
      renderSwitchboardBlock(bn, { isLastTopLevel: idx === topLevelSbNames.length - 1 })
    ).join('');
    // Cycle-safety fallback: if a sub-fed board was not rendered via its parent, render it at top-level
    for (const bn of subFedBoardByCtrl.keys()) {
      if (!renderedSbs.has(bn)) boardCardsHtml += renderSwitchboardBlock(bn);
    }

    // Fallback: if a route had NO switchboards (rare, only unswitched remote boxes)
    const orphanMap = new Map(
      Array.from(directRemBoxPts.entries()).filter(([rbox]) => !attachedDirectRemBoxes.has(rbox))
    );
    const orphanArea = orphanMap.size ? (st.places.find(p => p.name === Array.from(orphanMap.keys())[0])?.area || '') : '';
    const orphanRemHtml = renderRemoteForest(orphanMap, group.originDb, orphanArea);

    const supplyClasses = Object.keys(st.lists.supplyClasses).filter(k => !k.includes('Feeder'));

    return `
      <!-- Clean Route Header & Conduit Fill Strip -->
      <div class="card rounded-xl p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <!-- Step Prev / Next -->
          <div class="inline-flex rounded-lg border border-[var(--border)] overflow-hidden shrink-0">
            <button id="btnPrevRoute" ${activeIdx <= 0 ? 'disabled' : ''} class="px-2 py-1 text-xs hover:bg-[var(--surface2)] disabled:opacity-30 cursor-pointer" title="Previous route">◀</button>
            <button id="btnNextRoute" ${activeIdx < 0 || activeIdx >= filtered.length - 1 ? 'disabled' : ''} class="px-2 py-1 text-xs border-l border-[var(--border)] hover:bg-[var(--surface2)] disabled:opacity-30 cursor-pointer" title="Next route">▶</button>
          </div>

          <!-- Inline Click-to-Edit Route Title -->
          ${UI.editingRouteTitle ? `
            <div class="flex items-center gap-1.5 min-w-0">
              <input id="activeGroupNameInp" type="text" value="${escAttr(group.key)}" class="inp font-semibold text-sm w-64" />
              <button id="btnRenameGroupSave" class="btn-primary text-xs py-1">Save</button>
              <button id="btnRenameGroupCancel" class="btn-ghost text-xs py-1">Cancel</button>
            </div>
          ` : `
            <button id="btnStartRenameGroup" class="group flex items-center gap-1.5 text-left min-w-0 cursor-pointer rounded-lg px-1.5 py-0.5 hover:bg-[var(--surface2)]" title="Click to rename Conduit / Route Group (Circuits!AF)">
              <span class="font-bold text-sm truncate">${esc(group.key)}</span>
              <span class="text-[11px] text-[var(--muted)] opacity-0 group-hover:opacity-100 transition">✎</span>
            </button>
          `}

          <span class="px-2 py-0.5 rounded-full text-[10px] font-mono ${
            group.source === 'Hop-verified' ? 'bg-emerald-500/15 text-emerald-400' : 'card2 text-[var(--muted)]'
          }">${group.source}</span>

          <button id="btnNewCircuitOnRoute" class="btn text-xs py-1 text-blue-400 border-blue-500/40">+ Circuit</button>

          ${sameDbOthers.length ? `
            <div class="relative">
              <button id="btnRouteMore" class="btn text-xs py-1 px-2" title="Merge another ${group.originDb} route into this conduit">Merge ▾</button>
              <div id="routeMergePop" class="hidden popover absolute left-0 mt-1 w-72 rounded-xl p-2.5 z-40 space-y-2 text-xs">
                <div class="font-semibold">Merge ${group.originDb} Route Into This Pipe</div>
                <select id="mergeGroupSel" class="inp w-full text-xs">
                  <option value="">Choose route to absorb…</option>
                  ${sameDbOthers.map(o => `<option value="${escAttr(o.key)}">${esc(o.key)} (${o.circuits.length}c)</option>`).join('')}
                </select>
                <button id="btnMergeGroup" class="btn-primary w-full text-xs py-1">Merge Routes</button>
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Clean IS 732 Conduit Meter -->
        <div class="xl:w-80 shrink-0 space-y-1">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="font-semibold">${esc(group.recPipe)}</span>
            <span class="font-mono tnum text-[11px] text-[var(--muted)]">${group.peakWires}w · ${group.conduitM}m · ${fmtRs(group.pipeCost)}</span>
          </div>
          <div class="relative h-2 w-full rounded-full card2 overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${fillPct}%; background:${fillColor};"></div>
            <div class="absolute top-0 bottom-0 w-0.5 bg-white/80" style="left:40%;" title="IS 732 40% max fill limit"></div>
          </div>
          <div class="flex items-center justify-between text-[10px] font-mono tnum text-[var(--muted)]">
            <span>Fill <strong class="text-[var(--fg)]">${group.fillPct}%</strong> / 40% (${group.peakArea} mm²)</span>
            <span class="${group.supplyNote.includes('⚠️') ? 'text-amber-400 font-semibold' : ''}">${group.supplyNote}</span>
          </div>
        </div>
      </div>

      <!-- Visual Interactive Route Topology -->
      <div class="card rounded-xl p-3 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-semibold text-[var(--muted)] uppercase tracking-wider">Route Topology</span>
          <span class="text-[11px] text-[var(--muted)]">Click point to edit/flip supply · Click board title for Plate Designer · <code class="font-mono">↗</code> Remote · <code class="font-mono">✂</code> Split</span>
        </div>
        <div class="w-full overflow-x-auto pb-1.5">
          <div class="flex items-start gap-2 min-w-max py-1">
            <div class="shrink-0 w-20 rounded-xl border-2 border-blue-500/80 bg-[var(--bg)] p-2 text-center self-start mt-4">
              <div class="font-mono font-bold text-sm text-blue-400">${group.originDb}</div>
              <div class="text-[10px] text-[var(--muted)]">${group.floor}</div>
              <div class="mt-1 font-mono tnum text-[11px]">${group.circuits.length} ckt</div>
            </div>
            ${boardCardsHtml}
            ${orphanRemHtml}
          </div>
        </div>
      </div>

      <!-- Spacious Circuits Table -->
      <div class="card rounded-xl overflow-hidden">
        <div class="px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <span class="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">Circuits (${group.circuits.length})</span>
          <span class="font-mono tnum text-xs text-[var(--muted)]">Conn ${(group.connW / 1000).toFixed(2)} kW → <strong class="text-[var(--fg)]">${(group.realW / 1000).toFixed(2)} kW Realistic</strong></span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse text-xs">
            <thead>
              <tr class="border-b border-[var(--border)] text-[var(--muted)] bg-[var(--surface2)]/50 text-[11px]">
                <th class="py-2 px-3">Way &amp; Circuit</th>
                <th class="py-2 px-2">Supply &amp; Spec</th>
                <th class="py-2 px-2">Phase</th>
                <th class="py-2 px-2 text-right">Pts · Conn</th>
                <th class="py-2 px-2">Realistic W</th>
                <th class="py-2 px-3">Notes</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[var(--border)]/70">
              ${group.circuits.map(c => {
                const cd = der.circuitsDerived[c.id];
                const diff = cd.connectedW - cd.activeRealisticW;
                const isInv = cd.supplyBucket === 'Inverter';
                return `
                  <tr class="hover:bg-[var(--surface2)]/30">
                    <td class="py-2 px-3 align-top">
                      <div class="flex items-center gap-1.5">
                        <span class="w-1.5 h-1.5 rounded-full ${isInv ? 'bg-emerald-400' : 'bg-blue-400'}"></span>
                        <span class="font-mono font-bold">${esc(c.way)}</span>
                        <button data-edit-ckt="${escAttr(c.way)}" class="open-editckt-btn btn-ghost text-[11px] px-1 py-0" title="Rename Circuit ID, Wire/Prot Overrides, or Archive">⚙</button>
                      </div>
                      <div class="text-[11px] text-[var(--muted)] max-w-[220px] truncate mt-0.5" title="${escAttr(c.id)}">${esc(c.id.split(' · ')[1] || c.id)}</div>
                      ${cd.alerts.map(a => `<div class="text-[11px] mt-0.5 ${a.level === 'error' ? 'text-red-400' : 'text-amber-400'}">${esc(a.msg)}</div>`).join('')}
                    </td>
                    <td class="py-2 px-2 align-top space-y-1">
                      <select data-ckt-supply="${escAttr(c.way)}" class="ckt-supply-sel inp text-[11px] py-1 w-44">
                        ${supplyClasses.map(sc => `<option value="${escAttr(sc)}" ${c.supplyClass === sc ? 'selected' : ''}>${esc(sc)}</option>`).join('')}
                      </select>
                      <div class="font-mono text-[10px] text-[var(--muted)] whitespace-nowrap">${cd.activeWire}/${cd.activeEarth}mm² · ${esc(cd.activeProt.replace(' (B)', ''))} ${cd.activeRating}A</div>
                    </td>
                    <td class="py-2 px-2 align-top">
                      <div class="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
                        ${[['R','bg-red-600'],['Y','bg-amber-500'],['B','bg-blue-600']].map(([ph, bg]) => `
                          <button data-ckt-ph="${escAttr(c.way)}" data-ph="${ph}" class="ckt-ph-btn px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                            c.phase === ph ? `${bg} text-white font-bold` : 'bg-[var(--bg)] text-[var(--muted)] hover:bg-[var(--surface2)]'
                          }">${ph}</button>
                        `).join('')}
                      </div>
                    </td>
                    <td class="py-2 px-2 align-top text-right font-mono tnum whitespace-nowrap">
                      <div class="font-semibold">${cd.connectedW.toLocaleString()}W</div>
                      <div class="text-[10px] text-[var(--muted)]">${cd.pointsCount} pt${cd.pointsCount === 1 ? '' : 's'}</div>
                    </td>
                    <td class="py-2 px-2 align-top">
                      <div class="flex items-center gap-1.5">
                        <input type="number" step="50" min="0" placeholder="${cd.connectedW}" value="${c.realisticOverride ?? ''}" data-ckt-real="${escAttr(c.way)}"
                          class="ckt-real-inp inp w-20 font-mono tnum text-right text-xs py-1" />
                        ${diff !== 0 ? `<span class="font-mono tnum text-[10px] ${diff > 0 ? 'text-emerald-400' : 'text-amber-400'}">${diff > 0 ? '−' + diff : '+' + Math.abs(diff)}</span>` : ''}
                      </div>
                    </td>
                    <td class="py-2 px-3 align-top">
                      <input type="text" value="${escAttr(c.notes)}" data-ckt-note="${escAttr(c.way)}" class="ckt-note-inp inp w-full min-w-[140px] text-xs py-1" placeholder="Engineering note…" />
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function wireActiveRouteEvents(group, filtered, activeIdx) {
    document.getElementById('btnPrevRoute')?.addEventListener('click', () => {
      if (activeIdx > 0) { UI.selectedRouteKey = filtered[activeIdx - 1].key; UI.editingRouteTitle = false; updateRoutesContent(); }
    });
    document.getElementById('btnNextRoute')?.addEventListener('click', () => {
      if (activeIdx >= 0 && activeIdx < filtered.length - 1) { UI.selectedRouteKey = filtered[activeIdx + 1].key; UI.editingRouteTitle = false; updateRoutesContent(); }
    });

    // Inline click-to-edit route title (atomic assign_route_group!)
    document.getElementById('btnStartRenameGroup')?.addEventListener('click', () => {
      UI.editingRouteTitle = true;
      updateRoutesContent();
      const inp = document.getElementById('activeGroupNameInp');
      if (inp) { inp.focus(); inp.select(); }
    });
    const commitRename = async () => {
      const newName = document.getElementById('activeGroupNameInp')?.value.trim();
      UI.editingRouteTitle = false;
      if (!newName || newName === group.key) { updateRoutesContent(); return; }
      UI.selectedRouteKey = newName;
      await mutate('assign_route_group', { circuitWays: group.circuits.map(c => c.way), targetGroup: newName }, `Renamed route to "${newName}"`);
    };
    document.getElementById('btnRenameGroupSave')?.addEventListener('click', commitRename);
    document.getElementById('btnRenameGroupCancel')?.addEventListener('click', () => { UI.editingRouteTitle = false; updateRoutesContent(); });
    document.getElementById('activeGroupNameInp')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') commitRename();
      if (e.key === 'Escape') { UI.editingRouteTitle = false; updateRoutesContent(); }
    });

    // Merge popover (atomic assign_route_group!)
    document.getElementById('btnRouteMore')?.addEventListener('click', e => {
      e.stopPropagation();
      document.getElementById('routeMergePop')?.classList.toggle('hidden');
    });
    document.getElementById('btnMergeGroup')?.addEventListener('click', async () => {
      const src = document.getElementById('mergeGroupSel')?.value;
      if (!src) return;
      const srcGroup = buildRouteGroups().find(g => g.key === src);
      if (!srcGroup) return;
      const allWays = [...group.circuits, ...srcGroup.circuits].map(c => c.way);
      await mutate('assign_route_group', { circuitWays: allWays, targetGroup: group.key }, `Merged "${src}" into "${group.key}"`);
    });

    document.getElementById('btnNewCircuitOnRoute')?.addEventListener('click', () => openNewCircuitModal(group));

    // Inline trunk hop edit — Bug #3 FIXED: atomic upsert_route_hop matches each circuit's real hop!
    document.querySelectorAll('.trunk-hop-inp').forEach(inp => {
      inp.addEventListener('change', async e => {
        const lenM = parseFloat(e.target.value);
        if (isNaN(lenM) || lenM < 0) return;
        const from = e.target.dataset.hopFrom, to = e.target.dataset.hopTo;
        const der = UI.data.derived;
        const targetCkts = group.circuits.filter(c => (der.circuitsDerived[c.id]?.boardsTouched || []).includes(to));
        const ways = (targetCkts.length ? targetCkts : group.circuits).map(c => c.way);
        await mutate('upsert_route_hop', { circuitWays: ways, fromPlace: from, toPlace: to, lengthM: lenM, conduitGroup: group.key }, `Updated hop ${from}→${to} = ${lenM}m`);
      });
    });

    document.querySelectorAll('.pt-dist-inp').forEach(inp => {
      inp.addEventListener('change', e => {
        const v = parseFloat(e.target.value);
        if (isNaN(v) || v < 0) return;
        mutate('update_point', { pointName: e.target.dataset.ptDist, patch: { distM: v } }, `Updated ${e.target.dataset.ptDist} = ${v}m`);
      });
    });

    document.querySelectorAll('.rbox-dist-inp').forEach(inp => {
      inp.addEventListener('change', async e => {
        const v = parseFloat(e.target.value);
        if (isNaN(v) || v < 0) return;
        const pts = e.target.dataset.rboxPts.split(',').filter(Boolean);
        try {
          let last = null;
          for (const pn of pts) last = await apiPost('/api/mutate', { action: 'update_point', params: { pointName: pn, patch: { distM: v } } });
          if (last) { UI.data = last.payload; renderAll(); showToast(`Updated remote drop = ${v}m`); }
        } catch (err) { showToast(err.message, 'err'); }
      });
    });

    document.querySelectorAll('.ctrl-dist-inp').forEach(inp => {
      inp.addEventListener('change', e => {
        const v = parseFloat(e.target.value);
        if (isNaN(v) || v < 0) return;
        mutate('update_control', { controlName: e.target.dataset.ctrlDist, patch: { linkDistMm: Math.round(v * 1000) } }, `Updated control link = ${v}m`);
      });
    });

    document.querySelectorAll('.ckt-supply-sel').forEach(sel => {
      sel.addEventListener('change', e => mutate('update_circuit', { circuitKey: e.target.dataset.cktSupply, patch: { supplyClass: e.target.value } }, `Updated ${e.target.dataset.cktSupply} supply`));
    });
    document.querySelectorAll('.ckt-ph-btn').forEach(b => {
      b.addEventListener('click', () => mutate('update_circuit', { circuitKey: b.dataset.cktPh, patch: { phase: b.dataset.ph } }, `${b.dataset.cktPh} → Phase ${b.dataset.ph}`));
    });
    document.querySelectorAll('.ckt-real-inp').forEach(inp => {
      inp.addEventListener('change', e => {
        const raw = e.target.value.trim();
        const val = raw === '' ? null : Math.max(0, Math.round(Number(raw)));
        mutate('update_circuit', { circuitKey: e.target.dataset.cktReal, patch: { realisticOverride: val } }, `Updated ${e.target.dataset.cktReal} realistic W`);
      });
    });
    document.querySelectorAll('.ckt-note-inp').forEach(inp => {
      inp.addEventListener('change', e => mutate('update_circuit', { circuitKey: e.target.dataset.cktNote, patch: { notes: e.target.value } }));
    });

    document.querySelectorAll('.jump-plate-btn').forEach(b => b.addEventListener('click', () => jumpToPlateBoard(b.dataset.jumpPlate)));
    document.querySelectorAll('.open-split-btn').forEach(b => b.addEventListener('click', () => openSplitBoardModal(b.dataset.splitSb)));
    document.querySelectorAll('.open-mkrem-btn').forEach(b => b.addEventListener('click', () => openMakeRemoteModal(b.dataset.mkremPt)));
    document.querySelectorAll('.open-editpt-btn').forEach(b => b.addEventListener('click', () => openEditPointModal(b.dataset.editPt)));
    document.querySelectorAll('.open-addpt-btn').forEach(b => b.addEventListener('click', () => openAddPointModal(b.dataset.addptSb)));
    document.querySelectorAll('.open-editsb-btn').forEach(b => b.addEventListener('click', () => openEditBoardModal(b.dataset.editSb)));
    document.querySelectorAll('.open-editckt-btn').forEach(b => b.addEventListener('click', () => openEditCircuitModal(b.dataset.editCkt)));
    document.querySelectorAll('.open-editctrl-btn').forEach(b => b.addEventListener('click', () => openEditControlModal(b.dataset.editCtrl)));
  }

  // =========================================================================
  // WORKBENCH 2: MASTER CIRCUITS DIRECTORY, CABLE RUNS & CONDUIT PIPES
  // =========================================================================
  function getCircuitHopChain(cktId) {
    return UI.data.state.trunkHops
      .filter(h => h.status !== 'Removed' && h.circuitId === cktId)
      .sort((a, b) => a.hopNum - b.hopNum);
  }

  function nextDbWayPreview(originDb) {
    const pat = new RegExp(`^${String(originDb || 'DB1').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`, 'i');
    let maxN = 0;
    for (const c of (UI.data?.state?.circuits || [])) {
      const m = pat.exec(c.way || '');
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }
    return `${originDb}-${String(maxN + 1).padStart(2, '0')}`;
  }

  function getFilteredCircuits() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const q = UI.cktSearch.trim().toLowerCase();
    return st.circuits.filter(c => {
      if (c.status === 'Removed') return false;
      const cd = der.circuitsDerived[c.id];
      if (!cd) return false;
      if (UI.cktDbFilter === 'FEEDERS') {
        if (!cd.isFeeder) return false;
      } else if (UI.cktDbFilter !== 'ALL') {
        if (cd.isFeeder || c.originDb !== UI.cktDbFilter) return false;
      } else {
        // Default ALL shows final circuits first (Feeders accessible via Feeders pill or search)
        if (cd.isFeeder && !q) return false;
      }
      if (UI.cktSupplyFilter !== 'ALL' && cd.supplyBucket !== UI.cktSupplyFilter) return false;
      if (UI.cktQuickFilter === 'ALERTS' && !(cd.alerts && cd.alerts.length)) return false;
      if (UI.cktQuickFilter === 'EST_ONLY' && cd.activeHops > 0) return false;
      if (UI.cktQuickFilter === 'EMPTY' && (cd.isFeeder || cd.pointsCount > 0)) return false;
      if (q) {
        const hay = `${c.way} ${c.id} ${c.originDb} ${c.endBoard} ${c.routeGroup || ''} ${c.supplyClass} ${c.phase} ${c.notes || ''} ${(cd.boardsTouched || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function updateCircuitsTableBody() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const tbody = document.getElementById('circuitsTableBody');
    const countEl = document.getElementById('circuitsCountLbl');
    if (!tbody) return;
    const list = getFilteredCircuits();
    if (countEl) countEl.textContent = `${list.length} circuit${list.length === 1 ? '' : 's'} shown`;

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="10" class="py-8 text-center text-[var(--muted)]">No circuits match your current filter.</td></tr>`;
      return;
    }

    const pipeByGrp = new Map(der.conduitGroups.map(cg => [cg.name, cg]));
    tbody.innerHTML = list.map(c => {
      const cd = der.circuitsDerived[c.id];
      const hops = getCircuitHopChain(c.id);
      const isInv = cd.supplyBucket === 'Inverter';
      const shortTitle = c.id.includes(' · ') ? c.id.split(' · ').slice(1).join(' · ') : c.id;
      const cg = c.routeGroup ? pipeByGrp.get(c.routeGroup) : null;
      const pathText = hops.length
        ? [hops[0].fromPlace, ...hops.map(h => h.toPlace)].join(' → ')
        : `${c.originDb} → ${c.endBoard}`;
      const phCls = c.phase === 'R' ? 'bg-red-500/20 text-red-400'
        : c.phase === 'Y' ? 'bg-amber-500/20 text-amber-400'
        : c.phase === 'B' ? 'bg-blue-500/20 text-blue-400'
        : 'card2 text-[var(--muted)]';
      const alertHtml = (cd.alerts || []).map(a =>
        `<span class="px-1.5 py-0.2 rounded text-[10px] ${a.level === 'error' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/15 text-amber-400'}">${esc(a.msg)}</span>`
      ).join('');

      let lenCellHtml = '';
      if (hops.length <= 1) {
        const curM = hops.length === 1 ? round2((hops[0].lengthMm || 0) / 1000) : round2((c.estTrunkMm || 0) / 1000);
        const modeTag = hops.length === 1
          ? `<span class="text-[9px] text-blue-400" title="Verified Trunk_Hops #1 length">hop</span>`
          : `<span class="text-[9px] text-[var(--muted)]" title="Estimated Circuits!L length — edit or click Path to log verified hops">est</span>`;
        lenCellHtml = `
          <div class="flex items-center gap-1">
            <input type="number" step="0.1" min="0" value="${curM}" data-ct-len="${escAttr(c.way)}" data-ct-has-hop="${hops.length === 1 ? '1' : '0'}"
              class="ct-len-inp inp w-16 font-mono tnum text-right text-xs py-0.5 px-1.5" />
            <span class="font-mono text-[10px] text-[var(--muted)]">m</span>
            ${modeTag}
          </div>
        `;
      } else {
        lenCellHtml = `
          <button data-ct-edit="${escAttr(c.way)}" class="ct-edit-btn inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-500/40 bg-blue-500/10 text-blue-400 font-mono tnum text-xs hover:bg-blue-500/20 cursor-pointer" title="Click to edit individual hop lengths & board order">
            <strong>${cd.effectiveTrunkM}m</strong>
            <span class="text-[10px] opacity-80">(${hops.length} hops)</span>
          </button>
        `;
      }

      return `
        <tr class="hover:bg-[var(--surface2)]/35 align-top">
          <td class="py-2 px-3 font-mono font-bold whitespace-nowrap">${esc(c.way)}</td>
          <td class="py-2 px-2 min-w-[200px]">
            <div class="font-semibold text-xs leading-snug">${esc(shortTitle)}</div>
            <div class="flex flex-wrap items-center gap-1 mt-0.5">
              ${c.routeGroup
                ? `<span class="px-1.5 py-0.2 rounded card2 font-mono text-[10px] text-[var(--muted)]" title="Conduit / Route Group (Circuits!AF)">${cg ? cg.pipeTag + ' · ' : ''}${esc(c.routeGroup)}${cg ? ` (${cg.recPipe.replace(' PVC HMS', '')})` : ''}</span>`
                : `<span class="text-[10px] font-mono text-[var(--muted)] opacity-70">Own / ungrouped conduit</span>`}
              ${alertHtml}
            </div>
          </td>
          <td class="py-2 px-2 min-w-[165px]">
            <button data-ct-edit="${escAttr(c.way)}" class="ct-edit-btn text-left font-mono text-[11px] hover:text-blue-400 cursor-pointer" title="Click to edit cable path, board order, or conduit pipe">
              <div class="${hops.length ? 'text-[var(--fg)]' : 'text-[var(--muted)]'}">${esc(pathText)}</div>
              <div class="text-[10px] text-[var(--muted)]">${hops.length ? `${hops.length} verified leg${hops.length > 1 ? 's' : ''}` : 'Direct est. · click to set hops'}</div>
            </button>
          </td>
          <td class="py-2 px-2 whitespace-nowrap">
            <span class="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${isInv ? 'bg-emerald-500/15 text-emerald-400' : 'bg-blue-500/15 text-blue-400'}">${isInv ? '⚡ ' : ''}${esc(cd.token || c.supplyClass)}</span>
          </td>
          <td class="py-2 px-2 font-mono tnum text-[11px] whitespace-nowrap">
            <div>${cd.activeWire}mm² <span class="text-[var(--muted)]">/ ${cd.activeEarth}E</span></div>
            <div class="text-[10px] text-[var(--muted)]">${cd.activeRating}A ${esc(cd.activeProt)}</div>
          </td>
          <td class="py-2 px-2 whitespace-nowrap">${lenCellHtml}</td>
          <td class="py-2 px-2 text-center font-mono tnum">
            <span class="${!cd.isFeeder && cd.pointsCount === 0 ? 'text-amber-400 font-bold' : ''}">${cd.pointsCount}</span>
          </td>
          <td class="py-2 px-2 whitespace-nowrap">
            <div class="flex items-center gap-1 font-mono tnum text-[11px]">
              <span class="text-[var(--muted)] w-12 text-right" title="Connected Load (W)">${cd.connectedW}W</span>
              <span class="text-[var(--muted)]">/</span>
              <input type="number" step="50" min="0" placeholder="${cd.connectedW}" value="${c.realisticOverride ?? ''}" data-ct-real="${escAttr(c.way)}"
                class="ct-real-inp inp w-16 font-mono tnum text-right text-[11px] py-0.5 px-1" title="Realistic Peak Load Override (W · blank = inherit Connected)" />
            </div>
          </td>
          <td class="py-2 px-2 text-center">
            <span class="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${phCls}">${esc(c.phase || 'TBD')}</span>
          </td>
          <td class="py-2 px-3 whitespace-nowrap text-right">
            <div class="inline-flex items-center gap-1">
              <button data-ct-edit="${escAttr(c.way)}" class="ct-edit-btn btn text-[11px] py-0.5 px-2" title="Edit circuit details, cable path hops, and conduit group">⚙ Edit</button>
              ${!cd.isFeeder ? `<button data-ct-route="${escAttr(c.endBoard)}" data-ct-grp="${escAttr(c.routeGroup || '')}" data-ct-db="${escAttr(c.originDb)}" class="ct-route-btn btn-ghost text-[11px] px-1.5 py-0.5" title="Open in Tab 1 Routes">↗</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.ct-edit-btn').forEach(b => b.addEventListener('click', () => openEditCircuitModal(b.dataset.ctEdit)));
    tbody.querySelectorAll('.ct-route-btn').forEach(b => b.addEventListener('click', () => {
      const grpKey = b.dataset.ctGrp || `${b.dataset.ctDb} · ${b.dataset.ctRoute}`;
      const target = buildRouteGroups().find(g => g.key === grpKey) || buildRouteGroups().find(g => g.circuits.some(c => c.endBoard === b.dataset.ctRoute));
      if (target) {
        UI.tab = 'routes';
        UI.floorFilter = target.floor;
        UI.dbFilter = 'ALL';
        UI.routeOnlyUnreviewed = false;
        UI.selectedRouteKey = target.key;
        renderAll();
      } else {
        jumpToBoardRoute(b.dataset.ctRoute);
      }
    }));
    tbody.querySelectorAll('.ct-len-inp').forEach(inp => inp.addEventListener('change', async e => {
      const v = parseFloat(e.target.value);
      if (isNaN(v) || v < 0) return;
      const way = e.target.dataset.ctLen;
      const hasHop = e.target.dataset.ctHasHop === '1';
      const ckt = st.circuits.find(x => x.status !== 'Removed' && x.way === way);
      if (!ckt) return;
      if (hasHop) {
        const hops = getCircuitHopChain(ckt.id);
        if (hops.length === 1) {
          await mutate('upsert_trunk_hop', {
            circuitKey: way, hopNum: hops[0].hopNum,
            fromPlace: hops[0].fromPlace, toPlace: hops[0].toPlace,
            lengthM: v, conduitGroup: hops[0].conduitGroup || ckt.routeGroup || '',
            hopNotes: hops[0].hopNotes || '',
          }, `Updated ${way} cable run = ${v}m`);
          return;
        }
      }
      await mutate('update_circuit', { circuitKey: way, patch: { estTrunkMm: Math.round(v * 1000) } }, `Updated ${way} est. cable run = ${v}m`);
    }));
    tbody.querySelectorAll('.ct-real-inp').forEach(inp => inp.addEventListener('change', e => {
      const raw = e.target.value.trim();
      mutate('update_circuit', {
        circuitKey: e.target.dataset.ctReal,
        patch: { realisticOverride: raw === '' ? null : Math.max(0, Math.round(Number(raw))) },
      }, `Updated ${e.target.dataset.ctReal} realistic load`);
    }));
  }

  function renderCircuitsWorkbench() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const finals = st.circuits.filter(c => c.status !== 'Removed' && !der.circuitsDerived[c.id]?.isFeeder);
    const verifiedCnt = finals.filter(c => (der.circuitsDerived[c.id]?.activeHops || 0) > 0).length;
    const totalTrunkM = round2(finals.reduce((s, c) => s + (der.circuitsDerived[c.id]?.effectiveTrunkM || 0), 0));
    const alertCnt = finals.filter(c => (der.circuitsDerived[c.id]?.alerts || []).length > 0).length;

    const wb = document.getElementById('workbench');
    wb.innerHTML = `
      <div class="space-y-3">
        <!-- Top Compact Summary + New Circuit CTA -->
        <div class="card rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-4 text-xs font-mono tnum">
            <div><span class="text-[var(--muted)]">Final Circuits:</span> <strong class="text-sm">${finals.length}</strong></div>
            <div><span class="text-[var(--muted)]">Verified Runs:</span> <strong class="text-blue-400">${verifiedCnt}</strong> <span class="text-[var(--muted)]">/ ${finals.length}</span></div>
            <div><span class="text-[var(--muted)]">Total Trunk:</span> <strong>${totalTrunkM} m</strong></div>
            <div><span class="text-[var(--muted)]">Peak Load:</span> <strong>${der.totals.realisticKw} kW</strong> <span class="text-[var(--muted)]">(Conn ${der.totals.connectedKw} kW)</span></div>
            <div><span class="text-[var(--muted)]">Alerts:</span> <strong class="${alertCnt ? 'text-amber-400' : 'text-emerald-400'}">${alertCnt}</strong></div>
          </div>
          <button id="btnCktTabNew" class="btn-primary text-xs">+ New Circuit</button>
        </div>

        <!-- Focus-Safe Filter Toolbar + Circuits Table -->
        <div class="card rounded-xl overflow-hidden">
          <div class="p-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${[['ALL','All Finals'], ['DB1','DB1'], ['DB2','DB2'], ['DB3','DB3'], ['DB4','DB4'], ['FEEDERS','Feeders']].map(([k, lbl]) => `
                <button data-cdb="${k}" class="cdb-btn px-2.5 py-1 rounded-md font-mono text-xs cursor-pointer ${
                  UI.cktDbFilter === k ? 'bg-blue-600 text-white font-semibold' : 'card2 text-[var(--muted)] hover:text-[var(--fg)]'
                }">${lbl}</button>
              `).join('')}
              <select id="cktSupSel" class="inp text-xs py-1 ml-1">
                <option value="ALL" ${UI.cktSupplyFilter === 'ALL' ? 'selected' : ''}>All Supply</option>
                <option value="Inverter" ${UI.cktSupplyFilter === 'Inverter' ? 'selected' : ''}>⚡ Inverter</option>
                <option value="Mains" ${UI.cktSupplyFilter === 'Mains' ? 'selected' : ''}>Mains</option>
              </select>
              ${[['ALL','All'], ['EST_ONLY','Est. Only'], ['ALERTS','Alerts'], ['EMPTY','0 Pts']].map(([k, lbl]) => `
                <button data-cqf="${k}" class="cqf-btn px-2 py-0.5 rounded-full text-[11px] border cursor-pointer ${
                  UI.cktQuickFilter === k ? 'border-blue-500/70 bg-blue-600/15 text-blue-400 font-medium' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
                }">${lbl}</button>
              `).join('')}
            </div>
            <div class="flex items-center gap-2">
              <span id="circuitsCountLbl" class="text-[11px] font-mono text-[var(--muted)]"></span>
              <input id="cktSearchInp" type="text" value="${escAttr(UI.cktSearch)}" placeholder="Search way, name, board, pipe…" class="inp text-xs w-56" />
            </div>
          </div>

          <div class="overflow-x-auto max-h-[calc(100vh-205px)] overflow-y-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="sticky top-0 card2 text-[var(--muted)] text-[11px] z-10">
                <tr>
                  <th class="py-2 px-3">Way</th>
                  <th class="py-2 px-2">Circuit Name &amp; Conduit Pipe</th>
                  <th class="py-2 px-2">Cable Path (DB → Boards)</th>
                  <th class="py-2 px-2">Supply</th>
                  <th class="py-2 px-2">Wire &amp; Breaker</th>
                  <th class="py-2 px-2">Cable Run (m)</th>
                  <th class="py-2 px-2 text-center">Pts</th>
                  <th class="py-2 px-2">Conn / Real W</th>
                  <th class="py-2 px-2 text-center">Phase</th>
                  <th class="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody id="circuitsTableBody" class="divide-y divide-[var(--border)]/70"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    document.getElementById('btnCktTabNew').addEventListener('click', () => {
      const defDb = ['DB1', 'DB2', 'DB3', 'DB4'].includes(UI.cktDbFilter) ? UI.cktDbFilter : 'DB1';
      openNewCircuitModal({ originDb: defDb, key: '' });
    });
    document.querySelectorAll('.cdb-btn').forEach(b => b.addEventListener('click', () => { UI.cktDbFilter = b.dataset.cdb; renderCircuitsWorkbench(); }));
    document.getElementById('cktSupSel').addEventListener('change', e => { UI.cktSupplyFilter = e.target.value; renderCircuitsWorkbench(); });
    document.querySelectorAll('.cqf-btn').forEach(b => b.addEventListener('click', () => { UI.cktQuickFilter = b.dataset.cqf; renderCircuitsWorkbench(); }));
    document.getElementById('cktSearchInp').addEventListener('input', e => {
      UI.cktSearch = e.target.value;
      updateCircuitsTableBody(); // Preserves input focus!
    });

    updateCircuitsTableBody();
  }

  // =========================================================================
  // WORKBENCH 3: BOARDS & PLATE DESIGNER (v7.4 Series Finishes + Legrand SKU Picker)
  // =========================================================================
  function getFilteredBoards() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const q = UI.plateSearch.trim().toLowerCase();
    return st.places.filter(p => {
      if (p.status === 'Removed') return false;
      if (p.kind !== 'Switchboard' && p.kind !== 'Remote Socket Box') return false;
      const pd = der.placesDerived[p.name];
      if (UI.plateFloor !== 'ALL' && pd.floor !== UI.plateFloor) return false;
      if (UI.plateQuickFilter === 'ZERO_SPARE' && pd.spareM > 0) return false;
      if (UI.plateQuickFilter === 'INV_MAINS' && !pd.invMainsWarn) return false;
      if (UI.plateQuickFilter === 'ALERTS' && !(pd.alerts && pd.alerts.length)) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.desc.toLowerCase().includes(q) && !(pd.activeSeries || '').toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  // Group switch + socket half-tiles for the same on-board point into 1 physical unit (fixes dead ◀ ▶!)
  function groupBoardModules(mods) {
    const units = [];
    const byKey = new Map();
    for (const m of mods) {
      const k = m.groupKey || (m.kind === 'control' ? `ctrl:${m.controlName}` : m.pointName);
      if (byKey.has(k)) {
        const u = byKey.get(k);
        u.parts.push(m);
        u.widthM += m.widthM;
        u.unitPrice += (m.unitPrice || 0);
        if (m.isCustomSku) u.hasCustomSku = true;
        if (m.catNo && !u.catNos.includes(m.catNo)) u.catNos.push(m.catNo);
      } else {
        const u = {
          groupKey: k,
          kind: m.kind === 'control' ? 'control' : 'point',
          pointName: m.pointName || '',
          controlName: m.controlName || '',
          controlsPoint: m.controlsPoint || '',
          widthM: m.widthM,
          label: m.label,
          spotLabel: m.spotLabel || '',
          equipment: m.equipment || '',
          preset: m.preset || '',
          way: m.way,
          supply: m.supply,
          watts: m.watts,
          isRemote: m.isRemote,
          remoteBox: m.remoteBox,
          switchedFrom: m.switchedFrom,
          rawSlot: m.rawSlot,
          unitPrice: m.unitPrice || 0,
          hasCustomSku: Boolean(m.isCustomSku),
          catNos: m.catNo ? [m.catNo] : [],
          parts: [m],
        };
        byKey.set(k, u);
        units.push(u);
      }
    }
    return units;
  }

  function renderDeviceGlyphSvg(part) {
    const dev = ((part.isCustomSku && part.skuDesc) ? part.skuDesc : (part.device || '')).toLowerCase();
    const isSock = part.kind === 'point_socket' || part.kind === 'remote_socket' || dev.includes('socket');
    if (dev.includes('usb')) {
      return `
        <svg viewBox="0 0 40 40" class="w-9 h-9">
          <rect x="6" y="4" width="28" height="32" rx="4" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"/>
          <rect x="14" y="12" width="12" height="5" rx="2.5" fill="currentColor" opacity="0.85"/>
          <rect x="14" y="23" width="12" height="5" rx="2.5" fill="currentColor" opacity="0.85"/>
        </svg>`;
    }
    if (dev.includes('dimmer')) {
      return `
        <svg viewBox="0 0 36 40" class="w-8 h-9">
          <rect x="6" y="4" width="24" height="32" rx="4" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"/>
          <circle cx="18" cy="20" r="7" fill="none" stroke="currentColor" stroke-width="2" opacity="0.85"/>
          <line x1="18" y1="20" x2="22" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        </svg>`;
    }
    if (dev.includes('fan') || dev.includes('regulator')) {
      return `
        <svg viewBox="0 0 36 40" class="w-8 h-9">
          <rect x="6" y="4" width="24" height="32" rx="4" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"/>
          <circle cx="18" cy="21" r="6" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.85"/>
          <circle cx="12" cy="11" r="1.2" fill="currentColor"/><circle cx="18" cy="9.5" r="1.2" fill="currentColor"/><circle cx="24" cy="11" r="1.2" fill="currentColor"/>
        </svg>`;
    }
    if (isSock) {
      return `
        <svg viewBox="0 0 44 40" class="w-10 h-9">
          <rect x="4" y="4" width="36" height="32" rx="5" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"/>
          <circle cx="22" cy="13" r="2.7" fill="currentColor" opacity="0.85"/>
          <circle cx="14" cy="25" r="2.6" fill="currentColor" opacity="0.85"/>
          <circle cx="30" cy="25" r="2.6" fill="currentColor" opacity="0.85"/>
        </svg>`;
    }
    // Standard / DP / 2-Way Switch Rocker
    return `
      <svg viewBox="0 0 32 40" class="w-7 h-9">
        <rect x="6" y="4" width="20" height="32" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.55"/>
        <rect x="11" y="10" width="10" height="20" rx="2" fill="currentColor" opacity="0.22"/>
        <line x1="13" y1="24" x2="19" y2="24" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
      </svg>`;
  }

  function splitIntoPlateRows(units, plateM) {
    const rowCap = plateM === 12 ? 6 : plateM === 16 ? 8 : plateM === 18 ? 6 : Math.max(plateM, 1);
    const numRows = plateM === 12 ? 2 : plateM === 16 ? 2 : plateM === 18 ? 3 : 1;
    if (numRows === 1) {
      const used = units.reduce((s, u) => s + u.widthM, 0);
      return [{ label: `${plateM}M Frame`, items: units.map((u, idx) => ({ ...u, uIdx: idx })), spare: Math.max(0, plateM - used) }];
    }
    // Check if greedy whole-unit packing overflows any row (e.g. five 3M combos = 15M in 2x8M!)
    const packWhole = () => {
      const rows = Array.from({ length: numRows }, (_, i) => ({ label: `Row ${i + 1} · ${rowCap}M`, items: [], used: 0 }));
      let r = 0;
      for (let idx = 0; idx < units.length; idx++) {
        const u = units[idx];
        if (r < numRows - 1 && rows[r].used > 0 && rows[r].used + u.widthM > rowCap) r++;
        rows[r].items.push({ ...u, uIdx: idx });
        rows[r].used += u.widthM;
      }
      return rows;
    };
    let rows = packWhole();
    if (rows.some(row => row.used > rowCap)) {
      // Split switch + socket parts across the row boundary so every physical row obeys <= rowCap
      rows = Array.from({ length: numRows }, (_, i) => ({ label: `Row ${i + 1} · ${rowCap}M`, items: [], used: 0 }));
      let r = 0;
      for (let idx = 0; idx < units.length; idx++) {
        const u = units[idx];
        const remSpace = rowCap - rows[r].used;
        if (u.widthM <= remSpace) {
          rows[r].items.push({ ...u, uIdx: idx });
          rows[r].used += u.widthM;
        } else if (r < numRows - 1 && u.parts.length === 2 && u.parts[0].widthM <= remSpace) {
          // Place switch on end of current row and socket on start of next row (both bound to same uIdx!)
          const [p1, p2] = u.parts;
          rows[r].items.push({ ...u, uIdx: idx, widthM: p1.widthM, parts: [p1], unitPrice: p1.unitPrice || 0, catNos: p1.catNo ? [p1.catNo] : [], splitTag: '↳R' + (r + 2) });
          rows[r].used += p1.widthM;
          r++;
          rows[r].items.push({ ...u, uIdx: idx, widthM: p2.widthM, parts: [p2], unitPrice: p2.unitPrice || 0, catNos: p2.catNo ? [p2.catNo] : [], splitTag: '↰R' + r });
          rows[r].used += p2.widthM;
        } else {
          if (r < numRows - 1 && rows[r].used > 0) r++;
          rows[r].items.push({ ...u, uIdx: idx });
          rows[r].used += u.widthM;
        }
      }
    }
    return rows.map(row => ({ ...row, spare: Math.max(0, rowCap - row.used) }));
  }

  function renderPlateSidebarList(boards, activePl) {
    const der = UI.data.derived;
    const el = document.getElementById('plateListItems');
    if (!el) return;
    if (!boards.length) {
      el.innerHTML = `<div class="p-4 text-center text-xs text-[var(--muted)]">No boards match filter.</div>`;
      return;
    }
    el.innerHTML = boards.map(b => {
      const pd = der.placesDerived[b.name];
      const sel = activePl && b.name === activePl.name;
      const sb = seriesShortBadge(pd.activeSeries);
      return `
        <button data-pbd="${escAttr(b.name)}" class="plate-pick-btn w-full text-left px-2.5 py-2 rounded-lg border cursor-pointer transition ${
          sel ? 'border-blue-500/80 bg-blue-600/12' : 'border-transparent hover:bg-[var(--surface2)]'
        }">
          <div class="flex items-center justify-between gap-1">
            <span class="flex items-center gap-1.5 min-w-0">
              <span class="w-2 h-2 rounded-full border border-slate-500/50 shrink-0" style="background:${sb.dot}" title="${escAttr(pd.activeSeries)}"></span>
              <span class="font-mono font-semibold text-xs truncate">${esc(b.name)}</span>
            </span>
            <span class="font-mono tnum text-[10px] px-1.5 py-0.2 rounded card2 ${pd.spareM <= 0 ? 'text-amber-400' : 'text-[var(--muted)]'}">${pd.usedM}/${pd.recPlateM}M</span>
          </div>
          <div class="flex items-center justify-between gap-1 text-[10px] text-[var(--muted)] mt-0.5 pl-3.5">
            <span class="truncate">${b.kind === 'Remote Socket Box' ? '📦 ' : ''}${esc(b.desc)}</span>
            ${pd.alerts.length ? '<span class="text-amber-400 shrink-0">⚠</span>' : ''}
          </div>
        </button>
      `;
    }).join('');

    document.querySelectorAll('.plate-pick-btn').forEach(b => b.addEventListener('click', () => {
      UI.selectedPlateBoard = b.dataset.pbd;
      updatePlatesContent();
    }));
  }

  function updatePlatesContent() {
    const boards = getFilteredBoards();
    let activePl = boards.find(b => b.name === UI.selectedPlateBoard) || boards[0] || null;
    if (activePl) UI.selectedPlateBoard = activePl.name;

    renderPlateSidebarList(boards, activePl);
    const canvas = document.getElementById('plateCanvasPane');
    if (!canvas) return;
    canvas.innerHTML = activePl
      ? renderActivePlateCanvas(activePl)
      : '<div class="card rounded-xl p-8 text-center text-[var(--muted)]">Select a board to inspect its physical plate layout.</div>';
    if (activePl) wirePlateCanvasEvents(activePl);
  }

  function renderPlatesWorkbench() {
    const wb = document.getElementById('workbench');
    wb.innerHTML = `
      <div class="flex flex-col lg:flex-row gap-3 h-full min-h-0">
        <!-- Left Board Picker (Focus-safe search!) -->
        <aside class="w-full lg:w-72 shrink-0 card rounded-xl p-2.5 flex flex-col gap-2 max-h-[calc(100vh-76px)]">
          <div class="grid grid-cols-3 gap-1">
            ${['ALL', 'Floor 24', 'Floor 25'].map(fl => `
              <button data-pfl="${fl}" class="pfl-btn py-1 rounded-md text-xs cursor-pointer ${
                UI.plateFloor === fl ? 'bg-blue-600 text-white font-semibold' : 'card2 text-[var(--muted)] hover:text-[var(--fg)]'
              }">${fl === 'ALL' ? 'All Flr' : fl.replace('Floor ', 'Flr ')}</button>
            `).join('')}
          </div>
          <input id="plateSearchInp" type="text" value="${escAttr(UI.plateSearch)}" placeholder="Search board or finish…" class="inp text-xs" />
          <div class="flex flex-wrap gap-1">
            ${[['ALL','All'], ['ZERO_SPARE','0 Spare'], ['INV_MAINS','Inv+Mains'], ['ALERTS','Alerts']].map(([k, lbl]) => `
              <button data-pqf="${k}" class="pqf-btn px-2 py-0.5 rounded-full text-[11px] border cursor-pointer transition ${
                UI.plateQuickFilter === k ? 'border-blue-500/70 bg-blue-600/15 text-blue-400 font-medium' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
              }">${lbl}</button>
            `).join('')}
          </div>
          <div id="plateListItems" class="flex-1 overflow-y-auto space-y-0.5 pr-0.5"></div>
        </aside>

        <!-- Right Visual Plate Canvas -->
        <section id="plateCanvasPane" class="flex-1 min-w-0 space-y-3 overflow-y-auto pb-4"></section>
      </div>
    `;

    document.querySelectorAll('.pfl-btn').forEach(b => b.addEventListener('click', () => { UI.plateFloor = b.dataset.pfl; renderPlatesWorkbench(); }));
    document.querySelectorAll('.pqf-btn').forEach(b => b.addEventListener('click', () => { UI.plateQuickFilter = b.dataset.pqf; renderPlatesWorkbench(); }));
    document.getElementById('plateSearchInp').addEventListener('input', e => {
      UI.plateSearch = e.target.value;
      updatePlatesContent(); // Preserves input focus!
    });

    updatePlatesContent();
  }

  function renderActivePlateCanvas(pl) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const pd = der.placesDerived[pl.name];
    const units = groupBoardModules(pd.modules);
    const plateM = pd.recPlateM || Math.max(pd.usedM, 2);
    const plateRows = splitIntoPlateRows(units, plateM);
    const themeCls = seriesThemeClass(pd.activeSeries);
    const seriesOpts = (st.legrandCatalog?.seriesOptions || []).map(s => s.name);

    return `
      <!-- Board Header & Series / Plate Controls -->
      <div class="card rounded-xl p-3 space-y-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-mono font-bold text-base">${esc(pl.name)}</span>
              <span class="px-2 py-0.5 rounded-full card2 font-mono text-[11px] text-[var(--muted)]">${pl.kind} · ${pd.floor} · ${pl.heightMm ? pl.heightMm + ' mm' : 'Height TBD'}</span>
              <span class="px-2 py-0.5 rounded-full card2 font-mono tnum text-[11px]">${pd.usedM}M / <strong>${pd.recPlateM}M</strong> (${pd.spareM}M spare)</span>
            </div>
            <div class="text-xs text-[var(--muted)] mt-1 flex flex-wrap items-center gap-2">
              <span>${esc(pl.desc)}</span>
              <span class="font-mono tnum text-[11px] text-[var(--fg)]">
                · Plate ${fmtRs(pd.plateOnlyCost)}${pd.plateCatNo ? ` (${pd.plateCatNo})` : ''} + GI ${fmtRs(pd.giBoxCost)} + Mechs ${fmtRs(pd.devicesCost)} = <strong>${fmtRs(pd.boardTotalCost)}</strong>
              </span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button id="btnPlateToRoute" class="btn text-xs" title="Jump to this board's route in Tab 1">Route ↗</button>
            <button id="btnPlateBulkSwap" class="btn text-xs" title="Bulk swap Legrand catalog SKUs across rooms, floors, or devices">⇄ Bulk Swap</button>
            ${pl.kind === 'Switchboard' ? `<button id="btnPlateSplit" class="btn text-xs">✂ Split</button>` : ''}
            <button id="btnPlateAddMod" class="btn-primary text-xs">+ Module</button>
            <button id="btnPlateEditBoard" class="btn text-xs">✎ Edit</button>
          </div>
        </div>

        <!-- Inline v7.3 Legrand Series Selector + Plate Override -->
        <div class="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex flex-wrap items-center gap-3">
            <label class="flex items-center gap-1.5 text-[var(--muted)]">
              <span>Legrand Series:</span>
              <select id="plateSeriesSel" class="inp text-xs py-1">
                <option value="" ${!pl.seriesOverride ? 'selected' : ''}>Auto (${esc(pd.defaultSeries)})</option>
                ${seriesOpts.map(sn => `<option value="${escAttr(sn)}" ${pl.seriesOverride === sn ? 'selected' : ''}>${esc(sn)}</option>`).join('')}
              </select>
            </label>
            <label class="flex items-center gap-1.5 text-[var(--muted)]">
              <span>Plate Size:</span>
              <select id="plateOverrideSel" class="inp text-xs font-mono py-1">
                <option value="" ${!pl.plateOverride ? 'selected' : ''}>Auto (${pd.autoPlateM}M)</option>
                ${[1,2,3,4,6,8,9,12,16,18].map(m => `<option value="${m}" ${pl.plateOverride === m ? 'selected' : ''}>${m}M</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${pd.alerts.map(a => `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium ${a.level === 'error' ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/15 text-amber-400'}">${esc(a.msg)}</span>`).join('')}
          </div>
        </div>
      </div>

      <!-- Authentic Multi-Row Physical Modular Plate Frame -->
      <div class="card rounded-xl p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
          <span>Physical Left → Right Layout · <strong class="text-[var(--fg)]">${esc(pd.activeSeries || 'Modular Plate')}</strong> (click any device icon to swap Legrand SKU · drag tiles to reorder)</span>
          <span class="font-mono text-[11px]"><span class="text-emerald-400">■</span> Inverter · <span class="text-blue-400">■</span> Mains · <span class="text-amber-400">★</span> Custom SKU</span>
        </div>

        <div class="p-5 rounded-2xl border-[5px] ${themeCls} shadow-xl space-y-3 overflow-x-auto">
          ${plateRows.map(row => `
            <div class="space-y-1.5">
              ${plateRows.length > 1 ? `<div class="text-[10px] font-mono opacity-70 uppercase tracking-wider">${row.label}</div>` : ''}
              <div class="flex items-stretch gap-2 min-w-max">
                ${row.items.map(u => {
                  const uIdx = u.uIdx;
                  const isInv = u.supply === 'Inverter';
                  const topBar = isInv ? 'bg-emerald-500' : 'bg-blue-500';
                  const widthCls = u.widthM === 1 ? 'w-28' : u.widthM === 2 ? 'w-44' : u.widthM === 3 ? 'w-60' : 'w-72';
                  return `
                    <div draggable="true" data-unit-idx="${uIdx}"
                      class="slot-tile ${widthCls} shrink-0 rounded-xl border-2 mod-face overflow-hidden flex flex-col justify-between shadow-sm hover:ring-2 hover:ring-blue-500/70 transition">
                      <div class="h-1.5 ${topBar}"></div>
                      <div class="p-2 flex-1 flex flex-col justify-between gap-1.5">
                        <div class="flex items-center justify-between gap-1 text-[10px] font-mono mod-sub whitespace-nowrap">
                          <span>#${uIdx + 1}·${u.widthM}M${u.splitTag ? ` <span class="opacity-70">${u.splitTag}</span>` : ''}${u.hasCustomSku ? ' <span class="text-amber-400" title="Custom Legrand SKU Override">★</span>' : ''}</span>
                          <span class="${isInv ? 'text-emerald-400' : 'text-blue-400'} font-bold">${esc(u.way)}</span>
                        </div>

                        <!-- Tactile Faceplate Glyph(s) — Click any mechanism to pick Legrand Catalog SKU -->
                        <div class="my-0.5 flex items-center justify-center gap-1.5 py-1.5 px-1 rounded-lg border mod-well">
                          ${u.parts.map(pt => {
                            const role = pt.kind === 'control' ? 'control' : (pt.kind === 'point_switch' ? 'switch' : 'socket');
                            const shortLbl = pt.isCustomSku && pt.catNo ? pt.catNo : pt.device;
                            const tip = `Click to swap Legrand SKU\nCurrent: ${pt.catNo || 'Auto'} · ${pt.skuDesc || pt.device} (${pt.widthM}M · ${fmtRs(pt.unitPrice)})${pt.isCustomSku ? ' [Custom Override]' : ' [Auto]'}`;
                            return `
                              <button type="button" data-sku-role="${role}" data-sku-pt="${escAttr(pt.pointName || '')}" data-sku-ctrl="${escAttr(pt.controlName || '')}" data-sku-bd="${escAttr(pl.name)}"
                                title="${escAttr(tip)}"
                                class="part-sku-btn flex flex-col items-center px-1 py-0.5 rounded-md hover:bg-blue-500/15 hover:ring-1 hover:ring-blue-400/60 transition cursor-pointer relative">
                                ${pt.isCustomSku ? '<span class="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-400"></span>' : ''}
                                ${renderDeviceGlyphSvg(pt)}
                                <span class="mt-0.5 text-[9px] font-mono ${pt.isCustomSku ? 'text-amber-300 font-semibold' : 'mod-sub'} truncate max-w-[92px]">${esc(shortLbl)}</span>
                              </button>
                            `;
                          }).join('')}
                        </div>

                        ${(() => {
                          const disp = formatModuleDisplay(u);
                          const subLine = [disp.idTag, disp.equipSub].filter(Boolean).join(' · ');
                          return `
                            <button data-u-kind="${u.kind}" data-u-pt="${escAttr(u.pointName)}" data-u-ctrl="${escAttr(u.controlName)}"
                              class="tile-inspect-btn text-left cursor-pointer hover:opacity-85 space-y-0.5" title="${escAttr(disp.fullTip)}">
                              <div class="font-semibold text-xs truncate leading-tight">${esc(disp.title)}</div>
                              ${subLine ? `<div class="text-[10px] mod-sub truncate leading-tight opacity-85"><span class="font-mono">${esc(disp.idTag)}</span>${disp.idTag && disp.equipSub ? ' · ' : ''}${esc(disp.equipSub)}</div>` : ''}
                              <div class="flex items-center justify-between gap-1 text-[10px] font-mono mod-sub">
                                <span class="truncate">${u.isRemote ? `↗ ${u.remoteBox}` : u.switchedFrom ? `← ${u.switchedFrom}` : u.watts ? `${u.watts}W` : u.kind}</span>
                                ${u.unitPrice ? `<span class="shrink-0 opacity-80">${fmtRs(u.unitPrice)}</span>` : ''}
                              </div>
                            </button>
                          `;
                        })()}

                        <div class="flex items-center justify-between pt-1 border-t border-current/10">
                          <button data-smove="${uIdx}" data-dir="-1" ${uIdx === 0 ? 'disabled' : ''} class="smove-btn px-1.5 py-0.5 rounded border border-current/15 text-[10px] disabled:opacity-25 cursor-pointer">◀</button>
                          <span class="text-[9px] font-mono ${u.hasCustomSku ? 'text-amber-300 font-semibold' : 'mod-sub'} truncate max-w-[85px]" title="${escAttr(u.catNos.join(' + '))}">${esc(u.catNos[0] || (u.kind === 'control' ? 'Control' : ''))}</span>
                          <button data-smove="${uIdx}" data-dir="1" ${uIdx === units.length - 1 ? 'disabled' : ''} class="smove-btn px-1.5 py-0.5 rounded border border-current/15 text-[10px] disabled:opacity-25 cursor-pointer">▶</button>
                        </div>
                      </div>
                    </div>
                  `;
                }).join('')}

                ${Array.from({ length: row.spare }).map(() => `
                  <div class="w-20 shrink-0 rounded-xl border-2 border-dashed border-current/20 flex flex-col items-center justify-center p-2 opacity-45 text-[11px] font-mono">
                    <span>Blank</span>
                    <span>1M</span>
                  </div>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function wirePlateCanvasEvents(pl) {
    const pd = UI.data.derived.placesDerived[pl.name];
    const units = groupBoardModules(pd.modules);

    document.getElementById('plateSeriesSel')?.addEventListener('change', e => {
      mutate('update_board', { boardName: pl.name, patch: { seriesOverride: e.target.value } }, `Updated ${pl.name} Legrand series`);
    });
    document.getElementById('plateOverrideSel')?.addEventListener('change', e => {
      const v = e.target.value ? Number(e.target.value) : null;
      mutate('update_board', { boardName: pl.name, patch: { plateOverride: v } }, `Updated ${pl.name} plate override`);
    });
    document.getElementById('btnPlateToRoute')?.addEventListener('click', () => jumpToBoardRoute(pl.name));
    document.getElementById('btnPlateBulkSwap')?.addEventListener('click', () => openBulkSwapModal({ defaultBoard: pl.name }));
    document.getElementById('btnPlateSplit')?.addEventListener('click', () => openSplitBoardModal(pl.name));
    document.getElementById('btnPlateAddMod')?.addEventListener('click', () => openAddPointModal(pl.name));
    document.getElementById('btnPlateEditBoard')?.addEventListener('click', () => openEditBoardModal(pl.name));

    document.querySelectorAll('.part-sku-btn').forEach(b => b.addEventListener('click', e => {
      e.stopPropagation();
      openSkuPickerModal({
        role: b.dataset.skuRole,
        pointName: b.dataset.skuPt,
        controlName: b.dataset.skuCtrl,
        boardName: b.dataset.skuBd,
      });
    }));

    document.querySelectorAll('.tile-inspect-btn').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.uKind === 'control' && b.dataset.uCtrl) openEditControlModal(b.dataset.uCtrl);
      else if (b.dataset.uPt) openEditPointModal(b.dataset.uPt);
    }));

    const commitOrder = (newUnits) => {
      const refs = newUnits.map(u => u.kind === 'control'
        ? { kind: 'control', controlName: u.controlName }
        : { kind: 'point', pointName: u.pointName }
      );
      mutate('update_board_slots', { boardName: pl.name, orderedRefs: refs }, `Saved ${pl.name} slot order`);
    };

    document.querySelectorAll('.smove-btn').forEach(b => b.addEventListener('click', () => {
      const i = Number(b.dataset.smove), j = i + Number(b.dataset.dir);
      if (j < 0 || j >= units.length) return;
      const arr = [...units];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      commitOrder(arr);
    }));

    let dragI = null;
    document.querySelectorAll('.slot-tile').forEach(el => {
      el.addEventListener('dragstart', e => { dragI = Number(el.dataset.unitIdx); e.dataTransfer.effectAllowed = 'move'; });
      el.addEventListener('dragover', e => { if (dragI !== null) { e.preventDefault(); el.classList.add('drag-over'); } });
      el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
      el.addEventListener('drop', e => {
        if (dragI === null) return;
        e.preventDefault(); el.classList.remove('drag-over');
        const dropI = Number(el.dataset.unitIdx);
        if (dragI !== dropI) {
          const arr = [...units];
          const [mv] = arr.splice(dragI, 1);
          arr.splice(dropI, 0, mv);
          commitOrder(arr);
        }
        dragI = null;
      });
    });
  }

  // =========================================================================
  // WORKBENCH 3: 3-PHASE R / Y / B BALANCER & INVERTER KVA DASHBOARD
  // =========================================================================
  function renderPhasesWorkbench() {
    const st = UI.data.state;
    const der = UI.data.derived;
    const t = der.totals;
    const ph = der.phases;
    const div = st.diversityFactor;

    const maxAmp = Math.max(ph.R.estAmps, ph.Y.estAmps, ph.B.estAmps, 1);
    const sancPct = Math.min(100, (t.demandKw / t.sanctionedLimitKw) * 100);

    const activeFinals = st.circuits.filter(c => {
      if (c.status === 'Removed') return false;
      const cd = der.circuitsDerived[c.id];
      if (!cd || cd.isFeeder) return false;
      if (UI.phaseDbFilter !== 'ALL' && c.originDb !== UI.phaseDbFilter) return false;
      if (UI.phaseSupplyFilter !== 'ALL' && cd.supplyBucket !== UI.phaseSupplyFilter) return false;
      return true;
    });

    const wb = document.getElementById('workbench');
    wb.innerHTML = `
      <div class="space-y-3">
        <!-- Top 3 Summary Cards -->
        <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <!-- Utility Sanction Card -->
          <div class="card rounded-xl p-3.5 space-y-2.5">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">Utility Sanction (22 kW)</span>
              <span id="sanctionReadout" class="font-mono tnum font-bold text-sm ${t.demandKw > t.sanctionedLimitKw ? 'text-amber-400' : 'text-emerald-400'}">${t.demandKw} / ${t.sanctionedLimitKw} kW</span>
            </div>
            <div class="h-2.5 rounded-full card2 overflow-hidden">
              <div id="sanctionBar" class="h-full rounded-full transition-all ${t.demandKw > t.sanctionedLimitKw ? 'bg-amber-500' : 'bg-emerald-500'}" style="width:${sancPct.toFixed(1)}%"></div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label class="text-[var(--muted)] flex items-center gap-2">Diversity:
                <input id="divSlider" type="range" min="0.25" max="0.75" step="0.05" value="${div}" class="w-24 accent-blue-500" />
                <span id="divValLbl" class="font-mono tnum font-semibold text-[var(--fg)]">${Math.round(div * 100)}%</span>
              </label>
              <span class="font-mono tnum text-[11px] text-[var(--muted)]">Real ${t.realisticKw} kW · Conn ${t.connectedKw}</span>
            </div>
          </div>

          <!-- 3-Phase Inverter Sizing Card -->
          <div class="card rounded-xl p-3.5 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">⚡ 3-Ph Inverter (@ 0.8 PF)</span>
              <span id="invKvaReadout" class="font-mono tnum font-bold text-sm text-emerald-400">${t.invKva} kVA</span>
            </div>
            <div class="grid grid-cols-3 gap-1.5 text-center font-mono tnum text-[11px]">
              ${['IL', 'IP', 'IPP'].map(k => {
                const b = der.invBuckets[k];
                return `<div class="card2 rounded-lg p-1.5"><div class="text-[var(--muted)] text-[10px]">${k} (${b.ckts}c)</div><div class="font-bold">${(b.realW / 1000).toFixed(2)} kW</div></div>`;
              }).join('')}
            </div>
            <div class="text-[11px] font-mono tnum text-[var(--muted)] flex justify-between">
              <span>Inv Peak: ${t.invRealisticKw} kW</span>
              <span>Inv Demand: ${t.invDemandKw} kW</span>
            </div>
          </div>

          <!-- Stacked R / Y / B Phase Balance Card -->
          <div class="card rounded-xl p-3.5 space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">R / Y / B Balance (Inv + Mains)</span>
              <span class="font-mono tnum text-[11px] ${der.phaseImbalancePct > 15 ? 'text-amber-400' : 'text-emerald-400'}">Δ ${der.phaseImbalancePct}% · TBD ${ph.TBD.circuits}c</span>
            </div>
            <div class="space-y-1.5 font-mono tnum text-xs">
              ${[['R', 'text-red-400'], ['Y', 'text-amber-400'], ['B', 'text-blue-400']].map(([k, col]) => {
                const invW = (ph[k].invAmps / maxAmp) * 100;
                const mainsW = (ph[k].mainsAmps / maxAmp) * 100;
                return `
                  <div class="flex items-center gap-2">
                    <span class="w-4 font-bold ${col}">${k}</span>
                    <div class="flex-1 h-2.5 rounded-full card2 overflow-hidden flex" title="Inverter: ${ph[k].invAmps}A | Mains: ${ph[k].mainsAmps}A">
                      <div class="h-full bg-emerald-500" style="width:${invW.toFixed(1)}%"></div>
                      <div class="h-full bg-blue-500/80" style="width:${mainsW.toFixed(1)}%"></div>
                    </div>
                    <span class="w-40 text-right text-[11px]">${ph[k].estAmps}A <span class="text-emerald-400">(${ph[k].invAmps}⚡)</span> · ${ph[k].circuits}c</span>
                  </div>
                `;
              }).join('')}
            </div>
            <div class="flex items-center justify-between text-[10px] font-mono text-[var(--muted)]">
              <span><span class="text-emerald-400">■</span> Inverter A · <span class="text-blue-400">■</span> Mains A</span>
              <span class="${t.mixedPhaseBoards > 0 ? 'text-amber-400 font-semibold' : 'text-emerald-400'}">${t.mixedPhaseBoards} mixed-415V boxes</span>
            </div>
          </div>
        </div>

        <!-- Circuit Phase Assignment Table -->
        <div class="card rounded-xl overflow-hidden">
          <div class="p-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              ${['ALL', 'DB1', 'DB2', 'DB3', 'DB4'].map(db => `
                <button data-phdb="${db}" class="phdb-btn px-2.5 py-1 rounded-md font-mono text-xs cursor-pointer ${
                  UI.phaseDbFilter === db ? 'bg-blue-600 text-white font-semibold' : 'card2 text-[var(--muted)]'
                }">${db}</button>
              `).join('')}
              <select id="phSupSel" class="inp text-xs py-1 ml-1">
                <option value="ALL" ${UI.phaseSupplyFilter === 'ALL' ? 'selected' : ''}>All Supply</option>
                <option value="Inverter" ${UI.phaseSupplyFilter === 'Inverter' ? 'selected' : ''}>⚡ Inverter Only</option>
                <option value="Mains" ${UI.phaseSupplyFilter === 'Mains' ? 'selected' : ''}>Mains Only</option>
              </select>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <label class="flex items-center gap-1.5 text-xs text-[var(--muted)] cursor-pointer select-none" title="AI_Skills MUT-10: Keep circuits entering the same switchboard on the same phase to avoid 415V mixed-phase box warnings">
                <input id="chkSameBoardPh" type="checkbox" ${UI.keepSameBoardPhase ? 'checked' : ''} class="accent-blue-500" />
                <span>Keep same-board circuits on same phase</span>
              </label>
              <button id="btnAutoBalance" class="btn-primary text-xs">⚖ Auto-Balance (${UI.phaseDbFilter})</button>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[58vh] overflow-y-auto">
            <table class="w-full text-left border-collapse text-xs">
              <thead class="sticky top-0 card2 text-[var(--muted)] text-[11px] z-10">
                <tr>
                  <th class="py-2 px-3">Way</th>
                  <th class="py-2 px-2">Circuit &amp; Route</th>
                  <th class="py-2 px-2">Supply</th>
                  <th class="py-2 px-2 text-right">Conn W</th>
                  <th class="py-2 px-2">Realistic W</th>
                  <th class="py-2 px-3">Phase (R / Y / B)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[var(--border)]/70">
                ${activeFinals.map(c => {
                  const cd = der.circuitsDerived[c.id];
                  const isInv = cd.supplyBucket === 'Inverter';
                  const mixedBds = (cd.boardsTouched || []).filter(b => der.placesDerived[b]?.mixedPhasesWarn);
                  return `
                    <tr class="hover:bg-[var(--surface2)]/30">
                      <td class="py-2 px-3 font-mono font-bold">${esc(c.way)}</td>
                      <td class="py-2 px-2">
                        <div class="font-medium flex items-center gap-1.5">
                          <span>${esc(c.id.split(' · ')[1] || c.id)}</span>
                          ${mixedBds.length ? `<span class="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 text-[10px] font-mono" title="Mixed 415V phase on ${escAttr(mixedBds.join(', '))}">⚠️ 415V box</span>` : ''}
                        </div>
                        <div class="text-[11px] text-[var(--muted)] font-mono">${esc(c.routeGroup || c.endBoard)}</div>
                      </td>
                      <td class="py-2 px-2 font-mono text-[11px] ${isInv ? 'text-emerald-400' : 'text-blue-400'}">${isInv ? '⚡ ' : ''}${cd.token}</td>
                      <td class="py-2 px-2 text-right font-mono tnum">${cd.connectedW.toLocaleString()}</td>
                      <td class="py-2 px-2">
                        <input type="number" step="50" min="0" placeholder="${cd.connectedW}" value="${c.realisticOverride ?? ''}" data-ph-real="${escAttr(c.way)}"
                          class="ph-real-inp inp w-20 font-mono tnum text-right text-xs py-1" />
                      </td>
                      <td class="py-2 px-3">
                        <div class="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
                          ${[['R','bg-red-600'],['Y','bg-amber-500'],['B','bg-blue-600'],['TBD','bg-slate-600']].map(([p, bg]) => `
                            <button data-pway="${escAttr(c.way)}" data-pval="${p}" class="ph-set-btn px-2 py-0.5 font-mono text-[11px] cursor-pointer ${
                              c.phase === p ? `${bg} text-white font-bold` : 'bg-[var(--bg)] text-[var(--muted)] hover:bg-[var(--surface2)]'
                            }">${p}</button>
                          `).join('')}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    // Live slider preview on input + persist on change
    const slider = document.getElementById('divSlider');
    slider.addEventListener('input', e => {
      const v = parseFloat(e.target.value);
      document.getElementById('divValLbl').textContent = `${Math.round(v * 100)}%`;
      const demKw = round2((t.realisticW * v) / 1000);
      const invKva = round2(((t.invRealisticW * v) / 1000) / 0.8);
      document.getElementById('sanctionReadout').textContent = `${demKw} / ${t.sanctionedLimitKw} kW`;
      document.getElementById('sanctionBar').style.width = `${Math.min(100, (demKw / t.sanctionedLimitKw) * 100).toFixed(1)}%`;
      document.getElementById('invKvaReadout').textContent = `${invKva} kVA`;
    });
    slider.addEventListener('change', e => mutate('set_diversity', { value: parseFloat(e.target.value) }));

    document.querySelectorAll('.phdb-btn').forEach(b => b.addEventListener('click', () => { UI.phaseDbFilter = b.dataset.phdb; renderPhasesWorkbench(); }));
    document.getElementById('phSupSel').addEventListener('change', e => { UI.phaseSupplyFilter = e.target.value; renderPhasesWorkbench(); });
    document.getElementById('chkSameBoardPh').addEventListener('change', e => { UI.keepSameBoardPhase = e.target.checked; });
    document.getElementById('btnAutoBalance').addEventListener('click', () =>
      mutate('auto_balance_phases', { filterDb: UI.phaseDbFilter, keepSameBoardSamePhase: UI.keepSameBoardPhase }, `Auto-balanced R/Y/B (${UI.phaseDbFilter})`)
    );
    document.querySelectorAll('.ph-set-btn').forEach(b => b.addEventListener('click', () => mutate('update_circuit', { circuitKey: b.dataset.pway, patch: { phase: b.dataset.pval } })));
    document.querySelectorAll('.ph-real-inp').forEach(inp => inp.addEventListener('change', e => {
      const raw = e.target.value.trim();
      mutate('update_circuit', { circuitKey: e.target.dataset.phReal, patch: { realisticOverride: raw === '' ? null : Math.max(0, Math.round(Number(raw))) } });
    }));
  }

  // =========================================================================
  // WORKBENCH 4: LIVE v7.3 LEGRAND BOQ ₹ + STAGED DIFF & VERIFIED SHEET PUSH
  // =========================================================================
  function renderBoqDiffWorkbench() {
    const { derived, diff } = UI.data;
    const b = derived.boq;
    const d = derived.delta || { wireCost: 0, switchgearCost: 0, mechanismsCost: 0, platesCost: 0, conduitCost: 0, grandTotalCost: 0 };
    const t = derived.totals;

    const filteredDiff = UI.diffTabFilter === 'ALL'
      ? diff.changes
      : diff.changes.filter(c => c.tab === UI.diffTabFilter);

    const wb = document.getElementById('workbench');
    wb.innerHTML = `
      <div class="space-y-3">
        <!-- 6 Clean BoQ Summary Cards (v7.4 Mixed-Series + Custom SKU Legrand Reconciled!) -->
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5 font-mono tnum">
          ${[
            ['Polycab Wires', b.wireCost, d.wireCost, `${b.wire.reduce((s, w) => s + w.meters, 0).toFixed(0)} m total`],
            ['DX³ Switchgear', b.switchgearCost, d.switchgearCost, `${b.switchgearDinMods} DIN mods`],
            ['Legrand Mechs', b.mechanismsCost, d.mechanismsCost, `${b.mechanismsCount} units${b.customSkuCount ? ` · ${b.customSkuCount} custom` : ''}`],
            ['Plates + GI Box', b.platesCost, d.platesCost, `${fmtRsShort(b.platesOnlyCost)} + ${fmtRsShort(b.giBoxesCost)}`],
            ['PVC Conduits', b.conduitCost, d.conduitCost, `${b.conduitMeters}m (+${fmtRsShort(b.unassignedConduitCost)} ungrp)`],
            ['CORE + LEGRAND', b.grandTotalCost, d.grandTotalCost, 'Excl. appliances/DBs'],
          ].map(([title, cost, del, sub], idx) => `
            <div class="card rounded-xl p-3 ${idx === 5 ? 'border-blue-500/60 bg-blue-600/5' : ''}">
              <div class="text-[10px] uppercase tracking-wider text-[var(--muted)]">${title}</div>
              <div class="text-base font-bold mt-1">${fmtRs(cost)}</div>
              <div class="flex items-center justify-between text-[10px] mt-1 gap-1">
                <span class="text-[var(--muted)] truncate">${sub}</span>
                <span class="${del > 0 ? 'text-amber-400' : del < 0 ? 'text-emerald-400' : 'text-[var(--muted)]'} font-semibold shrink-0">${fmtDeltaRs(del)}</span>
              </div>
            </div>
          `).join('')}
        </div>

        <!-- Staged Local Diff & Verified Sheet Push Panel -->
        <div class="card rounded-xl overflow-hidden">
          <div class="p-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
            <div class="space-y-0.5">
              <div class="flex items-center gap-2">
                <span class="font-semibold text-sm">Staged Local Changes (${diff.totalChanges} edits · ${diff.totalOps} cell writes)</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-mono ${t.errors > 0 ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/15 text-emerald-400'}">
                  ${t.errors > 0 ? `${t.errors} 🔴 Fix before push` : '0 🔴 Ready to push'}
                </span>
              </div>
              <div class="text-[11px] text-[var(--muted)]">Strict v7.4 Data-Only Contract: writable columns only · verifies <code class="font-mono">Review!E6</code> &amp; appends 1 row to <code class="font-mono">Change_Log</code></div>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <input id="pushWhyInp" type="text" placeholder="Change_Log reason (optional)…" class="inp text-xs w-52" />
              <button id="btnResetDraft" class="btn-danger text-xs" ${diff.totalChanges === 0 ? 'disabled' : ''}>Discard All</button>
              <button id="btnPushSheet" class="btn-primary text-xs" ${diff.totalChanges === 0 ? 'disabled' : ''}>⬆ Push to Google Sheet</button>
            </div>
          </div>

          ${diff.totalChanges === 0 ? `
            <div class="p-6 text-center text-[var(--muted)] text-xs">No staged local edits — everything matches your live KT7/2402 v7.4 Google Sheet.</div>
          ` : `
            <div class="px-3 py-1.5 border-b border-[var(--border)] bg-[var(--surface2)]/40 flex flex-wrap items-center gap-1">
              ${['ALL', ...diff.tabsTouched].map(tb => `
                <button data-dtab="${tb}" class="dtab-btn px-2 py-0.5 rounded-full text-[11px] font-mono cursor-pointer ${
                  UI.diffTabFilter === tb ? 'bg-blue-600 text-white font-semibold' : 'card text-[var(--muted)]'
                }">${tb === 'ALL' ? `All (${diff.totalChanges})` : `${tb} (${diff.changes.filter(x => x.tab === tb).length})`}</button>
              `).join('')}
            </div>
            <div class="overflow-x-auto max-h-72 overflow-y-auto">
              <table class="w-full text-left border-collapse text-xs font-mono">
                <thead class="sticky top-0 card2 text-[var(--muted)] text-[11px]">
                  <tr>
                    <th class="py-1.5 px-2.5">Tab</th>
                    <th class="py-1.5 px-2">Row</th>
                    <th class="py-1.5 px-2">Action</th>
                    <th class="py-1.5 px-2">Target</th>
                    <th class="py-1.5 px-2">Field</th>
                    <th class="py-1.5 px-2">Before</th>
                    <th class="py-1.5 px-2">After</th>
                    <th class="py-1.5 px-2.5 text-right">Undo</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[var(--border)]/70">
                  ${filteredDiff.map((c, idx) => `
                    <tr class="hover:bg-[var(--surface2)]/30">
                      <td class="py-1.5 px-2.5 font-semibold">${esc(c.tab)}</td>
                      <td class="py-1.5 px-2 text-[var(--muted)]">R${c.row}</td>
                      <td class="py-1.5 px-2"><span class="px-1.5 py-0.2 rounded text-[10px] ${c.action === 'Append' ? 'bg-emerald-500/20 text-emerald-400' : c.action === 'Archive' ? 'bg-red-500/20 text-red-400' : 'bg-blue-500/20 text-blue-400'}">${c.action}</span></td>
                      <td class="py-1.5 px-2 truncate max-w-[170px]" title="${escAttr(c.targetId)}">${esc(c.targetId)}</td>
                      <td class="py-1.5 px-2 text-[var(--muted)]">${esc(c.field)}</td>
                      <td class="py-1.5 px-2 text-[var(--muted)] max-w-[150px] truncate" title="${escAttr(c.before)}">${esc(c.before)}</td>
                      <td class="py-1.5 px-2 text-emerald-400 font-semibold max-w-[190px] truncate" title="${escAttr(c.after)}">${esc(c.after)}</td>
                      <td class="py-1.5 px-2.5 text-right">
                        <button data-rev-idx="${idx}" class="revert-chg-btn btn-ghost text-[11px] px-1.5 py-0.2 hover:text-amber-400" title="Revert this single edit back to baseline">↩</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <!-- Reference BoQ Breakdown: Legrand Series + Wires + Conduits -->
        <div class="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <!-- Legrand v7.4 Series Breakdown -->
          <div class="card rounded-xl overflow-hidden">
            <div class="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <span class="font-semibold text-xs">Legrand Series Breakdown (v7.4)</span>
              <button id="btnBoqBulkSwap" class="btn text-[11px] py-0.5 px-2">⇄ Bulk Swap SKUs</button>
            </div>
            <table class="w-full text-left border-collapse text-xs font-mono tnum">
              <thead class="card2 text-[var(--muted)] text-[10px]">
                <tr><th class="py-1.5 px-2.5">Series</th><th class="py-1.5 px-1.5 text-right">Bds</th><th class="py-1.5 px-1.5 text-right">Mechs</th><th class="py-1.5 px-2.5 text-right">Net Total</th></tr>
              </thead>
              <tbody class="divide-y divide-[var(--border)]/70">
                ${(b.seriesBreakdown || []).map(s => {
                  const sb = seriesShortBadge(s.series);
                  return `
                    <tr>
                      <td class="py-1.5 px-2.5">
                        <span class="inline-flex items-center gap-1.5">
                          <span class="w-2 h-2 rounded-full border border-slate-500/40 shrink-0" style="background:${sb.dot}"></span>
                          <span class="whitespace-nowrap" title="${escAttr(s.series)}">${esc(s.series)}</span>
                        </span>
                      </td>
                      <td class="py-1.5 px-1.5 text-right">${s.boards}</td>
                      <td class="py-1.5 px-1.5 text-right">${s.mechanisms}</td>
                      <td class="py-1.5 px-2.5 text-right font-semibold">${fmtRs(s.totalCost)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>

          <!-- Wire BoQ -->
          <div class="card rounded-xl overflow-hidden">
            <div class="px-3 py-2 border-b border-[var(--border)] font-semibold text-xs">Polycab Wire BoQ by Gauge</div>
            <table class="w-full text-left border-collapse text-xs font-mono tnum">
              <thead class="card2 text-[var(--muted)] text-[10px]">
                <tr><th class="py-1.5 px-2.5">Gauge</th><th class="py-1.5 px-1.5 text-right">Meters</th><th class="py-1.5 px-1.5 text-right">Coils</th><th class="py-1.5 px-1.5 text-right">₹/m</th><th class="py-1.5 px-2.5 text-right">Est. ₹</th></tr>
              </thead>
              <tbody class="divide-y divide-[var(--border)]/70">
                ${b.wire.map(w => `
                  <tr>
                    <td class="py-1.5 px-2.5 font-semibold">${w.size} mm²</td>
                    <td class="py-1.5 px-1.5 text-right">${w.meters}</td>
                    <td class="py-1.5 px-1.5 text-right">${w.coils}</td>
                    <td class="py-1.5 px-1.5 text-right text-[var(--muted)]">${fmtRsDec(w.ratePerM)}</td>
                    <td class="py-1.5 px-2.5 text-right font-semibold">${fmtRs(w.cost)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <!-- Conduit Schedule -->
          <div class="card rounded-xl overflow-hidden">
            <div class="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between">
              <span class="font-semibold text-xs">Conduit Schedule (${derived.conduitGroups.length} Grouped)</span>
              <span class="text-[10px] font-mono text-[var(--muted)]">+${b.unassignedConduitRoutes} ungrouped</span>
            </div>
            <div class="overflow-x-auto overflow-y-auto max-h-56">
              <table class="w-full text-left border-collapse text-xs font-mono tnum">
                <thead class="sticky top-0 card2 text-[var(--muted)] text-[10px]">
                  <tr><th class="py-1.5 px-2">Tag</th><th class="py-1.5 px-1.5">Route</th><th class="py-1.5 px-1.5 text-right">Len</th><th class="py-1.5 px-1.5">Pipe</th><th class="py-1.5 px-2 text-right">₹</th></tr>
                </thead>
                <tbody class="divide-y divide-[var(--border)]/70">
                  ${derived.conduitGroups.map(cg => `
                    <tr>
                      <td class="py-1.5 px-2 font-bold">${cg.pipeTag}</td>
                      <td class="py-1.5 px-1.5 truncate max-w-[115px]" title="${escAttr(cg.name)}">${esc(cg.name.replace(/^DB\d · /, ''))}</td>
                      <td class="py-1.5 px-1.5 text-right whitespace-nowrap">${cg.conduitM}m</td>
                      <td class="py-1.5 px-1.5 whitespace-nowrap">${cg.recPipe.replace(' PVC HMS', '')} (${cg.fillPct}%)</td>
                      <td class="py-1.5 px-2 text-right whitespace-nowrap">${fmtRs(cg.pipeCost)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        ${(b.dbPanels || []).length ? `
          <div class="card rounded-xl overflow-hidden">
            <div class="px-3 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-xs">DB Enclosures &amp; Outgoing DX³ Switchgear Capacity (v7.4.5 · mirrors <code class="font-mono">Reports 5A/5B</code>)</span>
              <span class="font-mono tnum text-[11px] text-[var(--muted)]">10A/16A C-Curve MCBs · 10A/16A/20A/32A RCBOs · ${b.switchgearDinMods} outgoing DIN · ${fmtRs(b.switchgearCost)}</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-xs font-mono tnum">
                <thead class="card2 text-[var(--muted)] text-[10px]">
                  <tr>
                    <th class="py-1.5 px-2.5">Panel</th>
                    <th class="py-1.5 px-2">Assigned Enclosure</th>
                    <th class="py-1.5 px-1.5 text-right">10A C</th>
                    <th class="py-1.5 px-1.5 text-right">16A C</th>
                    <th class="py-1.5 px-1.5 text-right">10A RCBO</th>
                    <th class="py-1.5 px-1.5 text-right">16A RCBO</th>
                    <th class="py-1.5 px-1.5 text-right">20/32A RCBO</th>
                    <th class="py-1.5 px-1.5 text-right">4P</th>
                    <th class="py-1.5 px-1.5 text-right">Out DIN</th>
                    <th class="py-1.5 px-2">Enclosure Fit</th>
                    <th class="py-1.5 px-2.5 text-right">Breaker ₹</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[var(--border)]/70">
                  ${(b.dbPanels || []).map(p => `
                    <tr class="${p.overflow ? 'bg-red-500/10' : ''}">
                      <td class="py-1.5 px-2.5 font-bold">${esc(p.db)}</td>
                      <td class="py-1.5 px-2 font-sans text-[var(--muted)] whitespace-nowrap">${esc(p.enclosure)}</td>
                      <td class="py-1.5 px-1.5 text-right">${p.mcb10}</td>
                      <td class="py-1.5 px-1.5 text-right">${p.mcb16}</td>
                      <td class="py-1.5 px-1.5 text-right ${p.rcbo10 ? 'text-cyan-400 font-semibold' : ''}">${p.rcbo10}</td>
                      <td class="py-1.5 px-1.5 text-right">${p.rcbo16}</td>
                      <td class="py-1.5 px-1.5 text-right">${p.rcbo20 + p.rcbo32}</td>
                      <td class="py-1.5 px-1.5 text-right">${p.feeder4p}</td>
                      <td class="py-1.5 px-1.5 text-right font-semibold">${p.outDin}M</td>
                      <td class="py-1.5 px-2 whitespace-nowrap"><span class="px-1.5 py-0.5 rounded text-[10px] ${p.overflow ? 'bg-red-500/20 text-red-400 font-bold' : 'bg-emerald-500/15 text-emerald-400'}">${esc(p.fitText)}</span></td>
                      <td class="py-1.5 px-2.5 text-right font-semibold">${fmtRs(p.breakerCost)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
        ${(b.customSkuBreakdown || []).length ? `
          <div class="card rounded-xl overflow-hidden">
            <div class="px-3 py-2 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <span class="font-semibold text-xs">★ Active Custom Legrand SKU Overrides (${b.customSkuCount} modules · mirrors <code class="font-mono">Dealer_Order</code> Sec 3A)</span>
              <span class="font-mono tnum text-xs font-semibold">${fmtRs((b.customSkuBreakdown || []).reduce((s, x) => s + x.totalNet, 0))}</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left border-collapse text-xs font-mono tnum">
                <thead class="card2 text-[var(--muted)] text-[10px]">
                  <tr>
                    <th class="py-1.5 px-2.5">Cat. No.</th>
                    <th class="py-1.5 px-2">Series</th>
                    <th class="py-1.5 px-2">Legrand Description</th>
                    <th class="py-1.5 px-1.5 text-center">M</th>
                    <th class="py-1.5 px-1.5 text-right">Qty</th>
                    <th class="py-1.5 px-2 text-right">Unit Net</th>
                    <th class="py-1.5 px-2.5 text-right">Net Total</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-[var(--border)]/70">
                  ${(b.customSkuBreakdown || []).map(x => `
                    <tr>
                      <td class="py-1.5 px-2.5 font-bold text-amber-400">${esc(x.catNo)}</td>
                      <td class="py-1.5 px-2 text-[var(--muted)] whitespace-nowrap">${esc(x.series)}</td>
                      <td class="py-1.5 px-2 font-sans">${esc(x.desc)}</td>
                      <td class="py-1.5 px-1.5 text-center">${x.mods}M</td>
                      <td class="py-1.5 px-1.5 text-right font-semibold">${x.qty}</td>
                      <td class="py-1.5 px-2 text-right">${fmtRs(x.unitNet)}</td>
                      <td class="py-1.5 px-2.5 text-right font-semibold">${fmtRs(x.totalNet)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('btnBoqBulkSwap')?.addEventListener('click', () => openBulkSwapModal());
    document.querySelectorAll('.dtab-btn').forEach(b => b.addEventListener('click', () => { UI.diffTabFilter = b.dataset.dtab; renderBoqDiffWorkbench(); }));
    document.querySelectorAll('.revert-chg-btn').forEach(b => b.addEventListener('click', async () => {
      const chg = filteredDiff[Number(b.dataset.revIdx)];
      if (!chg) return;
      if (!confirm(`Revert ${chg.tab} R${chg.row} (${chg.field}: ${chg.after} → ${chg.before})?`)) return;
      await mutate('revert_change', { change: chg }, `Reverted ${chg.tab} R${chg.row}`);
    }));

    document.getElementById('btnResetDraft').addEventListener('click', async () => {
      if (!confirm('Discard ALL local staged changes and restore the last pulled sheet snapshot?')) return;
      try {
        const res = await apiPost('/api/draft/reset', {});
        UI.data = res.payload;
        renderAll();
        showToast('Draft reset to live sheet snapshot', 'warn');
      } catch (e) { showToast(e.message, 'err'); }
    });

    document.getElementById('btnPushSheet').addEventListener('click', async () => {
      const why = document.getElementById('pushWhyInp').value.trim() || 'KT7 Electrical Studio staged push';
      if (!confirm(`Push ${diff.totalChanges} staged edits (${diff.totalOps} cell writes across ${diff.tabsTouched.join(', ')}) to live KT7/2402 Google Sheet?`)) return;
      const btn = document.getElementById('btnPushSheet');
      btn.disabled = true; btn.textContent = 'Pushing & Verifying…';
      try {
        const res = await apiPost('/api/sync/push', { why });
        UI.data = res.payload;
        renderAll();
        const pr = res.pushResult;
        if (pr.conflictResolvedByPull) {
          showToast('↻ Pulled latest sheet after conflict — review updates before pushing', 'warn');
        } else {
          const clNote = pr.changeLogOk === false ? ` (⚠️ Change_Log write failed: ${pr.changeLogWarning})` : ` · Logged Change_Log!R${pr.changeLogRow}`;
          showToast(`✓ Pushed ${pr.pushedOps} writes · Review!E6=${pr.errorsCount} Errors${clNote}`, pr.errorsCount === '0' && pr.changeLogOk !== false ? 'ok' : 'warn');
        }
      } catch (e) {
        showToast(e.message, 'err');
        renderBoqDiffWorkbench();
      }
    });
  }

  // =========================================================================
  // MODALS (Sticky Header/Footer, Esc Dismiss, Top 4 Backlog Items + v7.3 Series)
  // =========================================================================
  function openModal(html, maxW = 'max-w-2xl') {
    const mc = document.getElementById('modalContent');
    mc.className = `card rounded-xl shadow-2xl w-full ${maxW} max-h-[90vh] flex flex-col overflow-hidden`;
    mc.innerHTML = html;
    document.getElementById('modalBackdrop').classList.remove('hidden');
  }
  function closeModal() {
    document.getElementById('modalBackdrop').classList.add('hidden');
    document.getElementById('modalContent').innerHTML = '';
  }

  // ⌘K Quick Jump Palette
  function openCommandPalette() {
    openModal(`
      <div class="p-3 border-b border-[var(--border)] flex items-center gap-2">
        <span class="text-[var(--muted)]">⌘</span>
        <input id="cmdkInp" type="text" placeholder="Jump to any board (KIT_App), circuit (DB1-08), route, or point (Fridge)…" class="flex-1 bg-transparent outline-none text-sm" autofocus />
        <kbd class="font-mono text-[10px] px-1.5 py-0.5 rounded card2 text-[var(--muted)]">ESC</kbd>
      </div>
      <div id="cmdkResults" class="overflow-y-auto p-2 space-y-1 max-h-[60vh] text-xs"></div>
    `, 'max-w-xl');

    const st = UI.data.state;
    const der = UI.data.derived;
    const routes = buildRouteGroups();

    const renderMatches = (rawQ) => {
      const q = (rawQ || '').trim().toLowerCase();
      const items = [];
      routes.filter(g => !q || g.key.toLowerCase().includes(q)).slice(0, 6).forEach(g =>
        items.push({ kind: 'Route', badge: g.originDb, title: g.key, sub: `${g.circuits.length} ckts · ${g.recPipe}`, run: () => { UI.tab = 'routes'; UI.floorFilter = g.floor; UI.dbFilter = 'ALL'; UI.routeOnlyUnreviewed = false; UI.selectedRouteKey = g.key; closeModal(); renderAll(); } })
      );
      st.places.filter(p => p.status !== 'Removed' && (p.kind === 'Switchboard' || p.kind === 'Remote Socket Box') && (!q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q))).slice(0, 7).forEach(p => {
        const pd = der.placesDerived[p.name];
        items.push({ kind: 'Plate', badge: `${pd.usedM}/${pd.recPlateM}M`, title: p.name, sub: `${p.desc} · ${pd.activeSeries}`, run: () => { closeModal(); jumpToPlateBoard(p.name); } });
      });
      st.circuits.filter(c => c.status !== 'Removed' && (!q || c.way.toLowerCase().includes(q) || c.id.toLowerCase().includes(q))).slice(0, 6).forEach(c =>
        items.push({ kind: 'Circuit', badge: c.way, title: c.id, sub: `${c.supplyClass} · Phase ${c.phase}`, run: () => { closeModal(); openEditCircuitModal(c.way); } })
      );
      if (q.length >= 2) {
        st.plan.filter(p => p.status !== 'Removed' && (p.pointName.toLowerCase().includes(q) || (p.equipment || '').toLowerCase().includes(q) || (p.spotLabel || '').toLowerCase().includes(q))).slice(0, 7).forEach(p =>
          items.push({ kind: 'Point', badge: p.board, title: p.pointName, sub: `${p.equipment || p.preset} · ${der.planCalc[p.pointName]?.totalWatts || 0}W`, run: () => { closeModal(); openEditPointModal(p.pointName); } })
        );
      }
      const resEl = document.getElementById('cmdkResults');
      if (!items.length) {
        resEl.innerHTML = `<div class="p-6 text-center text-[var(--muted)]">No matching routes, boards, circuits, or points.</div>`;
        return;
      }
      resEl.innerHTML = items.map((it, idx) => `
        <button data-cmdi="${idx}" class="cmdk-row w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--surface2)] flex items-center justify-between gap-2 cursor-pointer">
          <div class="min-w-0">
            <div class="font-medium truncate">${esc(it.title)}</div>
            <div class="text-[11px] text-[var(--muted)] truncate">${esc(it.sub)}</div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="font-mono text-[10px] text-[var(--muted)]">${esc(it.badge)}</span>
            <span class="px-1.5 py-0.2 rounded card2 text-[10px] font-mono">${it.kind}</span>
          </div>
        </button>
      `).join('');
      document.querySelectorAll('.cmdk-row').forEach(b => b.addEventListener('click', () => items[Number(b.dataset.cmdi)].run()));
    };

    const inp = document.getElementById('cmdkInp');
    renderMatches('');
    inp.focus();
    inp.addEventListener('input', e => renderMatches(e.target.value));
  }

  // FULL EDIT CIRCUIT + CABLE PATH (TRUNK_HOPS) & CONDUIT PIPE MODAL
  function openEditCircuitModal(way) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const c = st.circuits.find(x => x.status !== 'Removed' && x.way === way) || st.circuits.find(x => x.way === way);
    if (!c) return;
    const cd = der.circuitsDerived[c.id] || {};
    const prots = ['', ...Object.keys(st.lists.switchgearRates)];
    const supplyClasses = Object.keys(st.lists.supplyClasses);
    const activePlaces = st.places.filter(p => p.status !== 'Removed' && (p.kind === 'Switchboard' || p.kind === 'Distribution Board' || p.kind === 'Main Panel' || p.kind === 'Inverter Panel'));
    const activeSbs = st.places.filter(p => p.status !== 'Removed' && p.kind === 'Switchboard');
    const existingGroups = [...new Set([
      ...st.circuits.filter(x => x.status !== 'Removed' && x.routeGroup).map(x => x.routeGroup),
      ...st.trunkHops.filter(h => h.status !== 'Removed' && h.conduitGroup).map(h => h.conduitGroup),
    ])].sort();

    const refPlan = st.plan.filter(p => p.circuitId === c.id).length;
    const refHops = st.trunkHops.filter(h => h.circuitId === c.id && h.status !== 'Removed').length;
    const refCtrls = st.controls.filter(x => x.ownCircuit === c.id).length;
    const refChild = st.circuits.filter(x => x.parentCircuit === c.id).length;

    let draftHops = getCircuitHopChain(c.id).map(h => ({
      fromPlace: h.fromPlace,
      toPlace: h.toPlace,
      lengthM: round2((h.lengthMm || 0) / 1000),
      conduitGroup: h.conduitGroup || c.routeGroup || '',
    }));
    let hopsDirty = false;

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">⚙ Edit Circuit &amp; Cable Path: <code class="font-mono text-blue-400">${esc(c.way)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <datalist id="ecGroupsDatalist">${existingGroups.map(g => `<option value="${escAttr(g)}"></option>`).join('')}</datalist>

        <!-- Safe Cascading Circuit Name ID Rename -->
        <div class="card2 rounded-lg p-3 space-y-1.5">
          <label class="block space-y-1">
            <span class="font-semibold">Circuit Name ID (<code class="font-mono">Circuits!A</code>)</span>
            <input id="ecNewId" type="text" value="${escAttr(c.id)}" class="inp w-full font-mono text-xs" />
          </label>
          <div id="ecIdHint" class="text-[11px] text-[var(--muted)]">
            No commas allowed (<code class="font-mono">Places!R</code> splits by <code class="font-mono">, </code>). Safely cascades to <strong>${refPlan}</strong> Plan pt(s), <strong>${refHops}</strong> active hop(s), <strong>${refCtrls}</strong> Controls${refChild ? `, ${refChild} child circuit(s)` : ''}.
          </div>
          <div id="ecCommaErr" class="hidden text-[11px] text-red-400 font-semibold">🔴 Remove commas (,) from Circuit Name ID — use "&amp;" or "/" instead.</div>
        </div>

        <!-- Core Circuit Settings -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label class="space-y-1"><span class="text-[var(--muted)]">Supply Class</span>
            <select id="ecSup" class="inp w-full">
              ${supplyClasses.map(sc => `<option value="${escAttr(sc)}" ${c.supplyClass === sc ? 'selected' : ''}>${esc(sc)}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Phase</span>
            <select id="ecPhase" class="inp w-full font-mono">
              ${['TBD', 'R', 'Y', 'B', '3-Phase'].map(ph => `<option value="${ph}" ${c.phase === ph ? 'selected' : ''}>${ph}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">End Board (<code class="font-mono">Circuits!D</code>)</span>
            <select id="ecEndBd" class="inp w-full font-mono">
              ${activePlaces.map(p => `<option value="${escAttr(p.name)}" ${c.endBoard === p.name ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </label>

          <label class="space-y-1 sm:col-span-2">
            <span class="text-[var(--muted)]">Conduit / Route Group (<code class="font-mono">Circuits!AF</code> · type new name for a separate conduit pipe)</span>
            <input id="ecGroup" list="ecGroupsDatalist" type="text" value="${escAttr(c.routeGroup || '')}" placeholder="e.g. ${escAttr(c.originDb + ' · ' + c.endBoard)} (own conduit)" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1">
            <span class="text-[var(--muted)]">Est. Trunk Length (m · <code class="font-mono">Circuits!L</code>)</span>
            <input id="ecEstLen" type="number" step="0.1" min="0" value="${c.estTrunkMm != null ? round2(c.estTrunkMm / 1000) : ''}" placeholder="5.0" class="inp w-full font-mono" />
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)]">Wire Override (mm²)</span>
            <input id="ecWire" type="number" step="0.5" min="0" value="${c.wireOverride ?? ''}" placeholder="Rule (${cd.activeWire || 1.5})" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Earth Override (mm²)</span>
            <input id="ecEarth" type="number" step="0.5" min="0" value="${c.earthOverride ?? ''}" placeholder="Rule (${cd.activeEarth || 1.5})" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Realistic Peak Load (W)</span>
            <input id="ecRealW" type="number" step="50" min="0" value="${c.realisticOverride ?? ''}" placeholder="Conn (${cd.connectedW || 0}W)" class="inp w-full font-mono" />
          </label>

          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Protection Override</span>
            <select id="ecProt" class="inp w-full">
              ${prots.map(p => `<option value="${escAttr(p)}" ${c.protOverride === p ? 'selected' : ''}>${p || '(Rule Default)'}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Rating Override (A)</span>
            <input id="ecRat" type="number" min="0" value="${c.ratingOverride ?? ''}" placeholder="Rule (${cd.activeRating || 10}A)" class="inp w-full font-mono" />
          </label>
        </div>

        <!-- Cable Path & Conduit Hops Editor (Reorder boards, put board BEFORE another, or set separate conduit!) -->
        <div class="card2 rounded-xl p-3 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="font-semibold">Cable Path &amp; Conduit Hops (<code class="font-mono">Trunk_Hops</code>)</div>
              <div class="text-[11px] text-[var(--muted)]">Control exact DB → Board → Board order, segment lengths (m), and per-hop conduit pipe.</div>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" id="ecDirectHopBtn" class="btn text-[11px] py-0.5 px-2" title="Set single direct cable run from Origin DB straight to End Board">Direct ${esc(c.originDb)}→End</button>
              <button type="button" id="ecAddHopBtn" class="btn text-[11px] py-0.5 px-2">+ Add Leg</button>
            </div>
          </div>
          <div id="ecHopsList" class="space-y-1.5"></div>
        </div>

        <label class="block space-y-1"><span class="text-[var(--muted)]">Notes (<code class="font-mono">Circuits!O</code>)</span>
          <input id="ecNotes" type="text" value="${escAttr(c.notes || '')}" class="inp w-full" />
        </label>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between shrink-0">
        <button id="ecArch" class="btn-danger text-xs">Archive Circuit</button>
        <div class="flex gap-2">
          <button id="mCancel" class="btn text-xs">Cancel</button>
          <button id="ecSave" class="btn-primary text-xs">Save Changes</button>
        </div>
      </div>
    `, 'max-w-3xl');

    const idInp = document.getElementById('ecNewId');
    const commaErr = document.getElementById('ecCommaErr');
    const saveBtn = document.getElementById('ecSave');
    const endBdSel = document.getElementById('ecEndBd');
    const grpInp = document.getElementById('ecGroup');
    const estInp = document.getElementById('ecEstLen');

    const renderHopsEditor = () => {
      const box = document.getElementById('ecHopsList');
      if (!draftHops.length) {
        box.innerHTML = `<div class="text-[11px] text-[var(--muted)] italic p-2 rounded border border-dashed border-[var(--border)]">No verified hops yet — using Est. Trunk Length (${estInp.value || 0}m) directly from ${esc(c.originDb)} → ${esc(endBdSel.value)}. Click <strong>Direct ${esc(c.originDb)}→End</strong> or <strong>+ Add Leg</strong> to record exact path &amp; conduit.</div>`;
        return;
      }
      box.innerHTML = draftHops.map((h, i) => `
        <div class="grid grid-cols-12 gap-1.5 items-center bg-[var(--bg)] p-1.5 rounded-lg border border-[var(--border)]">
          <div class="col-span-1 font-mono text-[10px] text-[var(--muted)] text-center">#${i + 1}</div>
          <select data-hi="${i}" data-hf="fromPlace" class="ec-hop-fld col-span-3 inp text-[11px] font-mono py-1 px-1.5">
            ${activePlaces.map(p => `<option value="${escAttr(p.name)}" ${p.name === h.fromPlace ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <select data-hi="${i}" data-hf="toPlace" class="ec-hop-fld col-span-3 inp text-[11px] font-mono py-1 px-1.5">
            ${activeSbs.map(p => `<option value="${escAttr(p.name)}" ${p.name === h.toPlace ? 'selected' : ''}>→ ${esc(p.name)}</option>`).join('')}
          </select>
          <div class="col-span-2 flex items-center gap-0.5">
            <input type="number" step="0.1" min="0" value="${h.lengthM}" data-hi="${i}" data-hf="lengthM" class="ec-hop-fld inp w-full text-[11px] font-mono text-right py-1 px-1" />
            <span class="text-[10px] text-[var(--muted)]">m</span>
          </div>
          <input type="text" list="ecGroupsDatalist" value="${escAttr(h.conduitGroup)}" data-hi="${i}" data-hf="conduitGroup" placeholder="Pipe group" class="ec-hop-fld col-span-2 inp text-[10px] font-mono py-1 px-1.5" title="Conduit pipe for this leg (Trunk_Hops!I)" />
          <div class="col-span-1 flex items-center justify-end gap-0.5">
            <button type="button" data-hswap="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} class="ec-hswap btn-ghost text-[10px] px-1 py-0.2 disabled:opacity-25" title="Move leg earlier">▲</button>
            <button type="button" data-hdel="${i}" class="ec-hdel btn-ghost text-[10px] px-1 py-0.2 text-red-400" title="Remove leg">✕</button>
          </div>
        </div>
      `).join('');

      box.querySelectorAll('.ec-hop-fld').forEach(el => el.addEventListener('change', e => {
        const idx = Number(e.target.dataset.hi), fld = e.target.dataset.hf;
        draftHops[idx][fld] = fld === 'lengthM' ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value;
        hopsDirty = true;
      }));
      box.querySelectorAll('.ec-hswap').forEach(b => b.addEventListener('click', () => {
        const i = Number(b.dataset.hswap), j = i + Number(b.dataset.dir);
        if (j < 0 || j >= draftHops.length) return;
        [draftHops[i], draftHops[j]] = [draftHops[j], draftHops[i]];
        // Auto-chain From/To cleanly when swapping adjacent hops if continuous
        draftHops[0].fromPlace = c.originDb;
        for (let k = 1; k < draftHops.length; k++) draftHops[k].fromPlace = draftHops[k - 1].toPlace;
        hopsDirty = true;
        renderHopsEditor();
      }));
      box.querySelectorAll('.ec-hdel').forEach(b => b.addEventListener('click', () => {
        draftHops.splice(Number(b.dataset.hdel), 1);
        hopsDirty = true;
        renderHopsEditor();
      }));
    };

    document.getElementById('ecDirectHopBtn').addEventListener('click', () => {
      const lenM = parseFloat(estInp.value) || cd.effectiveTrunkM || 5.0;
      draftHops = [{ fromPlace: c.originDb, toPlace: endBdSel.value, lengthM: lenM, conduitGroup: grpInp.value.trim() || `${c.originDb} · ${endBdSel.value}` }];
      hopsDirty = true;
      renderHopsEditor();
    });
    document.getElementById('ecAddHopBtn').addEventListener('click', () => {
      const prevTo = draftHops.length ? draftHops[draftHops.length - 1].toPlace : c.originDb;
      draftHops.push({ fromPlace: prevTo, toPlace: endBdSel.value, lengthM: 2.0, conduitGroup: grpInp.value.trim() || `${c.originDb} · ${endBdSel.value}` });
      hopsDirty = true;
      renderHopsEditor();
    });

    const validateId = () => {
      const v = idInp.value.trim();
      const bad = !v || v.includes(',');
      commaErr.classList.toggle('hidden', !v.includes(','));
      saveBtn.disabled = bad;
    };
    idInp.addEventListener('input', validateId);
    renderHopsEditor();

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('ecArch').onclick = async () => {
      if (!confirm(`Archive circuit ${c.way} (sets Status = Removed)?`)) return;
      await mutate('update_circuit', { circuitKey: c.way, patch: { status: 'Removed' } }, `Archived ${c.way}`);
      closeModal();
    };
    saveBtn.onclick = async () => {
      const newId = idInp.value.trim();
      if (!newId || newId.includes(',')) return;
      const estM = parseOptNum(estInp.value);
      const patch = {
        supplyClass: document.getElementById('ecSup').value,
        phase: document.getElementById('ecPhase').value,
        endBoard: endBdSel.value,
        routeGroup: grpInp.value.trim(),
        estTrunkMm: estM === null ? c.estTrunkMm : Math.round(Math.max(0, estM) * 1000),
        wireOverride: parseOptNum(document.getElementById('ecWire').value),
        earthOverride: parseOptNum(document.getElementById('ecEarth').value),
        realisticOverride: parseOptNum(document.getElementById('ecRealW').value),
        protOverride: document.getElementById('ecProt').value,
        ratingOverride: parseOptNum(document.getElementById('ecRat').value),
        notes: document.getElementById('ecNotes').value,
      };
      if (newId !== c.id) patch.newId = newId;
      await mutate('update_circuit', { circuitKey: c.way, patch }, newId !== c.id ? `Renamed & updated ${c.way}` : `Updated ${c.way}`);
      if (hopsDirty) {
        await mutate('replace_circuit_hops', { circuitKey: c.way, hops: draftHops }, `Saved ${c.way} cable path (${draftHops.length} leg${draftHops.length === 1 ? '' : 's'})`);
      }
      closeModal();
    };
  }

  // BACKLOG #2 + v7.3 SERIES OVERRIDE: Edit Board Modal
  function openEditBoardModal(boardName) {
    const st = UI.data.state;
    const pl = st.places.find(p => p.name === boardName && p.status !== 'Removed') || st.places.find(p => p.name === boardName);
    if (!pl) return;
    const pd = UI.data.derived.placesDerived[pl.name];
    const seriesOpts = (st.legrandCatalog?.seriesOptions || []).map(s => s.name);
    const refPlan = st.plan.filter(p => p.board === pl.name || p.remoteBox === pl.name).length;
    const refHops = st.trunkHops.filter(h => h.fromPlace === pl.name || h.toPlace === pl.name).length;
    const refCkts = st.circuits.filter(c => c.endBoard === pl.name).length;
    const refCtrls = st.controls.filter(c => c.hostBoard === pl.name).length;

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">✎ Edit Board: <code class="font-mono text-blue-400">${esc(pl.name)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div class="space-y-1 sm:col-span-2 card2 rounded-lg p-2.5">
            <label class="block space-y-1">
              <span class="font-semibold">Board Suffix (<code class="font-mono">Places!B</code> · safely renames references)</span>
              <input id="ebSuf" type="text" value="${escAttr(pl.suffix)}" class="inp w-full font-mono" />
            </label>
            <div id="ebNamePreview" class="text-[11px] font-mono flex flex-wrap items-center justify-between gap-1 text-[var(--muted)]"></div>
          </div>

          <label class="space-y-1 sm:col-span-2">
            <span class="text-[var(--muted)] font-medium">Legrand Series Override (<code class="font-mono">Places!W</code>)</span>
            <select id="ebSeries" class="inp w-full">
              <option value="" ${!pl.seriesOverride ? 'selected' : ''}>Auto (${esc(pd?.defaultSeries || 'Tier Default')})</option>
              ${seriesOpts.map(sn => `<option value="${escAttr(sn)}" ${pl.seriesOverride === sn ? 'selected' : ''}>${esc(sn)}</option>`).join('')}
            </select>
            <div id="eb9mWarn" class="hidden text-[11px] text-amber-400 font-medium">⚠️ Classic Arteor has no 9M plate — set Plate Override to 12M or pick Arteor Advance / Myrius.</div>
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)]">Height (mm)</span>
            <input id="ebHt" type="number" value="${pl.heightMm ?? ''}" placeholder="TBD" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Plate Override (M · Auto = ${pd?.autoPlateM || 0}M)</span>
            <input id="ebPl" type="number" min="1" max="18" value="${pl.plateOverride ?? ''}" placeholder="Auto (${pd?.autoPlateM || 0}M)" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Kind</span>
            <select id="ebKind" class="inp w-full">
              <option value="Switchboard" ${pl.kind === 'Switchboard' ? 'selected' : ''}>Switchboard</option>
              <option value="Remote Socket Box" ${pl.kind === 'Remote Socket Box' ? 'selected' : ''}>Remote Socket Box</option>
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Area (Fixed)</span>
            <input type="text" value="${escAttr(pl.area)}" disabled class="inp w-full font-mono opacity-60" />
          </label>
          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Location Description</span>
            <input id="ebDesc" type="text" value="${escAttr(pl.desc)}" class="inp w-full" />
          </label>
          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Notes</span>
            <input id="ebNotes" type="text" value="${escAttr(pl.notes)}" class="inp w-full" />
          </label>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between shrink-0">
        <button id="ebArch" class="btn-danger text-xs">Archive Board</button>
        <div class="flex gap-2">
          <button id="mCancel" class="btn text-xs">Cancel</button>
          <button id="ebSave" class="btn-primary text-xs">Save Board</button>
        </div>
      </div>
    `);

    const sufInp = document.getElementById('ebSuf');
    const prevEl = document.getElementById('ebNamePreview');
    const serSel = document.getElementById('ebSeries');
    const plInp = document.getElementById('ebPl');
    const warn9m = document.getElementById('eb9mWarn');

    const updatePreview = () => {
      const clean = sufInp.value.trim().replace(/\s+/g, '_');
      const full = pl.area === 'ALL' ? clean : `${pl.area}_${clean}`;
      const changed = clean && full !== pl.name;
      prevEl.innerHTML = changed
        ? `<span>Place Name (Auto): <strong class="text-emerald-400">${esc(pl.name)} → ${esc(full)}</strong></span><span>Cascades to ${refPlan} pts · ${refHops} hops · ${refCkts} ckts · ${refCtrls} ctrls</span>`
        : `<span>Place Name (Auto): <strong class="text-[var(--fg)]">${esc(full || pl.name)}</strong></span><span>${refPlan} pts · ${refHops} hops</span>`;
      const effSer = serSel.value || pd?.defaultSeries || '';
      const effPlate = parseOptNum(plInp.value) || pd?.autoPlateM || 0;
      warn9m.classList.toggle('hidden', !(effSer.startsWith('Arteor · ') && effPlate === 9));
    };
    updatePreview();
    sufInp.addEventListener('input', updatePreview);
    serSel.addEventListener('change', updatePreview);
    plInp.addEventListener('input', updatePreview);

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('ebArch').onclick = async () => {
      if (!confirm(`Archive ${pl.name}? (Requires 0 active points, controls, hops, or circuits referencing it)`)) return;
      await mutate('remove_board', { boardName: pl.name }, `Archived ${pl.name}`);
      closeModal();
    };
    document.getElementById('ebSave').onclick = async () => {
      const newSuf = sufInp.value.trim();
      if (!newSuf) return showToast('Board suffix cannot be blank', 'err');
      const res = await mutate('update_board', {
        boardName: pl.name,
        patch: {
          suffix: newSuf,
          seriesOverride: serSel.value,
          heightMm: parseOptNum(document.getElementById('ebHt').value),
          plateOverride: parseOptNum(plInp.value),
          kind: document.getElementById('ebKind').value,
          desc: document.getElementById('ebDesc').value,
          notes: document.getElementById('ebNotes').value,
        }
      }, `Updated ${pl.name}`);
      if (UI.selectedPlateBoard === pl.name && res?.name) UI.selectedPlateBoard = res.name;
      renderAll();
      closeModal();
    };
  }

  // BACKLOG #3 & #4: Edit Module / Point Modal (Force-New-Circuit Toggle + Clearer Labels + Board Slot Input)
  function openEditPointModal(pointName) {
    const st = UI.data.state;
    const pt = st.plan.find(p => p.pointName === pointName && p.status !== 'Removed') || st.plan.find(p => p.pointName === pointName);
    if (!pt) return;
    const presets = Object.keys(st.lists.presets);
    const equips = Object.keys(st.equipment);
    const supplyClasses = Object.keys(st.lists.supplyClasses).filter(k => !k.includes('Feeder'));
    const curCkt = st.circuits.find(c => c.id === pt.circuitId);
    const activeCkts = st.circuits.filter(c => c.status !== 'Removed' && !UI.data.derived.circuitsDerived[c.id]?.isFeeder);
    const activeBoards = st.places.filter(p => p.status !== 'Removed' && (p.kind === 'Switchboard' || p.kind === 'Remote Socket Box'));
    const initDistStr = pt.distMm != null ? String(round2(pt.distMm / 1000)) : '';
    const pc = UI.data.derived.planCalc[pt.pointName] || {};
    const swBoardName = pc.resolvedSwBoard || pt.board;
    const skBoardName = pc.resolvedSockBox || pt.board;
    const swMod = (UI.data.derived.placesDerived[swBoardName]?.modules || []).find(m => m.kind === 'point_switch' && m.pointName === pt.pointName) || null;
    const skMod = (UI.data.derived.placesDerived[skBoardName]?.modules || []).find(m => (m.kind === 'point_socket' || m.kind === 'remote_socket') && m.pointName === pt.pointName) || null;
    const skuRowHtml = (role, mod, colLbl, hostBd) => {
      if (!mod) return '';
      const isCust = Boolean(mod.isCustomSku);
      const deltaVsAuto = isCust ? (mod.unitPrice - (mod.autoPrice || 0)) : 0;
      return `
        <div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border border-[var(--border)] bg-[var(--bg)]">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-[10px] font-mono uppercase tracking-wider text-[var(--muted)]">${role === 'switch' ? 'Switch / Control' : 'Socket / Outlet'} (${colLbl})</span>
              <span class="px-1.5 py-0.2 rounded font-mono text-[10px] ${isCust ? 'bg-amber-500/20 text-amber-400 font-semibold' : 'card2 text-[var(--muted)]'}">${isCust ? '★ Custom' : 'Auto'}</span>
              <span class="font-mono font-bold text-xs">${esc(mod.catNo || '—')}</span>
              <span class="font-mono text-[11px] text-[var(--muted)]">${mod.widthM}M · ${fmtRs(mod.unitPrice)}</span>
              ${isCust && deltaVsAuto !== 0 ? `<span class="font-mono text-[10px] ${deltaVsAuto < 0 ? 'text-emerald-400' : 'text-amber-400'}">(${fmtDeltaRs(deltaVsAuto)} vs Auto)</span>` : ''}
            </div>
            <div class="text-[11px] text-[var(--muted)] truncate mt-0.5" title="${escAttr(mod.skuDesc || mod.device)}">${esc(mod.skuDesc || mod.device)} <span class="opacity-70">· @ ${esc(hostBd)}</span></div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${isCust ? `<button type="button" data-reset-sku="${role}" class="ep-reset-sku btn-ghost text-[11px] px-2 py-1 text-amber-400" title="Reset back to Auto Default">↺ Auto</button>` : ''}
            <button type="button" data-pick-sku="${role}" data-pick-bd="${escAttr(hostBd)}" class="ep-pick-sku btn text-xs py-1">Swap SKU…</button>
          </div>
        </div>
      `;
    };

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">✎ Edit Module / Point: <code class="font-mono text-blue-400">${esc(pt.pointName)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="sm:col-span-2 space-y-1">
            <label class="block space-y-1">
              <span class="text-[var(--muted)] font-medium">Room Spot / Use Label (<code class="font-mono">Plan!N</code>)</span>
              <input id="epSpot" type="text" value="${escAttr(pt.spotLabel || '')}" placeholder="e.g. Dining ceiling, fridge, toaster, passage niche…" class="inp w-full" />
            </label>
            <div class="text-[11px] text-[var(--muted)]">Shown as the bold title on every board card (Tab 1) and physical plate tile (Tab 2).</div>
          </div>

          <div class="space-y-1">
            <label class="block space-y-1">
              <span class="text-[var(--muted)] font-medium">Point Suffix / Name (<code class="font-mono">Plan!D</code>)</span>
              <input id="epSuf" type="text" value="${escAttr(pt.suffix)}" class="inp w-full font-mono" />
            </label>
            <div id="epNamePrev" class="text-[11px] text-[var(--muted)]"></div>
          </div>

          <div class="space-y-1">
            <label class="block space-y-1">
              <span class="text-[var(--muted)] font-medium">Host Switchboard / Box (<code class="font-mono">Plan!B</code>)</span>
              <select id="epBoard" class="inp w-full font-mono">
                ${activeBoards.map(b => `<option value="${escAttr(b.name)}" ${b.name === pt.board ? 'selected' : ''}>${esc(b.name)} (${b.kind === 'Remote Socket Box' ? 'Rem Box' : 'SB'})</option>`).join('')}
              </select>
            </label>
            <div class="text-[11px] text-[var(--muted)]">Physical board hosting this switch/point.</div>
          </div>

          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Device Type / Preset</span>
            <select id="epPreset" class="inp w-full">
              ${presets.map(pr => `<option value="${escAttr(pr)}" ${pr === pt.preset ? 'selected' : ''}>${esc(pr)}</option>`).join('')}
            </select>
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Attached Equipment (Catalog)</span>
            <select id="epEquip" class="inp w-full">
              <option value="">(None — use preset default W)</option>
              ${equips.map(eq => {
                const info = st.equipment[eq];
                return `<option value="${escAttr(eq)}" ${eq === pt.equipment ? 'selected' : ''}>${esc(eq)} (${info.watts}W · ${fmtRs(info.price)})</option>`;
              }).join('')}
            </select>
          </label>

          <!-- Backlog #4: Fixture Qty, Wire Distance & Board Slot (#) in 3-col strip + Full-Width Assigned Circuit -->
          <div class="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div class="space-y-1">
              <label class="block space-y-1">
                <span class="text-[var(--muted)] font-medium">Fixture Qty (<code class="font-mono">Plan!L</code>)</span>
                <input id="epQty" type="number" min="1" value="${pt.qty ?? ''}" placeholder="1" class="inp w-full font-mono" />
              </label>
              <div class="text-[11px] text-[var(--muted)]">Lights/fixtures on this 1 switch (e.g. 8 COBs; blank = 1).</div>
            </div>

            <div class="space-y-1">
              <label class="block space-y-1">
                <span class="text-[var(--muted)] font-medium">Wire Distance (m · <code class="font-mono">Plan!M</code>)</span>
                <input id="epDist" type="number" step="0.1" min="0" value="${initDistStr}" placeholder="Blank / 0m on-board" class="inp w-full font-mono" />
              </label>
              <div class="text-[11px] text-[var(--muted)]">SB to fixture/remote box; leave blank for on-board sockets.</div>
            </div>

            <div class="space-y-1">
              <label class="block space-y-1">
                <span class="text-[var(--muted)] font-medium">Board Slot (# · <code class="font-mono">Plan!C</code>)</span>
                <input id="epSlot" type="number" min="1" value="${pt.slot ?? ''}" placeholder="Auto" class="inp w-full font-mono" />
              </label>
              <div class="text-[11px] text-[var(--muted)]">Left-to-right plate order (also draggable in Tab 2).</div>
            </div>
          </div>

          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)] font-medium">Assigned Circuit (<code class="font-mono">Plan!G</code>)</span>
            <select id="epCkt" class="inp w-full font-mono text-xs">
              ${activeCkts.map(c => `<option value="${escAttr(c.id)}" ${c.id === pt.circuitId ? 'selected' : ''}>${esc(c.way)} · ${esc(c.id)}</option>`).join('')}
            </select>
          </label>

          <div id="epFeedWrap" class="hidden sm:col-span-2 space-y-1 p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
            <label class="block space-y-1">
              <span class="text-[var(--muted)] font-medium">Feed Source — Direct vs. Daisy-Chain (<code class="font-mono">Plan!T</code>)</span>
              <select id="epFeedFrom" class="inp w-full font-mono text-xs"></select>
            </label>
            <div class="text-[11px] text-[var(--muted)]">Defines where this remote socket's wire originates (direct drop from a Switchboard or daisy-chained from an earlier Remote Box).</div>
          </div>
        </div>

        <!-- v7.4 Per-Module Legrand Catalog Hardware Selection (Plan!AL / Plan!AM) -->
        ${(swMod || skMod) ? `
          <div class="card2 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="font-semibold">Legrand Modular Hardware (Aug 2026 Catalog)</div>
              <span class="text-[10px] font-mono text-[var(--muted)]">Blank = Auto from Preset + Board Series</span>
            </div>
            ${skuRowHtml('switch', swMod, 'Plan!AL', swBoardName)}
            ${skuRowHtml('socket', skMod, 'Plan!AM', skBoardName)}
          </div>
        ` : ''}

        <!-- Backlog #3: Explicit Supply Flip with Reuse vs. Force New Dedicated Circuit -->
        <div class="card2 rounded-xl p-3 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="font-semibold">Quick Supply Flip for This Module</div>
              <div class="text-[11px] text-[var(--muted)]">Move this module onto Inverter or Mains power cleanly</div>
            </div>
            <div class="flex items-center gap-1.5">
              <select id="epQuickSup" class="inp text-xs py-1">
                ${supplyClasses.map(sc => `<option value="${escAttr(sc)}" ${curCkt && curCkt.supplyClass === sc ? 'selected' : ''}>${esc(sc)}</option>`).join('')}
              </select>
              <button id="epFlipSupBtn" class="btn-primary text-xs py-1">Apply Supply</button>
            </div>
          </div>
          <div class="space-y-1.5 pt-1 border-t border-[var(--border)]/70">
            <label class="flex items-start gap-2 cursor-pointer">
              <input type="radio" name="epSupMode" value="reuse" checked class="mt-0.5 accent-blue-500" />
              <span id="epReuseLbl" class="leading-snug"></span>
            </label>
            <label class="flex items-start gap-2 cursor-pointer">
              <input type="radio" name="epSupMode" value="force-new" class="mt-0.5 accent-blue-500" />
              <span class="leading-snug"><strong>Create a brand-new dedicated circuit</strong> for this module (e.g. isolating Fridge onto its own Inverter circuit)</span>
            </label>
          </div>
          <div id="epNewCktFields" class="hidden pt-2 border-t border-[var(--border)]/70 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div class="sm:col-span-2 flex items-center justify-between text-[11px] font-mono">
              <span class="text-blue-400 font-semibold" id="epNewCktWayBadge"></span>
              <span class="text-[var(--muted)]" id="epNewCktIdPrev"></span>
            </div>
            <label class="space-y-0.5"><span class="text-[var(--muted)] text-[11px]">New Circuit Label (no commas)</span>
              <input id="epNcLbl" type="text" value="${escAttr((pt.spotLabel || pt.pointName) + ' Dedicated')}" class="inp w-full text-xs" />
            </label>
            <label class="space-y-0.5"><span class="text-[var(--muted)] text-[11px]">Cable Length from DB (m)</span>
              <input id="epNcLen" type="number" step="0.1" min="0" value="${curCkt?.estTrunkMm ? round2(curCkt.estTrunkMm / 1000) : 5}" class="inp w-full font-mono text-xs" />
            </label>
            <label class="space-y-0.5"><span class="text-[var(--muted)] text-[11px]">Conduit Pipe Group (leave custom name for separate pipe)</span>
              <input id="epNcGrp" type="text" value="${escAttr(curCkt?.routeGroup || ((curCkt?.originDb || 'DB1') + ' · ' + pt.board))}" class="inp w-full font-mono text-xs" />
            </label>
            <label class="space-y-0.5"><span class="text-[var(--muted)] text-[11px]">Phase</span>
              <select id="epNcPh" class="inp w-full font-mono text-xs">
                ${['TBD', 'R', 'Y', 'B'].map(ph => `<option value="${ph}">${ph}</option>`).join('')}
              </select>
            </label>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label class="space-y-1"><span class="text-[var(--muted)]">Watts Override (W, optional)</span>
            <input id="epWatts" type="number" min="0" value="${pt.wattsOverride ?? ''}" placeholder="Auto" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Wire Size Override (mm², optional)</span>
            <input id="epWireSz" type="number" step="0.5" min="0" value="${pt.wireSizeOverride ?? ''}" placeholder="Auto" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Notes</span>
            <input id="epNotes" type="text" value="${escAttr(pt.notes)}" class="inp w-full" />
          </label>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-2">
          <button id="epArchive" class="btn-danger text-xs">Archive Point</button>
          ${(pc.baseSockM > 0 && !pc.isRemoteBox && !pc.boardIsRemoteBox) ? `<button id="epMakeRemote" type="button" class="btn text-xs" title="Move this on-board socket into a Remote Socket Box (switched at SB or unswitched/daisy-chained)">↗ Make Remote…</button>` : ''}
        </div>
        <div class="flex gap-2">
          <button id="mCancel" class="btn text-xs">Cancel</button>
          <button id="epSave" class="btn-primary text-xs">Save Changes</button>
        </div>
      </div>
    `);

    const sufInp = document.getElementById('epSuf');
    const bdSel = document.getElementById('epBoard');
    const namePrev = document.getElementById('epNamePrev');
    const supSel = document.getElementById('epQuickSup');
    const reuseLbl = document.getElementById('epReuseLbl');
    const feedWrap = document.getElementById('epFeedWrap');
    const feedSel = document.getElementById('epFeedFrom');
    const activePlacesAll = st.places.filter(p => p.status !== 'Removed');
    const initFeed = inferPointFeedSource(pt, activePlacesAll, curCkt?.endBoard || '');
    const initFeedVal = initFeed.from || '';

    const refreshFeedSelector = () => {
      const hostPl = activePlacesAll.find(p => p.name === bdSel.value);
      const isRemHost = hostPl && hostPl.kind === 'Remote Socket Box' && !pt.remoteBox;
      feedWrap.classList.toggle('hidden', !isRemHost);
      if (!isRemHost) return;
      const hostArea = hostPl.area || '';
      const areaSbs = activePlacesAll.filter(p => p.kind === 'Switchboard' && (p.area === hostArea || p.name === curCkt?.endBoard || p.name === initFeedVal));
      const areaRems = activePlacesAll.filter(p => p.kind === 'Remote Socket Box' && p.name !== hostPl.name && (p.area === hostArea || p.name === initFeedVal));
      const prevVal = feedSel.value || initFeedVal;
      feedSel.innerHTML = `
        <optgroup label="Direct Drop from Switchboard">
          ${areaSbs.map(s => `<option value="${escAttr(s.name)}" ${s.name === prevVal ? 'selected' : ''}>Direct from ${esc(s.name)} (SB)</option>`).join('')}
        </optgroup>
        ${areaRems.length ? `
          <optgroup label="Daisy-Chain from Upstream Remote Box">
            ${areaRems.map(r => `<option value="${escAttr(r.name)}" ${r.name === prevVal ? 'selected' : ''}>Daisy-chain from ${esc(r.name)}</option>`).join('')}
          </optgroup>
        ` : ''}
      `;
      if (prevVal && Array.from(feedSel.options).some(o => o.value === prevVal)) feedSel.value = prevVal;
    };

    const refreshPointPreview = () => {
      const resName = calcPointName(bdSel.value, sufInp.value);
      const hasUnder = sufInp.value.includes('_');
      namePrev.innerHTML = `Point ID (<code class="font-mono">Plan!E</code>): <strong class="font-mono text-[var(--fg)]">${esc(resName)}</strong> · ${hasUnder ? 'custom ID (contains _)' : 'auto-prefixed with Board_'}`;
    };
    const refreshReuseHint = () => {
      const targetSc = supSel.value;
      const boardCids = new Set(st.plan.filter(p => p.status !== 'Removed' && p.board === pt.board).map(p => p.circuitId));
      const existing = st.circuits.find(c => c.status !== 'Removed' && boardCids.has(c.id) && c.supplyClass === targetSc);
      reuseLbl.innerHTML = existing
        ? `<strong>(Recommended) Reuse matching circuit</strong> on ${esc(pt.board)}: <code class="font-mono text-blue-400">${esc(existing.way)}</code> (${esc(existing.id.split(' · ')[1] || existing.id)})`
        : `<strong>(Recommended) Reuse matching circuit</strong> on ${esc(pt.board)} if available <span class="text-[var(--muted)]">(none found — will create a new circuit automatically)</span>`;
      const forceNew = document.querySelector('input[name="epSupMode"]:checked')?.value === 'force-new';
      const showNewBox = forceNew || !existing;
      document.getElementById('epNewCktFields')?.classList.toggle('hidden', !showNewBox);
      if (showNewBox) {
        const odb = curCkt?.originDb || 'DB1';
        const nw = nextDbWayPreview(odb);
        const tok = st.lists.supplyClasses[targetSc]?.token || 'P';
        const lbl = document.getElementById('epNcLbl')?.value.trim() || `${pt.pointName} Dedicated`;
        document.getElementById('epNewCktWayBadge').textContent = `Assigns ${nw}`;
        document.getElementById('epNewCktIdPrev').textContent = `${odb} → ${pt.board} (${tok}) · ${lbl}`;
      }
    };
    refreshPointPreview();
    refreshReuseHint();
    refreshFeedSelector();
    sufInp.addEventListener('input', refreshPointPreview);
    bdSel.addEventListener('change', () => { refreshPointPreview(); refreshFeedSelector(); });
    supSel.addEventListener('change', refreshReuseHint);
    document.querySelectorAll('input[name="epSupMode"]').forEach(r => r.addEventListener('change', refreshReuseHint));
    document.getElementById('epNcLbl')?.addEventListener('input', refreshReuseHint);

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('epMakeRemote')?.addEventListener('click', () => openMakeRemoteModal(pt.pointName));
    document.querySelectorAll('.ep-pick-sku').forEach(b => b.addEventListener('click', () => {
      openSkuPickerModal({
        role: b.dataset.pickSku,
        pointName: pt.pointName,
        boardName: b.dataset.pickBd,
        onBack: () => openEditPointModal(pt.pointName),
      });
    }));
    document.querySelectorAll('.ep-reset-sku').forEach(b => b.addEventListener('click', async () => {
      const key = b.dataset.resetSku === 'switch' ? 'switchSkuOverride' : 'socketSkuOverride';
      await mutate('update_point', { pointName: pt.pointName, patch: { [key]: '' } }, `Reset ${pt.pointName} ${b.dataset.resetSku} SKU to Auto`);
      openEditPointModal(pt.pointName);
    }));
    document.getElementById('epFlipSupBtn').onclick = async () => {
      const forceNew = document.querySelector('input[name="epSupMode"]:checked')?.value === 'force-new';
      const ncLbl = document.getElementById('epNcLbl')?.value.trim() || '';
      if (ncLbl.includes(',')) return showToast('Remove commas from the new circuit label', 'err');
      const ncLen = parseOptNum(document.getElementById('epNcLen')?.value);
      const newCircuitDetails = {
        label: ncLbl,
        estTrunkM: ncLen,
        routeGroup: document.getElementById('epNcGrp')?.value.trim() || '',
        phase: document.getElementById('epNcPh')?.value || 'TBD',
      };
      const res = await mutate('change_module_supply', {
        pointName: pt.pointName,
        targetSupplyClass: supSel.value,
        createNewIfMissing: true,
        forceNewCircuit: forceNew,
        newCircuitDetails,
      }, forceNew ? `Created dedicated circuit for ${pt.pointName}` : `Updated ${pt.pointName} supply`);
      if (res?.circuit?.way) showToast(`${pt.pointName} → ${res.circuit.way}${res.created ? ' (new circuit)' : ' (reused)'}`, 'ok');
      closeModal();
    };
    document.getElementById('epArchive').onclick = async () => {
      if (!confirm(`Archive ${pt.pointName} (sets Status = Removed)?`)) return;
      await mutate('remove_point', { pointName: pt.pointName }, `Archived ${pt.pointName}`);
      closeModal();
    };
    document.getElementById('epSave').onclick = async () => {
      const newSuf = sufInp.value.trim();
      if (!newSuf) return showToast('Point suffix cannot be blank', 'err');
      const distRaw = document.getElementById('epDist').value.trim();
      const qtyRaw = document.getElementById('epQty').value.trim();
      const slotRaw = document.getElementById('epSlot').value.trim();

      const patch = {
        board: bdSel.value,
        spotLabel: document.getElementById('epSpot').value.trim(),
        preset: document.getElementById('epPreset').value,
        equipment: document.getElementById('epEquip').value,
        qty: qtyRaw === '' ? null : Math.max(1, Math.round(Number(qtyRaw))),
        slot: slotRaw === '' ? null : Math.max(1, Math.round(Number(slotRaw))),
        circuitId: document.getElementById('epCkt').value,
        wattsOverride: parseOptNum(document.getElementById('epWatts').value),
        wireSizeOverride: parseOptNum(document.getElementById('epWireSz').value),
      };
      const notesVal = document.getElementById('epNotes').value;
      if (notesVal !== (pt.notes || '')) patch.notes = notesVal;
      if (newSuf !== pt.suffix) patch.suffix = newSuf;
      if (distRaw !== initDistStr) {
        patch.distM = distRaw === '' ? null : Math.max(0, parseFloat(distRaw));
      }
      if (!feedWrap.classList.contains('hidden') && feedSel.value && feedSel.value !== initFeedVal) {
        const chosenPl = activePlacesAll.find(p => p.name === feedSel.value);
        patch.feedFrom = feedSel.value;
        patch.isDaisyChain = chosenPl?.kind === 'Remote Socket Box';
      }
      await mutate('update_point', { pointName: pt.pointName, patch }, `Saved ${pt.pointName}`);
      closeModal();
    };
  }

  // NEW: Edit Control Modal (fixes dead Ctrl click in Tab 2 & Controls!J cards in Tab 1 + v7.4 SKU Picker)
  function openEditControlModal(controlName) {
    const st = UI.data.state;
    const ct = st.controls.find(c => c.name === controlName);
    if (!ct) return;
    const actions = Object.keys(st.lists.controlActions || {});
    const ctrlMod = (UI.data.derived.placesDerived[ct.hostBoard]?.modules || []).find(m => m.kind === 'control' && m.controlName === ct.name) || null;
    const isCust = Boolean(ctrlMod?.isCustomSku);
    const deltaVsAuto = isCust ? ((ctrlMod.unitPrice || 0) - (ctrlMod.autoPrice || 0)) : 0;
    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">✎ Edit Extra Control: <code class="font-mono text-amber-400">${esc(ct.name)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div class="sm:col-span-2 card2 rounded-lg p-2 text-[11px] text-[var(--muted)]">
          Hosted on <strong class="font-mono text-[var(--fg)]">${esc(ct.hostBoard)}</strong> · Controls point <strong class="font-mono text-[var(--fg)]">${esc(ct.controlsPoint)}</strong>
        </div>
        ${ctrlMod ? `
          <div class="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[10px] font-mono uppercase text-[var(--muted)]">Legrand SKU (Controls!Y)</span>
                <span class="px-1.5 py-0.2 rounded font-mono text-[10px] ${isCust ? 'bg-amber-500/20 text-amber-400 font-semibold' : 'card2 text-[var(--muted)]'}">${isCust ? '★ Custom' : 'Auto'}</span>
                <span class="font-mono font-bold text-xs">${esc(ctrlMod.catNo || '—')}</span>
                <span class="font-mono text-[11px] text-[var(--muted)]">${ctrlMod.widthM}M · ${fmtRs(ctrlMod.unitPrice)}</span>
                ${isCust && deltaVsAuto !== 0 ? `<span class="font-mono text-[10px] ${deltaVsAuto < 0 ? 'text-emerald-400' : 'text-amber-400'}">(${fmtDeltaRs(deltaVsAuto)} vs Auto)</span>` : ''}
              </div>
              <div class="text-[11px] text-[var(--muted)] truncate mt-0.5">${esc(ctrlMod.skuDesc || ctrlMod.device)}</div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${isCust ? `<button type="button" id="ectResetSku" class="btn-ghost text-[11px] px-2 py-1 text-amber-400">↺ Auto</button>` : ''}
              <button type="button" id="ectPickSku" class="btn text-xs py-1">Swap SKU…</button>
            </div>
          </div>
        ` : ''}
        <label class="space-y-1"><span class="text-[var(--muted)]">Action / Device</span>
          <select id="ectAct" class="inp w-full">
            ${actions.map(a => `<option value="${escAttr(a)}" ${a === ct.action ? 'selected' : ''}>${esc(a)}</option>`).join('')}
          </select>
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Board Slot (# · <code class="font-mono">Controls!D</code>)</span>
          <input id="ectSlot" type="number" min="1" value="${ct.slot ?? ''}" placeholder="Auto" class="inp w-full font-mono" />
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Link Wire Distance (m · <code class="font-mono">Controls!J</code>)</span>
          <input id="ectDist" type="number" step="0.1" min="0" value="${ct.linkDistMm != null ? round2(ct.linkDistMm / 1000) : ''}" placeholder="0" class="inp w-full font-mono" />
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Replaces Main Switch?</span>
          <select id="ectRep" class="inp w-full">
            <option value="No" ${ct.replacesMain !== 'Yes' ? 'selected' : ''}>No (2-Way / Extra Switch)</option>
            <option value="Yes" ${ct.replacesMain === 'Yes' ? 'selected' : ''}>Yes (Moved Switch)</option>
          </select>
        </label>
        <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Notes</span>
          <input id="ectNotes" type="text" value="${escAttr(ct.notes)}" class="inp w-full" />
        </label>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between shrink-0">
        <button id="ectArch" class="btn-danger text-xs">Archive Control</button>
        <div class="flex gap-2">
          <button id="mCancel" class="btn text-xs">Cancel</button>
          <button id="ectSave" class="btn-primary text-xs">Save Control</button>
        </div>
      </div>
    `);
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('ectPickSku')?.addEventListener('click', () => {
      openSkuPickerModal({
        role: 'control',
        controlName: ct.name,
        boardName: ct.hostBoard,
        onBack: () => openEditControlModal(ct.name),
      });
    });
    document.getElementById('ectResetSku')?.addEventListener('click', async () => {
      await mutate('update_control', { controlName: ct.name, patch: { deviceSkuOverride: '' } }, `Reset ${ct.name} SKU to Auto`);
      openEditControlModal(ct.name);
    });
    document.getElementById('ectArch').onclick = async () => {
      if (!confirm(`Archive control ${ct.name}?`)) return;
      await mutate('update_control', { controlName: ct.name, patch: { status: 'Removed' } }, `Archived ${ct.name}`);
      closeModal();
    };
    document.getElementById('ectSave').onclick = async () => {
      const distVal = parseOptNum(document.getElementById('ectDist').value);
      await mutate('update_control', {
        controlName: ct.name,
        patch: {
          action: document.getElementById('ectAct').value,
          slot: parseOptNum(document.getElementById('ectSlot').value),
          linkDistMm: distVal === null ? null : Math.round(Math.max(0, distVal) * 1000),
          replacesMain: document.getElementById('ectRep').value,
          notes: document.getElementById('ectNotes').value,
        }
      }, `Updated ${ct.name}`);
      closeModal();
    };
  }

  // =========================================================================
  // v7.4 SMART FILTERED LEGRAND CATALOG SKU PICKER & BULK SWAP MODALS
  // =========================================================================
  const SKU_PICKER_GROUPS = ['ALL', 'Switch', 'Dimmer', 'Fan Regulator', 'Socket', 'USB Charger', 'Smart / IoT', 'Curtain / Blind', 'Bell / Push', 'Data / TV', 'Specialty / Sensor', 'Blanking Plate'];
  const PLATE_LADDER_UI = [1, 2, 3, 4, 6, 8, 9, 12, 16, 18];

  function calcRecPlateUi(usedM) {
    if (usedM <= 0) return 0;
    for (const p of PLATE_LADDER_UI) if (p >= usedM) return p;
    return usedM;
  }

  function guessPickerGroupForModule(mod, role) {
    const dev = String(mod?.device || '').toLowerCase();
    if (dev.includes('usb')) return 'USB Charger';
    if (dev.includes('dimmer')) return 'Dimmer';
    if (dev.includes('fan') || dev.includes('regulator')) return 'Fan Regulator';
    if (dev.includes('motion') || dev.includes('sensor')) return 'Specialty / Sensor';
    if (dev.includes('data') || dev.includes('rj45')) return 'Data / TV';
    if (dev.includes('blanking')) return 'Blanking Plate';
    if (dev.includes('smart')) return 'Smart / IoT';
    if (role === 'socket' || dev.includes('socket')) return 'Socket';
    return 'Switch';
  }

  function openSkuPickerModal({ role, pointName = '', controlName = '', boardName = '', onBack = null }) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const pl = st.places.find(p => p.name === boardName && p.status !== 'Removed') || st.places.find(p => p.name === boardName);
    const pd = der.placesDerived[boardName];
    if (!pl || !pd) return;

    const mod = role === 'control'
      ? (pd.modules || []).find(m => m.kind === 'control' && m.controlName === controlName)
      : (pd.modules || []).find(m => (role === 'switch' ? m.kind === 'point_switch' : (m.kind === 'point_socket' || m.kind === 'remote_socket')) && m.pointName === pointName);
    if (!mod) return;

    const allItems = st.legrandCatalog?.catalogItems || [];
    const activeSeries = pd.activeSeries || '';
    const colTag = role === 'control' ? 'Controls!Y' : (role === 'switch' ? 'Plan!AL' : 'Plan!AM');
    const targetName = role === 'control' ? controlName : pointName;
    const curPrice = mod.unitPrice || 0;
    const curWidthM = mod.widthM || 1;
    const curCatNo = mod.catNo || '';
    const isCustom = Boolean(mod.isCustomSku);

    let selGroup = guessPickerGroupForModule(mod, role);
    let sameSeriesOnly = Boolean(activeSeries);
    let query = '';

    const calcPlateImpact = (newMods) => {
      const nextUsed = pd.usedM - curWidthM + (newMods || 1);
      if (pl.plateOverride) {
        if (nextUsed > pl.plateOverride) return { cls: 'bg-red-500/20 text-red-400', text: `🔴 Overflows ${pl.plateOverride}M (${nextUsed}M)` };
        return { cls: 'bg-emerald-500/15 text-emerald-400', text: `Fits ${pl.plateOverride}M (${nextUsed}/${pl.plateOverride}M)` };
      }
      const nextRec = calcRecPlateUi(nextUsed);
      if (activeSeries.startsWith('Arteor · ') && nextRec === 9) {
        return { cls: 'bg-amber-500/20 text-amber-400', text: `⚠️ 9M Arteor (${nextUsed}M)` };
      }
      if (nextRec === pd.recPlateM) {
        return { cls: 'bg-emerald-500/15 text-emerald-400', text: `Fits ${pd.recPlateM}M (${nextUsed}/${pd.recPlateM}M)` };
      }
      if (nextRec > pd.recPlateM) {
        return { cls: 'bg-amber-500/20 text-amber-400', text: `Plate ${pd.recPlateM}M→${nextRec}M` };
      }
      return { cls: 'bg-emerald-500/15 text-emerald-400', text: `Shrinks ${pd.recPlateM}M→${nextRec}M` };
    };

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
        <div class="min-w-0">
          <div class="font-bold text-sm flex flex-wrap items-center gap-1.5">
            <span>Swap ${role === 'switch' ? 'Switch / Control' : role === 'socket' ? 'Socket / Outlet' : 'Control Device'} SKU:</span>
            <code class="font-mono text-blue-400">${esc(targetName)}</code>
          </div>
          <div class="text-[11px] text-[var(--muted)] mt-0.5">
            Board <strong class="font-mono text-[var(--fg)]">${esc(boardName)}</strong> (${pd.usedM}M / ${pd.recPlateM}M) · Finish <strong class="text-[var(--fg)]">${esc(activeSeries || 'Auto')}</strong> · Writes <code class="font-mono">${colTag}</code>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${onBack ? `<button id="skpBack" class="btn text-xs">← Back</button>` : ''}
          <button id="mClose" class="btn-ghost text-xs">✕</button>
        </div>
      </div>

      <div class="p-3 border-b border-[var(--border)] space-y-2.5 text-xs shrink-0">
        <!-- Current / Auto Banner -->
        <div class="card2 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="text-[var(--muted)]">Active:</span>
            <strong class="font-mono ml-1">${esc(curCatNo || 'None')}</strong>
            <span class="font-mono text-[var(--muted)] ml-1">(${curWidthM}M · ${fmtRs(curPrice)})</span>
            <span class="ml-1.5 px-1.5 py-0.2 rounded font-mono text-[10px] ${isCustom ? 'bg-amber-500/20 text-amber-400 font-semibold' : 'card text-[var(--muted)]'}">${isCustom ? '★ Custom Override' : 'Auto Default'}</span>
            ${isCustom && mod.autoCatNo ? `<div class="text-[11px] text-[var(--muted)] mt-0.5">Auto Default: <code class="font-mono">${esc(mod.autoCatNo)}</code> (${mod.baseWidthM || 1}M · ${fmtRs(mod.autoPrice || 0)})</div>` : ''}
          </div>
          ${isCustom ? `<button id="skpResetAuto" class="btn text-xs text-amber-400 border-amber-500/40 shrink-0">↺ Reset to Auto Default</button>` : ''}
        </div>

        <!-- Search + Same Finish Toggle -->
        <div class="flex flex-wrap items-center gap-2">
          <input id="skpSearch" type="text" placeholder="Search Cat. No., watts, rotary, BLDC, indicator, 65W, shaver, curtain…" class="inp flex-1 min-w-[210px] text-xs" />
          <label class="flex items-center gap-1.5 text-[11px] text-[var(--muted)] cursor-pointer select-none whitespace-nowrap">
            <input id="skpAllFinishes" type="checkbox" ${!sameSeriesOnly ? 'checked' : ''} class="accent-blue-500" />
            <span>Show all 7 finishes</span>
          </label>
        </div>

        <!-- Category Filter Pills -->
        <div id="skpGroupPills" class="flex flex-wrap gap-1"></div>
      </div>

      <!-- Filtered Catalog Results -->
      <div id="skpList" class="flex-1 overflow-y-auto divide-y divide-[var(--border)]/60 text-xs"></div>

      <div class="px-4 py-2.5 border-t border-[var(--border)] flex items-center justify-between text-[11px] text-[var(--muted)] shrink-0">
        <span id="skpCountLbl">…</span>
        <button id="mCancel" class="btn text-xs">Close</button>
      </div>
    `, 'max-w-3xl');

    const applySku = async (catNo) => {
      if (role === 'control') {
        await mutate('update_control', { controlName, patch: { deviceSkuOverride: catNo } }, catNo ? `Set ${controlName} → ${catNo}` : `Reset ${controlName} to Auto`);
      } else {
        const field = role === 'switch' ? 'switchSkuOverride' : 'socketSkuOverride';
        await mutate('update_point', { pointName, patch: { [field]: catNo } }, catNo ? `Set ${pointName} (${role}) → ${catNo}` : `Reset ${pointName} (${role}) to Auto`);
      }
      if (onBack) onBack();
      else closeModal();
    };

    const renderPickerList = () => {
      const q = query.trim().toLowerCase();
      const basePool = allItems.filter(it => !sameSeriesOnly || !activeSeries || it.series === activeSeries);

      // Update group pills with counts
      const grpCounts = { ALL: basePool.length };
      for (const it of basePool) {
        const g = it.pickerGroup || 'Specialty / Sensor';
        grpCounts[g] = (grpCounts[g] || 0) + 1;
      }
      const pillsEl = document.getElementById('skpGroupPills');
      pillsEl.innerHTML = SKU_PICKER_GROUPS.filter(g => g === 'ALL' || (grpCounts[g] || 0) > 0).map(g => `
        <button type="button" data-skg="${escAttr(g)}" class="skg-btn px-2 py-0.5 rounded-full text-[11px] border cursor-pointer transition ${
          selGroup === g ? 'border-blue-500 bg-blue-600/20 text-blue-400 font-semibold' : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]'
        }">${g === 'ALL' ? 'All' : esc(g)} <span class="opacity-65 font-mono text-[10px]">${grpCounts[g] || 0}</span></button>
      `).join('');
      pillsEl.querySelectorAll('.skg-btn').forEach(b => b.addEventListener('click', () => { selGroup = b.dataset.skg; renderPickerList(); }));

      const matches = basePool.filter(it => {
        if (selGroup !== 'ALL' && (it.pickerGroup || '') !== selGroup) return false;
        if (!q) return true;
        return (
          (it.catNo || '').toLowerCase().includes(q) ||
          (it.desc || '').toLowerCase().includes(q) ||
          (it.variantTag || '').toLowerCase().includes(q) ||
          (it.itemKey || '').toLowerCase().includes(q) ||
          (it.series || '').toLowerCase().includes(q) ||
          `${it.mods}m`.includes(q)
        );
      });

      document.getElementById('skpCountLbl').textContent = `Showing ${matches.length} of ${basePool.length} Legrand Aug 2026 modular SKUs${sameSeriesOnly && activeSeries ? ` in ${activeSeries}` : ' across all 7 finishes'}`;
      const listEl = document.getElementById('skpList');
      if (!matches.length) {
        listEl.innerHTML = `<div class="p-8 text-center text-[var(--muted)]">No Legrand SKUs match "${esc(query)}". Try switching category to <strong>All</strong> or clearing the search.</div>`;
        return;
      }

      listEl.innerHTML = matches.slice(0, 140).map(it => {
        const isCurrent = it.catNo === curCatNo;
        const delta = Math.round((it.netPrice || 0) - curPrice);
        const fit = calcPlateImpact(it.mods || 1);
        const crossSer = Boolean(activeSeries && it.series && it.series !== activeSeries);
        return `
          <div data-choose-cat="${escAttr(it.catNo)}" class="skp-row px-3.5 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 hover:bg-[var(--surface2)]/60 transition cursor-pointer ${isCurrent ? 'bg-blue-600/10' : ''}">
            <div class="min-w-0 flex-1 space-y-0.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-mono font-bold text-xs ${isCurrent ? 'text-blue-400' : ''}">${esc(it.catNo)}</span>
                <span class="px-1.5 py-0.2 rounded card2 font-mono text-[10px] font-semibold">${it.mods}M</span>
                ${it.variantTag && it.variantTag !== 'Standard' ? `<span class="px-1.5 py-0.2 rounded card2 text-[10px] text-[var(--muted)]">${esc(it.variantTag)}</span>` : ''}
                ${isCurrent ? `<span class="px-1.5 py-0.2 rounded bg-blue-600/25 text-blue-300 font-mono text-[10px] font-semibold">Current</span>` : ''}
                ${crossSer ? `<span class="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 font-mono text-[10px]">${esc(it.series)}</span>` : ''}
              </div>
              <div class="text-xs text-[var(--fg)] leading-snug">${esc(it.desc)}</div>
              <div class="flex flex-wrap items-center gap-2 text-[10px] font-mono text-[var(--muted)]">
                <span>MRP ${fmtRs(it.mrp)} (${(it.discPct || 0) > 1 ? Math.round(it.discPct) : Math.round((it.discPct || 0) * 100)}% off)</span>
                <span class="px-1.5 py-0.2 rounded ${fit.cls}">${fit.text}</span>
              </div>
            </div>
            <div class="flex items-center gap-2.5 shrink-0">
              <div class="text-right font-mono tnum">
                <div class="font-bold text-xs">${fmtRs(it.netPrice)}</div>
                <div class="text-[10px] ${delta < 0 ? 'text-emerald-400 font-semibold' : delta > 0 ? 'text-amber-400' : 'text-[var(--muted)]'}">
                  ${isCurrent ? 'Selected' : fmtDeltaRs(delta)}
                </div>
              </div>
              <button type="button" class="${isCurrent ? 'btn text-xs opacity-60' : 'btn-primary text-xs'} py-1 px-2.5 shrink-0">
                ${isCurrent ? 'Keep' : 'Pick'}
              </button>
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.skp-row').forEach(row => row.addEventListener('click', () => {
        const chosen = row.dataset.chooseCat;
        if (chosen === curCatNo && !isCustom) {
          if (onBack) onBack(); else closeModal();
          return;
        }
        // If user picks the exact Auto default Cat. No., cleanly clear override back to '' (Auto)!
        applySku(chosen === mod.autoCatNo ? '' : chosen);
      }));
    };

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('skpBack')?.addEventListener('click', () => onBack && onBack());
    document.getElementById('skpResetAuto')?.addEventListener('click', () => applySku(''));
    const srch = document.getElementById('skpSearch');
    srch.addEventListener('input', e => { query = e.target.value; renderPickerList(); });
    document.getElementById('skpAllFinishes').addEventListener('change', e => { sameSeriesOnly = !e.target.checked; renderPickerList(); });
    renderPickerList();
    setTimeout(() => srch.focus(), 30);
  }

  function openBulkSwapModal({ defaultBoard = '' } = {}) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const allItems = st.legrandCatalog?.catalogItems || [];
    const seriesList = (st.legrandCatalog?.seriesOptions || []).map(s => s.name);
    const areaCodes = Object.keys(st.lists.rooms || {}).sort();
    const activeBoards = st.places.filter(p => p.status === 'Active' && (p.kind === 'Switchboard' || p.kind === 'Remote Socket Box')).sort((a, b) => a.name.localeCompare(b.name));

    let scopeType = 'all';
    let scopeValue = '';
    let matchRole = 'switch';
    let matchValue = 'Dimmer';
    let targetSeries = st.legrandCatalog?.defaults?.tier1Series || seriesList[0] || '';
    let targetCatNo = '';

    const countDevicesByRole = (role) => {
      const counts = {};
      if (role === 'switch') {
        for (const pt of st.plan) {
          if (pt.status !== 'Active') continue;
          const pc = der.planCalc[pt.pointName];
          if (pc && pc.resolvedSwBoard && (pc.baseSwM || 0) > 0 && pc.switchDevice) {
            counts[pc.switchDevice] = (counts[pc.switchDevice] || 0) + 1;
          }
        }
      } else if (role === 'socket') {
        for (const pt of st.plan) {
          if (pt.status !== 'Active') continue;
          const pc = der.planCalc[pt.pointName];
          if (pc && pc.resolvedSockBox && (pc.baseSockM || 0) > 0 && pc.socketDevice) {
            counts[pc.socketDevice] = (counts[pc.socketDevice] || 0) + 1;
          }
        }
      } else {
        for (const ct of st.controls) {
          if (ct.status !== 'Active') continue;
          if (ct.action) counts[ct.action] = (counts[ct.action] || 0) + 1;
        }
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]);
    };

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <div>
          <div class="font-bold text-sm">⇄ Bulk Legrand SKU Swap (v7.4)</div>
          <div class="text-[11px] text-[var(--muted)]">Swap matching devices across rooms, floors, or the entire apartment with live ₹ &amp; plate-fit preview</div>
        </div>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">1. Scope</span>
            <select id="bsScopeType" class="inp w-full">
              <option value="all">All Active Boards</option>
              <option value="floor">Specific Floor (Floor 24 / Floor 25)</option>
              <option value="area">Specific Room / Area</option>
              <option value="board">Specific Board</option>
              <option value="series">Specific Board Series</option>
            </select>
          </label>
          <label id="bsScopeValWrap" class="hidden space-y-1"><span class="text-[var(--muted)] font-medium">Scope Target</span>
            <select id="bsScopeVal" class="inp w-full font-mono"></select>
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">2. Module Role</span>
            <select id="bsRole" class="inp w-full">
              <option value="switch">Switches / Dimmers / Regulators (Plan!AL)</option>
              <option value="socket">Sockets / USB Outlets (Plan!AM)</option>
              <option value="control">Extra Controls (Controls!Y)</option>
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">3. Match Device Type</span>
            <select id="bsMatchVal" class="inp w-full"></select>
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">4. Target Legrand Series</span>
            <select id="bsSeries" class="inp w-full">
              ${seriesList.map(sn => `<option value="${escAttr(sn)}" ${sn === targetSeries ? 'selected' : ''}>${esc(sn)}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">5. Replacement Legrand SKU</span>
            <select id="bsTargetSku" class="inp w-full font-mono text-xs"></select>
          </label>
        </div>

        <!-- Live Dry-Run Preview -->
        <div id="bsPreview" class="card2 rounded-xl p-3 space-y-2"></div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="text-[11px] text-[var(--muted)]">Only swaps boards matching the target SKU's Legrand Series (safe!)</span>
        <div class="flex gap-2">
          <button id="mCancel" class="btn text-xs">Cancel</button>
          <button id="bsApplyBtn" class="btn-primary text-xs">Apply Bulk Swap</button>
        </div>
      </div>
    `, 'max-w-2xl');

    const scopeTypeSel = document.getElementById('bsScopeType');
    const scopeValWrap = document.getElementById('bsScopeValWrap');
    const scopeValSel = document.getElementById('bsScopeVal');
    const roleSel = document.getElementById('bsRole');
    const matchSel = document.getElementById('bsMatchVal');
    const seriesSel = document.getElementById('bsSeries');
    const skuSel = document.getElementById('bsTargetSku');
    const prevEl = document.getElementById('bsPreview');
    const applyBtn = document.getElementById('bsApplyBtn');

    const refreshScopeVal = () => {
      scopeType = scopeTypeSel.value;
      scopeValWrap.classList.toggle('hidden', scopeType === 'all');
      if (scopeType === 'all') { scopeValue = ''; return; }
      if (scopeType === 'floor') {
        scopeValSel.innerHTML = ['Floor 24', 'Floor 25'].map(f => `<option value="${f}">${f}</option>`).join('');
      } else if (scopeType === 'area') {
        scopeValSel.innerHTML = areaCodes.map(a => `<option value="${escAttr(a)}">${esc(a)} — ${esc(st.lists.rooms[a]?.name || '')}</option>`).join('');
      } else if (scopeType === 'board') {
        scopeValSel.innerHTML = activeBoards.map(b => `<option value="${escAttr(b.name)}" ${b.name === defaultBoard ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
      } else if (scopeType === 'series') {
        scopeValSel.innerHTML = seriesList.map(sn => `<option value="${escAttr(sn)}">${esc(sn)}</option>`).join('');
      }
      scopeValue = scopeValSel.value;
    };

    const refreshMatchOptions = () => {
      matchRole = roleSel.value;
      const list = countDevicesByRole(matchRole);
      matchSel.innerHTML = list.map(([dev, cnt]) => `<option value="${escAttr(dev)}">${esc(dev)} (${cnt} active)</option>`).join('');
      if (list.some(([d]) => d === matchValue)) matchSel.value = matchValue;
      else matchValue = list[0]?.[0] || '';
    };

    const refreshTargetSkus = () => {
      targetSeries = seriesSel.value;
      const matching = allItems.filter(x => x.series === targetSeries);
      // Sort relevant group items to top
      const prefGrp = guessPickerGroupForModule({ device: matchValue }, matchRole);
      const sorted = [...matching].sort((a, b) => {
        const am = a.pickerGroup === prefGrp ? 0 : 1;
        const bm = b.pickerGroup === prefGrp ? 0 : 1;
        if (am !== bm) return am - bm;
        return (a.mods - b.mods) || (a.netPrice - b.netPrice);
      });
      skuSel.innerHTML = `
        <option value="">↺ Reset matching modules back to Auto Default</option>
        ${sorted.map(x => `<option value="${escAttr(x.catNo)}">${esc(x.catNo)} · ${x.mods}M · ${fmtRs(x.netPrice)} — ${esc(x.desc.slice(0, 62))}</option>`).join('')}
      `;
      // Pre-select first non-default interesting option if available (e.g. Rotary 2M for Dimmer)
      const prefHit = sorted.find(x => x.pickerGroup === prefGrp && !x.isDefault) || sorted[0];
      targetCatNo = prefHit ? prefHit.catNo : '';
      skuSel.value = targetCatNo;
    };

    const refreshPreview = () => {
      if (!window.KT7Engine) {
        prevEl.innerHTML = `<div class="text-[var(--muted)]">Preview ready — click Apply Bulk Swap to execute.</div>`;
        return;
      }
      const E = window.KT7Engine;
      const sim = E.deepClone(st);
      try {
        const res = E.dispatchMutation(st, sim, 'bulk_swap_sku', {
          targetCatNo, scopeType, scopeValue, matchRole, matchValue, allowCrossSeries: false,
        });
        const simDer = E.computeDerived(sim, st);
        const del = simDer.delta || { mechanismsCost: 0, platesCost: 0, grandTotalCost: 0 };
        const plateJumps = [];
        for (const bn of (res.boardsTouched || [])) {
          const b1 = der.placesDerived[bn], b2 = simDer.placesDerived[bn];
          if (b1 && b2 && (b1.recPlateM !== b2.recPlateM || b2.alerts.some(a => a.level === 'error'))) {
            const ovErr = b2.alerts.find(a => a.level === 'error');
            plateJumps.push(`${bn}: ${b1.usedM}M/${b1.recPlateM}M → ${b2.usedM}M/${b2.recPlateM}M${ovErr ? ' 🔴' : ''}`);
          }
        }
        applyBtn.disabled = res.updatedCount === 0;
        if (res.updatedCount === 0) {
          prevEl.innerHTML = `<div class="text-[var(--muted)]">0 modules would change for this combination (already using this SKU, or no matching boards in <strong>${esc(targetSeries)}</strong>).</div>`;
          return;
        }
        const netTotal = (del.mechanismsCost || 0) + (del.platesCost || 0);
        prevEl.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold">Live Dry-Run Preview: <strong class="text-blue-400 font-mono">${res.updatedCount}</strong> module(s) across <strong class="font-mono">${res.boardsTouched.length}</strong> board(s)</span>
            <span class="font-mono font-bold text-sm ${netTotal < 0 ? 'text-emerald-400' : netTotal > 0 ? 'text-amber-400' : ''}">${fmtDeltaRs(netTotal)} net</span>
          </div>
          <div class="grid grid-cols-3 gap-2 font-mono tnum text-[11px]">
            <div class="card rounded-lg p-2"><div class="text-[var(--muted)] text-[10px]">Mechanisms Δ</div><div class="font-bold ${del.mechanismsCost < 0 ? 'text-emerald-400' : del.mechanismsCost > 0 ? 'text-amber-400' : ''}">${fmtDeltaRs(del.mechanismsCost)}</div></div>
            <div class="card rounded-lg p-2"><div class="text-[var(--muted)] text-[10px]">Plates + GI Δ</div><div class="font-bold ${del.platesCost < 0 ? 'text-emerald-400' : del.platesCost > 0 ? 'text-amber-400' : ''}">${fmtDeltaRs(del.platesCost)}</div></div>
            <div class="card rounded-lg p-2"><div class="text-[var(--muted)] text-[10px]">Plate Jumps</div><div class="font-bold ${plateJumps.length ? 'text-amber-400' : 'text-emerald-400'}">${plateJumps.length} board(s)</div></div>
          </div>
          ${plateJumps.length ? `<div class="text-[11px] text-amber-400 font-mono">Plate size changes: ${esc(plateJumps.slice(0, 6).join(' · '))}${plateJumps.length > 6 ? ` (+${plateJumps.length - 6} more)` : ''}</div>` : `<div class="text-[11px] text-emerald-400">✓ Zero plate size jumps — every affected board stays on its existing plate!</div>`}
        `;
      } catch (err) {
        applyBtn.disabled = true;
        prevEl.innerHTML = `<div class="text-red-400">${esc(err.message)}</div>`;
      }
    };

    scopeTypeSel.addEventListener('change', () => { refreshScopeVal(); refreshPreview(); });
    scopeValSel.addEventListener('change', () => { scopeValue = scopeValSel.value; refreshPreview(); });
    roleSel.addEventListener('change', () => { refreshMatchOptions(); refreshTargetSkus(); refreshPreview(); });
    matchSel.addEventListener('change', () => { matchValue = matchSel.value; refreshTargetSkus(); refreshPreview(); });
    seriesSel.addEventListener('change', () => { refreshTargetSkus(); refreshPreview(); });
    skuSel.addEventListener('change', () => { targetCatNo = skuSel.value; refreshPreview(); });

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    applyBtn.addEventListener('click', async () => {
      const res = await mutate('bulk_swap_sku', {
        targetCatNo, scopeType, scopeValue, matchRole, matchValue, allowCrossSeries: false,
      }, targetCatNo ? `Bulk swapped ${matchValue} → ${targetCatNo}` : `Reset ${matchValue} to Auto`);
      if (res) showToast(`✓ Updated ${res.updatedCount} module(s) across ${res.boardsTouched.length} board(s)`, 'ok');
      closeModal();
    });

    refreshScopeVal();
    refreshMatchOptions();
    refreshTargetSkus();
    refreshPreview();
  }

  function openSplitBoardModal(boardName) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const pl = st.places.find(p => p.name === boardName && p.status !== 'Removed');
    const pts = st.plan.filter(p => p.status !== 'Removed' && p.board === boardName);
    const supplyClasses = Object.keys(st.lists.supplyClasses).filter(k => !k.includes('Feeder'));
    const prots = ['', ...Object.keys(st.lists.switchgearRates)];
    const existingGroups = [...new Set(st.circuits.filter(x => x.status !== 'Removed' && x.routeGroup).map(x => x.routeGroup))].sort();
    const half = Math.ceil(pts.length / 2);
    const parentCkts = st.circuits.filter(c => c.status !== 'Removed' && pts.some(p => p.circuitId === c.id));
    const originDb = parentCkts[0]?.originDb || st.lists.rooms[pl?.area || '']?.defaultDb || 'DB1';
    const nextWay = nextDbWayPreview(originDb);

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">✂ Split Switchboard: <code class="font-mono text-blue-400">${esc(boardName)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <datalist id="spGrpList">${existingGroups.map(g => `<option value="${escAttr(g)}"></option>`).join('')}</datalist>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">New Board Name</span>
            <input id="spNewName" type="text" value="${escAttr(boardName + '_2')}" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)] font-medium">Cable Feed Path &amp; Circuit Option</span>
            <select id="spMode" class="inp w-full">
              <option value="direct">Direct from ${esc(originDb)} (${esc(originDb)} → New · moves exclusive circuit cleanly)</option>
              <option value="chain">Chain AFTER ${esc(boardName)} (${esc(originDb)} → ${esc(boardName)} → New)</option>
              <option value="chain-before">Chain BEFORE ${esc(boardName)} (${esc(originDb)} → New → ${esc(boardName)})</option>
              <option value="new-circuit">⚡ Create Brand-New Dedicated Circuit (${esc(nextWay)} · ${esc(originDb)} → New)</option>
            </select>
          </label>
        </div>

        <!-- Dynamic Cable Length(s) + Conduit Pipe Choice -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label class="space-y-1"><span id="spHopLbl" class="text-[var(--muted)] font-medium">Cable Run ${esc(originDb)} → New (m)</span>
            <input id="spHopM" type="number" step="0.1" min="0" value="3.5" class="inp w-full font-mono" />
          </label>
          <label id="spHop2Wrap" class="hidden space-y-1"><span class="text-[var(--muted)] font-medium">Leg 2: New → ${esc(boardName)} (m)</span>
            <input id="spHop2M" type="number" step="0.1" min="0" value="2.0" class="inp w-full font-mono" />
          </label>
          <label id="spCondWrap" class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)] font-medium">Conduit Pipe (leave blank = share parent pipe, or enter a new pipe name)</span>
            <input id="spCondGrp" list="spGrpList" type="text" placeholder="Same conduit as ${escAttr(boardName)} (or type e.g. ${escAttr(originDb + ' · New Own Pipe')})" class="inp w-full font-mono" />
          </label>
        </div>

        <!-- Smart Orphan / Existing Circuit Hint -->
        <div id="spSmartHint" class="hidden rounded-lg px-3 py-2 text-[11px] border border-blue-500/40 bg-blue-500/10 text-blue-200 leading-relaxed"></div>

        <!-- Full New Dedicated Circuit Details (only when mode === 'new-circuit') -->
        <div id="spNewCktBox" class="hidden card2 rounded-xl p-3 space-y-2.5 border border-emerald-500/30">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-semibold text-emerald-400">⚡ New Dedicated Circuit Details (<code class="font-mono">${esc(nextWay)}</code>)</span>
            <span id="spNcPreview" class="text-[11px] font-mono text-[var(--muted)]"></span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label class="space-y-1"><span class="text-[var(--muted)]">Supply Class</span>
              <select id="spSupply" class="inp w-full">
                ${supplyClasses.map(sc => `<option value="${escAttr(sc)}" ${sc.includes('(IP)') ? 'selected' : ''}>${esc(sc)}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Circuit Short Label (no commas)</span>
              <input id="spLabel" type="text" value="${escAttr(boardName + ' Dedicated')}" class="inp w-full" />
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Phase</span>
              <select id="spPhase" class="inp w-full font-mono">
                ${['TBD', 'R', 'Y', 'B'].map(ph => `<option value="${ph}">${ph}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Conduit / Route Group (blank = own dedicated conduit)</span>
              <input id="spGroup" list="spGrpList" type="text" placeholder="${escAttr(originDb + ' · ' + boardName + '_2')}" class="inp w-full font-mono" />
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Realistic Peak (W · optional)</span>
              <input id="spRealW" type="number" step="50" min="0" placeholder="Auto (Connected W)" class="inp w-full font-mono" />
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Wire Override (mm²)</span>
              <input id="spWire" type="number" step="0.5" min="0" placeholder="Rule default" class="inp w-full font-mono" />
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Protection Override</span>
              <select id="spProt" class="inp w-full">
                ${prots.map(p => `<option value="${escAttr(p)}">${p || '(Rule Default)'}</option>`).join('')}
              </select>
            </label>
            <label class="space-y-1"><span class="text-[var(--muted)]">Breaker Rating (A)</span>
              <input id="spRat" type="number" min="0" placeholder="Rule default" class="inp w-full font-mono" />
            </label>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="font-medium text-[var(--muted)]">Select points/modules moving to the new board:</span>
            <span id="spPreview" class="font-mono font-bold text-blue-400"></span>
          </div>
          <div class="max-h-52 overflow-y-auto card2 rounded-lg p-2 space-y-1">
            ${pts.map((p, i) => {
              const pc = der.planCalc[p.pointName];
              const mW = pc.swM + (pc.isRemoteBox ? 0 : pc.sockM);
              const ckt = st.circuits.find(x => x.id === p.circuitId);
              const cd = der.circuitsDerived[p.circuitId];
              const disp = formatModuleDisplay(p);
              return `
                <label class="flex items-center justify-between gap-2 py-0.5 cursor-pointer">
                  <span class="flex items-center gap-2 min-w-0">
                    <input type="checkbox" class="sp-chk accent-blue-500" value="${escAttr(p.pointName)}" data-mw="${mW}" data-cid="${escAttr(p.circuitId)}" ${i >= half ? 'checked' : ''} />
                    <span class="font-semibold truncate">${esc(disp.title)}</span>
                    <span class="font-mono text-[10px] text-[var(--muted)] shrink-0">${esc(p.pointName)}</span>
                    ${ckt ? `<span class="px-1 py-0.2 rounded card font-mono text-[10px] ${cd?.supplyBucket === 'Inverter' ? 'text-emerald-400' : 'text-blue-400'} shrink-0">${esc(ckt.way)} ${cd?.token || ''}</span>` : ''}
                  </span>
                  <span class="font-mono tnum text-[var(--muted)] shrink-0">${mW}M · ${pc.totalWatts}W</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="spApply" class="btn-primary text-xs">Apply Split</button>
      </div>
    `, 'max-w-3xl');

    const modeSel = document.getElementById('spMode');
    const newNameInp = document.getElementById('spNewName');
    const hopLbl = document.getElementById('spHopLbl');
    const hop2Wrap = document.getElementById('spHop2Wrap');
    const condWrap = document.getElementById('spCondWrap');
    const ncBox = document.getElementById('spNewCktBox');
    const hintEl = document.getElementById('spSmartHint');
    const spSup = document.getElementById('spSupply');
    const spLbl = document.getElementById('spLabel');

    const upd = () => {
      let aM = 0, bM = 0;
      const movedSet = new Set();
      document.querySelectorAll('.sp-chk').forEach(c => {
        const w = Number(c.dataset.mw) || 0;
        if (c.checked) { bM += w; movedSet.add(c.value); } else aM += w;
      });
      const newNm = newNameInp.value.trim() || `${boardName}_2`;
      document.getElementById('spPreview').textContent = `${boardName}: ${aM}M | ${newNm}: ${bM}M`;

      const m = modeSel.value;
      ncBox.classList.toggle('hidden', m !== 'new-circuit');
      hop2Wrap.classList.toggle('hidden', m !== 'chain-before');
      condWrap.classList.toggle('hidden', m === 'new-circuit');
      condWrap.classList.toggle('sm:col-span-2', m !== 'chain-before');

      if (m === 'chain') hopLbl.textContent = `Cable Run ${boardName} → ${newNm} (m)`;
      else if (m === 'chain-before') hopLbl.textContent = `Leg 1: ${originDb} → ${newNm} (m)`;
      else hopLbl.textContent = `Cable Run ${originDb} → ${newNm} (m)`;

      if (m === 'new-circuit') {
        const tok = st.lists.supplyClasses[spSup.value]?.token || 'P';
        document.getElementById('spNcPreview').textContent = `${originDb} → ${newNm} (${tok}) · ${spLbl.value.trim() || newNm}`;
      }

      // Smart orphan-circuit detection: check if moved points take ALL points of an existing circuit!
      const movedCids = new Set(pts.filter(p => movedSet.has(p.pointName)).map(p => p.circuitId));
      const exclusiveWays = [];
      for (const cid of movedCids) {
        const allActiveOnCkt = st.plan.filter(p => p.status !== 'Removed' && p.circuitId === cid);
        if (allActiveOnCkt.length && allActiveOnCkt.every(p => movedSet.has(p.pointName))) {
          const ck = st.circuits.find(x => x.id === cid);
          if (ck) exclusiveWays.push(ck.way);
        }
      }
      if (exclusiveWays.length) {
        hintEl.classList.remove('hidden');
        hintEl.innerHTML = m === 'new-circuit'
          ? `⚠️ <strong>Heads up:</strong> <code>${esc(exclusiveWays.join(', '))}</code> currently feeds <em>only</em> the selected point(s). Creating <code>${esc(nextWay)}</code> will leave <code>${esc(exclusiveWays.join(', '))}</code> empty (0 pts) in ${esc(originDb)} — unless you want a brand-new breaker, switch to <strong>Direct from ${esc(originDb)}</strong> to move <code>${esc(exclusiveWays.join(', '))}</code> cleanly to ${esc(newNm)}!`
          : `✓ <strong>Clean Circuit Move:</strong> <code>${esc(exclusiveWays.join(', '))}</code> only feeds the moved point(s) — in <strong>Direct from ${esc(originDb)}</strong> mode, <code>${esc(exclusiveWays.join(', '))}</code> will move directly to <code>${esc(originDb)} → ${esc(newNm)}</code> with zero unused hops!`;
      } else {
        hintEl.classList.add('hidden');
      }
    };

    upd();
    document.querySelectorAll('.sp-chk').forEach(c => c.addEventListener('change', upd));
    modeSel.addEventListener('change', upd);
    newNameInp.addEventListener('input', upd);
    spSup.addEventListener('change', upd);
    spLbl.addEventListener('input', upd);
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('spApply').onclick = async () => {
      const moved = Array.from(document.querySelectorAll('.sp-chk:checked')).map(x => x.value);
      if (!moved.length) return showToast('Select at least one point to move', 'err');
      const mode = modeSel.value;
      const lbl = spLbl.value.trim();
      if (mode === 'new-circuit' && lbl.includes(',')) return showToast('Remove commas from the circuit label', 'err');
      const hopVal = parseOptNum(document.getElementById('spHopM').value);
      const hop2Val = parseOptNum(document.getElementById('spHop2M').value);
      const res = await mutate('split_board', {
        parentBoard: boardName,
        newSuffix: newNameInp.value.trim(),
        mode,
        hopM: hopVal === null ? 3.0 : Math.max(0, hopVal),
        hop2M: hop2Val === null ? 2.0 : Math.max(0, hop2Val),
        conduitGroupOverride: document.getElementById('spCondGrp').value.trim(),
        movePointNames: moved,
        newCircuitSupplyClass: spSup.value,
        newCircuitLabel: lbl,
        newCircuitRouteGroup: document.getElementById('spGroup').value.trim(),
        newCircuitPhase: document.getElementById('spPhase').value,
        newCircuitWireOverride: parseOptNum(document.getElementById('spWire').value),
        newCircuitProtOverride: document.getElementById('spProt').value,
        newCircuitRatingOverride: parseOptNum(document.getElementById('spRat').value),
        newCircuitRealisticOverride: parseOptNum(document.getElementById('spRealW').value),
      }, `Split ${boardName} successfully`);
      if (res?.createdCircuit?.way) showToast(`✓ Split ${boardName} → ${res.newBoard.name} on new circuit ${res.createdCircuit.way}`, 'ok');
      closeModal();
    };
  }

  function openMakeRemoteModal(pointName) {
    const st = UI.data.state;
    const pt = st.plan.find(p => p.pointName === pointName && p.status !== 'Removed');
    if (!pt) return;
    const area = st.places.find(p => p.name === pt.board)?.area || '';
    const existingBoxes = st.places.filter(p => p.status !== 'Removed' && p.kind === 'Remote Socket Box' && p.area === area);

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">↗ Make Socket Remote: <code class="font-mono text-blue-400">${esc(pointName)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <label class="space-y-1"><span class="text-[var(--muted)]">Target Remote Box Name</span>
          <input id="rmBox" type="text" value="${escAttr(pointName + '_Box')}" class="inp w-full font-mono" />
          ${existingBoxes.length ? `<select id="rmExist" class="inp w-full mt-1"><option value="">…or reuse existing</option>${existingBoxes.map(b => `<option value="${escAttr(b.name)}">${esc(b.name)}</option>`).join('')}</select>` : ''}
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Drop Distance (m · Plan!M)</span>
          <input id="rmDist" type="number" step="0.1" min="0" value="1.5" class="inp w-full font-mono" />
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Switch Placement</span>
          <select id="rmSw" class="inp w-full">
            <option value="sb">Switch stays on ${esc(pt.board)}</option>
            <option value="unsw">Unswitched at Remote Box</option>
          </select>
        </label>
        <div id="rmFeedWrap" class="hidden sm:col-span-3 space-y-1 p-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Feed From — Direct vs. Daisy-Chain (<code class="font-mono">Plan!T</code>)</span>
            <select id="rmFeedFrom" class="inp w-full font-mono">
              <option value="${escAttr(pt.board)}">Direct drop from ${esc(pt.board)} (Switchboard)</option>
              ${existingBoxes.map(b => `<option value="${escAttr(b.name)}">Daisy-chain from ${esc(b.name)} (Remote Box)</option>`).join('')}
            </select>
          </label>
          <div class="text-[11px] text-[var(--muted)]">Enter only the incremental leg distance above if daisy-chaining from an earlier remote box.</div>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="rmApply" class="btn-primary text-xs">Make Remote</button>
      </div>
    `);
    const rmSw = document.getElementById('rmSw');
    const rmFeedWrap = document.getElementById('rmFeedWrap');
    const syncRmFeedVis = () => rmFeedWrap.classList.toggle('hidden', rmSw.value !== 'unsw');
    rmSw.addEventListener('change', syncRmFeedVis);
    syncRmFeedVis();
    document.getElementById('rmExist')?.addEventListener('change', e => { if (e.target.value) document.getElementById('rmBox').value = e.target.value; });
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('rmApply').onclick = async () => {
      const distVal = parseOptNum(document.getElementById('rmDist').value);
      const swAtSb = rmSw.value === 'sb';
      await mutate('make_socket_remote', {
        pointName,
        targetBoxName: document.getElementById('rmBox').value.trim(),
        distM: distVal === null ? 1.0 : Math.max(0, distVal),
        switchAtSB: swAtSb,
        feedFrom: swAtSb ? '' : document.getElementById('rmFeedFrom').value,
      }, `Moved ${pointName} to remote box`);
      closeModal();
    };
  }

  function openAddPointModal(boardName) {
    const st = UI.data.state;
    const der = UI.data.derived;
    const presets = Object.keys(st.lists.presets);
    const equips = Object.keys(st.equipment);
    const boardCkts = der.placesDerived[boardName]?.circuits || [];
    const activeCkts = st.circuits.filter(c => c.status !== 'Removed' && !der.circuitsDerived[c.id]?.isFeeder);
    const defaultCktId = boardCkts[0] || (activeCkts[0]?.id || '');

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">+ Add Module / Point on <code class="font-mono text-blue-400">${esc(boardName)}</code></span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Room Spot / Use Label (<code class="font-mono">Plan!N</code>, shown bold on cards &amp; plates)</span>
          <input id="apSpot" type="text" placeholder="e.g. Dining ceiling, toaster, vanity mirror light…" class="inp w-full" />
        </label>
        <div class="space-y-1">
          <label class="block space-y-1"><span class="text-[var(--muted)]">Point Suffix (e.g. 5, NewSkt1, DLR_CL10)</span>
            <input id="apSuf" type="text" placeholder="e.g. 5" class="inp w-full font-mono" />
          </label>
          <div id="apNamePrev" class="text-[11px] text-[var(--muted)]">Point ID: <code class="font-mono">${esc(boardName)}_…</code></div>
        </div>
        <label class="space-y-1"><span class="text-[var(--muted)]">Type / Preset</span>
          <select id="apPreset" class="inp w-full">
            ${presets.map(pr => `<option value="${escAttr(pr)}">${esc(pr)}</option>`).join('')}
          </select>
        </label>
        <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Circuit</span>
          <select id="apCkt" class="inp w-full font-mono">
            ${activeCkts.map(c => `<option value="${escAttr(c.id)}" ${c.id === defaultCktId ? 'selected' : ''}>${esc(c.way)} · ${esc(c.id)}</option>`).join('')}
          </select>
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Equipment (Optional)</span>
          <select id="apEquip" class="inp w-full">
            <option value="">(None — preset default)</option>
            ${equips.map(eq => `<option value="${escAttr(eq)}">${esc(eq)} (${st.equipment[eq].watts}W)</option>`).join('')}
          </select>
        </label>
        <div class="grid grid-cols-2 gap-2">
          <label class="space-y-1"><span class="text-[var(--muted)]">Distance (m)</span>
            <input id="apDist" type="number" step="0.1" min="0" placeholder="Blank / 0" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Board Slot (#)</span>
            <input id="apSlot" type="number" min="1" placeholder="Auto" class="inp w-full font-mono" />
          </label>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="apAdd" class="btn-primary text-xs">Add Point</button>
      </div>
    `);

    const sufInp = document.getElementById('apSuf');
    sufInp.addEventListener('input', () => {
      document.getElementById('apNamePrev').innerHTML = `Point ID (<code class="font-mono">Plan!E</code>): <strong class="font-mono text-[var(--fg)]">${esc(calcPointName(boardName, sufInp.value))}</strong>`;
    });
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('apAdd').onclick = async () => {
      const suf = sufInp.value.trim();
      if (!suf) return showToast('Enter a suffix', 'err');
      await mutate('add_point', {
        board: boardName,
        suffix: suf,
        spotLabel: document.getElementById('apSpot').value.trim(),
        preset: document.getElementById('apPreset').value,
        circuitKey: document.getElementById('apCkt').value,
        equipment: document.getElementById('apEquip').value,
        distM: parseOptNum(document.getElementById('apDist').value),
        slot: parseOptNum(document.getElementById('apSlot').value),
      }, `Added ${calcPointName(boardName, suf)}`);
      closeModal();
    };
  }

  function openAddBoardModal() {
    const st = UI.data.state;
    const rooms = Object.values(st.lists.rooms).filter(r => r.code !== 'ALL');
    const seriesOpts = (st.legrandCatalog?.seriesOptions || []).map(s => s.name);

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">+ Add New Switchboard / Remote Box</span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <label class="space-y-1"><span class="text-[var(--muted)]">Room / Area</span>
          <select id="abArea" class="inp w-full font-mono">
            ${rooms.map(r => `<option value="${escAttr(r.code)}">${esc(r.code)} — ${esc(r.name)} (${r.floor})</option>`).join('')}
          </select>
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Board Suffix</span>
          <input id="abSuf" type="text" placeholder="e.g. Side2, CounterB" class="inp w-full font-mono" />
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Kind</span>
          <select id="abKind" class="inp w-full">
            <option value="Switchboard">Switchboard</option>
            <option value="Remote Socket Box">Remote Socket Box</option>
          </select>
        </label>
        <label class="space-y-1"><span class="text-[var(--muted)]">Height (mm)</span>
          <input id="abHt" type="number" value="1200" class="inp w-full font-mono" />
        </label>
        <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Legrand Series Override (Optional · Places!W)</span>
          <select id="abSeries" class="inp w-full">
            <option value="">Auto (Tier 1/2 Project Default)</option>
            ${seriesOpts.map(sn => `<option value="${escAttr(sn)}">${esc(sn)}</option>`).join('')}
          </select>
        </label>
        <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)]">Location Description</span>
          <input id="abDesc" type="text" placeholder="e.g. Kitchen side counter switchboard" class="inp w-full" />
        </label>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="abAdd" class="btn-primary text-xs">Create Board</button>
      </div>
    `);
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('abAdd').onclick = async () => {
      const suf = document.getElementById('abSuf').value.trim();
      if (!suf) return showToast('Enter a suffix', 'err');
      await mutate('add_board', {
        area: document.getElementById('abArea').value,
        suffix: suf,
        kind: document.getElementById('abKind').value,
        heightMm: parseOptNum(document.getElementById('abHt').value),
        seriesOverride: document.getElementById('abSeries').value,
        desc: document.getElementById('abDesc').value.trim(),
      }, `Created board`);
      closeModal();
    };
  }

  function openNewCircuitModal(group = {}) {
    const st = UI.data.state;
    const supplyClasses = Object.keys(st.lists.supplyClasses).filter(k => !k.includes('Feeder'));
    const prots = ['', ...Object.keys(st.lists.switchgearRates)];
    const sbs = st.places.filter(p => p.status !== 'Removed' && p.kind === 'Switchboard').sort((a, b) => a.name.localeCompare(b.name));
    const existingGroups = [...new Set(st.circuits.filter(x => x.status !== 'Removed' && x.routeGroup).map(x => x.routeGroup))].sort();
    const initDb = group.originDb || 'DB1';
    const initEnd = (group.boards && group.boards[0]) || sbs[0]?.name || '';

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <div class="flex items-center gap-2">
          <span class="font-bold text-sm">+ Create New Circuit</span>
          <span id="ncWayBadge" class="px-2 py-0.5 rounded bg-blue-600/20 text-blue-400 font-mono text-xs font-bold">${esc(nextDbWayPreview(initDb))}</span>
        </div>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <datalist id="ncGrpList">${existingGroups.map(g => `<option value="${escAttr(g)}"></option>`).join('')}</datalist>
        <div class="card2 rounded-lg px-3 py-2 font-mono text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span class="text-[var(--muted)]">Circuit Name ID (<code class="font-mono">Circuits!A</code>):</span>
          <strong id="ncIdPrev" class="text-[var(--fg)]"></strong>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Origin DB</span>
            <select id="ncDb" class="inp w-full font-mono">
              ${['DB1', 'DB2', 'DB3', 'DB4'].map(d => `<option value="${d}" ${d === initDb ? 'selected' : ''}>${d}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Target / End Switchboard</span>
            <select id="ncEnd" class="inp w-full font-mono">
              ${sbs.map(b => `<option value="${escAttr(b.name)}" ${b.name === initEnd ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Cable Length from DB (m)</span>
            <input id="ncLen" type="number" step="0.1" min="0" value="6.0" class="inp w-full font-mono" />
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Supply Class</span>
            <select id="ncSup" class="inp w-full">
              ${supplyClasses.map(sc => `<option value="${escAttr(sc)}">${esc(sc)}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Circuit Short Label (no commas)</span>
            <input id="ncLbl" type="text" placeholder="e.g. KIT Dedicated Fridge" class="inp w-full" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Phase</span>
            <select id="ncPhase" class="inp w-full font-mono">
              ${['TBD', 'R', 'Y', 'B'].map(ph => `<option value="${ph}">${ph}</option>`).join('')}
            </select>
          </label>

          <label class="space-y-1 sm:col-span-2"><span class="text-[var(--muted)] font-medium">Conduit / Route Group (pick existing pipe or type new name for a separate conduit)</span>
            <input id="ncGrp" list="ncGrpList" type="text" value="${escAttr(group.key || '')}" placeholder="Leave blank for own dedicated conduit pipe" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)] font-medium">Realistic Peak (W · opt.)</span>
            <input id="ncRealW" type="number" step="50" min="0" placeholder="Auto" class="inp w-full font-mono" />
          </label>

          <label class="space-y-1"><span class="text-[var(--muted)]">Wire Override (mm²)</span>
            <input id="ncWire" type="number" step="0.5" min="0" placeholder="Rule default" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Protection Override</span>
            <select id="ncProt" class="inp w-full">
              ${prots.map(p => `<option value="${escAttr(p)}">${p || '(Rule Default)'}</option>`).join('')}
            </select>
          </label>
          <label class="space-y-1"><span class="text-[var(--muted)]">Breaker Rating (A)</span>
            <input id="ncRat" type="number" min="0" placeholder="Rule default" class="inp w-full font-mono" />
          </label>
          <label class="space-y-1 sm:col-span-3"><span class="text-[var(--muted)]">Notes (optional)</span>
            <input id="ncNotes" type="text" placeholder="e.g. Direct dedicated conduit to fridge socket" class="inp w-full" />
          </label>
        </div>
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="ncAdd" class="btn-primary text-xs">Create Circuit</button>
      </div>
    `, 'max-w-3xl');

    const dbSel = document.getElementById('ncDb');
    const endSel = document.getElementById('ncEnd');
    const supSel = document.getElementById('ncSup');
    const lblInp = document.getElementById('ncLbl');
    const updNcPrev = () => {
      const db = dbSel.value;
      const tok = st.lists.supplyClasses[supSel.value]?.token || 'P';
      document.getElementById('ncWayBadge').textContent = `Assigns ${nextDbWayPreview(db)}`;
      document.getElementById('ncIdPrev').textContent = `${db} → ${endSel.value} (${tok}) · ${lblInp.value.trim() || '…'}`;
    };
    updNcPrev();
    [dbSel, endSel, supSel, lblInp].forEach(el => el.addEventListener('input', updNcPrev));
    [dbSel, endSel, supSel].forEach(el => el.addEventListener('change', updNcPrev));

    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('ncAdd').onclick = async () => {
      const lbl = lblInp.value.trim();
      if (!lbl) return showToast('Enter a circuit label', 'err');
      if (lbl.includes(',')) return showToast('Commas are forbidden in Circuit Name IDs — use "&" or "/"', 'err');
      const lenVal = parseOptNum(document.getElementById('ncLen').value);
      const res = await mutate('create_circuit', {
        originDb: dbSel.value,
        endBoard: endSel.value,
        supplyClass: supSel.value,
        label: lbl,
        phase: document.getElementById('ncPhase').value,
        routeGroup: document.getElementById('ncGrp').value.trim(),
        estTrunkM: lenVal === null ? 5.0 : Math.max(0, lenVal),
        wireOverride: parseOptNum(document.getElementById('ncWire').value),
        protOverride: document.getElementById('ncProt').value,
        ratingOverride: parseOptNum(document.getElementById('ncRat').value),
        realisticOverride: parseOptNum(document.getElementById('ncRealW').value),
        notes: document.getElementById('ncNotes').value.trim(),
      }, `Created new circuit`);
      if (res?.way) showToast(`✓ Created ${res.way} (${res.id})`, 'ok');
      closeModal();
    };
  }

  function openSettingsModal() {
    const s = UI.data.settings;
    const keyStatusText = s.isCloud
      ? (s.hasServerApiKey ? 'Server key saved in Apps Script ✓' : (s.hasByokKey ? 'Browser-only key saved ✓' : 'No key set yet'))
      : (s.hasApiKey ? 'Key saved locally in .env ✓' : 'No key set yet');

    openModal(`
      <div class="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between shrink-0">
        <span class="font-bold text-sm">⚙ Studio &amp; Gemini API Settings</span>
        <button id="mClose" class="btn-ghost text-xs">✕</button>
      </div>
      <div class="p-4 overflow-y-auto space-y-3 text-xs">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between">
            <span class="text-[var(--muted)] font-medium">GEMINI_API_KEY</span>
            <span class="font-mono text-[10px] ${s.hasApiKey ? 'text-emerald-400' : 'text-amber-400'}">${keyStatusText}</span>
          </div>
          <input id="setApiKey" type="password" placeholder="${s.hasApiKey ? '•••••••••••• (enter new key to replace)' : 'Paste your Google AI Studio API key'}" class="inp w-full font-mono" />
          ${s.isCloud ? `
            <div class="card2 rounded-lg p-2 space-y-1 text-[11px]">
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="keyStoreMode" value="server" checked class="accent-blue-500" />
                <span><strong>Save on Server</strong> (Apps Script Script Properties · protected by Push PIN · never in GitHub)</span>
              </label>
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="keyStoreMode" value="browser" class="accent-blue-500" />
                <span><strong>Save in This Browser Only</strong> (<code class="font-mono">localStorage</code> · private BYOK key)</span>
              </label>
            </div>
          ` : `<div class="text-[11px] text-[var(--muted)]">Stored locally in <code class="font-mono">.env</code> (never committed).</div>`}
        </div>
        <label class="block space-y-1">
          <span class="text-[var(--muted)] font-medium">Gemini Model (Interactions API)</span>
          <select id="setModel" class="inp w-full font-mono">
            ${s.models.map(m => `<option value="${escAttr(m.id)}" ${m.id === s.model ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}
          </select>
        </label>
        ${s.isCloud ? `
          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Your Name (recorded in Change_Log)</span>
            <input id="setActor" type="text" value="${escAttr(s.actor || 'Vinayak')}" class="inp w-full" />
          </label>
          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Apps Script Sync Bridge URL</span>
            <input id="setGasUrl" type="url" value="${escAttr(s.appsScriptUrl || '')}" class="inp w-full font-mono text-[11px]" />
          </label>
        ` : `
          <label class="block space-y-1">
            <span class="text-[var(--muted)] font-medium">Google Spreadsheet ID</span>
            <input id="setSid" type="text" value="${escAttr(s.spreadsheetId)}" class="inp w-full font-mono" />
          </label>
        `}
      </div>
      <div class="px-4 py-3 border-t border-[var(--border)] flex justify-end gap-2 shrink-0">
        <button id="mCancel" class="btn text-xs">Cancel</button>
        <button id="setSave" class="btn-primary text-xs">Save Settings</button>
      </div>
    `, 'max-w-lg');
    document.getElementById('mClose').onclick = document.getElementById('mCancel').onclick = closeModal;
    document.getElementById('setSave').onclick = async () => {
      const nextModel = document.getElementById('setModel').value;
      const patch = { GEMINI_MODEL: nextModel };
      if (s.isCloud) {
        patch.ACTOR = document.getElementById('setActor').value.trim();
        patch.APPS_SCRIPT_URL = document.getElementById('setGasUrl').value.trim();
        patch.KEY_STORAGE_MODE = document.querySelector('input[name="keyStoreMode"]:checked')?.value || 'server';
      } else {
        patch.SPREADSHEET_ID = document.getElementById('setSid').value.trim();
      }
      const k = document.getElementById('setApiKey').value.trim();
      if (k) patch.GEMINI_API_KEY = k;
      try {
        if (nextModel !== s.model) UI.aiInteractionId = null;
        const res = await apiPost('/api/settings', patch);
        UI.data = res.payload;
        renderAll();
        closeModal();
        showToast(s.isCloud ? 'Cloud settings saved' : 'Settings saved to local .env');
      } catch (e) { showToast(e.message, 'err'); }
    };
  }

  // === GEMINI AI SIDE CHAT ===
  function renderAiMessages() {
    const box = document.getElementById('aiMessages');
    if (!box) return;
    box.innerHTML = UI.aiMessages.map(m => {
      if (m.role === 'user') {
        return `<div class="ml-6 p-2.5 rounded-xl bg-blue-600/20 border border-blue-500/30 leading-relaxed">${esc(m.text)}</div>`;
      }
      const toolsHtml = (m.tools && m.tools.length) ? `
        <div class="flex flex-wrap gap-1 mb-1.5">
          ${m.tools.map(t => `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono ${t.result?.error ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'}">${t.result?.error ? '✗' : '✓'} ${esc(t.name)}</span>`).join('')}
        </div>
      ` : '';
      return `<div class="mr-2 p-2.5 rounded-xl card2 whitespace-pre-wrap leading-relaxed">${toolsHtml}${esc(m.text)}</div>`;
    }).join('') + (UI.aiBusy ? `<div class="mr-2 p-2.5 rounded-xl card2 text-[var(--muted)] animate-pulse">⚡ Thinking &amp; running tools…</div>` : '');
    box.scrollTop = box.scrollHeight;
  }

  async function sendAiMessage(text) {
    const msg = text.trim();
    if (!msg || UI.aiBusy) return;
    UI.aiMessages.push({ role: 'user', text: msg });
    UI.aiBusy = true;
    renderAiMessages();
    try {
      const res = await apiPost('/api/chat', {
        message: msg,
        previousInteractionId: UI.aiInteractionId,
        context: {
          activeTab: UI.tab,
          activeFloor: UI.floorFilter,
          activeRoute: UI.selectedRouteKey,
          activePlateBoard: UI.selectedPlateBoard,
        },
      });
      UI.aiInteractionId = res.chat.interactionId || UI.aiInteractionId;
      UI.aiMessages.push({ role: 'bot', text: res.chat.reply, tools: res.chat.toolActions || [] });
      UI.data = res.payload;
      if (res.chat.stateChanged) showToast('⚡ Gemini updated your local staged draft!', 'ok');
    } catch (err) {
      UI.aiMessages.push({ role: 'bot', text: `⚠️ ${err.message}` });
    } finally {
      UI.aiBusy = false;
      renderAll();
      renderAiMessages();
    }
  }

  function renderAll() {
    if (!UI.data) return;
    renderTopBar();
    if (UI.tab === 'routes') renderRoutesWorkbench();
    else if (UI.tab === 'circuits') renderCircuitsWorkbench();
    else if (UI.tab === 'plates') renderPlatesWorkbench();
    else if (UI.tab === 'phases') renderPhasesWorkbench();
    else if (UI.tab === 'boq') renderBoqDiffWorkbench();
  }

  // === GLOBAL EVENT WIRING ===
  document.getElementById('btnCmdK').addEventListener('click', openCommandPalette);
  document.getElementById('btnHealthPop').addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('utilMenu').classList.add('hidden');
    document.getElementById('healthPopover').classList.toggle('hidden');
  });
  document.getElementById('btnUtilMenu').addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('healthPopover').classList.add('hidden');
    document.getElementById('utilMenu').classList.toggle('hidden');
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#healthPopover') && !e.target.closest('#btnHealthPop')) {
      document.getElementById('healthPopover')?.classList.add('hidden');
    }
    if (!e.target.closest('#utilMenu') && !e.target.closest('#btnUtilMenu')) {
      document.getElementById('utilMenu')?.classList.add('hidden');
    }
    if (!e.target.closest('#routeMergePop') && !e.target.closest('#btnRouteMore')) {
      document.getElementById('routeMergePop')?.classList.add('hidden');
    }
  });

  document.getElementById('btnBoqPill').addEventListener('click', () => { UI.tab = 'boq'; renderAll(); });
  document.getElementById('btnGoDiff').addEventListener('click', () => { UI.tab = 'boq'; renderAll(); });

  document.getElementById('btnToggleAI').addEventListener('click', () => {
    UI.aiOpen = !UI.aiOpen;
    renderTopBar();
    if (UI.aiOpen) { renderAiMessages(); document.getElementById('aiInput')?.focus(); }
  });
  document.getElementById('btnCloseAI').addEventListener('click', () => { UI.aiOpen = false; renderTopBar(); });
  document.getElementById('btnNewChat').addEventListener('click', () => {
    UI.aiInteractionId = null;
    UI.aiMessages = [{ role: 'bot', text: 'Started a fresh Gemini session. What would you like to inspect or update?' }];
    renderAiMessages();
  });

  document.getElementById('btnSettings').addEventListener('click', () => { closePopovers(); openSettingsModal(); });
  document.getElementById('btnBannerSettings').addEventListener('click', openSettingsModal);
  document.getElementById('btnTheme').addEventListener('click', () => {
    const html = document.documentElement;
    html.classList.toggle('dark');
    localStorage.setItem('kt7_theme', html.classList.contains('dark') ? 'dark' : 'light');
    renderTopBar();
    closePopovers();
  });
  document.getElementById('btnLockSession')?.addEventListener('click', () => {
    closePopovers();
    window.KT7Cloud?.lockSession();
  });

  // Bug #4 FIXED: Confirm before Pull Live Sheet if staged local changes exist!
  document.getElementById('btnPullLive').addEventListener('click', async () => {
    closePopovers();
    const pending = UI.data?.diff?.totalChanges || 0;
    if (pending > 0 && !confirm(`You have ${pending} unpushed local edit(s). Pulling from Google Sheet will overwrite and discard them. Continue?`)) {
      return;
    }
    showToast('↻ Pulling live v7.3 tabs from Google Sheet…', 'warn');
    try {
      const res = await apiPost('/api/sync/pull', {});
      UI.data = res.payload;
      renderAll();
      showToast('✓ Pulled fresh live data from KT7/2402 Google Sheet');
    } catch (e) { showToast(e.message, 'err'); }
  });

  document.getElementById('modalBackdrop').addEventListener('click', e => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });

  // Global keyboard shortcuts (⌘K Quick Jump, ⌘J Toggle AI, Esc Close Modal/Popovers)
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (UI.data) openCommandPalette();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      UI.aiOpen = !UI.aiOpen;
      renderTopBar();
      if (UI.aiOpen) { renderAiMessages(); document.getElementById('aiInput')?.focus(); }
    } else if (e.key === 'Escape') {
      closeModal();
      closePopovers();
    }
  });

  document.getElementById('aiForm').addEventListener('submit', e => {
    e.preventDefault();
    const inp = document.getElementById('aiInput');
    const v = inp.value;
    inp.value = '';
    sendAiMessage(v);
  });
  document.getElementById('aiInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      document.getElementById('aiForm').requestSubmit();
    }
  });
  document.querySelectorAll('.ai-chip').forEach(b => b.addEventListener('click', () => sendAiMessage(b.dataset.prompt)));

  // === INIT ===
  if (window.KT7Cloud && window.KT7Cloud.isCloudMode()) {
    window.KT7Cloud.initState(payload => {
      UI.data = payload;
      renderAll();
      renderAiMessages();
    });
  } else {
    apiGet('/api/state')
      .then(payload => {
        UI.data = payload;
        renderAll();
        renderAiMessages();
      })
      .catch(err => {
        document.getElementById('workbench').innerHTML = `<div class="card rounded-xl p-6 text-red-400">Failed to load studio state: ${esc(err.message)}</div>`;
      });
  }
})();
