// 2.0: archivio fatture di acquisto. Lettura delle righe (XML fattura elettronica e stampa pdf standard) e rotte.
const request = require('supertest');
const mongoose = require('mongoose');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { leggiXml, leggiPdfStandard } = require('../utils/fatture');

const XML = (numero, data, righe) => `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
 <FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><Anagrafica><Denominazione>VITERIA ROSSI SRL</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore></FatturaElettronicaHeader>
 <FatturaElettronicaBody>
  <DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Data>${data}</Data><Numero>${numero}</Numero></DatiGeneraliDocumento></DatiGenerali>
  <DatiBeniServizi>${righe.map(([c, d, q, p]) => `
   <DettaglioLinee><NumeroLinea>1</NumeroLinea><CodiceArticolo><CodiceTipo>FORN</CodiceTipo><CodiceValore>${c}</CodiceValore></CodiceArticolo>
    <Descrizione>${d}</Descrizione><Quantita>${q}</Quantita><UnitaMisura>PZ</UnitaMisura><PrezzoUnitario>${p}</PrezzoUnitario><PrezzoTotale>${(q * p).toFixed(2)}</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee>`).join('')}
   <DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>${righe.reduce((t, r) => t + r[2] * r[3], 0).toFixed(2)}</ImponibileImporto></DatiRiepilogo>
  </DatiBeniServizi>
 </FatturaElettronicaBody>
</p:FatturaElettronica>`;

describe('lettura delle fatture', () => {
  test('XML della fattura elettronica: fornitore, numero, data, righe', () => {
    const r = leggiXml(Buffer.from(XML('A/15', '2026-11-04', [['TCEI M8x20', 'Vite testa cilindrica', 500, 0.12], ['DADO M8', 'Dado esagonale', 1000, 0.03]])));
    expect(r).toMatchObject({ lettura: 'xml', fornitore: 'VITERIA ROSSI SRL', numero: 'A/15', data: '2026-11-04', imponibile: 90 });
    expect(r.righe).toEqual([
      expect.objectContaining({ codice: 'TCEI M8x20', descrizione: 'Vite testa cilindrica', quantita: 500, prezzo: 0.12, unita: 'PZ' }),
      expect.objectContaining({ codice: 'DADO M8', quantita: 1000, prezzo: 0.03 })
    ]);
  });

  test('stampa pdf standard: codici spezzati, unità mancante, descrizione su più righe', () => {
    const testo = [
      'Cedente/prestatore (fornitore)', 'Identificativo fiscale ai fini IVA: IT00000000000', 'Denominazione: MINERVA SRL S.U.',
      'Tipologia documento Art. 73 Numero documento Data documento Codice destinatario', 'TD24 fattura differita di cui', '7 30-01-2025 W7YVJK9',
      'Cod. articolo Descrizione Quantità Prezzo unitario UM', 'Sconto o', 'magg.', '%IVA Prezzo totale',
      'Rif. DDT N. 12 del 08/01/2025', 'DDT 12 del 08-01-2025',
      'LTL01376 (cod. del', 'Forn.)', 'CARTER FRONTALE FE 15/10 1,00 90,00 PZ 22,00 90,00',
      'LDT000.01C0057_0', '0 (cod. del Forn.)', 'SUPPORTO SALDATO 6,00 48,00 PZ 22,00 288,00',
      'TT303135_7 (cod.', 'del Forn.)', 'LASER FE 150/10 3,00 16,00 PZ 22,00 48,00',
      'ROTC00255611_00', '(cod. del Forn.)', 'LAMIERA AISI304 50/10 (senza svas e', 'senza smusso)', '1,00 11,00 PZ 22,00 11,00',
      'LASER AISI304 60/10 45X310 2,00 8,00 22,00 16,00',
      'RIEPILOGHI IVA E TOTALI', 'Arr. Totale imponibile Totale imposta', 'I (esigibilità immediata)', 'IVA 22%', '22,00 453,00 99,66'
    ].join('\n');
    const r = leggiPdfStandard(testo);
    expect(r).toMatchObject({ fornitore: 'MINERVA SRL S.U.', numero: '7', data: '2025-01-30', imponibile: 453 });
    expect(r.righe.map(x => [x.codice, x.quantita, x.prezzo])).toEqual([
      ['LTL01376', 1, 90], ['LDT000.01C0057_00', 6, 48], ['TT303135_7', 3, 16], ['ROTC00255611_00', 1, 11], ['', 2, 8]
    ]);
    expect(r.righe[3].descrizione).toBe('LAMIERA AISI304 50/10 (senza svas e senza smusso)');
    expect(r.righe[4].unita).toBe('');
    expect(r.righe.reduce((t, x) => t + x.totale, 0)).toBe(r.imponibile);
  });

  test('un pdf qualsiasi non viene letto come fattura', () => {
    expect(leggiPdfStandard('Preventivo\nTotale 100,00')).toBeNull();
  });
});

describe('rotte /api/fatture', () => {
  let mongoServer, app, uff, off;
  const auth = t => ({ Authorization: `Bearer ${t}` });
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongoServer.getUri();
    process.env.JWT_ACCESS_SECRET = 'test-access';
    process.env.JWT_REFRESH_SECRET = 'test-refresh';
    process.env.FILES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-fatture-'));
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    await mongoose.connect(process.env.MONGO_URI);
    app = require('../server');
    await require('../models/Fattura').syncIndexes();
    const User = require('../models/User');
    const { signAccess } = require('../utils/jwt');
    uff = signAccess({ sub: String((await User.create({ username: 'uff', password: 'x', profilo: 'UFF' }))._id) });
    off = signAccess({ sub: String((await User.create({ username: 'luca', password: 'x', profilo: 'OFFICINA' }))._id) });
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
    fs.rmSync(process.env.FILES_DIR, { recursive: true, force: true });
  });

  test('caricamento: righe lette dall\'XML, doppioni riconosciuti, file non leggibile in archivio con il fornitore indicato', async () => {
    const r = await request(app).post('/api/fatture/carica').set(auth(uff))
      .attach('files', Buffer.from(XML('A/15', '2026-11-04', [['TCEI M8x20', 'Vite testa cilindrica', 500, 0.12]])), 'fattura15.xml')
      .attach('files', Buffer.from(XML('A/02', '2025-03-01', [['TCEI M8x20', 'Vite TCEI zincata', 800, 0.10]])), 'fattura02.xml')
      .attach('files', Buffer.from('scansione'), 'scansione.pdf')
      .field('fornitore', 'Lamiere Bianchi').field('anno', '2024')
      .expect(201);
    expect(r.body.esiti.map(e => [e.nome, e.esito, e.fornitore, e.anno, e.lettura, e.righe])).toEqual([
      ['fattura15.xml', 'caricata', 'VITERIA ROSSI SRL', 2026, 'xml', 1],
      ['fattura02.xml', 'caricata', 'VITERIA ROSSI SRL', 2025, 'xml', 1],
      ['scansione.pdf', 'caricata', 'Lamiere Bianchi', 2024, 'nessuna', 0]
    ]);
    const doppio = await request(app).post('/api/fatture/carica').set(auth(uff))
      .attach('files', Buffer.from(XML('A/15', '2026-11-04', [['TCEI M8x20', 'Vite testa cilindrica', 500, 0.12]])), 'copia.xml').expect(201);
    expect(doppio.body.esiti[0]).toMatchObject({ esito: 'doppione', uguale: 'fattura15.xml' });
    expect(fs.existsSync(path.join(process.env.FILES_DIR, '_fatture', 'VITERIA ROSSI SRL', '2026', 'fattura15.xml'))).toBe(true);
  });

  test('fornitori e anni con i conteggi', async () => {
    const r = await request(app).get('/api/fatture/fornitori').set(auth(uff)).expect(200);
    expect(r.body[0]).toMatchObject({ fornitore: 'VITERIA ROSSI SRL', fatture: 2, anni: [{ anno: 2026, fatture: 1 }, { anno: 2025, fatture: 1 }] });
  });

  test('righe per codice articolo, dalla più recente, con l\'ultimo prezzo', async () => {
    const r = await request(app).get('/api/fatture/righe').query({ q: 'tcei' }).set(auth(uff)).expect(200);
    expect(r.body.righe.map(x => [x.numero, x.quantita, x.prezzo])).toEqual([['A/15', 500, 0.12], ['A/02', 800, 0.1]]);
    expect(r.body.ultimi).toEqual([expect.objectContaining({ codice: 'TCEI M8x20', prezzo: 0.12 })]);
    const f = await request(app).get('/api/fatture').query({ fornitore: 'VITERIA ROSSI SRL', anno: 2025 }).set(auth(uff)).expect(200);
    expect(f.body.map(x => x.numero)).toEqual(['A/02']);
  });

  test("l'officina non vede le fatture", async () => {
    await request(app).get('/api/fatture/fornitori').set(auth(off)).expect(403);
    await request(app).get('/api/fatture/righe').query({ q: 'tcei' }).set(auth(off)).expect(403);
  });
});
