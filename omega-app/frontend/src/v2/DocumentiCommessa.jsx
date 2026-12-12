// 2.0: documenti della commessa, sotto i componenti in Dettaglio Commessa.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, Progress, Select, Space, Table, Tag, Typography, message } from 'antd';
import { CheckCircleTwoTone, FolderOpenOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api';
import { ATTRIBUTI, apriFile, caricaFile } from './documenti';

const { Title, Text } = Typography;

export default function DocumentiCommessa({ commessa, componenti }) {
  const [docs, setDocs] = useState([]);
  const [carica, setCarica] = useState(false);
  const [progresso, setProgresso] = useState(null);
  const [esiti, setEsiti] = useState(null);
  const [attributo, setAttributo] = useState();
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

  const visibili = docs.filter(d => (!attributo || d.attributo === attributo) && (!componente || d.componentId === componente));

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
    { title: 'Rev.', dataIndex: 'revisione', key: 'revisione', width: 60, render: r => r || '—' },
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
          <Select allowClear placeholder="Tutti gli attributi" style={{ width: 170 }} value={attributo} onChange={setAttributo}
            options={Object.entries(ATTRIBUTI).map(([k, v]) => ({ value: k, label: v.etichetta }))} />
          <Select allowClear showSearch placeholder="Tutti i componenti" style={{ width: 190 }} value={componente}
            optionFilterProp="label"
            onChange={v => { const p = new URLSearchParams(params); if (v) p.set('componente', v); else p.delete('componente'); setParams(p, { replace: true }); }}
            options={componenti.filter(c => c._id).map(c => ({ value: c._id, label: c.descrizioneComponente }))} />
          <Button icon={<UploadOutlined />} onClick={() => inputFile.current.click()} disabled={!!progresso}>Carica file</Button>
          <Button type="primary" icon={<FolderOpenOutlined />} onClick={() => inputCartella.current.click()} disabled={!!progresso}>Importa cartella</Button>
          <input ref={inputFile} type="file" multiple hidden onChange={e => invia(e.target.files)} />
          <input ref={inputCartella} type="file" multiple hidden webkitdirectory="" directory="" onChange={e => invia(e.target.files)} />
        </Space>
      </div>
      {progresso && <Progress percent={Math.round(100 * progresso.fatti / progresso.totale)} format={() => `${progresso.fatti} di ${progresso.totale}`} style={{ marginBottom: 16 }} />}
      {riepilogo}
      <Table rowKey="_id" size="small" loading={carica} dataSource={visibili} columns={colonne} pagination={{ pageSize: 20 }} scroll={{ x: 1000 }}
        locale={{ emptyText: docs.length ? 'Nessun documento con questi filtri' : 'Nessun documento: usa "Importa cartella" o "Carica file"' }} />
    </Card>
  );
}
