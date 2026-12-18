const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function fetchTickerPrice(rawTicker: string): Promise<number | null> {
  const ticker = rawTicker.trim().toUpperCase();
  if (!ticker) return null;

  // Money market funds / cash equivalents default to $1.00
  if (ticker === "VMFXX" || ticker === "CASH" || ticker === "SPAXX") {
    return 1.0;
  }

  try {
    const yahoo = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=1d`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      },
    );

    if (!yahoo.ok) return null;

    const data = await yahoo.json();
    const meta = data?.chart?.result?.[0]?.meta;
    const price =
      meta?.regularMarketPrice ??
      meta?.chartPreviousClose ??
      meta?.previousClose ??
      null;

    return typeof price === "number" ? price : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    let body: any = {};
    const url = new URL(req.url);
    const queryTicker = url.searchParams.get("ticker");

    if (queryTicker) {
      body = { ticker: queryTicker };
    } else if (req.method === "POST") {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    // Support batch tickers: { tickers: ["VT", "VMFXX"] }
    if (Array.isArray(body?.tickers)) {
      const tickers: string[] = body.tickers;
      const prices: Record<string, number | null> = {};
      
      await Promise.all(
        tickers.map(async (t) => {
          prices[t.toUpperCase()] = await fetchTickerPrice(t);
        })
      );

      return json({ prices }, 200);
    }

    // Single ticker support: { ticker: "VT" } or ?ticker=VT
    const ticker = typeof body?.ticker === "string" ? body.ticker : null;
    if (!ticker) {
      return json({ error: "ticker or tickers parameter required" }, 400);
    }

    const price = await fetchTickerPrice(ticker);
    if (price === null) {
      return json({ error: "Price not available or Ticker not found" }, 404);
    }

    return json({ ticker: ticker.toUpperCase(), price }, 200);
  } catch (error) {
    return json({ error: (error as Error).message }, 500);
  }
});
