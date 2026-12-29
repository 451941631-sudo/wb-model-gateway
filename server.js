import http from 'node:http';

const PORT = Number(process.env.PORT || 3000);
const ACCESS_KEY = process.env.ACCESS_KEY || '';
const OPENAI_KEY = process.env.OPENAI_API_KEY || '';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const u = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && u.pathname === '/healthz') { res.writeHead(200, {'Content-Type':'text/plain'}); res.end('ok'); return; }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  let payload;
  try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { return sendJson(res, 400, { error: { message: 'Invalid JSON body' } }); }

  // Also allow direct health/test GET with ?test=1
  const model = String(payload.model || '');
  const isGemini = model.toLowerCase().startsWith('gemini');
  if (u.pathname.startsWith('/openai/')) { /* explicit path hint */ }
  const explicitOpenAI = u.pathname.startsWith('/openai/');
  const explicitGoogle = u.pathname.startsWith('/google/');
  const useGemini = explicitGoogle || (!explicitOpenAI && isGemini);

  let wireModel = model;
  if (wireModel === 'gemini-4-helium') wireModel = 'gemini-helium';
  payload.model = wireModel;

  const upstream = useGemini
    ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
    : 'https://api.openai.com/v1/chat/completions';
  const key = useGemini ? GEMINI_KEY : OPENAI_KEY;
  if (!key) return sendJson(res, 500, { error: { message: 'Upstream API key not configured' } });

  try {
    const r = await fetch(upstream, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key, 'Accept': payload.stream ? 'text/event-stream' : 'application/json' },
      body: JSON.stringify(payload)
    });
    const ct = r.headers.get('content-type') || 'application/json';
    res.writeHead(r.status, {
      'Content-Type': ct,
      'Cache-Control': 'no-cache',
      'Access-Control-Allow-Origin': '*'
    });
    if (r.body) {
      const { Readable } = await import('node:stream');
      Readable.fromWeb(r.body).pipe(res);
    } else {
      res.end();
    }
  } catch (e) {
    sendJson(res, 502, { error: { message: 'Gateway upstream error: ' + e.message } });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log('listening on ' + PORT));
