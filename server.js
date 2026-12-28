const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '256kb' }));

app.use((req, res, next) => {
  const blocked = ['/server.js', '/package.json', '/package-lock.json', '/metadata.json', '/.env', '/.env.example'];
  if (blocked.includes(req.path)) {
    return res.status(404).send('Not Found');
  }
  next();
});

let cachedAiClient = null;
let cachedApiKey = '';

async function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('Gemini API key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.');
    err.statusCode = 503;
    throw err;
  }

  if (!cachedAiClient || cachedApiKey !== apiKey) {
    const { GoogleGenAI } = await import('@google/genai');
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedApiKey = apiKey;
  }
  return cachedAiClient;
}

function getHttpStatusFromError(err) {
  const raw = Number(err?.statusCode || err?.status || err?.code);
  if (raw >= 400 && raw < 600) return raw;
  const msg = String(err?.message || '').toUpperCase();
  if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) return 400;
  if (msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('NOT_FOUND')) return 404;
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) return 429;
  return 500;
}

function formatGeminiErrorMessage(err, status) {
  const msg = String(err?.message || '');
  if (status === 503) return msg;
  if (status === 403 || msg.toUpperCase().includes('API_KEY_INVALID')) {
    return 'Gemini API authentication failed. Please check GEMINI_API_KEY in Settings > Secrets.';
  }
  if (status === 429 || msg.toUpperCase().includes('RESOURCE_EXHAUSTED')) {
    return 'AI rate limit reached right now. Please wait a moment and try again.';
  }
  return 'Failed to generate subtask breakdown from AI. Please try again.';
}

async function createBreakdownWithRetry(ai, params, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    try {
      return await ai.interactions.create(params);
    } catch (err) {
      const status = getHttpStatusFromError(err);
      const retryable = status === 429 || status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = 350 * Math.pow(2, attempt);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

app.post('/api/ai/breakdown', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = String(body.title || '').trim().slice(0, 300);
    const description = String(body.description || '').trim().slice(0, 4000);
    const category = String(body.category || 'General').trim().slice(0, 80);
    const existingSubtasks = Array.isArray(body.existingSubtasks)
      ? body.existingSubtasks.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 20)
      : [];

    if (!title && !description) {
      return res.status(400).json({ error: 'Task title or description is required.' });
    }

    const ai = await getGeminiClient();

    const promptLines = [
      `Task Title: ${title || '(Untitled task)'}`,
      `Category: ${category}`,
      description ? `Task Description:\n${description}` : 'Task Description: (None provided — infer concrete execution steps from the title)',
    ];
    if (existingSubtasks.length > 0) {
      promptLines.push(`Existing Subtasks (do NOT repeat these):\n- ${existingSubtasks.join('\n- ')}`);
    }

    const interaction = await createBreakdownWithRetry(ai, {
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'You are a pragmatic productivity and engineering planner inside TASKFLOW NEXUS. ' +
        'Decompose the user task into 3 to 8 granular, chronological, actionable subtasks. ' +
        'Each subtask title must be concise (under 90 characters), start with a clear action verb, ' +
        'cover meaningful distinct execution milestones, and avoid duplicating any existing subtasks. ' +
        'Also provide a realistic total estimated duration in minutes.',
      input: promptLines.join('\n\n'),
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            subtasks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: {
                    type: 'string',
                    description: 'Short verb-first actionable subtask title under 90 characters',
                  },
                },
                required: ['title'],
              },
            },
            suggestedEstimatedMinutes: {
              type: 'integer',
              description: 'Estimated total duration in minutes to complete the entire task',
            },
          },
          required: ['subtasks'],
        },
      },
    });

    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      return res.status(502).json({ error: 'AI returned an empty response. Please try again.' });
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return res.status(502).json({ error: 'AI returned malformed output. Please try again.' });
    }

    const seen = new Set(existingSubtasks.map((s) => s.toLowerCase()));
    const subtasks = [];
    for (const item of Array.isArray(parsed?.subtasks) ? parsed.subtasks : []) {
      const stepTitle = String(typeof item === 'string' ? item : item?.title || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
      if (!stepTitle) continue;
      const key = stepTitle.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      subtasks.push(stepTitle);
      if (subtasks.length >= 10) break;
    }

    const rawEst = Number(parsed?.suggestedEstimatedMinutes);
    const suggestedEstimatedMinutes =
      Number.isFinite(rawEst) && rawEst > 0 ? Math.min(2400, Math.round(rawEst)) : 0;

    return res.json({ subtasks, suggestedEstimatedMinutes });
  } catch (err) {
    const status = getHttpStatusFromError(err);
    return res.status(status).json({ error: formatGeminiErrorMessage(err, status) });
  }
});

app.use(
  '/vendor/lucide',
  express.static(path.join(__dirname, 'node_modules', 'lucide', 'dist', 'umd'))
);
app.use(
  '/vendor/chartjs',
  express.static(path.join(__dirname, 'node_modules', 'chart.js', 'dist'))
);

app.get('/manifest.webmanifest', (req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(__dirname, 'manifest.webmanifest'));
});

app.get('/sw.js', (req, res) => {
  res.type('application/javascript');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(__dirname, 'sw.js'));
});

app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`TASKFLOW NEXUS running at http://0.0.0.0:${PORT}`);
});

