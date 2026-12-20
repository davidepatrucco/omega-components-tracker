const mongoose = require('mongoose');

// Cliente della commessa (2.0). "chiave" = nome in minuscolo: Bobst, BobsT e BOBST sono lo stesso cliente.
const ClienteSchema = new mongoose.Schema({
  nome: { type: String, required: true },
  chiave: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now }
});

ClienteSchema.statics.chiaveDi = function (nome) {
  return (nome || '').trim().replace(/\s+/g, ' ').toLowerCase();
};

// Trova il cliente con quel nome (maiuscole ignorate) o lo crea. Null se il nome è vuoto.
ClienteSchema.statics.trovaOCrea = async function (nome) {
  const chiave = this.chiaveDi(nome);
  if (!chiave) return null;
  return this.findOneAndUpdate(
    { chiave },
    { $setOnInsert: { nome: nome.trim().replace(/\s+/g, ' ') } },
    { upsert: true, new: true }
  );
};

module.exports = mongoose.model('Cliente', ClienteSchema);
