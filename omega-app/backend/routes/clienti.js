// 2.0: clienti con gli anni e il numero di commesse, per la pagina Clienti → anni → commesse.
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const Cliente = require('../models/Cliente');
const Commessa = require('../models/Commessa');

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
    res.json(await Commessa.find(q).sort({ code: 1 }).lean());
  } catch (e) {
    res.status(400).json({ error: 'richiesta non valida' });
  }
});

module.exports = router;
