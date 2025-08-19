require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// 1) Servir les fichiers statiques du dossier (index.html, etc.)
app.use(express.static(path.join(__dirname))); // => http://localhost:8787/ charge index.html

// 2) Endpoint santé (ne gêne pas la page d'accueil)
app.get('/health', (_req, res) => res.send('✅ Socratic chatbot server running'));

// 3) Endpoint de chat en streaming (SSE)
app.post('/chat', async (req, res) => {
  const { message = '', lang = 'fr' } = req.body || {};

  // En-têtes SSE
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive'
  });

  try {
    const system = lang === 'fr'
      ? 'Tu es un tuteur socratique. Tu aides l’étudiant·e à clarifier son sujet en posant uniquement des questions, sans jamais donner la réponse de fond.'
      : 'You are a Socratic tutor. Help the student clarify their topic by asking questions only, never giving the final answer.';

    const r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.4,
        stream: true,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: message }
        ]
      })
    });

    if (!r.ok || !r.body) {
      const txt = await r.text().catch(()=>'');
      throw new Error(`OpenAI API error: ${r.status} ${r.statusText} ${txt}`);
    }

    // Relais du flux OpenAI -> navigateur
    const reader = r.body.getReader();
    const decoder = new TextDecoder('utf-8');
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      for (const line of chunk.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          res.write('event: done\ndata: {}\n\n');
          res.end();
          return;
        }
        try {
          const json = JSON.parse(payload);
          const delta = json.choices?.[0]?.delta?.content;
          if (delta) res.write(`event: token\ndata: ${JSON.stringify({ text: delta })}\n\n`);
        } catch { /* keep-alive */ }
      }
    }

    res.write('event: done\ndata: {}\n\n');
    res.end();
  } catch (err) {
    res.write(`event: error\ndata: ${JSON.stringify({ error: String(err) })}\n\n`);
    res.end();
  }
});

const port = process.env.PORT || 8787;
app.listen(port, () => console.log(`🚀 Server listening on :${port}`));
