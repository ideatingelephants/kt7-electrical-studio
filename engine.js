/*
 * KT7/2402 Electrical Planning Studio (v7.4) — Browser/Node Relational Engine,
 * Sheet Parser, Data-Only Diff, Mutators & Gemini Tool Executor.
 * Exact 1:1 mirror of backend/engine.py + backend/sheet_sync.py + backend/gemini_agent.py.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KT7Engine = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const WIRE_INSULATED_AREA = { '1': 6.2, '1.5': 7.1, '2.5': 9.6, '4': 13.2, '6': 18.1, '10': 28.3 };
  const PLATE_LADDER = [1, 2, 3, 4, 6, 8, 9, 12, 16, 18];
  const PIPE_TIERS = [
    [84.0, 211.0, '20 mm PVC HMS', '20mm'],
    [141.0, 353.0, '25 mm PVC HMS', '25mm'],
    [239.0, 598.0, '32 mm PVC HMS', '32mm'],
    [1e9, 706.0, '⚠️ Split 2×25 mm', '2x25mm'],
  ];
  const NON_MODULAR_KINDS = new Set(['Main Panel', 'Inverter Panel', 'Distribution Board', 'Junction Box']);

  const AVAILABLE_MODELS = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Default · Fast Agentic)' },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Lowest Cost)' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Frontier Intelligence)' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deepest Reasoning)' },
  ];

  const TABLE_SCHEMAS = [
    [
      'Places', 'places', 'name',
      [
        ['A', 'area'], ['B', 'suffix'], ['D', 'kind'], ['E', 'floorOverride'],
        ['G', 'desc'], ['H', 'heightMm'], ['I', 'plateOverride'], ['J', 'status'],
        ['K', 'notes'], ['W', 'seriesOverride'],
      ],
      'nextPlaceRow', 132,
    ],
    [
      'Circuits', 'circuits', 'way',
      [
        ['A', 'id'], ['B', 'way'], ['C', 'originDb'], ['D', 'endBoard'],
        ['E', 'supplyClass'], ['F', 'phase'], ['G', 'wireOverride'], ['H', 'earthOverride'],
        ['I', 'protOverride'], ['J', 'ratingOverride'], ['K', 'trunkMode'], ['L', 'estTrunkMm'],
        ['M', 'parentCircuit'], ['N', 'status'], ['O', 'notes'], ['AF', 'routeGroup'],
        ['AG', 'realisticOverride'],
      ],
      'nextCircuitRow', 116,
    ],
    [
      'Trunk_Hops', 'trunkHops', 'circuitId',
      [
        ['A', 'circuitId'], ['B', 'hopNum'], ['C', 'fromPlace'], ['D', 'toPlace'],
        ['E', 'lengthMm'], ['F', 'wireOverride'], ['G', 'earthOverride'], ['H', 'status'],
        ['I', 'conduitGroup'], ['R', 'hopNotes'],
      ],
      'nextHopRow', 26,
    ],
    [
      'Plan', 'plan', 'pointName',
      [
        ['B', 'board'], ['C', 'slot'], ['D', 'suffix'], ['F', 'preset'],
        ['G', 'circuitId'], ['J', 'remoteBox'], ['K', 'equipment'], ['L', 'qty'],
        ['M', 'distMm'], ['N', 'spotLabel'], ['O', 'status'], ['P', 'wireCountOverride'],
        ['Q', 'sharedNEFrom'], ['R', 'wireSizeOverride'], ['S', 'wattsOverride'], ['T', 'notes'],
        ['AL', 'switchSkuOverride'], ['AM', 'socketSkuOverride'],
      ],
      'nextPlanRow', 307,
    ],
    [
      'Controls', 'controls', 'name',
      [
        ['B', 'name'], ['C', 'hostBoard'], ['D', 'slot'], ['E', 'controlsPoint'],
        ['F', 'action'], ['G', 'replacesMain'], ['H', 'ownCircuit'], ['I', 'sharedDeviceId'],
        ['J', 'linkDistMm'], ['K', 'linkMode'], ['L', 'linkSize'], ['M', 'status'],
        ['N', 'notes'], ['Y', 'deviceSkuOverride'],
      ],
      'nextControlRow', 12,
    ],
  ];

  // === HELPERS ===
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }
  function _g(row, idx) {
    if (!row || idx >= row.length || row[idx] === null || row[idx] === undefined) return '';
    return String(row[idx]).trim();
  }
  function _num(val) {
    const s = String(val ?? '').replace(/₹|%|,/g, '').trim();
    if (!s) return 0;
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }
  function _optNum(val) {
    const s = String(val ?? '').replace(/₹|,/g, '').trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  function _optInt(val) {
    const n = _optNum(val);
    return n !== null ? Math.round(n) : null;
  }
  function _szKey(v) {
    if (v === null || v === undefined || v === '') return '';
    const f = Number(v);
    if (!Number.isFinite(f)) return '';
    return Number.isInteger(f) ? String(f) : String(f);
  }
  function roundN(n, d = 2) {
    const m = Math.pow(10, d);
    return Math.round((Number(n) || 0) * m) / m;
  }
  function calcPointName(board, suffix) {
    const s = String(suffix || '').trim().replace(/\s+/g, '_');
    if (!s) return board;
    return s.includes('_') ? s : `${board}_${s}`;
  }
  function recPlateSize(usedM) {
    if (usedM <= 0) return 0;
    for (const p of PLATE_LADDER) {
      if (p >= usedM) return p;
    }
    return usedM;
  }
  function plateLabelKey(sizeM) {
    if (sizeM <= 0) return '';
    if (sizeM > 18) return 'Multi-plate (>18M)';
    return `${sizeM}M Plate/Box`;
  }
  function nowIstString() {
    const d = new Date(Date.now() + 5.5 * 3600 * 1000);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} IST`;
  }

  function normalizePickerGroup(itemKey, desc = '') {
    const k = String(itemKey || '').trim().toLowerCase();
    const d = String(desc || '').trim().toLowerCase();
    if (k.includes('usb') || d.includes('usb')) return 'USB Charger';
    if (k.includes('dimmer')) return 'Dimmer';
    if (k.includes('fan')) return 'Fan Regulator';
    if (k.includes('smart') || k.includes('iot') || d.includes('connected') || d.includes('wireless')) return 'Smart / IoT';
    if (k.includes('curtain') || k.includes('blind') || (d.includes('shutter') && d.includes('electric'))) return 'Curtain / Blind';
    if (k.includes('bell') || k.includes('push')) return 'Bell / Push';
    if (k.includes('data') || k.includes('tv') || d.includes('rj45') || d.includes('hdmi')) return 'Data / TV';
    if (k.includes('blanking')) return 'Blanking Plate';
    if (k.includes('motion') || k.includes('sensor') || k.includes('specialty')) return 'Specialty / Sensor';
    if (k.includes('socket')) return 'Socket';
    if (k.includes('switch')) return 'Switch';
    return 'Specialty / Sensor';
  }

  // === PARSER (v7.4 Raw Tabs -> Normalized State) ===
  function parseLegrandCatalog(rows) {
    const discounts = [];
    const seriesOptions = [];
    const defaults = {
      tier1Series: 'Arteor Advance · Matt Titanium',
      tier2Series: 'Myrius · White',
      dimmerModel: 'Connected 1M LED (AC52112 / 5743)',
      usbModel: '30W C+C 2M (AC3406 / 5734 81)',
      tier2AreasRegex: 'UTL|LSH|USH|TER',
      usbWidthM: 2,
      dimmerWidthM: 1,
    };
    const skus = {};
    const byCatNo = {};
    const catalogItems = [];
    const seenSeriesCat = new Set();

    if (rows && rows.length >= 11) {
      for (let i = 4; i < Math.min(10, rows.length); i++) {
        const fam = _g(rows[i], 1);
        if (fam) discounts.push({ family: fam, pct: _num(_g(rows[i], 2)), status: _g(rows[i], 3) });
      }
      if (_g(rows[4], 5)) defaults.tier1Series = _g(rows[4], 5);
      if (_g(rows[5], 5)) defaults.tier2Series = _g(rows[5], 5);
      if (_g(rows[6], 5)) defaults.dimmerModel = _g(rows[6], 5);
      if (_g(rows[7], 5)) defaults.usbModel = _g(rows[7], 5);
      if (_g(rows[8], 5)) defaults.tier2AreasRegex = _g(rows[8], 5);
      if (_optInt(_g(rows[9], 5)) !== null) defaults.usbWidthM = _optInt(_g(rows[9], 5));
      if (_optInt(_g(rows[10], 5)) !== null) defaults.dimmerWidthM = _optInt(_g(rows[10], 5));

      for (let i = 4; i < Math.min(11, rows.length); i++) {
        const sname = _g(rows[i], 7);
        if (sname) seriesOptions.push({ name: sname, summary: _g(rows[i], 8) });
      }
    }

    for (let i = 13; i < (rows || []).length; i++) {
      const r = rows[i];
      const lkey = _g(r, 0);
      const catNo = _g(r, 6);
      const itemKey = _g(r, 1);
      const category = _g(r, 2);
      if (!lkey && !catNo) continue;
      const status = _g(r, 12) || (lkey ? 'Active' : 'Alt Option');
      if (status === 'Removed') continue;
      const series = _g(r, 4);
      const desc = _g(r, 7);
      const entry = {
        lookupKey: lkey,
        itemKey,
        category,
        pickerGroup: category === 'Device' ? normalizePickerGroup(itemKey, desc) : category,
        discountFamily: _g(r, 3),
        series,
        variantTag: _g(r, 5),
        catNo,
        desc,
        mods: _optInt(_g(r, 8)) || 0,
        mrp: _num(_g(r, 9)),
        discPct: _num(_g(r, 10)),
        netPrice: _num(_g(r, 11)),
        isDefault: Boolean(lkey),
      };
      if (lkey) skus[lkey] = entry;
      if (catNo && !byCatNo[catNo]) byCatNo[catNo] = entry;
      const sk = `${series}||${catNo}`;
      if (category === 'Device' && catNo && !seenSeriesCat.has(sk)) {
        seenSeriesCat.add(sk);
        catalogItems.push(entry);
      }
    }

    return { discounts, defaults, seriesOptions, skus, byCatNo, catalogItems };
  }

  function parseRawTabs(raw, spreadsheetId = '') {
    const listsRows = raw.lists || [];
    const equipRows = raw.equipment || [];
    const placesRows = raw.places || [];
    const circuitsRows = raw.circuits || [];
    const hopsRows = raw.trunk_hops || [];
    const planRows = raw.plan || [];
    const controlsRows = raw.controls || [];
    const legrandRows = raw.legrand_catalog || [];
    const skillsRows = raw.ai_skills || [];
    const handoffRows = raw.handoff || [];
    const reviewRows = raw.review || [];
    const changelogRows = raw.change_log || [];

    const rooms = {}, presets = {}, wireModes = {}, controlActions = {};
    const wireRates = {}, supplyClasses = {}, switchgearRates = {}, deviceRates = {}, plateRates = {};

    for (let i = 1; i < listsRows.length; i++) {
      const r = listsRows[i];
      if (_g(r, 0)) rooms[_g(r, 0)] = { code: _g(r, 0), name: _g(r, 1), floor: _g(r, 2), defaultDb: _g(r, 3) };
      if (_g(r, 5)) {
        presets[_g(r, 5)] = {
          name: _g(r, 5), category: _g(r, 6), defaultAmps: _num(_g(r, 7)),
          socketDevice: _g(r, 8), switchDevice: _g(r, 9),
          sockM: Math.trunc(_num(_g(r, 10))), swM: Math.trunc(_num(_g(r, 11))),
          controlPattern: _g(r, 12), defaultWireMode: _g(r, 13),
          defaultWireSize: _num(_g(r, 14)), defaultWatts: Math.trunc(_num(_g(r, 15))),
          bucket: _g(r, 16),
        };
      }
      if (_g(r, 18)) {
        wireModes[_g(r, 18)] = {
          name: _g(r, 18), needsShared: _g(r, 19) === 'Yes',
          liveMult: _num(_g(r, 20)), swLiveMult: _num(_g(r, 21)),
          neutralMult: _num(_g(r, 22)), earthMult: _num(_g(r, 23)),
          travellerMult: _num(_g(r, 24)), totalCores: Math.trunc(_num(_g(r, 25))),
          countMode: _g(r, 26),
        };
      }
      if (_g(r, 29)) {
        controlActions[_g(r, 29)] = {
          name: _g(r, 29), widthM: Math.trunc(_num(_g(r, 30))), minDepth: Math.trunc(_num(_g(r, 31))),
          needsNeutral: _g(r, 32) === 'Yes', defaultLinkMode: _g(r, 33),
        };
      }
      if (_g(r, 36)) {
        const szKey = _g(r, 36);
        wireRates[szKey] = {
          size: _num(szKey), coilM: _num(_g(r, 37)) || 90.0, coilRate: _num(_g(r, 38)),
          ratePerM: _num(_g(r, 39)), defaultEarth: _num(_g(r, 40)), maxBreakerA: Math.trunc(_num(_g(r, 41))),
        };
      }
      if (_g(r, 45)) {
        supplyClasses[_g(r, 45)] = {
          name: _g(r, 45), token: _g(r, 46), backup: _g(r, 47),
          defaultWire: _num(_g(r, 48)), defaultEarth: _num(_g(r, 49)),
          defaultProt: _g(r, 50), defaultRating: Math.trunc(_num(_g(r, 51))),
        };
      }
      if (_g(r, 54) && _g(r, 54) !== 'Switchgear / DB SKU (Exact Report Key)') {
        const din = _optNum(_g(r, 55));
        if (din !== null && din <= 12) {
          switchgearRates[_g(r, 54)] = {
            name: _g(r, 54), dinMods: Math.trunc(din), earthLeakage: _g(r, 56), unitPrice: _num(_g(r, 57)),
          };
        }
      }
      if (_g(r, 60)) {
        deviceRates[_g(r, 60)] = { name: _g(r, 60), series: _g(r, 61), unitPrice: _num(_g(r, 62)), notes: _g(r, 63) };
      }
      if (_g(r, 65)) {
        plateRates[_g(r, 65)] = {
          sizeLabel: _g(r, 65), platePrice: _num(_g(r, 66)), boxPrice: _num(_g(r, 67)),
          combinedPrice: _num(_g(r, 68)), finish: _g(r, 69), notes: _g(r, 70),
        };
      }
    }

    const equipment = {};
    for (let i = 1; i < equipRows.length; i++) {
      const r = equipRows[i];
      const name = _g(r, 0);
      if (!name) continue;
      equipment[name] = {
        row: i + 1, name, category: _g(r, 1), brand: _g(r, 2),
        watts: Math.trunc(_num(_g(r, 3))), price: _num(_g(r, 4)), notes: _g(r, 5),
      };
    }

    const places = [];
    for (let i = 1; i < placesRows.length; i++) {
      const r = placesRows[i];
      const area = _g(r, 0), suffix = _g(r, 1);
      if (!area && !suffix) continue;
      const autoName = _g(r, 2) || (area === 'ALL' ? suffix : `${area}_${suffix}`);
      places.push({
        row: i + 1, area, suffix, name: autoName, kind: _g(r, 3) || 'Switchboard',
        floorOverride: _g(r, 4), desc: _g(r, 6), heightMm: _optInt(_g(r, 7)),
        plateOverride: _optInt(_g(r, 8)), status: _g(r, 9) || 'Active',
        notes: _g(r, 10), seriesOverride: _g(r, 22),
      });
    }

    const circuits = [];
    for (let i = 1; i < circuitsRows.length; i++) {
      const r = circuitsRows[i];
      const cid = _g(r, 0);
      if (!cid) continue;
      circuits.push({
        row: i + 1, id: cid, way: _g(r, 1), originDb: _g(r, 2), endBoard: _g(r, 3),
        supplyClass: _g(r, 4), phase: _g(r, 5) || 'TBD',
        wireOverride: _optNum(_g(r, 6)), earthOverride: _optNum(_g(r, 7)),
        protOverride: _g(r, 8), ratingOverride: _optInt(_g(r, 9)),
        trunkMode: _g(r, 10) || 'Main Trunk (1-Phase: Live + Neutral + Earth)',
        estTrunkMm: _optInt(_g(r, 11)), parentCircuit: _g(r, 12),
        status: _g(r, 13) || 'Active', notes: _g(r, 14),
        routeGroup: _g(r, 31), realisticOverride: _optInt(_g(r, 32)),
      });
    }

    const trunkHops = [];
    for (let i = 1; i < hopsRows.length; i++) {
      const r = hopsRows[i];
      const cid = _g(r, 0);
      if (!cid) continue;
      trunkHops.push({
        row: i + 1, circuitId: cid, hopNum: _optInt(_g(r, 1)) || 1,
        fromPlace: _g(r, 2), toPlace: _g(r, 3), lengthMm: _optInt(_g(r, 4)) || 0,
        wireOverride: _optNum(_g(r, 5)), earthOverride: _optNum(_g(r, 6)),
        status: _g(r, 7) || 'Active', conduitGroup: _g(r, 8), hopNotes: _g(r, 17),
      });
    }

    const plan = [];
    for (let i = 1; i < planRows.length; i++) {
      const r = planRows[i];
      const board = _g(r, 1), suffix = _g(r, 3);
      if (!board && !suffix) continue;
      const autoPt = _g(r, 4) || calcPointName(board, suffix);
      plan.push({
        row: i + 1, board, slot: _optInt(_g(r, 2)), suffix, pointName: autoPt,
        preset: _g(r, 5), circuitId: _g(r, 6), remoteBox: _g(r, 9),
        equipment: _g(r, 10), qty: _optInt(_g(r, 11)), distMm: _optInt(_g(r, 12)),
        spotLabel: _g(r, 13), status: _g(r, 14) || 'Active',
        wireCountOverride: _g(r, 15), sharedNEFrom: _g(r, 16),
        wireSizeOverride: _optNum(_g(r, 17)), wattsOverride: _optInt(_g(r, 18)),
        notes: _g(r, 19),
        switchSkuOverride: _g(r, 37),
        socketSkuOverride: _g(r, 38),
      });
    }

    const controls = [];
    for (let i = 1; i < controlsRows.length; i++) {
      const r = controlsRows[i];
      const cname = _g(r, 1);
      if (!cname) continue;
      controls.push({
        row: i + 1, name: cname, hostBoard: _g(r, 2), slot: _optInt(_g(r, 3)),
        controlsPoint: _g(r, 4), action: _g(r, 5), replacesMain: _g(r, 6) || 'No',
        ownCircuit: _g(r, 7), sharedDeviceId: _g(r, 8), linkDistMm: _optInt(_g(r, 9)),
        linkMode: _g(r, 10), linkSize: _optNum(_g(r, 11)), status: _g(r, 12) || 'Active',
        notes: _g(r, 13),
        deviceSkuOverride: _g(r, 24),
      });
    }

    const legrandCatalog = parseLegrandCatalog(legrandRows);
    const joinText = rows => (rows || [])
      .map(r => (r || []).map(x => String(x ?? '').trim()).filter(Boolean).join(' | '))
      .filter(Boolean)
      .join('\n');

    let nextChangeLogRow = 2;
    for (let i = 1; i < changelogRows.length; i++) {
      if ((changelogRows[i] || []).some(x => String(x ?? '').trim())) nextChangeLogRow = i + 2;
    }

    const reviewHealth = {};
    if (reviewRows.length >= 6) {
      const headers = reviewRows[4] || [], vals = reviewRows[5] || [];
      headers.forEach((h, i) => { if (String(h || '').trim()) reviewHealth[String(h).trim()] = _g(vals, i); });
    }

    const maxRow = arr => arr.reduce((m, x) => Math.max(m, x.row || 1), 1) + 1;
    return {
      spreadsheetId,
      schemaVersion: Object.keys(legrandCatalog.byCatNo || {}).length ? 'v7.4' : (Object.keys(legrandCatalog.skus).length ? 'v7.3' : 'v7.2'),
      syncedAt: nowIstString(),
      diversityFactor: 0.50,
      sanctionedLimitKw: 22.0,
      conduitRates: { '20mm': 28, '25mm': 42, '32mm': 68, '2x25mm': 84 },
      lists: { rooms, presets, wireModes, controlActions, wireRates, supplyClasses, switchgearRates, deviceRates, plateRates },
      legrandCatalog,
      equipment,
      places,
      circuits,
      trunkHops,
      plan,
      controls,
      aiSkillsText: joinText(skillsRows),
      handoffText: joinText(handoffRows),
      reviewHealth,
      meta: {
        nextPlaceRow: maxRow(places),
        nextCircuitRow: maxRow(circuits),
        nextHopRow: maxRow(trunkHops),
        nextPlanRow: maxRow(plan),
        nextControlRow: maxRow(controls),
        nextChangeLogRow,
      },
    };
  }

  // === DERIVED CALCULATION ENGINE ===
  function resolveDefaultSeries(pl, legrandCatalog) {
    if (NON_MODULAR_KINDS.has(pl.kind)) return '';
    const d = (legrandCatalog && legrandCatalog.defaults) || {};
    const t1 = d.tier1Series || 'Arteor Advance · Matt Titanium';
    const t2 = d.tier2Series || 'Myrius · White';
    const t2Rx = d.tier2AreasRegex || 'UTL|LSH|USH|TER';
    if (pl.kind === 'Remote Socket Box') return t2;
    try {
      if (new RegExp(`^(${t2Rx})$`).test(pl.area || '')) return t2;
    } catch (_) {}
    return t1;
  }

  function resolveActiveSeries(pl, legrandCatalog) {
    if (NON_MODULAR_KINDS.has(pl.kind)) return '';
    const ov = String(pl.seriesOverride || '').trim();
    return ov || resolveDefaultSeries(pl, legrandCatalog);
  }

  function lookupSkuByCat(legrandCatalog, catNo) {
    const cn = String(catNo || '').trim();
    if (!cn || !legrandCatalog) return null;
    const byCat = legrandCatalog.byCatNo || {};
    if (byCat[cn]) return byCat[cn];
    for (const entry of Object.values(legrandCatalog.skus || {})) {
      if (String(entry.catNo || '').trim() === cn) return entry;
    }
    return null;
  }

  function lookupSku(legrandCatalog, series, itemKey, fallbackPrice = 0) {
    if (!itemKey) return [0, '', '', 0];
    const skus = (legrandCatalog && legrandCatalog.skus) || {};
    if (series) {
      let hit = skus[`${series}|${itemKey}`];
      if (!hit && itemKey.startsWith('Moved Switch')) {
        hit = skus[`${series}|Moved Switch (6A/16A/20A)`];
      }
      if (hit) return [Number(hit.netPrice || 0), hit.catNo || '', hit.desc || '', Number(hit.mrp || 0)];
    }
    const fb = Number(fallbackPrice || 0);
    return [fb, '', '', fb];
  }

  function resolvePointCalc(pt, state, placesByName) {
    const lists = state.lists;
    const legrandCatalog = state.legrandCatalog || {};
    const preset = lists.presets[pt.preset || ''] || {};
    const eq = state.equipment[pt.equipment || ''] || null;
    const qty = pt.qty || 1;
    let unitW;
    if (pt.wattsOverride !== null && pt.wattsOverride !== undefined) unitW = pt.wattsOverride;
    else if (eq) unitW = eq.watts;
    else unitW = preset.defaultWatts || 0;
    const totalW = (pt.status === 'Removed' || pt.status === 'Planned') ? 0 : Math.trunc(unitW * qty);

    const rem = String(pt.remoteBox || '').trim();
    const isRemBox = Boolean(rem && placesByName[rem] && placesByName[rem].kind === 'Remote Socket Box');
    const boardIsRem = Boolean(placesByName[pt.board] && placesByName[pt.board].kind === 'Remote Socket Box');
    const baseSockM = preset.sockM || 0;
    const baseSwM = preset.swM || 0;

    const resolvedSockBox = isRemBox ? rem : (baseSockM > 0 ? pt.board : '');
    const resolvedSwBoard = baseSwM > 0 ? pt.board : '';

    const swOv = String(pt.switchSkuOverride || '').trim();
    const skOv = String(pt.socketSkuOverride || '').trim();
    const swSku = swOv ? lookupSkuByCat(legrandCatalog, swOv) : null;
    const skSku = skOv ? lookupSkuByCat(legrandCatalog, skOv) : null;

    const sockM = (resolvedSockBox && skSku && (skSku.mods || 0) > 0) ? Math.trunc(skSku.mods) : baseSockM;
    const swM = (resolvedSwBoard && swSku && (swSku.mods || 0) > 0) ? Math.trunc(swSku.mods) : baseSwM;

    const wireModeName = pt.wireCountOverride || preset.defaultWireMode || 'Local (No external wire)';
    const wm = lists.wireModes[wireModeName] || {};
    const wireSize = (pt.wireSizeOverride !== null && pt.wireSizeOverride !== undefined)
      ? pt.wireSizeOverride : (preset.defaultWireSize || 0);
    const distM = (pt.distMm || 0) / 1000.0;
    const isFirm = wm.countMode === 'Firm' && pt.status !== 'Removed' && pt.status !== 'Planned';

    const liveM = isFirm ? distM * ((wm.liveMult || 0) + (wm.swLiveMult || 0)) : 0;
    const neutM = isFirm ? distM * (wm.neutralMult || 0) : 0;
    const earthM = isFirm ? distM * (wm.earthMult || 0) : 0;
    const travM = isFirm ? distM * (wm.travellerMult || 0) : 0;

    return {
      unitWatts: unitW,
      totalWatts: totalW,
      sockM,
      swM,
      baseSockM,
      baseSwM,
      switchSkuOverride: swOv,
      socketSkuOverride: skOv,
      switchSkuInvalid: Boolean(swOv && !swSku),
      socketSkuInvalid: Boolean(skOv && !skSku),
      socketDevice: preset.socketDevice || '',
      switchDevice: preset.switchDevice || '',
      resolvedSockBox,
      resolvedSwBoard,
      isRemoteBox: isRemBox,
      boardIsRemoteBox: boardIsRem,
      isOnBoardSocket: baseSockM > 0 && !isRemBox && !boardIsRem && (pt.distMm || 0) === 0,
      wireMode: wireModeName,
      wireSize: Number(wireSize || 0),
      liveM,
      neutM,
      earthM,
      totalWireM: liveM + neutM + earthM + travM,
      bucket: preset.bucket || '',
      category: preset.category || '',
    };
  }

  function computeDerived(state, baseline = null) {
    const lists = state.lists;
    const { rooms, wireRates, supplyClasses, wireModes, switchgearRates: swRates, plateRates } = lists;
    const deviceRates = lists.deviceRates || {};
    const legrandCatalog = state.legrandCatalog || {};
    const conduitRates = state.conduitRates || { '20mm': 28, '25mm': 42, '32mm': 68, '2x25mm': 84 };

    const placesByName = {};
    for (const p of state.places) if (p.status !== 'Removed') placesByName[p.name] = p;
    for (const p of state.places) if (!placesByName[p.name]) placesByName[p.name] = p;

    const circuitsById = {};
    for (const c of state.circuits) if (c.status !== 'Removed') circuitsById[c.id] = c;
    for (const c of state.circuits) if (!circuitsById[c.id]) circuitsById[c.id] = c;

    const placeActiveSeries = {}, placeDefaultSeries = {};
    for (const p of state.places) {
      placeActiveSeries[p.name] = resolveActiveSeries(p, legrandCatalog);
      placeDefaultSeries[p.name] = resolveDefaultSeries(p, legrandCatalog);
    }

    // 1. Plan
    const planCalc = {}, ptsByCircuit = {}, ptsByBoard = {}, ptsBySockBox = {};
    for (const pt of state.plan) {
      const c = resolvePointCalc(pt, state, placesByName);
      if (pt.status !== 'Removed' || !planCalc[pt.pointName]) planCalc[pt.pointName] = c;
      if (pt.status === 'Removed') continue;
      (ptsByCircuit[pt.circuitId] ||= []).push(pt);
      (ptsByBoard[pt.board] ||= []).push(pt);
      if (c.resolvedSockBox) (ptsBySockBox[c.resolvedSockBox] ||= []).push(pt);
    }

    // 2. Controls
    const ctrlsByBoard = {}, ctrlsByCircuit = {}, ctrlCalc = {}, ptByName = {};
    const replacedMainPts = new Set();
    for (const p of state.plan) if (p.status !== 'Removed') ptByName[p.pointName] = p;

    for (const ctrl of state.controls) {
      if (ctrl.status === 'Removed') continue;
      if (ctrl.replacesMain === 'Yes' && ctrl.controlsPoint) replacedMainPts.add(ctrl.controlsPoint);
      const act = lists.controlActions[ctrl.action || ''] || {};
      const targetPt = ptByName[ctrl.controlsPoint || ''];
      const effCkt = ctrl.ownCircuit || (targetPt ? targetPt.circuitId : '');
      const linkMode = ctrl.linkMode || act.defaultLinkMode || 'Local (No external wire)';
      const wm = wireModes[linkMode] || {};
      const linkSz = Number(ctrl.linkSize || 1.0);
      const distM = (ctrl.linkDistMm || 0) / 1000.0;
      const totalM = (wm.countMode === 'Firm' && ctrl.status !== 'Planned') ? distM * (wm.totalCores || 0) : 0;
      const devOv = String(ctrl.deviceSkuOverride || '').trim();
      const devSku = devOv ? lookupSkuByCat(legrandCatalog, devOv) : null;
      const baseWM = act.widthM ?? 1;
      const wM = (devSku && (devSku.mods || 0) > 0) ? Math.trunc(devSku.mods) : baseWM;
      ctrlCalc[ctrl.name] = {
        effectiveCircuit: effCkt,
        widthM: wM,
        baseWidthM: baseWM,
        deviceSkuOverride: devOv,
        deviceSkuInvalid: Boolean(devOv && !devSku),
        linkMode,
        linkSize: linkSz,
        totalWireM: totalM,
        sourceBoard: targetPt ? targetPt.board : '',
      };
      (ctrlsByBoard[ctrl.hostBoard] ||= []).push(ctrl);
      if (effCkt) (ctrlsByCircuit[effCkt] ||= []).push(ctrl);
    }

    // 3. Trunk Hops
    const hopsByCircuit = {};
    for (const h of state.trunkHops) {
      if (h.status === 'Removed') continue;
      (hopsByCircuit[h.circuitId] ||= []).push(h);
    }

    // 4. Circuits
    const circuitsDerived = {};
    const wireMetersBySize = { '1': 0, '1.5': 0, '2.5': 0, '4': 0, '6': 0, '10': 0 };
    let switchgearCost = 0, totalDinMods = 0;

    const catSkus = legrandCatalog.skus || {};
    const lookupDx3Price = (prot, rating, fallbackPrice) => {
      let key = null;
      if (prot.startsWith('MCB 1P')) {
        key = rating <= 10
          ? (catSkus['Legrand DX3|10A 1P MCB (C)'] ? 'Legrand DX3|10A 1P MCB (C)' : 'Legrand DX3|10A 1P MCB (B)')
          : (catSkus['Legrand DX3|16A 1P MCB (C)'] ? 'Legrand DX3|16A 1P MCB (C)' : 'Legrand DX3|16A 1P MCB (B)');
      } else if (prot.startsWith('RCBO')) {
        if (rating <= 10) key = catSkus['Legrand DX3|10A RCBO 1P+N (30mA)'] ? 'Legrand DX3|10A RCBO 1P+N (30mA)' : 'Legrand DX3|16A RCBO 1P+N (30mA)';
        else if (rating === 16) key = 'Legrand DX3|16A RCBO 1P+N (30mA)';
        else if (rating === 20) key = 'Legrand DX3|20A RCBO 1P+N (30mA)';
        else key = 'Legrand DX3|32A RCBO 1P+N (30mA)';
      } else if (prot.startsWith('MCB 2P') || prot.startsWith('MCB 4P')) {
        key = 'Legrand DX3|2P/4P Feeder/AC MCB';
      }
      const entry = key ? catSkus[key] : null;
      return (entry && entry.netPrice > 0) ? entry.netPrice : fallbackPrice;
    };

    const DB_SPECS = [
      { db: 'MP',  enclosure: '8W TPN (Placeholder)', outCap: 24, incomerDin: 12, split: false },
      { db: 'INV', enclosure: '8W TPN (8+24M)',       outCap: 24, incomerDin: 12, split: false },
      { db: 'DB1', enclosure: 'Split 12W Mains + 8W Inv', mainsCap: 36, invCap: 24, outCap: 60, incomerDin: 8, split: true },
      { db: 'DB2', enclosure: '12W TPN (8+36M)',      outCap: 36, incomerDin: 8,  split: false },
      { db: 'DB3', enclosure: '8W TPN (8+24M)',       outCap: 24, incomerDin: 8,  split: false },
      { db: 'DB4', enclosure: '12W TPN (8+36M)',      outCap: 36, incomerDin: 8,  split: false },
    ];
    const dbPanelMap = {};
    for (const sp of DB_SPECS) {
      dbPanelMap[sp.db] = {
        ...sp,
        circuits: 0, mainsDin: 0, invDin: 0, outDin: 0, totalDin: sp.incomerDin,
        mcb10: 0, mcb16: 0, rcbo10: 0, rcbo16: 0, rcbo20: 0, rcbo32: 0, feeder4p: 0,
        breakerCost: 0,
      };
    }

    for (const ckt of state.circuits) {
      const cid = ckt.id;
      const isActive = ckt.status !== 'Removed' && ckt.status !== 'Planned';
      const sc = supplyClasses[ckt.supplyClass || ''] || {};
      const activeWire = Number((ckt.wireOverride !== null && ckt.wireOverride !== undefined) ? ckt.wireOverride : (sc.defaultWire ?? 1.5));
      const wr = wireRates[_szKey(activeWire)] || {};
      const activeEarth = Number((ckt.earthOverride !== null && ckt.earthOverride !== undefined) ? ckt.earthOverride : (wr.defaultEarth ?? sc.defaultEarth ?? 1.5));
      const activeProt = ckt.protOverride || sc.defaultProt || 'MCB 1P (C)';
      const activeRating = Math.trunc((ckt.ratingOverride !== null && ckt.ratingOverride !== undefined) ? ckt.ratingOverride : (sc.defaultRating ?? 10));
      const swInfo = swRates[activeProt] || { dinMods: 1, unitPrice: 222 };
      const dinMods = ckt.status === 'Removed' ? 0 : swInfo.dinMods;
      const breakerPrice = lookupDx3Price(activeProt, activeRating, swInfo.unitPrice ?? 222);

      const cPts = (ptsByCircuit[cid] || []).filter(p => p.status !== 'Removed' && p.status !== 'Planned');
      const cCtrls = (ctrlsByCircuit[cid] || []).filter(x => x.status !== 'Removed' && x.status !== 'Planned');
      const connW = cPts.reduce((s, p) => s + (planCalc[p.pointName]?.totalWatts || 0), 0);
      const realW = !isActive ? 0 : ((ckt.realisticOverride !== null && ckt.realisticOverride !== undefined) ? ckt.realisticOverride : connW);

      const cHops = (hopsByCircuit[cid] || []).filter(h => h.status !== 'Removed' && h.status !== 'Planned').sort((a, b) => a.hopNum - b.hopNum);
      const wm = wireModes[ckt.trunkMode || ''] || { liveMult: 1, neutralMult: 1, earthMult: 1, totalCores: 3 };
      const lnMult = (wm.liveMult ?? 1) + (wm.neutralMult ?? 1);
      const peMult = wm.earthMult ?? 1;

      let effTrunkM = 0, trunkLnM = 0, trunkPeM = 0, trunkCost = 0;
      if (isActive) {
        if (cHops.length) {
          effTrunkM = cHops.reduce((s, h) => s + (h.lengthMm || 0) / 1000.0, 0);
          for (const h of cHops) {
            const hm = (h.lengthMm || 0) / 1000.0;
            const hw = Number((h.wireOverride !== null && h.wireOverride !== undefined) ? h.wireOverride : activeWire);
            const he = Number((h.earthOverride !== null && h.earthOverride !== undefined) ? h.earthOverride : (wireRates[_szKey(hw)]?.defaultEarth ?? activeEarth));
            const hLn = hm * lnMult, hPe = hm * peMult;
            trunkLnM += hLn;
            trunkPeM += hPe;
            wireMetersBySize[_szKey(hw)] = (wireMetersBySize[_szKey(hw)] || 0) + hLn;
            wireMetersBySize[_szKey(he)] = (wireMetersBySize[_szKey(he)] || 0) + hPe;
            trunkCost += hLn * (wireRates[_szKey(hw)]?.ratePerM || 0) + hPe * (wireRates[_szKey(he)]?.ratePerM || 0);
          }
        } else {
          effTrunkM = (ckt.estTrunkMm || 0) / 1000.0;
          trunkLnM = effTrunkM * lnMult;
          trunkPeM = effTrunkM * peMult;
          wireMetersBySize[_szKey(activeWire)] = (wireMetersBySize[_szKey(activeWire)] || 0) + trunkLnM;
          wireMetersBySize[_szKey(activeEarth)] = (wireMetersBySize[_szKey(activeEarth)] || 0) + trunkPeM;
          trunkCost = trunkLnM * (wireRates[_szKey(activeWire)]?.ratePerM || 0) + trunkPeM * (wireRates[_szKey(activeEarth)]?.ratePerM || 0);
        }
        totalDinMods += dinMods;
        switchgearCost += breakerPrice;

        const dp = dbPanelMap[ckt.originDb];
        if (dp) {
          dp.circuits += 1;
          dp.outDin += dinMods;
          dp.totalDin = dp.outDin + dp.incomerDin;
          if (String(ckt.supplyClass || '').includes('Inverter')) dp.invDin += dinMods;
          else dp.mainsDin += dinMods;
          if (activeProt.startsWith('MCB 1P')) {
            if (activeRating <= 10) dp.mcb10 += 1;
            else dp.mcb16 += 1;
          } else if (activeProt.startsWith('RCBO')) {
            if (activeRating <= 10) dp.rcbo10 += 1;
            else if (activeRating === 16) dp.rcbo16 += 1;
            else if (activeRating === 20) dp.rcbo20 += 1;
            else dp.rcbo32 += 1;
          } else if (activeProt.startsWith('MCB 2P') || activeProt.startsWith('MCB 4P')) {
            dp.feeder4p += 1;
          }
          dp.breakerCost += breakerPrice;
        }
      }

      const boardsSet = [];
      for (const p of cPts) {
        if (p.board && !boardsSet.includes(p.board)) boardsSet.push(p.board);
        const rsb = planCalc[p.pointName]?.resolvedSockBox;
        if (rsb && !boardsSet.includes(rsb)) boardsSet.push(rsb);
      }
      for (const ct of cCtrls) {
        if (ct.hostBoard && !boardsSet.includes(ct.hostBoard)) boardsSet.push(ct.hostBoard);
      }

      const alerts = [];
      const isFeeder = String(ckt.supplyClass || '').includes('Feeder');
      if (isActive) {
        const maxA = wr.maxBreakerA ?? 999;
        if (activeRating > maxA) alerts.push({ level: 'error', msg: `🔴 DANGER: ${activeRating}A breaker exceeds ${activeWire}mm² limit (${maxA}A)` });
        if (!isFeeder && cPts.length === 0) alerts.push({ level: 'warning', msg: '⚠️ No active points on circuit' });
        if (cHops.length) {
          if (cHops[0].fromPlace !== ckt.originDb) {
            alerts.push({ level: 'warning', msg: `⚠️ Hop #1 starts at ${cHops[0].fromPlace} instead of ${ckt.originDb}` });
          }
          const hopTargets = new Set(cHops.map(h => h.toPlace));
          const missingSbs = [...new Set(cPts.map(p => p.board))].filter(b => placesByName[b]?.kind === 'Switchboard' && !hopTargets.has(b));
          if (missingSbs.length) alerts.push({ level: 'warning', msg: `⚠️ Hop route missing switchboard(s): ${missingSbs.join(', ')}` });
        }
      }

      const wireAreaMm2 = lnMult * (WIRE_INSULATED_AREA[_szKey(activeWire)] || 0) + peMult * (WIRE_INSULATED_AREA[_szKey(activeEarth)] || 0);
      const wireCount = Math.trunc(lnMult + peMult);
      const floor = (ckt.originDb === 'DB1' || ckt.originDb === 'DB2') ? 'Floor 24' : ((ckt.originDb === 'DB3' || ckt.originDb === 'DB4') ? 'Floor 25' : 'Both');

      circuitsDerived[cid] = {
        activeWire, activeEarth, activeProt, activeRating, dinMods,
        supplyBucket: sc.backup || 'Mains', token: sc.token || '', isFeeder, floor,
        pointsCount: cPts.length, connectedW: connW, activeRealisticW: realW,
        activeHops: cHops.length, effectiveTrunkM: roundN(effTrunkM, 2),
        trunkLiveNM: roundN(trunkLnM, 2), trunkEarthM: roundN(trunkPeM, 2),
        trunkCost: Math.round(trunkCost), wireAreaMm2: roundN(wireAreaMm2, 1),
        wireCount, boardsTouched: boardsSet, alerts,
      };
    }

    for (const pt of state.plan) {
      if (pt.status === 'Removed' || pt.status === 'Planned') continue;
      const pc = planCalc[pt.pointName];
      if (pc && pc.totalWireM > 0 && pc.wireSize > 0) {
        const k = _szKey(pc.wireSize);
        wireMetersBySize[k] = (wireMetersBySize[k] || 0) + pc.totalWireM;
      }
    }
    for (const ctrl of state.controls) {
      if (ctrl.status === 'Removed' || ctrl.status === 'Planned') continue;
      const cc = ctrlCalc[ctrl.name];
      if (cc && cc.totalWireM > 0) {
        const k = _szKey(cc.linkSize);
        wireMetersBySize[k] = (wireMetersBySize[k] || 0) + cc.totalWireM;
      }
    }

    // 5. Places + v7.4 Mixed-Series & Custom SKU Pricing
    const placesDerived = {}, platesCount = {}, seriesSummary = {}, customSkuMap = {};
    const skuAlerts = [];
    let platesOnlyCost = 0, giBoxesCost = 0, mechanismsCost = 0, mechanismsCount = 0, customSkuCount = 0;

    const bumpSeries = (sname) => {
      const k = sname || 'Other / 3rd Party';
      return (seriesSummary[k] ||= { series: k, boards: 0, mechanisms: 0, mechanismsCost: 0, platesCost: 0, giCost: 0 });
    };

    const resolveModuleSku = (activeSeries, autoDev, ovCat, fbPrice) => {
      const [autoPrice, autoCat, autoDesc, autoMrp] = lookupSku(legrandCatalog, activeSeries, autoDev, fbPrice);
      const ovClean = String(ovCat || '').trim();
      if (ovClean) {
        const hit = lookupSkuByCat(legrandCatalog, ovClean);
        if (hit) {
          return {
            price: Number(hit.netPrice || 0),
            mrp: Number(hit.mrp || 0),
            catNo: hit.catNo || ovClean,
            desc: hit.desc || '',
            series: hit.series || activeSeries,
            itemKey: hit.itemKey || autoDev,
            mods: Math.trunc(hit.mods || 0),
            isCustom: true,
            crossSeries: Boolean(activeSeries && hit.series && hit.series !== activeSeries),
            autoCatNo: autoCat,
            autoPrice: Math.round(autoPrice),
            autoDesc,
          };
        }
      }
      return {
        price: autoPrice,
        mrp: autoMrp,
        catNo: autoCat,
        desc: autoDesc,
        series: autoCat ? activeSeries : 'Other / 3rd Party',
        itemKey: autoDev,
        mods: 0,
        isCustom: false,
        crossSeries: false,
        autoCatNo: autoCat,
        autoPrice: Math.round(autoPrice),
        autoDesc,
      };
    };

    const recordCustomSku = (skuInfo) => {
      if (!skuInfo.isCustom) return;
      customSkuCount += 1;
      const cn = skuInfo.catNo;
      const rec = (customSkuMap[cn] ||= {
        catNo: cn, series: skuInfo.series, itemKey: skuInfo.itemKey, desc: skuInfo.desc,
        mods: skuInfo.mods, unitMrp: Math.round(skuInfo.mrp), unitNet: Math.round(skuInfo.price),
        qty: 0, totalNet: 0,
      });
      rec.qty += 1;
      rec.totalNet += skuInfo.price;
    };

    for (const pl of state.places) {
      const name = pl.name;
      const roomInfo = rooms[pl.area] || {};
      const floor = pl.floorOverride || roomInfo.floor || 'Floor 24';
      const defaultDb = roomInfo.defaultDb || '';
      const activeSeries = placeActiveSeries[name] || '';
      const defaultSeries = placeDefaultSeries[name] || '';

      if (pl.status === 'Removed') {
        placesDerived[name] = {
          floor, defaultDb, usedM: 0, autoPlateM: 0, recPlateM: 0, spareM: 0,
          circuits: [], phases: [], mixedPhasesWarn: false, supplyMix: 'Archived', invMainsWarn: false,
          activeSeries, defaultSeries, arteor9MWarn: false, modules: [], alerts: [],
          plateOnlyCost: 0, giBoxCost: 0, plateCost: 0, devicesCost: 0, boardTotalCost: 0, plateCatNo: '', giCatNo: '',
        };
        continue;
      }

      const modules = [], cktSet = [];
      let boardDevicesCost = 0;
      const isActivePlace = pl.status === 'Active';

      for (const pt of (ptsByBoard[name] || [])) {
        const pc = planCalc[pt.pointName];
        if (pt.circuitId && !cktSet.includes(pt.circuitId)) cktSet.push(pt.circuitId);
        const cd = circuitsDerived[pt.circuitId] || {};
        const ptActive = pt.status === 'Active' && isActivePlace;

        if (pc.swM > 0 && !replacedMainPts.has(pt.pointName)) {
          const swDev = pc.switchDevice || '6A Switch';
          const fbP = deviceRates[swDev]?.unitPrice || 0;
          const sku = resolveModuleSku(activeSeries, swDev, pt.switchSkuOverride || '', fbP);
          if (pc.switchSkuInvalid && ptActive) {
            skuAlerts.push({ level: 'error', tab: 'Plan', target: pt.pointName, msg: `🔴 Switch SKU '${pt.switchSkuOverride}' not in Legrand_Catalog` });
          }
          if (ptActive && swDev) {
            boardDevicesCost += sku.price;
            mechanismsCost += sku.price;
            mechanismsCount += 1;
            const ss = bumpSeries(sku.series);
            ss.mechanisms += 1;
            ss.mechanismsCost += sku.price;
            recordCustomSku(sku);
          }
          modules.push({
            kind: 'point_switch', groupKey: pt.pointName, pointName: pt.pointName,
            row: pt.row || 99999, slot: pt.slot ?? 999, rawSlot: pt.slot,
            widthM: pc.swM, baseWidthM: pc.baseSwM,
            label: pt.spotLabel || pt.equipment || pt.preset || pt.suffix,
            spotLabel: pt.spotLabel || '', equipment: pt.equipment || '', preset: pt.preset || '',
            device: swDev, catNo: sku.catNo, skuDesc: sku.desc, skuSeries: sku.series,
            isCustomSku: sku.isCustom, crossSeriesSku: sku.crossSeries, skuOverride: pt.switchSkuOverride || '',
            autoCatNo: sku.autoCatNo, autoPrice: sku.autoPrice, unitPrice: Math.round(sku.price),
            circuitId: pt.circuitId, way: circuitsById[pt.circuitId]?.way || '',
            supply: cd.supplyBucket || 'Mains', watts: pc.totalWatts, isRemote: pc.isRemoteBox, remoteBox: pt.remoteBox || '',
          });
        }

        if (pc.sockM > 0 && pc.resolvedSockBox === name) {
          const skDev = pc.socketDevice || '6A Socket';
          const fbP = deviceRates[skDev]?.unitPrice || 0;
          const sku = resolveModuleSku(activeSeries, skDev, pt.socketSkuOverride || '', fbP);
          if (pc.socketSkuInvalid && ptActive) {
            skuAlerts.push({ level: 'error', tab: 'Plan', target: pt.pointName, msg: `🔴 Socket SKU '${pt.socketSkuOverride}' not in Legrand_Catalog` });
          }
          if (ptActive && skDev) {
            boardDevicesCost += sku.price;
            mechanismsCost += sku.price;
            mechanismsCount += 1;
            const ss = bumpSeries(sku.series);
            ss.mechanisms += 1;
            ss.mechanismsCost += sku.price;
            recordCustomSku(sku);
          }
          modules.push({
            kind: 'point_socket', groupKey: pt.pointName, pointName: pt.pointName,
            row: pt.row || 99999, slot: (pt.slot ?? 999) + 0.1, rawSlot: pt.slot,
            widthM: pc.sockM, baseWidthM: pc.baseSockM,
            label: pt.spotLabel || pt.equipment || pt.preset || pt.suffix,
            spotLabel: pt.spotLabel || '', equipment: pt.equipment || '', preset: pt.preset || '',
            device: skDev, catNo: sku.catNo, skuDesc: sku.desc, skuSeries: sku.series,
            isCustomSku: sku.isCustom, crossSeriesSku: sku.crossSeries, skuOverride: pt.socketSkuOverride || '',
            autoCatNo: sku.autoCatNo, autoPrice: sku.autoPrice, unitPrice: Math.round(sku.price),
            circuitId: pt.circuitId, way: circuitsById[pt.circuitId]?.way || '',
            supply: cd.supplyBucket || 'Mains', watts: pc.totalWatts, isRemote: false, remoteBox: '',
          });
        }
      }

      for (const pt of (ptsBySockBox[name] || [])) {
        if (pt.board === name) continue;
        const pc = planCalc[pt.pointName];
        if (pt.circuitId && !cktSet.includes(pt.circuitId)) cktSet.push(pt.circuitId);
        const cd = circuitsDerived[pt.circuitId] || {};
        const skDev = pc.socketDevice || '6A Socket';
        const fbP = deviceRates[skDev]?.unitPrice || 0;
        const sku = resolveModuleSku(activeSeries, skDev, pt.socketSkuOverride || '', fbP);
        if (pc.socketSkuInvalid && pt.status === 'Active' && isActivePlace) {
          skuAlerts.push({ level: 'error', tab: 'Plan', target: pt.pointName, msg: `🔴 Socket SKU '${pt.socketSkuOverride}' not in Legrand_Catalog` });
        }
        if (pt.status === 'Active' && isActivePlace && skDev) {
          boardDevicesCost += sku.price;
          mechanismsCost += sku.price;
          mechanismsCount += 1;
          const ss = bumpSeries(sku.series);
          ss.mechanisms += 1;
          ss.mechanismsCost += sku.price;
          recordCustomSku(sku);
        }
        modules.push({
          kind: 'remote_socket', groupKey: pt.pointName, pointName: pt.pointName,
          row: pt.row || 99999, slot: pt.slot ?? 999, rawSlot: pt.slot,
          widthM: pc.sockM, baseWidthM: pc.baseSockM,
          label: pt.spotLabel || pt.equipment || pt.preset || pt.suffix,
          spotLabel: pt.spotLabel || '', equipment: pt.equipment || '', preset: pt.preset || '',
          device: skDev, catNo: sku.catNo, skuDesc: sku.desc, skuSeries: sku.series,
          isCustomSku: sku.isCustom, crossSeriesSku: sku.crossSeries, skuOverride: pt.socketSkuOverride || '',
          autoCatNo: sku.autoCatNo, autoPrice: sku.autoPrice, unitPrice: Math.round(sku.price),
          circuitId: pt.circuitId, way: circuitsById[pt.circuitId]?.way || '',
          supply: cd.supplyBucket || 'Mains', watts: pc.totalWatts, switchedFrom: pt.board, distMm: pt.distMm || 0,
        });
      }

      for (const ct of (ctrlsByBoard[name] || [])) {
        const cc = ctrlCalc[ct.name];
        if (cc.effectiveCircuit && !cktSet.includes(cc.effectiveCircuit)) cktSet.push(cc.effectiveCircuit);
        const cd = circuitsDerived[cc.effectiveCircuit] || {};
        if (cc.widthM > 0) {
          const actDev = ct.action || '';
          const fbP = deviceRates[actDev]?.unitPrice || 0;
          const sku = resolveModuleSku(activeSeries, actDev, ct.deviceSkuOverride || '', fbP);
          if (cc.deviceSkuInvalid && ct.status === 'Active' && isActivePlace) {
            skuAlerts.push({ level: 'error', tab: 'Controls', target: ct.name, msg: `🔴 Device SKU '${ct.deviceSkuOverride}' not in Legrand_Catalog` });
          }
          if (ct.status === 'Active' && isActivePlace && actDev) {
            boardDevicesCost += sku.price;
            mechanismsCost += sku.price;
            mechanismsCount += 1;
            const ss = bumpSeries(sku.series);
            ss.mechanisms += 1;
            ss.mechanismsCost += sku.price;
            recordCustomSku(sku);
          }
          const targetPtInfo = ptByName[ct.controlsPoint || ''] || {};
          const targetSpot = targetPtInfo.spotLabel || '';
          modules.push({
            kind: 'control', groupKey: `ctrl:${ct.name}`, controlName: ct.name, controlsPoint: ct.controlsPoint || '',
            row: ct.row || 99999, slot: ct.slot ?? 999, rawSlot: ct.slot,
            widthM: cc.widthM, baseWidthM: cc.baseWidthM,
            label: targetSpot || ct.controlsPoint || ct.name,
            spotLabel: targetSpot, equipment: targetPtInfo.equipment || '', preset: ct.action || '',
            device: actDev, catNo: sku.catNo, skuDesc: sku.desc, skuSeries: sku.series,
            isCustomSku: sku.isCustom, crossSeriesSku: sku.crossSeries, skuOverride: ct.deviceSkuOverride || '',
            autoCatNo: sku.autoCatNo, autoPrice: sku.autoPrice, unitPrice: Math.round(sku.price),
            circuitId: cc.effectiveCircuit, way: circuitsById[cc.effectiveCircuit]?.way || '',
            supply: cd.supplyBucket || 'Mains', watts: 0,
          });
        }
      }

      modules.sort((a, b) => (a.slot - b.slot) || (a.row - b.row));
      const usedM = modules.reduce((s, m) => s + m.widthM, 0);
      const autoM = recPlateSize(usedM);
      const recM = pl.plateOverride ? pl.plateOverride : autoM;
      const spareM = recM ? recM - usedM : 0;

      const supplies = new Set(cktSet.map(cid => circuitsDerived[cid]?.supplyBucket || 'Mains'));
      const invMains = supplies.has('Inverter') && supplies.has('Mains');
      const mix = invMains ? '⚠️ Inv + Mains' : (supplies.has('Inverter') ? 'Inverter Only' : (supplies.has('Mains') ? 'Mains Only' : '—'));

      const boardPhases = [...new Set(cktSet.map(cid => circuitsById[cid]?.phase).filter(ph => ph === 'R' || ph === 'Y' || ph === 'B'))].sort();
      const mixedPhases = boardPhases.length > 1;
      const arteor9MWarn = activeSeries.startsWith('Arteor · ') && recM === 9;

      let pOnlyCost = 0, giCost = 0, plateCat = '', giCat = '';
      if (isActivePlace && (pl.kind === 'Switchboard' || pl.kind === 'Remote Socket Box') && recM > 0) {
        const pk = plateLabelKey(recM);
        const prFb = plateRates[pk] || {};
        [pOnlyCost, plateCat] = lookupSku(legrandCatalog, activeSeries, pk, prFb.platePrice || 0);
        [giCost, giCat] = lookupSku(legrandCatalog, 'Universal GI', pk, prFb.boxPrice || 0);
        platesOnlyCost += pOnlyCost;
        giBoxesCost += giCost;
        platesCount[pk] = (platesCount[pk] || 0) + 1;
        const ss = bumpSeries(activeSeries);
        ss.boards += 1;
        ss.platesCost += pOnlyCost;
        ss.giCost += giCost;
      }

      const alerts = [];
      if (pl.plateOverride && usedM > pl.plateOverride) alerts.push({ level: 'error', msg: `🔴 Plate overflow: ${usedM}M > ${pl.plateOverride}M override` });
      if (arteor9MWarn) alerts.push({ level: 'warning', msg: '⚠️ Arteor has no 9M plate — set Override=12 or change Series' });
      if (mixedPhases) alerts.push({ level: 'warning', msg: `⚠️ Mixed Phases (${boardPhases.join('/')} · 415V) in box` });
      if (invMains) alerts.push({ level: 'warning', msg: '⚠️ Inverter + Mains in box — keep Neutrals separate' });

      placesDerived[name] = {
        floor, defaultDb, usedM, autoPlateM: autoM, recPlateM: recM, spareM,
        circuits: cktSet, phases: boardPhases, mixedPhasesWarn: mixedPhases,
        supplyMix: mix, invMainsWarn: invMains, activeSeries, defaultSeries, arteor9MWarn,
        modules, plateCatNo: plateCat, giCatNo: giCat,
        plateOnlyCost: Math.round(pOnlyCost), giBoxCost: Math.round(giCost),
        plateCost: Math.round(pOnlyCost + giCost), devicesCost: Math.round(boardDevicesCost),
        boardTotalCost: Math.round(pOnlyCost + giCost + boardDevicesCost), alerts,
      };
    }

    // 6. Conduit Groups
    const groupNamesSet = new Set();
    for (const h of state.trunkHops) if (h.status === 'Active' && h.conduitGroup) groupNamesSet.add(h.conduitGroup);
    for (const c of state.circuits) if (c.status === 'Active' && c.routeGroup) groupNamesSet.add(c.routeGroup);
    const groupNames = [...groupNamesSet].sort();

    const conduitGroups = [];
    let totalConduitCost = 0, totalConduitM = 0;
    const groupedCids = new Set();

    groupNames.forEach((grp, idx) => {
      const gHops = state.trunkHops.filter(h => h.status === 'Active' && h.conduitGroup === grp);
      const gCidsSet = new Set([
        ...gHops.map(h => h.circuitId),
        ...state.circuits.filter(c => c.status === 'Active' && c.routeGroup === grp).map(c => c.id),
      ]);
      gCidsSet.forEach(id => groupedCids.add(id));
      const gCkts = [...gCidsSet].sort().map(id => circuitsById[id]).filter(Boolean);

      let source, conduitM, peakArea, peakWires;
      if (gHops.length) {
        source = 'Hop-verified';
        const segs = {};
        for (const h of gHops) {
          const key = `${h.fromPlace}→${h.toPlace}`;
          const cd = circuitsDerived[h.circuitId] || {};
          const hw = Number((h.wireOverride !== null && h.wireOverride !== undefined) ? h.wireOverride : (cd.activeWire ?? 1.5));
          const he = Number((h.earthOverride !== null && h.earthOverride !== undefined) ? h.earthOverride : (wireRates[_szKey(hw)]?.defaultEarth ?? cd.activeEarth ?? 1.5));
          const ckt = circuitsById[h.circuitId] || {};
          const wm = wireModes[ckt.trunkMode || ''] || { liveMult: 1, neutralMult: 1, earthMult: 1 };
          const ln = (wm.liveMult ?? 1) + (wm.neutralMult ?? 1), pe = wm.earthMult ?? 1;
          const hArea = ln * (WIRE_INSULATED_AREA[_szKey(hw)] || 0) + pe * (WIRE_INSULATED_AREA[_szKey(he)] || 0);
          const hWires = Math.trunc(ln + pe);
          const s = (segs[key] ||= { lenM: 0, area: 0, wires: 0 });
          s.lenM = Math.max(s.lenM, (h.lengthMm || 0) / 1000.0);
          s.area += hArea;
          s.wires += hWires;
        }
        const vals = Object.values(segs);
        conduitM = vals.reduce((sum, s) => sum + s.lenM, 0);
        peakArea = vals.reduce((mx, s) => Math.max(mx, s.area), 0);
        peakWires = vals.reduce((mx, s) => Math.max(mx, s.wires), 0);
      } else {
        source = 'Circuit-level';
        conduitM = gCkts.reduce((mx, c) => Math.max(mx, circuitsDerived[c.id]?.effectiveTrunkM || 0), 0);
        peakArea = gCkts.reduce((sum, c) => sum + (circuitsDerived[c.id]?.wireAreaMm2 || 0), 0);
        peakWires = gCkts.reduce((sum, c) => sum + (circuitsDerived[c.id]?.wireCount || 0), 0);
      }

      const tier = PIPE_TIERS.find(t => peakArea <= t[0]) || PIPE_TIERS[PIPE_TIERS.length - 1];
      const fillPct = tier[1] ? (peakArea / tier[1]) * 100.0 : 0;
      const pipeCost = conduitM * (conduitRates[tier[3]] ?? 28);
      totalConduitCost += pipeCost;
      totalConduitM += conduitM;

      const supplies = new Set(gCkts.map(c => circuitsDerived[c.id]?.supplyBucket || 'Mains'));
      const supNote = (supplies.has('Inverter') && supplies.has('Mains'))
        ? '⚠️ Inv + Mains in pipe (ferrule)' : (supplies.has('Inverter') ? 'Inverter Only' : 'Mains Only');

      conduitGroups.push({
        pipeTag: `P${String(idx + 1).padStart(2, '0')}`,
        name: grp, source,
        circuits: gCkts.map(c => c.way), circuitIds: gCkts.map(c => c.id),
        conduitM: roundN(conduitM, 2), peakWires, peakAreaMm2: roundN(peakArea, 1),
        recPipe: tier[2], fillPct: roundN(fillPct, 1), pipeCost: Math.round(pipeCost), supplyNote: supNote,
      });
    });

    const unassignedByKey = {};
    for (const c of state.circuits) {
      if (c.status !== 'Active' || groupedCids.has(c.id)) continue;
      if (circuitsDerived[c.id]?.isFeeder) continue;
      const uk = `${c.originDb} · ${c.endBoard}`;
      (unassignedByKey[uk] ||= []).push(c);
    }
    let unassignedConduitM = 0, unassignedConduitCost = 0;
    for (const uCkts of Object.values(unassignedByKey)) {
      const cm = uCkts.reduce((mx, c) => Math.max(mx, circuitsDerived[c.id]?.effectiveTrunkM || 0), 0);
      const pa = uCkts.reduce((sum, c) => sum + (circuitsDerived[c.id]?.wireAreaMm2 || 0), 0);
      const tier = PIPE_TIERS.find(t => pa <= t[0]) || PIPE_TIERS[PIPE_TIERS.length - 1];
      unassignedConduitM += cm;
      unassignedConduitCost += cm * (conduitRates[tier[3]] ?? 28);
    }

    // 7. Phases & Inverter
    const div = Number(state.diversityFactor ?? 0.50);
    const sanctionKw = Number(state.sanctionedLimitKw ?? 22.0);
    const phases = {};
    for (const ph of ['R', 'Y', 'B', '3-Phase', 'TBD']) {
      phases[ph] = { phase: ph, circuits: 0, points: 0, connW: 0, realW: 0, invConnW: 0, invRealW: 0 };
    }
    const invBuckets = { IL: { ckts: 0, connW: 0, realW: 0 }, IP: { ckts: 0, connW: 0, realW: 0 }, IPP: { ckts: 0, connW: 0, realW: 0 } };

    for (const ckt of state.circuits) {
      if (ckt.status === 'Removed' || ckt.status === 'Planned') continue;
      const cd = circuitsDerived[ckt.id];
      const ph = phases[ckt.phase] ? ckt.phase : 'TBD';
      const p = phases[ph];
      p.circuits += 1;
      p.points += cd.pointsCount;
      p.connW += cd.connectedW;
      p.realW += cd.activeRealisticW;
      if (cd.supplyBucket === 'Inverter' && !cd.isFeeder) {
        p.invConnW += cd.connectedW;
        p.invRealW += cd.activeRealisticW;
        if (invBuckets[cd.token]) {
          invBuckets[cd.token].ckts += 1;
          invBuckets[cd.token].connW += cd.connectedW;
          invBuckets[cd.token].realW += cd.activeRealisticW;
        }
      }
    }

    for (const p of Object.values(phases)) {
      p.connKw = roundN(p.connW / 1000, 2);
      p.realKw = roundN(p.realW / 1000, 2);
      p.demandKw = roundN((p.realW * div) / 1000, 2);
      p.estAmps = roundN((p.realW * div) / 230, 1);
      p.invRealKw = roundN(p.invRealW / 1000, 2);
      p.invDemandKw = roundN((p.invRealW * div) / 1000, 2);
      p.invAmps = roundN((p.invRealW * div) / 230, 1);
      p.mainsAmps = roundN(Math.max(0, p.estAmps - p.invAmps), 1);
    }

    const totConnW = Object.values(phases).reduce((s, p) => s + p.connW, 0);
    const totRealW = Object.values(phases).reduce((s, p) => s + p.realW, 0);
    const totInvConnW = Object.values(phases).reduce((s, p) => s + p.invConnW, 0);
    const totInvRealW = Object.values(phases).reduce((s, p) => s + p.invRealW, 0);

    const rybAmps = ['R', 'Y', 'B'].map(k => phases[k].estAmps);
    const maxRyb = Math.max(...rybAmps), minRyb = Math.min(...rybAmps);
    const imbalancePct = maxRyb > 0 ? roundN(((maxRyb - minRyb) / maxRyb) * 100, 1) : 0;

    // 8. BoQ
    let wireCostTotal = 0;
    const wireBoq = ['1', '1.5', '2.5', '4', '6', '10'].map(sz => {
      const m = roundN(wireMetersBySize[sz] || 0, 1);
      const rate = wireRates[sz]?.ratePerM || 0;
      const cost = Math.round(m * rate);
      wireCostTotal += cost;
      return { size: sz, meters: m, coils: m > 0 ? Math.ceil(m / 90.0) : 0, ratePerM: roundN(rate, 2), cost };
    });

    const seriesBreakdown = Object.values(seriesSummary)
      .sort((a, b) => (b.mechanismsCost + b.platesCost) - (a.mechanismsCost + a.platesCost))
      .map(s => ({
        series: s.series, boards: s.boards, mechanisms: s.mechanisms,
        mechanismsCost: Math.round(s.mechanismsCost), platesCost: Math.round(s.platesCost),
        giCost: Math.round(s.giCost), totalCost: Math.round(s.mechanismsCost + s.platesCost + s.giCost),
      }));

    const platesCombined = Math.round(platesOnlyCost + giBoxesCost);
    const customSkuBreakdown = Object.values(customSkuMap)
      .sort((a, b) => b.totalNet - a.totalNet)
      .map(v => ({ ...v, totalNet: Math.round(v.totalNet) }));

    const dbPanels = DB_SPECS.map(sp => {
      const p = dbPanelMap[sp.db];
      const overflow = p.split ? (p.mainsDin > p.mainsCap || p.invDin > p.invCap) : (p.outDin > p.outCap);
      const fitText = p.split
        ? (overflow
          ? `🔴 OVERFLOW (Mains ${p.mainsDin}/${p.mainsCap}M · Inv ${p.invDin}/${p.invCap}M)`
          : `✓ Mains ${p.mainsDin}/${p.mainsCap}M · Inv ${p.invDin}/${p.invCap}M`)
        : (overflow
          ? `🔴 ${p.outDin}/${p.outCap}M OVERFLOW`
          : `✓ ${p.outDin}/${p.outCap}M (${p.outCap - p.outDin}M spare)`);
      return { ...p, breakerCost: Math.round(p.breakerCost), overflow, fitText };
    });

    const boq = {
      wire: wireBoq,
      wireCost: Math.round(wireCostTotal),
      switchgearDinMods: totalDinMods,
      switchgearCost: Math.round(switchgearCost),
      dbPanels,
      mechanismsCount,
      mechanismsCost: Math.round(mechanismsCost),
      customSkuCount,
      customSkuBreakdown,
      platesCount,
      platesOnlyCost: Math.round(platesOnlyCost),
      giBoxesCost: Math.round(giBoxesCost),
      platesCost: platesCombined,
      conduitMeters: roundN(totalConduitM, 1),
      conduitCost: Math.round(totalConduitCost),
      unassignedConduitRoutes: Object.keys(unassignedByKey).length,
      unassignedConduitMeters: roundN(unassignedConduitM, 1),
      unassignedConduitCost: Math.round(unassignedConduitCost),
      seriesBreakdown,
      grandTotalCost: Math.round(wireCostTotal + switchgearCost + mechanismsCost + platesCombined + totalConduitCost),
    };

    const allAlerts = [...skuAlerts];
    for (const dp of dbPanels) {
      if (dp.overflow) {
        allAlerts.push({ level: 'error', tab: 'Circuits', target: dp.db, msg: `🔴 ${dp.db} enclosure overflow: ${dp.fitText}` });
      }
    }
    for (const [cid, cd] of Object.entries(circuitsDerived)) {
      for (const a of cd.alerts) allAlerts.push({ ...a, tab: 'Circuits', target: cid });
    }
    for (const [pn, pd] of Object.entries(placesDerived)) {
      for (const a of pd.alerts) allAlerts.push({ ...a, tab: 'Places', target: pn });
    }

    let delta = null;
    if (baseline) {
      const bc = computeDerived(baseline, null);
      delta = {
        wireCost: boq.wireCost - bc.boq.wireCost,
        switchgearCost: boq.switchgearCost - bc.boq.switchgearCost,
        mechanismsCost: boq.mechanismsCost - bc.boq.mechanismsCost,
        platesCost: boq.platesCost - bc.boq.platesCost,
        conduitCost: boq.conduitCost - bc.boq.conduitCost,
        grandTotalCost: boq.grandTotalCost - bc.boq.grandTotalCost,
        realisticW: totRealW - bc.totals.realisticW,
        invRealisticW: totInvRealW - bc.totals.invRealisticW,
      };
    }

    return {
      planCalc, ctrlCalc, circuitsDerived, placesDerived, conduitGroups,
      phases, phaseImbalancePct: imbalancePct, invBuckets, boq, delta,
      totals: {
        activeBoards: state.places.filter(p => p.status === 'Active' && (p.kind === 'Switchboard' || p.kind === 'Remote Socket Box')).length,
        activeCircuits: state.circuits.filter(c => c.status !== 'Removed' && !circuitsDerived[c.id]?.isFeeder).length,
        activePoints: state.plan.filter(p => p.status !== 'Removed' && p.status !== 'Planned').length,
        mixedPhaseBoards: Object.values(placesDerived).filter(pd => pd.mixedPhasesWarn).length,
        connectedW: totConnW, connectedKw: roundN(totConnW / 1000, 2),
        realisticW: totRealW, realisticKw: roundN(totRealW / 1000, 2),
        demandKw: roundN((totRealW * div) / 1000, 2), sanctionedLimitKw: sanctionKw,
        invConnectedKw: roundN(totInvConnW / 1000, 2),
        invRealisticW: totInvRealW, invRealisticKw: roundN(totInvRealW / 1000, 2),
        invDemandKw: roundN((totInvRealW * div) / 1000, 2),
        invKva: roundN(((totInvRealW * div) / 1000) / 0.8, 2),
        errors: allAlerts.filter(a => a.level === 'error').length,
        warnings: allAlerts.filter(a => a.level === 'warning').length,
      },
      alerts: allAlerts,
    };
  }

  // === DATA-ONLY DIFF & REVERT (Exact AI_Skills v7.3 Contract + Concurrency Ops) ===
  function _cellVal(v) { return (v === null || v === undefined) ? '' : v; }
  function _eq(a, b) {
    const sa = (a === null || a === undefined) ? '' : String(a).trim();
    const sb = (b === null || b === undefined) ? '' : String(b).trim();
    if (sa === sb) return true;
    const na = Number(sa), nb = Number(sb);
    return sa !== '' && sb !== '' && Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 1e-6;
  }

  function computeSheetDiff(baseline, draft) {
    const changes = [];
    const updates = [];   // Cell-level updates with expectedBefore for conflict detection!
    const appends = [];   // Row appends where GAS dynamically resolves live first blank row!
    let totalOps = 0;

    for (const [tab, stateKey, idField, writableCols, nextMetaKey, defaultNext] of TABLE_SCHEMAS) {
      const baseRows = baseline[stateKey] || [];
      const draftRows = draft[stateKey] || [];
      const baseByRow = {};
      for (const r of baseRows) if (r.row) baseByRow[r.row] = r;
      let curNext = (baseline.meta && baseline.meta[nextMetaKey]) || defaultNext;

      draftRows.forEach((dr, draftIdx) => {
        const rnum = dr.row;
        const targetId = String(dr[idField] || dr.id || `Row ${rnum || 'NEW'}`);
        if (!rnum || !baseByRow[rnum]) {
          const assignRow = curNext++;
          const cols = [];
          const summaryParts = [];
          for (const [col, field] of writableCols) {
            const val = _cellVal(dr[field]);
            if (val !== '') {
              cols.push([col, val]);
              summaryParts.push(`${col}=${val}`);
              totalOps++;
            }
          }
          appends.push({ tab, targetId, cols });
          changes.push({
            tab, stateKey, row: assignRow, draftIdx, action: 'Append', targetId,
            fieldKey: '__new_row__', field: 'New Row', before: '—',
            after: summaryParts.slice(0, 6).join(', ') + (summaryParts.length > 6 ? ' …' : ''),
          });
        } else {
          const br = baseByRow[rnum];
          for (const [col, field] of writableCols) {
            const bv = br[field], dv = dr[field];
            if (!_eq(bv, dv)) {
              const action = (field === 'status' && String(dv) === 'Removed') ? 'Archive' : 'Update';
              updates.push({
                tab, row: rnum, col, targetId, field,
                expectedBefore: _cellVal(bv),
                value: _cellVal(dv),
              });
              totalOps++;
              changes.push({
                tab, stateKey, row: rnum, draftIdx, action, targetId,
                fieldKey: field, field: `${field} (${col}${rnum})`,
                before: bv === null || bv === undefined ? '' : String(bv),
                after: dv === null || dv === undefined ? '' : String(dv),
              });
            }
          }
        }
      });
    }

    const tabsTouched = [...new Set(changes.map(c => c.tab))].sort();
    return { totalChanges: changes.length, totalOps, tabsTouched, changes, updates, appends };
  }

  function revertSingleChange(baseline, draft, changeSpec) {
    const { stateKey, fieldKey, action, row, draftIdx } = changeSpec || {};
    if (!['places', 'circuits', 'trunkHops', 'plan', 'controls'].includes(stateKey)) {
      throw new Error(`Unknown table '${stateKey}' for revert.`);
    }
    const draftRows = draft[stateKey] || [];
    const baseRows = baseline[stateKey] || [];

    if (action === 'Append' || fieldKey === '__new_row__') {
      const idx = Number(draftIdx);
      if (!Number.isInteger(idx) || idx < 0 || idx >= draftRows.length) throw new Error('Appended draft row out of range.');
      if (draftRows[idx].row) throw new Error('Cannot delete a baseline row.');
      const [removed] = draftRows.splice(idx, 1);
      return { reverted: 'removed_append', tab: stateKey, item: removed.name || removed.way || removed.pointName || removed.circuitId };
    }

    const baseRow = baseRows.find(r => r.row === row);
    const draftRow = draftRows.find(r => r.row === row);
    if (!baseRow || !draftRow) throw new Error(`Row ${row} not found in ${stateKey}.`);
    draftRow[fieldKey] = deepClone(baseRow[fieldKey]);
    if (stateKey === 'places' && (fieldKey === 'area' || fieldKey === 'suffix')) {
      draftRow.name = (draftRow.area === baseRow.area && draftRow.suffix === baseRow.suffix)
        ? baseRow.name : (draftRow.area === 'ALL' ? draftRow.suffix : `${draftRow.area}_${draftRow.suffix}`);
    } else if (stateKey === 'plan' && (fieldKey === 'board' || fieldKey === 'suffix')) {
      draftRow.pointName = calcPointName(draftRow.board || '', draftRow.suffix || '');
    }
    return { reverted: `${stateKey}!R${row}.${fieldKey}` };
  }

  // === STRUCTURAL MUTATORS ===
  function _findCircuit(state, key) {
    const k = String(key || '').trim().toLowerCase();
    if (!k) return null;
    for (const c of state.circuits) {
      if (c.status !== 'Removed' && ((c.way && c.way.toLowerCase() === k) || c.id.toLowerCase() === k)) return c;
    }
    for (const c of state.circuits) {
      if ((c.way && c.way.toLowerCase() === k) || c.id.toLowerCase() === k) return c;
    }
    return null;
  }

  function _nextDbWay(state, db) {
    const pat = new RegExp(`^${db.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`, 'i');
    let maxN = 0;
    for (const c of state.circuits) {
      const m = pat.exec(c.way || '');
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }
    return `${db}-${String(maxN + 1).padStart(2, '0')}`;
  }

  function _cleanCid(text) { return String(text || '').replace(/,/g, ' &').trim(); }

  function _cascadePointRename(state, oldName, newName) {
    if (!oldName || oldName === newName) return;
    for (const ct of state.controls) if (ct.controlsPoint === oldName) ct.controlsPoint = newName;
    for (const p of state.plan) if (p.sharedNEFrom === oldName) p.sharedNEFrom = newName;
  }

  function mutCreateCircuit(state, originDb, endBoard, supplyClass, label, routeGroup = '', estTrunkM = 5.0, phase = 'TBD', addHop = true, hopFrom = null, opts = {}) {
    const sc = state.lists.supplyClasses[supplyClass];
    if (!sc) throw new Error(`Unknown supply class '${supplyClass}'.`);
    const way = _nextDbWay(state, originDb);
    const token = sc.token;
    let cid = _cleanCid(`${originDb} → ${endBoard} (${token}) · ${label}`);
    if (state.circuits.some(c => c.id.toLowerCase() === cid.toLowerCase())) {
      cid = _cleanCid(`${originDb} → ${endBoard} (${token}${way.split('-').pop()}) · ${label}`);
    }
    const grp = String(routeGroup || '').trim() || `${originDb} · ${endBoard}`;
    const estMm = Math.round(Math.max(0, Number(estTrunkM) || 0) * 1000);
    const newCkt = {
      row: null, id: cid, way, originDb, endBoard, supplyClass, phase: phase || 'TBD',
      wireOverride: opts.wireOverride ?? null,
      earthOverride: opts.earthOverride ?? null,
      protOverride: opts.protOverride || '',
      ratingOverride: opts.ratingOverride ?? null,
      trunkMode: 'Main Trunk (1-Phase: Live + Neutral + Earth)', estTrunkMm: estMm,
      parentCircuit: '', status: 'Active',
      notes: String(opts.notes || '').trim() || `Created in KT7 Studio (${way})`,
      routeGroup: grp,
      realisticOverride: opts.realisticOverride ?? null,
    };
    state.circuits.push(newCkt);
    if (addHop) {
      const src = hopFrom || originDb;
      state.trunkHops.push({
        row: null, circuitId: cid, hopNum: 1, fromPlace: src, toPlace: endBoard,
        lengthMm: estMm, wireOverride: null, earthOverride: null, status: 'Active',
        conduitGroup: grp, hopNotes: `${src} to ${endBoard}`,
      });
    }
    return newCkt;
  }

  function mutRenameCircuit(state, oldKey, newId) {
    const ckt = _findCircuit(state, oldKey);
    if (!ckt) throw new Error(`Circuit '${oldKey}' not found.`);
    const cleaned = String(newId || '').trim();
    if (!cleaned) throw new Error('New Circuit Name ID cannot be blank.');
    if (cleaned.includes(',')) throw new Error("Commas are forbidden in Circuit Name IDs (Places!R splits by ', '). Use '&' or '/' instead.");
    const oldId = ckt.id;
    if (cleaned === oldId) return { way: ckt.way, oldId, newId: cleaned, cascaded: { plan: 0, trunkHops: 0, controls: 0, parentCircuits: 0 } };
    if (state.circuits.some(c => c !== ckt && c.id.toLowerCase() === cleaned.toLowerCase())) {
      throw new Error(`A circuit named '${cleaned}' already exists.`);
    }
    ckt.id = cleaned;
    let plan = 0, trunkHops = 0, controls = 0, parentCircuits = 0;
    for (const pt of state.plan) if (pt.circuitId === oldId) { pt.circuitId = cleaned; plan++; }
    for (const h of state.trunkHops) if (h.circuitId === oldId) { h.circuitId = cleaned; trunkHops++; }
    for (const ct of state.controls) if (ct.ownCircuit === oldId) { ct.ownCircuit = cleaned; controls++; }
    for (const other of state.circuits) if (other.parentCircuit === oldId) { other.parentCircuit = cleaned; parentCircuits++; }
    return { way: ckt.way, oldId, newId: cleaned, cascaded: { plan, trunkHops, controls, parentCircuits } };
  }

  function mutUpdateCircuit(state, key, patch) {
    const ckt = _findCircuit(state, key);
    if (!ckt) throw new Error(`Circuit '${key}' not found.`);
    if (patch.status === 'Removed' && ckt.status !== 'Removed') {
      const actPts = state.plan.filter(p => p.status !== 'Removed' && p.circuitId === ckt.id).map(p => p.pointName);
      if (actPts.length) throw new Error(`Cannot archive '${ckt.way}': ${actPts.length} active point(s) still assigned (${actPts.slice(0, 4).join(', ')}).`);
      for (const h of state.trunkHops) if (h.status !== 'Removed' && h.circuitId === ckt.id) h.status = 'Removed';
    }
    if (patch.newId && String(patch.newId).trim() !== ckt.id) {
      mutRenameCircuit(state, ckt.id, patch.newId);
    }
    const allowed = new Set(['supplyClass', 'phase', 'wireOverride', 'earthOverride', 'protOverride', 'ratingOverride', 'estTrunkMm', 'status', 'notes', 'routeGroup', 'realisticOverride', 'endBoard']);
    const oldGroup = ckt.routeGroup || '';
    for (const [k, v] of Object.entries(patch)) if (allowed.has(k)) ckt[k] = v;
    if ('routeGroup' in patch && patch.routeGroup !== oldGroup) {
      for (const h of state.trunkHops) if (h.circuitId === ckt.id && h.status !== 'Removed') h.conduitGroup = patch.routeGroup;
    }
    return ckt;
  }

  function mutAddBoard(state, area, suffix, kind = 'Switchboard', desc = '', heightMm = 1200, plateOverride = null, notes = '', seriesOverride = '') {
    const a = String(area || '').trim().toUpperCase();
    const s = String(suffix || '').trim().replace(/\s+/g, '_');
    if (!a || !s) throw new Error('Area and board suffix are required.');
    const name = a === 'ALL' ? s : `${a}_${s}`;
    if (state.places.some(p => p.name.toLowerCase() === name.toLowerCase() && p.status !== 'Removed')) {
      throw new Error(`Board/Box '${name}' already exists.`);
    }
    const pl = {
      row: null, area: a, suffix: s, name, kind, floorOverride: '',
      desc: desc || `${a} ${s}`, heightMm: heightMm ?? null, plateOverride: plateOverride ?? null,
      status: 'Active', notes: notes || '', seriesOverride: String(seriesOverride || '').trim(),
    };
    state.places.push(pl);
    return pl;
  }

  function mutUpdateBoard(state, boardName, patch) {
    const bn = String(boardName || '').toLowerCase();
    const pl = state.places.find(p => p.name.toLowerCase() === bn && p.status !== 'Removed') || state.places.find(p => p.name.toLowerCase() === bn);
    if (!pl) throw new Error(`Board '${boardName}' not found.`);
    const oldName = pl.name;
    let newSuffix = null;
    if ('suffix' in patch && patch.suffix !== null && patch.suffix !== undefined) {
      const cleanSuf = String(patch.suffix).trim().replace(/\s+/g, '_');
      if (!cleanSuf) throw new Error('Board suffix cannot be blank.');
      const candidate = pl.area === 'ALL' ? cleanSuf : `${pl.area}_${cleanSuf}`;
      if (candidate.toLowerCase() !== oldName.toLowerCase() && state.places.some(x => x !== pl && x.name.toLowerCase() === candidate.toLowerCase() && x.status !== 'Removed')) {
        throw new Error(`Board '${candidate}' already exists.`);
      }
      newSuffix = cleanSuf;
    }
    for (const k of ['desc', 'heightMm', 'plateOverride', 'kind', 'status', 'notes', 'seriesOverride']) {
      if (k in patch) pl[k] = k === 'seriesOverride' ? String(patch[k] || '').trim() : patch[k];
    }
    if (newSuffix !== null) {
      pl.suffix = newSuffix;
      const newName = pl.area === 'ALL' ? newSuffix : `${pl.area}_${newSuffix}`;
      if (newName !== oldName) {
        pl.name = newName;
        for (const pt of state.plan) {
          if (pt.board === oldName) {
            const oldPn = pt.pointName;
            pt.board = newName;
            if (!String(pt.suffix || '').includes('_')) {
              pt.pointName = calcPointName(newName, pt.suffix);
              _cascadePointRename(state, oldPn, pt.pointName);
            }
          }
          if (pt.remoteBox === oldName) pt.remoteBox = newName;
        }
        for (const h of state.trunkHops) {
          if (h.fromPlace === oldName) h.fromPlace = newName;
          if (h.toPlace === oldName) h.toPlace = newName;
        }
        for (const c of state.circuits) if (c.endBoard === oldName) c.endBoard = newName;
        for (const ct of state.controls) if (ct.hostBoard === oldName) ct.hostBoard = newName;
      }
    }
    return pl;
  }

  function mutRemoveBoard(state, boardName) {
    const pl = state.places.find(p => p.name.toLowerCase() === String(boardName || '').toLowerCase() && p.status !== 'Removed');
    if (!pl) throw new Error(`Active board '${boardName}' not found.`);
    const bn = pl.name;
    const activePts = state.plan.filter(p => p.status !== 'Removed' && (p.board === bn || p.remoteBox === bn)).map(p => p.pointName);
    if (activePts.length) throw new Error(`Cannot archive '${bn}': still hosts ${activePts.length} active point(s): ${activePts.slice(0, 5).join(', ')}.`);
    const activeCtrls = state.controls.filter(c => c.status !== 'Removed' && c.hostBoard === bn).map(c => c.name);
    if (activeCtrls.length) throw new Error(`Cannot archive '${bn}': still hosts ${activeCtrls.length} active control(s): ${activeCtrls.slice(0, 4).join(', ')}.`);
    const activeHops = state.trunkHops.filter(h => h.status !== 'Removed' && (h.fromPlace === bn || h.toPlace === bn));
    if (activeHops.length) throw new Error(`Cannot archive '${bn}': referenced by ${activeHops.length} active Trunk_Hops segment(s).`);
    const activeCkts = state.circuits.filter(c => c.status !== 'Removed' && c.endBoard === bn).map(c => c.way);
    if (activeCkts.length) throw new Error(`Cannot archive '${bn}': listed as End Board for circuit(s) ${activeCkts.slice(0, 4).join(', ')}.`);
    pl.status = 'Removed';
    return pl;
  }

  function mutAddPoint(state, board, suffix, preset, circuitKey, equipment = '', qty = null, distM = null, remoteBox = '', spotLabel = '', slot = null, notes = '', switchSkuOverride = '', socketSkuOverride = '') {
    const pl = state.places.find(p => p.name.toLowerCase() === String(board || '').toLowerCase() && p.status !== 'Removed');
    if (!pl) throw new Error(`Board '${board}' not found.`);
    const ckt = _findCircuit(state, circuitKey);
    if (!ckt) throw new Error(`Circuit '${circuitKey}' not found.`);
    if (!state.lists.presets[preset]) throw new Error(`Unknown preset '${preset}'.`);
    const cleanSuf = String(suffix || '').trim().replace(/\s+/g, '_');
    if (!cleanSuf) throw new Error('Point suffix cannot be blank.');
    const ptName = calcPointName(pl.name, cleanSuf);
    if (state.plan.some(p => p.pointName.toLowerCase() === ptName.toLowerCase() && p.status !== 'Removed')) {
      throw new Error(`Active point '${ptName}' already exists.`);
    }
    const swOv = String(switchSkuOverride || '').trim();
    const skOv = String(socketSkuOverride || '').trim();
    if (swOv && !lookupSkuByCat(state.legrandCatalog, swOv)) throw new Error(`Switch SKU '${swOv}' not found in Legrand_Catalog.`);
    if (skOv && !lookupSkuByCat(state.legrandCatalog, skOv)) throw new Error(`Socket SKU '${skOv}' not found in Legrand_Catalog.`);
    const distMm = (distM === null || distM === undefined || distM === '') ? null : (Number(distM) > 0 ? Math.round(Number(distM) * 1000) : null);
    const pt = {
      row: null, board: pl.name, slot: (slot !== null && slot !== undefined && String(slot).trim() !== '') ? Math.trunc(Number(slot)) : null,
      suffix: cleanSuf, pointName: ptName, preset, circuitId: ckt.id, remoteBox: remoteBox || '',
      equipment: equipment || '', qty: (qty && Number(qty) > 1) ? Math.trunc(Number(qty)) : null,
      distMm, spotLabel: spotLabel || equipment || preset, status: 'Active',
      wireCountOverride: '', sharedNEFrom: '', wireSizeOverride: null, wattsOverride: null, notes: notes || '',
      switchSkuOverride: swOv, socketSkuOverride: skOv,
    };
    state.plan.push(pt);
    return pt;
  }

  function _syncFeedNote(notes, feedFrom, distM = null, isChain = false) {
    let txt = String(notes || '').trim();
    if (feedFrom === null || feedFrom === undefined) {
      if (distM !== null && distM !== undefined && txt) {
        const dStr = String(roundN(distM, 2));
        txt = txt.replace(/(Daisy-chained\s+\+)[0-9.]+(\s*m\s+from\s+)/i, `$1${dStr}$2`);
        txt = txt.replace(/(Direct\s+drop\s+)[0-9.]+(\s*m\s+from\s+)/i, `$1${dStr}$2`);
      }
      return txt;
    }
    if (!feedFrom) return txt;
    const dStr = (distM !== null && distM !== undefined) ? String(roundN(distM, 2)) : '';
    const clause = isChain
      ? `Daisy-chained ${dStr ? `+${dStr}m ` : ''}from ${feedFrom}`
      : `Direct drop ${dStr ? `${dStr}m ` : ''}from ${feedFrom}`;
    const pat = /(?:Daisy-chained\s+(?:\+[0-9.]+\s*m\s+)?from\s+[A-Za-z0-9_]+|Direct\s+drop\s+(?:[0-9.]+\s*m\s+)?from\s+[A-Za-z0-9_]+)/i;
    if (pat.test(txt)) return txt.replace(pat, clause);
    return txt ? `${txt} · ${clause}` : clause;
  }

  function mutUpdatePoint(state, pointName, patch) {
    const pn = String(pointName || '').toLowerCase();
    const pt = state.plan.find(p => p.pointName.toLowerCase() === pn && p.status !== 'Removed') || state.plan.find(p => p.pointName.toLowerCase() === pn);
    if (!pt) throw new Error(`Point '${pointName}' not found.`);
    const oldPn = pt.pointName;
    if ('circuitKey' in patch) {
      const ckt = _findCircuit(state, patch.circuitKey);
      if (!ckt) throw new Error(`Circuit '${patch.circuitKey}' not found.`);
      pt.circuitId = ckt.id;
    }
    if ('distM' in patch) {
      const v = patch.distM;
      pt.distMm = (v === null || v === undefined || String(v).trim() === '') ? null : Math.round(Math.max(0, Number(v)) * 1000);
    }
    for (const k of ['board', 'slot', 'suffix', 'preset', 'circuitId', 'remoteBox', 'equipment', 'qty', 'distMm', 'spotLabel', 'status', 'wireCountOverride', 'sharedNEFrom', 'wireSizeOverride', 'wattsOverride', 'notes', 'switchSkuOverride', 'socketSkuOverride']) {
      if (k in patch) {
        if (k === 'slot') {
          const v = patch[k];
          pt[k] = (v === null || v === undefined || String(v).trim() === '') ? null : Math.trunc(Number(v));
        } else if (k === 'suffix') {
          const cs = String(patch[k] || '').trim().replace(/\s+/g, '_');
          if (!cs) throw new Error('Point suffix cannot be blank.');
          pt[k] = cs;
        } else if (k === 'switchSkuOverride' || k === 'socketSkuOverride') {
          const cleanSku = String(patch[k] || '').trim();
          if (cleanSku && !lookupSkuByCat(state.legrandCatalog, cleanSku)) {
            throw new Error(`SKU '${cleanSku}' not found in Legrand_Catalog.`);
          }
          pt[k] = cleanSku;
        } else {
          pt[k] = patch[k];
        }
      }
    }
    const curDistM = pt.distMm != null ? roundN(pt.distMm / 1000, 2) : null;
    if ('feedFrom' in patch) {
      const ff = String(patch.feedFrom || '').trim();
      pt.notes = _syncFeedNote(pt.notes, ff, curDistM, Boolean(patch.isDaisyChain));
    } else if ('distM' in patch && !('notes' in patch)) {
      pt.notes = _syncFeedNote(pt.notes, null, curDistM);
    }
    if ('suffix' in patch || 'board' in patch) {
      const newPn = calcPointName(pt.board, pt.suffix);
      if (newPn.toLowerCase() !== oldPn.toLowerCase() && state.plan.some(x => x !== pt && x.pointName.toLowerCase() === newPn.toLowerCase() && x.status !== 'Removed')) {
        throw new Error(`Active point '${newPn}' already exists.`);
      }
      pt.pointName = newPn;
      _cascadePointRename(state, oldPn, newPn);
    }
    return pt;
  }

  function mutRemovePoint(state, pointName) {
    const pt = state.plan.find(p => p.pointName.toLowerCase() === String(pointName || '').toLowerCase() && p.status !== 'Removed');
    if (!pt) throw new Error(`Active point '${pointName}' not found.`);
    const pn = pt.pointName;
    const depCtrls = state.controls.filter(c => c.status !== 'Removed' && c.controlsPoint === pn).map(c => c.name);
    if (depCtrls.length) throw new Error(`Cannot archive '${pn}': targeted by active Control(s) ${depCtrls.join(', ')}.`);
    const depSne = state.plan.filter(p => p.status !== 'Removed' && p.sharedNEFrom === pn).map(p => p.pointName);
    if (depSne.length) throw new Error(`Cannot archive '${pn}': used as Shared N/E source by ${depSne.join(', ')}.`);
    pt.status = 'Removed';
    return pt;
  }

  function mutMakeSocketRemote(state, pointName, targetBoxName, distM = 1.0, switchAtSb = true, feedFrom = '') {
    const pt = state.plan.find(p => p.pointName.toLowerCase() === String(pointName || '').toLowerCase() && p.status !== 'Removed');
    if (!pt) throw new Error(`Active point '${pointName}' not found.`);
    const origBoard = pt.board;
    const sb = state.places.find(p => p.name === origBoard);
    const area = sb ? sb.area : pt.pointName.split('_')[0];
    const cleanBox = String(targetBoxName || '').trim().replace(/\s+/g, '_');
    if (!cleanBox) throw new Error('Target Remote Box name is required.');
    let boxSuffix, fullBox;
    if (!cleanBox.startsWith(area + '_') && !state.places.some(p => p.name.toLowerCase() === cleanBox.toLowerCase())) {
      boxSuffix = cleanBox;
      fullBox = `${area}_${boxSuffix}`;
    } else {
      fullBox = cleanBox;
      boxSuffix = cleanBox.startsWith(area + '_') ? cleanBox.slice(area.length + 1) : cleanBox;
    }
    let existing = state.places.find(p => p.name.toLowerCase() === fullBox.toLowerCase() && p.status !== 'Removed');
    if (!existing) {
      existing = mutAddBoard(state, area, boxSuffix, 'Remote Socket Box', `Remote socket box for ${pt.pointName}`, null);
    }
    const curPreset = pt.preset || 'Switched Socket 16A';
    const dVal = roundN(Math.max(0, Number(distM) || 0), 2);
    if (switchAtSb) {
      let np = curPreset.startsWith('Remote ') ? curPreset : `Remote ${curPreset}`;
      if (!state.lists.presets[np]) {
        np = curPreset.includes('16A') ? 'Remote Switched Socket 16A' : (curPreset.includes('20A') ? 'Remote Switched Socket 20A' : 'Remote Switched Socket 6A');
      }
      pt.preset = np;
      pt.remoteBox = existing.name;
    } else {
      let np = curPreset.replace('Remote Switched ', 'Unswitched ').replace('Switched ', 'Unswitched ');
      if (!state.lists.presets[np]) np = curPreset.includes('16A') ? 'Unswitched Socket 16A' : 'Unswitched Socket 6A';
      const oldPn = pt.pointName;
      pt.preset = np;
      pt.board = existing.name;
      pt.remoteBox = '';
      const ff = String(feedFrom || '').trim();
      if (ff && ff !== origBoard && ff !== existing.name) pt.notes = _syncFeedNote(pt.notes, ff, dVal, true);
      else if (origBoard) pt.notes = _syncFeedNote(pt.notes, origBoard, dVal, false);
      if (!String(pt.suffix || '').includes('_')) {
        pt.pointName = calcPointName(existing.name, pt.suffix);
        _cascadePointRename(state, oldPn, pt.pointName);
      }
    }
    pt.distMm = Math.round(dVal * 1000);
    return { point: pt, remoteBox: existing };
  }

  function mutSplitBoard(state, parentBoard, newSuffix, mode, hopM, movePointNames, newCircuitSupplyClass = 'Power — Mains (P)', newCircuitLabel = '', newCircuitRouteGroup = '', opts = {}) {
    const parent = state.places.find(p => p.name.toLowerCase() === String(parentBoard || '').toLowerCase() && p.status !== 'Removed');
    if (!parent) throw new Error(`Board '${parentBoard}' not found.`);
    if (!movePointNames || !movePointNames.length) throw new Error('Select at least one point to move to the new board.');
    const moveSet = new Set(movePointNames.map(x => String(x).toLowerCase()));
    const movedPts = state.plan.filter(p => p.status !== 'Removed' && p.board === parent.name && moveSet.has(p.pointName.toLowerCase()));
    if (!movedPts.length) throw new Error('No matching active points found on parent board.');

    let cleanSuf = String(newSuffix || '').trim().replace(/\s+/g, '_');
    if (cleanSuf.startsWith(parent.area + '_')) cleanSuf = cleanSuf.slice(parent.area.length + 1);
    const newBoard = mutAddBoard(state, parent.area, cleanSuf, 'Switchboard', `${parent.desc} (Split)`, parent.heightMm, null, `Split from ${parent.name} (${mode})`, parent.seriesOverride || '');

    const movedCids = new Set(movedPts.map(p => p.circuitId));
    const parentCkts = state.circuits.filter(c => c.status !== 'Removed' && movedCids.has(c.id));
    const originDb = parentCkts[0]?.originDb || state.lists.rooms[parent.area]?.defaultDb || 'DB1';
    let createdCircuit = null;
    const hopMm = Math.round(Math.max(0, Number(hopM) || 0) * 1000);
    const hop2Mm = Math.round(Math.max(0, Number(opts.hop2M ?? 2.0)) * 1000);
    const cgOv = String(opts.conduitGroupOverride || '').trim();

    const rehome = (pt, targetBoard) => {
      const oldPn = pt.pointName;
      pt.board = targetBoard;
      if (!String(pt.suffix || '').includes('_')) {
        pt.pointName = calcPointName(targetBoard, pt.suffix);
        _cascadePointRename(state, oldPn, pt.pointName);
      }
    };

    if (mode === 'new-circuit') {
      const lbl = newCircuitLabel || `${newBoard.name} Dedicated`;
      const grp = String(newCircuitRouteGroup || cgOv || '').trim() || `${originDb} · ${newBoard.name}`;
      createdCircuit = mutCreateCircuit(state, originDb, newBoard.name, newCircuitSupplyClass, lbl, grp, hopM, opts.newCircuitPhase || 'TBD', true, originDb, {
        wireOverride: opts.newCircuitWireOverride ?? null,
        earthOverride: opts.newCircuitEarthOverride ?? null,
        protOverride: opts.newCircuitProtOverride || '',
        ratingOverride: opts.newCircuitRatingOverride ?? null,
        realisticOverride: opts.newCircuitRealisticOverride ?? null,
        notes: opts.newCircuitNotes || '',
      });
      for (const pt of movedPts) {
        rehome(pt, newBoard.name);
        pt.circuitId = createdCircuit.id;
      }
    } else {
      const affectedCids = [...movedCids];
      for (const pt of movedPts) rehome(pt, newBoard.name);
      for (const cid of affectedCids) {
        const ckt = state.circuits.find(c => c.id === cid);
        if (!ckt) continue;
        const parentStillUses = state.plan.some(p => p.status !== 'Removed' && p.circuitId === cid && (p.board === parent.name || p.remoteBox === parent.name));
        const existingHops = state.trunkHops.filter(h => h.circuitId === cid && h.status !== 'Removed').sort((a, b) => a.hopNum - b.hopNum);

        if ((mode === 'direct' || mode === 'y-branch') && !parentStillUses) {
          const grp = cgOv || ckt.routeGroup || `${ckt.originDb} · ${newBoard.name}`;
          ckt.endBoard = newBoard.name;
          ckt.estTrunkMm = hopMm;
          ckt.routeGroup = grp;
          for (const h of existingHops) h.status = 'Removed';
          state.trunkHops.push({
            row: null, circuitId: cid, hopNum: 1, fromPlace: ckt.originDb, toPlace: newBoard.name,
            lengthMm: hopMm, wireOverride: null, earthOverride: null, status: 'Active',
            conduitGroup: grp, hopNotes: `${ckt.originDb} direct to ${newBoard.name}`,
          });
          continue;
        }

        const parentGrp = ckt.routeGroup || `${ckt.originDb} · ${parent.name}`;
        if (!ckt.routeGroup) ckt.routeGroup = parentGrp;
        const hopGrp = cgOv || parentGrp;

        if (mode === 'chain-before') {
          if (!existingHops.length) {
            state.trunkHops.push({
              row: null, circuitId: cid, hopNum: 1, fromPlace: ckt.originDb, toPlace: newBoard.name,
              lengthMm: hopMm, wireOverride: null, earthOverride: null, status: 'Active',
              conduitGroup: hopGrp, hopNotes: `${ckt.originDb} to ${newBoard.name}`,
            });
            state.trunkHops.push({
              row: null, circuitId: cid, hopNum: 2, fromPlace: newBoard.name, toPlace: parent.name,
              lengthMm: hop2Mm, wireOverride: null, earthOverride: null, status: 'Active',
              conduitGroup: parentGrp, hopNotes: `${newBoard.name} to ${parent.name}`,
            });
          } else {
            const inHop = existingHops.find(h => h.toPlace === parent.name);
            if (inHop) {
              const origFrom = inHop.fromPlace;
              inHop.toPlace = newBoard.name;
              inHop.lengthMm = hopMm;
              inHop.conduitGroup = hopGrp;
              inHop.hopNotes = `${origFrom} to ${newBoard.name}`;
              const insertPos = existingHops.indexOf(inHop) + 1;
              const newLeg = {
                row: null, circuitId: cid, hopNum: 0, fromPlace: newBoard.name, toPlace: parent.name,
                lengthMm: hop2Mm, wireOverride: null, earthOverride: null, status: 'Active',
                conduitGroup: parentGrp, hopNotes: `${newBoard.name} to ${parent.name}`,
              };
              state.trunkHops.push(newLeg);
              const reordered = [...existingHops.slice(0, insertPos), newLeg, ...existingHops.slice(insertPos)];
              reordered.forEach((hh, idxH) => { hh.hopNum = idxH + 1; });
            } else {
              const nextNum = Math.max(...existingHops.map(h => h.hopNum)) + 1;
              state.trunkHops.push({
                row: null, circuitId: cid, hopNum: nextNum, fromPlace: ckt.originDb, toPlace: newBoard.name,
                lengthMm: hopMm, wireOverride: null, earthOverride: null, status: 'Active',
                conduitGroup: hopGrp, hopNotes: `${ckt.originDb} to ${newBoard.name}`,
              });
            }
          }
        } else {
          let nextNum;
          if (!existingHops.length) {
            state.trunkHops.push({
              row: null, circuitId: cid, hopNum: 1, fromPlace: ckt.originDb, toPlace: parent.name,
              lengthMm: ckt.estTrunkMm || 5000, wireOverride: null, earthOverride: null, status: 'Active',
              conduitGroup: parentGrp, hopNotes: `${ckt.originDb} to ${parent.name}`,
            });
            nextNum = 2;
          } else {
            nextNum = Math.max(...existingHops.map(h => h.hopNum)) + 1;
          }
          const fromPlace = mode === 'chain' ? parent.name : ckt.originDb;
          state.trunkHops.push({
            row: null, circuitId: cid, hopNum: nextNum, fromPlace, toPlace: newBoard.name,
            lengthMm: hopMm, wireOverride: null, earthOverride: null, status: 'Active',
            conduitGroup: hopGrp, hopNotes: `${fromPlace} to ${newBoard.name}`,
          });
          if (mode === 'chain' && ckt.endBoard === parent.name) ckt.endBoard = newBoard.name;
        }
      }
    }
    return { newBoard, movedPoints: movedPts.map(p => p.pointName), createdCircuit };
  }

  function mutChangeModuleSupply(state, pointName, targetSupplyClass, createNewIfMissing = true, forceNewCircuit = false, newCircuitDetails = null) {
    const pt = state.plan.find(p => p.pointName.toLowerCase() === String(pointName || '').toLowerCase() && p.status !== 'Removed');
    if (!pt) throw new Error(`Point '${pointName}' not found.`);
    if (!state.lists.supplyClasses[targetSupplyClass]) throw new Error(`Unknown supply class '${targetSupplyClass}'.`);
    const curCkt = _findCircuit(state, pt.circuitId);

    if (!forceNewCircuit) {
      if (curCkt && curCkt.supplyClass === targetSupplyClass) return { point: pt, circuit: curCkt, created: false, reused: true };
      const boardCids = new Set(state.plan.filter(p => p.status !== 'Removed' && p.board === pt.board).map(p => p.circuitId));
      const match = state.circuits.find(c => c.status !== 'Removed' && boardCids.has(c.id) && c.supplyClass === targetSupplyClass);
      if (match) {
        pt.circuitId = match.id;
        return { point: pt, circuit: match, created: false, reused: true };
      }
      if (!createNewIfMissing) throw new Error(`No existing '${targetSupplyClass}' circuit on ${pt.board}.`);
    }

    const det = newCircuitDetails || {};
    const originDb = String(det.originDb || '').trim() || (curCkt ? curCkt.originDb : 'DB1');
    const grp = String(det.routeGroup || '').trim() || (curCkt && curCkt.routeGroup) || `${originDb} · ${pt.board}`;
    const curHops = curCkt ? state.trunkHops.filter(h => h.circuitId === curCkt.id && h.status !== 'Removed') : [];
    const estM = (det.estTrunkM !== null && det.estTrunkM !== undefined && String(det.estTrunkM).trim() !== '')
      ? Math.max(0, Number(det.estTrunkM))
      : (curHops.length
        ? roundN(curHops.reduce((s, h) => s + (h.lengthMm || 0), 0) / 1000, 2)
        : (curCkt && curCkt.estTrunkMm ? roundN(curCkt.estTrunkMm / 1000, 2) : 5.0));
    const tok = state.lists.supplyClasses[targetSupplyClass].token;
    const lbl = String(det.label || '').trim() || (forceNewCircuit ? `${pt.pointName} Dedicated ${tok}` : `${pt.board} ${tok}`);
    const newCkt = mutCreateCircuit(state, originDb, pt.board, targetSupplyClass, lbl, grp, estM, det.phase || 'TBD', true, originDb, {
      wireOverride: det.wireOverride ?? null,
      earthOverride: det.earthOverride ?? null,
      protOverride: det.protOverride || '',
      ratingOverride: det.ratingOverride ?? null,
      realisticOverride: det.realisticOverride ?? null,
      notes: det.notes || '',
    });
    pt.circuitId = newCkt.id;
    return { point: pt, circuit: newCkt, created: true, reused: false, forcedNew: forceNewCircuit };
  }

  function mutReplaceCircuitHops(state, circuitKey, hopsList = []) {
    const ckt = _findCircuit(state, circuitKey);
    if (!ckt) throw new Error(`Circuit '${circuitKey}' not found.`);
    const existing = state.trunkHops.filter(h => h.circuitId === ckt.id && h.status !== 'Removed').sort((a, b) => a.hopNum - b.hopNum);
    const cleanHops = (hopsList || []).filter(h => String(h.fromPlace || '').trim() && String(h.toPlace || '').trim());
    cleanHops.forEach((spec, idx) => {
      const hnum = idx + 1;
      const fp = String(spec.fromPlace).trim(), tp = String(spec.toPlace).trim();
      const lenMm = Math.round(Math.max(0, Number(spec.lengthM) || 0) * 1000);
      const cg = String(spec.conduitGroup || '').trim() || ckt.routeGroup || `${ckt.originDb} · ${ckt.endBoard}`;
      const hn = String(spec.hopNotes || '').trim() || `${fp} to ${tp}`;
      if (idx < existing.length) {
        const eh = existing[idx];
        eh.hopNum = hnum; eh.fromPlace = fp; eh.toPlace = tp; eh.lengthMm = lenMm;
        eh.conduitGroup = cg; eh.hopNotes = hn; eh.status = 'Active';
      } else {
        state.trunkHops.push({
          row: null, circuitId: ckt.id, hopNum: hnum, fromPlace: fp, toPlace: tp, lengthMm: lenMm,
          wireOverride: null, earthOverride: null, status: 'Active', conduitGroup: cg, hopNotes: hn,
        });
      }
    });
    for (let i = cleanHops.length; i < existing.length; i++) existing[i].status = 'Removed';
    if (cleanHops.length) ckt.endBoard = String(cleanHops[cleanHops.length - 1].toPlace).trim();
    return { way: ckt.way, activeHops: cleanHops.length };
  }

  function mutUpdateBoardSlots(state, boardName, orderedRefs) {
    let slotNum = 1;
    const seenPts = new Set();
    for (const ref of (orderedRefs || [])) {
      if (ref.kind === 'control') {
        const ct = state.controls.find(x => x.name === ref.controlName && x.status !== 'Removed');
        if (ct) { ct.slot = slotNum++; }
      } else {
        const pname = ref.pointName;
        if (pname && !seenPts.has(pname)) {
          const pt = state.plan.find(x => x.status !== 'Removed' && x.pointName === pname && (x.board === boardName || x.remoteBox === boardName));
          if (pt) {
            pt.slot = slotNum++;
            seenPts.add(pname);
          }
        }
      }
    }
    return { board: boardName, assignedSlots: slotNum - 1 };
  }

  function mutUpsertTrunkHop(state, circuitKey, hopNum, fromPlace, toPlace, lengthM, conduitGroup = '', hopNotes = '') {
    const ckt = _findCircuit(state, circuitKey);
    if (!ckt) throw new Error(`Circuit '${circuitKey}' not found.`);
    const grp = conduitGroup || ckt.routeGroup || `${ckt.originDb} · ${ckt.endBoard}`;
    if (!ckt.routeGroup) ckt.routeGroup = grp;
    const lenMm = Math.round(Math.max(0, Number(lengthM) || 0) * 1000);
    const existing = state.trunkHops.find(h => h.circuitId === ckt.id && h.hopNum === Number(hopNum) && h.status !== 'Removed');
    if (existing) {
      existing.fromPlace = fromPlace; existing.toPlace = toPlace; existing.lengthMm = lenMm;
      existing.conduitGroup = grp; existing.hopNotes = hopNotes || `${fromPlace} to ${toPlace}`;
      return existing;
    }
    const nh = {
      row: null, circuitId: ckt.id, hopNum: Math.trunc(Number(hopNum)),
      fromPlace, toPlace, lengthMm: lenMm, wireOverride: null, earthOverride: null,
      status: 'Active', conduitGroup: grp, hopNotes: hopNotes || `${fromPlace} to ${toPlace}`,
    };
    state.trunkHops.push(nh);
    return nh;
  }

  function mutUpsertRouteHop(state, circuitWays, fromPlace, toPlace, lengthM, conduitGroup = '') {
    let updated = 0;
    const lenMm = Math.round(Math.max(0, Number(lengthM) || 0) * 1000);
    for (const way of (circuitWays || [])) {
      const ckt = _findCircuit(state, way);
      if (!ckt || ckt.status === 'Removed') continue;
      const grp = String(conduitGroup || '').trim() || ckt.routeGroup || `${ckt.originDb} · ${ckt.endBoard}`;
      if (!ckt.routeGroup) ckt.routeGroup = grp;
      const cHops = state.trunkHops.filter(h => h.circuitId === ckt.id && h.status !== 'Removed');
      let match = cHops.find(h => h.fromPlace === fromPlace && h.toPlace === toPlace) || cHops.find(h => h.toPlace === toPlace);
      if (match) {
        match.fromPlace = fromPlace; match.lengthMm = lenMm; match.conduitGroup = grp; match.hopNotes = `${fromPlace} to ${toPlace}`;
      } else {
        const nextNum = cHops.length ? Math.max(...cHops.map(h => h.hopNum)) + 1 : 1;
        state.trunkHops.push({
          row: null, circuitId: ckt.id, hopNum: nextNum, fromPlace, toPlace, lengthMm: lenMm,
          wireOverride: null, earthOverride: null, status: 'Active', conduitGroup: grp, hopNotes: `${fromPlace} to ${toPlace}`,
        });
      }
      updated++;
    }
    return { updatedCircuits: updated, from: fromPlace, to: toPlace, lengthM };
  }

  function mutAssignRouteGroup(state, circuitWays, targetGroup) {
    const grp = String(targetGroup || '').trim();
    if (!grp) throw new Error('Route / Conduit Group name cannot be blank.');
    const ways = new Set((circuitWays || []).map(w => String(w || '').trim().toLowerCase()).filter(Boolean));
    let touched = 0;
    for (const c of state.circuits) {
      if (c.status !== 'Removed' && (ways.has((c.way || '').toLowerCase()) || ways.has(c.id.toLowerCase()))) {
        c.routeGroup = grp;
        for (const h of state.trunkHops) if (h.circuitId === c.id && h.status !== 'Removed') h.conduitGroup = grp;
        touched++;
      }
    }
    return { group: grp, updatedCircuits: touched };
  }

  function mutAutoBalancePhases(state, filterDb = 'ALL', keepSameBoardSamePhase = true) {
    const derived = computeDerived(state, null);
    const cdMap = derived.circuitsDerived;
    const totals = { R: 0, Y: 0, B: 0 }, invTotals = { R: 0, Y: 0, B: 0 };
    const targets = [];

    for (const ckt of state.circuits) {
      if (ckt.status === 'Removed' || ckt.status === 'Planned') continue;
      const cd = cdMap[ckt.id];
      if (cd.isFeeder || ckt.phase === '3-Phase') continue;
      if (filterDb !== 'ALL' && ckt.originDb !== filterDb) {
        if (ckt.phase in totals) {
          totals[ckt.phase] += cd.activeRealisticW;
          if (cd.supplyBucket === 'Inverter') invTotals[ckt.phase] += cd.activeRealisticW;
        }
      } else {
        targets.push([ckt, cd]);
      }
    }

    const pickMin = (arr, keyFn) => arr.reduce((best, x) => {
      const kb = keyFn(best), kx = keyFn(x);
      for (let i = 0; i < kb.length; i++) if (kx[i] !== kb[i]) return kx[i] < kb[i] ? x : best;
      return best;
    });

    if (keepSameBoardSamePhase && targets.length) {
      const parent = targets.map((_, i) => i);
      const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
      const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };
      const boardOwner = {};
      targets.forEach(([_, cd], idx) => {
        for (const bn of (cd.boardsTouched || [])) {
          if (bn in boardOwner) union(idx, boardOwner[bn]);
          else boardOwner[bn] = idx;
        }
      });
      const clustersMap = {};
      targets.forEach((pair, idx) => { (clustersMap[find(idx)] ||= []).push(pair); });
      const clusters = Object.values(clustersMap).map(grp => ({
        grp,
        invW: grp.reduce((s, [_, cd]) => s + (cd.supplyBucket === 'Inverter' ? cd.activeRealisticW : 0), 0),
        totW: grp.reduce((s, [_, cd]) => s + cd.activeRealisticW, 0),
      }));
      const invClusters = clusters.filter(c => c.invW > 0).sort((a, b) => (b.invW - a.invW) || (b.totW - a.totW));
      const mainsClusters = clusters.filter(c => c.invW === 0).sort((a, b) => b.totW - a.totW);
      for (const cl of invClusters) {
        const ph = pickMin(['R', 'Y', 'B'], p => [invTotals[p], totals[p]]);
        for (const [ckt] of cl.grp) ckt.phase = ph;
        invTotals[ph] += cl.invW; totals[ph] += cl.totW;
      }
      for (const cl of mainsClusters) {
        const ph = pickMin(['R', 'Y', 'B'], p => [totals[p]]);
        for (const [ckt] of cl.grp) ckt.phase = ph;
        totals[ph] += cl.totW;
      }
    } else {
      const invList = targets.filter(([_, cd]) => cd.supplyBucket === 'Inverter').sort((a, b) => b[1].activeRealisticW - a[1].activeRealisticW);
      const mainsList = targets.filter(([_, cd]) => cd.supplyBucket !== 'Inverter').sort((a, b) => b[1].activeRealisticW - a[1].activeRealisticW);
      for (const [ckt, cd] of invList) {
        const ph = pickMin(['R', 'Y', 'B'], p => [invTotals[p], totals[p]]);
        ckt.phase = ph; invTotals[ph] += cd.activeRealisticW; totals[ph] += cd.activeRealisticW;
      }
      for (const [ckt, cd] of mainsList) {
        const ph = pickMin(['R', 'Y', 'B'], p => [totals[p]]);
        ckt.phase = ph; totals[ph] += cd.activeRealisticW;
      }
    }
    return { balancedCount: targets.length, totalsW: totals, invTotalsW: invTotals, sameBoardGrouped: keepSameBoardSamePhase };
  }

  function mutUpdateControl(state, controlName, patch = {}) {
    const cn = String(controlName || '').toLowerCase();
    const ct = state.controls.find(x => x.name.toLowerCase() === cn && x.status !== 'Removed') || state.controls.find(x => x.name.toLowerCase() === cn);
    if (!ct) throw new Error(`Control '${controlName}' not found.`);
    for (const k of ['hostBoard', 'linkDistMm', 'slot', 'action', 'replacesMain', 'status', 'notes', 'deviceSkuOverride']) {
      if (k in patch) {
        const v = patch[k];
        if (k === 'slot') {
          ct[k] = (v === null || v === undefined || String(v).trim() === '') ? null : Math.trunc(Number(v));
        } else if (k === 'deviceSkuOverride') {
          const cleanSku = String(v || '').trim();
          if (cleanSku && !lookupSkuByCat(state.legrandCatalog, cleanSku)) {
            throw new Error(`Device SKU '${cleanSku}' not found in Legrand_Catalog.`);
          }
          ct[k] = cleanSku;
        } else {
          ct[k] = v;
        }
      }
    }
    return ct;
  }

  function mutBulkSwapSku(state, targetCatNo, scopeType = 'all', scopeValue = '', matchRole = 'switch', matchValue = '', allowCrossSeries = false) {
    const cleanTarget = String(targetCatNo || '').trim();
    let targetSku = null;
    if (cleanTarget) {
      targetSku = lookupSkuByCat(state.legrandCatalog, cleanTarget);
      if (!targetSku) throw new Error(`Target SKU '${cleanTarget}' not found in Legrand_Catalog.`);
    }
    const der = computeDerived(state, null);
    const pdMap = der.placesDerived;
    const placesByName = {};
    for (const p of state.places) placesByName[p.name] = p;
    const mv = String(matchValue || '').trim().toLowerCase();
    const sv = String(scopeValue || '').trim().toLowerCase();

    const inScope = (boardName) => {
      const pl = placesByName[boardName];
      const pd = pdMap[boardName];
      if (!pl || !pd || pl.status !== 'Active') return false;
      if (targetSku && !allowCrossSeries) {
        if (pd.activeSeries && targetSku.series && pd.activeSeries !== targetSku.series) return false;
      }
      if (scopeType === 'all' || !sv) return true;
      if (scopeType === 'floor') return String(pd.floor || '').toLowerCase() === sv;
      if (scopeType === 'area') return String(pl.area || '').toLowerCase() === sv;
      if (scopeType === 'board') return String(pl.name || '').toLowerCase() === sv;
      if (scopeType === 'series') return String(pd.activeSeries || '').toLowerCase() === sv;
      return true;
    };

    const updatedItems = [];
    const boardsTouched = new Set();

    if (matchRole === 'switch' || matchRole === 'socket') {
      for (const pt of state.plan) {
        if (pt.status !== 'Active') continue;
        const pc = der.planCalc[pt.pointName] || {};
        if (matchRole === 'switch') {
          const hostBd = pc.resolvedSwBoard || '';
          if (!hostBd || (pc.baseSwM || 0) <= 0 || !inScope(hostBd)) continue;
          const devKey = String(pc.switchDevice || '').toLowerCase();
          const curOv = String(pt.switchSkuOverride || '').toLowerCase();
          const presetL = String(pt.preset || '').toLowerCase();
          if (mv && mv !== devKey && mv !== presetL && mv !== curOv) continue;
          if ((pt.switchSkuOverride || '') !== cleanTarget) {
            pt.switchSkuOverride = cleanTarget;
            updatedItems.push(pt.pointName);
            boardsTouched.add(hostBd);
          }
        } else {
          const hostBd = pc.resolvedSockBox || '';
          if (!hostBd || (pc.baseSockM || 0) <= 0 || !inScope(hostBd)) continue;
          const devKey = String(pc.socketDevice || '').toLowerCase();
          const curOv = String(pt.socketSkuOverride || '').toLowerCase();
          const presetL = String(pt.preset || '').toLowerCase();
          if (mv && mv !== devKey && mv !== presetL && mv !== curOv) continue;
          if ((pt.socketSkuOverride || '') !== cleanTarget) {
            pt.socketSkuOverride = cleanTarget;
            updatedItems.push(pt.pointName);
            boardsTouched.add(hostBd);
          }
        }
      }
    } else if (matchRole === 'control') {
      for (const ct of state.controls) {
        if (ct.status !== 'Active') continue;
        const hostBd = ct.hostBoard || '';
        if (!hostBd || !inScope(hostBd)) continue;
        const actL = String(ct.action || '').toLowerCase();
        const curOv = String(ct.deviceSkuOverride || '').toLowerCase();
        if (mv && mv !== actL && mv !== curOv) continue;
        if ((ct.deviceSkuOverride || '') !== cleanTarget) {
          ct.deviceSkuOverride = cleanTarget;
          updatedItems.push(ct.name);
          boardsTouched.add(hostBd);
        }
      }
    } else {
      throw new Error(`Unsupported matchRole '${matchRole}'. Use 'switch', 'socket', or 'control'.`);
    }

    return {
      updatedCount: updatedItems.length,
      boardsTouched: [...boardsTouched].sort(),
      targetCatNo: cleanTarget || 'AUTO',
      items: updatedItems.slice(0, 25),
    };
  }

  function dispatchMutation(baseline, st, action, p = {}) {
    if (action === 'set_diversity') {
      st.diversityFactor = Math.max(0.1, Math.min(1.0, Number(p.value)));
      return { diversityFactor: st.diversityFactor };
    }
    if (action === 'update_circuit') return mutUpdateCircuit(st, p.circuitKey, p.patch);
    if (action === 'rename_circuit') return mutRenameCircuit(st, p.circuitKey, p.newId);
    if (action === 'create_circuit') return mutCreateCircuit(st, p.originDb, p.endBoard, p.supplyClass, p.label, p.routeGroup || '', p.estTrunkM ?? 5.0, p.phase || 'TBD', p.addHop ?? true, p.hopFrom || null, {
      wireOverride: p.wireOverride ?? null, earthOverride: p.earthOverride ?? null,
      protOverride: p.protOverride || '', ratingOverride: p.ratingOverride ?? null,
      realisticOverride: p.realisticOverride ?? null, notes: p.notes || '',
    });
    if (action === 'split_board') return mutSplitBoard(st, p.parentBoard, p.newSuffix, p.mode, p.hopM, p.movePointNames, p.newCircuitSupplyClass || 'Power — Mains (P)', p.newCircuitLabel || '', p.newCircuitRouteGroup || '', {
      hop2M: p.hop2M ?? null, conduitGroupOverride: p.conduitGroupOverride || '',
      newCircuitPhase: p.newCircuitPhase || 'TBD', newCircuitWireOverride: p.newCircuitWireOverride ?? null,
      newCircuitEarthOverride: p.newCircuitEarthOverride ?? null, newCircuitProtOverride: p.newCircuitProtOverride || '',
      newCircuitRatingOverride: p.newCircuitRatingOverride ?? null, newCircuitRealisticOverride: p.newCircuitRealisticOverride ?? null,
      newCircuitNotes: p.newCircuitNotes || '',
    });
    if (action === 'make_socket_remote') return mutMakeSocketRemote(st, p.pointName, p.targetBoxName, p.distM ?? 1.0, p.switchAtSB ?? true, p.feedFrom || '');
    if (action === 'change_module_supply') return mutChangeModuleSupply(st, p.pointName, p.targetSupplyClass, p.createNewIfMissing ?? true, Boolean(p.forceNewCircuit), p.newCircuitDetails || null);
    if (action === 'replace_circuit_hops') return mutReplaceCircuitHops(st, p.circuitKey, p.hops || []);
    if (action === 'add_board') return mutAddBoard(st, p.area, p.suffix, p.kind || 'Switchboard', p.desc || '', p.heightMm ?? 1200, p.plateOverride ?? null, p.notes || '', p.seriesOverride || '');
    if (action === 'update_board') return mutUpdateBoard(st, p.boardName, p.patch);
    if (action === 'remove_board') return mutRemoveBoard(st, p.boardName);
    if (action === 'add_point') return mutAddPoint(st, p.board, p.suffix, p.preset, p.circuitKey, p.equipment || '', p.qty ?? null, p.distM ?? null, p.remoteBox || '', p.spotLabel || '', p.slot ?? null, p.notes || '', p.switchSkuOverride || '', p.socketSkuOverride || '');
    if (action === 'update_point') return mutUpdatePoint(st, p.pointName, p.patch);
    if (action === 'remove_point') return mutRemovePoint(st, p.pointName);
    if (action === 'update_board_slots') return mutUpdateBoardSlots(st, p.boardName, p.orderedRefs);
    if (action === 'upsert_trunk_hop') return mutUpsertTrunkHop(st, p.circuitKey, Number(p.hopNum), p.fromPlace, p.toPlace, Number(p.lengthM), p.conduitGroup || '', p.hopNotes || '');
    if (action === 'upsert_route_hop') return mutUpsertRouteHop(st, p.circuitWays, p.fromPlace, p.toPlace, Number(p.lengthM), p.conduitGroup || '');
    if (action === 'assign_route_group') return mutAssignRouteGroup(st, p.circuitWays, p.targetGroup);
    if (action === 'update_control') return mutUpdateControl(st, p.controlName, p.patch || {});
    if (action === 'bulk_swap_sku') return mutBulkSwapSku(st, p.targetCatNo || '', p.scopeType || 'all', p.scopeValue || '', p.matchRole || 'switch', p.matchValue || '', Boolean(p.allowCrossSeries));
    if (action === 'auto_balance_phases') return mutAutoBalancePhases(st, p.filterDb || 'ALL', p.keepSameBoardSamePhase ?? true);
    if (action === 'revert_change') return revertSingleChange(baseline, st, p.change);
    throw new Error(`Unsupported mutation action: ${action}`);
  }

  // === CLIENT-SIDE GEMINI CO-PILOT TOOLS (Used in Cloud / GitHub Pages Mode) ===
  function buildToolsSchema(state) {
    const supplyEnum = Object.keys(state.lists.supplyClasses);
    const seriesOpts = (state.legrandCatalog?.seriesOptions || []).map(s => s.name);
    const seriesProp = { type: 'string', description: "Legrand Series Override (Places!W), or '' for Auto" };
    if (seriesOpts.length) seriesProp.enum = ['', ...seriesOpts];

    return [
      { type: 'function', name: 'search_items', description: 'Search boards, circuits, points, or equipment in the staged draft.', parameters: { type: 'object', properties: { query: { type: 'string' }, db: { type: 'string' } } } },
      { type: 'function', name: 'get_board_details', description: 'Get full details of a board/box including Legrand series, modules, circuits, and alerts.', parameters: { type: 'object', properties: { board_name: { type: 'string' } }, required: ['board_name'] } },
      { type: 'function', name: 'get_circuit_details', description: 'Get full details of a circuit by DB Way or ID.', parameters: { type: 'object', properties: { circuit_key: { type: 'string' } }, required: ['circuit_key'] } },
      { type: 'function', name: 'update_circuit', description: 'Update writable circuit fields (supplyClass, phase, overrides, routeGroup, realisticOverride, notes, status).', parameters: { type: 'object', properties: { circuit_key: { type: 'string' }, supplyClass: { type: 'string', enum: supplyEnum }, phase: { type: 'string', enum: ['R', 'Y', 'B', 'TBD', '3-Phase'] }, wireOverride: { type: 'number' }, earthOverride: { type: 'number' }, protOverride: { type: 'string' }, ratingOverride: { type: 'integer' }, routeGroup: { type: 'string' }, realisticOverride: { type: 'integer' }, estTrunkMm: { type: 'integer' }, notes: { type: 'string' }, status: { type: 'string', enum: ['Active', 'Planned', 'Removed'] } }, required: ['circuit_key'] } },
      { type: 'function', name: 'rename_circuit', description: 'Safely rename Circuits!A (no commas!) and cascade across Plan, Trunk_Hops, Controls, Circuits.', parameters: { type: 'object', properties: { circuit_key: { type: 'string' }, new_id: { type: 'string' } }, required: ['circuit_key', 'new_id'] } },
      { type: 'function', name: 'create_circuit', description: 'Create a new final circuit on a DB.', parameters: { type: 'object', properties: { origin_db: { type: 'string', enum: ['DB1', 'DB2', 'DB3', 'DB4'] }, end_board: { type: 'string' }, supply_class: { type: 'string', enum: supplyEnum }, label: { type: 'string' }, route_group: { type: 'string' }, est_trunk_m: { type: 'number' } }, required: ['origin_db', 'end_board', 'supply_class', 'label'] } },
      { type: 'function', name: 'split_board', description: "Split a switchboard into 2 boards ('chain', 'y-branch', or 'new-circuit').", parameters: { type: 'object', properties: { parent_board: { type: 'string' }, new_suffix: { type: 'string' }, mode: { type: 'string', enum: ['chain', 'y-branch', 'new-circuit'] }, hop_m: { type: 'number' }, move_point_names: { type: 'array', items: { type: 'string' } }, new_circuit_supply_class: { type: 'string', enum: supplyEnum }, new_circuit_label: { type: 'string' }, new_circuit_route_group: { type: 'string' } }, required: ['parent_board', 'new_suffix', 'mode', 'hop_m', 'move_point_names'] } },
      { type: 'function', name: 'make_socket_remote', description: 'Convert an on-board socket into a Remote Socket Box drop.', parameters: { type: 'object', properties: { point_name: { type: 'string' }, target_box_name: { type: 'string' }, dist_m: { type: 'number' }, switch_at_sb: { type: 'boolean' } }, required: ['point_name', 'target_box_name', 'dist_m'] } },
      { type: 'function', name: 'change_module_supply', description: 'Flip a single module supply class; set force_new_circuit=true to force a brand-new dedicated circuit.', parameters: { type: 'object', properties: { point_name: { type: 'string' }, target_supply_class: { type: 'string', enum: supplyEnum }, create_new_if_missing: { type: 'boolean' }, force_new_circuit: { type: 'boolean' } }, required: ['point_name', 'target_supply_class'] } },
      { type: 'function', name: 'add_board', description: 'Add a new Switchboard or Remote Socket Box.', parameters: { type: 'object', properties: { area: { type: 'string' }, suffix: { type: 'string' }, kind: { type: 'string', enum: ['Switchboard', 'Remote Socket Box'] }, desc: { type: 'string' }, height_mm: { type: 'integer' }, series_override: seriesProp }, required: ['area', 'suffix'] } },
      { type: 'function', name: 'update_board', description: 'Update board desc, heightMm, plateOverride, seriesOverride (Places!W), suffix, or notes.', parameters: { type: 'object', properties: { board_name: { type: 'string' }, desc: { type: 'string' }, heightMm: { type: 'integer' }, plateOverride: { type: 'integer' }, suffix: { type: 'string' }, notes: { type: 'string' }, seriesOverride: seriesProp }, required: ['board_name'] } },
      { type: 'function', name: 'remove_board', description: "Archive a board (Status='Removed'; checks dependencies).", parameters: { type: 'object', properties: { board_name: { type: 'string' } }, required: ['board_name'] } },
      { type: 'function', name: 'add_point', description: 'Add a new point/module on a board.', parameters: { type: 'object', properties: { board: { type: 'string' }, suffix: { type: 'string' }, preset: { type: 'string' }, circuit_key: { type: 'string' }, equipment: { type: 'string' }, qty: { type: 'integer' }, dist_m: { type: 'number' }, remote_box: { type: 'string' }, spot_label: { type: 'string' }, slot: { type: 'integer' } }, required: ['board', 'suffix', 'preset', 'circuit_key'] } },
      { type: 'function', name: 'update_point', description: 'Update point properties (board, suffix, spotLabel, preset, circuitKey, equipment, qty, distM, slot, switchSkuOverride, socketSkuOverride, overrides, notes).', parameters: { type: 'object', properties: { point_name: { type: 'string' }, board: { type: 'string' }, suffix: { type: 'string' }, spotLabel: { type: 'string' }, preset: { type: 'string' }, circuitKey: { type: 'string' }, equipment: { type: 'string' }, qty: { type: 'integer' }, distM: { type: 'number' }, remoteBox: { type: 'string' }, wattsOverride: { type: 'integer' }, wireSizeOverride: { type: 'number' }, slot: { type: 'integer' }, switchSkuOverride: { type: 'string' }, socketSkuOverride: { type: 'string' }, notes: { type: 'string' } }, required: ['point_name'] } },
      { type: 'function', name: 'search_legrand_catalog', description: 'Search curated Aug 2026 Legrand modular catalog (726 SKUs across 7 finishes) by keyword, series, or category.', parameters: { type: 'object', properties: { query: { type: 'string' }, series: { type: 'string' }, category: { type: 'string' } } } },
      { type: 'function', name: 'update_control', description: 'Update an extra Control row including deviceSkuOverride (Controls!Y Cat. No., or "" for Auto).', parameters: { type: 'object', properties: { control_name: { type: 'string' }, hostBoard: { type: 'string' }, slot: { type: 'integer' }, action: { type: 'string' }, deviceSkuOverride: { type: 'string' }, notes: { type: 'string' } }, required: ['control_name'] } },
      { type: 'function', name: 'bulk_swap_sku', description: 'Bulk-assign (or clear to "" for Auto) a Legrand Cat. No. across matching active modules by scope (all/floor/area/board/series) and role (switch/socket/control).', parameters: { type: 'object', properties: { target_cat_no: { type: 'string' }, scope_type: { type: 'string', enum: ['all', 'floor', 'area', 'board', 'series'] }, scope_value: { type: 'string' }, match_role: { type: 'string', enum: ['switch', 'socket', 'control'] }, match_value: { type: 'string' }, allow_cross_series: { type: 'boolean' } }, required: ['target_cat_no', 'match_role', 'match_value'] } },
      { type: 'function', name: 'remove_point', description: "Archive a point (Status='Removed').", parameters: { type: 'object', properties: { point_name: { type: 'string' } }, required: ['point_name'] } },
      { type: 'function', name: 'upsert_trunk_hop', description: 'Create or update a Trunk_Hops segment.', parameters: { type: 'object', properties: { circuit_key: { type: 'string' }, hop_num: { type: 'integer' }, from_place: { type: 'string' }, to_place: { type: 'string' }, length_m: { type: 'number' }, conduit_group: { type: 'string' }, hop_notes: { type: 'string' } }, required: ['circuit_key', 'hop_num', 'from_place', 'to_place', 'length_m'] } },
      { type: 'function', name: 'auto_balance_phases', description: 'Auto-balance R, Y, and B phases (MUT-10 same-board grouping enabled by default).', parameters: { type: 'object', properties: { filter_db: { type: 'string', enum: ['ALL', 'DB1', 'DB2', 'DB3', 'DB4'] }, keep_same_board_same_phase: { type: 'boolean' } } } },
    ];
  }

  function executeTool(state, name, args = {}) {
    const der = computeDerived(state, null);
    if (name === 'search_items') {
      const q = String(args.query || '').toLowerCase(), dbf = String(args.db || '').toUpperCase();
      return [{
        circuits: state.circuits.filter(c => c.status !== 'Removed' && (!dbf || c.originDb === dbf) && (!q || c.id.toLowerCase().includes(q) || c.way.toLowerCase().includes(q) || (c.routeGroup || '').toLowerCase().includes(q))).slice(0, 20).map(c => ({ way: c.way, id: c.id, db: c.originDb, supply: c.supplyClass, phase: c.phase, route: c.routeGroup, connW: der.circuitsDerived[c.id]?.connectedW, realW: der.circuitsDerived[c.id]?.activeRealisticW })),
        boards: state.places.filter(p => p.status !== 'Removed' && (!q || p.name.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q))).slice(0, 20).map(p => ({ name: p.name, kind: p.kind, series: der.placesDerived[p.name]?.activeSeries, plate: `${der.placesDerived[p.name]?.usedM}M/${der.placesDerived[p.name]?.recPlateM}M` })),
        points: state.plan.filter(p => p.status !== 'Removed' && (!q || p.pointName.toLowerCase().includes(q) || p.board.toLowerCase().includes(q) || (p.equipment || '').toLowerCase().includes(q))).slice(0, 25).map(p => ({ pointName: p.pointName, board: p.board, preset: p.preset, equipment: p.equipment, watts: der.planCalc[p.pointName]?.totalWatts })),
      }, false];
    }
    if (name === 'get_board_details') {
      const pl = state.places.find(p => p.name.toLowerCase() === String(args.board_name || '').toLowerCase() && p.status !== 'Removed');
      if (!pl) return [{ error: `Board '${args.board_name}' not found` }, false];
      return [{ place: pl, derived: der.placesDerived[pl.name], points: state.plan.filter(p => p.status !== 'Removed' && (p.board === pl.name || p.remoteBox === pl.name)) }, false];
    }
    if (name === 'get_circuit_details') {
      const ckt = _findCircuit(state, args.circuit_key);
      if (!ckt) return [{ error: `Circuit '${args.circuit_key}' not found` }, false];
      return [{ circuit: ckt, derived: der.circuitsDerived[ckt.id], points: state.plan.filter(p => p.status !== 'Removed' && p.circuitId === ckt.id), hops: state.trunkHops.filter(h => h.status !== 'Removed' && h.circuitId === ckt.id) }, false];
    }
    if (name === 'update_circuit') {
      const patch = {};
      for (const [k, v] of Object.entries(args)) {
        if (k === 'circuit_key') continue;
        patch[k] = ((k === 'wireOverride' || k === 'earthOverride' || k === 'ratingOverride') && v === 0) ? null : (k === 'realisticOverride' && v === -1 ? null : v);
      }
      const res = mutUpdateCircuit(state, args.circuit_key, patch);
      return [{ ok: true, circuit: res.way, updated: patch }, true];
    }
    if (name === 'rename_circuit') return [{ ok: true, ...mutRenameCircuit(state, args.circuit_key, args.new_id) }, true];
    if (name === 'create_circuit') {
      const r = mutCreateCircuit(state, args.origin_db, args.end_board, args.supply_class, args.label, args.route_group || '', args.est_trunk_m ?? 5.0);
      return [{ ok: true, way: r.way, id: r.id }, true];
    }
    if (name === 'split_board') {
      const r = mutSplitBoard(state, args.parent_board, args.new_suffix, args.mode, args.hop_m, args.move_point_names, args.new_circuit_supply_class || 'Power — Mains (P)', args.new_circuit_label || '', args.new_circuit_route_group || '');
      return [{ ok: true, newBoard: r.newBoard.name, movedPoints: r.movedPoints, createdCircuit: r.createdCircuit?.way || null }, true];
    }
    if (name === 'make_socket_remote') {
      const r = mutMakeSocketRemote(state, args.point_name, args.target_box_name, args.dist_m, args.switch_at_sb ?? true);
      return [{ ok: true, point: r.point.pointName, remoteBox: r.remoteBox.name }, true];
    }
    if (name === 'change_module_supply') {
      const r = mutChangeModuleSupply(state, args.point_name, args.target_supply_class, args.create_new_if_missing ?? true, Boolean(args.force_new_circuit));
      return [{ ok: true, point: r.point.pointName, circuit: r.circuit.way, createdNewCircuit: r.created }, true];
    }
    if (name === 'add_board') {
      const r = mutAddBoard(state, args.area, args.suffix, args.kind || 'Switchboard', args.desc || '', args.height_mm ?? 1200, null, '', args.series_override || '');
      return [{ ok: true, board: r.name }, true];
    }
    if (name === 'update_board') {
      const patch = {};
      for (const [k, v] of Object.entries(args)) {
        if (k === 'board_name') continue;
        patch[k] = (k === 'plateOverride' && v === 0) ? null : v;
      }
      const r = mutUpdateBoard(state, args.board_name, patch);
      return [{ ok: true, board: r.name }, true];
    }
    if (name === 'remove_board') return [{ ok: true, archived: mutRemoveBoard(state, args.board_name).name }, true];
    if (name === 'add_point') {
      const r = mutAddPoint(state, args.board, args.suffix, args.preset, args.circuit_key, args.equipment || '', args.qty ?? null, args.dist_m ?? null, args.remote_box || '', args.spot_label || '', args.slot ?? null);
      return [{ ok: true, pointName: r.pointName }, true];
    }
    if (name === 'update_point') {
      const patch = {};
      for (const [k, v] of Object.entries(args)) {
        if (k === 'point_name') continue;
        patch[k] = (k === 'wattsOverride' && v === -1) ? null : ((k === 'wireSizeOverride' || k === 'slot') && v === 0 ? null : v);
      }
      const r = mutUpdatePoint(state, args.point_name, patch);
      return [{ ok: true, pointName: r.pointName }, true];
    }
    if (name === 'remove_point') return [{ ok: true, archived: mutRemovePoint(state, args.point_name).pointName }, true];
    if (name === 'upsert_trunk_hop') {
      const r = mutUpsertTrunkHop(state, args.circuit_key, args.hop_num, args.from_place, args.to_place, args.length_m, args.conduit_group || '', args.hop_notes || '');
      return [{ ok: true, hop: `#${r.hopNum} ${r.fromPlace}→${r.toPlace} (${r.lengthMm}mm)` }, true];
    }
    if (name === 'search_legrand_catalog') {
      const q = String(args.query || '').trim().toLowerCase();
      const ser = String(args.series || '').trim().toLowerCase();
      const cat = String(args.category || '').trim().toLowerCase();
      const items = (state.legrandCatalog?.catalogItems || []);
      const hits = items.filter(x =>
        (!ser || String(x.series || '').toLowerCase().includes(ser)) &&
        (!cat || String(x.pickerGroup || x.itemKey || '').toLowerCase().includes(cat)) &&
        (!q || String(x.catNo || '').toLowerCase().includes(q) || String(x.desc || '').toLowerCase().includes(q) || String(x.variantTag || '').toLowerCase().includes(q) || String(x.itemKey || '').toLowerCase().includes(q))
      ).slice(0, 30).map(x => ({
        catNo: x.catNo, series: x.series, group: x.pickerGroup || x.itemKey,
        variant: x.variantTag || '', mods: x.mods, mrp: x.mrp, netPrice: x.netPrice,
        desc: x.desc, isDefault: Boolean(x.isDefault),
      }));
      return [{ count: hits.length, items: hits }, false];
    }
    if (name === 'update_control') {
      const patch = {};
      for (const [k, v] of Object.entries(args)) {
        if (k === 'control_name') continue;
        patch[k] = (k === 'slot' && v === 0) ? null : v;
      }
      const r = mutUpdateControl(state, args.control_name, patch);
      return [{ ok: true, control: r.name, deviceSkuOverride: r.deviceSkuOverride || '' }, true];
    }
    if (name === 'bulk_swap_sku') {
      const r = mutBulkSwapSku(state, args.target_cat_no || '', args.scope_type || 'all', args.scope_value || '', args.match_role || 'switch', args.match_value || '', Boolean(args.allow_cross_series));
      return [{ ok: true, ...r }, true];
    }
    if (name === 'auto_balance_phases') return [{ ok: true, ...mutAutoBalancePhases(state, args.filter_db || 'ALL', args.keep_same_board_same_phase ?? true) }, true];
    return [{ error: `Unknown tool '${name}'` }, false];
  }

  function buildSystemInstruction(state, uiContext = {}) {
    const der = computeDerived(state, null);
    const t = der.totals;
    const legDef = state.legrandCatalog?.defaults || {};
    const seriesNames = (state.legrandCatalog?.seriesOptions || []).map(s => s.name);
    return (
      'You are the KT7/2402 Electrical Planning Studio AI Co-Pilot operating on the user\'s LOCAL STAGED DRAFT (Schema v7.4).\n' +
      'Every tool call modifies ONLY the local browser draft. The user reviews the visual diff and clicks Push to Sheet with PIN separately — execute requested draft changes directly unless genuinely ambiguous.\n' +
      'Strictly obey the live AI_Skills rules below (NEVER put commas in Circuit IDs, keep Inverter & Mains Neutrals separate, only DB→Switchboard→Switchboard in Trunk_Hops, remote drops stay in Plan!M, archive via Status=\'Removed\', respect Places!W Series Overrides, Plan!AL:AM & Controls!Y per-module Legrand Cat. No. overrides, and 9M Arteor guard).\n\n' +
      `CURRENT APARTMENT TOTALS: ${t.activeBoards} active boards/boxes, ${t.activeCircuits} final circuits, ${t.activePoints} pts, ` +
      `Connected ${t.connectedKw} kW, Realistic ${t.realisticKw} kW (${t.demandKw} kW @ ${Math.round((state.diversityFactor ?? 0.5) * 100)}% vs ${t.sanctionedLimitKw} kW limit), ` +
      `Inverter ${t.invRealisticKw} kW (${t.invKva} kVA), Est. Core+Legrand BoQ ₹${der.boq.grandTotalCost.toLocaleString('en-IN')}, Errors=${t.errors}, Warnings=${t.warnings}.\n` +
      `LEGRAND v7.3 DEFAULTS: Tier 1 = ${legDef.tier1Series || 'Arteor Advance · Matt Titanium'}, Tier 2 = ${legDef.tier2Series || 'Myrius · White'}, ` +
      `Dimmer = ${legDef.dimmerModel || 'AC52112 1M LED'}, USB-C = ${legDef.usbModel || 'AC3406 2M 30W C+C'}.\n` +
      `SELECTABLE BOARD SERIES (Places!W): ${seriesNames.join(', ')}\n` +
      `USER CURRENT UI VIEW: ${JSON.stringify(uiContext)}\n` +
      `AVAILABLE PRESETS: ${Object.keys(state.lists.presets).join(', ')}\n` +
      `AVAILABLE EQUIPMENT: ${Object.keys(state.equipment).join(', ')}\n\n` +
      `--- FULL LIVE AI_SKILLS TAB ---\n${state.aiSkillsText || ''}`
    );
  }

  return {
    AVAILABLE_MODELS,
    TABLE_SCHEMAS,
    deepClone,
    calcPointName,
    parseRawTabs,
    computeDerived,
    computeSheetDiff,
    revertSingleChange,
    dispatchMutation,
    buildToolsSchema,
    executeTool,
    buildSystemInstruction,
  };
});
