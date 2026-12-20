// 2.0: documenti della commessa. Classificazione, doppioni, permessi dell'officina, file su disco.
const request = require('supertest');
const mongoose = require('mongoose');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { classifica, trovaComponente, estraiTesto } = require('../utils/classifica');

// PDF minimo con una riga di testo (offset della tabella xref calcolati).
function pdfCon(testo) {
  const ogg = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  const flusso = `BT /F1 12 Tf 10 50 Td (${testo}) Tj ET`;
  ogg[3] = `<< /Length ${flusso.length} >>\nstream\n${flusso}\nendstream`;
  let s = '%PDF-1.4\n';
  const off = [];
  ogg.forEach((o, i) => { off.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = s.length;
  s += `xref\n0 ${ogg.length + 1}\n0000000000 65535 f \n` + off.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  s += `trailer\n<< /Size ${ogg.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}

describe('classificazione (regole di Massimo)', () => {
  const c = (nome, percorso, testo = '', letto = true) => classifica({ nome, percorso, testo, letto }).attributo;
  test('prezzi nel testo vincono anche in una cartella di disegni', () => {
    expect(c('LTL01183.pdf', 'Produzione', 'Prezzo unitario 12,50 €')).toBe('GESTIONALE');
  });
  test('regole per tipo e cartella', () => {
    expect(c('pezzo.dwg', '')).toBe('PRODUZIONE');
    expect(c('pezzo.step', 'Cliente')).toBe('PRODUZIONE');
    expect(c('richiesta.pdf', 'RDO/2026')).toBe('RDO');
    expect(c('LTL01183.pdf', 'Disegni')).toBe('PRODUZIONE');
    expect(c('ROTC123.pdf', '')).toBe('PRODUZIONE');
    expect(c('tutto.zip', '')).toBe('GESTIONALE');
    expect(c('ordine.pdf', 'Varie')).toBe('GESTIONALE');
    expect(c('vecchio.doc', '', '', false)).toBe('DA_VERIFICARE');
    expect(c('foto.jpg', '', '', false)).toBe('DA_VERIFICARE');
  });
  test('collegamento al componente: codice di almeno 5 caratteri, vince il più lungo', () => {
    const comp = [{ descrizioneComponente: 'A1' }, { descrizioneComponente: 'LTL0118' }, { descrizioneComponente: 'LTL01183' }];
    expect(trovaComponente('Disegno LTL-01183 rev B.pdf', comp).descrizioneComponente).toBe('LTL01183');
    expect(trovaComponente('A1 piastra.pdf', comp)).toBeNull();
  });
  test('il testo di un pdf si legge', async () => {
    const r = await estraiTesto(pdfCon('Totale documento 100'), 'x.pdf');
    expect(r.letto).toBe(true);
    expect(r.testo).toMatch(/Totale documento/);
  });
});

describe('rotte /api/documenti', () => {
  let mongoServer, app, Commessa, Component, Documento, Notification, uff, off, commessa, comp;
  const auth = t => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongoServer.getUri();
    process.env.JWT_ACCESS_SECRET = 'test-access';
    process.env.JWT_REFRESH_SECRET = 'test-refresh';
    process.env.FILES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-files-'));
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    await mongoose.connect(process.env.MONGO_URI);
    app = require('../server');
    Commessa = require('../models/Commessa');
    Component = require('../models/Component');
    Documento = require('../models/Documento');
    Notification = require('../models/Notification');
    await Documento.syncIndexes();
    const User = require('../models/User');
    const { signAccess } = require('../utils/jwt');
    const u1 = await User.create({ username: 'uff', password: 'x', profilo: 'UFF' });
    const u2 = await User.create({ username: 'luca', password: 'x', profilo: 'OFFICINA' });
    uff = signAccess({ sub: String(u1._id) });
    off = signAccess({ sub: String(u2._id) });
    commessa = await Commessa.create({ code: '342-26', name: 'GefiT' });
    comp = await Component.create({ commessaId: commessa._id, commessaCode: '342-26', commessaName: 'GefiT',
      descrizioneComponente: 'LTL01183', status: '1' });
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
    fs.rmSync(process.env.FILES_DIR, { recursive: true, force: true });
  });

  const carica = (token, files, campi = {}) => {
    let r = request(app).post('/api/documenti/carica').set(auth(token)).field('commessaId', String(commessa._id));
    for (const [k, v] of Object.entries(campi)) r = r.field(k, v);
    for (const f of files) r = r.attach('files', f.buffer, f.nome);
    return r;
  };

  test("import di una cartella: classifica, collega il componente, scrive in cartelle leggibili, riconosce i doppioni", async () => {
    const files = [
      { nome: 'LTL01183 rev B.pdf', buffer: pdfCon('Piastra fori 8') },
      { nome: 'offerta.pdf', buffer: pdfCon('Prezzo unitario 10 EUR') },
      { nome: 'pezzo.dwg', buffer: Buffer.from('dwg finto') }
    ];
    const r = await carica(uff, files, { percorsi: JSON.stringify(['342-26/Disegni/a', '342-26/Disegni/b', '342-26/CAD/c']) }).expect(201);
    const per = Object.fromEntries(r.body.esiti.map(e => [e.nome, e]));
    expect(per['LTL01183 rev B.pdf']).toMatchObject({ esito: 'caricato', attributo: 'PRODUZIONE', componentId: String(comp._id) });
    expect(per['offerta.pdf'].attributo).toBe('GESTIONALE');
    expect(per['pezzo.dwg'].attributo).toBe('PRODUZIONE');
    const doc = await Documento.findById(per['LTL01183 rev B.pdf'].id).lean();
    expect(doc.file).toBe(path.join('GefiT', '2026', '342-26', 'PRODUZIONE', 'LTL01183 rev B.pdf'));
    expect(doc.percorso).toBe('342-26/Disegni');
    expect(fs.existsSync(path.join(process.env.FILES_DIR, doc.file))).toBe(true);

    const r2 = await carica(uff, [{ nome: 'copia.pdf', buffer: pdfCon('Piastra fori 8') }]).expect(201);
    expect(r2.body.esiti[0]).toMatchObject({ esito: 'doppione', uguale: 'LTL01183 rev B.pdf' });
  });

  test("l'officina vede solo PRODUZIONE e OFFICINA, non modifica e non cancella", async () => {
    const tutti = await request(app).get('/api/documenti').query({ commessaId: String(commessa._id) }).set(auth(off)).expect(200);
    expect(tutti.body.length).toBeGreaterThan(0);
    expect(tutti.body.every(d => ['PRODUZIONE', 'OFFICINA'].includes(d.attributo))).toBe(true);
    const gest = await Documento.findOne({ attributo: 'GESTIONALE' });
    await request(app).get(`/api/documenti/${gest._id}`).set(auth(off)).expect(404);
    await request(app).get(`/api/documenti/${gest._id}/file`).set(auth(off)).expect(404);
    await request(app).get('/api/documenti').query({ attributo: 'GESTIONALE' }).set(auth(off)).expect(200)
      .then(r => expect(r.body).toEqual([]));
    const prod = await Documento.findOne({ attributo: 'PRODUZIONE' });
    await request(app).patch(`/api/documenti/${prod._id}`).set(auth(off)).send({ note: 'x' }).expect(403);
    await request(app).delete(`/api/documenti/${prod._id}`).set(auth(off)).expect(403);
  });

  test("foto dell'officina: solo su un componente, attributo OFFICINA, avviso all'ufficio", async () => {
    await carica(off, [{ nome: 'foto.jpg', buffer: Buffer.from('jpg1') }]).expect(403);
    const r = await carica(off, [{ nome: 'foto.jpg', buffer: Buffer.from('jpg1') }],
      { componentId: String(comp._id), note: 'piegata male' }).expect(201);
    expect(r.body.esiti[0]).toMatchObject({ esito: 'caricato', attributo: 'OFFICINA' });
    const d = await Documento.findById(r.body.esiti[0].id).lean();
    expect(d).toMatchObject({ origine: 'officina', note: 'piegata male', caricatoDa: 'luca' });
    expect(await Notification.countDocuments({ title: "Foto dall'officina" })).toBe(1);
    const cont = await request(app).get('/api/documenti/conteggi').set(auth(uff)).expect(200);
    expect(cont.body.find(x => x.componentId === String(comp._id))).toMatchObject({ foto: 1 });
  });

  test("cambio di attributo: il file si sposta nella cartella giusta e resta scritto nel registro", async () => {
    const d = await Documento.findOne({ nome: 'offerta.pdf' });
    const r = await request(app).patch(`/api/documenti/${d._id}`).set(auth(uff))
      .send({ attributo: 'RDO', verificato: true, revisione: 'B' }).expect(200);
    expect(r.body.file).toBe(path.join('GefiT', '2026', '342-26', 'RDO', 'offerta.pdf'));
    expect(fs.existsSync(path.join(process.env.FILES_DIR, r.body.file))).toBe(true);
    expect(fs.existsSync(path.join(process.env.FILES_DIR, d.file))).toBe(false);
    expect(r.body.history.map(h => `${h.note}: ${h.from} → ${h.to}`))
      .toEqual(expect.arrayContaining(['attributo: GESTIONALE → RDO', 'verificato: false → true', 'revisione: — → B']));
    const f = await request(app).get(`/api/documenti/${d._id}/file`).set(auth(uff)).expect(200);
    expect(f.headers['content-type']).toMatch(/pdf/);
  });

  test('cancellato e ricaricato: torna negli elenchi invece di diventare un doppione nascosto', async () => {
    const d = await Documento.findOne({ nome: 'pezzo.dwg' });
    await request(app).delete(`/api/documenti/${d._id}`).set(auth(uff)).expect(200);
    const r = await carica(uff, [{ nome: 'pezzo.dwg', buffer: Buffer.from('dwg finto') }]).expect(201);
    expect(r.body.esiti[0].esito).toBe('ripristinato');
    expect((await Documento.findById(d._id)).cancellato).toBe(false);
  });
});
