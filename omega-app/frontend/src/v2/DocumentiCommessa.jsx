// 2.0: documenti della commessa, sotto i componenti in Dettaglio Commessa.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Empty, Input, Progress, Radio, Select, Space, Table, Tabs, Tag, Typography, message } from 'antd';
import { CheckCircleTwoTone, FolderOpenOutlined, PrinterOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api';
import { ATTRIBUTI, apriFile, caricaFile, stampaEtichette, urlFile } from './documenti';

const { Title, Text } = Typography;

export default function DocumentiCommessa({ commessa, componenti }) {
  const [docs, setDocs] = useState([]);
  const [carica, setCarica] = useState(false);
  const [progresso, setProgresso] = useState(null);
  const [esiti, setEsiti] = useState(null);
  const [attributo, setAttributo] = useState('');
  const [cerca, setCerca] = useState('');
  const [trovati, setTrovati] = useState(null); // id dei documenti trovati cercando nome e testo, null se non si cerca
  const [scheda, setScheda] = useState('documenti');
  const [params, setParams] = useSearchParams();
  const componente = params.get('componente') || undefined;
  const inputFile = useRef(null);
  const inputCartella = useRef(null);

  const codice = useMemo(() => Object.fromEntries(componenti.filter(c => c._id).map(c => [c._id, c.descrizioneComponente])), [componenti]);

  const aggiorna = async () => {
    setCarica(true);
    try {
      setDocs((await api.get('/api/documenti', { params: { commessaId: commessa._id } })).data);
    } catch (e) {
      message.error('Errore nel caricamento dei documenti');
    } finally {
      setCarica(false);
    }
  };
  useEffect(() => { if (commessa?._id) aggiorna(); }, [commessa?._id]);
  // arrivando da Lavorazioni o dalla scheda documento (#documenti) si scende fino a qui
  useEffect(() => {
    if (window.location.hash === '#documenti' && docs.length) {
      document.getElementById('documenti')?.scrollIntoView({ block: 'start' });
    }
  }, [docs.length]);

  const invia = async (lista) => {
    const files = Array.from(lista || []);
    if (!files.length) return;
    setEsiti(null);
    setProgresso({ fatti: 0, totale: files.length });
    try {
      const r = await caricaFile(commessa._id, files, {
        percorsi: files.map(f => f.webkitRelativePath || ''),
        avanzamento: (fatti, totale) => setProgresso({ fatti, totale }),
      });
      setEsiti(r);
      await aggiorna();
    } catch (e) {
      message.error(e?.response?.data?.error || 'Caricamento non riuscito');
    } finally {
      setProgresso(null);
      if (inputFile.current) inputFile.current.value = '';
      if (inputCartella.current) inputCartella.current.value = '';
    }
  };

  // ricerca nel nome e dentro il testo dei file di questa commessa (stessa ricerca dell'Archivio documenti)
  useEffect(() => {
    const q = cerca.trim();
    if (!q) { setTrovati(null); return undefined; }
    const t = setTimeout(() => {
      api.get('/api/documenti/archivio', { params: { q, commessaId: commessa._id } })
        .then(r => setTrovati(new Set(r.data.risultati.map(d => d._id))))
        .catch(() => message.error('Ricerca non riuscita'));
    }, 400);
    return () => clearTimeout(t);
  }, [cerca, commessa?._id]);

  const delComponente = docs.filter(d => !componente || d.componentId === componente);
  const conteggi = {};
  delComponente.forEach(d => { conteggi[d.attributo] = (conteggi[d.attributo] || 0) + 1; });
  const visibili = delComponente.filter(d => (!attributo || d.attributo === attributo) && (!trovati || trovati.has(d._id)));
  const foto = delComponente.filter(d => d.origine === 'officina');

  const riepilogo = esiti && (() => {
    const caricati = esiti.filter(e => e.esito === 'caricato');
    const per = {};
    caricati.forEach(e => { per[e.attributo] = (per[e.attributo] || 0) + 1; });
    const doppioni = esiti.filter(e => e.esito === 'doppione');
    const ripristinati = esiti.filter(e => e.esito === 'ripristinato');
    const errori = esiti.filter(e => e.esito === 'errore');
    return (
      <Alert
        style={{ marginBottom: 16 }}
        type={errori.length ? 'warning' : 'success'}
        closable
        onClose={() => setEsiti(null)}
        message={`Caricati ${caricati.length} file su ${esiti.length}` +
          (caricati.length ? ': ' + Object.entries(per).map(([a, n]) => `${ATTRIBUTI[a]?.etichetta || a} ${n}`).join(', ') : '')}
        description={<>
          {caricati.filter(e => e.componentId).length > 0 && <div>Collegati da soli a un componente: {caricati.filter(e => e.componentId).length}</div>}
          {doppioni.length > 0 && <div>Già presenti, non caricati di nuovo: {doppioni.map(d => d.uguale === d.nome ? d.nome : `${d.nome} (uguale a ${d.uguale})`).join(', ')}</div>}
          {ripristinati.length > 0 && <div>Erano stati cancellati e sono tornati: {ripristinati.map(d => d.nome).join(', ')}</div>}
          {errori.length > 0 && <div>Non salvati: {errori.map(d => d.nome).join(', ')}</div>}
          {(per.DA_VERIFICARE || 0) > 0 && <div>{per.DA_VERIFICARE} da verificare: l'officina non li vede finché non si sceglie l'attributo.</div>}
        </>}
      />
    );
  })();

  const colonne = [
    { title: 'Nome', dataIndex: 'nome', key: 'nome', width: 220, render: (n, d) => <Link to={`/documenti/${d._id}`}>{n}</Link> },
    { title: 'Attributo', dataIndex: 'attributo', key: 'attributo', width: 130,
      render: a => <Tag color={ATTRIBUTI[a]?.colore}>{ATTRIBUTI[a]?.etichetta || a}</Tag> },
    { title: 'Componente', dataIndex: 'componentId', key: 'componentId', width: 150, render: id => (id && codice[id]) || '—' },
    { title: 'Tipo', key: 'tipo', width: 60, render: (_, d) => (/\.(\w{1,5})$/.exec(d.nome)?.[1] || '—').toUpperCase() },
    { title: 'Rev.', dataIndex: 'revisione', key: 'revisione', width: 60, render: r => r || '—' },
    { title: 'Collaudo', dataIndex: 'collaudo', key: 'collaudo', width: 120, render: c => c || '—' },
    { title: 'Verificato', dataIndex: 'verificato', key: 'verificato', width: 90,
      render: v => v ? <CheckCircleTwoTone twoToneColor="#52c41a" /> : <Text type="secondary">no</Text> },
    { title: 'Cartella d\'origine', dataIndex: 'percorso', key: 'percorso', width: 180, render: p => p || '—' },
    { title: 'Caricato', key: 'caricato', width: 170,
      render: (_, d) => `${new Date(d.createdAt).toLocaleDateString()} · ${d.caricatoDa}${d.origine === 'officina' ? ' (officina)' : ''}` },
    { title: '', key: 'apri', width: 70, render: (_, d) => <Button size="small" onClick={() => apriFile(d).catch(() => message.error('File non disponibile'))}>Apri</Button> },
  ];

  return (
    <Card style={{ marginTop: 24 }} id="documenti">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <Title level={3} style={{ margin: 0 }}>Documenti ({docs.length})</Title>
        <Space wrap>
          <Select allowClear showSearch placeholder="Tutti i componenti" style={{ width: 190 }} value={componente}
            optionFilterProp="label"
            onChange={v => { const p = new URLSearchParams(params); if (v) p.set('componente', v); else p.delete('componente'); setParams(p, { replace: true }); }}
            options={componenti.filter(c => c._id).map(c => ({ value: c._id, label: c.descrizioneComponente }))} />
          <Button icon={<UploadOutlined />} onClick={() => inputFile.current.click()} disabled={!!progresso}>Carica file</Button>
          <Button icon={<PrinterOutlined />} disabled={!componenti.some(c => c._id)}
            onClick={() => stampaEtichette(componenti.filter(c => c._id).map(c => ({ componente: c, commessa })), `QR commessa ${commessa.code}`)}>
            Stampa QR commessa
          </Button>
          <Button type="primary" icon={<FolderOpenOutlined />} onClick={() => inputCartella.current.click()} disabled={!!progresso}>Importa cartella</Button>
          <input ref={inputFile} type="file" multiple hidden onChange={e => invia(e.target.files)} />
          <input ref={inputCartella} type="file" multiple hidden webkitdirectory="" directory="" onChange={e => invia(e.target.files)} />
        </Space>
      </div>
      {progresso && <Progress percent={Math.round(100 * progresso.fatti / progresso.totale)} format={() => `${progresso.fatti} di ${progresso.totale}`} style={{ marginBottom: 16 }} />}
      {riepilogo}
      <Tabs activeKey={scheda} onChange={setScheda} items={[
        { key: 'documenti', label: `Documenti (${delComponente.length})`, children: <>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <Radio.Group optionType="button" value={attributo} onChange={e => setAttributo(e.target.value)}
              options={[{ value: '', label: `Tutti ${delComponente.length}` },
                ...Object.entries(ATTRIBUTI).map(([k, v]) => ({ value: k, label: `${v.etichetta} ${conteggi[k] || 0}` }))]} />
            <Input.Search allowClear placeholder="Cerca: nome file o testo" style={{ maxWidth: 280 }} value={cerca} onChange={e => setCerca(e.target.value)} />
          </div>
          <Table rowKey="_id" size="small" loading={carica} dataSource={visibili} columns={colonne} pagination={{ pageSize: 20 }} scroll={{ x: 1150 }}
            locale={{ emptyText: docs.length ? 'Nessun documento con questi filtri' : 'Nessun documento: usa "Importa cartella" o "Carica file"' }} />
        </> },
        { key: 'foto', label: `Foto officina (${foto.length})`, children: <FotoOfficina foto={foto} codice={codice} /> },
      ]} />
    </Card>
  );
}

// Foto caricate dall'officina, le più recenti prima, con chi le ha fatte, quando e la nota.
function FotoOfficina({ foto, codice }) {
  const [miniature, setMiniature] = useState({});
  // ponytail: miniature scaricate una per una (le prime 60); servizio di miniature sul server se le foto diventano centinaia
  const prime = foto.slice(0, 60);
  const chiave = prime.map(f => f._id).join();
  useEffect(() => {
    let vivo = true;
    const urls = {};
    (async () => {
      for (const f of prime) {
        let u = null;
        try { u = await urlFile(f._id); } catch (e) { /* miniatura mancante */ }
        if (!vivo) { if (u) URL.revokeObjectURL(u); return; }
        if (u) { urls[f._id] = u; setMiniature({ ...urls }); }
      }
    })();
    return () => { vivo = false; Object.values(urls).forEach(u => URL.revokeObjectURL(u)); };
  }, [chiave]);
  if (!foto.length) return <Empty description="Nessuna foto dall'officina per questa commessa" />;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
      {prime.map(f => (
        <div key={f._id} style={{ width: 180, cursor: 'pointer' }} onClick={() => apriFile(f).catch(() => message.error('File non disponibile'))}>
          <div style={{ width: 180, height: 135, borderRadius: 8, background: '#e8edf3', overflow: 'hidden' }}>
            {miniature[f._id] && <img alt={f.nome} src={miniature[f._id]} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
          <div style={{ fontSize: 13, marginTop: 6 }}><b>{(f.componentId && codice[f.componentId]) || '—'}</b></div>
          <div style={{ fontSize: 12 }}>{new Date(f.createdAt).toLocaleString().slice(0, -3)} · {f.caricatoDa}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>{f.note || 'senza nota'}</Text>
        </div>
      ))}
      {foto.length > prime.length && <Text type="secondary">Mostrate le ultime {prime.length} foto su {foto.length}.</Text>}
    </div>
  );
}
