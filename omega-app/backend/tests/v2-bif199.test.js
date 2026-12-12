// 2.0, BIF-199: il passaggio automatico a "5 - Pronto per consegna" scatta solo subito dopo l'arrivo da trattamento.
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { maybeAutoTransitionToReady } = require('../../shared/statusConfig');

const arrivi = (...t) => t.map(x => ({ to: `4:${x}:ARR` }));

test('regola: solo dopo l\'arrivo dell\'ultimo trattamento', () => {
  const scatta = c => maybeAutoTransitionToReady(c).shouldTransition;
  expect(scatta({ trattamenti: ['bru'], status: '4:bru:ARR', history: arrivi('bru') })).toBe(true);
  expect(scatta({ trattamenti: ['bru', 'mk'], status: '4:bru:ARR', history: arrivi('bru') })).toBe(false);
  expect(scatta({ trattamenti: ['bru', 'mk'], status: '4:mk:ARR', history: arrivi('bru', 'mk') })).toBe(true);
  // dopo la spedizione o un ritorno voluto a 3 non torna più a 5
  expect(scatta({ trattamenti: ['bru'], status: '6', history: arrivi('bru') })).toBe(false);
  expect(scatta({ trattamenti: ['bru'], status: '3', history: arrivi('bru') })).toBe(false);
  expect(scatta({ trattamenti: [], status: '4:bru:ARR', history: arrivi('bru') })).toBe(false);
});

describe('POST /api/changestatus', () => {
  let mongoServer, app, token, comp;
  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    process.env.MONGO_URI = mongoServer.getUri();
    process.env.JWT_ACCESS_SECRET = 'test-access';
    process.env.JWT_REFRESH_SECRET = 'test-refresh';
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    await mongoose.connect(process.env.MONGO_URI);
    app = require('../server');
    const User = require('../models/User');
    const Commessa = require('../models/Commessa');
    const Component = require('../models/Component');
    const u = await User.create({ username: 'uff', password: 'x', profilo: 'UFF' });
    token = require('../utils/jwt').signAccess({ sub: String(u._id) });
    const c = await Commessa.create({ code: '342-26', name: 'GefiT' });
    comp = await Component.create({ commessaId: c._id, commessaCode: '342-26', commessaName: 'GefiT',
      descrizioneComponente: 'H27240051402', trattamenti: ['bru'], status: '3' });
  });
  afterAll(async () => { await mongoose.disconnect(); await mongoServer.stop(); });

  const cambia = (to, extra = {}) => request(app).post('/api/changestatus').set('Authorization', `Bearer ${token}`)
    .send({ componentId: String(comp._id), to, ...extra }).expect(200);

  test('arrivo da trattamento → 5 da solo, poi 6 resta 6', async () => {
    await cambia('4:bru:PREP');
    await cambia('4:bru:IN');
    const arr = await cambia('4:bru:ARR', { ddtNumber: '1187', ddtDate: '2026-12-01' });
    expect(arr.body).toMatchObject({ newStatus: '5', autoTransitioned: true });
    const sped = await cambia('6', { ddtNumber: '412', ddtDate: '2026-12-05' });
    expect(sped.body).toMatchObject({ newStatus: '6', autoTransitioned: false });
    expect(sped.body.component.history.map(h => h.to).slice(-3)).toEqual(['4:bru:ARR', '5', '6']);
  });
});
