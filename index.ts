// Supabase Edge Function "quotes"
// Riceve { symbols: ["AAPL", "VWCE.DE", "BTC-EUR"] } e restituisce i prezzi in EUR
// presi da Yahoo Finance (nessuna chiave API necessaria).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function yahoo(symbol: string): Promise<{ price: number; currency: string } | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) return null;
  const json = await res.json();
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== "number") return null;
  let price = meta.regularMarketPrice as number;
  let currency = String(meta.currency || "EUR");
  if (currency === "GBp" || currency === "GBX") { price = price / 100; currency = "GBP"; }
  return { price, currency: currency.toUpperCase() };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { symbols } = await req.json();
    const list: string[] = Array.from(new Set((symbols || []).map((s: string) => String(s).trim()).filter(Boolean))).slice(0, 50);
    const raw = await Promise.all(list.map(async (s) => [s, await yahoo(s)] as const));

    const fx: Record<string, number> = { EUR: 1 };
    const needed = new Set(raw.map(([, q]) => q?.currency).filter((c): c is string => !!c && c !== "EUR"));
    await Promise.all([...needed].map(async (cur) => {
      const q = await yahoo(`${cur}EUR=X`);
      if (q) fx[cur] = q.price;
    }));

    const prices: Record<string, { price: number; currency: string; price_eur: number | null }> = {};
    for (const [s, q] of raw) {
      if (!q) continue;
      const rate = fx[q.currency];
      prices[s] = { price: q.price, currency: q.currency, price_eur: rate ? q.price * rate : null };
    }
    return new Response(JSON.stringify({ prices }), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 400, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
