// 2.0: classificazione automatica dei documenti. Regole prese da classifier.py del prototipo di Massimo.
// L'attributo decide chi vede il file: l'officina vede solo PRODUZIONE e OFFICINA,
// quindi un documento con prezzi deve finire in GESTIONALE anche se sta in una cartella di disegni.
const path = require('path');

const PREZZI = /€\s*\d|\d[\d.,]*\s*€|\bEUR\s*\d|\b(prezzo|price|importo|totale imponibile|totale documento|costo unitario|prezzo unitario|sconto|iva|vat)\b/i;
const CAD = new Set(['.dwg', '.dxf', '.stp', '.step', '.sldprt', '.slddrw']);
const DISEGNI = new Set(['.pdf', '.tif', '.tiff']);
const UFFICIO = new Set(['.pdf', '.tif', '.tiff', '.doc', '.docx', '.xls', '.xlsx', '.xlsm']);

// Testo di un pdf con pdf.js (Mozilla). pdf-parse 1.1.1 è stato scartato: leggendo di fila pdf costruiti
// allo stesso modo restituiva testo vuoto a file alterni (un pdf con prezzi sarebbe finito all'officina).
async function testoPdf(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pagine = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      // Una riga di testo = pezzi alla stessa altezza sulla pagina. Le righe servono a leggere le fatture.
      const righe = [];
      let riga = [], y = null;
      for (const it of c.items) {
        if (typeof it.str !== 'string') continue;
        const yy = Math.round(it.transform[5]);
        if (y !== null && Math.abs(yy - y) > 2 && riga.length) { righe.push(riga.join(' ')); riga = []; }
        if (it.str.trim()) riga.push(it.str.trim());
        y = yy;
        if (it.hasEOL && riga.length) { righe.push(riga.join(' ')); riga = []; y = null; }
      }
      if (riga.length) righe.push(riga.join(' '));
      pagine.push(righe.join('\n'));
    }
    return pagine.join('\n');
  } finally {
    await doc.destroy();
  }
}

// Testo del file, per cercare i prezzi. { testo, letto: false } se il formato non si legge o la lettura fallisce.
async function estraiTesto(buffer, nome) {
  const ext = path.extname(nome).toLowerCase();
  try {
    if (ext === '.pdf') return { testo: await testoPdf(buffer), letto: true };
    if (['.xlsx', '.xlsm', '.xls'].includes(ext)) {
      const XLSX = require('xlsx');
      const wb = XLSX.read(buffer, { type: 'buffer' });
      return { testo: wb.SheetNames.map(s => XLSX.utils.sheet_to_csv(wb.Sheets[s])).join('\n'), letto: true };
    }
    if (ext === '.docx') return { testo: (await require('mammoth').extractRawText({ buffer })).value, letto: true };
    if (['.txt', '.csv'].includes(ext)) return { testo: buffer.toString('utf8'), letto: true };
  } catch (e) {
    return { testo: '', letto: false };
  }
  return { testo: '', letto: false };
}

// percorso = cartella d'origine + nome, come arriva dall'import della cartella (es. "RDO/offerta_cliente.pdf").
function classifica({ nome, percorso, testo, letto }) {
  const ext = path.extname(nome).toLowerCase();
  const p = `/${percorso || ''}/${nome}`.toLowerCase().replace(/\\/g, '/');
  const n = nome.toLowerCase();

  if (PREZZI.test(testo || '')) return { attributo: 'GESTIONALE', motivo: 'Nel testo ci sono prezzi o importi' };
  if (ext === '.zip') return { attributo: 'GESTIONALE', motivo: 'Archivio zip: gestionale finché non si verifica' };
  if (CAD.has(ext)) return { attributo: 'PRODUZIONE', motivo: 'File CAD o 3D' };
  if (/rdo|richiesta[_-]offerta|offerta/.test(p)) return { attributo: 'RDO', motivo: 'Cartella o nome da richiesta di offerta' };
  if (DISEGNI.has(ext) && (/produzione|\/prod|disegn|drawing|cad/.test(p) || /^(rotc|zpp_rotc)/.test(n) || /disegno|drawing|tavola/.test(n))) {
    return { attributo: 'PRODUZIONE', motivo: 'Disegno riconosciuto dalla cartella o dal nome' };
  }
  // Un pdf o tif con testo non letto potrebbe avere prezzi: non lo si dà all'officina senza verifica.
  if (UFFICIO.has(ext) && !letto && !DISEGNI.has(ext)) return { attributo: 'DA_VERIFICARE', motivo: 'Testo non letto: da verificare' };
  if (UFFICIO.has(ext)) return { attributo: 'GESTIONALE', motivo: "Documento d'ufficio" };
  if (/amministrazione|gestionale|contabilita/.test(p)) return { attributo: 'GESTIONALE', motivo: 'Cartella amministrativa' };
  return { attributo: 'DA_VERIFICARE', motivo: 'Non abbastanza informazioni' };
}

// Componente della commessa il cui codice compare nel nome del file (codici di almeno 5 caratteri, vince il più lungo).
function trovaComponente(nome, componenti) {
  const pulisci = s => (s || '').toLowerCase().replace(/[\s._-]/g, '');
  const n = pulisci(path.basename(nome, path.extname(nome)));
  let migliore = null;
  for (const c of componenti) {
    const codice = pulisci(c.descrizioneComponente);
    if (codice.length >= 5 && n.includes(codice) && (!migliore || codice.length > pulisci(migliore.descrizioneComponente).length)) migliore = c;
  }
  return migliore;
}

module.exports = { estraiTesto, classifica, trovaComponente };
