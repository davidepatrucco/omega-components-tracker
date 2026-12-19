// 2.0: archivio delle fatture di acquisto. Non lo vede l'officina.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Fattura = require('../models/Fattura');
const { leggiFattura } = require('../utils/fatture');

const FILES_DIR = () => process.env.FILES_DIR || path.join(__dirname, '..', 'files');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 50 } });
const nomeSicuro = s => (s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').trim().slice(0, 200) || 'senza-nome';
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "MINERVA SRL S.U." e "Minerva srl s.u." sono lo stesso fornitore
const pulisciFornitore = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 120);

router.use(requireAuth, (req, res, next) => (req.user.profilo === 'OFFICINA' ? res.status(403).json({ error: 'non permesso' }) : next()));

async function scriviFile(dir, nome, buffer) {
  const d = path.join(FILES_DIR(), dir);
  await fs.mkdir(d, { recursive: true });
  const ext = path.extname(nome), base = path.basename(nome, ext);
  for (let i = 1; ; i++) {
    const n = i === 1 ? nome : `${base} (${i})${ext}`;
    try { await fs.writeFile(path.join(d, n), buffer, { flag: 'wx' }); return path.join(dir, n); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

// Fornitori e anni con il numero di fatture.
router.get('/fornitori', async (req, res) => {
  const r = await Fattura.aggregate([
    { $match: { cancellato: { $ne: true } } },
    { $group: { _id: { f: '$fornitore', a: '$anno' }, n: { $sum: 1 } } }
  ]);
  const per = new Map();
  for (const x of r) {
    const f = per.get(x._id.f) || { fornitore: x._id.f, fatture: 0, anni: [] };
    f.fatture += x.n;
    f.anni.push({ anno: x._id.a, fatture: x.n });
    per.set(x._id.f, f);
  }
  res.json([...per.values()].map(f => ({ ...f, anni: f.anni.sort((a, b) => (b.anno || 0) - (a.anno || 0)) }))
    .sort((a, b) => b.fatture - a.fatture));
});

// Elenco fatture: ?fornitore= &anno= &q= (cerca anche nel testo letto)
router.get('/', async (req, res) => {
  const filtro = { cancellato: { $ne: true } };
  if (req.query.fornitore !== undefined && req.query.fornitore !== '') filtro.fornitore = req.query.fornitore;
  if (req.query.anno) filtro.anno = Number(req.query.anno);
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q) { const re = new RegExp(escRe(q), 'i'); filtro.$or = [{ nome: re }, { numero: re }, { testo: re }, { 'righe.codice': re }, { 'righe.descrizione': re }]; }
  res.json(await Fattura.find(filtro, { righe: 0 }).sort({ data: -1, createdAt: -1 }).limit(500).lean());
});

// Righe trovate per codice o descrizione articolo, dalla più recente; con l'ultimo prezzo per codice.
router.get('/righe', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (!q) return res.json({ righe: [], ultimi: [] });
  const re = new RegExp(escRe(q), 'i');
  const match = { cancellato: { $ne: true }, $or: [{ 'righe.codice': re }, { 'righe.descrizione': re }] };
  if (req.query.fornitore) match.fornitore = req.query.fornitore;
  if (req.query.anno) match.anno = Number(req.query.anno);
  const fatture = await Fattura.find(match, { fornitore: 1, numero: 1, data: 1, nome: 1, righe: 1 }).sort({ data: -1 }).limit(500).lean();
  const righe = [];
  for (const f of fatture) {
    for (const r of f.righe) {
      if (re.test(r.codice || '') || re.test(r.descrizione || '')) {
        righe.push({ ...r, fatturaId: f._id, fornitore: f.fornitore, numero: f.numero, data: f.data, nome: f.nome });
      }
    }
  }
  righe.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  const ultimi = new Map();
  for (const r of righe) if (r.codice && !ultimi.has(r.codice)) ultimi.set(r.codice, { codice: r.codice, prezzo: r.prezzo, unita: r.unita, data: r.data, fornitore: r.fornitore });
  res.json({ righe: righe.slice(0, 1000), troppe: righe.length > 1000, ultimi: [...ultimi.values()] });
});

// Caricamento: file in "files" (pdf, xml, xml.p7m o altro); fornitore e anno per quelli che non si leggono da soli.
router.post('/carica', upload.array('files'), async (req, res) => {
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'nessun file' });
  const esiti = [];
  for (const f of req.files) {
    const nome = nomeSicuro(path.basename(Buffer.from(f.originalname, 'latin1').toString('utf8')));
    try {
      const sha256 = crypto.createHash('sha256').update(f.buffer).digest('hex');
      const esistente = await Fattura.findOne({ sha256 }, { nome: 1, fornitore: 1 }).lean();
      if (esistente) { esiti.push({ nome, esito: 'doppione', uguale: esistente.nome, id: esistente._id }); continue; }
      const l = await leggiFattura(f.buffer, nome);
      const fornitore = pulisciFornitore(l.fornitore || req.body.fornitore) || 'Da assegnare';
      const data = l.data ? new Date(l.data) : null;
      const anno = data ? data.getUTCFullYear() : (Number(req.body.anno) || null);
      const file = await scriviFile(path.join('_fatture', nomeSicuro(fornitore), String(anno || 'senza-anno')), nome, f.buffer);
      const fa = await Fattura.create({
        fornitore, anno, numero: l.numero || '', data, nome, file, mimetype: f.mimetype, size: f.size, sha256,
        lettura: l.lettura, imponibile: l.imponibile, righe: l.righe, testo: l.testo, caricatoDa: req.user.username
      });
      esiti.push({ nome, esito: 'caricata', id: fa._id, fornitore, anno, numero: fa.numero, lettura: fa.lettura, righe: fa.righe.length });
    } catch (e) {
      esiti.push({ nome, esito: 'errore', errore: e.code === 11000 ? 'doppione' : 'non salvata' });
    }
  }
  res.status(201).json({ esiti });
});

router.get('/:id/file', async (req, res) => {
  let fa = null;
  try { fa = await Fattura.findById(req.params.id).lean(); } catch (e) { fa = null; }
  if (!fa || fa.cancellato) return res.status(404).json({ error: 'fattura non trovata' });
  res.type(fa.mimetype || 'application/octet-stream');
  res.set('Content-Disposition', `${req.query.scarica ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fa.nome)}`);
  res.sendFile(path.join(FILES_DIR(), fa.file), err => { if (err && !res.headersSent) res.status(404).json({ error: 'file mancante' }); });
});

// Correzione a mano di fornitore, anno, numero, data (il file resta dov'è). Cancellazione: solo segnata.
router.patch('/:id', async (req, res) => {
  let fa = null;
  try { fa = await Fattura.findById(req.params.id); } catch (e) { fa = null; }
  if (!fa || fa.cancellato) return res.status(404).json({ error: 'fattura non trovata' });
  if (req.body.fornitore !== undefined) fa.fornitore = pulisciFornitore(req.body.fornitore) || 'Da assegnare';
  if (req.body.anno !== undefined) fa.anno = Number(req.body.anno) || null;
  if (req.body.numero !== undefined) fa.numero = String(req.body.numero).slice(0, 50);
  if (req.body.data !== undefined) fa.data = req.body.data ? new Date(req.body.data) : null;
  if (req.body.cancellato === true) fa.cancellato = true;
  await fa.save();
  res.json(fa);
});

module.exports = router;
