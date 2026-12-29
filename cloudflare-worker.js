// ============================================================
// cloudflare-worker.js — Proxy CB-01 (compatibile col Worker esistente)
//
// Aggiornamenti rispetto alla versione precedente:
// - Aggiunta rotta POST /gemini/live-token (ephemeral token monouso
//   per Gemini Live API via v1beta/auth_tokens)
// - Mantenute identiche le rotte /groq/* e /gemini/* esistenti
// - CORS completo anche su eventuali errori 500
//
// Come distribuirlo:
// 1. Cloudflare Dashboard -> Workers & Pages -> cb01-proxy -> Edit code
// 2. Sostituisci il codice con questo file e clicca Deploy
// 3. In Settings -> Variables and Secrets devono esserci GEMINI_API_KEY
//    (e GROQ_API_KEY se usi Groq)
// ============================================================

const ALLOWED_ORIGIN = '*'; // In produzione consigliato: 'https://cruelben.github.io'

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  };
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(),
      'Content-Type': 'application/json',
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    // Gestione CORS (preflight)
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);

    // --- GESTIONE GEMINI LIVE TOKEN (Ephemeral Token) ---
    if (url.pathname === '/gemini/live-token' && request.method === 'POST') {
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        return jsonResponse({ error: { message: 'GEMINI_API_KEY non configurata' } }, 500);
      }

      try {
        const now = Date.now();
        const expireTime = new Date(now + 30 * 60 * 1000).toISOString();          // valido 30 min
        const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString(); // apribile entro 2 min

        const response = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            uses: 1,
            expireTime,
            newSessionExpireTime,
          }),
        });

        const newResponse = new Response(response.body, response);
        newResponse.headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
        if (!newResponse.headers.get('Content-Type')) {
          newResponse.headers.set('Content-Type', 'application/json');
        }
        return newResponse;
      } catch (err) {
        return jsonResponse({ error: { message: err.message || 'Errore creazione token Live' } }, 500);
      }
    }

    // --- GESTIONE GROQ ---
    if (url.pathname.startsWith('/groq/')) {
      const apiKey = env.GROQ_API_KEY;
      if (!apiKey) {
        return jsonResponse({ error: 'GROQ_API_KEY non configurata' }, 500);
      }

      const targetUrl = 'https://api.groq.com' + url.pathname.replace('/groq', '') + url.search;

      const newRequest = new Request(targetUrl, {
        method: request.method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      });

      const response = await fetch(newRequest);
      const newResponse = new Response(response.body, response);
      newResponse.headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
      return newResponse;
    }

    // --- GESTIONE GEMINI ---
    if (url.pathname.startsWith('/gemini/')) {
      const apiKey = env.GEMINI_API_KEY;
      if (!apiKey) {
        return jsonResponse({ error: 'GEMINI_API_KEY non configurata' }, 500);
      }

      const geminiPath = url.pathname.replace('/gemini', '');
      const sep = url.search ? '&' : '?';
      const targetUrl = `https://generativelanguage.googleapis.com${geminiPath}${url.search}${sep}key=${apiKey}`;

      const newRequest = new Request(targetUrl, {
        method: request.method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      });

      const response = await fetch(newRequest);
      const newResponse = new Response(response.body, response);
      newResponse.headers.set('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
      return newResponse;
    }

    return new Response('Proxy attivo. Usa /groq/..., /gemini/... o /gemini/live-token per le richieste.', {
      status: 200,
      headers: corsHeaders(),
    });
  },
};
