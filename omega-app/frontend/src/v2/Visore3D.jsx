// 2.0: visualizzatore di modelli 3D (STEP, IGES, BREP con occt-import-js; STL con three).
// Trascinare per ruotare, rotella o pizzico per ingrandire, tasto destro o due dita per spostare.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Spin } from 'antd';
import * as three from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import occtimportjs from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { api } from '../api';

export const FORMATI_3D = /\.(stp|step|igs|iges|brep|brp|stl)$/i;

async function geometrie(buffer, nome) {
  if (/\.stl$/i.test(nome)) return [{ geometry: new STLLoader().parse(buffer), colore: null }];
  const occt = await occtimportjs({ locateFile: () => wasmUrl });
  const dati = new Uint8Array(buffer);
  const r = /\.(igs|iges)$/i.test(nome) ? occt.ReadIgesFile(dati, null)
    : /\.(brep|brp)$/i.test(nome) ? occt.ReadBrepFile(dati, null) : occt.ReadStepFile(dati, null);
  if (!r || !r.success || !r.meshes.length) throw new Error('modello non leggibile');
  return r.meshes.map(m => {
    const g = new three.BufferGeometry();
    g.setAttribute('position', new three.Float32BufferAttribute(m.attributes.position.array, 3));
    if (m.attributes.normal) g.setAttribute('normal', new three.Float32BufferAttribute(m.attributes.normal.array, 3));
    if (m.index) g.setIndex(new three.BufferAttribute(Uint32Array.from(m.index.array), 1));
    if (!m.attributes.normal) g.computeVertexNormals();
    return { geometry: g, colore: m.color ? new three.Color(m.color[0], m.color[1], m.color[2]) : null };
  });
}

export default function Visore3D({ documento, altezza = '70vh' }) {
  const box = useRef(null);
  const [stato, setStato] = useState('carico');

  useEffect(() => {
    let vivo = true, renderer = null, ciclo = null, osserva = null, controlli = null;
    const scena = new three.Scene();
    setStato('carico');
    (async () => {
      try {
        const r = await api.get(`/api/documenti/${documento._id}/file`, { responseType: 'arraybuffer' });
        const parti = await geometrie(r.data, documento.nome);
        if (!vivo) return;
        scena.background = new three.Color('#f5f5f5');
        scena.add(new three.HemisphereLight(0xffffff, 0x888888, 2));
        const luce = new three.DirectionalLight(0xffffff, 1.5);
        scena.add(luce);
        const gruppo = new three.Group();
        for (const p of parti) {
          gruppo.add(new three.Mesh(p.geometry, new three.MeshStandardMaterial({ color: p.colore || 0x9aa4b0, metalness: 0.2, roughness: 0.6, side: three.DoubleSide })));
        }
        scena.add(gruppo);
        const sfera = new three.Box3().setFromObject(gruppo).getBoundingSphere(new three.Sphere());
        const el = box.current;
        const camera = new three.PerspectiveCamera(45, el.clientWidth / el.clientHeight, sfera.radius / 100, sfera.radius * 100);
        camera.position.copy(sfera.center).add(new three.Vector3(1, 0.8, 1.2).normalize().multiplyScalar(sfera.radius * 2.6));
        renderer = new three.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(window.devicePixelRatio);
        renderer.setSize(el.clientWidth, el.clientHeight);
        el.appendChild(renderer.domElement);
        controlli = new OrbitControls(camera, renderer.domElement);
        controlli.target.copy(sfera.center);
        osserva = new ResizeObserver(() => {
          camera.aspect = el.clientWidth / el.clientHeight;
          camera.updateProjectionMatrix();
          renderer.setSize(el.clientWidth, el.clientHeight);
        });
        osserva.observe(el);
        const disegna = () => {
          luce.position.copy(camera.position);
          controlli.update();
          renderer.render(scena, camera);
          ciclo = requestAnimationFrame(disegna);
        };
        disegna();
        setStato('ok');
      } catch (e) {
        if (vivo) setStato('errore');
      }
    })();
    return () => {
      vivo = false;
      if (ciclo) cancelAnimationFrame(ciclo);
      if (osserva) osserva.disconnect();
      if (controlli) controlli.dispose();
      scena.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      if (renderer) { renderer.dispose(); renderer.domElement.remove(); }
    };
  }, [documento._id, documento.nome]);

  return (
    <div style={{ position: 'relative', height: altezza, background: '#f5f5f5' }}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      {stato === 'carico' && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Spin /></div>}
      {stato === 'errore' && <div style={{ position: 'absolute', inset: 0, padding: 24 }}><Alert type="warning" message="Modello 3D non leggibile: scaricalo e aprilo con il programma CAD." /></div>}
    </div>
  );
}
