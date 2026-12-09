// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: euro-sign;

// ════════════════════════════════════════════════════════════════
//  Soldi · widget per Scriptable
//  Conto, carta di credito, risparmio e investimenti della tua app Soldi.
//
//  Misure: piccolo, medio, grande e schermata di blocco.
//  Widget piccolo: nel campo "Parameter" del widget puoi scrivere
//    conto (predefinito) · carta · risparmio · investimenti
//  Toccando il widget si apre Soldi.
//  Avviato dall'app Scriptable mostra le anteprime di tutte le misure.
// ════════════════════════════════════════════════════════════════

const CONFIG = {
  supabaseUrl: 'https://owbdtyogyrdhbdqjlnqe.supabase.co',
  // Chiave pubblica del progetto (la stessa del sito).
  supabaseKey: 'sb_publishable_q70A8xsi_1jMlW9Vq-LZwA_OEyVFRKM',
  // Codice del widget: legge solo i totali, non può vedere i singoli movimenti né modificare nulla.
  token: 'INCOLLA-QUI-IL-CODICE-DEL-WIDGET',
  appUrl: 'https://paskbera.github.io/Soldi/',
  refreshMinutes: 15,
};

// Colori dell'app (tema scuro "liquid glass")
const COL = {
  text: new Color('#f4f5f7'),
  text2: new Color('#b1b6c0'),
  text3: new Color('#868b95'),
  accent: new Color('#4fdcb2'),
  pos: new Color('#5bd98f'),
  neg: new Color('#ff7b72'),
  warn: new Color('#ffd387'),
  track: new Color('#ffffff', 0.12),
  tile: new Color('#ffffff', 0.07),
  rim: new Color('#ffffff', 0.10),
  stock: new Color('#338ced'),
  etf: new Color('#e76624'),
  crypto: new Color('#00a888'),
};

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MESI_BREVI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

/* ---------------- Formattazione ---------------- */

function eur(n, decimals = 2) {
  const v = Number(n) || 0;
  const abs = Math.abs(v).toFixed(decimals);
  let [int, dec] = abs.split('.');
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = v < 0 && Number(abs) > 0 ? '−' : '';
  return `${sign}${int}${dec ? ',' + dec : ''} €`;
}
const eur0 = (n) => eur(n, 0);
const plus = (n, f = eur) => (Number(n) > 0 ? '+' : '') + f(n);
const pct = (ratio) => `${Math.round((Number(ratio) || 0) * 100)}%`;
const plusPct = (n) => `${Number(n) > 0 ? '+' : Number(n) < 0 ? '−' : ''}${Math.abs(Number(n) || 0).toFixed(1).replace('.', ',')}%`;
const inDays = (n) => (n <= 0 ? 'oggi' : n === 1 ? 'domani' : `tra ${n} giorni`);
function shortDate(iso) {
  const [, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return `${d} ${MESI_BREVI[m - 1]}`;
}
const shortDay = (dt) => `${dt.getDate()} ${MESI_BREVI[dt.getMonth()]}`;
function hhmm(iso) {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function sameDay(iso) {
  const a = new Date(iso), b = new Date();
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
const priceTime = (iso) => (!iso ? '' : sameDay(iso) ? `prezzi delle ${hhmm(iso)}` : `prezzi del ${shortDay(new Date(iso))}`);
const ratioColor = (r) => (r >= 1 ? COL.neg : r >= 0.8 ? COL.warn : COL.accent);

/* ---------------- Dati ---------------- */

async function loadData() {
  const fm = FileManager.local();
  const cache = fm.joinPath(fm.cacheDirectory(), 'soldi-widget.json');
  try {
    const req = new Request(`${CONFIG.supabaseUrl}/rest/v1/rpc/widget_summary`);
    req.method = 'POST';
    req.timeoutInterval = 20;
    req.headers = { apikey: CONFIG.supabaseKey, 'Content-Type': 'application/json' };
    req.body = JSON.stringify({ p_token: CONFIG.token });
    const res = await req.loadJSON();
    const status = req.response ? req.response.statusCode : 0;
    if (status !== 200 || !res || res.message) throw new Error(res && res.message ? res.message : `errore ${status}`);
    fm.writeString(cache, JSON.stringify(res));
    return { d: res, offline: false };
  } catch (e) {
    const error = e && e.message ? e.message : String(e);
    if (fm.fileExists(cache)) {
      try { return { d: JSON.parse(fm.readString(cache)), offline: true, error }; } catch (_) { /* cache rovinata */ }
    }
    return { d: null, offline: true, error };
  }
}

// Valori calcolati una volta sola e usati da tutte le misure
function prepare(d) {
  const inv = d.investimenti || {};
  const parts = [
    { label: 'Azioni', v: Number(inv.azioni) || 0, color: COL.stock },
    { label: 'ETF', v: Number(inv.etf) || 0, color: COL.etf },
    { label: 'Crypto', v: Number(inv.crypto) || 0, color: COL.crypto },
  ].filter((p) => p.v > 0);
  const invTot = parts.reduce((s, p) => s + p.v, 0);
  return {
    ...d,
    inv,
    parts,
    invTot,
    mese: MESI[Number(String(d.mese).slice(5, 7)) - 1] || '',
    spent: d.entrate > 0 ? d.uscite / d.entrate : d.uscite > 0 ? 1 : 0,
    quotaRatio: d.quota > 0 ? d.spostati / d.quota : 0,
    net: (Number(d.entrate) || 0) - (Number(d.uscite) || 0),
  };
}

/* ---------------- Mattoncini grafici ---------------- */

// Larghezza del widget in punti, stimata dallo schermo (serve solo per le barre)
function widgetWidth(family) {
  let w = 390;
  try { const s = Device.screenSize(); w = Math.min(s.width, s.height); } catch (_) { /* valore di riserva */ }
  return family === 'small' ? Math.round(w * 0.395) : Math.round(w * 0.846);
}

function background(w) {
  const g = new LinearGradient();
  g.colors = [new Color('#173a32'), new Color('#121725'), new Color('#090b10')];
  g.locations = [0, 0.5, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  w.backgroundGradient = g;
}

function txt(parent, text, font, color, opts = {}) {
  const t = parent.addText(String(text));
  t.font = font;
  t.textColor = color;
  t.lineLimit = opts.lines || 1;
  if (opts.scale) t.minimumScaleFactor = opts.scale;
  if (opts.align === 'right') t.rightAlignText();
  if (opts.align === 'center') t.centerAlignText();
  return t;
}

function icon(parent, name, size, color) {
  const sym = SFSymbol.named(name);
  if (!sym) return null;
  sym.applyFont(Font.semiboldSystemFont(size));
  const img = parent.addImage(sym.image);
  img.imageSize = new Size(size + 2, size + 2);
  img.tintColor = color;
  return img;
}

function bar(parent, ratio, width, color, height = 6) {
  const track = parent.addStack();
  track.size = new Size(width, height);
  track.cornerRadius = height / 2;
  track.backgroundColor = COL.track;
  const r = Math.max(0, Math.min(1, Number(ratio) || 0));
  if (r > 0) {
    const fill = track.addStack();
    fill.size = new Size(Math.max(height, Math.round(width * r)), height);
    fill.cornerRadius = height / 2;
    fill.backgroundColor = color;
  }
  track.addSpacer();
  return track;
}

// Barra divisa per tipo di investimento, con 2 pt di spazio tra i pezzi
function splitBar(parent, parts, width, height = 6) {
  const tot = parts.reduce((s, p) => s + p.v, 0);
  const track = parent.addStack();
  track.size = new Size(width, height);
  track.cornerRadius = height / 2;
  track.spacing = 2;
  if (!tot) { track.backgroundColor = COL.track; return track; }
  const usable = width - 2 * (parts.length - 1);
  parts.forEach((p) => {
    const seg = track.addStack();
    seg.size = new Size(Math.max(2, Math.round((usable * p.v) / tot)), height);
    seg.backgroundColor = p.color;
  });
  return track;
}

function row(parent, left, right, opts = {}) {
  const r = parent.addStack();
  r.centerAlignContent();
  txt(r, left, opts.font || Font.mediumSystemFont(11), opts.color || COL.text2, { scale: 0.7 });
  r.addSpacer();
  if (right) txt(r, right, opts.rightFont || Font.semiboldSystemFont(11), opts.rightColor || COL.text, { scale: 0.7 });
  return r;
}

function header(parent, symbol, label, offline) {
  const h = parent.addStack();
  h.centerAlignContent();
  h.spacing = 5;
  icon(h, symbol, 11, COL.accent);
  txt(h, label.toUpperCase(), Font.semiboldSystemFont(11), COL.text2);
  h.addSpacer();
  if (offline) icon(h, 'wifi.slash', 10, COL.text3);
  return h;
}

/* ---------------- Widget piccolo ---------------- */

function buildSmall(w, d, kind, offline) {
  const width = widgetWidth('small') - 28;
  w.setPadding(14, 14, 14, 14);
  const big = Font.boldRoundedSystemFont(24);
  const sub = Font.mediumSystemFont(11);
  const foot = Font.mediumSystemFont(10);

  if (kind === 'carta' && d.carta) {
    const c = d.carta;
    const r = c.plafond ? c.usato / c.plafond : 0;
    w.url = CONFIG.appUrl + '#/carta';
    header(w, 'creditcard.fill', 'Carta', offline);
    w.addSpacer(6);
    txt(w, eur(c.usato), big, COL.text, { scale: 0.5 });
    txt(w, `disponibili ${eur0(c.disponibile)}`, sub, COL.text3, { scale: 0.8 });
    w.addSpacer();
    row(w, `Plafond ${eur0(c.plafond)}`, pct(r));
    w.addSpacer(5);
    bar(w, r, width, ratioColor(r));
    w.addSpacer(5);
    txt(w, `Addebito ${shortDate(c.addebito)} · ${eur(c.addebito_importo)}`, foot, COL.text3, { scale: 0.7 });
    return;
  }

  if (kind === 'risparmio') {
    w.url = CONFIG.appUrl + '#/risparmio';
    header(w, 'banknote.fill', 'Risparmio', offline);
    w.addSpacer(6);
    txt(w, eur(d.fondo), big, COL.text, { scale: 0.5 });
    txt(w, `sui conti ${eur0(d.conti_risparmio)}`, sub, COL.text3, { scale: 0.8 });
    w.addSpacer();
    row(w, `Quota ${d.quota_pct}%`, d.quota > 0 ? pct(d.quotaRatio) : '—');
    w.addSpacer(5);
    bar(w, d.quotaRatio, width, COL.accent);
    w.addSpacer(5);
    txt(w, `spostati ${eur0(d.spostati)} di ${eur0(d.quota)}`, foot, COL.text3, { scale: 0.7 });
    return;
  }

  if (kind === 'investimenti') {
    const inv = d.inv;
    w.url = CONFIG.appUrl + '#/investimenti';
    header(w, 'chart.line.uptrend.xyaxis', 'Investimenti', offline);
    w.addSpacer(6);
    txt(w, eur(inv.valore), big, COL.text, { scale: 0.5 });
    txt(w, `${plus(inv.guadagno)} (${plusPct(inv.guadagno_pct)})`, Font.semiboldSystemFont(11), inv.guadagno >= 0 ? COL.pos : COL.neg, { scale: 0.7 });
    w.addSpacer();
    txt(w, d.parts.map((p) => `${p.label} ${Math.round((p.v / d.invTot) * 100)}%`).join(' · ') || 'Nessuna posizione', Font.mediumSystemFont(10), COL.text2, { scale: 0.7 });
    w.addSpacer(5);
    splitBar(w, d.parts, width);
    w.addSpacer(5);
    txt(w, priceTime(inv.prezzi_del) || `${inv.posizioni || 0} posizioni`, foot, COL.text3, { scale: 0.7 });
    return;
  }

  // Conto (predefinito)
  w.url = CONFIG.appUrl + '#/movimenti';
  header(w, 'building.columns.fill', 'Conto', offline);
  w.addSpacer(6);
  txt(w, eur(d.conto), big, d.conto < 0 ? COL.neg : COL.text, { scale: 0.5 });
  txt(w, d.carta ? `al netto carta ${eur0(d.conto_netto)}` : 'saldo stimato', sub, COL.text3, { scale: 0.8 });
  w.addSpacer();
  row(w, `Uscite di ${d.mese}`, pct(d.spent));
  w.addSpacer(5);
  bar(w, d.spent, width, ratioColor(d.spent));
  w.addSpacer(5);
  txt(w, `${eur0(d.uscite)} su ${eur0(d.entrate)}`, foot, COL.text3, { scale: 0.7 });
}

/* ---------------- Widget medio ---------------- */

function tile(parent, o) {
  const t = parent.addStack();
  t.layoutVertically();
  t.size = new Size(o.width, o.height);
  t.setPadding(8, 10, 8, 10);
  t.backgroundColor = COL.tile;
  t.borderColor = COL.rim;
  t.borderWidth = 1;
  t.cornerRadius = 14;
  if (o.url) t.url = o.url;
  const h = t.addStack();
  h.centerAlignContent();
  h.spacing = 4;
  icon(h, o.symbol, 10, COL.accent);
  txt(h, o.label, Font.semiboldSystemFont(10), COL.text2, { scale: 0.8 });
  h.addSpacer();
  if (o.offline) icon(h, 'wifi.slash', 9, COL.text3);
  t.addSpacer();
  txt(t, o.value, Font.boldRoundedSystemFont(18), o.valueColor || COL.text, { scale: 0.55 });
  t.addSpacer(1);
  txt(t, o.sub, Font.mediumSystemFont(10), o.subColor || COL.text3, { scale: 0.75 });
  return t;
}

function buildMedium(w, d, offline) {
  w.setPadding(12, 12, 12, 12);
  w.url = CONFIG.appUrl;
  const gap = 6;
  const width = Math.floor((widgetWidth('medium') - 24 - gap) / 2);
  const height = Math.floor((widgetWidth('small') - 24 - gap) / 2);
  const inv = d.inv;
  const c = d.carta;
  const tiles = [
    { symbol: 'building.columns.fill', label: 'Conto', value: eur(d.conto), valueColor: d.conto < 0 ? COL.neg : null,
      sub: `uscite ${eur0(d.uscite)} · ${pct(d.spent)}`, url: CONFIG.appUrl + '#/movimenti', offline },
    c ? { symbol: 'creditcard.fill', label: 'Carta', value: eur(c.usato), sub: `disponibili ${eur0(c.disponibile)}`, url: CONFIG.appUrl + '#/carta' }
      : { symbol: 'cart.fill', label: `Uscite di ${d.mese}`, value: eur(d.uscite), sub: `${pct(d.spent)} delle entrate`, url: CONFIG.appUrl + '#/movimenti' },
    { symbol: 'banknote.fill', label: 'Risparmio', value: eur(d.fondo), sub: `sui conti ${eur0(d.conti_risparmio)}`, url: CONFIG.appUrl + '#/risparmio' },
    { symbol: 'chart.line.uptrend.xyaxis', label: 'Investimenti', value: eur(inv.valore),
      sub: `${plus(inv.guadagno)} (${plusPct(inv.guadagno_pct)})`, subColor: inv.guadagno >= 0 ? COL.pos : COL.neg, url: CONFIG.appUrl + '#/investimenti' },
  ];
  const grid = w.addStack();
  grid.layoutVertically();
  grid.spacing = gap;
  for (let r = 0; r < 2; r++) {
    const line = grid.addStack();
    line.spacing = gap;
    tile(line, { ...tiles[r * 2], width, height });
    tile(line, { ...tiles[r * 2 + 1], width, height });
  }
}

/* ---------------- Widget grande ---------------- */

function listRow(parent, o) {
  const r = parent.addStack();
  r.centerAlignContent();
  r.spacing = 10;
  if (o.url) r.url = o.url;
  const ico = r.addStack();
  ico.size = new Size(30, 30);
  ico.cornerRadius = 9;
  ico.backgroundColor = COL.tile;
  ico.borderColor = COL.rim;
  ico.borderWidth = 1;
  ico.centerAlignContent();
  icon(ico, o.symbol, 13, COL.accent);
  const mid = r.addStack();
  mid.layoutVertically();
  mid.spacing = 1;
  txt(mid, o.title, Font.semiboldSystemFont(13), COL.text);
  txt(mid, o.sub, Font.mediumSystemFont(11), o.subColor || COL.text3, { scale: 0.75 });
  r.addSpacer();
  txt(r, o.value, Font.boldRoundedSystemFont(16), o.valueColor || COL.text, { scale: 0.7 });
  return r;
}

function buildLarge(w, d, offline, updated) {
  w.setPadding(16, 16, 14, 16);
  w.url = CONFIG.appUrl;
  const width = widgetWidth('medium') - 32;
  const inv = d.inv;
  const c = d.carta;

  const top = w.addStack();
  top.centerAlignContent();
  top.spacing = 6;
  icon(top, 'eurosign.circle.fill', 14, COL.accent);
  txt(top, 'Soldi', Font.boldSystemFont(15), COL.text);
  top.addSpacer();
  txt(top, d.mese.charAt(0).toUpperCase() + d.mese.slice(1), Font.mediumSystemFont(12), COL.text3);
  w.addSpacer(12);

  const sums = w.addStack();
  [['Entrate', eur0(d.entrate), COL.pos], ['Uscite', eur0(d.uscite), COL.text], ['Risparmiato', eur0(d.net), d.net >= 0 ? COL.text : COL.neg]].forEach(([label, value, color], i) => {
    if (i) sums.addSpacer();
    const col = sums.addStack();
    col.layoutVertically();
    txt(col, label, Font.mediumSystemFont(11), COL.text3);
    txt(col, value, Font.boldRoundedSystemFont(17), color, { scale: 0.7 });
  });
  w.addSpacer(10);
  bar(w, d.spent, width, ratioColor(d.spent));
  w.addSpacer(4);
  txt(w, `Hai speso il ${pct(d.spent)} delle entrate di ${d.mese}`, Font.mediumSystemFont(10), COL.text3, { scale: 0.8 });
  w.addSpacer(12);

  const list = w.addStack();
  list.layoutVertically();
  list.spacing = 10;
  listRow(list, { symbol: 'building.columns.fill', title: 'Conto corrente', sub: c ? `al netto della carta ${eur(d.conto_netto)}` : 'saldo stimato dai movimenti',
    value: eur(d.conto), valueColor: d.conto < 0 ? COL.neg : null, url: CONFIG.appUrl + '#/movimenti' });
  if (c) listRow(list, { symbol: 'creditcard.fill', title: 'Carta di credito', sub: `addebito ${shortDate(c.addebito)} · ${inDays(c.giorni)}`, value: eur(c.usato), url: CONFIG.appUrl + '#/carta' });
  listRow(list, { symbol: 'banknote.fill', title: 'Risparmio', sub: `sui conti ${eur0(d.conti_risparmio)} · quota ${pct(d.quotaRatio)}`, value: eur(d.fondo), url: CONFIG.appUrl + '#/risparmio' });
  listRow(list, { symbol: 'chart.line.uptrend.xyaxis', title: 'Investimenti', sub: `${plus(inv.guadagno)} (${plusPct(inv.guadagno_pct)})`,
    subColor: inv.guadagno >= 0 ? COL.pos : COL.neg, value: eur(inv.valore), url: CONFIG.appUrl + '#/investimenti' });

  w.addSpacer();
  const foot = w.addStack();
  foot.centerAlignContent();
  txt(foot, `Patrimonio ${eur(d.patrimonio)}`, Font.semiboldSystemFont(11), COL.text2);
  foot.addSpacer();
  if (offline) { icon(foot, 'wifi.slash', 9, COL.text3); foot.addSpacer(4); }
  txt(foot, `${offline ? 'dati delle' : 'agg.'} ${hhmm(updated)}`, Font.mediumSystemFont(10), COL.text3);
}

/* ---------------- Schermata di blocco ---------------- */

function buildRectangular(w, d) {
  w.url = CONFIG.appUrl;
  const head = w.addStack();
  head.centerAlignContent();
  head.spacing = 4;
  icon(head, 'building.columns.fill', 11, COL.text);
  txt(head, `Conto ${eur0(d.conto)}`, Font.semiboldSystemFont(14), COL.text, { scale: 0.7 });
  txt(w, `Uscite ${eur0(d.uscite)} · ${pct(d.spent)}`, Font.mediumSystemFont(12), COL.text, { scale: 0.7 });
  txt(w, d.carta ? `Carta ${eur0(d.carta.usato)} · ${shortDate(d.carta.addebito)}` : `Risparmi ${eur0(d.fondo)}`, Font.mediumSystemFont(12), COL.text2, { scale: 0.7 });
}

function buildInline(w, d) {
  w.url = CONFIG.appUrl;
  txt(w, `${eur0(d.conto)} conto · ${eur0(d.uscite)} uscite`, Font.mediumSystemFont(12), COL.text);
}

function buildCircular(w, d) {
  w.url = CONFIG.appUrl;
  w.addAccessoryWidgetBackground = true;
  w.addSpacer();
  const a = w.addStack();
  a.addSpacer();
  txt(a, pct(d.spent), Font.boldRoundedSystemFont(16), COL.text, { scale: 0.6 });
  a.addSpacer();
  const b = w.addStack();
  b.addSpacer();
  txt(b, 'spese', Font.mediumSystemFont(9), COL.text2);
  b.addSpacer();
  w.addSpacer();
}

/* ---------------- Errore ---------------- */

function buildError(w, family, error) {
  w.url = CONFIG.appUrl;
  if (/offline|internet|network|timed out|connessione/i.test(String(error))) error = 'Nessuna connessione a internet.';
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    const c = w.addStack();
    c.addSpacer();
    icon(c, 'exclamationmark.triangle.fill', 16, COL.text);
    c.addSpacer();
    return;
  }
  if (family.startsWith('accessory')) {
    txt(w, 'Soldi: dati non disponibili', Font.mediumSystemFont(12), COL.text, { scale: 0.7 });
    return;
  }
  w.setPadding(14, 14, 14, 14);
  header(w, 'exclamationmark.triangle.fill', 'Soldi', false);
  w.addSpacer(8);
  txt(w, 'Dati non disponibili', Font.semiboldSystemFont(14), COL.text, { lines: 2 });
  w.addSpacer(4);
  txt(w, String(error || 'Controlla la connessione.'), Font.mediumSystemFont(11), COL.text3, { lines: 3, scale: 0.8 });
}

/* ---------------- Avvio ---------------- */

function makeWidget(family, result, param) {
  const w = new ListWidget();
  w.refreshAfterDate = new Date(Date.now() + CONFIG.refreshMinutes * 60 * 1000);
  const home = !String(family).startsWith('accessory');
  if (home) background(w);
  if (!result.d) { buildError(w, family, result.error); return w; }
  const d = prepare(result.d);
  const offline = result.offline;
  if (family === 'small') buildSmall(w, d, param, offline);
  else if (family === 'large' || family === 'extraLarge') buildLarge(w, d, offline, result.d.aggiornato);
  else if (family === 'accessoryRectangular') buildRectangular(w, d);
  else if (family === 'accessoryInline') buildInline(w, d);
  else if (family === 'accessoryCircular') buildCircular(w, d);
  else buildMedium(w, d, offline);
  return w;
}

const PREVIEWS = [
  ['Piccolo · conto', 'small', 'conto', 'presentSmall'],
  ['Piccolo · carta', 'small', 'carta', 'presentSmall'],
  ['Piccolo · risparmio', 'small', 'risparmio', 'presentSmall'],
  ['Piccolo · investimenti', 'small', 'investimenti', 'presentSmall'],
  ['Medio', 'medium', '', 'presentMedium'],
  ['Grande', 'large', '', 'presentLarge'],
  ['Blocco · rettangolare', 'accessoryRectangular', '', 'presentAccessoryRectangular'],
  ['Blocco · rotondo', 'accessoryCircular', '', 'presentAccessoryCircular'],
  ['Blocco · in linea', 'accessoryInline', '', 'presentAccessoryInline'],
];

const result = await loadData();

if (config.runsInWidget) {
  const param = String(args.widgetParameter || '').trim().toLowerCase();
  Script.setWidget(makeWidget(config.widgetFamily || 'medium', result, param));
} else {
  const a = new Alert();
  a.title = 'Widget Soldi';
  a.message = result.d
    ? (result.offline ? `Senza connessione: mostro gli ultimi dati salvati.\n(${result.error})` : 'Scegli una misura per vedere l\'anteprima.')
    : `Non riesco a leggere i dati: ${result.error}`;
  PREVIEWS.forEach(([label]) => a.addAction(label));
  a.addCancelAction('Chiudi');
  const i = await a.presentSheet();
  if (i >= 0) {
    const [, family, param, present] = PREVIEWS[i];
    await makeWidget(family, result, param)[present]();
  }
}

Script.complete();
