// 2.0: domande aperte per il cliente (risposte e file caricati da lui).
const request = require('supertest');
const mongoose = require('mongoose');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongoServer, app, uff, off, Notification;
const auth = t => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongoServer.getUri();
  process.env.JWT_ACCESS_SECRET = 'test-access';
  process.env.JWT_REFRESH_SECRET = 'test-refresh';
  process.env.FILES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'omega-domande-'));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(process.env.MONGO_URI);
  app = require('../server');
  Notification = require('../models/Notification');
  const User = require('../models/User');
  const { signAccess } = require('../utils/jwt');
  const a = await User.create({ username: 'Massimo Gamarino', password: 'x', profilo: 'ADMIN' });
  const o = await User.create({ username: 'luca', password: 'x', profilo: 'OFFICINA' });
  uff = signAccess({ sub: String(a._id) });
  off = signAccess({ sub: String(o._id) });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  fs.rmSync(process.env.FILES_DIR, { recursive: true, force: true });
});

test('le 7 domande ci sono al primo accesso, una sola volta', async () => {
  const r1 = await request(app).get('/api/domande').set(auth(uff)).expect(200);
  const r2 = await request(app).get('/api/domande').set(auth(uff)).expect(200);
  expect(r1.body.map(d => d.numero)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(r2.body).toHaveLength(7);
});

test("l'officina non vede le domande", async () => {
  await request(app).get('/api/domande').set(auth(off)).expect(403);
});

test('risposta e file: salvati, scaricabili, avviso agli amministratori', async () => {
  const [d] = (await request(app).get('/api/domande').set(auth(uff))).body;
  const r = await request(app).patch(`/api/domande/${d._id}`).set(auth(uff)).send({ risposta: 'Va bene, manca la stampa etichette' }).expect(200);
  expect(r.body).toMatchObject({ risposta: 'Va bene, manca la stampa etichette', rispostoDa: 'Massimo Gamarino' });

  const up = await request(app).post(`/api/domande/${d._id}/allegati`).set(auth(uff))
    .attach('files', Buffer.from('SQLite format 3 finto'), 'omenum.db').expect(201);
  const a = up.body.allegati[0];
  expect(a).toMatchObject({ nome: 'omenum.db', caricatoDa: 'Massimo Gamarino' });
  const giu = await request(app).get(`/api/domande/${d._id}/allegati/${a._id}`).set(auth(uff)).buffer(true)
    .parse((res, cb) => { const c = []; res.on('data', x => c.push(x)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
  expect(giu.body.toString()).toBe('SQLite format 3 finto');
  expect(await Notification.countDocuments({ title: 'Risposta a una domanda aperta', profileTarget: 'ADMIN' })).toBe(2);
});
