// Controllo di parità 1.0 / 2.0: stesse risposte e stessi cambi di stato sulle parti in comune.
// Si lancia con parita.sh, che avvia i due programmi (main su BASE1, tracker-2 su BASE2) su due copie degli stessi dati.
// Differenze ammesse: i campi nuovi della 2.0 (clienteId, anno), gli orari e le correzioni fatte solo nella 2.0 (BIF-199).
const assert = require('assert');
const jwt = require(process.env.BACKEND_DIR + '/node_modules/jsonwebtoken');

const BASE1 = process.env.BASE1, BASE2 = process.env.BASE2;
const token = jwt.sign({ sub: process.env.UTENTE_ID }, process.env.JWT_ACCESS_SECRET, { expiresIn: '1h' });
const NUOVI = new Set(['clienteId', 'anno']);
const ORARI = new Set(['createdAt', 'updatedAt', 'date', 'commessaCreatedAt', 'readAt', 'timestamp', 'generatedAt', 'serverTime', 'uploadedAt']);

async function chiama(base, metodo, url, corpo) {
  const r = await fetch(base + url, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const testo = await r.text();
  let json; try { json = JSON.parse(testo); } catch (e) { json = testo; }
  return { stato: r.status, json };
}

// Toglie campi nuovi e orari; con senzaId toglie anche gli identificativi (oggetti creati durante la prova).
function pulisci(x, senzaId) {
  if (Array.isArray(x)) return x.map(v => pulisci(v, senzaId));
  if (x && typeof x === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(x)) {
      if (NUOVI.has(k) || ORARI.has(k)) continue;
      if (senzaId && (k === '_id' || /Id$/.test(k) || k === '_fetchTimestamp')) continue;
      o[k] = pulisci(v, senzaId);
    }
    return o;
  }
  if (senzaId && typeof x === 'string' && /^[0-9a-f]{24}$/.test(x)) return 'ID'; // identificativi dentro elenchi
  return x;
}

const esiti = [];
async function confronta(nome, metodo, url, corpo, senzaId = false) {
  const [a, b] = await Promise.all([chiama(BASE1, metodo, url, corpo), chiama(BASE2, metodo, url, corpo)]);
  try {
    assert.deepStrictEqual(pulisci(b, senzaId), pulisci(a, senzaId));
    esiti.push(`uguale   ${nome}`);
  } catch (e) {
    esiti.push(`DIVERSO  ${nome}\n${e.message.split('\n').slice(0, 14).join('\n')}`);
  }
  return [a.json, b.json];
}

(async () => {
  // Letture
  const [commesse] = await confronta('GET /api/commesse', 'GET', '/api/commesse');
  await confronta('GET /api/components?pageSize=0', 'GET', '/api/components?pageSize=0');
  await confronta('GET /api/stats', 'GET', '/api/stats');
  await confronta('GET /api/notifications', 'GET', '/api/notifications');
  await confronta('GET /api/notifications/unread-count', 'GET', '/api/notifications/unread-count');
  await confronta('GET /api/treatments', 'GET', '/api/treatments');
  await confronta('GET /api/reports', 'GET', '/api/reports');
  const lista = Array.isArray(commesse) ? commesse : (commesse.items || []);
  for (const c of lista.slice(0, 5)) {
    await confronta(`GET /api/commesse/${c.code}`, 'GET', `/api/commesse/${c._id}`);
    await confronta(`GET /api/components/commessa/${c.code}`, 'GET', `/api/components/commessa/${c._id}`);
  }

  // Scritture: stessa sequenza sui due programmi, confrontando le risposte senza identificativi
  const [c1, c2] = await confronta('POST /api/commesse', 'POST', '/api/commesse', { code: '999-26', name: 'Parità', note: 'prova' }, true);
  const crea = async (base, commessaId) => (await chiama(base, 'POST', '/api/components', {
    commessaId, descrizioneComponente: 'PARITA0001', componentNotes: 'prova', qty_t: 2, trattamenti: ['bru'], status: '1',
  })).json;
  const k1 = await crea(BASE1, c1._id), k2 = await crea(BASE2, c2._id);
  const passi = [
    ['2', {}], ['3', {}], ['4:bru:PREP', {}], ['4:bru:IN', {}],
    ['4:bru:ARR', { ddtNumber: '1187', ddtDate: '2026-12-01' }],
    ['6', { ddtNumber: '412', ddtDate: '2026-12-05' }],
  ];
  for (const [to, ddt] of passi) {
    const [a, b] = await Promise.all([
      chiama(BASE1, 'POST', '/api/changestatus', { componentId: k1._id, to, note: 'parità', ...ddt }),
      chiama(BASE2, 'POST', '/api/changestatus', { componentId: k2._id, to, note: 'parità', ...ddt }),
    ]);
    // Differenza voluta (BIF-199, corretto solo nella 2.0): dopo "6" la 1.0 torna da sola a "5", la 2.0 resta "6".
    if (to === '6' && a.json.newStatus === '5' && b.json.newStatus === '6') {
      esiti.push('voluto   cambio stato → 6: la 1.0 torna a 5 (BIF-199), la 2.0 resta 6');
      continue;
    }
    try {
      assert.deepStrictEqual(pulisci(b, true), pulisci(a, true));
      esiti.push(`uguale   cambio stato → ${to} (risultato: ${a.json.newStatus})`);
    } catch (e) {
      esiti.push(`DIVERSO  cambio stato → ${to}\n${e.message.split('\n').slice(0, 14).join('\n')}`);
    }
  }
  const [b1, b2] = [await crea(BASE1, c1._id), await crea(BASE2, c2._id)];
  const [x, y] = await Promise.all([
    chiama(BASE1, 'POST', '/api/components/bulk-status-change', { componentIds: [b1._id, k1._id], newStatus: '2', note: 'blocco' }),
    chiama(BASE2, 'POST', '/api/components/bulk-status-change', { componentIds: [b2._id, k2._id], newStatus: '2', note: 'blocco' }),
  ]);
  try { assert.deepStrictEqual(pulisci(y, true), pulisci(x, true)); esiti.push('uguale   spostamento in blocco → 2'); }
  catch (e) { esiti.push(`DIVERSO  spostamento in blocco\n${e.message.split('\n').slice(0, 14).join('\n')}`); }
  // Stato finale: solo il componente senza il passaggio a 6 (quello con il 6 differisce per BIF-199, voluto).
  const soloBlocco = r => ({ ...r, json: (Array.isArray(r.json) ? r.json : []).filter(c => c._id !== k1._id && c._id !== k2._id) });
  const fin = (await Promise.all([chiama(BASE1, 'GET', `/api/components/commessa/${c1._id}`), chiama(BASE2, 'GET', `/api/components/commessa/${c2._id}`)])).map(soloBlocco);
  try { assert.strictEqual(fin[0].json.length, 1); assert.deepStrictEqual(pulisci(fin[1], true), pulisci(fin[0], true)); esiti.push('uguale   stato e cronologia finali del componente spostato in blocco'); }
  catch (e) { esiti.push(`DIVERSO  stato e cronologia finali\n${e.message.split('\n').slice(0, 14).join('\n')}`); }

  console.log(esiti.join('\n'));
  const diversi = esiti.filter(e => e.startsWith('DIVERSO')).length;
  const voluti = esiti.filter(e => e.startsWith('voluto')).length;
  console.log(`\n${esiti.length - diversi - voluti} uguali, ${voluti} differenze volute, ${diversi} diversi`);
  process.exit(diversi ? 1 : 0);
})().catch(e => { console.error('errore:', e.message); process.exit(2); });
