// 2.0: funzioni comuni per i documenti (commessa, scheda documento, officina, Lavorazioni).
import QRCode from 'qrcode';
import { api } from '../api';

export const ATTRIBUTI = {
  PRODUZIONE: { etichetta: 'Produzione', colore: 'blue', nota: 'Lo vedono ufficio e officina.' },
  OFFICINA: { etichetta: 'Officina', colore: 'cyan', nota: "Caricato dall'officina. Lo vedono ufficio e officina." },
  RDO: { etichetta: 'RDO', colore: 'purple', nota: "Lo vede solo l'ufficio, non l'officina." },
  GESTIONALE: { etichetta: 'Gestionale', colore: 'gold', nota: "Lo vede solo l'ufficio, non l'officina." },
  DA_VERIFICARE: { etichetta: 'Da verificare', colore: 'red', nota: "Lo vede solo l'ufficio finché non si sceglie l'attributo." },
};

export const ANTEPRIMA = nome => /\.(pdf|png|jpe?g|gif|webp)$/i.test(nome || '');

// Il file arriva con l'accesso dell'utente (intestazione Authorization), quindi si scarica come blob.
// versione: indice di una revisione precedente (doc.versioni), altrimenti il file attuale
export async function urlFile(id, versione) {
  const r = await api.get(`/api/documenti/${id}/file`, { responseType: 'blob', params: versione === undefined ? {} : { versione } });
  return URL.createObjectURL(r.data);
}

export async function apriFile(doc, versione) {
  const nome = versione === undefined ? doc.nome : doc.versioni[versione].nome;
  const w = window.open('', '_blank'); // aperta subito, altrimenti il browser la blocca
  try {
    const url = await urlFile(doc._id, versione);
    if (ANTEPRIMA(nome) && w) { w.location.href = url; return; }
    if (w) w.close();
    const a = document.createElement('a');
    a.href = url; a.download = nome; a.click();
  } catch (e) {
    if (w) w.close();
    throw e;
  }
}

// Carica i file a gruppi di 10 (l'import di una cartella può contenere centinaia di file).
// percorsi: cartella d'origine di ciascun file (webkitRelativePath), stesso ordine dei file.
export async function caricaFile(commessaId, files, { percorsi = [], componentId, note, origine, avanzamento } = {}) {
  const esiti = [];
  for (let i = 0; i < files.length; i += 10) {
    const fd = new FormData();
    fd.append('commessaId', commessaId);
    if (componentId) fd.append('componentId', componentId);
    if (note) fd.append('note', note);
    if (origine) fd.append('origine', origine);
    fd.append('percorsi', JSON.stringify(percorsi.slice(i, i + 10)));
    files.slice(i, i + 10).forEach(f => fd.append('files', f, f.name));
    const r = await api.post('/api/documenti/carica', fd);
    esiti.push(...r.data.esiti);
    if (avanzamento) avanzamento(Math.min(i + 10, files.length), files.length);
  }
  return esiti;
}

// Foto ridotta sul telefono prima dell'invio: lato lungo 1600 px, jpeg, di solito sotto 1 MB.
export async function riduciFoto(file, lato = 1600) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/i.test(file.type)) return file;
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, lato / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (e) {
    return file; // formato che il browser non sa disegnare: si manda com'è
  }
}

export const indirizzoOfficina = componentId => `${window.location.origin}/officina/${componentId}`;

// Foglio da stampare con i QR: il telefono li inquadra con la fotocamera e apre la pagina officina del componente.
// etichette: [{ componente, commessa, documento? }]
export async function stampaEtichette(etichette, titolo) {
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const w = window.open('', '_blank'); // aperta subito, altrimenti il browser la blocca
  if (!w) return;
  const box = await Promise.all(etichette.map(async ({ componente, commessa, documento }) => {
    const url = indirizzoOfficina(componente._id);
    const qr = await QRCode.toDataURL(url, { width: 360, margin: 1 });
    return `<div class="box"><img src="${qr}" alt="QR"><div>
<h1>${esc(componente.descrizioneComponente)}</h1>
<p>${esc(componente.componentNotes)}</p>
<p>Commessa ${esc(commessa.code)} · ${esc(commessa.name)}</p>
${documento ? `<p>Disegno: ${esc(documento.nome)}${documento.revisione ? ' · Rev. ' + esc(documento.revisione) : ''}</p>` : ''}
<p class="u">${esc(url)}</p></div></div>`;
  }));
  w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(titolo)}</title>
<style>body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;margin:24px;color:#111}
.box{display:flex;gap:24px;align-items:center;border:1px solid #999;padding:16px;max-width:640px;margin-bottom:12px;break-inside:avoid}
img{width:180px;height:180px}h1{font-size:20px;margin:0 0 8px}p{margin:4px 0;font-size:14px}.u{font-size:11px;color:#555;word-break:break-all}
@media print{button{display:none}}</style></head><body>
${box.join('\n')}
<p><button onclick="print()">Stampa</button></p></body></html>`);
  w.document.close();
}

export const stampaQR = ({ componente, commessa, documento }) =>
  stampaEtichette([{ componente, commessa, documento }], `QR ${componente.descrizioneComponente}`);
