// 2.0: scheda documento. Anteprima, attributo, revisione, componente, note, collaudo, verifica, registro, QR.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Col, Empty, Input, Modal, Popconfirm, Row, Select, Space, Spin, Tag, Timeline, Tooltip, Typography, message } from 'antd';
import { ArrowLeftOutlined, PrinterOutlined, DownloadOutlined, DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { ATTRIBUTI, ANTEPRIMA, apriFile, stampaQR, urlFile } from '../v2/documenti';
import { getStatusLabel, getStatusColor } from '../utils/statusUtils';

const { Title, Text } = Typography;
const COLLAUDO = ['', 'Richiesto, non fatto', 'Fatto', 'Non serve'];
// Visualizzatori caricati solo quando servono (three, dxf-viewer e occt pesano qualche MB)
const VisoreDxf = lazy(() => import('../v2/VisoreDxf'));
const Visore3D = lazy(() => import('../v2/Visore3D'));
const DISEGNO_CAD = /\.(dxf|dwg)$/i;
const MODELLO_3D = /\.(stp|step|igs|iges|brep|brp|stl)$/i;
// Nomi leggibili per le righe del registro (backend: note = campo, from/to = valori).
const CAMPI = {
  attributo: { nome: 'Attributo', valori: v => ATTRIBUTI[v]?.etichetta },
  verificato: { nome: 'Verifica', valori: v => ({ true: 'verificato', false: 'non verificato' }[v]) },
  revisione: { nome: 'Revisione' },
  collaudo: { nome: 'Collaudo' },
  note: { nome: 'Note' },
  componentId: { nome: 'Componente collegato', valori: v => (v === '—' ? '—' : 'cambiato') },
  'nuova revisione': { nome: 'Nuova revisione' },
};

export default function Documento() {
  const { id } = useParams();
  const { user } = useAuth();
  const solaLettura = user?.profilo === 'OFFICINA';
  const [doc, setDoc] = useState(null);
  const [commessa, setCommessa] = useState(null);
  const [componenti, setComponenti] = useState([]);
  const [anteprima, setAnteprima] = useState(null);
  const [salvato, setSalvato] = useState(null);
  const [bozza, setBozza] = useState({});
  const [errore, setErrore] = useState(null);
  const [nuovaRev, setNuovaRev] = useState(null); // { revisione, file } nella finestra "Carica nuova revisione"
  const [invio, setInvio] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const d = (await api.get(`/api/documenti/${id}`)).data;
        setDoc(d);
        setBozza({ revisione: d.revisione, note: d.note });
        const [c, comp] = await Promise.all([
          api.get(`/api/commesse/${d.commessaId}`),
          api.get(`/api/components/commessa/${d.commessaId}`),
        ]);
        setCommessa(c.data);
        setComponenti(comp.data || []);
      } catch (e) {
        setErrore(e?.response?.status === 404 ? 'Documento non trovato' : 'Errore nel caricamento');
      }
    })();
  }, [id]);

  // anteprima del file attuale; si ricarica quando arriva una nuova revisione
  useEffect(() => {
    if (!doc || !ANTEPRIMA(doc.nome)) { setAnteprima(null); return undefined; }
    let url;
    urlFile(doc._id).then(u => { url = u; setAnteprima(u); }).catch(() => setAnteprima(null));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [doc?._id, doc?.sha256]);

  const caricaRevisione = async () => {
    setInvio(true);
    try {
      const fd = new FormData();
      fd.append('revisione', nuovaRev.revisione || '');
      fd.append('file', nuovaRev.file, nuovaRev.file.name);
      const r = await api.post(`/api/documenti/${id}/revisione`, fd);
      setDoc(r.data);
      setBozza(b => ({ ...b, revisione: r.data.revisione }));
      setNuovaRev(null);
      message.success('Nuova revisione caricata: va verificata di nuovo');
    } catch (e) {
      message.error(e?.response?.data?.error || 'Caricamento non riuscito');
    } finally {
      setInvio(false);
    }
  };

  const cestina = async () => {
    try {
      await api.delete(`/api/documenti/${id}`);
      message.success("Spostato nel cestino: si recupera dall'Archivio documenti");
      navigate(`/commesse/${doc.commessaId}#documenti`);
    } catch (e) {
      message.error(e?.response?.data?.error || 'Non spostato nel cestino');
    }
  };

  const salva = async (campi) => {
    try {
      const r = await api.patch(`/api/documenti/${id}`, campi);
      setDoc(r.data);
      setSalvato(new Date());
    } catch (e) {
      message.error(e?.response?.data?.error || 'Modifica non salvata');
    }
  };

  if (errore) return <div style={{ padding: 24 }}><Empty description={errore} /></div>;
  if (!doc) return <div style={{ padding: 48, textAlign: 'center' }}><Spin /></div>;

  const componente = componenti.find(c => c._id === doc.componentId);
  const cornice = doc.verificato ? '#389e0d' : '#cf1322';

  return (
    <div style={{ padding: 24 }}>
      <Space style={{ marginBottom: 16 }}>
        <Link to={`/commesse/${doc.commessaId}#documenti`}><Button icon={<ArrowLeftOutlined />}>Commessa {commessa?.code}</Button></Link>
      </Space>
      <Title level={3} style={{ marginTop: 0 }}>{doc.nome}</Title>
      <Text type="secondary">
        {commessa ? `${commessa.code} · ${commessa.name}` : ''}{doc.percorso ? ` · cartella d'origine ${doc.percorso}` : ''} · caricato da {doc.caricatoDa}{doc.origine === 'officina' ? ' (officina)' : ''} il {new Date(doc.createdAt).toLocaleString()}
      </Text>
      <Row gutter={24} style={{ marginTop: 16 }}>
        <Col xs={24} lg={15}>
          <div style={{ border: `3px solid ${cornice}`, borderRadius: 8, overflow: 'hidden', background: '#f5f5f5', minHeight: 420 }}>
            <div style={{ padding: '6px 12px', background: doc.verificato ? '#f6ffed' : '#fff1f0', color: cornice, fontSize: 13 }}>
              {doc.verificato ? 'Cornice verde: verificato' : 'Cornice rossa: non ancora verificato'}
            </div>
            {anteprima && /\.pdf$/i.test(doc.nome) && <iframe title="anteprima" src={anteprima} style={{ width: '100%', height: '70vh', border: 0 }} />}
            {anteprima && !/\.pdf$/i.test(doc.nome) && <img alt={doc.nome} src={anteprima} style={{ maxWidth: '100%', display: 'block', margin: '0 auto' }} />}
            {DISEGNO_CAD.test(doc.nome) && <Suspense fallback={<Spin />}><VisoreDxf key={doc.sha256} documentoId={doc._id} /></Suspense>}
            {MODELLO_3D.test(doc.nome) && <Suspense fallback={<Spin />}><Visore3D key={doc.sha256} documento={doc} /></Suspense>}
            {!ANTEPRIMA(doc.nome) && !DISEGNO_CAD.test(doc.nome) && !MODELLO_3D.test(doc.nome) && (
              <div style={{ padding: 48, textAlign: 'center' }}>
                <p>Questo formato non si vede nel browser.</p>
                <Button icon={<DownloadOutlined />} onClick={() => apriFile(doc).catch(() => message.error('File non disponibile'))}>Scarica</Button>
              </div>
            )}
          </div>
        </Col>
        <Col xs={24} lg={9}>
          <Card size="small" title="Dati" extra={salvato && <Text type="secondary">Salvato alle {salvato.toLocaleTimeString().slice(0, 5)}</Text>}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              <div>
                <Text strong>Verifica</Text>
                <div style={{ marginTop: 6 }}>
                  <Button.Group>
                    <Button type={!doc.verificato ? 'primary' : 'default'} danger={!doc.verificato} disabled={solaLettura}
                      onClick={() => doc.verificato && salva({ verificato: false })}>Non verificato</Button>
                    <Button type={doc.verificato ? 'primary' : 'default'} disabled={solaLettura} style={doc.verificato ? { background: '#389e0d', borderColor: '#389e0d' } : {}}
                      onClick={() => !doc.verificato && salva({ verificato: true })}>Verificato</Button>
                  </Button.Group>
                </div>
              </div>
              <div>
                <Text strong>Attributo</Text>
                <Select style={{ width: '100%', marginTop: 6 }} value={doc.attributo} disabled={solaLettura}
                  onChange={v => salva({ attributo: v })}
                  options={Object.entries(ATTRIBUTI).map(([k, v]) => ({ value: k, label: v.etichetta }))} />
                <Text type="secondary" style={{ fontSize: 12 }}>{ATTRIBUTI[doc.attributo]?.nota}{doc.motivo ? ` Scelto da solo: ${doc.motivo.toLowerCase()}.` : ''}</Text>
              </div>
              <div>
                <Text strong>Componente collegato</Text>
                <Select style={{ width: '100%', marginTop: 6 }} allowClear showSearch optionFilterProp="label" placeholder="Nessuno"
                  value={doc.componentId || undefined} disabled={solaLettura}
                  onChange={v => salva({ componentId: v || '' })}
                  options={componenti.map(c => ({ value: c._id, label: `${c.descrizioneComponente}${c.componentNotes ? ' · ' + c.componentNotes : ''}` }))} />
              </div>
              <Row gutter={12}>
                <Col span={10}>
                  <Text strong>Revisione</Text>
                  <Input style={{ marginTop: 6 }} value={bozza.revisione} disabled={solaLettura}
                    onChange={e => setBozza(b => ({ ...b, revisione: e.target.value }))}
                    onBlur={() => bozza.revisione !== doc.revisione && salva({ revisione: bozza.revisione })} />
                </Col>
                <Col span={14}>
                  <Text strong>Collaudo</Text>
                  <Select style={{ width: '100%', marginTop: 6 }} value={doc.collaudo} disabled={solaLettura}
                    onChange={v => salva({ collaudo: v })}
                    options={COLLAUDO.map(v => ({ value: v, label: v || '—' }))} />
                </Col>
              </Row>
              <div>
                <Text strong>Note</Text>
                <Input.TextArea style={{ marginTop: 6 }} rows={3} value={bozza.note} disabled={solaLettura}
                  onChange={e => setBozza(b => ({ ...b, note: e.target.value }))}
                  onBlur={() => bozza.note !== doc.note && salva({ note: bozza.note })} />
              </div>
              <Tooltip title={componente ? '' : 'Collega prima un componente'}>
                <Button icon={<PrinterOutlined />} block disabled={!componente}
                  onClick={() => stampaQR({ componente, commessa, documento: doc })}>Stampa con QR</Button>
              </Tooltip>
              <Button block icon={<DownloadOutlined />} onClick={() => apriFile(doc).catch(() => message.error('File non disponibile'))}>Apri il file</Button>
              {!solaLettura && <Button block icon={<UploadOutlined />} onClick={() => setNuovaRev({ revisione: '', file: null })}>Carica nuova revisione</Button>}
              {!solaLettura && (
                <Popconfirm title="Spostare il documento nel cestino?" description="Si recupera dall'Archivio documenti, pulsante Cestino."
                  okText="Sposta" cancelText="Annulla" onConfirm={cestina}>
                  <Button block danger icon={<DeleteOutlined />}>Sposta nel cestino</Button>
                </Popconfirm>
              )}
            </Space>
          </Card>
          {(doc.versioni || []).length > 0 && (
            <Card size="small" title={`Revisioni precedenti (${doc.versioni.length})`} style={{ marginTop: 16 }}>
              {doc.versioni.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                  <div>
                    <div>{v.revisione ? `Rev. ${v.revisione} · ` : ''}{v.nome}</div>
                    <Text type="secondary" style={{ fontSize: 12 }}>sostituita il {new Date(v.date).toLocaleString()} · {v.user}</Text>
                  </div>
                  <Button size="small" onClick={() => apriFile(doc, i).catch(() => message.error('File non disponibile'))}>Apri</Button>
                </div>
              ))}
            </Card>
          )}
          <Card size="small" title="Registro" style={{ marginTop: 16 }}>
            <Timeline items={[...(doc.history || [])].reverse().map(h => {
              const campo = CAMPI[h.note];
              const valore = x => campo?.valori?.(x) ?? x;
              return {
                color: h.to === 'cancellato' ? 'red' : 'blue',
                children: <><div>{campo ? `${campo.nome}: ${valore(h.from)} → ${valore(h.to)}` : h.to}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>{new Date(h.date).toLocaleString()} · {h.user}{!campo && h.note ? ` · ${h.note}` : ''}</Text></>,
              };
            })} />
          </Card>
          <Modal open={!!nuovaRev} title="Carica nuova revisione" okText="Carica" cancelText="Annulla"
            okButtonProps={{ disabled: !nuovaRev?.file, loading: invio }} onOk={caricaRevisione} onCancel={() => setNuovaRev(null)} destroyOnClose>
            <p>Il file attuale{doc.revisione ? ` (Rev. ${doc.revisione})` : ''} resta consultabile tra le revisioni precedenti. La nuova revisione va verificata di nuovo.</p>
            <Text strong>Revisione</Text>
            <Input style={{ margin: '6px 0 12px' }} placeholder="per esempio B" value={nuovaRev?.revisione}
              onChange={e => setNuovaRev(n => ({ ...n, revisione: e.target.value }))} />
            <input type="file" onChange={e => setNuovaRev(n => ({ ...n, file: e.target.files[0] || null }))} />
          </Modal>
          {componente && <Card size="small" style={{ marginTop: 16 }}>
            <Text>Componente: <b>{componente.descrizioneComponente}</b> · stato <Tag color={getStatusColor(componente.status)}>{getStatusLabel(componente.status)}</Tag></Text>
          </Card>}
        </Col>
      </Row>
    </div>
  );
}
