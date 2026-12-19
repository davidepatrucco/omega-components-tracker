// 2.0: visualizzatore di disegni DXF e DWG (il DWG arriva già convertito in DXF dal server, con LibreDWG).
// Trascinare per spostare, rotella o pizzico per ingrandire. Solo visione: le misure non ci sono.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Spin } from 'antd';
import * as three from 'three';
import { DxfViewer } from 'dxf-viewer';
import carattere from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { api } from '../api';

export default function VisoreDxf({ documentoId, altezza = '70vh' }) {
  const box = useRef(null);
  const [stato, setStato] = useState('carico');
  const [errore, setErrore] = useState('');

  useEffect(() => {
    let viewer = null, url = null, vivo = true;
    setStato('carico');
    (async () => {
      try {
        const r = await api.get(`/api/documenti/${documentoId}/dxf`, { responseType: 'blob' });
        url = URL.createObjectURL(r.data);
        viewer = new DxfViewer(box.current, { clearColor: new three.Color('#ffffff'), autoResize: true, colorCorrection: true });
        await viewer.Load({ url, fonts: [carattere] });
        if (vivo) setStato('ok');
      } catch (e) {
        if (!vivo) return;
        let msg = 'Disegno non leggibile: scaricalo e aprilo con il programma CAD.';
        const dati = e?.response?.data;
        if (dati instanceof Blob) {
          try {
            const j = JSON.parse(await dati.text());
            if (j.dettaglio === 'convertitore non installato') msg = 'Il convertitore dei DWG non è installato sul server.';
          } catch (x) { /* risposta non in formato JSON */ }
        }
        setErrore(msg);
        setStato('errore');
      }
    })();
    return () => {
      vivo = false;
      try { if (viewer) viewer.Destroy(); } catch (x) { /* già chiuso */ }
      if (url) URL.revokeObjectURL(url);
    };
  }, [documentoId]);

  return (
    <div style={{ position: 'relative', height: altezza, background: '#fff' }}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      {stato === 'carico' && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Spin /></div>
      )}
      {stato === 'errore' && <div style={{ position: 'absolute', inset: 0, padding: 24, background: '#fff' }}><Alert type="warning" message={errore} /></div>}
    </div>
  );
}
