// 2.0: domande aperte per il cliente (Massimo). Risponde e carica i file da solo; l'ADMIN riceve un avviso.
// I file stanno in FILES_DIR/_domande/<numero>/<nome>. L'officina non vede questa parte.
const express = require('express');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const multer = require('multer');
const mongoose = require('mongoose');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { createNotificationForProfiles } = require('../utils/notificationUtils');

const Domanda = mongoose.models.Domanda || mongoose.model('Domanda', new mongoose.Schema({
  numero: { type: Number, required: true, unique: true },
  titolo: String,
  testo: String,
  risposta: { type: String, default: '' },
  allegati: [{ nome: String, file: String, size: Number, mimetype: String, caricatoDa: String, date: { type: Date, default: Date.now } }],
  rispostoDa: { type: String, default: '' },
  aggiornatoIl: Date
}));

// Le domande della pagina "Punti aperti" del mockup.
const INIZIALI = [
  ['La proposta va bene?', 'Cosa manca, cosa non serve, cosa cambiereste. Questa è la versione 2.0: potete provarla con i vostri dati.'],
  ['Il file del database del prototipo', 'Il file omenum.db non era nella cartella ricevuta. Caricatelo qui: serve per portare nel tracker i dati già caricati, invece di ripartire da zero.'],
  ['DWG e modelli 3D: basta guardarli o serve anche misurare?', 'Per guardarli basta poco. Per prendere misure serve un programma apposta.'],
  ['Fornitori delle fatture di acquisto', 'Quali sono, oltre a Minerva? Caricate qui qualche fattura elettronica (file XML) di ciascun fornitore: con quelle le righe si leggono nello stesso modo per tutti.'],
  ["Chi lavora in officina", "I nomi, per dare a ciascuno il suo accesso e sapere chi ha caricato ogni foto. Potete anche creare gli utenti da soli: Gestione → Utenti, profilo OFFICINA."],
  ['Il computer in azienda', 'Programma, database e file staranno su un computer in ufficio, con una copia ogni notte in cloud. Dove lo terreste? C\'è un posto sicuro con corrente e gruppo di continuità?'],
  ['Quanti documenti ci sono oggi', 'Circa quanti file e quanto spazio occupano. Serve per scegliere i dischi del computer e calcolare il costo della copia in cloud.']
];

const FILES_DIR = () => process.env.FILES_DIR || path.join(__dirname, '..', 'files');
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 1024 * 1024 * 1024, files: 20 } }); // fino a 1 GB (es. omenum.db)
const nomeSicuro = s => (s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').trim().slice(0, 200) || 'senza-nome';

function soloUfficio(req, res, next) {
  if (req.user.profilo === 'OFFICINA') return res.status(403).json({ error: 'non permesso' });
  next();
}

router.get('/', requireAuth, soloUfficio, async (req, res) => {
  if (await Domanda.estimatedDocumentCount() === 0) {
    await Domanda.insertMany(INIZIALI.map(([titolo, testo], i) => ({ numero: i + 1, titolo, testo })), { ordered: false }).catch(() => {});
  }
  res.json(await Domanda.find({}).sort({ numero: 1 }).lean());
});

async function avvisa(req, d, cosa) {
  await createNotificationForProfiles(['ADMIN'], 'Risposta a una domanda aperta',
    `${req.user.username} ${cosa} alla domanda ${d.numero}: ${d.titolo}`, { actionUrl: '/domande' });
}

router.patch('/:id', requireAuth, soloUfficio, async (req, res) => {
  const risposta = String(req.body.risposta ?? '').slice(0, 20000);
  let d = null;
  try { d = await Domanda.findById(req.params.id); } catch (e) { d = null; }
  if (!d) return res.status(404).json({ error: 'domanda non trovata' });
  if (d.risposta === risposta) return res.json(d);
  Object.assign(d, { risposta, rispostoDa: req.user.username, aggiornatoIl: new Date() });
  await d.save();
  await avvisa(req, d, 'ha risposto');
  res.json(d);
});

router.post('/:id/allegati', requireAuth, soloUfficio, upload.array('files'), async (req, res) => {
  let d = null;
  try { d = await Domanda.findById(req.params.id); } catch (e) { d = null; }
  if (!d || !req.files || !req.files.length) {
    await Promise.all((req.files || []).map(f => fs.unlink(f.path).catch(() => {})));
    return res.status(d ? 400 : 404).json({ error: d ? 'nessun file' : 'domanda non trovata' });
  }
  const dir = path.join('_domande', String(d.numero));
  await fs.mkdir(path.join(FILES_DIR(), dir), { recursive: true });
  for (const f of req.files) {
    const nome = nomeSicuro(path.basename(Buffer.from(f.originalname, 'latin1').toString('utf8')));
    const file = path.join(dir, `${Date.now()}-${nome}`);
    // copia + cancella invece di rename: la cartella temporanea può stare su un altro disco
    await fs.copyFile(f.path, path.join(FILES_DIR(), file));
    await fs.unlink(f.path);
    d.allegati.push({ nome, file, size: f.size, mimetype: f.mimetype, caricatoDa: req.user.username });
  }
  Object.assign(d, { rispostoDa: req.user.username, aggiornatoIl: new Date() });
  await d.save();
  await avvisa(req, d, `ha caricato ${req.files.length} file`);
  res.status(201).json(d);
});

router.get('/:id/allegati/:allegato', requireAuth, soloUfficio, async (req, res) => {
  let d = null;
  try { d = await Domanda.findById(req.params.id).lean(); } catch (e) { d = null; }
  const a = d && d.allegati.find(x => String(x._id) === req.params.allegato);
  if (!a) return res.status(404).json({ error: 'file non trovato' });
  res.download(path.join(FILES_DIR(), a.file), a.nome, err => {
    if (err && !res.headersSent) res.status(404).json({ error: 'file mancante' });
  });
});

module.exports = router;
