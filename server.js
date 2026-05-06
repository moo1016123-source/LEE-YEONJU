const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const frontendDistPath = path.join(__dirname, 'dist');
const bodySizeLimit = process.env.BODY_SIZE_LIMIT || '10mb';
const allowedOrigins = new Set(
  [
    process.env.RENDER_EXTERNAL_URL,
    process.env.PUBLIC_URL,
    process.env.CORS_ORIGIN,
    'http://localhost:3000',
    'http://localhost:5000',
  ].filter(Boolean)
);

function corsOrigin(origin, callback) {
  if (!origin || allowedOrigins.size === 0) {
    callback(null, true);
    return;
  }

  try {
    const normalizedOrigin = new URL(origin).origin;
    const isAllowed = Array.from(allowedOrigins).some((allowed) => {
      try {
        return new URL(allowed).origin === normalizedOrigin;
      } catch {
        return allowed === origin;
      }
    });

    callback(null, isAllowed);
  } catch {
    callback(null, false);
  }
}

// Middleware
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: bodySizeLimit }));
app.use(express.urlencoded({ extended: true, limit: bodySizeLimit }));

app.use((error, req, res, next) => {
  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }

  return next(error);
});

app.use(express.static(frontendDistPath, { index: 'index.html', extensions: ['html'], redirect: false }));

// Health check endpoint (Useful for Render deployment)
app.get('/health', (req, res) => {
  res.status(200).send('OK');
});

app.post('/api/chat', async (req, res) => {
  try {
    const { messages, systemPrompt, apiKey } = req.body;

    if (!apiKey) {
      return res.status(400).json({ error: 'API key is required' });
    }

    const geminiMessages = (messages || []).map((msg) => ({
      role: msg.role === 'user' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    }));

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          contents: geminiMessages,
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          generationConfig: {
            temperature: 0.7,
            topK: 40,
            topP: 0.95,
            maxOutputTokens: 2048,
          },
          safetySettings: [
            {
              category: 'HARM_CATEGORY_HARASSMENT',
              threshold: 'BLOCK_MEDIUM_AND_ABOVE',
            },
            {
              category: 'HARM_CATEGORY_HATE_SPEECH',
              threshold: 'BLOCK_MEDIUM_AND_ABOVE',
            },
            {
              category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
              threshold: 'BLOCK_MEDIUM_AND_ABOVE',
            },
            {
              category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
              threshold: 'BLOCK_MEDIUM_AND_ABOVE',
            },
          ],
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('Gemini API error:', error);
      return res.status(500).json({ error: 'Failed to get response from AI' });
    }

    const data = await response.json();
    const aiResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || '응답을 생성할 수 없습니다.';

    return res.json({ response: aiResponse });
  } catch (error) {
    console.error('Chat API error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }

  const requestPath = decodeURIComponent(req.path);
  const routePath = requestPath === '/' ? 'index' : requestPath.replace(/^\//, '');
  const htmlFilePath = path.join(frontendDistPath, `${routePath}.html`);
  const indexFilePath = path.join(frontendDistPath, routePath, 'index.html');
  const fallback404Path = path.join(frontendDistPath, '404.html');

  if (fs.existsSync(htmlFilePath)) {
    return res.sendFile(htmlFilePath);
  }

  if (fs.existsSync(indexFilePath)) {
    return res.sendFile(indexFilePath);
  }

  if (fs.existsSync(fallback404Path)) {
    return res.status(404).sendFile(fallback404Path);
  }

  return res.status(404).send('Not found');
});

// Start the server
app.listen(PORT, HOST, () => {
  const publicUrl = process.env.RENDER_EXTERNAL_URL || `http://${HOST}:${PORT}`;
  console.log(`Server is running on ${HOST}:${PORT}`);
  console.log(`Public URL: ${publicUrl}`);
});
