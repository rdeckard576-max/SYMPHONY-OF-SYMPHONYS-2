import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const ALLOWED_VOICES = new Set([
  'Kore',
  'Zephyr',
  'Puck',
  'Charon',
  'Fenrir',
  'Aoede',
  'Leda',
  'Orus',
  'Sulafat',
  'Gacrux',
  'Umbriel',
  'Despina',
  'Vindemiatrix',
  'Enceladus',
  'Algieba',
]);

const ALLOWED_ASPECT_RATIOS = new Set(['1:1', '3:4', '4:3', '9:16', '16:9']);

let cachedAiClient: GoogleGenAI | null = null;
let cachedTtsClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return cachedAiClient;
}

function getTtsAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedTtsClient) {
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
  }
  return cachedTtsClient;
}

function wrapPcmAsWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function normalizeAudioDataUrl(base64Data: string, rawMimeType?: string): string {
  const mime = (rawMimeType || 'audio/wav').trim();
  const rawBuffer = Buffer.from(base64Data, 'base64');
  const hasRiffHeader =
    rawBuffer.length >= 12 &&
    rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuffer.subarray(8, 12).toString('ascii') === 'WAVE';

  if (hasRiffHeader) {
    return `data:audio/wav;base64,${base64Data}`;
  }

  if (/pcm|l16/i.test(mime)) {
    const rateMatch = mime.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    const wavBuffer = wrapPcmAsWav(rawBuffer, sampleRate, 1, 16);
    return `data:audio/wav;base64,${wavBuffer.toString('base64')}`;
  }

  return `data:${mime || 'audio/wav'};base64,${base64Data}`;
}

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);

  app.use(express.json({ limit: '4mb' }));

  app.use((_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.post('/api/tts', async (req: Request, res: Response) => {
    try {
      const ttsAi = getTtsAiClient();
      if (!ttsAi) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      if (!rawText) {
        res.status(400).json({ error: 'Text is required for AI speech synthesis.' });
        return;
      }

      const cleanText = rawText.slice(0, 5000);
      const requestedVoice = typeof body.voiceName === 'string'
        ? body.voiceName.replace(/^persona:/i, '').trim()
        : '';
      const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

      const styleRaw =
        typeof body.stylePrompt === 'string'
          ? body.stylePrompt.trim()
          : typeof body.style === 'string'
          ? body.style.trim()
          : '';
      const languageRaw = typeof body.language === 'string' ? body.language.trim() : '';
      const styleParts: string[] = [];
      if (styleRaw) styleParts.push(styleRaw);
      if (languageRaw && !/^auto/i.test(languageRaw)) {
        styleParts.push(`Speak naturally in ${languageRaw}.`);
      }
      const combinedStyle = styleParts.join(' ').trim();

      const userPart: Record<string, unknown> = { text: cleanText };
      if (combinedStyle) {
        userPart.speechMetadata = { style: combinedStyle };
      }

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [userPart as { text: string }],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      const audioPart = parts.find((part) => Boolean(part.inlineData?.data));
      const base64Audio = audioPart?.inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: 'Gemini TTS returned no audio data.' });
        return;
      }

      const audioDataUrl = normalizeAudioDataUrl(base64Audio, audioPart?.inlineData?.mimeType);
      res.json({ audioDataUrl, voiceName });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate AI voice audio.';
      console.error('[/api/tts] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/universe-image', async (req: Request, res: Response) => {
    try {
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      const rawLabel = typeof body.label === 'string' ? body.label.trim() : '';
      const finalPrompt = rawPrompt || (rawLabel ? `Atmospheric wide scenic backdrop inspired by ${rawLabel}, no text` : '');

      if (!finalPrompt) {
        res.status(400).json({ error: 'Prompt is required for image generation.' });
        return;
      }

      const requestedRatio = typeof body.aspectRatio === 'string' ? body.aspectRatio.trim() : '16:9';
      const aspectRatio = ALLOWED_ASPECT_RATIOS.has(requestedRatio) ? requestedRatio : '16:9';

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: {
          parts: [{ text: finalPrompt }],
        },
        config: {
          imageConfig: {
            aspectRatio,
          },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      let imageDataUrl = '';
      for (const part of parts) {
        if (part.inlineData?.data) {
          const mimeType = part.inlineData.mimeType || 'image/png';
          imageDataUrl = `data:${mimeType};base64,${part.inlineData.data}`;
          break;
        }
      }

      if (!imageDataUrl) {
        res.status(502).json({ error: 'Gemini image model did not return an image.' });
        return;
      }

      res.json({ imageDataUrl });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate backdrop image.';
      console.error('[/api/universe-image] Error:', message);
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/download-html', (_req: Request, res: Response) => {
    const standaloneHtml = path.resolve(__dirname, 'fang-of-justice.html');
    const distHtml = path.resolve(__dirname, 'dist', 'index.html');
    const rootHtml = path.resolve(__dirname, 'index.html');
    const targetPath = fs.existsSync(standaloneHtml)
      ? standaloneHtml
      : fs.existsSync(distHtml)
      ? distHtml
      : rootHtml;
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'HTML entry file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fang-of-justice.html"');
    res.sendFile(targetPath);
  });

  app.get(['/fang-of-justice.html', '/symphony-no-9.html'], (_req: Request, res: Response) => {
    const standaloneHtml = path.resolve(__dirname, 'fang-of-justice.html');
    if (!fs.existsSync(standaloneHtml)) {
      res.status(404).json({ error: 'Standalone HTML bundle not built yet.' });
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.sendFile(standaloneHtml);
  });

  const ffmpegEsmDir = path.resolve(__dirname, 'node_modules/@ffmpeg/ffmpeg/dist/esm');
  const ffmpegCoreEsmDir = path.resolve(__dirname, 'node_modules/@ffmpeg/core/dist/esm');

  const ffmpegStaticOptions = {
    maxAge: '1d',
    setHeaders: (res: Response, filePath: string) => {
      if (filePath.endsWith('.wasm')) {
        res.setHeader('Content-Type', 'application/wasm');
      } else if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      }
    },
  };

  if (fs.existsSync(ffmpegEsmDir)) {
    app.use('/ffmpeg', express.static(ffmpegEsmDir, ffmpegStaticOptions));
  }
  if (fs.existsSync(ffmpegCoreEsmDir)) {
    app.use('/ffmpeg', express.static(ffmpegCoreEsmDir, ffmpegStaticOptions));
  }

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Fang of Justice server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
