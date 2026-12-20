// 2.0: archivio documenti (ricerca per nome e contenuto, filtri, cestino) e disegno DXF per il visualizzatore.
const request = require('supertest');
const mongoose = require('mongoose');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');

// PDF minimo con una riga di testo (offset della tabella xref calcolati).
function pdfCon(testo) {
  const ogg = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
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

let mongoServer, app, uff, off, Documento, c1, c2, gefit;
const auth = t => ({ Authorization: `Bearer ${t}` });
const carica = (token, commessa, files, campi = {}) => {
  let r = request(app).post('/api/documenti/carica').set(auth(token)).field('commessaId', String(commessa._id));
  for (const [k, v] of Object.entries(campi)) r = r.field(k, v);
  for (const f of files) r = r.attach('files', f.buffer, f.nome);
  return r;
};
const cerca = (token, query) => request(app).get('/api/documenti/archivio').query(query).set(auth(token)).expect(200).then(r => r.body);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongoServer.getUri();
  process.env.JWT_ACCESS_SECRET = 'test-access';
  process.env.JWT_REFRESH_SECRET = 'test-refresh';
  process.env.FILES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-archivio-'));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(process.env.MONGO_URI);
  app = require('../server');
  Documento = require('../models/Documento');
  await Documento.syncIndexes();
  const User = require('../models/User');
  const Commessa = require('../models/Commessa');
  const { signAccess } = require('../utils/jwt');
  uff = signAccess({ sub: String((await User.create({ username: 'uff', password: 'x', profilo: 'UFF' }))._id) });
  off = signAccess({ sub: String((await User.create({ username: 'luca', password: 'x', profilo: 'OFFICINA' }))._id) });
  c1 = await Commessa.create({ code: '342-26', name: 'GefiT' });
  c2 = await Commessa.create({ code: '210-25', name: 'Bobst' });
  gefit = c1.clienteId;
  await carica(uff, c1, [
    { nome: 'A-1002_staffa.pdf', buffer: pdfCon('Staffa piegata, tolleranza fori 0,1') },
    { nome: 'conferma.pdf', buffer: pdfCon('Prezzo unitario 4,20 EUR staffa') },
    { nome: 'pezzo.dxf', buffer: Buffer.from('0\nSECTION\n0\nEOF\n') },
    { nome: 'vecchio.dwg', buffer: Buffer.from('AC1027 finto') }
  ], { percorsi: JSON.stringify(['342-26/Disegni/a', '342-26/Amministrazione/b', '342-26/CAD/c', '342-26/CAD/d']) }).expect(201);
  await carica(uff, c2, [{ nome: 'disegno 210.pdf', buffer: pdfCon('Supporto saldato staffa') }],
    { percorsi: JSON.stringify(['210-25/Produzione/x']) }).expect(201);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  fs.rmSync(process.env.FILES_DIR, { recursive: true, force: true });
});

describe('archivio documenti', () => {
  test('ricerca nel nome e dentro il testo, con cliente, commessa e dove è stata trovata', async () => {
    const r = await cerca(uff, { q: 'staffa' });
    const per = Object.fromEntries(r.risultati.map(d => [d.nome, d]));
    expect(Object.keys(per).sort()).toEqual(['A-1002_staffa.pdf', 'conferma.pdf', 'disegno 210.pdf']);
    expect(per['A-1002_staffa.pdf']).toMatchObject({ dove: 'nome del file', cliente: 'GefiT', commessaCode: '342-26' });
    expect(per['conferma.pdf'].dove).toMatch(/staffa/);
    expect(per['disegno 210.pdf'].cliente).toBe('Bobst');
    expect(r.risultati.every(d => d.testo === undefined)).toBe(true);
  });

  test('filtri: cliente, anno, attributo', async () => {
    expect((await cerca(uff, { q: 'staffa', clienteId: String(gefit) })).risultati).toHaveLength(2);
    expect((await cerca(uff, { anno: 2025 })).risultati.map(d => d.nome)).toEqual(['disegno 210.pdf']);
    expect((await cerca(uff, { q: 'staffa', attributo: 'GESTIONALE' })).risultati.map(d => d.nome)).toEqual(['conferma.pdf']);
  });

  test("l'officina non apre la cartella Azure di Vedi Files", async () => {
    await request(app).get('/api/files').set(auth(off)).expect(403);
    await request(app).get('/api/files/qualcosa.pdf').set(auth(off)).expect(403);
  });

  test("l'officina non trova i documenti gestionali, nemmeno cercandoli nel testo", async () => {
    const r = await cerca(off, { q: 'prezzo' });
    expect(r.risultati).toEqual([]);
    expect((await cerca(off, { q: 'staffa' })).risultati.every(d => ['PRODUZIONE', 'OFFICINA'].includes(d.attributo))).toBe(true);
    expect((await cerca(off, { attributo: 'GESTIONALE' })).risultati).toEqual([]);
  });

  test('collaudo e cestino con ripristino', async () => {
    const d = await Documento.findOne({ nome: 'A-1002_staffa.pdf' });
    await request(app).patch(`/api/documenti/${d._id}`).set(auth(uff)).send({ collaudo: 'Fatto' }).expect(200);
    expect((await cerca(uff, { collaudo: 'Fatto' })).risultati.map(x => x.nome)).toEqual(['A-1002_staffa.pdf']);
    await request(app).delete(`/api/documenti/${d._id}`).set(auth(uff)).expect(200);
    expect((await cerca(uff, { q: 'A-1002' })).risultati).toEqual([]);
    expect((await cerca(uff, { cestino: '1' })).risultati.map(x => x.nome)).toEqual(['A-1002_staffa.pdf']);
    expect((await cerca(off, { cestino: '1' })).risultati.map(x => x.nome)).not.toContain('A-1002_staffa.pdf');
    await request(app).post(`/api/documenti/${d._id}/ripristina`).set(auth(off)).expect(403);
    await request(app).post(`/api/documenti/${d._id}/ripristina`).set(auth(uff)).expect(200);
    expect((await cerca(uff, { q: 'A-1002' })).risultati).toHaveLength(1);
  });
});

describe('disegno DXF per il visualizzatore', () => {
  const finto = path.join(os.tmpdir(), `dwg2dxf-finto-${process.pid}.sh`);
  beforeAll(() => {
    // convertitore finto: scrive un DXF e conta le chiamate
    fs.writeFileSync(finto, `#!/bin/sh\necho x >> "${finto}.chiamate"\nwhile [ "$1" != "-o" ]; do shift; done\nprintf '0\\nSECTION\\n0\\nEOF\\n' > "$2"\n`, { mode: 0o755 });
  });
  afterAll(() => { fs.rmSync(finto, { force: true }); fs.rmSync(`${finto}.chiamate`, { force: true }); delete process.env.DWG2DXF; });

  test('un DXF si manda così com\'è', async () => {
    const d = await Documento.findOne({ nome: 'pezzo.dxf' });
    const r = await request(app).get(`/api/documenti/${d._id}/dxf`).set(auth(uff)).expect(200);
    expect(r.text || r.body.toString()).toContain('SECTION');
  });

  test('un DWG si converte una volta e poi si usa la copia', async () => {
    process.env.DWG2DXF = finto;
    const d = await Documento.findOne({ nome: 'vecchio.dwg' });
    await request(app).get(`/api/documenti/${d._id}/dxf`).set(auth(uff)).expect(200);
    await request(app).get(`/api/documenti/${d._id}/dxf`).set(auth(uff)).expect(200);
    expect(fs.readFileSync(`${finto}.chiamate`, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  test('senza convertitore: errore chiaro, nessuna copia rotta', async () => {
    process.env.DWG2DXF = '/non/esiste/dwg2dxf';
    const d = await Documento.create({ commessaId: c1._id, nome: 'altro.dwg', file: 'x/altro.dwg', sha256: 'nuovo', attributo: 'PRODUZIONE' });
    const r = await request(app).get(`/api/documenti/${d._id}/dxf`).set(auth(uff)).expect(422);
    expect(r.body.dettaglio).toBe('convertitore non installato');
    expect(fs.existsSync(path.join(process.env.FILES_DIR, '_cache', 'dxf', 'nuovo.dxf'))).toBe(false);
  });
});

describe('nuova revisione, cestino dalla scheda, ricerca nella commessa', () => {
  test('la revisione di prima resta consultabile, la nuova va verificata e si cerca nel suo testo', async () => {
    const d = await Documento.findOne({ nome: 'A-1002_staffa.pdf' });
    await request(app).patch(`/api/documenti/${d._id}`).set(auth(uff)).send({ revisione: 'A', verificato: true }).expect(200);
    const nuovo = pdfCon('Rev B quota 42 ritoccata');
    const rev = (r, buf, nome) => r.post(`/api/documenti/${d._id}/revisione`).field('revisione', 'B').attach('file', buf, nome);
    await rev(request(app), nuovo, 'A-1002_staffa_B.pdf').set(auth(off)).expect(403);
    const r = await rev(request(app), nuovo, 'A-1002_staffa_B.pdf').set(auth(uff)).expect(200);
    expect(r.body).toMatchObject({ nome: 'A-1002_staffa_B.pdf', revisione: 'B', verificato: false });
    expect(r.body.versioni).toHaveLength(1);
    expect(r.body.versioni[0]).toMatchObject({ nome: 'A-1002_staffa.pdf', revisione: 'A' });
    expect(r.body.testo).toBeUndefined();
    const ora = await request(app).get(`/api/documenti/${d._id}/file`).set(auth(uff)).expect(200);
    const prima = await request(app).get(`/api/documenti/${d._id}/file`).query({ versione: 0 }).set(auth(uff)).expect(200);
    expect(Buffer.compare(ora.body, nuovo)).toBe(0);
    expect(prima.body.toString('latin1')).toContain('tolleranza fori');
    await request(app).get(`/api/documenti/${d._id}/file`).query({ versione: 5 }).set(auth(uff)).expect(404);
    expect((await cerca(uff, { q: 'quota 42' })).risultati.map(x => x.nome)).toEqual(['A-1002_staffa_B.pdf']);
    expect((await cerca(uff, { q: 'tolleranza fori' })).risultati).toEqual([]);
    // lo stesso file di un altro documento della commessa: rifiutato
    await rev(request(app), pdfCon('Prezzo unitario 4,20 EUR staffa'), 'copia.pdf').set(auth(uff)).expect(409);
  });

  test('ricerca dentro una sola commessa', async () => {
    expect((await cerca(uff, { q: 'staffa' })).risultati.map(x => x.nome)).toContain('disegno 210.pdf');
    const r = await cerca(uff, { q: 'staffa', commessaId: String(c1._id) });
    expect(r.risultati.map(x => x.nome).sort()).toEqual(['A-1002_staffa_B.pdf', 'conferma.pdf']);
  });

  test('clienti: documenti, da verificare e avanzamento per commessa; nuovo cliente', async () => {
    const Component = require('../models/Component');
    const base = { commessaId: c2._id, commessaCode: c2.code, commessaName: c2.name, descrizioneComponente: 'X' };
    await Component.create([{ ...base, status: '6' }, { ...base, status: '6' }, { ...base, status: '3' }, { ...base, status: '6', cancellato: true }]);
    await carica(uff, c2, [{ nome: 'appunti.txt', buffer: Buffer.from('qualcosa') }]).expect(201);
    const bobst = (await request(app).get('/api/clienti').set(auth(uff)).expect(200)).body.find(c => c.nome === 'Bobst');
    const [m] = (await request(app).get(`/api/clienti/${bobst._id}/commesse`).query({ anno: 2025 }).set(auth(uff)).expect(200)).body;
    expect(m).toMatchObject({ code: '210-25', documenti: 2, daVerificare: 1, componenti: 3, spediti: 2 });
    const mOff = (await request(app).get(`/api/clienti/${bobst._id}/commesse`).query({ anno: 2025 }).set(auth(off)).expect(200)).body[0];
    expect(mOff).toMatchObject({ documenti: 1, daVerificare: 0 });

    await request(app).post('/api/clienti').set(auth(off)).send({ nome: 'Nuovo Srl' }).expect(403);
    await request(app).post('/api/clienti').set(auth(uff)).send({ nome: '  ' }).expect(400);
    await request(app).post('/api/clienti').set(auth(uff)).send({ nome: 'Nuovo  Srl' }).expect(201);
    await request(app).post('/api/clienti').set(auth(uff)).send({ nome: 'nuovo srl' }).expect(409);
    const nuovo = (await request(app).get('/api/clienti').set(auth(uff))).body.find(c => c.nome === 'Nuovo Srl');
    expect(nuovo).toMatchObject({ commesse: 0, anni: [] });
  });
});
