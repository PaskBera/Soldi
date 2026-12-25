import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const APP_VERSION = '14 · 25 dic 2026';

/* =========================================================
   Utilità
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' });
const EUR0 = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
const NUM = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 8 });
const fmt = (n) => EUR.format(Math.round((n || 0) * 100) / 100);
const fmt0 = (n) => EUR0.format(Math.round(n || 0));
const pct = (n) => `${n >= 0 ? '+' : ''}${(Math.round(n * 10) / 10).toLocaleString('it-IT')}%`;
const round2 = (n) => Math.round((n || 0) * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
const monthKey = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const todayKey = () => monthKey(new Date());
const addMonths = (key, n) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return monthKey(d); };
const monthLabel = (key, opts = { month: 'long', year: 'numeric' }) => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('it-IT', opts); };
const daysInMonth = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const isoDate = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fromDateInput = (s) => new Date(`${s}T12:00:00`).toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));
const parseNum = (s) => { if (typeof s === 'number') return s; s = String(s || '').replace(/[^0-9,.\-]/g, ''); if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else s = s.replace(',', '.'); const n = parseFloat(s); return isNaN(n) ? 0 : n; };

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
async function safely(fn) {
  try { return await fn(); }
  catch (e) { console.error(e); toast(e?.message || 'Qualcosa è andato storto'); }
}

/* =========================================================
   Backend: Supabase oppure Demo (dati salvati nel browser)
   ========================================================= */
function getConfig() {
  let url = SUPABASE_URL, key = SUPABASE_ANON_KEY;
  try {
    const saved = JSON.parse(localStorage.getItem('soldi-config') || 'null');
    if ((!url || !key) && saved) { url = saved.url; key = saved.key; }
  } catch {}
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

const TABLES = ['categories', 'recurring', 'transactions', 'category_rules', 'holdings', 'goals', 'savings_accounts', 'savings_moves'];

async function makeSupabase(cfg) {
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const sb = createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  return {
    kind: 'supabase', sb, cfg,
    async session() { return ok(await sb.auth.getSession()).session; },
    async signIn(email, password) { return ok(await sb.auth.signInWithPassword({ email, password })); },
    async signUp(email, password) { return ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.href.split('#')[0] } })); },
    async signOut() { await sb.auth.signOut(); },
    async loadAll() {
      ok(await sb.rpc('init_user'));
      const out = { settings: ok(await sb.from('settings').select('*').single()) };
      for (const t of TABLES.filter((t) => t !== 'transactions')) out[t] = ok(await sb.from(t).select('*'));
      out.transactions = [];
      for (let from = 0; ; from += 1000) {
        const rows = ok(await sb.from('transactions').select('*').order('date', { ascending: false }).range(from, from + 999));
        out.transactions.push(...rows);
        if (rows.length < 1000) break;
      }
      return out;
    },
    async insert(t, row) { return ok(await sb.from(t).insert(row).select().single()); },
    async update(t, id, patch) { return ok(await sb.from(t).update(patch).eq('id', id).select().single()); },
    async remove(t, id) { ok(await sb.from(t).delete().eq('id', id)); },
    async updateSettings(patch) { return ok(await sb.from('settings').update(patch).eq('user_id', state.settings.user_id).select().single()); },
    async rotateToken() { return ok(await sb.rpc('rotate_ingest_token')); },
    async quotes(symbols) {
      const { data, error } = await sb.functions.invoke('quotes', { body: { symbols } });
      if (error) throw new Error('Funzione prezzi non raggiungibile: controlla di averla pubblicata (vedi guida)');
      return data.prices || {};
    },
  };
}

function makeDemo() {
  const KEY = 'soldi-demo-data';
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  let db = load() || seedDemo();
  db.savings_accounts ||= []; db.savings_moves ||= [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
  save();
  return {
    kind: 'demo',
    async session() { return { user: { email: 'demo' } }; },
    async signOut() { localStorage.removeItem('soldi-mode'); localStorage.removeItem(KEY); },
    async loadAll() { return structuredClone(db); },
    async insert(t, row) {
      if (t === 'transactions' && row.recurring_id && db.transactions.some((x) => x.recurring_id === row.recurring_id && x.recurring_month === row.recurring_month)) throw { code: '23505' };
      const r = { id: uid(), created_at: new Date().toISOString(), ...row }; db[t].push(r); save(); return structuredClone(r);
    },
    async update(t, id, patch) { const r = db[t].find((x) => x.id === id); Object.assign(r, patch); save(); return structuredClone(r); },
    async remove(t, id) { db[t] = db[t].filter((x) => x.id !== id); save(); },
    async updateSettings(patch) { Object.assign(db.settings, patch); save(); return structuredClone(db.settings); },
    async rotateToken() { db.settings.ingest_token = uid(); save(); return db.settings.ingest_token; },
    async quotes(symbols) {
      const out = {};
      for (const h of db.holdings) if (symbols.includes(h.symbol)) out[h.symbol] = { price_eur: h.last_price * (1 + (Math.random() - 0.5) * 0.02) };
      return out;
    },
  };
}

function seedDemo() {
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const cats = [
    ['Casa', 'expense', 'home'], ['Affitto', 'expense', 'key'], ['Spesa', 'expense', 'shopping-cart'], ['Bollette', 'expense', 'bolt'], ['Abbonamenti', 'expense', 'repeat'],
    ['Trasporti', 'expense', 'car'], ['Ristoranti', 'expense', 'tools-kitchen-2'], ['Personali', 'expense', 'user'], ['Salute', 'expense', 'heart'], ['Altro', 'expense', 'dots'],
    ['Stipendio', 'income', 'briefcase'], ['Arbitraggio', 'income', 'arrows-exchange'], ['Altre entrate', 'income', 'plus'],
  ].map(([name, kind, icon], i) => ({ id: uid(), name, kind, icon, sort: i }));
  const C = Object.fromEntries(cats.map((c) => [c.name, c.id]));
  cats.forEach((c) => { if (c.name === 'Affitto' || c.name === 'Bollette') c.parent_id = C.Casa; });
  const now = new Date(); const cur = todayKey(); const start = addMonths(cur, -5);
  const recurring = [
    ['Affitto', 650, 'Affitto', 1], ['Internet', 27.9, 'Bollette', 10], ['Luce e gas', 78, 'Bollette', 20],
    ['Netflix', 13.99, 'Abbonamenti', 15], ['Spotify', 10.99, 'Abbonamenti', 5], ['Palestra', 39, 'Abbonamenti', 3],
  ].map(([name, amount, cat, day]) => ({ id: uid(), name, amount, kind: 'expense', category_id: C[cat], day_of_month: day, active: true, created_at: new Date(now.getFullYear(), now.getMonth() - 6, 1).toISOString() }));
  const tx = [];
  const add = (key, day, amount, kind, cat, description, extra = {}) => {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1, Math.min(day, daysInMonth(key)), 9 + Math.floor(rnd() * 10), Math.floor(rnd() * 60));
    if (d > now) return;
    tx.push({ id: uid(), date: d.toISOString(), amount: round2(amount), kind, category_id: cat ? C[cat] : null, description, card: extra.card || null, source: extra.source || 'manual', needs_review: !!extra.review, recurring_id: extra.rid || null, recurring_month: extra.rid ? key : null });
  };
  for (let i = 0; i < 6; i++) {
    const key = addMonths(start, i);
    add(key, 1, 1900, 'income', 'Stipendio', 'Stipendio');
    for (let k = 0; k < 2 + Math.floor(rnd() * 3); k++) add(key, 3 + Math.floor(rnd() * 25), 60 + rnd() * 220, 'income', 'Arbitraggio', pick(['Arbitraggio Binance', 'Arbitraggio Vinted', 'Arbitraggio eBay']));
    for (const r of recurring) add(key, r.day_of_month, r.amount, 'expense', cats.find((c) => c.id === r.category_id).name, r.name, { source: 'recurring', rid: r.id });
    for (let w = 0; w < 5; w++) add(key, 2 + w * 6, 35 + rnd() * 60, 'expense', 'Spesa', pick(['ESSELUNGA', 'Coop', 'Lidl', 'Carrefour Express']), { source: 'wallet', card: 'Visa' });
    for (let k = 0; k < 6; k++) add(key, 1 + Math.floor(rnd() * 28), 3 + rnd() * 40, 'expense', pick(['Ristoranti', 'Personali', 'Trasporti']), pick(['Bar Centrale', 'Amazon', 'Trenitalia', 'Sushi Ko', 'Zara', 'Q8']), { source: 'wallet', card: pick(['Visa', 'Revolut']) });
    if (rnd() > 0.5) add(key, 12, 25 + rnd() * 60, 'expense', 'Salute', 'Farmacia');
  }
  add(cur, now.getDate(), 4.2, 'expense', null, 'Caffè Vergnano', { source: 'wallet', card: 'Visa', review: true });
  add(cur, Math.max(1, now.getDate() - 1), 23.5, 'expense', null, 'IKEA', { source: 'wallet', card: 'Revolut', review: true });
  return {
    settings: { user_id: 'demo', savings_pct: 20, savings_start: 800, start_month: start, ingest_token: uid(), cc_name: 'Visa', cc_limit: 1500, cc_debit_day: 15 },
    categories: cats, recurring, transactions: tx,
    category_rules: [{ id: uid(), pattern: 'esselunga', category_id: C['Spesa'] }, { id: uid(), pattern: 'trenitalia', category_id: C['Trasporti'] }],
    holdings: [
      { id: uid(), name: 'Vanguard FTSE All-World', symbol: 'VWCE.DE', kind: 'etf', quantity: 30, avg_cost: 108.4, last_price: 131.2, price_updated_at: now.toISOString() },
      { id: uid(), name: 'Apple', symbol: 'AAPL', kind: 'stock', quantity: 8, avg_cost: 165, last_price: 198.3, price_updated_at: now.toISOString() },
      { id: uid(), name: 'Eni', symbol: 'ENI.MI', kind: 'stock', quantity: 60, avg_cost: 14.2, last_price: 13.6, price_updated_at: now.toISOString() },
      { id: uid(), name: 'Bitcoin', symbol: 'BTC-EUR', kind: 'crypto', quantity: 0.035, avg_cost: 52000, last_price: 81500, price_updated_at: now.toISOString() },
      { id: uid(), name: 'Ethereum', symbol: 'ETH-EUR', kind: 'crypto', quantity: 0.9, avg_cost: 2900, last_price: 2650, price_updated_at: now.toISOString() },
    ],
    savings_accounts: [{ id: 'sa-demo', name: 'Conto deposito', rate: 3, icon: 'building-bank', sort: 1 }],
    savings_moves: [
      { id: uid(), account_id: 'sa-demo', date: new Date(now.getFullYear(), now.getMonth() - 2, 3, 9).toISOString(), amount: 1500, kind: 'deposit', note: 'Primo versamento' },
      { id: uid(), account_id: 'sa-demo', date: new Date(now.getFullYear(), now.getMonth(), 1, 9).toISOString(), amount: 380, kind: 'deposit', note: '20% dello stipendio' },
    ],
    goals: [{ id: uid(), name: 'Fondo emergenza', target: 6000, sort: 1 }, { id: uid(), name: 'Viaggio in Giappone', target: 4000, sort: 2 }],
  };
}

/* =========================================================
   Stato e calcoli
   ========================================================= */
let api = null;
const state = { settings: {}, categories: [], recurring: [], transactions: [], category_rules: [], holdings: [], goals: [], savings_accounts: [], savings_moves: [], month: todayKey(), filter: 'all', query: '' };

const cat = (id) => state.categories.find((c) => c.id === id);
const catsOf = (kind) => state.categories.filter((c) => c.kind === kind).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
// Sottocategorie: una categoria può stare dentro un'altra (parent_id), per esempio Affitto e Bollette dentro Casa
const parentOf = (c) => (c?.parent_id ? cat(c.parent_id) || null : null);
const topId = (id) => parentOf(cat(id))?.id || id;
const subsOf = (id) => state.categories.filter((c) => c.parent_id === id).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name));
const catPath = (c) => (c ? (parentOf(c) ? `${parentOf(c).name} · ${c.name}` : c.name) : '');
const catsTree = (kind) => catsOf(kind).filter((c) => !parentOf(c)).flatMap((p) => [p, ...subsOf(p.id).filter((x) => x.kind === kind)]);
const inCat = (t, id) => t.category_id === id || cat(t.category_id)?.parent_id === id;
const subLabel = (c) => (parentOf(c) ? '\u00a0\u00a0\u21b3 ' : '') + c.name;
const txOf = (key) => state.transactions.filter((t) => monthKey(t.date) === key);

function monthStats(key) {
  const list = txOf(key);
  let income = 0, expense = 0; const byCat = {}, byTop = {}, incByCat = {};
  for (const t of list) {
    const a = Number(t.amount) || 0;
    if (t.kind === 'income') { income += a; incByCat[t.category_id || 'none'] = (incByCat[t.category_id || 'none'] || 0) + a; }
    else {
      expense += a; byCat[t.category_id || 'none'] = (byCat[t.category_id || 'none'] || 0) + a;
      const k = t.category_id ? topId(t.category_id) : 'none'; byTop[k] = (byTop[k] || 0) + a;
    }
  }
  const p = Number(state.settings.savings_pct) || 0;
  const quota = income * p / 100;
  const net = income - expense;
  const extra = net - quota;
  return { list, income, expense, byCat, byTop, incByCat, quota, net, extra, saved: net };
}

function savingsHistory() {
  const start = state.settings.start_month || todayKey();
  const months = [];
  for (let k = start; k <= todayKey(); k = addMonths(k, 1)) months.push({ key: k, ...monthStats(k) });
  // I saldi dei conti risparmio inseriti come "Saldo" (soldi che l'app non conosceva, es. Postepay) si aggiungono al fondo
  const adj = round2(state.savings_moves.filter((x) => x.kind === 'adjust').reduce((s, x) => s + Number(x.amount), 0));
  const total = (Number(state.settings.savings_start) || 0) + months.reduce((s, m) => s + m.net, 0) + adj;
  return { months, total, adj };
}

function portfolio() {
  let value = 0, cost = 0; const byKind = { stock: 0, etf: 0, crypto: 0 };
  const rows = state.holdings.map((h) => {
    const price = h.last_price != null ? Number(h.last_price) : Number(h.avg_cost);
    const v = Number(h.quantity) * price, c = Number(h.quantity) * Number(h.avg_cost);
    value += v; cost += c; byKind[h.kind] = (byKind[h.kind] || 0) + v;
    return { ...h, value: v, cost: c, pl: v - c, plPct: c ? (v - c) / c * 100 : 0 };
  }).sort((a, b) => b.value - a.value);
  return { rows, value, cost, pl: value - cost, plPct: cost ? (value - cost) / cost * 100 : 0, byKind };
}

async function applyRecurring() {
  const key = todayKey(); const today = new Date().getDate();
  for (const r of state.recurring.filter((r) => r.active)) {
    if (r.created_at && monthKey(r.created_at) > key) continue;
    const day = Math.min(r.day_of_month, daysInMonth(key));
    if (today < day) continue;
    if (state.transactions.some((t) => t.recurring_id === r.id && t.recurring_month === key)) continue;
    const [y, m] = key.split('-').map(Number);
    try {
      const row = await api.insert('transactions', { date: new Date(y, m - 1, day, 12).toISOString(), amount: r.amount, kind: r.kind, category_id: r.category_id, description: r.name, source: 'recurring', recurring_id: r.id, recurring_month: key });
      state.transactions.unshift(row);
    } catch (e) { if (e?.code !== '23505') console.warn(e); }
  }
}

/* ---------- Carta di credito ----------
   Le spese con la carta contano nel giorno in cui le fai; il conto le paga
   il giorno `cc_debit_day` del mese dopo (quell'addebito non è una spesa). */
const ccOn = () => !!((state.settings.cc_name || '').trim() && Number(state.settings.cc_limit) > 0);
const isCreditName = (name) => ccOn() && !!name && name.toLowerCase().includes(state.settings.cc_name.trim().toLowerCase());
const isCredit = (t) => t.kind === 'expense' && isCreditName(t.card);
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function ccDebitDate(key) {
  const next = addMonths(key, 1); const [y, m] = next.split('-').map(Number);
  return new Date(y, m - 1, Math.min(Number(state.settings.cc_debit_day) || 15, daysInMonth(next)));
}
function ccCycle(key) {
  const list = state.transactions.filter((t) => isCredit(t) && monthKey(t.date) === key).sort((a, b) => new Date(b.date) - new Date(a.date));
  const debit = ccDebitDate(key);
  return { key, list, total: list.reduce((s, t) => s + Number(t.amount), 0), debit, paid: startOfToday() >= debit };
}
function ccStatus() {
  const cur = todayKey(), prev = ccCycle(addMonths(cur, -1)), now = ccCycle(cur);
  const open = [prev, now].filter((c) => !c.paid);           // spese non ancora addebitate: occupano il plafond
  const used = open.reduce((s, c) => s + c.total, 0), limit = Number(state.settings.cc_limit) || 0;
  const next = open.find((c) => c.total > 0) || now;
  return { used, limit, available: limit - used, ratio: limit ? used / limit : 0, next, days: Math.round((next.debit - startOfToday()) / 86400000) };
}
function ccCard(link) {
  if (!ccOn()) return '';
  const s = ccStatus();
  const level = s.ratio >= 1 ? 'over' : s.ratio >= 0.8 ? 'warn' : '';
  const when = inDays(s.days);
  const nd = s.next.debit.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  const open = link ? '<a href="#/carta" class="card cc-card cc-link">' : '<div class="card cc-card">';
  return `${open}
    <div class="cc-head"><div class="cc-ico"><i class="ti ti-credit-card" aria-hidden="true"></i></div><div class="cc-title"><b>Carta di credito</b><span>${esc(state.settings.cc_name)} · plafond ${fmt0(s.limit)}</span></div>${link ? '<i class="ti ti-chevron-right row-chev" aria-hidden="true"></i>' : ''}</div>
    <div><div class="cc-bar-top"><span>Usato <b class="num">${fmt(s.used)}</b></span><span class="num">${Math.round(s.ratio * 100)}%</span></div><div class="progress cc-progress ${level}"><div style="width:${Math.min(100, Math.max(s.used > 0 ? 1.5 : 0, s.ratio * 100))}%"></div></div></div>
    <div class="cc-tiles">
      <div class="cc-tile"><span>Addebito del ${nd}</span><b class="num">${fmt(s.next.total)}</b><small>${when} · spese di ${monthLabel(s.next.key, { month: 'long' })}</small></div>
      <div class="cc-tile"><span>Disponibile</span><b class="num ${s.available < 0 ? 'neg' : ''}">${fmt(s.available)}</b><small>su ${fmt0(s.limit)}</small></div>
    </div>
    ${level ? `<div class="cc-warn"><i class="ti ti-alert-triangle" aria-hidden="true"></i>${level === 'over' ? 'Hai superato il plafond' : "Hai usato più dell'80% del plafond"}</div>` : ''}
  ${link ? '</a>' : '</div>'}`;
}
const inDays = (n) => n <= 0 ? 'oggi' : n === 1 ? 'domani' : `tra ${n} giorni`;

/* ---------- Riepiloghi della Home ----------
   Stesso schema della carta di credito: intestazione, barra, due riquadri. */
const barBlock = (left, right, ratio, lvl = '') => `<div><div class="cc-bar-top"><span>${left}</span><span class="num">${right}</span></div>
  <div class="progress cc-progress ${lvl}"><div style="width:${Math.min(100, Math.max(ratio > 0 ? 1.5 : 0, ratio * 100))}%"></div></div></div>`;
function sumCard({ id, href, icon, title, sub, value, valueCls = '', bar, tiles }) {
  return `<a href="${href}" class="card cc-card cc-link sum-card" id="${id}">
    <div class="cc-head"><div class="cc-ico"><i class="ti ti-${icon}" aria-hidden="true"></i></div><div class="cc-title"><b>${title}</b><span>${sub}</span></div><b class="sum-val num ${valueCls}">${value}</b><i class="ti ti-chevron-right row-chev" aria-hidden="true"></i></div>
    ${bar}
    <div class="cc-tiles">${tiles.map((t) => `<div class="cc-tile"><span>${t.label}</span><b class="num ${t.cls || ''}">${t.value}</b>${t.small ? `<small>${t.small}</small>` : ''}</div>`).join('')}</div>
  </a>`;
}
const saTotal = () => round2(state.savings_accounts.reduce((s, a) => s + saBalance(a.id), 0));
const saMovedIn = (key) => round2(state.savings_moves.filter((x) => (x.kind === 'deposit' || x.kind === 'withdraw') && monthKey(x.date) === key).reduce((t, x) => t + Number(x.amount), 0));

// Conto: il fondo risparmi meno i conti risparmio è ciò che resta sul conto corrente (già al netto delle spese carta);
// in banca però ci sono ancora i soldi delle spese carta non addebitate.
function contoCard(m, sh) {
  const resto = round2(sh.total - saTotal());
  const cc = ccOn() ? ccStatus() : null;
  const banca = round2(resto + (cc ? cc.used : 0));
  const mese = monthLabel(state.month, { month: 'long' });
  const r = m.income ? m.expense / m.income : m.expense ? 1 : 0;
  const tiles = cc ? [
    { label: `Addebito carta ${cc.next.debit.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}`, value: fmt(cc.next.total), small: inDays(cc.days) },
    { label: 'Al netto della carta', value: fmt(resto), cls: resto < 0 ? 'neg' : '', small: cc.used > cc.next.total ? 'dopo gli addebiti in arrivo' : "dopo l'addebito" },
  ] : [
    { label: `Entrate di ${mese}`, value: fmt(m.income) },
    { label: 'Spostati sui risparmi', value: fmt(saMovedIn(state.month)) },
  ];
  return sumCard({ id: 'sumConto', href: '#/movimenti', icon: 'building-bank', title: 'Conto corrente', sub: 'Saldo stimato dai movimenti', value: fmt(banca), valueCls: banca < 0 ? 'neg' : '',
    bar: barBlock(`Uscite <b class="num">${fmt(m.expense)}</b>`, m.income ? `${Math.round(r * 100)}% delle entrate` : 'nessuna entrata', r, r >= 1 ? 'over' : r >= 0.8 ? 'warn' : ''), tiles });
}

function risparmioCard(m, sh) {
  const accts = [...state.savings_accounts].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const totSA = saTotal(), moved = saMovedIn(state.month);
  const goal = [...state.goals].sort((a, b) => a.sort - b.sort)[0];
  const r = m.quota > 0 ? moved / m.quota : 0;
  return sumCard({ id: 'sumRisp', href: '#/risparmio', icon: 'pig-money', title: 'Risparmio', sub: 'Fondo risparmi', value: fmt(sh.total), valueCls: sh.total < 0 ? 'neg' : '',
    bar: barBlock(`Quota spostata <b class="num">${fmt(moved)}</b>`, m.quota > 0 ? `di ${fmt(m.quota)}` : 'nessuna entrata', r),
    tiles: [
      { label: 'Sui conti risparmio', value: fmt(totSA), small: esc(accts.map((a) => a.name).join(', ')) || 'Aggiungili in Risparmio' },
      goal ? { label: esc(goal.name), value: `${Math.round(Math.min(1, Math.max(0, sh.total / goal.target)) * 100)}%`, small: `${fmt0(Math.min(sh.total, goal.target))} di ${fmt0(goal.target)}` }
           : { label: 'Sul conto corrente', value: fmt(sh.total - totSA), small: 'il resto del fondo' },
    ] });
}

const INV_KINDS = { stock: ['Azioni', 'var(--c1)'], etf: ['ETF', 'var(--c2)'], crypto: ['Crypto', 'var(--c3)'] };
function investCard(pf) {
  const n = state.holdings.length;
  const last = state.holdings.map((h) => h.price_updated_at).filter(Boolean).sort().pop();
  const lastTxt = !last ? '' : isoDate(last) === isoDate(new Date()) ? ` · prezzi&nbsp;delle&nbsp;${new Date(last).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : ` · prezzi&nbsp;del&nbsp;${new Date(last).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }).replace(' ', '&nbsp;')}`;
  const parts = Object.entries(INV_KINDS).map(([k, [label, color]]) => ({ label, color, v: pf.byKind[k] || 0 })).filter((p) => p.v > 0);
  const tot = parts.reduce((s, p) => s + p.v, 0);
  const bar = tot ? `<div><div class="cc-bar-top sum-legend">${parts.map((p) => `<span><i style="background:${p.color}"></i>${p.label} <b class="num">${Math.round(p.v / tot * 100)}%</b></span>`).join('')}</div>
    <div class="progress sum-split" role="img" aria-label="${parts.map((p) => `${p.label} ${Math.round(p.v / tot * 100)}%`).join(', ')}">${parts.map((p) => `<div style="flex:${p.v} 1 0;background:${p.color}" title="${p.label}: ${fmt(p.v)}"></div>`).join('')}</div></div>`
    : barBlock('Nessuna posizione', '', 0);
  return sumCard({ id: 'sumInv', href: '#/investimenti', icon: 'chart-line', title: 'Investimenti', sub: n ? `${n} ${n === 1 ? 'posizione' : 'posizioni'}${lastTxt}` : 'Aggiungi le tue posizioni', value: fmt(pf.value), bar,
    tiles: [
      { label: 'Investito', value: fmt(pf.cost) },
      { label: 'Guadagno / perdita', value: `${pf.pl >= 0 ? '+' : ''}${fmt(pf.pl)}`, cls: pf.pl >= 0 ? 'pos' : 'neg', small: pf.cost ? pct(pf.plPct) : '' },
    ] });
}

/* ---------- Conti risparmio ----------
   Versamenti e prelievi sono spostamenti tra i tuoi conti: non sono entrate né uscite.
   Gli interessi invece sono un'entrata vera e vengono registrati anche tra i movimenti. */
const SA_KIND = { deposit: ['Versamento', 'arrow-down-left'], withdraw: ['Prelievo', 'arrow-up-right'], interest: ['Interessi', 'percentage'], adjust: ['Saldo', 'adjustments'] };
const saMoves = (id) => state.savings_moves.filter((x) => x.account_id === id).sort((a, b) => new Date(b.date) - new Date(a.date));
const saBalance = (id) => round2(state.savings_moves.filter((x) => x.account_id === id).reduce((s, x) => s + Number(x.amount), 0));

/* =========================================================
   Avvio
   ========================================================= */
const root = $('#root');

async function boot() {
  const cfg = getConfig();
  const demo = localStorage.getItem('soldi-mode') === 'demo';
  if (demo) api = makeDemo();
  else if (cfg) {
    try { api = await makeSupabase(cfg); }
    catch (e) { root.innerHTML = `<div class="auth"><div class="card"><h1>Offline</h1><p class="muted">Non riesco a caricare Supabase. Controlla la connessione e riprova.</p><button class="btn block" onclick="location.reload()">Riprova</button></div></div>`; return; }
    api.sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') renderAuth(); });
  } else return renderSetup();

  const session = await api.session();
  if (!session) return renderAuth();
  await startApp();
}

async function startApp() {
  root.innerHTML = `<div class="auth"><div class="muted">Caricamento…</div></div>`;
  try { Object.assign(state, await api.loadAll()); }
  catch (e) {
    console.error(e);
    root.innerHTML = `<div class="auth"><div class="card"><h1>Errore</h1><p class="muted">${esc(e.message || e)}</p><p class="muted small">Hai eseguito <b>schema.sql</b> nel progetto Supabase?</p><button class="btn block" onclick="location.reload()">Riprova</button></div></div>`;
    return;
  }
  await applyRecurring();
  renderShell();
  window.addEventListener('hashchange', render);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && api.kind === 'supabase') { await safely(async () => { Object.assign(state, await api.loadAll()); render(); }); }
  });
  render();
}

function renderSetup() {
  root.innerHTML = `
  <div class="auth"><div class="card">
    <img class="logo" src="icons/icon-192.png" alt="">
    <h1>Soldi</h1>
    <p class="muted">Collega il tuo progetto Supabase per salvare i dati online, oppure prova l'app con dati di esempio.</p>
    <label class="field"><span>Project URL</span><input id="u" type="text" placeholder="https://abcd.supabase.co" autocapitalize="off" autocorrect="off"></label>
    <label class="field"><span>Anon public key</span><input id="k" type="text" placeholder="eyJhbGciOi..." autocapitalize="off" autocorrect="off"></label>
    <div class="err" id="err"></div>
    <button class="btn primary block" id="save">Collega</button>
    <div style="height:10px"></div>
    <button class="btn block" id="demo"><i class="ti ti-player-play"></i> Prova la demo</button>
  </div></div>`;
  $('#save').onclick = () => {
    const url = $('#u').value.trim(), key = $('#k').value.trim();
    if (!/^https:\/\/.+/.test(url) || key.length < 20) { $('#err').textContent = 'Inserisci URL e chiave del progetto.'; return; }
    localStorage.setItem('soldi-config', JSON.stringify({ url, key })); location.reload();
  };
  $('#demo').onclick = () => { localStorage.setItem('soldi-mode', 'demo'); location.reload(); };
}

function renderAuth() {
  let signup = false;
  const draw = () => {
    root.innerHTML = `
    <div class="auth"><form class="card" id="f">
      <img class="logo" src="icons/icon-192.png" alt="">
      <h1>${signup ? 'Crea account' : 'Bentornato'}</h1>
      <p class="muted">${signup ? 'Una volta sola: poi resti collegato.' : 'Accedi per vedere i tuoi conti.'}</p>
      <label class="field"><span>Email</span><input id="e" type="email" autocomplete="email" required></label>
      <label class="field"><span>Password</span><input id="p" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="6" required></label>
      <div class="err" id="err"></div>
      <button class="btn primary block" type="submit">${signup ? 'Crea account' : 'Accedi'}</button>
      <div style="height:10px"></div>
      <button class="btn block" type="button" id="sw">${signup ? 'Ho già un account' : 'Crea un account'}</button>
    </form></div>`;
    $('#sw').onclick = () => { signup = !signup; draw(); };
    $('#f').onsubmit = async (ev) => {
      ev.preventDefault(); $('#err').textContent = '';
      try {
        if (signup) {
          const r = await api.signUp($('#e').value, $('#p').value);
          if (!r.session) { $('#err').textContent = 'Ti ho mandato una mail: conferma l\'indirizzo e poi accedi.'; signup = false; return; }
        } else await api.signIn($('#e').value, $('#p').value);
        await startApp();
      } catch (e) { $('#err').textContent = e.message === 'Invalid login credentials' ? 'Email o password errate.' : e.message; }
    };
  };
  draw();
}

/* =========================================================
   Shell + router
   ========================================================= */
const ROUTES = [
  ['', 'Home', 'layout-dashboard'],
  ['movimenti', 'Movimenti', 'list-details'],
  ['risparmio', 'Risparmio', 'pig-money'],
  ['investimenti', 'Investimenti', 'chart-line'],
  ['impostazioni', 'Altro', 'settings'],
];
const route = () => location.hash.replace(/^#\/?/, '').split('?')[0];

function renderShell() {
  const links = ROUTES.map(([r, l, i]) => `<a href="#/${r}" data-r="${r}"><i class="ti ti-${i}" aria-hidden="true"></i><span>${l}</span></a>`).join('');
  root.innerHTML = `
  <div class="app">
    <nav class="side"><div class="brand"><img src="icons/icon-192.png" alt="">Soldi</div>${links}</nav>
    <main id="view"></main>
  </div>
  <nav class="tabbar">${links}</nav>
  <button class="fab" id="fab" aria-label="Aggiungi movimento"><i class="ti ti-plus"></i></button>
  ${api.kind === 'demo' ? '<div class="demo-flag">Demo</div>' : ''}`;
  $('#fab').onclick = () => txSheet();
  $$('nav a[data-r="movimenti"]').forEach((a) => a.addEventListener('click', () => { state.filter = 'all'; state.query = ''; if (route() === 'movimenti') render(); }));
}

function render() {
  const r = route();
  $$('nav a').forEach((a) => a.classList.toggle('active', a.dataset.r === r));
  const view = $('#view'); if (!view) return;
  const fn = { '': viewHome, carta: viewCard, movimenti: viewTx, risparmio: viewSavings, investimenti: viewInvest, impostazioni: viewSettings }[r] || viewHome;
  fn(view);
  $('#fab').classList.toggle('hidden', r === 'impostazioni');
}

function header(title, withMonth = true) {
  return `<div class="top"><h1>${title}</h1>${withMonth ? `
    <div class="month-nav">
      <button class="icon-btn" data-m="-1" aria-label="Mese precedente"><i class="ti ti-chevron-left"></i></button>
      <span>${monthLabel(state.month)}</span>
      <button class="icon-btn" data-m="1" aria-label="Mese successivo"><i class="ti ti-chevron-right"></i></button>
    </div>` : ''}</div>`;
}
function bindMonth(view) {
  $$('[data-m]', view).forEach((b) => b.onclick = () => { state.month = addMonths(state.month, Number(b.dataset.m)); render(); });
}

/* =========================================================
   Componenti
   ========================================================= */
function txRow(t) {
  const c = cat(t.category_id);
  const icon = c?.icon || (t.kind === 'income' ? 'plus' : 'question-mark');
  const d = new Date(t.date);
  const meta = [t.needs_review ? null : (c?.name || 'Da classificare'), t.source === 'import' ? null : d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })];
  if (t.card) meta.push(t.card);
  const metaTxt = meta.filter(Boolean);
  const src = t.source === 'wallet' ? '<span class="pill src"><i class="ti ti-device-mobile"></i>Apple Pay</span>' : t.source === 'recurring' ? '<span class="pill src"><i class="ti ti-repeat"></i></span>' : t.source === 'import' ? '<span class="pill src"><i class="ti ti-building-bank"></i>Banca</span>' : '';
  return `<button class="row" data-tx="${t.id}">
    <div class="ico"><i class="ti ti-${icon}"></i></div>
    <div style="min-width:0"><div class="t1"><span>${esc(t.description || c?.name || 'Movimento')}</span></div><div class="t2">${t.needs_review ? '<span class="pill">da classificare</span> ' : ''}${src} ${esc(metaTxt.join(' · '))}</div></div>
    <div class="amt num ${t.kind === 'income' ? 'pos' : ''}">${t.kind === 'income' ? '+' : '−'}${fmt(t.amount)}</div>
  </button>`;
}
function bindTxRows(view) { $$('[data-tx]', view).forEach((b) => b.onclick = () => txSheet(state.transactions.find((t) => t.id === b.dataset.tx))); }

/* Colori del grafico a torta: fissi per categoria (non cambiano da un mese all'altro).
   Solo 3 tinte, scelte perché restano distinguibili tra loro anche per chi non vede bene i colori;
   le altre categorie finiscono nella fetta grigia "Altre categorie". */
const SLICE_COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)'];
const OTHER_COLOR = 'var(--c-other)';
const fmtPct = (p) => (p >= 10 ? Math.round(p).toLocaleString('it-IT') : p < 0.05 ? '<0,1' : (Math.round(p * 10) / 10).toLocaleString('it-IT')) + '%';

function colorSlots() {
  const tot = {};
  for (const t of state.transactions) if (t.kind === 'expense' && t.category_id) { const k = topId(t.category_id); tot[k] = (tot[k] || 0) + Number(t.amount); }
  const top = Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, SLICE_COLORS.length).map(([id]) => id);
  return Object.fromEntries(top.map((id, i) => [id, SLICE_COLORS[i]]));
}

function catBreakdown(byCat, detail = {}) {
  const entries = Object.entries(byCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return `<div class="empty"><i class="ti ti-receipt-off"></i>Nessun movimento questo mese</div>`;
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const slots = colorSlots();
  const nameOf = (id) => cat(id)?.name || 'Da classificare';

  // fette in ordine fisso (prima le categorie colorate, poi il grigio), così i colori vicini sono sempre gli stessi
  const slices = Object.keys(slots).filter((id) => byCat[id] > 0).map((id) => ({ v: byCat[id], color: slots[id], label: nameOf(id), sub: '' }));
  const rest = entries.filter(([id]) => !slots[id]);
  if (rest.length) slices.push({
    v: rest.reduce((s, [, v]) => s + v, 0), color: OTHER_COLOR,
    label: rest.length === 1 ? nameOf(rest[0][0]) : 'Altre categorie',
    sub: rest.length === 1 ? '' : `${rest.length} categorie`,
  });

  const R = 62, SW = 20, C = 2 * Math.PI * R, GAP = slices.length > 1 ? 2 : 0;
  let offset = 0;
  const arcs = slices.map((sl, i) => {
    const len = sl.v / total * C, dash = Math.max(0, len - GAP);
    const el = `<circle class="slice" data-s="${i}" cx="80" cy="80" r="${R}" style="fill:none;stroke:${sl.color};stroke-width:${SW}px" stroke-dasharray="${dash} ${C - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 80 80)"/>`;
    offset += len;
    return el;
  }).join('');
  const aria = 'Uscite per categoria: ' + slices.map((sl) => `${sl.label} ${fmtPct(sl.v / total * 100)}`).join(', ');
  const center = (a, b, c) => `<div class="donut-a">${a}</div><div class="donut-b num">${b}</div><div class="donut-c">${c}</div>`;
  const idle = center('Totale', fmt(total), 'uscite del mese');

  setTimeout(() => {
    const el = $('#donut'); if (!el) return;
    const mid = $('.donut-center', el);
    const show = (i) => {
      const sl = slices[i];
      el.classList.add('focus');
      $$('.slice', el).forEach((c) => c.classList.toggle('on', c.dataset.s === String(i)));
      mid.innerHTML = center(esc(sl.label), fmtPct(sl.v / total * 100), `${fmt(sl.v)}${sl.sub ? ' · ' + sl.sub : ''}`);
    };
    const reset = () => { el.classList.remove('focus'); $$('.slice', el).forEach((c) => c.classList.remove('on')); mid.innerHTML = idle; };
    $$('.slice', el).forEach((c) => {
      c.addEventListener('mouseenter', () => show(Number(c.dataset.s)));
      c.addEventListener('click', (e) => { e.stopPropagation(); c.classList.contains('on') ? reset() : show(Number(c.dataset.s)); });
    });
    el.addEventListener('mouseleave', reset);
  });

  const rows = entries.map(([id, v]) => {
    const c = cat(id), p = v / total * 100;
    const parts = subsOf(id).filter((x) => detail[x.id] > 0).map((x) => [x.name, detail[x.id]]);
    if (parts.length && detail[id] > 0) parts.push(['altro', detail[id]]);
    const subLine = parts.length ? `<div class="sub-line">${parts.sort((a, b) => b[1] - a[1]).map(([n, x]) => `${esc(n)} ${fmt(x)}`).join(' · ')}</div>` : '';
    return `<button type="button" class="bar-row link-row" data-cat-filter="${esc(id)}" aria-label="${esc(nameOf(id))}: ${fmt(v)}, ${fmtPct(p)}. Vedi i movimenti">
      <div class="ico"><i class="ti ti-${c?.icon || 'question-mark'}"></i></div>
      <div><div class="name"><span>${esc(nameOf(id))}</span><span class="pct num">${fmtPct(p)}</span></div><div class="track"><div class="fill" style="width:${Math.max(1.5, p)}%;background:${slots[id] || OTHER_COLOR}"></div></div>${subLine}</div>
      <div class="amt num">${fmt(v)}</div><i class="ti ti-chevron-right row-chev" aria-hidden="true"></i></button>`;
  }).join('');

  return `<div class="breakdown">
    <div class="donut" id="donut"><svg viewBox="0 0 160 160" role="img" aria-label="${esc(aria)}">${arcs}</svg><div class="donut-center">${idle}</div></div>
    <div class="breakdown-list">${rows}</div>
  </div>`;
}

function trendChart(endKey) {
  const months = Array.from({ length: 6 }, (_, i) => addMonths(endKey, i - 5)).map((k) => ({ k, ...monthStats(k) }));
  const W = 600, H = 180, padL = 44, padB = 22, padT = 8;
  const max = Math.max(100, ...months.map((m) => Math.max(m.income, m.expense)));
  const step = Math.pow(10, Math.floor(Math.log10(max))); const top = Math.ceil(max / step) * step;
  const y = (v) => H - padB - (v / top) * (H - padB - padT);
  const gw = (W - padL) / 6, bw = Math.min(22, gw / 3.2);
  const bar = (x, v, color) => { const h = Math.max(0, H - padB - y(v)); if (h < 0.5) return ''; const r = Math.min(4, h, bw / 2); const yy = H - padB - h;
    return `<path d="M${x},${H - padB} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${H - padB} Z" style="fill:${color}"/>`; };
  const ticks = [0, top / 2, top];
  let svg = ticks.map((t) => `<line class="gridline" x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${t >= 1000 ? (t / 1000).toLocaleString('it-IT') + 'k' : t}</text>`).join('');
  months.forEach((m, i) => {
    const gx = padL + i * gw, cx = gx + gw / 2;
    svg += bar(cx - bw - 1, m.income, 'var(--s-income)') + bar(cx + 1, m.expense, 'var(--s-expense)');
    svg += `<text class="axis" x="${cx}" y="${H - 6}" text-anchor="middle" style="${m.k === endKey ? 'font-weight:600;fill:var(--text)' : ''}">${monthLabel(m.k, { month: 'short' })}</text>`;
    svg += `<rect x="${gx}" y="0" width="${gw}" height="${H}" fill="transparent" data-i="${i}" style="cursor:pointer"/>`;
  });
  setTimeout(() => {
    const el = $('#trend'); if (!el) return; const tip = $('.tip', el);
    $$('rect[data-i]', el).forEach((r) => {
      const show = () => { const m = months[r.dataset.i]; const box = el.getBoundingClientRect(); const rb = r.getBoundingClientRect();
        tip.innerHTML = `<b style="text-transform:capitalize">${monthLabel(m.k)}</b><br>Entrate <span class="num">${fmt(m.income)}</span><br>Uscite <span class="num">${fmt(m.expense)}</span><br>Saldo <span class="num ${m.net >= 0 ? 'pos' : 'neg'}">${fmt(m.net)}</span>`;
        tip.style.left = Math.min(Math.max(rb.left - box.left + rb.width / 2, 70), box.width - 70) + 'px'; tip.style.top = '40px'; tip.classList.remove('hidden'); };
      r.addEventListener('mouseenter', show); r.addEventListener('click', show);
      r.addEventListener('mouseleave', () => tip.classList.add('hidden'));
    });
  });
  return `<div class="legend"><span><i style="background:var(--s-income)"></i>Entrate</span><span><i style="background:var(--s-expense)"></i>Uscite</span></div>
    <div class="chart" id="trend"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Entrate e uscite degli ultimi 6 mesi">${svg}</svg><div class="tip hidden"></div></div>`;
}

/* =========================================================
   Viste
   ========================================================= */
function viewHome(view) {
  const m = monthStats(state.month);
  const prev = monthStats(addMonths(state.month, -1));
  const pf = portfolio();
  const review = state.transactions.filter((t) => t.needs_review).length;
  const inc = catsOf('income').map((c) => m.incByCat[c.id] ? `${c.name} ${fmt0(m.incByCat[c.id])}` : '').filter(Boolean).join(' · ') || 'Nessuna entrata';
  const sh = savingsHistory();
  const recent = [...m.list].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6);
  const diff = prev.expense ? (m.expense - prev.expense) / prev.expense * 100 : 0;

  view.innerHTML = `${header('Home')}
  ${review ? `<button class="banner" id="rev"><i class="ti ti-alert-circle"></i><div><b>${review} ${review === 1 ? 'movimento' : 'movimenti'} da classificare.</b><br>Tocca per assegnare la categoria.</div></button>` : ''}
  <div class="grid kpis">
    <div class="card kpi"><div class="label"><i class="ti ti-arrow-down-left"></i>Entrate</div><div class="value num pos">${fmt(m.income)}</div><div class="sub">${esc(inc)}</div></div>
    <div class="card kpi"><div class="label"><i class="ti ti-arrow-up-right"></i>Uscite</div><div class="value num">${fmt(m.expense)}</div><div class="sub">${prev.expense ? `${pct(diff)} sul mese scorso` : m.income ? `${Math.round(m.expense / m.income * 100)}% delle entrate` : '—'}</div></div>
    <div class="card kpi"><div class="label"><i class="ti ti-pig-money"></i>Risparmio del mese</div><div class="value num ${m.net < 0 ? 'neg' : ''}">${fmt(m.net)}</div><div class="sub">Quota ${state.settings.savings_pct}%: ${fmt0(m.quota)}${m.extra > 0 ? ` · extra ${fmt0(m.extra)}` : ''}</div></div>
    <div class="card kpi"><div class="label"><i class="ti ti-wallet"></i>Patrimonio</div><div class="value num ${sh.total + pf.value < 0 ? 'neg' : ''}">${fmt(sh.total + pf.value)}</div><div class="sub">Fondo risparmi + investimenti</div></div>
  </div>
  <div class="section sum-stack">
    ${contoCard(m, sh)}
    ${ccCard(true)}
    ${risparmioCard(m, sh)}
    ${investCard(pf)}
  </div>
  <div class="grid two section">
    <div class="card"><h2>Uscite per categoria</h2>${catBreakdown(m.byTop, m.byCat)}</div>
    <div class="card"><h2>Ultimi 6 mesi</h2>${trendChart(state.month)}</div>
  </div>
  <div class="card section"><h2>Movimenti recenti <a class="link" href="#/movimenti" id="allTx">Vedi tutti</a></h2>
    <div class="list">${recent.length ? recent.map(txRow).join('') : '<div class="empty"><i class="ti ti-receipt"></i>Nessun movimento. Tocca + per aggiungerne uno.</div>'}</div></div>`;
  bindMonth(view); bindTxRows(view);
  [$('#sumConto', view), $('#allTx', view)].forEach((a) => a && (a.onclick = () => { state.filter = 'all'; state.query = ''; }));
  $$('[data-cat-filter]', view).forEach((b) => b.onclick = () => { state.filter = 'cat:' + b.dataset.catFilter; state.query = ''; location.hash = '#/movimenti'; });
  if ($('#rev', view)) $('#rev', view).onclick = () => { state.filter = 'review'; location.hash = '#/movimenti'; };
}

function viewCard(view) {
  if (!ccOn()) {
    view.innerHTML = `<a class="back" href="#/"><i class="ti ti-chevron-left"></i>Home</a>${header('Carta di credito', false)}<div class="card empty"><i class="ti ti-credit-card"></i>Imposta nome e plafond della carta in <a href="#/impostazioni" style="color:var(--accent)">Altro</a>.</div>`;
    return;
  }
  const c = ccCycle(state.month);
  const nd = c.debit.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
  const first = state.settings.start_month || todayKey();
  const hist = Array.from({ length: 12 }, (_, i) => addMonths(todayKey(), -i)).filter((k) => k >= first).map(ccCycle);
  view.innerHTML = `<a class="back" href="#/"><i class="ti ti-chevron-left"></i>Home</a>${header('Carta di credito')}
  ${ccCard(false)}
  <div class="grid two section">
    <div class="card"><h2><span>Spese di ${monthLabel(state.month, { month: 'long' })}</span><span class="num" style="font-size:17px">${fmt(c.total)}</span></h2>
      <p class="small muted" style="margin:-6px 0 8px">${c.paid ? 'Addebitate' : 'Da addebitare'} sul conto il ${nd}</p>
      <div class="list">${c.list.length ? c.list.map(txRow).join('') : '<div class="empty"><i class="ti ti-credit-card"></i>Nessuna spesa con la carta in questo mese.</div>'}</div></div>
    <div class="card"><h2>Addebiti sul conto</h2>
      <div class="list">${hist.map((x) => `<button class="row" data-cyc="${x.key}" style="grid-template-columns:1fr auto">
        <div><div class="t1"><span style="text-transform:capitalize">${monthLabel(x.key)}</span></div><div class="t2">${x.paid ? 'Addebitato' : 'Da addebitare'} il ${x.debit.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })} · ${x.list.length} ${x.list.length === 1 ? 'spesa' : 'spese'}</div></div>
        <div class="amt num">${fmt(x.total)}</div></button>`).join('')}</div>
      <p class="small muted" style="margin:10px 0 0">Le spese con la carta contano nel mese in cui le fai, quindi l'addebito sul conto del giorno ${state.settings.cc_debit_day} non viene contato una seconda volta.</p></div>
  </div>`;
  bindMonth(view); bindTxRows(view);
  $$('[data-cyc]', view).forEach((b) => b.onclick = () => { state.month = b.dataset.cyc; render(); });
}

function viewTx(view) {
  const m = monthStats(state.month);
  let list = state.filter === 'review' ? state.transactions.filter((t) => t.needs_review) : m.list;
  if (state.filter === 'expense' || state.filter === 'income') list = list.filter((t) => t.kind === state.filter);
  else if (state.filter.startsWith('cat:')) { const id = state.filter.slice(4); list = list.filter((t) => (id === 'none' ? !t.category_id : inCat(t, id))); }
  const q = state.query.trim().toLowerCase();
  if (q) list = list.filter((t) => `${t.description || ''} ${catPath(cat(t.category_id))} ${t.card || ''}`.toLowerCase().includes(q));
  list = [...list].sort((a, b) => new Date(b.date) - new Date(a.date));
  const groups = {};
  for (const t of list) (groups[isoDate(t.date)] ||= []).push(t);
  const opts = [['all', 'Tutti'], ['expense', 'Uscite'], ['income', 'Entrate'], ['review', 'Da classificare'], ['cat:none', 'Senza categoria'], ...['expense', 'income'].flatMap((k) => catsTree(k)).map((c) => [`cat:${c.id}`, subLabel(c)])];
  const catId = state.filter.startsWith('cat:') ? state.filter.slice(4) : null;
  const catName = catId ? (catId === 'none' ? 'Senza categoria' : catPath(cat(catId)) || 'Categoria') : null;
  view.innerHTML = `${header('Movimenti', state.filter !== 'review')}
  <div class="toolbar">
    <input type="search" id="q" placeholder="Cerca esercente o categoria" value="${esc(state.query)}">
    <select id="flt">${opts.map(([v, l]) => `<option value="${v}" ${state.filter === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
  </div>
  ${catName ? `<div class="filter-chip"><i class="ti ti-${catId === 'none' ? 'question-mark' : cat(catId)?.icon || 'tag'}" aria-hidden="true"></i><span>Solo <b>${esc(catName)}</b> · ${monthLabel(state.month)}</span><button class="icon-btn" id="clearFlt" aria-label="Mostra tutti i movimenti"><i class="ti ti-x"></i></button></div>` : ''}
  <div class="grid kpis" style="margin-bottom:12px">
    <div class="card kpi"><div class="label">Entrate</div><div class="value num pos" style="font-size:20px">${fmt(list.filter((t) => t.kind === 'income').reduce((s, t) => s + Number(t.amount), 0))}</div></div>
    <div class="card kpi"><div class="label">Uscite</div><div class="value num" style="font-size:20px">${fmt(list.filter((t) => t.kind === 'expense').reduce((s, t) => s + Number(t.amount), 0))}</div></div>
  </div>
  <div class="card" style="padding:4px 12px 8px">
    ${Object.keys(groups).length ? Object.entries(groups).map(([d, ts]) => `<div class="day-head">${new Date(d + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</div><div class="list">${ts.map(txRow).join('')}</div>`).join('') : `<div class="empty"><i class="ti ti-${state.filter === 'review' ? 'circle-check' : 'receipt'}"></i>${state.filter === 'review' ? 'Tutto classificato.' : 'Nessun movimento.'}</div>`}
  </div>`;
  bindMonth(view); bindTxRows(view);
  $('#flt').onchange = (e) => { state.filter = e.target.value; render(); };
  if ($('#clearFlt', view)) $('#clearFlt', view).onclick = () => { state.filter = 'all'; render(); };
  $('#q').oninput = (e) => { state.query = e.target.value; const pos = e.target.selectionStart; render(); const i = $('#q'); i.focus(); i.setSelectionRange(pos, pos); };
}

function viewSavings(view) {
  const m = monthStats(state.month);
  const sh = savingsHistory();
  const p = state.settings.savings_pct;
  let left = sh.total;
  const goals = [...state.goals].sort((a, b) => a.sort - b.sort).map((g) => { const have = Math.max(0, Math.min(left, g.target)); left -= have; return { ...g, have }; });
  const usedQuota = m.extra < 0 ? Math.min(-m.extra, m.quota) : 0;
  const accts = [...state.savings_accounts].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const moved = saMovedIn(state.month);
  const quotaOk = m.quota > 0 && moved >= m.quota - 0.005;
  const totSA = round2(accts.reduce((t, a) => t + saBalance(a.id), 0));
  view.innerHTML = `${header('Risparmio')}
  <div class="grid two">
    <div class="card">
      <h2>Questo mese</h2>
      <div class="bar-row" style="grid-template-columns:1fr auto"><span>Entrate</span><span class="num pos">${fmt(m.income)}</span></div>
      <div class="bar-row" style="grid-template-columns:1fr auto"><span>Quota fissa (${p}%)<br><span class="small muted">da spostare subito sul conto risparmio</span></span><span class="num"><b>${fmt(m.quota)}</b></span></div>
      ${accts.length ? `<div class="sa-quota ${quotaOk ? 'ok' : ''}"><i class="ti ti-${quotaOk ? 'circle-check' : 'clock'}" aria-hidden="true"></i><span>Spostati sui conti risparmio: <b class="num">${fmt(moved)}</b>${m.quota > 0 ? ` di ${fmt(m.quota)}` : ''}</span></div>` : ''}
      <div class="bar-row" style="grid-template-columns:1fr auto"><span>Uscite</span><span class="num">−${fmt(m.expense)}</span></div>
      <div class="bar-row" style="grid-template-columns:1fr auto"><span>Avanzo extra<br><span class="small muted">quello che resta dopo spese e quota</span></span><span class="num ${m.extra >= 0 ? 'pos' : 'neg'}">${fmt(m.extra)}</span></div>
      <div style="border-top:0.5px solid var(--border);margin:8px 0"></div>
      <div class="bar-row" style="grid-template-columns:1fr auto"><b>Risparmiato nel mese</b><b class="num ${m.net >= 0 ? '' : 'neg'}">${fmt(m.net)}</b></div>
      ${usedQuota > 0 ? `<div class="banner" style="margin:10px 0 0;cursor:default"><i class="ti ti-alert-triangle"></i><div>Le spese stanno intaccando la quota fissa per <b class="num">${fmt(usedQuota)}</b>.</div></div>` : ''}
      <label class="field" style="margin:16px 0 0"><span>Percentuale da risparmiare: <b id="pv">${p}%</b></span><input type="range" min="0" max="60" step="1" value="${p}" id="pct" style="width:100%"></label>
    </div>
    <div class="card">
      <h2>Fondo risparmi <span class="num" style="font-size:20px">${fmt(sh.total)}</span></h2>
      <p class="small muted" style="margin:-6px 0 12px">Saldo iniziale ${fmt0(state.settings.savings_start)}${sh.adj ? ` + saldi aggiunti dei conti ${fmt0(sh.adj)}` : ''} + risparmi da ${monthLabel(state.settings.start_month || todayKey())}</p>
      ${goals.map((g) => `<button class="row" data-goal="${g.id}" style="grid-template-columns:1fr auto">
        <div><div class="t1"><span>${esc(g.name)}</span></div><div class="progress" style="margin-top:6px"><div style="width:${g.have / g.target * 100}%"></div></div><div class="t2 num">${fmt0(g.have)} di ${fmt0(g.target)}</div></div>
        <div class="amt num muted">${Math.round(g.have / g.target * 100)}%</div></button>`).join('') || '<div class="empty"><i class="ti ti-target"></i>Nessun obiettivo</div>'}
      <button class="btn sm" id="addGoal" style="margin-top:10px"><i class="ti ti-plus"></i>Obiettivo</button>
      <p class="small muted" style="margin:10px 0 0">Gli obiettivi si riempiono in ordine, dal primo all'ultimo.</p>
    </div>
  </div>
  <div class="card section">
    <h2>Conti risparmio <button class="link" id="addSA">+ Aggiungi conto</button></h2>
    ${accts.length ? accts.map((a) => {
      const bal = saBalance(a.id), mo = bal * Number(a.rate) / 100 / 12, moves = saMoves(a.id).slice(0, 4);
      return `<div class="sa">
        <div class="cc-head"><div class="cc-ico"><i class="ti ti-${esc(a.icon || 'building-bank')}" aria-hidden="true"></i></div>
          <div class="cc-title"><div class="sa-name"><b>${esc(a.name)}</b><button class="icon-btn sa-edit" data-sa-edit="${a.id}" aria-label="Impostazioni del conto"><i class="ti ti-settings"></i></button></div><span>${Number(a.rate) > 0 ? `${Number(a.rate).toLocaleString('it-IT')}% annuo${mo > 0 ? ` · circa ${fmt(mo)} lordi al mese (${fmt(mo * 0.74)} netti)` : ''}` : 'Nessun interesse'}</span></div>
          <div class="sa-bal num">${fmt(bal)}</div></div>
        <div class="sa-actions">
          <button class="btn sm" data-sa="${a.id}" data-sa-kind="deposit"><i class="ti ti-arrow-down-left"></i>Versa</button>
          <button class="btn sm" data-sa="${a.id}" data-sa-kind="withdraw"><i class="ti ti-arrow-up-right"></i>Preleva</button>
          <button class="btn sm" data-sa="${a.id}" data-sa-kind="interest"><i class="ti ti-percentage"></i>Interessi</button>
        </div>
        ${moves.length ? `<div class="list">${moves.map((x) => `<button class="row" data-mv="${x.id}" style="grid-template-columns:34px 1fr auto">
          <div class="ico" style="width:34px;height:34px;font-size:16px"><i class="ti ti-${SA_KIND[x.kind][1]}"></i></div>
          <div style="min-width:0"><div class="t1"><span>${esc(x.note || SA_KIND[x.kind][0])}</span></div><div class="t2">${SA_KIND[x.kind][0]} · ${new Date(x.date).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })}</div></div>
          <div class="amt num ${Number(x.amount) >= 0 ? 'pos' : ''}">${Number(x.amount) >= 0 ? '+' : '−'}${fmt(Math.abs(x.amount))}</div></button>`).join('')}</div>` : ''}
      </div>`; }).join('') : '<div class="empty"><i class="ti ti-building-bank"></i>Aggiungi il conto dove tieni i risparmi, per esempio Trade Republic.</div>'}
    ${accts.length ? `<div class="sa-foot"><span>Sui conti risparmio <b class="num">${fmt(totSA)}</b></span><span>Su conto corrente e altro <b class="num">${fmt(sh.total - totSA)}</b></span></div>` : ''}
  </div>
  <div class="card section">
    <h2>Storico mensile</h2>
    <div class="hist-table" style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:14px;min-width:460px">
      <thead><tr class="muted small" style="text-align:right"><th style="text-align:left;font-weight:500;padding:6px 0">Mese</th><th style="font-weight:500">Entrate</th><th style="font-weight:500">Uscite</th><th style="font-weight:500">Quota</th><th style="font-weight:500">Extra</th><th style="font-weight:500">Risparmio</th></tr></thead>
      <tbody>${[...sh.months].reverse().map((x) => `<tr style="text-align:right;border-top:0.5px solid var(--border)"><td style="text-align:left;padding:8px 0;text-transform:capitalize">${monthLabel(x.key, { month: 'short', year: '2-digit' })}</td><td class="num">${fmt0(x.income)}</td><td class="num">${fmt0(x.expense)}</td><td class="num">${fmt0(x.quota)}</td><td class="num ${x.extra < 0 ? 'neg' : ''}">${fmt0(x.extra)}</td><td class="num ${x.net < 0 ? 'neg' : ''}"><b>${fmt0(x.net)}</b></td></tr>`).join('')}</tbody>
    </table></div>
    <div class="hist-list">${[...sh.months].reverse().map((x) => `<div class="hist-row">
      <div class="hist-top"><span class="hist-month">${monthLabel(x.key)}</span><b class="num ${x.net < 0 ? 'neg' : ''}">${fmt0(x.net)}</b></div>
      <div class="hist-sub num"><span>Entrate ${fmt0(x.income)}</span> · <span>Uscite ${fmt0(x.expense)}</span> · <span>Quota ${fmt0(x.quota)}</span> · <span>Extra ${fmt0(x.extra)}</span></div>
    </div>`).join('')}</div>
  </div>`;
  bindMonth(view);
  const r = $('#pct'); r.oninput = () => { $('#pv').textContent = r.value + '%'; };
  r.onchange = () => safely(async () => { state.settings = await api.updateSettings({ savings_pct: Number(r.value) }); render(); });
  $('#addGoal').onclick = () => goalSheet();
  $('#addSA', view).onclick = () => saAccountSheet();
  $$('[data-sa]', view).forEach((b) => b.onclick = () => saMoveSheet(state.savings_accounts.find((a) => a.id === b.dataset.sa), b.dataset.saKind));
  $$('[data-sa-edit]', view).forEach((b) => b.onclick = () => saAccountSheet(state.savings_accounts.find((a) => a.id === b.dataset.saEdit)));
  $$('[data-mv]', view).forEach((b) => b.onclick = () => { const mv = state.savings_moves.find((x) => x.id === b.dataset.mv); saMoveSheet(state.savings_accounts.find((a) => a.id === mv.account_id), mv.kind, mv); });
  $$('[data-goal]', view).forEach((b) => b.onclick = () => goalSheet(state.goals.find((g) => g.id === b.dataset.goal)));
}

let refreshing = false;
async function refreshPrices(force = false) {
  const hs = state.holdings.filter((h) => h.symbol);
  if (!hs.length || refreshing) return;
  const oldest = Math.min(...hs.map((h) => h.price_updated_at ? new Date(h.price_updated_at).getTime() : 0));
  if (!force && Date.now() - oldest < 15 * 60 * 1000) return;
  refreshing = true; render();
  await safely(async () => {
    const prices = await api.quotes([...new Set(hs.map((h) => h.symbol))]);
    let n = 0;
    for (const h of hs) {
      const p = prices[h.symbol]?.price_eur;
      if (p) { const row = await api.update('holdings', h.id, { last_price: p, price_updated_at: new Date().toISOString() }); Object.assign(h, row); n++; }
    }
    if (force) toast(n ? `Prezzi aggiornati (${n})` : 'Nessun prezzo trovato: controlla i simboli');
  });
  refreshing = false; if (route() === 'investimenti') render();
}

function viewInvest(view) {
  const pf = portfolio();
  const last = state.holdings.map((h) => h.price_updated_at).filter(Boolean).sort().pop();
  const kinds = { stock: 'Azioni', etf: 'ETF', crypto: 'Crypto' };
  const share = (k) => pf.value ? Math.round(pf.byKind[k] / pf.value * 100) : 0;
  view.innerHTML = `${header('Investimenti', false)}
  <div class="grid kpis">
    <div class="card kpi"><div class="label">Valore attuale</div><div class="value num">${fmt(pf.value)}</div></div>
    <div class="card kpi"><div class="label">Investito</div><div class="value num">${fmt(pf.cost)}</div></div>
    <div class="card kpi"><div class="label">Guadagno / perdita</div><div class="value num ${pf.pl >= 0 ? 'pos' : 'neg'}">${pf.pl >= 0 ? '+' : ''}${fmt(pf.pl)}</div><div class="sub ${pf.pl >= 0 ? 'pos' : 'neg'}">${pct(pf.plPct)}</div></div>
    <div class="card kpi"><div class="label">Ripartizione</div><div class="sub" style="font-size:13px;color:var(--text-2);margin-top:6px;line-height:1.6">${Object.entries(kinds).map(([k, l]) => `${l} <b class="num" style="color:var(--text)">${share(k)}%</b>`).join('<br>')}</div></div>
  </div>
  <div class="card section">
    <h2>Posizioni
      <span style="display:flex;gap:6px"><button class="btn sm" id="ref" ${refreshing ? 'disabled' : ''}><i class="ti ti-refresh"></i>${refreshing ? 'Aggiorno…' : 'Prezzi'}</button><button class="btn sm" id="addH"><i class="ti ti-plus"></i>Aggiungi</button></span>
    </h2>
    <div class="list">${pf.rows.map((h) => `<button class="row" data-h="${h.id}">
      <div class="ico"><i class="ti ti-${h.kind === 'crypto' ? (/^BTC/.test(h.symbol || '') ? 'currency-bitcoin' : /^ETH/.test(h.symbol || '') ? 'currency-ethereum' : 'coin') : h.kind === 'etf' ? 'stack-2' : 'building-bank'}"></i></div>
      <div style="min-width:0"><div class="t1"><span>${esc(h.name)}</span></div><div class="t2">${esc(h.symbol || 'manuale')} · ${NUM.format(h.quantity)} × ${fmt(h.last_price ?? h.avg_cost)}</div></div>
      <div><div class="amt num">${fmt(h.value)}</div><div class="small num ${h.pl >= 0 ? 'pos' : 'neg'}" style="text-align:right">${pct(h.plPct)}</div></div>
    </button>`).join('') || '<div class="empty"><i class="ti ti-chart-line"></i>Aggiungi azioni, ETF o crypto per vederne il valore aggiornato.</div>'}</div>
    ${last ? `<p class="small muted" style="margin:10px 0 0">Prezzi aggiornati ${new Date(last).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · fonte Yahoo Finance, convertiti in EUR</p>` : ''}
  </div>`;
  $('#addH').onclick = () => holdingSheet();
  $('#ref').onclick = () => refreshPrices(true);
  $$('[data-h]', view).forEach((b) => b.onclick = () => holdingSheet(state.holdings.find((h) => h.id === b.dataset.h)));
  refreshPrices(false);
}

function viewSettings(view) {
  const s = state.settings;
  const cfg = api.cfg;
  const endpoint = cfg ? `${cfg.url}/rest/v1/rpc/add_wallet_tx` : 'https://TUO-PROGETTO.supabase.co/rest/v1/rpc/add_wallet_tx';
  view.innerHTML = `${header('Impostazioni', false)}
  <div class="grid two">
    <div class="card">
      <h2>Risparmio</h2>
      <div class="row2">
        <label class="field"><span>% fissa delle entrate</span><input type="number" id="sp" value="${s.savings_pct}" min="0" max="100" step="1"></label>
        <label class="field"><span>Saldo risparmi iniziale</span><input type="number" id="ss" value="${s.savings_start}" step="0.01"></label>
      </div>
      <label class="field"><span>Conta i risparmi a partire da</span><input type="month" id="sm" value="${s.start_month || todayKey()}" style="width:100%;height:44px;padding:0 12px;border-radius:12px;border:0.5px solid var(--border-strong);background:var(--surface-2)"></label>
      <button class="btn primary" id="saveS">Salva</button>
    </div>
    <div class="card">
      <h2>Spese e entrate ricorrenti <button class="link" id="addR">+ Aggiungi</button></h2>
      <p class="small muted" style="margin:-6px 0 8px">Vengono registrate da sole il giorno indicato di ogni mese.</p>
      <div class="list">${state.recurring.map((r) => `<button class="row" data-rec="${r.id}"><div class="ico"><i class="ti ti-${cat(r.category_id)?.icon || 'repeat'}"></i></div><div><div class="t1"><span>${esc(r.name)}</span>${r.active ? '' : '<span class="pill src">in pausa</span>'}</div><div class="t2">Ogni ${r.day_of_month} del mese · ${esc(cat(r.category_id)?.name || '')}</div></div><div class="amt num ${r.kind === 'income' ? 'pos' : ''}">${fmt(r.amount)}</div></button>`).join('') || '<div class="empty">Affitto, abbonamenti, bollette fisse…</div>'}</div>
    </div>
  </div>
  <div class="card section">
    <h2><span><i class="ti ti-credit-card"></i> Carta di credito</span></h2>
    <p class="small muted" style="margin:-4px 0 12px">I pagamenti Apple Pay con questa carta vengono riconosciuti dal nome che ha in Wallet. Lascia vuoto il nome per nascondere la sezione.</p>
    <div class="row2" style="grid-template-columns:2fr 1fr 1fr">
      <label class="field"><span>Nome in Wallet</span><input type="text" id="ccn" value="${esc(s.cc_name || '')}" placeholder="XME Credit"></label>
      <label class="field"><span>Plafond (€)</span><input type="number" id="ccl" value="${Number(s.cc_limit) || ''}" min="0" step="50"></label>
      <label class="field"><span>Addebito il</span><input type="number" id="ccd" value="${s.cc_debit_day || 15}" min="1" max="31"></label>
    </div>
    <button class="btn primary" id="saveCC">Salva</button>
  </div>
  <div class="card section" id="shortcut">
    <h2><span><i class="ti ti-device-mobile"></i> Apple Pay · Comandi Rapidi</span></h2>
    <p class="small muted" style="margin-top:-4px">Ogni pagamento con Apple Wallet viene registrato qui in automatico. Configura l'automazione così (dettagli nella guida):</p>
    <ol class="steps">
      <li>Comandi Rapidi → <b>Automazione</b> → <b>+</b> → <b>Wallet</b> (o "Transazione"), scegli le carte e attiva <b>Esegui immediatamente</b>.</li>
      <li>Aggiungi l'azione <b>Ottieni contenuti dell'URL</b> con questo URL e metodo <b>POST</b>:</li>
    </ol>
    <div class="code"><span id="ep">${esc(endpoint)}</span><button class="icon-btn" data-copy="ep" aria-label="Copia"><i class="ti ti-copy"></i></button></div>
    <ol class="steps" start="3" style="margin-top:10px">
      <li>Intestazioni: <b>apikey</b> = la tua anon key, <b>Content-Type</b> = application/json</li>
      <li>Corpo della richiesta <b>JSON</b> con questi campi:</li>
    </ol>
    <div class="code" style="display:block;line-height:1.7">p_token: <span id="tk">${esc(s.ingest_token)}</span> <button class="icon-btn" data-copy="tk" aria-label="Copia chiave" style="display:inline-grid;width:28px;height:28px;vertical-align:middle"><i class="ti ti-copy"></i></button><br>p_amount: <i>Input comando → Importo</i><br>p_merchant: <i>Input comando → Esercente</i><br>p_card: <i>Input comando → Carta</i></div>
    ${cfg ? `<div class="code" style="margin-top:8px"><span id="ak">${esc(cfg.key)}</span><button class="icon-btn" data-copy="ak" aria-label="Copia anon key"><i class="ti ti-copy"></i></button></div><p class="small muted" style="margin:4px 0 0">↑ anon key da usare come intestazione <b>apikey</b></p>` : ''}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap"><button class="btn sm" id="testW"><i class="ti ti-flask"></i>Simula un pagamento</button><button class="btn sm danger" id="rot"><i class="ti ti-key"></i>Rigenera chiave</button></div>
  </div>
  <div class="grid two section">
    <div class="card">
      <h2>Categorie <button class="link" id="addC">+ Aggiungi</button></h2>
      <div class="list">${['expense', 'income'].map((k) => `<div class="day-head">${k === 'expense' ? 'Uscite' : 'Entrate'}</div>` + catsTree(k).map((c) => `<button class="row" data-cat="${c.id}" style="padding:6px 4px 6px ${parentOf(c) ? 30 : 4}px"><div class="ico"><i class="ti ti-${c.icon}"></i></div><div class="t1"><span>${esc(c.name)}</span>${subsOf(c.id).length ? `<span class="small muted">${subsOf(c.id).length === 1 ? '1 sottocategoria' : subsOf(c.id).length + ' sottocategorie'}</span>` : ''}</div><i class="ti ti-chevron-right muted"></i></button>`).join('')).join('')}</div>
    </div>
    <div class="card">
      <h2>Regole esercenti</h2>
      <p class="small muted" style="margin:-6px 0 8px">Quando un pagamento Apple Pay contiene questo testo, prende la categoria indicata. Si creano anche dalla scheda del movimento.</p>
      <div class="list">${state.category_rules.map((r) => `<div class="row" style="cursor:default"><div class="ico"><i class="ti ti-${cat(r.category_id)?.icon || 'tag'}"></i></div><div><div class="t1"><span>"${esc(r.pattern)}"</span></div><div class="t2">→ ${esc(catPath(cat(r.category_id)) || '?')}</div></div><button class="icon-btn" data-delrule="${r.id}" aria-label="Elimina regola"><i class="ti ti-trash"></i></button></div>`).join('') || '<div class="empty">Nessuna regola</div>'}</div>
      <h2 style="margin-top:20px">Dati</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn sm" id="csv"><i class="ti ti-download"></i>Esporta CSV</button><button class="btn sm danger" id="out"><i class="ti ti-logout"></i>${api.kind === 'demo' ? 'Esci dalla demo' : 'Esci'}</button></div>
      <p class="small muted" style="margin:12px 0 0">Versione app ${APP_VERSION}</p>
    </div>
  </div>`;
  $('#saveS').onclick = () => safely(async () => { state.settings = await api.updateSettings({ savings_pct: parseNum($('#sp').value), savings_start: parseNum($('#ss').value), start_month: $('#sm').value || todayKey() }); toast('Salvato'); render(); });
  $('#saveCC').onclick = () => safely(async () => {
    state.settings = await api.updateSettings({ cc_name: $('#ccn').value.trim() || null, cc_limit: parseNum($('#ccl').value), cc_debit_day: Math.min(31, Math.max(1, parseInt($('#ccd').value) || 15)) });
    toast('Salvato'); render();
  });
  $('#addR').onclick = () => recurringSheet();
  $$('[data-rec]', view).forEach((b) => b.onclick = () => recurringSheet(state.recurring.find((r) => r.id === b.dataset.rec)));
  $('#addC').onclick = () => categorySheet();
  $$('[data-cat]', view).forEach((b) => b.onclick = () => categorySheet(cat(b.dataset.cat)));
  $$('[data-delrule]', view).forEach((b) => b.onclick = () => safely(async () => { await api.remove('category_rules', b.dataset.delrule); state.category_rules = state.category_rules.filter((r) => r.id !== b.dataset.delrule); render(); }));
  $$('[data-copy]', view).forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText($('#' + b.dataset.copy).textContent); toast('Copiato'); } catch { toast('Copia non riuscita'); } });
  $('#rot').onclick = () => { if (confirm('La vecchia chiave smetterà di funzionare: dovrai aggiornarla nel comando rapido. Continuare?')) safely(async () => { state.settings.ingest_token = await api.rotateToken(); render(); toast('Nuova chiave creata'); }); };
  $('#testW').onclick = () => safely(async () => {
    if (api.kind === 'demo') {
      const rule = state.category_rules[0];
      const row = await api.insert('transactions', { date: new Date().toISOString(), amount: 12.4, kind: 'expense', category_id: null, description: 'Test Apple Pay', card: 'Visa', source: 'wallet', needs_review: true });
      state.transactions.unshift(row);
    } else {
      const res = await fetch(endpoint, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: s.ingest_token, p_amount: '€ 1,00', p_merchant: 'Test Apple Pay', p_card: 'Test' }) });
      if (!res.ok) throw new Error('Errore ' + res.status + ': ' + (await res.text()));
      Object.assign(state, await api.loadAll());
    }
    toast('Pagamento di prova registrato: lo trovi tra i movimenti');
  });
  $('#csv').onclick = exportCsv;
  $('#out').onclick = async () => { await api.signOut(); location.hash = ''; location.reload(); };
}

function exportCsv() {
  const rows = [['data', 'tipo', 'importo', 'categoria', 'descrizione', 'carta', 'origine']];
  for (const t of [...state.transactions].sort((a, b) => new Date(a.date) - new Date(b.date)))
    rows.push([isoDate(t.date), t.kind === 'income' ? 'entrata' : 'uscita', String(t.amount).replace('.', ','), catPath(cat(t.category_id)), t.description || '', t.card || '', t.source]);
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `soldi-${isoDate(new Date())}.csv`; a.click();
}

/* =========================================================
   Schede (modali)
   ========================================================= */
function sheet(html, onMount) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  document.body.appendChild(wrap);
  $$('[data-close]', wrap).forEach((b) => b.onclick = close);
  onMount(wrap, close);
}
const closeBtn = '<button class="icon-btn" data-close aria-label="Chiudi"><i class="ti ti-x"></i></button>';

function txSheet(t) {
  const edit = !!t;
  let kind = t?.kind || 'expense';
  let catId = t?.category_id || null;
  const creditValue = t?.card && isCreditName(t.card) ? t.card : (state.settings.cc_name || '').trim();
  const payOpts = [['', 'Conto']];
  if (ccOn()) payOpts.push([creditValue, 'Carta di credito']);
  if (t?.card && !isCreditName(t.card)) payOpts.push([t.card, t.card]);
  const payNow = t?.card || '';
  const catGrid = () => catsTree(kind).map((c) => `<button type="button" data-c="${c.id}" class="${c.id === catId ? 'on' : ''}${parentOf(c) ? ' sub' : ''}"><i class="ti ti-${c.icon}"></i>${esc(c.name)}${parentOf(c) ? `<small>${esc(parentOf(c).name)}</small>` : ''}</button>`).join('');
  sheet(`<form id="tf">
    <h3>${edit ? 'Modifica movimento' : 'Nuovo movimento'} ${closeBtn}</h3>
    <div class="seg" style="margin-bottom:12px"><button type="button" data-k="expense">Uscita</button><button type="button" data-k="income">Entrata</button></div>
    <input type="text" class="amount-input num" id="amt" inputmode="decimal" placeholder="0,00" value="${t ? String(t.amount).replace('.', ',') : ''}" aria-label="Importo">
    <div style="height:12px"></div>
    <div class="cat-grid" id="cg"></div>
    <label class="field"><span>Descrizione</span><input type="text" id="desc" value="${esc(t?.description || '')}" placeholder="Esselunga, stipendio, bolletta luce…"></label>
    <div class="row2"><label class="field"><span>Data</span><input type="date" id="dt" value="${isoDate(t?.date || new Date())}"></label>
    <label class="field" id="payWrap"><span>Pagato con</span><select id="pay">${payOpts.map(([v, l]) => `<option value="${esc(v)}" ${v === payNow ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
    <label class="check ${t?.description && t?.source === 'wallet' ? '' : 'hidden'}" id="rememberWrap"><input type="checkbox" id="remember" ${t?.needs_review ? 'checked' : ''}> Usa sempre questa categoria per "${esc(t?.description || '')}"</label>
    <div class="err" id="err"></div>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div>
  </form>`, (w, close) => {
    const drawKind = () => { $$('[data-k]', w).forEach((b) => b.classList.toggle('on', b.dataset.k === kind)); $('#payWrap', w).classList.toggle('hidden', kind === 'income'); $('#cg', w).innerHTML = catGrid(); $$('[data-c]', w).forEach((b) => b.onclick = () => { catId = b.dataset.c; $('#cg', w).innerHTML = catGrid(); drawKind(); }); };
    $$('[data-k]', w).forEach((b) => b.onclick = () => { if (kind !== b.dataset.k) { kind = b.dataset.k; catId = null; drawKind(); } });
    drawKind();
    if (!edit) setTimeout(() => $('#amt', w).focus(), 50);
    $('#tf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const amount = parseNum($('#amt', w).value);
      if (!(amount > 0)) { $('#err', w).textContent = 'Inserisci un importo maggiore di zero.'; return; }
      if (!catId) { $('#err', w).textContent = 'Scegli una categoria.'; return; }
      const d = $('#dt', w).value;
      const keepTime = t && isoDate(t.date) === d;
      const row = { amount, kind, category_id: catId, description: $('#desc', w).value.trim() || null, card: kind === 'income' ? (t?.card || null) : ($('#pay', w).value || null), date: keepTime ? t.date : fromDateInput(d), needs_review: false };
      if (edit) { Object.assign(t, await api.update('transactions', t.id, row)); }
      else state.transactions.unshift(await api.insert('transactions', { ...row, source: 'manual' }));
      if (edit && $('#remember', w).checked && t.description) {
        const pattern = t.description.toLowerCase().trim();
        const ex = state.category_rules.find((r) => r.pattern === pattern);
        if (ex) Object.assign(ex, await api.update('category_rules', ex.id, { category_id: catId }));
        else state.category_rules.push(await api.insert('category_rules', { pattern, category_id: catId }));
      }
      state.month = monthKey(row.date);
      close(); render(); toast(edit ? 'Movimento aggiornato' : 'Movimento aggiunto');
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm('Eliminare questo movimento?')) safely(async () => { await api.remove('transactions', t.id); state.transactions = state.transactions.filter((x) => x.id !== t.id); close(); render(); }); };
  });
}

function recurringSheet(r) {
  const edit = !!r; let kind = r?.kind || 'expense';
  const opts = () => catsTree(kind).map((c) => `<option value="${c.id}" ${c.id === r?.category_id ? 'selected' : ''}>${esc(subLabel(c))}</option>`).join('');
  sheet(`<form id="rf"><h3>${edit ? 'Modifica ricorrente' : 'Nuova ricorrente'} ${closeBtn}</h3>
    <div class="seg" style="margin-bottom:12px"><button type="button" data-k="expense">Uscita</button><button type="button" data-k="income">Entrata</button></div>
    <label class="field"><span>Nome</span><input type="text" id="n" value="${esc(r?.name || '')}" placeholder="Affitto, Netflix, Stipendio…" required></label>
    <div class="row2"><label class="field"><span>Importo</span><input type="text" inputmode="decimal" id="a" value="${r ? String(r.amount).replace('.', ',') : ''}" required></label>
    <label class="field"><span>Giorno del mese</span><input type="number" id="d" min="1" max="31" value="${r?.day_of_month || 1}"></label></div>
    <label class="field"><span>Categoria</span><select id="c"></select></label>
    <label class="check"><input type="checkbox" id="act" ${r?.active === false ? '' : 'checked'}> Attiva</label>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    const draw = () => { $$('[data-k]', w).forEach((b) => b.classList.toggle('on', b.dataset.k === kind)); $('#c', w).innerHTML = opts(); };
    $$('[data-k]', w).forEach((b) => b.onclick = () => { kind = b.dataset.k; draw(); }); draw();
    $('#rf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const row = { name: $('#n', w).value.trim(), amount: parseNum($('#a', w).value), kind, category_id: $('#c', w).value || null, day_of_month: Math.min(31, Math.max(1, parseInt($('#d', w).value) || 1)), active: $('#act', w).checked };
      if (edit) Object.assign(r, await api.update('recurring', r.id, row)); else state.recurring.push(await api.insert('recurring', row));
      await applyRecurring(); close(); render(); toast('Salvato');
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm('Eliminare questa voce ricorrente? I movimenti già registrati restano.')) safely(async () => { await api.remove('recurring', r.id); state.recurring = state.recurring.filter((x) => x.id !== r.id); close(); render(); }); };
  });
}

function holdingSheet(h) {
  const edit = !!h; let kind = h?.kind || 'stock';
  sheet(`<form id="hf"><h3>${edit ? 'Modifica posizione' : 'Nuova posizione'} ${closeBtn}</h3>
    <div class="seg" style="margin-bottom:12px"><button type="button" data-k="stock">Azione</button><button type="button" data-k="etf">ETF</button><button type="button" data-k="crypto">Crypto</button></div>
    <label class="field"><span>Nome</span><input type="text" id="n" value="${esc(h?.name || '')}" placeholder="Apple, VWCE, Bitcoin…" required></label>
    <label class="field"><span>Simbolo Yahoo Finance</span><input type="text" id="s" value="${esc(h?.symbol || '')}" placeholder="AAPL · VWCE.DE · ENI.MI · BTC-EUR" autocapitalize="characters" autocorrect="off"></label>
    <p class="small muted" style="margin:-6px 0 12px" id="hint"></p>
    <div class="row2"><label class="field"><span>Quantità</span><input type="text" inputmode="decimal" id="q" value="${h ? String(h.quantity).replace('.', ',') : ''}" required></label>
    <label class="field"><span>Prezzo medio di carico (€)</span><input type="text" inputmode="decimal" id="c" value="${h ? String(h.avg_cost).replace('.', ',') : ''}" required></label></div>
    <label class="field"><span>Prezzo attuale (€) · si aggiorna da solo se c'è il simbolo</span><input type="text" inputmode="decimal" id="p" value="${h?.last_price != null ? String(round2(h.last_price)).replace('.', ',') : ''}" placeholder="Opzionale"></label>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    const hints = { stock: 'Borsa italiana: aggiungi .MI (ENI.MI). USA: solo il ticker (AAPL).', etf: 'Xetra: .DE (VWCE.DE) · Milano: .MI (SWDA.MI).', crypto: 'Usa la coppia in euro: BTC-EUR, ETH-EUR, SOL-EUR.' };
    const draw = () => { $$('[data-k]', w).forEach((b) => b.classList.toggle('on', b.dataset.k === kind)); $('#hint', w).textContent = hints[kind]; };
    $$('[data-k]', w).forEach((b) => b.onclick = () => { kind = b.dataset.k; draw(); }); draw();
    $('#hf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const p = $('#p', w).value.trim();
      const row = { name: $('#n', w).value.trim(), symbol: $('#s', w).value.trim().toUpperCase() || null, kind, quantity: parseNum($('#q', w).value), avg_cost: parseNum($('#c', w).value) };
      if (p) { row.last_price = parseNum(p); row.price_updated_at = new Date().toISOString(); }
      let saved;
      if (edit) saved = Object.assign(h, await api.update('holdings', h.id, row)); else { saved = await api.insert('holdings', row); state.holdings.push(saved); }
      close(); render();
      if (saved.symbol && !p) { saved.price_updated_at = null; refreshPrices(true); }
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm('Eliminare questa posizione?')) safely(async () => { await api.remove('holdings', h.id); state.holdings = state.holdings.filter((x) => x.id !== h.id); close(); render(); }); };
  });
}

function saAccountSheet(a) {
  const edit = !!a;
  sheet(`<form id="saf"><h3>${edit ? 'Modifica conto' : 'Nuovo conto risparmio'} ${closeBtn}</h3>
    <label class="field"><span>Nome</span><input type="text" id="n" value="${esc(a?.name || '')}" placeholder="Trade Republic, Salvadanaio…" required></label>
    <div class="row2"><label class="field"><span>Tasso annuo lordo (%)</span><input type="text" inputmode="decimal" id="r" value="${a ? String(a.rate).replace('.', ',') : ''}" placeholder="2,5"></label>
    ${edit ? '' : '<label class="field"><span>Saldo di oggi (€)</span><input type="text" inputmode="decimal" id="b" placeholder="0,00"></label>'}</div>
    ${edit ? '' : '<p class="small muted" style="margin:0 0 12px">Il saldo di oggi si aggiunge al fondo risparmi. Se invece stai spostando ora i soldi dal conto corrente, lascialo vuoto e usa Versa.</p>'}
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    $('#saf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const row = { name: $('#n', w).value.trim(), rate: parseNum($('#r', w).value) };
      if (!row.name) return toast('Scrivi un nome per il conto');
      if (edit) Object.assign(a, await api.update('savings_accounts', a.id, row));
      else {
        const acc = await api.insert('savings_accounts', { ...row, sort: state.savings_accounts.length + 1 });
        state.savings_accounts.push(acc);
        const b = parseNum($('#b', w).value);
        if (b) state.savings_moves.push(await api.insert('savings_moves', { account_id: acc.id, amount: b, kind: 'adjust', note: 'Saldo iniziale', date: new Date().toISOString() }));
      }
      close(); render();
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm(`Eliminare "${a.name}" con il suo storico? Le entrate degli interessi restano tra i movimenti.`)) safely(async () => {
      await api.remove('savings_accounts', a.id);
      state.savings_accounts = state.savings_accounts.filter((x) => x.id !== a.id);
      state.savings_moves = state.savings_moves.filter((x) => x.account_id !== a.id);
      close(); render();
    }); };
  });
}

function saMoveSheet(a, kind, mv) {
  const edit = !!mv; kind = mv?.kind || kind;
  const titles = { deposit: 'Versamento', withdraw: 'Prelievo', interest: 'Interessi ricevuti', adjust: 'Saldo' };
  const hints = {
    deposit: 'Soldi spostati dal conto corrente: non è una spesa.',
    withdraw: "Soldi riportati sul conto corrente: non è un'entrata.",
    interest: 'Vengono aggiunti anche alle entrate del mese, in Altre entrate.',
    adjust: "Soldi che l'app non conosceva: la cifra conta anche nel fondo risparmi.",
  };
  const shown = mv ? String(kind === 'adjust' ? mv.amount : Math.abs(mv.amount)).replace('.', ',') : '';
  sheet(`<form id="smf"><h3>${titles[kind]} · ${esc(a.name)} ${closeBtn}</h3>
    <input type="text" class="amount-input num" id="amt" inputmode="decimal" placeholder="0,00" value="${shown}" aria-label="Importo">
    <p class="small muted" style="margin:8px 0 12px;text-align:center">${hints[kind]}</p>
    <div class="row2"><label class="field"><span>Data</span><input type="date" id="dt" value="${isoDate(mv?.date || new Date())}"></label>
    <label class="field"><span>Nota</span><input type="text" id="nt" value="${esc(mv?.note || '')}" placeholder="Opzionale"></label></div>
    <div class="err" id="err"></div>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    if (!edit) setTimeout(() => $('#amt', w).focus(), 50);
    $('#smf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const v = parseNum($('#amt', w).value);
      if (kind !== 'adjust' && !(v > 0)) { $('#err', w).textContent = 'Inserisci un importo maggiore di zero.'; return; }
      const d = $('#dt', w).value, keep = mv && isoDate(mv.date) === d;
      const row = { account_id: a.id, kind, note: $('#nt', w).value.trim() || null, date: keep ? mv.date : fromDateInput(d),
        amount: kind === 'withdraw' ? -Math.abs(v) : kind === 'adjust' ? v : Math.abs(v) };
      if (kind === 'interest') {
        const catId = state.categories.find((c) => c.kind === 'income' && c.name === 'Altre entrate')?.id || null;
        const txRow = { amount: Math.abs(v), kind: 'income', category_id: catId, description: `Interessi ${a.name}`, date: row.date, needs_review: false };
        const linked = mv?.transaction_id && state.transactions.find((t) => t.id === mv.transaction_id);
        if (linked) Object.assign(linked, await api.update('transactions', linked.id, txRow));
        else { const t = await api.insert('transactions', { ...txRow, source: 'manual' }); state.transactions.unshift(t); row.transaction_id = t.id; }
      }
      if (edit) Object.assign(mv, await api.update('savings_moves', mv.id, row)); else state.savings_moves.push(await api.insert('savings_moves', row));
      close(); render(); toast('Salvato');
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm('Eliminare questo movimento?')) safely(async () => {
      if (mv.transaction_id) { await api.remove('transactions', mv.transaction_id); state.transactions = state.transactions.filter((t) => t.id !== mv.transaction_id); }
      await api.remove('savings_moves', mv.id); state.savings_moves = state.savings_moves.filter((x) => x.id !== mv.id);
      close(); render();
    }); };
  });
}

function goalSheet(g) {
  const edit = !!g;
  sheet(`<form id="gf"><h3>${edit ? 'Modifica obiettivo' : 'Nuovo obiettivo'} ${closeBtn}</h3>
    <label class="field"><span>Nome</span><input type="text" id="n" value="${esc(g?.name || '')}" placeholder="Fondo emergenza, viaggio, auto…" required></label>
    <div class="row2"><label class="field"><span>Obiettivo (€)</span><input type="text" inputmode="decimal" id="t" value="${g ? String(g.target).replace('.', ',') : ''}" required></label>
    <label class="field"><span>Priorità (1 = prima)</span><input type="number" id="o" min="1" value="${g?.sort || state.goals.length + 1}"></label></div>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    $('#gf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const row = { name: $('#n', w).value.trim(), target: parseNum($('#t', w).value), sort: parseInt($('#o', w).value) || 1 };
      if (!(row.target > 0)) return toast('Inserisci un importo valido');
      if (edit) Object.assign(g, await api.update('goals', g.id, row)); else state.goals.push(await api.insert('goals', row));
      close(); render();
    }); };
    if (edit) $('#del', w).onclick = () => safely(async () => { await api.remove('goals', g.id); state.goals = state.goals.filter((x) => x.id !== g.id); close(); render(); });
  });
}

const ICONS = ['home', 'shopping-cart', 'bolt', 'repeat', 'car', 'tools-kitchen-2', 'user', 'heart', 'dots', 'briefcase', 'arrows-exchange', 'plus', 'coffee', 'gift', 'plane', 'school', 'paw', 'device-gamepad-2', 'shirt', 'gas-station', 'phone', 'wifi', 'building-bank', 'beer', 'baby-carriage', 'tool', 'receipt-tax', 'pill', 'ticket', 'book', 'key', 'sofa', 'armchair', 'tools'];
function categorySheet(c) {
  const edit = !!c; let kind = c?.kind || 'expense'; let icon = c?.icon || 'tag'; let parent = c?.parent_id || '';
  const hasSubs = edit && subsOf(c.id).length > 0;
  sheet(`<form id="cf"><h3>${edit ? 'Modifica categoria' : 'Nuova categoria'} ${closeBtn}</h3>
    <div class="seg" style="margin-bottom:12px"><button type="button" data-k="expense">Uscita</button><button type="button" data-k="income">Entrata</button></div>
    <label class="field"><span>Nome</span><input type="text" id="n" value="${esc(c?.name || '')}" required></label>
    <label class="field"><span>Dentro a</span><select id="par" ${hasSubs ? 'disabled' : ''}></select></label>
    ${hasSubs ? `<p class="small muted" style="margin:-4px 0 12px">Contiene ${subsOf(c.id).map((x) => esc(x.name)).join(', ')}: resta una categoria principale.</p>` : ''}
    <div class="cat-grid" id="ig" style="grid-template-columns:repeat(6,1fr)"></div>
    <div class="actions">${edit ? '<button type="button" class="btn danger" id="del"><i class="ti ti-trash"></i></button>' : ''}<button class="btn primary" type="submit">Salva</button></div></form>`, (w, close) => {
    const draw = () => {
      $$('[data-k]', w).forEach((b) => b.classList.toggle('on', b.dataset.k === kind));
      const tops = catsOf(kind).filter((p) => !parentOf(p) && p.id !== c?.id);
      if (!tops.some((p) => p.id === parent)) parent = '';
      $('#par', w).innerHTML = `<option value="">Nessuna: è una categoria principale</option>` + tops.map((p) => `<option value="${p.id}" ${p.id === parent ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
      $('#ig', w).innerHTML = ICONS.map((i) => `<button type="button" data-i="${i}" class="${i === icon ? 'on' : ''}" aria-label="${i}"><i class="ti ti-${i}"></i></button>`).join('');
      $$('[data-i]', w).forEach((b) => b.onclick = () => { icon = b.dataset.i; draw(); });
    };
    $$('[data-k]', w).forEach((b) => b.onclick = () => { kind = b.dataset.k; draw(); }); draw();
    $('#par', w).onchange = (e) => { parent = e.target.value; };
    $('#cf', w).onsubmit = (e) => { e.preventDefault(); safely(async () => {
      const row = { name: $('#n', w).value.trim(), kind, icon, parent_id: hasSubs ? null : (parent || null) };
      if (edit) Object.assign(c, await api.update('categories', c.id, row)); else state.categories.push(await api.insert('categories', { ...row, sort: 99 }));
      close(); render();
    }); };
    if (edit) $('#del', w).onclick = () => { if (confirm(`Eliminare la categoria? I movimenti resteranno "da classificare".${hasSubs ? ' Le sue sottocategorie diventeranno categorie principali.' : ''}`)) safely(async () => {
      await api.remove('categories', c.id); state.categories = state.categories.filter((x) => x.id !== c.id);
      state.categories.forEach((x) => { if (x.parent_id === c.id) x.parent_id = null; });
      state.transactions.forEach((t) => { if (t.category_id === c.id) t.category_id = null; });
      state.category_rules = state.category_rules.filter((r) => r.category_id !== c.id);
      close(); render(); }); };
  });
}

boot();
