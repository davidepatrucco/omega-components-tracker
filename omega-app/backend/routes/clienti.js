// 2.0: clienti con gli anni e il numero di commesse, per la pagina Clienti → anni → commesse.
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Cliente = require('../models/Cliente');
const Commessa = require('../models/Commessa');
const Component = require('../models/Component');
const Documento = require('../models/Documento');

router.get('/', requireAuth, async (req, res) => {
  const [clienti, gruppi] = await Promise.all([
    Cliente.find({}).sort({ nome: 1 }).lean(),
    Commessa.aggregate([{ $group: { _id: { c: '$clienteId', a: '$anno' }, n: { $sum: 1 } } }])
  ]);
  const anni = new Map();
  for (const g of gruppi) {
    const k = String(g._id.c);
    if (!anni.has(k)) anni.set(k, []);
    anni.get(k).push({ anno: g._id.a, commesse: g.n });
  }
  res.json(clienti.map(c => {
    const a = (anni.get(String(c._id)) || []).sort((x, y) => (y.anno || 0) - (x.anno || 0));
    return { ...c, anni: a, commesse: a.reduce((s, x) => s + x.commesse, 0) };
  }));
});

// Commesse di un cliente, facoltativamente di un anno (?anno=2026; ?anno=nessuno per quelle senza anno).
router.get('/:id/commesse', requireAuth, async (req, res) => {
  const q = { clienteId: req.params.id };
  if (req.query.anno) q.anno = req.query.anno === 'nessuno' ? null : Number(req.query.anno);
  try {
    const commesse = await Commessa.find(q).sort({ code: 1 }).lean();
    const ids = commesse.map(c => c._id);
    const filtroDoc = { commessaId: { $in: ids }, cancellato: { $ne: true } };
    if (req.user.profilo === 'OFFICINA') filtroDoc.attributo = { $in: ['PRODUZIONE', 'OFFICINA'] };
    // per commessa: documenti, quanti hanno ancora l'attributo "Da verificare", componenti spediti su totali
    const [docs, comps] = await Promise.all([
      Documento.aggregate([{ $match: filtroDoc }, { $group: { _id: '$commessaId', n: { $sum: 1 },
        daVerificare: { $sum: { $cond: [{ $eq: ['$attributo', 'DA_VERIFICARE'] }, 1, 0] } } } }]),
      Component.aggregate([{ $match: { commessaId: { $in: ids }, cancellato: { $ne: true } } }, { $group: { _id: '$commessaId',
        n: { $sum: 1 }, spediti: { $sum: { $cond: [{ $eq: ['$status', '6'] }, 1, 0] } } } }])
    ]);
    const d = new Map(docs.map(x => [String(x._id), x])), c = new Map(comps.map(x => [String(x._id), x]));
    res.json(commesse.map(m => ({ ...m,
      documenti: d.get(String(m._id))?.n || 0, daVerificare: d.get(String(m._id))?.daVerificare || 0,
      componenti: c.get(String(m._id))?.n || 0, spediti: c.get(String(m._id))?.spediti || 0 })));
  } catch (e) {
    res.status(400).json({ error: 'richiesta non valida' });
  }
});

// Nuovo cliente, ancora senza commesse. Le commesse con lo stesso nome (maiuscole ignorate) vi si collegano da sole.
router.post('/', requireAuth, async (req, res) => {
  if (!['ADMIN', 'UFF'].includes(req.user.profilo)) return res.status(403).json({ error: 'non permesso' });
  const nome = String(req.body.nome || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (!nome) return res.status(400).json({ error: 'nome richiesto' });
  if (await Cliente.exists({ chiave: Cliente.chiaveDi(nome) })) return res.status(409).json({ error: 'cliente già presente' });
  res.status(201).json(await Cliente.trovaOCrea(nome));
});

module.exports = router;
