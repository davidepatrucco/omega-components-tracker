// 2.0: clienti, anno delle commesse, documenti. Le rotte esistenti devono rispondere come prima, più i due campi nuovi.
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongoServer, app, token, Commessa, Cliente, Documento, User;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongoServer.getUri();
  process.env.JWT_ACCESS_SECRET = 'test-access';
  process.env.JWT_REFRESH_SECRET = 'test-refresh';
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await mongoose.connect(process.env.MONGO_URI);
  app = require('../server');
  Commessa = require('../models/Commessa');
  Cliente = require('../models/Cliente');
  Documento = require('../models/Documento');
  User = require('../models/User');
  await Documento.syncIndexes();
  await Cliente.syncIndexes();
  const u = await User.create({ username: 'uff', password: 'x', profilo: 'UFF' });
  token = require('../utils/jwt').signAccess({ sub: u._id.toString(), username: 'uff', profilo: 'UFF' });
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([Commessa.deleteMany({}), Cliente.deleteMany({}), Documento.deleteMany({})]);
});

test('anno dal codice della commessa', () => {
  const a = Commessa.annoDaCodice;
  expect(a('342-26')).toBe(2026);
  expect(a('309/25')).toBe(2025);
  expect(a('300-25 RaDD')).toBe(2025);
  expect(a('177/178-26')).toBe(2026);
  expect(a('prova')).toBeNull();
  expect(a('342-2026')).toBeNull();
});

test('POST /api/commesse: stessi campi di prima più cliente e anno; maiuscole del nome ignorate', async () => {
  const r1 = await request(app).post('/api/commesse').set('Authorization', `Bearer ${token}`)
    .send({ code: '342-26', name: 'Bobst', note: 'n' }).expect(201);
  expect(Object.keys(r1.body).sort()).toEqual(
    ['__v', '_id', 'anno', 'clienteId', 'code', 'createdAt', 'deliveryDate', 'name', 'notes'].sort());
  expect(r1.body).toMatchObject({ code: '342-26', name: 'Bobst', notes: 'n', anno: 2026 });

  const r2 = await request(app).post('/api/commesse').set('Authorization', `Bearer ${token}`)
    .send({ code: '343-25', name: ' BOBST ' }).expect(201);
  expect(r2.body.clienteId).toBe(r1.body.clienteId);
  expect(await Cliente.countDocuments()).toBe(1);
});

test('PUT /api/commesse/:id: cambiando nome e codice cambiano cliente e anno', async () => {
  const c = await Commessa.create({ code: '342-26', name: 'Bobst' });
  const r = await request(app).put(`/api/commesse/${c._id}`).set('Authorization', `Bearer ${token}`)
    .send({ code: '342-25', name: 'Gefit' }).expect(200);
  expect(r.body.anno).toBe(2025);
  const gefit = await Cliente.findOne({ chiave: 'gefit' });
  expect(r.body.clienteId).toBe(String(gefit._id));
});

test('migra-clienti: prova non scrive, --scrivi usa la scrittura più comune', async () => {
  await Commessa.collection.insertMany([
    { code: '1-26', name: 'BobsT' }, { code: '2-26', name: 'Bobst' }, { code: '3-26', name: 'Bobst' },
    { code: 'prova', name: 'prova' }
  ]);
  const { migra } = require('../scripts/migra-clienti');
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  await migra({ scrivi: false });
  expect(await Cliente.countDocuments()).toBe(0);
  const r = await migra({ scrivi: true });
  log.mockRestore();
  expect(r.aggiornate).toBe(4);
  expect((await Cliente.findOne({ chiave: 'bobst' })).nome).toBe('Bobst');
  const c = await Commessa.findOne({ code: '1-26' }).lean();
  expect(c.anno).toBe(2026);
  expect((await Commessa.findOne({ code: 'prova' }).lean()).anno).toBeNull();
});

test('documento: stesso contenuto due volte nella stessa commessa è un doppione', async () => {
  const c = await Commessa.create({ code: '342-26', name: 'Bobst' });
  const base = { commessaId: c._id, nome: 'a.pdf', file: 'x/a.pdf', sha256: 'abc' };
  await Documento.create(base);
  await expect(Documento.create({ ...base, nome: 'copia.pdf' })).rejects.toThrow(/duplicate key/);
  const altra = await Commessa.create({ code: '343-26', name: 'Bobst' });
  await expect(Documento.create({ ...base, commessaId: altra._id })).resolves.toBeTruthy();
});
