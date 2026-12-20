// 2.0: archivio documenti. Ricerca su tutte le commesse, nei nomi e dentro il testo dei file, con cestino.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, Input, Select, Space, Table, Tag, Typography, message } from 'antd';
import { DeleteOutlined, RollbackOutlined } from '@ant-design/icons';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { ATTRIBUTI, apriFile } from '../v2/documenti';

const { Title, Text } = Typography;
const COLLAUDO = [
  { value: 'Richiesto, non fatto', label: 'Richiesto, non fatto' },
  { value: 'Fatto', label: 'Fatto' },
  { value: 'Non serve', label: 'Non serve' },
  { value: 'nessuno', label: 'Non indicato' },
];

export default function Archivio() {
  const { user } = useAuth();
  const officina = user?.profilo === 'OFFICINA';
  const [clienti, setClienti] = useState([]);
  const [filtri, setFiltri] = useState({ q: '' });
  const [testo, setTesto] = useState('');
  const [cestino, setCestino] = useState(false);
  const [dati, setDati] = useState({ risultati: [], troppi: false });
  const [carica, setCarica] = useState(false);

  useEffect(() => { api.get('/api/clienti').then(r => setClienti(r.data)).catch(() => {}); }, []);
  // la ricerca parte mezzo secondo dopo l'ultima lettera
  useEffect(() => { const t = setTimeout(() => setFiltri(f => ({ ...f, q: testo })), 400); return () => clearTimeout(t); }, [testo]);

  const aggiorna = async () => {
    setCarica(true);
    try {
      const params = Object.fromEntries(Object.entries({ ...filtri, cestino: cestino ? '1' : '' }).filter(([, v]) => v !== undefined && v !== ''));
      setDati((await api.get('/api/documenti/archivio', { params })).data);
    } catch (e) {
      message.error('Errore nella ricerca');
    } finally {
      setCarica(false);
    }
  };
  useEffect(() => { aggiorna(); }, [filtri, cestino]);

  const anni = useMemo(() => {
    const s = new Set();
    clienti.filter(c => !filtri.clienteId || c._id === filtri.clienteId).forEach(c => c.anni.forEach(a => a.anno && s.add(a.anno)));
    return [...s].sort((a, b) => b - a);
  }, [clienti, filtri.clienteId]);

  const imposta = (k, v) => setFiltri(f => ({ ...f, [k]: v }));
  const ripristina = async d => {
    try { await api.post(`/api/documenti/${d._id}/ripristina`); message.success(`${d.nome} ripristinato`); aggiorna(); }
    catch (e) { message.error('Ripristino non riuscito'); }
  };

  const colonne = [
    { title: 'Documento', dataIndex: 'nome', key: 'nome', width: 260,
      render: (n, d) => cestino ? n : <Link to={`/documenti/${d._id}`}>{n}</Link> },
    { title: 'Cliente · commessa', key: 'commessa', width: 190,
      render: (_, d) => <Link to={`/commesse/${d.commessaId}#documenti`}>{d.cliente || '—'} · {d.commessaCode || '—'}</Link> },
    { title: 'Attributo', dataIndex: 'attributo', key: 'attributo', width: 130,
      render: a => <Tag color={ATTRIBUTI[a]?.colore}>{ATTRIBUTI[a]?.etichetta || a}</Tag> },
    { title: 'Trovato in', dataIndex: 'dove', key: 'dove', render: t => t ? <Text type="secondary" style={{ fontSize: 12 }}>{t}</Text> : '—' },
    { title: 'Data', dataIndex: 'createdAt', key: 'data', width: 100, render: d => new Date(d).toLocaleDateString() },
    { title: '', key: 'azioni', width: 110, render: (_, d) => cestino
      ? <Button size="small" icon={<RollbackOutlined />} onClick={() => ripristina(d)}>Ripristina</Button>
      : <Button size="small" onClick={() => apriFile(d).catch(() => message.error('File non disponibile'))}>Apri</Button> },
  ];

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <Title level={2} style={{ margin: 0 }}>{cestino ? 'Cestino' : 'Archivio documenti'}</Title>
        {!officina && (
          <Button icon={cestino ? undefined : <DeleteOutlined />} onClick={() => setCestino(c => !c)}>
            {cestino ? 'Torna all\'archivio' : 'Cestino'}
          </Button>
        )}
      </div>
      <Card style={{ marginTop: 16 }}>
        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search allowClear placeholder="Cerca in nomi e contenuto dei file" style={{ width: 320 }} value={testo} onChange={e => setTesto(e.target.value)} />
          <Select allowClear placeholder="Tutti i clienti" style={{ width: 180 }} showSearch optionFilterProp="label" value={filtri.clienteId}
            onChange={v => setFiltri(f => ({ ...f, clienteId: v, anno: undefined }))} options={clienti.map(c => ({ value: c._id, label: c.nome }))} />
          <Select allowClear placeholder="Tutti gli anni" style={{ width: 130 }} value={filtri.anno} onChange={v => imposta('anno', v)}
            options={anni.map(a => ({ value: a, label: String(a) }))} />
          <Select allowClear placeholder="Tutti gli attributi" style={{ width: 170 }} value={filtri.attributo} onChange={v => imposta('attributo', v)}
            options={Object.entries(ATTRIBUTI).filter(([k]) => !officina || ['PRODUZIONE', 'OFFICINA'].includes(k)).map(([k, v]) => ({ value: k, label: v.etichetta }))} />
          <Select allowClear placeholder="Collaudo: qualsiasi" style={{ width: 190 }} value={filtri.collaudo} onChange={v => imposta('collaudo', v)} options={COLLAUDO} />
        </Space>
        {dati.troppi && <Alert style={{ marginBottom: 12 }} type="info" message="Più di 200 documenti: si vedono i 200 più recenti. Restringi la ricerca con i filtri." />}
        <Table rowKey="_id" size="small" loading={carica} dataSource={dati.risultati} columns={colonne} pagination={{ pageSize: 25 }} scroll={{ x: 1000 }}
          locale={{ emptyText: cestino ? 'Il cestino è vuoto' : 'Nessun documento trovato' }} />
        {officina && <Text type="secondary" style={{ fontSize: 12 }}>Dall'officina si vedono solo i documenti Produzione e Officina.</Text>}
      </Card>
    </div>
  );
}
