// 2.0: documenti della commessa (disegni, RDO, documenti gestionali, foto dell'officina).
// I file stanno su disco in cartelle leggibili: FILES_DIR/<cliente>/<anno>/<commessa>/<attributo>/<nome>.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const multer = require('multer');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Documento = require('../models/Documento');
const Commessa = require('../models/Commessa');
const Cliente = require('../models/Cliente');
const Component = require('../models/Component');
const { estraiTesto, classifica, trovaComponente } = require('../utils/classifica');
const { createNotificationForProfiles } = require('../utils/notificationUtils');

const FILES_DIR = () => process.env.FILES_DIR || path.join(__dirname, '..', 'files');
const VISTI_DA_OFFICINA = ['PRODUZIONE', 'OFFICINA'];
// ponytail: file in memoria fino a 100 MB l'uno; le pagine mandano l'import di una cartella a gruppi di pochi file.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024, files: 50 } });

const officina = req => req.user.profilo === 'OFFICINA';
const puoVedere = (req, doc) => !officina(req) || VISTI_DA_OFFICINA.includes(doc.attributo);
const nomeSicuro = s => (s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').trim().slice(0, 200) || 'senza-nome';

async function cartellaDi(commessa, attributo) {
  const cliente = commessa.clienteId ? await Cliente.findById(commessa.clienteId).lean() : null;
  return path.join(nomeSicuro(cliente ? cliente.nome : 'senza-cliente'), String(commessa.anno || 'senza-anno'),
    nomeSicuro(commessa.code), attributo);
}

// Scrive il file senza sovrascrivere: se il nome c'è già aggiunge " (2)", " (3)"...
async function scriviFile(relCartella, nome, buffer) {
  const dir = path.join(FILES_DIR(), relCartella);
  await fs.mkdir(dir, { recursive: true });
  const ext = path.extname(nome), base = path.basename(nome, ext);
  for (let i = 1; ; i++) {
    const n = i === 1 ? nome : `${base} (${i})${ext}`;
    try {
      await fs.writeFile(path.join(dir, n), buffer, { flag: 'wx' });
      return path.join(relCartella, n);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

async function spostaFile(doc, commessa, attributo) {
  const nuovaCartella = await cartellaDi(commessa, attributo);
  const vecchio = path.join(FILES_DIR(), doc.file);
  const buffer = await fs.readFile(vecchio);
  const nuovo = await scriviFile(nuovaCartella, path.basename(doc.file), buffer);
  await fs.unlink(vecchio);
  return nuovo;
}

const senzaStoria = { history: 0 };

// Elenco: ?commessaId= &componentId= &attributo=
router.get('/', requireAuth, async (req, res) => {
  const q = { cancellato: { $ne: true } };
  for (const k of ['commessaId', 'componentId', 'attributo']) if (req.query[k]) q[k] = req.query[k];
  if (officina(req)) {
    if (q.attributo && !VISTI_DA_OFFICINA.includes(q.attributo)) return res.json([]);
    q.attributo = q.attributo || { $in: VISTI_DA_OFFICINA };
  }
  try {
    res.json(await Documento.find(q, senzaStoria).sort({ createdAt: -1 }).lean());
  } catch (e) {
    res.status(400).json({ error: 'richiesta non valida' });
  }
});

// Numero di documenti per componente, per la colonna "Disegno e foto" di Lavorazioni.
router.get('/conteggi', requireAuth, async (req, res) => {
  const match = { cancellato: { $ne: true }, componentId: { $ne: null } };
  if (officina(req)) match.attributo = { $in: VISTI_DA_OFFICINA };
  const r = await Documento.aggregate([
    { $match: match },
    { $group: { _id: '$componentId', documenti: { $sum: 1 }, foto: { $sum: { $cond: [{ $eq: ['$origine', 'officina'] }, 1, 0] } } } }
  ]);
  res.json(r.map(x => ({ componentId: x._id, documenti: x.documenti, foto: x.foto })));
});

// Archivio: ricerca su tutti i documenti, per nome e dentro il testo letto dal file.
// ?q= &clienteId= &anno= &attributo= &collaudo= (valore, o "nessuno") &cestino=1 (solo i cancellati)
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function frammento(testo, q) {
  const i = testo.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return '';
  const da = Math.max(0, i - 40), a = Math.min(testo.length, i + q.length + 40);
  return (da > 0 ? '…' : '') + testo.slice(da, a).replace(/\s+/g, ' ').trim() + (a < testo.length ? '…' : '');
}
router.get('/archivio', requireAuth, async (req, res) => {
  const { commessaId, clienteId, anno, attributo, collaudo, cestino } = req.query;
  const q = String(req.query.q || '').trim().slice(0, 100);
  const filtro = { cancellato: cestino === '1' && !officina(req) ? true : { $ne: true } };
  if (attributo) filtro.attributo = attributo;
  if (officina(req)) {
    if (attributo && !VISTI_DA_OFFICINA.includes(attributo)) return res.json({ risultati: [], troppi: false });
    filtro.attributo = attributo || { $in: VISTI_DA_OFFICINA };
  }
  if (collaudo) filtro.collaudo = collaudo === 'nessuno' ? '' : collaudo;
  try {
    if (commessaId) filtro.commessaId = commessaId;
    else if (clienteId || anno) {
      const cq = {};
      if (clienteId) cq.clienteId = clienteId;
      if (anno) cq.anno = Number(anno);
      filtro.commessaId = { $in: (await Commessa.find(cq, { _id: 1 }).lean()).map(c => c._id) };
    }
    const re = q ? new RegExp(escRe(q), 'i') : null;
    // ponytail: ricerca con espressione regolare su tutti i documenti; indice di testo se diventano decine di migliaia
    if (re) filtro.$or = [{ nome: re }, { testo: re }];
    const docs = await Documento.find(filtro).select(re ? '-history +testo' : '-history').sort({ createdAt: -1 }).limit(201).lean();
    const commesse = new Map((await Commessa.find({ _id: { $in: docs.map(d => d.commessaId) } }, { code: 1, name: 1, clienteId: 1 }).lean())
      .map(c => [String(c._id), c]));
    const clienti = new Map((await Cliente.find({ _id: { $in: [...commesse.values()].map(c => c.clienteId).filter(Boolean) } }).lean())
      .map(c => [String(c._id), c.nome]));
    res.json({
      troppi: docs.length > 200,
      risultati: docs.slice(0, 200).map(({ testo, ...d }) => {
        const c = commesse.get(String(d.commessaId)) || {};
        return { ...d, commessaCode: c.code, cliente: clienti.get(String(c.clienteId)) || c.name,
          dove: !re ? '' : re.test(d.nome) ? 'nome del file' : frammento(testo || '', q) };
      })
    });
  } catch (e) {
    res.status(400).json({ error: 'richiesta non valida' });
  }
});

// Ripristino dal cestino.
router.post('/:id/ripristina', requireAuth, async (req, res) => {
  if (officina(req)) return res.status(403).json({ error: 'non permesso' });
  let doc = null;
  try { doc = await Documento.findById(req.params.id); } catch (e) { doc = null; }
  if (!doc || !doc.cancellato) return res.status(404).json({ error: 'documento non nel cestino' });
  doc.cancellato = false;
  doc.history.push({ from: 'cancellato', to: 'ripristinato', user: req.user.username });
  await doc.save();
  res.json(doc);
});

// Caricamento: campi commessaId, componentId (facoltativo), percorsi (JSON, uno per file), file in "files".
router.post('/carica', requireAuth, upload.array('files'), async (req, res) => {
  const { commessaId, componentId } = req.body;
  if (!commessaId || !req.files || !req.files.length) return res.status(400).json({ error: 'commessaId e file richiesti' });
  if (officina(req) && !componentId) return res.status(403).json({ error: "l'officina carica foto solo su un componente" });

  let commessa;
  try { commessa = await Commessa.findById(commessaId).lean(); } catch (e) { commessa = null; }
  if (!commessa) return res.status(404).json({ error: 'commessa non trovata' });
  const componenti = await Component.find({ commessaId: commessa._id, cancellato: { $ne: true } }, { descrizioneComponente: 1 }).lean();
  if (componentId && !componenti.some(c => String(c._id) === String(componentId))) {
    return res.status(400).json({ error: 'componente non della commessa' });
  }
  let percorsi = [];
  try { percorsi = JSON.parse(req.body.percorsi || '[]'); } catch (e) { percorsi = []; }
  const daOfficina = officina(req) || req.body.origine === 'officina';

  const esiti = [];
  for (const [i, f] of req.files.entries()) {
    // multer legge i nomi come latin1: si ricostruisce l'UTF-8 (lettere accentate)
    const nome = nomeSicuro(path.basename(Buffer.from(f.originalname, 'latin1').toString('utf8')));
    const percorso = path.dirname(percorsi[i] || '').replace(/^\.$/, '');
    try {
      const sha256 = crypto.createHash('sha256').update(f.buffer).digest('hex');
      const esistente = await Documento.findOne({ commessaId: commessa._id, sha256 }, { nome: 1, cancellato: 1 }).lean();
      if (esistente && esistente.cancellato) {
        // era stato cancellato: lo si rimette negli elenchi invece di crearne un secondo
        await Documento.updateOne({ _id: esistente._id }, { $set: { cancellato: false },
          $push: { history: { from: 'cancellato', to: 'ripristinato', user: req.user.username, date: new Date() } } });
        esiti.push({ nome, esito: 'ripristinato', uguale: esistente.nome, id: esistente._id });
        continue;
      }
      if (esistente) { esiti.push({ nome, esito: 'doppione', uguale: esistente.nome, id: esistente._id }); continue; }

      const letto = daOfficina ? { testo: '' } : await estraiTesto(f.buffer, nome);
      const c = daOfficina
        ? { attributo: 'OFFICINA', motivo: "Caricato dall'officina" }
        : classifica({ nome, percorso, ...letto });
      const comp = componentId ? { _id: componentId } : trovaComponente(nome, componenti);
      const file = await scriviFile(await cartellaDi(commessa, c.attributo), nome, f.buffer);
      const doc = await Documento.create({
        commessaId: commessa._id, componentId: comp ? comp._id : null, nome, percorso, file,
        mimetype: f.mimetype, size: f.size, sha256, attributo: c.attributo, motivo: c.motivo,
        testo: (letto.testo || '').slice(0, 200000),
        note: daOfficina ? (req.body.note || '') : '',
        origine: daOfficina ? 'officina' : 'ufficio', caricatoDa: req.user.username,
        history: [{ from: '', to: 'caricato', note: c.motivo, user: req.user.username }]
      });
      esiti.push({ nome, esito: 'caricato', id: doc._id, attributo: doc.attributo, motivo: doc.motivo, componentId: doc.componentId });
    } catch (e) {
      esiti.push({ nome, esito: 'errore', errore: e.code === 11000 ? 'doppione' : 'non salvato' });
    }
  }

  const foto = esiti.filter(e => e.esito === 'caricato');
  if (daOfficina && foto.length) {
    const comp = componenti.find(c => String(c._id) === String(componentId));
    await createNotificationForProfiles(['UFF', 'ADMIN'], 'Foto dall\'officina',
      `${req.user.username}: ${foto.length} foto su ${commessa.code} · ${comp ? comp.descrizioneComponente : ''}`,
      { relatedEntity: { type: 'component', id: componentId }, actionUrl: `/commesse/${commessa._id}` });
  }
  res.status(201).json({ esiti });
});

async function caricaDoc(req, res) {
  let doc = null;
  try { doc = await Documento.findById(req.params.id); } catch (e) { doc = null; }
  if (!doc || doc.cancellato || !puoVedere(req, doc)) { res.status(404).json({ error: 'documento non trovato' }); return null; }
  return doc;
}

router.get('/:id', requireAuth, async (req, res) => {
  const doc = await caricaDoc(req, res);
  if (doc) res.json(doc);
});

router.get('/:id/file', requireAuth, async (req, res) => {
  const doc = await caricaDoc(req, res);
  if (!doc) return;
  // ?versione=N: file di una revisione precedente (0 = la più vecchia)
  const v = req.query.versione !== undefined ? doc.versioni[Number(req.query.versione)] : doc;
  if (!v || !v.file) return res.status(404).json({ error: 'versione non trovata' });
  res.type(v.mimetype || 'application/octet-stream');
  res.set('Content-Disposition', `${req.query.scarica ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(v.nome)}`);
  res.sendFile(path.join(FILES_DIR(), v.file), err => {
    if (err && !res.headersSent) res.status(404).json({ error: 'file mancante' });
  });
});

// Disegno in DXF per il visualizzatore: un .dxf così com'è, un .dwg convertito con LibreDWG (dwg2dxf).
// La conversione si fa una volta e si tiene in FILES_DIR/_cache/dxf/<sha256>.dxf.
router.get('/:id/dxf', requireAuth, async (req, res) => {
  const doc = await caricaDoc(req, res);
  if (!doc) return;
  const ext = path.extname(doc.nome).toLowerCase();
  const sorgente = path.join(FILES_DIR(), doc.file);
  if (ext === '.dxf') return res.type('application/dxf').sendFile(sorgente);
  if (ext !== '.dwg') return res.status(400).json({ error: 'non è un disegno DWG o DXF' });
  const cache = path.join(FILES_DIR(), '_cache', 'dxf', `${doc.sha256}.dxf`);
  try {
    await fs.access(cache);
  } catch (e) {
    await fs.mkdir(path.dirname(cache), { recursive: true });
    const tmp = `${cache}.${process.pid}.tmp`;
    try {
      await new Promise((ok, ko) => require('child_process').execFile(process.env.DWG2DXF || 'dwg2dxf',
        ['-y', '-o', tmp, sorgente], { timeout: 120000 }, err => (err ? ko(err) : ok())));
      await fs.rename(tmp, cache);
    } catch (err) {
      await fs.unlink(tmp).catch(() => {});
      return res.status(422).json({ error: 'conversione del DWG non riuscita', dettaglio: err.code === 'ENOENT' ? 'convertitore non installato' : 'file non leggibile' });
    }
  }
  res.type('application/dxf').sendFile(cache);
});

// Nuova revisione: il file di prima passa in "versioni" e resta consultabile. Campi: file, revisione (facoltativa).
// La nuova revisione va verificata di nuovo: la cornice torna rossa.
router.post('/:id/revisione', requireAuth, upload.single('file'), async (req, res) => {
  if (officina(req)) return res.status(403).json({ error: 'non permesso' });
  const doc = await caricaDoc(req, res);
  if (!doc) return;
  if (!req.file) return res.status(400).json({ error: 'file richiesto' });
  const nome = nomeSicuro(path.basename(Buffer.from(req.file.originalname, 'latin1').toString('utf8')));
  const sha256 = crypto.createHash('sha256').update(req.file.buffer).digest('hex');
  const uguale = await Documento.findOne({ commessaId: doc.commessaId, sha256 }, { nome: 1 }).lean();
  if (uguale) return res.status(409).json({ error: `file già presente nella commessa: ${uguale.nome}` });
  const revisione = String(req.body.revisione || '').trim().slice(0, 20);
  const letto = await estraiTesto(req.file.buffer, nome);
  const file = await scriviFile(await cartellaDi(await Commessa.findById(doc.commessaId).lean(), doc.attributo), nome, req.file.buffer);
  const u = req.user.username;
  doc.versioni.push({ nome: doc.nome, file: doc.file, mimetype: doc.mimetype, size: doc.size, sha256: doc.sha256, revisione: doc.revisione, user: u });
  doc.history.push({ from: doc.revisione || '—', to: revisione || '—', note: 'nuova revisione', user: u });
  if (doc.verificato) doc.history.push({ from: 'true', to: 'false', note: 'verificato', user: u });
  Object.assign(doc, { nome, file, sha256, mimetype: req.file.mimetype, size: req.file.size, revisione,
    testo: (letto.testo || '').slice(0, 200000), verificato: false });
  await doc.save();
  const { testo, ...fuori } = doc.toObject();
  res.json(fuori);
});

const MODIFICABILI = ['attributo', 'revisione', 'note', 'collaudo', 'verificato', 'componentId'];

router.patch('/:id', requireAuth, async (req, res) => {
  if (officina(req)) return res.status(403).json({ error: 'non permesso' });
  const doc = await caricaDoc(req, res);
  if (!doc) return;
  const nuovi = {};
  for (const k of MODIFICABILI) if (req.body[k] !== undefined) nuovi[k] = req.body[k] === '' && k === 'componentId' ? null : req.body[k];
  if (nuovi.attributo && !Documento.ATTRIBUTI.includes(nuovi.attributo)) return res.status(400).json({ error: 'attributo non valido' });
  if (nuovi.componentId) {
    const ok = await Component.exists({ _id: nuovi.componentId, commessaId: doc.commessaId });
    if (!ok) return res.status(400).json({ error: 'componente non della commessa' });
  }
  for (const [k, v] of Object.entries(nuovi)) {
    const prima = doc[k] == null ? '' : String(doc[k]);
    if (prima === (v == null ? '' : String(v))) continue;
    // registro: note = campo cambiato, from/to = valore prima e dopo
    doc.history.push({ from: prima || '—', to: v == null || v === '' ? '—' : String(v), note: k, user: req.user.username });
    if (k === 'attributo') doc.file = await spostaFile(doc, await Commessa.findById(doc.commessaId).lean(), v);
    doc[k] = v;
  }
  await doc.save();
  res.json(doc);
});

// Cancellazione: il documento sparisce dagli elenchi, il file resta su disco.
router.delete('/:id', requireAuth, async (req, res) => {
  if (officina(req)) return res.status(403).json({ error: 'non permesso' });
  const doc = await caricaDoc(req, res);
  if (!doc) return;
  doc.cancellato = true;
  doc.history.push({ from: '', to: 'cancellato', user: req.user.username });
  await doc.save();
  res.json({ ok: true });
});

module.exports = router;
