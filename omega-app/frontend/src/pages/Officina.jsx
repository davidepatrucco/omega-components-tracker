// 2.0: pagina per il telefono dell'officina. Si apre inquadrando il QR stampato sul disegno.
// Mostra componente, disegni e stato; "Scatta foto" usa la fotocamera del telefono (funzione normale del browser).
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button, Empty, Input, Spin, Tag, message } from 'antd';
import { CameraOutlined, PictureOutlined, FileTextOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { apriFile, caricaFile, riduciFoto, urlFile } from '../v2/documenti';
import { getStatusLabel, getStatusColor } from '../utils/statusUtils';

const grande = { height: 56, fontSize: 17, fontWeight: 600, borderRadius: 10 };

export default function Officina() {
  const { id } = useParams();
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const [comp, setComp] = useState(null);
  const [commessa, setCommessa] = useState(null);
  const [docs, setDocs] = useState([]);
  const [miniature, setMiniature] = useState({});
  const [nota, setNota] = useState('');
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState(null);
  const cam = useRef(null);
  const gal = useRef(null);

  useEffect(() => {
    if (!token) navigate(`/login?dopo=${encodeURIComponent(`/officina/${id}`)}`, { replace: true });
  }, [token, id, navigate]);

  const caricaDocs = async () => {
    const d = (await api.get('/api/documenti', { params: { componentId: id } })).data;
    setDocs(d);
    const foto = d.filter(x => x.origine === 'officina').slice(0, 6);
    const urls = {};
    for (const f of foto) { try { urls[f._id] = await urlFile(f._id); } catch (e) { /* miniatura mancante */ } }
    setMiniature(urls);
  };

  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const c = (await api.get(`/api/components/${id}`)).data;
        setComp(c);
        setCommessa((await api.get(`/api/commesse/${c.commessaId}`)).data);
        await caricaDocs();
      } catch (e) {
        setErrore(e?.response?.status === 404 ? 'Componente non trovato' : 'Errore nel caricamento');
      }
    })();
  }, [token, id]);

  const invia = async (lista) => {
    const files = Array.from(lista || []);
    if (!files.length) return;
    setInvio(true);
    try {
      const ridotte = await Promise.all(files.map(f => riduciFoto(f)));
      const esiti = await caricaFile(comp.commessaId, ridotte, { componentId: id, note: nota, origine: 'officina' });
      const ok = esiti.filter(e => e.esito === 'caricato').length;
      message.success(ok === files.length ? `Foto inviate: ${ok}` : `Inviate ${ok} su ${files.length}`);
      setNota('');
      await caricaDocs();
    } catch (e) {
      message.error(e?.response?.data?.error || 'Invio non riuscito: riprova quando c\'è rete');
    } finally {
      setInvio(false);
      cam.current.value = '';
      gal.current.value = '';
    }
  };

  if (!token) return null;
  if (errore) return <Empty style={{ marginTop: 80 }} description={errore} />;
  if (!comp) return <div style={{ textAlign: 'center', marginTop: 80 }}><Spin /></div>;

  const disegni = docs.filter(d => d.origine !== 'officina');
  const foto = docs.filter(d => d.origine === 'officina');

  return (
    <div style={{ maxWidth: 480, margin: '0 auto', minHeight: '100vh', background: '#f5f5f5' }}>
      <div style={{ height: 56, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px', borderBottom: '1px solid #eef0f3' }}>
        <b style={{ fontSize: 15 }}>Omega · Officina</b>
        <span style={{ color: '#595959', fontSize: 13 }}>{user?.username}</span>
      </div>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: '#fff', borderRadius: 10, padding: 14, border: '1px solid #f0f0f0' }}>
          <div style={{ color: '#595959', fontSize: 12 }}>Commessa</div>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{commessa ? `${commessa.code} · ${commessa.name}` : comp.commessaCode}</div>
          <div style={{ fontSize: 15, marginTop: 6 }}>{comp.descrizioneComponente} · {comp.componentNotes}{comp.qty_t ? ` · ${comp.qty_t} pezzi` : ''}</div>
          <div style={{ marginTop: 6 }}><Tag color={getStatusColor(comp.status)}>{getStatusLabel(comp.status)}</Tag>
            {(comp.trattamenti || []).length > 0 && <span style={{ fontSize: 13, color: '#595959' }}>{comp.trattamenti.join(' + ')}</span>}</div>
          {disegni.length === 0 && <div style={{ marginTop: 8, color: '#595959', fontSize: 13 }}>Nessun disegno collegato.</div>}
          {disegni.map(d => (
            <Button key={d._id} type="link" icon={<FileTextOutlined />} style={{ padding: '10px 0', height: 'auto', fontSize: 15, display: 'block' }}
              onClick={() => (/\.(dxf|dwg|stp|step|igs|iges|brep|brp|stl)$/i.test(d.nome)
                ? navigate(`/documenti/${d._id}`) // disegni CAD e modelli 3D: si guardano nella scheda, con il visualizzatore
                : apriFile(d).catch(() => message.error('File non disponibile')))}>
              {d.nome}{d.revisione ? ` · Rev. ${d.revisione}` : ''}
            </Button>
          ))}
        </div>

        <Button type="primary" block icon={<CameraOutlined />} style={grande} loading={invio} onClick={() => cam.current.click()}>Scatta foto</Button>
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={e => invia(e.target.files)} />
        <Button block icon={<PictureOutlined />} style={{ ...grande, height: 48, fontSize: 15 }} disabled={invio} onClick={() => gal.current.click()}>Scegli dalla galleria</Button>
        <input ref={gal} type="file" accept="image/*" multiple hidden onChange={e => invia(e.target.files)} />
        <div>
          <label htmlFor="nota-foto" style={{ color: '#595959', fontSize: 13, display: 'block', marginBottom: 6 }}>Nota (facoltativa, va con le prossime foto)</label>
          <Input.TextArea id="nota-foto" rows={2} value={nota} onChange={e => setNota(e.target.value)} style={{ fontSize: 15 }} />
        </div>

        <div style={{ background: '#fff', borderRadius: 10, padding: 14, border: '1px solid #f0f0f0' }}>
          <b style={{ fontSize: 14 }}>Ultime foto ({foto.length})</b>
          {foto.length === 0 && <div style={{ color: '#595959', fontSize: 13, marginTop: 6 }}>Nessuna foto per questo componente.</div>}
          {foto.slice(0, 6).map(f => (
            <div key={f._id} style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10, cursor: 'pointer' }}
              onClick={() => apriFile(f).catch(() => message.error('File non disponibile'))}>
              <div style={{ width: 64, height: 64, borderRadius: 8, background: '#e8edf3', overflow: 'hidden', flex: 'none' }}>
                {miniature[f._id] && <img alt="" src={miniature[f._id]} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
              </div>
              <div style={{ fontSize: 14 }}>
                <div>{new Date(f.createdAt).toLocaleString().slice(0, -3)} · {f.caricatoDa}</div>
                <div style={{ color: '#595959', fontSize: 13 }}>{f.note || 'senza nota'}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
