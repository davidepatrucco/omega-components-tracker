// 2.0: domande aperte. Il cliente risponde e carica i file da solo; la risposta si salva uscendo dal campo.
import React, { useEffect, useRef, useState } from 'react';
import { Button, Card, Input, Space, Tag, Typography, message } from 'antd';
import { PaperClipOutlined, UploadOutlined } from '@ant-design/icons';
import { api } from '../api';

const { Title, Text, Paragraph } = Typography;
const mb = n => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

function Domanda({ d, aggiorna }) {
  const [testo, setTesto] = useState(d.risposta);
  const [invio, setInvio] = useState(false);
  const file = useRef(null);

  const salva = async () => {
    if (testo === d.risposta) return;
    try {
      aggiorna((await api.patch(`/api/domande/${d._id}`, { risposta: testo })).data);
      message.success('Risposta salvata');
    } catch (e) {
      message.error('Risposta non salvata');
    }
  };

  const carica = async (lista) => {
    const files = Array.from(lista || []);
    if (!files.length) return;
    setInvio(true);
    try {
      const fd = new FormData();
      files.forEach(f => fd.append('files', f, f.name));
      aggiorna((await api.post(`/api/domande/${d._id}/allegati`, fd)).data);
      message.success(`File caricati: ${files.length}`);
    } catch (e) {
      message.error('Caricamento non riuscito');
    } finally {
      setInvio(false);
      file.current.value = '';
    }
  };

  const scarica = async (a) => {
    const r = await api.get(`/api/domande/${d._id}/allegati/${a._id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    const link = document.createElement('a');
    link.href = url; link.download = a.nome; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const risposta = d.risposta || d.allegati.length;
  return (
    <Card style={{ marginBottom: 16 }} title={<Space><Tag color={risposta ? 'green' : 'orange'}>{d.numero}</Tag>{d.titolo}</Space>}
      extra={d.aggiornatoIl && <Text type="secondary" style={{ fontSize: 12 }}>{d.rispostoDa} · {new Date(d.aggiornatoIl).toLocaleString()}</Text>}>
      <Paragraph>{d.testo}</Paragraph>
      <Input.TextArea rows={3} placeholder="Scrivi qui la risposta" value={testo} onChange={e => setTesto(e.target.value)} onBlur={salva} />
      <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <Button icon={<UploadOutlined />} loading={invio} onClick={() => file.current.click()}>Carica file</Button>
        <input ref={file} type="file" multiple hidden onChange={e => carica(e.target.files)} />
        <div>
          {d.allegati.map(a => (
            <div key={a._id}>
              <Button type="link" icon={<PaperClipOutlined />} style={{ padding: 0 }} onClick={() => scarica(a).catch(() => message.error('File non disponibile'))}>{a.nome}</Button>
              <Text type="secondary" style={{ fontSize: 12 }}> · {mb(a.size)} · {a.caricatoDa}</Text>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export default function Domande() {
  const [domande, setDomande] = useState([]);
  useEffect(() => {
    api.get('/api/domande').then(r => setDomande(r.data)).catch(() => message.error('Errore nel caricamento delle domande'));
  }, []);
  const aggiorna = nuova => setDomande(lista => lista.map(d => (d._id === nuova._id ? nuova : d)));
  const risposte = domande.filter(d => d.risposta || d.allegati.length).length;

  return (
    <div style={{ padding: 24, maxWidth: 900 }}>
      <Title level={2}>Domande aperte</Title>
      <Paragraph type="secondary">
        Le risposte che servono a Bifa per andare avanti: {risposte} su {domande.length} con risposta.
        La risposta si salva da sola quando esci dal campo; i file si possono caricare a ogni domanda.
      </Paragraph>
      {domande.map(d => <Domanda key={d._id} d={d} aggiorna={aggiorna} />)}
    </div>
  );
}
