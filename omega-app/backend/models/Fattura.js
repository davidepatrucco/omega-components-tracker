const mongoose = require('mongoose');

// 2.0: fattura di acquisto. Il file sta in FILES_DIR/_fatture/<fornitore>/<anno>/<nome>.
// Le righe (codice, descrizione, quantità, prezzo) si leggono una volta al caricamento (utils/fatture.js).
const FatturaSchema = new mongoose.Schema({
  fornitore: { type: String, default: '' },
  anno: { type: Number, default: null },
  numero: { type: String, default: '' },
  data: { type: Date, default: null },
  nome: { type: String, required: true },
  file: { type: String, required: true },
  mimetype: { type: String, default: '' },
  size: { type: Number, default: 0 },
  sha256: { type: String, required: true, unique: true },
  lettura: { type: String, enum: ['xml', 'pdf', 'nessuna'], default: 'nessuna' }, // come sono state lette le righe
  imponibile: { type: Number, default: null },
  righe: [{
    codice: String,
    descrizione: String,
    quantita: Number,
    unita: String,
    prezzo: Number,
    totale: Number
  }],
  testo: { type: String, default: '', select: false },
  caricatoDa: { type: String, default: '' },
  cancellato: { type: Boolean, default: false }
}, { timestamps: true });

FatturaSchema.index({ fornitore: 1, anno: -1 });
FatturaSchema.index({ 'righe.codice': 1 });

module.exports = mongoose.model('Fattura', FatturaSchema);
