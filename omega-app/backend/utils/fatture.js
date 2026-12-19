// 2.0: lettura delle fatture di acquisto, una volta sola al caricamento.
// - XML della fattura elettronica (FatturaPA): stesso formato per tutti i fornitori.
// - PDF con la stampa standard della fattura elettronica ("Cedente/prestatore (fornitore)",
//   colonne "Cod. articolo Descrizione Quantità Prezzo unitario UM ... %IVA Prezzo totale"),
//   come quelle di Minerva. Il prototipo di Massimo leggeva solo queste.
// Se il formato non si riconosce, la fattura resta in archivio e si trova cercando nel testo.
const path = require('path');
const { XMLParser } = require('fast-xml-parser');
const { estraiTesto } = require('./classifica');

const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const dataIso = s => {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s || '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
};

// Riga che chiude un articolo: [descrizione] quantità prezzo [UM] [sconto] %IVA totale
// (l'unità di misura a volte manca, es. "LASER AISI304 60/10 45X310 2,00 8,00 22,00 16,00")
const FINE_RIGA = /^(.*?)\s*(\d[\d.]*,\d{2,4})\s+(\d[\d.]*,\d{2,6})\s+(?:([A-Za-z]{1,5})\s+)?(?:(-?\d[\d.]*,\d{2})\s+)?(\d{1,2},\d{2})\s+(-?\d[\d.]*,\d{2})$/;
const SALTA = [/^Rif\./i, /^DDT\s/i, /^Cod\. articolo/i, /^Sconto o$/i, /^magg\.$/i, /^%IVA/i, /^(del\s*)?Forn\.\)$/i, /^[.=]+$/, /^Pagina \d+ di \d+/i];
// "(cod. del Forn.)" dopo il codice, spezzato in punti diversi: "X (cod. del" + "Forn.)", "X (cod." + "del Forn.)"
const MARCA = /^(\S*?)\s*\(cod\.(?:\s*del)?(?:\s*Forn\.?\))?\s*$/i;
// codice, "(cod. del Forn.)" e descrizione sulla stessa riga: "TT303135_7 (cod. del Forn.) LASER FE 150/10 ..."
const MARCA_IN_RIGA = /^(\S*?)\s*\(cod\.\s*del\s*Forn\.?\)\s+(.+)$/i;

function leggiPdfStandard(testo) {
  const righe = (testo || '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const i0 = righe.findIndex(r => /^Cedente\/prestatore/i.test(r));
  const iArt = righe.findIndex(r => /^Cod\. articolo Descrizione/i.test(r));
  if (i0 < 0 || iArt < 0) return null;

  const den = righe.slice(i0, i0 + 6).find(r => /^Denominazione:/i.test(r));
  const fornitore = den ? den.replace(/^Denominazione:\s*/i, '').trim() : '';
  let numero = '', data = null;
  const iNum = righe.findIndex(r => /Numero documento/i.test(r) && /Data documento/i.test(r));
  for (const r of righe.slice(iNum + 1, iNum + 6)) {
    const m = /^(\S+)\s+(\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\b/.exec(r);
    if (m) { numero = m[1]; data = dataIso(m[2]); break; }
  }

  const articoli = [];
  let codice = '', descr = [], frammento = '';
  for (let i = iArt; i < righe.length; i++) {
    let r = righe[i];
    if (/^RIEPILOGHI IVA/i.test(r)) break;
    const inRiga = MARCA_IN_RIGA.exec(r);
    if (inRiga) { // il codice si toglie, il resto della riga si legge come descrizione o fine articolo
      codice = (frammento + inRiga[1]) || codice;
      frammento = ''; descr = [];
      r = inRiga[2];
    }
    if (SALTA.some(re => re.test(r))) continue;
    const marca = MARCA.exec(r);
    if (marca) { // "(cod. del Forn.)": il codice è prima, a volte spezzato su due righe
      codice = (frammento + marca[1]) || codice;
      frammento = ''; descr = [];
      continue;
    }
    if (!/\s/.test(r) && i + 1 < righe.length && MARCA.test(righe[i + 1])) { frammento = r; continue; }
    const fine = FINE_RIGA.exec(r);
    if (fine) {
      const quantita = num(fine[2]), prezzo = num(fine[3]);
      if (quantita > 0) {
        articoli.push({
          codice, descrizione: [...descr, fine[1]].filter(Boolean).join(' ').slice(0, 500),
          quantita, unita: (fine[4] || '').toUpperCase(), prezzo, totale: num(fine[7])
        });
      }
      codice = ''; descr = []; frammento = '';
      continue;
    }
    descr.push(r);
  }
  const imponibile = (() => {
    const k = righe.findIndex(r => /Totale imponibile/i.test(r));
    for (const r of righe.slice(k + 1, k + 6)) {
      const m = /^\d{1,2},\d{2}\s+(-?\d[\d.]*,\d{2})\s+-?\d[\d.]*,\d{2}$/.exec(r);
      if (m) return num(m[1]);
    }
    return null;
  })();
  return { lettura: 'pdf', fornitore, numero, data, righe: articoli, imponibile };
}

function leggiXml(buffer) {
  let s = buffer.toString('utf8');
  // .xml.p7m (firmato): l'XML sta dentro la busta di firma; se non è leggibile così, si rinuncia.
  const a = s.indexOf('<?xml'), b = s.search(/<\/(\w+:)?FatturaElettronica>/);
  if (a < 0 && b < 0) return null;
  if (b > 0) s = s.slice(Math.max(a, 0), s.indexOf('>', b) + 1);
  const x = new XMLParser({ removeNSPrefix: true, ignoreAttributes: true, parseTagValue: false }).parse(s);
  const fe = x.FatturaElettronica;
  if (!fe) return null;
  const lista = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const ana = fe.FatturaElettronicaHeader?.CedentePrestatore?.DatiAnagrafici?.Anagrafica || {};
  const fornitore = ana.Denominazione || [ana.Nome, ana.Cognome].filter(Boolean).join(' ');
  const corpo = lista(fe.FatturaElettronicaBody)[0] || {};
  const gen = corpo.DatiGenerali?.DatiGeneraliDocumento || {};
  const righe = lista(corpo.DatiBeniServizi?.DettaglioLinee).map(l => {
    const codici = lista(l.CodiceArticolo);
    return {
      codice: String(codici[0]?.CodiceValore || ''),
      descrizione: String(l.Descrizione || '').slice(0, 500),
      quantita: Number(l.Quantita || 0),
      unita: String(l.UnitaMisura || '').toUpperCase(),
      prezzo: Number(l.PrezzoUnitario || 0),
      totale: Number(l.PrezzoTotale || 0)
    };
  }).filter(r => r.quantita > 0 || r.prezzo > 0);
  const imponibile = lista(corpo.DatiBeniServizi?.DatiRiepilogo).reduce((t, r) => t + Number(r.ImponibileImporto || 0), 0);
  return { lettura: 'xml', fornitore: String(fornitore || ''), numero: String(gen.Numero || ''), data: gen.Data || null, righe, imponibile };
}

// Ritorna sempre { lettura, fornitore, numero, data, righe, imponibile, testo }; lettura 'nessuna' se il formato non è noto.
async function leggiFattura(buffer, nome) {
  const ext = path.extname(nome).toLowerCase();
  if (ext === '.xml' || /\.xml\.p7m$/i.test(nome)) {
    try {
      const r = leggiXml(buffer);
      if (r) return { ...r, testo: r.righe.map(x => `${x.codice} ${x.descrizione}`).join('\n') };
    } catch (e) { /* XML non valido: resta solo in archivio */ }
    return { lettura: 'nessuna', fornitore: '', numero: '', data: null, righe: [], imponibile: null, testo: '' };
  }
  const { testo } = await estraiTesto(buffer, nome);
  const r = ext === '.pdf' ? leggiPdfStandard(testo) : null;
  return { ...(r || { lettura: 'nessuna', fornitore: '', numero: '', data: null, righe: [], imponibile: null }), testo: (testo || '').slice(0, 200000) };
}

module.exports = { leggiFattura, leggiPdfStandard, leggiXml };
