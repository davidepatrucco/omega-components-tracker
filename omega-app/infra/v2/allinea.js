// Allineamento 1.0 -> 2.0 (gira con mongosh collegato al gruppo Atlas della 2.0, lanciato da allinea.sh).
// Sorgente: DB_COPIA, appena riempito con la copia della 1.0. Destinazione: DB_2 (il database della 2.0).
// - specchio: la 2.0 diventa uguale alla 1.0 (righe sostituite, righe sparite nella 1.0 tolte).
// - unione: righe della 1.0 sostituite o aggiunte, quelle presenti solo nella 2.0 restano
//   (utenti dell'officina, notifiche delle foto).
// Le raccolte nuove della 2.0 (documenti, clienti) non vengono toccate: restano collegate perché gli identificativi non cambiano.
// ponytail: un utente cancellato nella 1.0 resta nella 2.0; va tolto a mano se serve.
const src = db.getSiblingDB(process.env.DB_COPIA || 'omega-v2-dev-allinea');
const dst = db.getSiblingDB(process.env.DB_2 || 'omega-v2-dev');
const specchio = ['commessas', 'components', 'reports', 'treatments'];
const unione = ['users', 'notifications'];

// Protezione: se la copia della 1.0 è vuota o molto più piccola della 2.0, ci si ferma prima di cancellare.
for (const c of specchio) {
  const n = src[c].countDocuments(), m = dst[c].countDocuments();
  if (n === 0 || n < m / 2) {
    print(`FERMO: ${c} ha ${n} righe nella copia della 1.0 e ${m} nella 2.0. Niente modificato.`);
    quit(1);
  }
}

for (const c of [...specchio, ...unione]) {
  const docs = src[c].find(c === 'users' ? { username: { $ne: 'd' } } : {}).toArray();
  let tolti = 0;
  if (specchio.includes(c)) tolti = dst[c].deleteMany({ _id: { $nin: docs.map(d => d._id) } }).deletedCount;
  const ops = docs.map(d => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } }));
  if (ops.length) dst[c].bulkWrite(ops, { ordered: false });
  print(`${c}: ${docs.length} dalla 1.0, ${tolti} tolte dalla 2.0, ${dst[c].countDocuments()} in totale nella 2.0`);
}
src.dropDatabase();
