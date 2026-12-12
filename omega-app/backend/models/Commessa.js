const mongoose = require('mongoose');

const CommessaSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  notes: { type: String, default: '' },
  deliveryDate: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
  // 2.0: ricavati da soli da name e code (vedi assegnaClienteAnno), facoltativi
  clienteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Cliente', default: null },
  anno: { type: Number, default: null }
});

// Indici per performance
CommessaSchema.index({ createdAt: -1 });
CommessaSchema.index({ name: "text" }); // per ricerca testuale
CommessaSchema.index({ clienteId: 1, anno: -1 });

// "342-26" -> 2026, "309/25" -> 2025, "300-25 RaDD" -> 2025, "177/178-26" -> 2026; null se il codice non ha l'anno.
function annoDaCodice(code) {
  const m = /\d\s*[-/]\s*(\d{2})(?!\d)/.exec(code || '');
  return m ? 2000 + Number(m[1]) : null;
}

// Cliente e anno a partire da name e code. Usato al salvataggio e da scripts/migra-clienti.js.
async function assegnaClienteAnno(dati) {
  const Cliente = mongoose.model('Cliente');
  const cliente = await Cliente.trovaOCrea(dati.name);
  return { clienteId: cliente ? cliente._id : null, anno: annoDaCodice(dati.code) };
}

CommessaSchema.pre('save', async function () {
  if (this.isNew || this.isModified('name') || this.isModified('code')) {
    Object.assign(this, await assegnaClienteAnno(this));
  }
});

CommessaSchema.pre('findOneAndUpdate', async function () {
  const u = this.getUpdate() || {};
  const set = u.$set || u;
  if (set.name === undefined && set.code === undefined) return;
  const attuale = await this.model.findOne(this.getQuery()).lean();
  if (!attuale) return;
  const calcolati = await assegnaClienteAnno({ name: set.name ?? attuale.name, code: set.code ?? attuale.code });
  if (u.$set) Object.assign(u.$set, calcolati); else Object.assign(u, calcolati);
});

CommessaSchema.statics.annoDaCodice = annoDaCodice;
CommessaSchema.statics.assegnaClienteAnno = assegnaClienteAnno;

require('./Cliente');
module.exports = mongoose.model('Commessa', CommessaSchema);
