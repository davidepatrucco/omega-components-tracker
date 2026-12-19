const mongoose = require('mongoose');

// Documento di una commessa (2.0): disegni, RDO, documenti gestionali, foto dell'officina.
const ATTRIBUTI = ['RDO', 'PRODUZIONE', 'GESTIONALE', 'OFFICINA', 'DA_VERIFICARE'];

const DocumentoSchema = new mongoose.Schema({
  commessaId: { type: mongoose.Schema.Types.ObjectId, ref: 'Commessa', required: true },
  componentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Component', default: null },
  nome: { type: String, required: true },
  percorso: { type: String, default: '' },   // cartella d'origine nell'import
  file: { type: String, required: true },    // percorso relativo dentro FILES_DIR
  mimetype: { type: String, default: '' },
  size: { type: Number, default: 0 },
  sha256: { type: String, required: true },
  attributo: { type: String, enum: ATTRIBUTI, default: 'DA_VERIFICARE' },
  motivo: { type: String, default: '' },     // perché la classificazione automatica ha scelto l'attributo
  testo: { type: String, default: '', select: false }, // testo letto dal file, per la ricerca nell'archivio (non va negli elenchi)
  revisione: { type: String, default: '' },
  note: { type: String, default: '' },
  collaudo: { type: String, default: '' },
  verificato: { type: Boolean, default: false },
  origine: { type: String, enum: ['ufficio', 'officina'], default: 'ufficio' },
  caricatoDa: { type: String, default: '' },
  cancellato: { type: Boolean, default: false },
  // revisioni precedenti: "Carica nuova revisione" sposta qui il file di prima, che resta consultabile
  versioni: [
    {
      nome: String, file: String, mimetype: String, size: Number, sha256: String, revisione: String,
      date: { type: Date, default: Date.now }, user: { type: String, default: '' }
    }
  ],
  history: [
    {
      from: String,
      to: String,
      date: { type: Date, default: Date.now },
      note: { type: String, default: '' },
      user: { type: String, default: '' }
    }
  ]
}, { timestamps: true });

DocumentoSchema.index({ commessaId: 1, sha256: 1 }, { unique: true });
DocumentoSchema.index({ commessaId: 1, attributo: 1 });
DocumentoSchema.index({ componentId: 1 });

DocumentoSchema.statics.ATTRIBUTI = ATTRIBUTI;

module.exports = mongoose.model('Documento', DocumentoSchema);
