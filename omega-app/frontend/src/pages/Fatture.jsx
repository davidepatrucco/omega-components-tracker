// 2.0: archivio fatture di acquisto. Fornitori e anni, ricerca per codice o descrizione articolo, caricamento.
// Le righe si leggono una volta al caricamento: XML della fattura elettronica (tutti i fornitori)
// oppure pdf con la stampa standard della fattura elettronica (come Minerva). Gli altri file restano in archivio.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AutoComplete, Button, Card, Col, Input, InputNumber, List, Modal, Progress, Row, Space, Table, Tag, Typography, message } from 'antd';
import { EditOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api';

const { Title, Text, Paragraph } = Typography;
const euro = v => (v == null ? '—' : `${Number(v).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`);
const giorno = d => (d ? new Date(d).toLocaleDateString('it-IT') : '—');
const LETTURA = { xml: ['green', 'XML'], pdf: ['blue', 'PDF letto'], nessuna: ['default', 'solo archivio'] };

async function apri(f) {
  const w = window.open('', '_blank');
  try {
    const r = await api.get(`/api/fatture/${f._id}/file`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (w && /\.pdf$/i.test(f.nome)) { w.location.href = url; return; }
    if (w) w.close();
    const a = document.createElement('a'); a.href = url; a.download = f.nome; a.click();
  } catch (e) {
    if (w) w.close();
    message.error('File non disponibile');
  }
}

export default function Fatture() {
  const [fornitori, setFornitori] = useState([]);
  const [scelta, setScelta] = useState({ fornitore: undefined, anno: undefined });
  const [fatture, setFatture] = useState([]);
  const [cerca, setCerca] = useState('');
  const [righe, setRighe] = useState(null);
  const [carico, setCarico] = useState(null); // { files, fornitore, anno }
  const [progresso, setProgresso] = useState(null);
  const [esiti, setEsiti] = useState(null);
  const [modifica, setModifica] = useState(null);
  const input = useRef(null);

  const aggiornaFornitori = () => api.get('/api/fatture/fornitori').then(r => setFornitori(r.data)).catch(() => message.error('Errore nel caricamento dei fornitori'));
  const aggiornaFatture = () => api.get('/api/fatture', { params: scelta }).then(r => setFatture(r.data)).catch(() => {});
  useEffect(() => { aggiornaFornitori(); }, []);
  useEffect(() => { aggiornaFatture(); }, [scelta]);

  const cercaRighe = async q => {
    setCerca(q);
    if (!q.trim()) { setRighe(null); return; }
    try { setRighe((await api.get('/api/fatture/righe', { params: { q, ...scelta } })).data); }
    catch (e) { message.error('Errore nella ricerca'); }
  };
  useEffect(() => { if (cerca.trim()) cercaRighe(cerca); }, [scelta]);

  const invia = async () => {
    const { files, fornitore, anno } = carico;
    setCarico(null);
    setProgresso({ fatti: 0, totale: files.length });
    const tutti = [];
    try {
      for (let i = 0; i < files.length; i += 10) {
        const fd = new FormData();
        if (fornitore) fd.append('fornitore', fornitore);
        if (anno) fd.append('anno', anno);
        files.slice(i, i + 10).forEach(f => fd.append('files', f, f.name));
        tutti.push(...(await api.post('/api/fatture/carica', fd)).data.esiti);
        setProgresso({ fatti: Math.min(i + 10, files.length), totale: files.length });
      }
    } catch (e) {
      message.error('Caricamento interrotto');
    } finally {
      setEsiti(tutti);
      setProgresso(null);
      input.current.value = '';
      aggiornaFornitori();
      aggiornaFatture();
    }
  };

  const salvaModifica = async () => {
    try {
      await api.patch(`/api/fatture/${modifica._id}`, { fornitore: modifica.fornitore, anno: modifica.anno, numero: modifica.numero });
      setModifica(null);
      aggiornaFornitori();
      aggiornaFatture();
    } catch (e) { message.error('Modifica non salvata'); }
  };

  const totale = fornitori.reduce((t, f) => t + f.fatture, 0);
  const anniScelti = (fornitori.find(f => f.fornitore === scelta.fornitore)?.anni) ||
    Object.values(fornitori.flatMap(f => f.anni).reduce((m, a) => { m[a.anno] = { anno: a.anno, fatture: (m[a.anno]?.fatture || 0) + a.fatture }; return m; }, {}))
      .sort((a, b) => (b.anno || 0) - (a.anno || 0));

  const riepilogo = esiti && (() => {
    const ok = esiti.filter(e => e.esito === 'caricata');
    const lette = ok.filter(e => e.lettura !== 'nessuna');
    const doppioni = esiti.filter(e => e.esito === 'doppione');
    const errori = esiti.filter(e => e.esito === 'errore');
    return <Alert closable onClose={() => setEsiti(null)} style={{ marginBottom: 16 }} type={errori.length ? 'warning' : 'success'}
      message={`Caricate ${ok.length} fatture su ${esiti.length}: righe lette da ${lette.length} (${lette.reduce((t, e) => t + e.righe, 0)} righe)`}
      description={<>
        {ok.length > lette.length && <div>Solo in archivio, righe non lette: {ok.filter(e => e.lettura === 'nessuna').map(e => `${e.nome} (${e.fornitore})`).join(', ')}</div>}
        {doppioni.length > 0 && <div>Già presenti: {doppioni.map(d => d.nome).join(', ')}</div>}
        {errori.length > 0 && <div>Non salvate: {errori.map(d => d.nome).join(', ')}</div>}
      </>} />;
  })();

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <Title level={2} style={{ margin: 0 }}>Fatture di acquisto</Title>
        <Button type="primary" icon={<UploadOutlined />} disabled={!!progresso} onClick={() => input.current.click()}>Carica fatture</Button>
        <input ref={input} type="file" multiple hidden accept=".pdf,.xml,.p7m,application/pdf,text/xml"
          onChange={e => e.target.files.length && setCarico({ files: Array.from(e.target.files), fornitore: scelta.fornitore || '', anno: null })} />
      </div>
      <Paragraph type="secondary" style={{ marginTop: 8 }}>
        Le righe si leggono una volta, al caricamento della fattura: dai file XML della fattura elettronica di qualsiasi fornitore,
        e dai pdf con la stampa standard della fattura elettronica (come quelli di Minerva). Gli altri file restano in archivio e si trovano cercando.
      </Paragraph>
      {progresso && <Progress percent={Math.round(100 * progresso.fatti / progresso.totale)} format={() => `${progresso.fatti} di ${progresso.totale}`} />}
      {riepilogo}
      <Row gutter={16}>
        <Col xs={24} md={6}>
          <Card size="small" title="Fornitori">
            <List size="small" dataSource={[{ fornitore: undefined, fatture: totale }, ...fornitori]} renderItem={f => (
              <List.Item style={{ cursor: 'pointer', fontWeight: scelta.fornitore === f.fornitore ? 600 : 400 }}
                onClick={() => setScelta({ fornitore: f.fornitore, anno: undefined })}>
                <span>{f.fornitore === undefined ? 'Tutti' : f.fornitore}</span><Text type="secondary">{f.fatture}</Text>
              </List.Item>
            )} />
          </Card>
          <Card size="small" title="Anno" style={{ marginTop: 16 }}>
            <List size="small" dataSource={[{ anno: undefined, fatture: anniScelti.reduce((t, a) => t + a.fatture, 0) }, ...anniScelti]} renderItem={a => (
              <List.Item style={{ cursor: 'pointer', fontWeight: scelta.anno === a.anno ? 600 : 400 }} onClick={() => setScelta(s => ({ ...s, anno: a.anno }))}>
                <span>{a.anno === undefined ? 'Tutti gli anni' : (a.anno || 'senza anno')}</span><Text type="secondary">{a.fatture}</Text>
              </List.Item>
            )} />
          </Card>
        </Col>
        <Col xs={24} md={18}>
          <Card size="small" title="Codice o descrizione articolo">
            <Input.Search allowClear enterButton="Cerca" placeholder="es. LTL01376 oppure carter" onSearch={cercaRighe}
              onChange={e => !e.target.value && cercaRighe('')} style={{ maxWidth: 420 }} />
            {righe && (
              <>
                {righe.ultimi.length > 0 && (
                  <div style={{ margin: '12px 0' }}>
                    <Text strong>Ultimo prezzo: </Text>
                    {righe.ultimi.slice(0, 8).map(u => (
                      <Tag key={u.codice} style={{ marginBottom: 4 }}>{u.codice}: {euro(u.prezzo)}{u.unita ? `/${u.unita}` : ''} · {giorno(u.data)} · {u.fornitore}</Tag>
                    ))}
                    {righe.ultimi.length > 8 && <Text type="secondary">e altri {righe.ultimi.length - 8} codici</Text>}
                  </div>
                )}
                <Table size="small" rowKey={(r, i) => `${r.fatturaId}-${i}`} dataSource={righe.righe} pagination={{ pageSize: 20 }} scroll={{ x: 900 }}
                  locale={{ emptyText: 'Nessuna riga trovata' }}
                  columns={[
                    { title: 'Data', dataIndex: 'data', width: 100, render: giorno },
                    { title: 'Fornitore', dataIndex: 'fornitore', width: 170 },
                    { title: 'Fattura', key: 'f', width: 100, render: (_, r) => <a onClick={() => apri({ _id: r.fatturaId, nome: r.nome })}>n. {r.numero || '—'}</a> },
                    { title: 'Codice', dataIndex: 'codice', width: 170 },
                    { title: 'Descrizione', dataIndex: 'descrizione' },
                    { title: 'Quantità', dataIndex: 'quantita', width: 90, align: 'right', render: (q, r) => `${Number(q).toLocaleString('it-IT')} ${r.unita || ''}` },
                    { title: 'Prezzo unitario', dataIndex: 'prezzo', width: 120, align: 'right', render: euro },
                  ]} />
              </>
            )}
          </Card>
          <Card size="small" style={{ marginTop: 16 }} title={`Fatture${scelta.fornitore ? ` · ${scelta.fornitore}` : ''}${scelta.anno ? ` · ${scelta.anno}` : ''} (${fatture.length})`}>
            <Table size="small" rowKey="_id" dataSource={fatture} pagination={{ pageSize: 20 }} scroll={{ x: 800 }}
              locale={{ emptyText: 'Nessuna fattura: usa "Carica fatture"' }}
              columns={[
                { title: 'Data', dataIndex: 'data', width: 100, render: giorno },
                { title: 'Fornitore', dataIndex: 'fornitore', width: 180 },
                { title: 'Numero', dataIndex: 'numero', width: 90, render: n => n || '—' },
                { title: 'File', dataIndex: 'nome', render: (n, f) => <a onClick={() => apri(f)}>{n}</a> },
                { title: 'Imponibile', dataIndex: 'imponibile', width: 110, align: 'right', render: euro },
                { title: 'Righe', dataIndex: 'lettura', width: 120, render: l => <Tag color={LETTURA[l]?.[0]}>{LETTURA[l]?.[1] || l}</Tag> },
                { title: '', key: 'm', width: 50, render: (_, f) => <Button size="small" icon={<EditOutlined />} title="Correggi fornitore, anno, numero" onClick={() => setModifica({ ...f })} /> },
              ]} />
          </Card>
        </Col>
      </Row>

      <Modal open={!!carico} title={`Carica ${carico?.files.length || 0} fatture`} okText="Carica" cancelText="Annulla"
        onOk={invia} onCancel={() => { setCarico(null); input.current.value = ''; }}>
        <Paragraph>Fornitore e anno si leggono da soli dalle fatture elettroniche (XML) e dai pdf con la stampa standard.
          Per gli altri file si usano questi:</Paragraph>
        <Space direction="vertical" style={{ width: '100%' }}>
          <AutoComplete style={{ width: '100%' }} placeholder="Fornitore (facoltativo)" value={carico?.fornitore}
            options={fornitori.map(f => ({ value: f.fornitore }))} onChange={v => setCarico(c => ({ ...c, fornitore: v }))}
            filterOption={(i, o) => o.value.toLowerCase().includes(i.toLowerCase())} />
          <InputNumber style={{ width: '100%' }} placeholder="Anno (facoltativo)" min={2000} max={2100} value={carico?.anno}
            onChange={v => setCarico(c => ({ ...c, anno: v }))} />
        </Space>
      </Modal>

      <Modal open={!!modifica} title={modifica?.nome} okText="Salva" cancelText="Annulla" onOk={salvaModifica} onCancel={() => setModifica(null)}>
        <Space direction="vertical" style={{ width: '100%' }}>
          <AutoComplete style={{ width: '100%' }} placeholder="Fornitore" value={modifica?.fornitore}
            options={fornitori.map(f => ({ value: f.fornitore }))} onChange={v => setModifica(m => ({ ...m, fornitore: v }))} />
          <InputNumber style={{ width: '100%' }} placeholder="Anno" min={2000} max={2100} value={modifica?.anno} onChange={v => setModifica(m => ({ ...m, anno: v }))} />
          <Input placeholder="Numero" value={modifica?.numero} onChange={e => setModifica(m => ({ ...m, numero: e.target.value }))} />
        </Space>
      </Modal>
    </div>
  );
}
