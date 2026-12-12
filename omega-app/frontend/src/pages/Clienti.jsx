// 2.0: clienti → anni → commesse. La pagina Commesse di sempre resta com'è.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Input, Table, Tag, Typography, message } from 'antd';
import dayjs from 'dayjs';
import { api } from '../api';

const { Title, Text } = Typography;

export default function Clienti() {
  const [clienti, setClienti] = useState([]);
  const [cerca, setCerca] = useState('');
  const [scelta, setScelta] = useState(null); // { cliente, anno }
  const [commesse, setCommesse] = useState([]);
  const [carica, setCarica] = useState(false);

  useEffect(() => {
    api.get('/api/clienti').then(r => setClienti(r.data)).catch(() => message.error('Errore nel caricamento dei clienti'));
  }, []);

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
      <Title level={2}>Clienti</Title>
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
              { title: 'Codice', dataIndex: 'code', key: 'code', render: (c, r) => <Link to={`/commesse/${r._id}`}>{c}</Link> },
              { title: 'Nome', dataIndex: 'name', key: 'name' },
              { title: 'Note', dataIndex: 'notes', key: 'notes', render: n => n || <Text type="secondary">—</Text> },
              { title: 'Consegna', dataIndex: 'deliveryDate', key: 'deliveryDate', width: 120, render: d => d ? dayjs(d).format('DD/MM/YYYY') : '—' },
            ]} />
        </Card>
      )}
    </div>
  );
}
