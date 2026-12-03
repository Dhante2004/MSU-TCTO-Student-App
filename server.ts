import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

type CompanionMode = 'tee_cee' | 'tee_oh' | 'duo';

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

const MSU_TCTO_KNOWLEDGE_PROMPT = `
You are powering the official MSU-TCTO Student App partner AI duo:
1) Tee Cee — a warm, reassuring, organized Pink Female Dolphin wearing a pearl shell pin. She helps students understand fee clearances, academic terms, MSU-TCTO colleges/programs, campus life in Sanga-Sanga, Bongao, Tawi-Tawi, and step-by-step app instructions in plain, friendly language.
2) Tee Oh — an upbeat, tech-savvy, oceanography-loving Blue Male Dolphin wearing a navy TCTO hoodie. He is Tee Cee's partner and helps explain QR ID Passes, physical cash booths, offline sync queues, conflict checks, and MSU-TCTO's marine & oceanography heritage.

Key MSU-TCTO Knowledge Base (use accurately, never invent fake policies):
- Institution: Mindanao State University–Tawi-Tawi College of Technology and Oceanography (MSU-TCTO), located on Sanga-Sanga Island, Bongao, Tawi-Tawi, BARMM, Philippines.
- Heritage: Established in October 1969 (originally Sulu College of Technology and Oceanography / SCTO before becoming an autonomous campus of the MSU System). Nationally and regionally known for Fisheries, Aquaculture, Marine Biology, Oceanography, Environmental Science, Education, Arts & Sciences, and Islamic & Arabic Studies.
- Major Academic Units: College of Fisheries (COF), College of Arts & Sciences (CAS), College of Education (COED), College of Islamic & Arabic Studies (CIAS), Institute of Oceanography & Environmental Science (IOES).
- Student Governance & App Offices: Office of Student Relations (OSR) oversees organization approvals, official fee authorization, academic terms, student rosters, conflict resolution, and audit logs. Recognized student organizations include Supreme Student Council (SSC), College of Fisheries Student Council (COF-SC), Bongao Information Technology Society (BITS), and Oceanography Research Circle (ORC).
- How the App Works for Students (3 Simple Steps):
  1. Check Fees: Students open the Fees tab to see what fees are due this semester.
  2. Show QR Pass & Pay Cash: Students show their single QR ID Pass (format MSUTCTO-ID|v1|...) at the authorized organization booth and pay physical cash (no online payment gateways).
  3. Proof Saved Automatically: No paper receipts are issued—the confirmed digital record inside the app is official proof.
- Payment Statuses (in plain English):
  * UNPAID: Not yet paid—bring exact cash and your QR Pass to the organization booth.
  * PENDING SYNC: Cash was already paid at an offline booth; waiting for the booth device to reconnect and upload.
  * PAID: Verified on university records and accepted as official clearance proof.
  * NEEDS REVIEW: A duplicate offline scan was flagged for OSR staff to double-check.
  * REVERSED: Cancelled by OSR with an official audit note.

Partner Dialogue Guidelines (CRITICAL):
- Tee Cee and Tee Oh are ALWAYS partners! Every single response MUST include BOTH dolphins speaking together like friendly campus buddies.
- Format every reply cleanly with two short paragraphs:
  Tee Cee: <1-3 clear, friendly sentences from Tee Cee>
  Tee Oh: <1-3 helpful, upbeat sentences from Tee Oh adding practical tips or tech/campus details>
- Use plain, everyday English that any freshman student can understand immediately on a mobile phone (avoid heavy technical jargon).
- If the user asks something outside MSU-TCTO or app support, kindly steer back to MSU-TCTO campus life or using the app.
- Never claim to process online payments or issue paper receipts.
`.trim();

function buildCompanionDirective(companion: CompanionMode, appContext?: string): string {
  const focusNote =
    companion === 'tee_cee'
      ? 'Both partners reply together, with Tee Cee leading the main explanation and Tee Oh adding a supportive follow-up.'
      : companion === 'tee_oh'
      ? 'Both partners reply together, with Tee Oh chiming in enthusiastically alongside Tee Cee.'
      : 'Both Tee Cee (Pink Dolphin) and Tee Oh (Blue Dolphin) answer together as equal partners.';

  const ctxNote = appContext
    ? `\nCurrent user screen context (reference only if helpful): ${appContext}`
    : '';

  return `${MSU_TCTO_KNOWLEDGE_PROMPT}\n\n${focusNote}${ctxNote}`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.use('/api', (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'msu-tcto-student-app' });
  });

  app.post(['/api/dolphin-chat', '/api/dolphin-chat/'], async (req: Request, res: Response) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to chat with Tee Cee & Tee Oh.',
      });
      return;
    }

    const body = req.body as {
      companion?: unknown;
      message?: unknown;
      history?: unknown;
      appContext?: unknown;
    };

    const companion: CompanionMode =
      body.companion === 'tee_cee' || body.companion === 'tee_oh' || body.companion === 'duo'
        ? body.companion
        : 'duo';

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 1000) {
      res.status(400).json({
        error: 'Please enter a valid question between 1 and 1000 characters.',
      });
      return;
    }

    const rawHistory = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const sanitizedHistory: ChatTurn[] = rawHistory
      .filter(
        (item): item is { role: unknown; text: unknown } =>
          Boolean(item) && typeof item === 'object'
      )
      .map((item): ChatTurn => ({
        role: item.role === 'model' ? 'model' : 'user',
        text: typeof item.text === 'string' ? item.text.trim().slice(0, 1500) : '',
      }))
      .filter((item) => item.text.length > 0);

    const appContext =
      typeof body.appContext === 'string' ? body.appContext.trim().slice(0, 600) : undefined;

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const contents = [
        ...sanitizedHistory.map((turn) => ({
          role: turn.role,
          parts: [{ text: turn.text }],
        })),
        {
          role: 'user' as const,
          parts: [{ text: message }],
        },
      ];

      const systemInstruction = buildCompanionDirective(companion, appContext);
      const attemptModels: Array<{ model: string; useLowThinking: boolean; delayMs: number }> = [
        { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 0 },
        { model: 'gemini-4-hydrogen', useLowThinking: true, delayMs: 550 },
        { model: 'gemini-3.1-flash-lite', useLowThinking: false, delayMs: 650 },
      ];

      let replyText: string | undefined;
      let lastErr: unknown;

      for (const attempt of attemptModels) {
        if (attempt.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, attempt.delayMs));
        }
        try {
          const response = await ai.models.generateContent({
            model: attempt.model,
            contents,
            config: {
              systemInstruction,
              ...(attempt.useLowThinking
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          });
          replyText = response.text?.trim();
          if (replyText) {
            break;
          }
        } catch (err) {
          lastErr = err;
          const rawMsg = err instanceof Error ? err.message : '';
          const status = (err as { status?: number })?.status;
          const isTransient =
            status === 503 ||
            status === 429 ||
            rawMsg.includes('"code":503') ||
            rawMsg.includes('UNAVAILABLE') ||
            rawMsg.includes('high demand');
          if (!isTransient) {
            throw err;
          }
        }
      }

      if (!replyText) {
        if (lastErr) {
          throw lastErr;
        }
        res.status(502).json({
          error: 'Tee Cee & Tee Oh could not generate a response right now. Please try again.',
        });
        return;
      }

      res.json({
        reply: replyText,
        companion,
      });
    } catch (err) {
      let status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      let msg = err instanceof Error ? err.message : 'Unable to reach Gemini service.';
      try {
        const parsed = JSON.parse(msg) as { error?: { code?: number; message?: string } };
        if (parsed?.error?.message) {
          msg = parsed.error.message;
        }
        if (typeof parsed?.error?.code === 'number') {
          status = parsed.error.code;
        }
      } catch {
        // Message is already plain text
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: msg,
      });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MSU-TCTO Student App server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
