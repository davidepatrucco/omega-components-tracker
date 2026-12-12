// 2.0: assegna cliente e anno a tutte le commesse, con le stesse regole del salvataggio (models/Commessa.js).
// Senza --scrivi mostra solo cosa farebbe. Il nome del cliente nuovo è la scrittura più usata
// tra le commesse (65 "Bobst" e 26 "BobsT" -> "Bobst").
// Uso: MONGO_URI=... node scripts/migra-clienti.js [--scrivi]
const mongoose = require('mongoose');
const Commessa = require('../models/Commessa');
const Cliente = require('../models/Cliente');

async function migra({ scrivi }) {
  const commesse = await Commessa.find({}, { code: 1, name: 1, clienteId: 1, anno: 1 }).lean();

  // chiave -> { scritture: {nome: conteggio}, commesse: n }
  const gruppi = new Map();
  for (const c of commesse) {
    const k = Cliente.chiaveDi(c.name);
    if (!k) continue;
    const g = gruppi.get(k) || { scritture: {}, commesse: 0 };
    const nome = c.name.trim().replace(/\s+/g, ' ');
    g.scritture[nome] = (g.scritture[nome] || 0) + 1;
    g.commesse++;
    gruppi.set(k, g);
  }

  const righe = [...gruppi.entries()].sort((a, b) => b[1].commesse - a[1].commesse);
  console.log(`Clienti ricavati da ${commesse.length} commesse: ${righe.length}`);
  for (const [, g] of righe) {
    const scritture = Object.entries(g.scritture).sort((a, b) => b[1] - a[1]);
    console.log(`  ${String(g.commesse).padStart(3)}  ${scritture[0][0]}` +
      (scritture.length > 1 ? `   (anche: ${scritture.slice(1).map(s => s[0]).join(', ')})` : ''));
  }
  const senzaAnno = commesse.filter(c => Commessa.annoDaCodice(c.code) === null).map(c => c.code);
  console.log(`Commesse senza anno nel codice: ${senzaAnno.length}${senzaAnno.length ? ' (' + senzaAnno.join(', ') + ')' : ''}`);

  if (!scrivi) {
    console.log('Prova: niente scritto. Per scrivere: --scrivi');
    return { clienti: righe.length, aggiornate: 0 };
  }

  for (const [chiave, g] of righe) {
    const nome = Object.entries(g.scritture).sort((a, b) => b[1] - a[1])[0][0];
    await Cliente.updateOne({ chiave }, { $setOnInsert: { nome } }, { upsert: true });
  }
  let aggiornate = 0;
  for (const c of commesse) {
    const { clienteId, anno } = await Commessa.assegnaClienteAnno(c);
    if (String(clienteId) !== String(c.clienteId) || anno !== (c.anno ?? null)) {
      await Commessa.collection.updateOne({ _id: c._id }, { $set: { clienteId, anno } });
      aggiornate++;
    }
  }
  console.log(`Scritto: ${aggiornate} commesse aggiornate.`);
  return { clienti: righe.length, aggiornate };
}

if (require.main === module) {
  mongoose.connect(process.env.MONGO_URI)
    .then(() => migra({ scrivi: process.argv.includes('--scrivi') }))
    .then(() => mongoose.disconnect())
    .catch(e => { console.error('errore: ' + e.message); process.exit(1); });
}

module.exports = { migra };
