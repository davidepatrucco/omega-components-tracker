// 2.0: clienti → anni → commesse. La pagina Commesse di sempre resta com'è.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Input, Modal, Progress, Space, Table, Tag, Tooltip, Typography, message } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api';
import { useAuth } from '../AuthContext';

const { Title, Text } = Typography;

export default function Clienti() {
  const [clienti, setClienti] = useState([]);
  const [cerca, setCerca] = useState('');
  const [scelta, setScelta] = useState(null); // { cliente, anno }
  const [commesse, setCommesse] = useState([]);
  const [carica, setCarica] = useState(false);
  const [nuovo, setNuovo] = useState(null); // nome nella finestra "Nuovo cliente"
  const { user } = useAuth();
  const ufficio = ['ADMIN', 'UFF'].includes(user?.profilo);

  const aggiorna = () => api.get('/api/clienti').then(r => setClienti(r.data)).catch(() => message.error('Errore nel caricamento dei clienti'));
  useEffect(() => { aggiorna(); }, []);

  const creaCliente = async () => {
    try {
      await api.post('/api/clienti', { nome: nuovo });
      message.success(`Cliente ${nuovo.trim()} aggiunto`);
      setNuovo(null);
      aggiorna();
    } catch (e) {
      message.error(e?.response?.data?.error || 'Cliente non aggiunto');
    }
  };

  const apri = async (cliente, anno) => {
    setScelta({ cliente, anno });
    setCarica(true);
    try {
      const r = await api.get(`/api/clienti/${cliente._id}/commesse`, { params: { anno: anno ?? 'nessuno' } });
      setCommesse(r.data);
    } catch (e) {
      message.error('Errore nel caricamento delle commesse');
    } finally {
      setCarica(false);
    }
  };

  const visibili = clienti.filter(c => c.nome.toLowerCase().includes(cerca.trim().toLowerCase()));

  return (
    <div style={{ padding: 24 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <Title level={2}>Clienti</Title>
        {ufficio && <Space>
          <Button icon={<PlusOutlined />} onClick={() => setNuovo('')}>Nuovo cliente</Button>
          <Tooltip title="Si crea nella pagina Commesse; il cliente è il nome della commessa">
            <Link to="/commesse"><Button type="primary" icon={<PlusOutlined />}>Nuova commessa</Button></Link>
          </Tooltip>
        </Space>}
      </div>
      <Modal open={nuovo !== null} title="Nuovo cliente" okText="Aggiungi" cancelText="Annulla" okButtonProps={{ disabled: !nuovo?.trim() }}
        onOk={creaCliente} onCancel={() => setNuovo(null)} destroyOnClose>
        <Input autoFocus placeholder="Nome cliente" value={nuovo || ''} onChange={e => setNuovo(e.target.value)} onPressEnter={() => nuovo?.trim() && creaCliente()} />
        <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>Le commesse con questo nome (maiuscole e minuscole non contano) finiscono da sole sotto questo cliente.</Text>
      </Modal>
      <Card>
        <Input.Search placeholder="Cerca cliente" allowClear style={{ maxWidth: 320, marginBottom: 16 }} onChange={e => setCerca(e.target.value)} />
        <Table rowKey="_id" size="small" dataSource={visibili} pagination={false}
          columns={[
            { title: 'Cliente', dataIndex: 'nome', key: 'nome', render: n => <b>{n}</b> },
            { title: 'Commesse', dataIndex: 'commesse', key: 'commesse', width: 100 },
            { title: 'Anni', key: 'anni', render: (_, c) => c.anni.map(a => (
              <Tag key={a.anno ?? 'nessuno'} color={scelta?.cliente._id === c._id && scelta.anno === a.anno ? 'blue' : undefined}
                style={{ cursor: 'pointer', marginBottom: 4 }} onClick={() => apri(c, a.anno)}>
                {a.anno ?? 'senza anno'} · {a.commesse}
              </Tag>
            )) },
          ]} />
      </Card>
      {scelta && (
        <Card style={{ marginTop: 24 }} title={`${scelta.cliente.nome} · ${scelta.anno ?? 'senza anno'}`}>
          <Table rowKey="_id" size="small" loading={carica} dataSource={commesse} pagination={false}
            columns={[
              { title: 'Codice', dataIndex: 'code', key: 'code', width: 100, render: (c, r) => <Link to={`/commesse/${r._id}`}>{c}</Link> },
              { title: 'Nome', dataIndex: 'name', key: 'name', width: 140, ellipsis: true },
              { title: 'Note', dataIndex: 'notes', key: 'notes', ellipsis: true, render: n => n || <Text type="secondary">—</Text> },
              { title: 'Consegna', dataIndex: 'deliveryDate', key: 'deliveryDate', width: 120, render: d => d ? dayjs(d).format('DD/MM/YYYY') : '—' },
              { title: 'Documenti', dataIndex: 'documenti', key: 'documenti', width: 100 },
              { title: 'Da verificare', dataIndex: 'daVerificare', key: 'daVerificare', width: 130,
                render: n => (n ? <Tag color="red">{n} da verificare</Tag> : <Text type="secondary">nessuno</Text>) },
              { title: 'Avanzamento', key: 'avanzamento', width: 170, render: (_, c) => (c.componenti
                ? <Tooltip title={`${c.spediti} componenti spediti su ${c.componenti}`}><Progress percent={Math.round(100 * c.spediti / c.componenti)} size="small" /></Tooltip>
                : <Text type="secondary">nessun componente</Text>) },
            ]} />
        </Card>
      )}
    </div>
  );
}
