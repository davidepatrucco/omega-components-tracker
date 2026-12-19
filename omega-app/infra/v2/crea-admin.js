// Crea o aggiorna un amministratore nella 2.0. Gira dentro il contenitore del programma (lanciato da crea-admin.sh).
// Legge da stdin due righe: nome utente e password. La password non compare mai negli argomenti né nei log.
const readline = require('readline');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const righe = [];
readline.createInterface({ input: process.stdin })
  .on('line', l => righe.push(l))
  .on('close', async () => {
    const [nome, password] = righe;
    if (!nome || !password) { console.error('nome o password mancanti'); process.exit(1); }
    await mongoose.connect(process.env.MONGO_URI);
    const User = require('../models/User');
    const hash = await bcrypt.hash(password, 10);
    const esistente = await User.findOne({ username: nome });
    if (esistente) {
      esistente.password = hash;
      esistente.profilo = 'ADMIN';
      await esistente.save();
      console.log(`Utente "${nome}" aggiornato: amministratore, password nuova.`);
    } else {
      await User.create({ username: nome, password: hash, profilo: 'ADMIN' });
      console.log(`Utente "${nome}" creato: amministratore.`);
    }
    await mongoose.disconnect();
  });
