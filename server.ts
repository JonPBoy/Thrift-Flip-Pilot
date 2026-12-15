import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

interface AuthedRequest extends Request {
  authUid?: string;
  authEmail?: string;
}

const PORT = 3000;
const ROOT_DIR = process.cwd();
const PRIVATE_OBJECTS_DIR = path.resolve(ROOT_DIR, 'data', 'private_objects');
fs.mkdirSync(PRIVATE_OBJECTS_DIR, { recursive: true });

// Load Firebase project ID from provisioned config
const firebaseConfigPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8'));
    firebaseProjectId = typeof raw.projectId === 'string' ? raw.projectId : '';
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
  }
}

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|RESOURCE_EXHAUSTED|quota|rate[- ]limit)\b/i.test(msg);
}

function formatGeminiErrorResponse(err: unknown, fallbackMessage: string): { status: number; error: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (isQuotaError(err)) {
    return {
      status: 429,
      error:
        'Gemini API quota or rate limit was reached. Wait a moment and retry, use Settings > Secrets to select a billing-enabled API key for higher limits, or continue with manual entry and comp links.',
    };
  }
  if (/\b(403|PERMISSION_DENIED|API_KEY_INVALID)\b/i.test(msg)) {
    return {
      status: 403,
      error: 'Gemini API key was rejected. Check your API key in Settings > Secrets, or continue manually.',
    };
  }
  return { status: 502, error: fallbackMessage };
}

async function generateWithFallback<T>(
  primaryCall: (model: string, isPrimary: boolean) => Promise<T>,
  primaryModel = 'gemini-4-hydrogen',
  fallbackModel = 'gemini-3.1-flash-lite',
): Promise<T> {
  try {
    return await primaryCall(primaryModel, true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient = /\b(500|502|503|504|UNAVAILABLE|ECONNRESET|ETIMEDOUT|fetch failed)\b/i.test(msg);
    if (isQuotaError(err)) {
      // Wait briefly to clear per-second burst windows, then try the lighter model's quota bucket
      await new Promise((resolve) => setTimeout(resolve, 1200));
      return await primaryCall(fallbackModel, false);
    }
    if (isTransient) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return await primaryCall(primaryModel, true);
    }
    throw err;
  }
}

function matchGroundedSourceUrl(
  compTitle: string,
  compSourceName: string,
  searchSources: Array<{ title: string; uri: string }>,
  usedUris: Set<string>,
): string {
  if (searchSources.length === 0) return '';
  const normSource = compSourceName.toLowerCase().replace(/^www\./, '').trim();
  const titleWords = compTitle
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  let bestUri = '';
  let bestScore = -1;

  for (const src of searchSources) {
    let score = 0;
    const srcTitleLower = src.title.toLowerCase();
    const srcUriLower = src.uri.toLowerCase();

    if (normSource && (srcUriLower.includes(normSource) || srcTitleLower.includes(normSource))) {
      score += 4;
    }
    for (const w of titleWords) {
      if (srcTitleLower.includes(w)) score += 2;
      else if (srcUriLower.includes(w)) score += 1;
    }
    if (!usedUris.has(src.uri)) {
      score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestUri = src.uri;
    }
  }

  if (bestUri && bestScore >= 2) {
    usedUris.add(bestUri);
    return bestUri;
  }

  const unused = searchSources.find((s) => !usedUris.has(s.uri));
  if (unused) {
    usedUris.add(unused.uri);
    return unused.uri;
  }
  return searchSources[0]?.uri ?? '';
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  if (!firebaseProjectId) {
    res.status(503).json({ error: 'Firebase project configuration is missing on the server.' });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing bearer token.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId,
    });

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid || !SAFE_ID_REGEX.test(uid)) {
      res.status(401).json({ error: 'Invalid user identifier in token.' });
      return;
    }

    if (payload.email_verified !== true) {
      res.status(403).json({ error: 'Verified email account is required.' });
      return;
    }

    req.authUid = uid;
    req.authEmail = typeof payload.email === 'string' ? payload.email : undefined;
    next();
  } catch (err) {
    console.warn('Firebase token verification failed:', err instanceof Error ? err.message : String(err));
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

const ALLOWED_IMAGE_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max per photo
    files: 1,
  },
});

function getUserPhotoDir(uid: string): string {
  if (!SAFE_ID_REGEX.test(uid)) {
    throw new Error('Invalid user directory identifier.');
  }
  const userDir = path.resolve(PRIVATE_OBJECTS_DIR, uid);
  if (!userDir.startsWith(PRIVATE_OBJECTS_DIR + path.sep)) {
    throw new Error('Path confinement violation.');
  }
  fs.mkdirSync(userDir, { recursive: true });
  return userDir;
}

function findUserPhotoFile(uid: string, photoId: string): { filePath: string; mimeType: string } | null {
  if (!SAFE_ID_REGEX.test(photoId)) {
    return null;
  }
  const userDir = getUserPhotoDir(uid);
  const candidates = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
  for (const ext of candidates) {
    const resolved = path.resolve(userDir, `${photoId}${ext}`);
    if (!resolved.startsWith(userDir + path.sep)) {
      continue;
    }
    if (fs.existsSync(resolved)) {
      return {
        filePath: resolved,
        mimeType: EXT_TO_MIME[ext] ?? 'application/octet-stream',
      };
    }
  }
  return null;
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeBasicEbayHtml(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Strip scripts, styles, iframes, event handlers, and dangerous URLs; keep only basic eBay-safe tags
  let cleaned = raw
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<(iframe|object|embed|form|input|button|link|meta)[^>]*>.*?<\/\1>/gis, '')
    .replace(/<(iframe|object|embed|form|input|button|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

  // Strip attributes from allowed tags and disallow unknown tags
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9]+)(?:\s[^>]*)?>/g, (match, tagName: string) => {
    const lower = tagName.toLowerCase();
    const allowed = ['h3', 'h4', 'p', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'br', 'hr'];
    if (!allowed.includes(lower)) return '';
    if (match.startsWith('</')) return `</${lower}>`;
    if (lower === 'br' || lower === 'hr') return `<${lower}>`;
    return `<${lower}>`;
  });

  return cleaned.trim().slice(0, 12000);
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim()) as Record<string, unknown>;
      } catch {
        // continue
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function toNullableNonNegativeInt(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      firebaseConfigured: Boolean(firebaseProjectId),
    });
  });

  // --- Private Per-User Photo Storage ---

  app.post(
    '/api/photos/upload',
    requireFirebaseAuth,
    upload.single('file'),
    (req: AuthedRequest, res: Response) => {
      try {
        const uid = req.authUid!;
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'No image file provided.' });
          return;
        }
        const ext = ALLOWED_IMAGE_MIMES[file.mimetype.toLowerCase()];
        if (!ext) {
          res.status(400).json({ error: 'Unsupported image format. Please upload JPEG, PNG, WebP, or GIF.' });
          return;
        }

        const photoId = `ph_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
        const userDir = getUserPhotoDir(uid);
        const targetPath = path.resolve(userDir, `${photoId}.${ext}`);
        if (!targetPath.startsWith(userDir + path.sep)) {
          res.status(400).json({ error: 'Invalid photo destination.' });
          return;
        }

        fs.writeFileSync(targetPath, file.buffer);
        res.status(201).json({
          photoId,
          storageKey: `${uid}/${photoId}.${ext}`,
          contentType: file.mimetype.toLowerCase(),
          sizeBytes: file.size,
          originalName: (file.originalname || `photo.${ext}`).slice(0, 200),
        });
      } catch (err) {
        console.error('Photo upload error:', err);
        res.status(500).json({ error: 'Failed to store uploaded photo.' });
      }
    },
  );

  app.get('/api/photos/:photoId', requireFirebaseAuth, (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.authUid!;
      const photoId = String(req.params.photoId || '');
      const found = findUserPhotoFile(uid, photoId);
      if (!found) {
        res.status(404).json({ error: 'Photo not found.' });
        return;
      }
      res.setHeader('Content-Type', found.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(found.filePath);
    } catch (err) {
      console.error('Photo read error:', err);
      res.status(500).json({ error: 'Failed to read photo.' });
    }
  });

  app.delete('/api/photos/:photoId', requireFirebaseAuth, (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.authUid!;
      const photoId = String(req.params.photoId || '');
      const found = findUserPhotoFile(uid, photoId);
      if (found) {
        fs.unlinkSync(found.filePath);
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error('Photo delete error:', err);
      res.status(500).json({ error: 'Failed to delete photo.' });
    }
  });

  // --- Server-Side Gemini Identification ---

  app.post('/api/research/identify', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.authUid!;
      const body = req.body as {
        photoIds?: unknown;
        userDescription?: unknown;
        conditionNotes?: unknown;
        cityZip?: unknown;
        fulfillmentMode?: unknown;
      };

      const photoIds = Array.isArray(body.photoIds)
        ? body.photoIds.filter((id): id is string => typeof id === 'string' && SAFE_ID_REGEX.test(id)).slice(0, 6)
        : [];
      const userDescription = typeof body.userDescription === 'string' ? body.userDescription.trim().slice(0, 600) : '';
      const conditionNotes = typeof body.conditionNotes === 'string' ? body.conditionNotes.trim().slice(0, 600) : '';

      if (photoIds.length === 0 && !userDescription) {
        res.status(400).json({ error: 'Upload at least one photo or type an item description to identify.' });
        return;
      }

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      for (const photoId of photoIds) {
        const found = findUserPhotoFile(uid, photoId);
        if (found) {
          const data = fs.readFileSync(found.filePath).toString('base64');
          parts.push({
            inlineData: {
              mimeType: found.mimeType,
              data,
            },
          });
        }
      }

      if (parts.length === 0 && !userDescription) {
        res.status(400).json({ error: 'No readable photos found. Re-upload a photo or type the item details.' });
        return;
      }

      const promptLines = [
        'You are an expert secondhand reseller and appraiser helping identify a thrifted or pre-owned item.',
        'Analyze the provided photos (if any) and seller notes carefully. Do NOT guess model numbers that are not visibly supported or strongly evidenced.',
        'If multiple similar models could match what is visible, list the top 2-4 plausible candidate models and write ONE concise distinguishingQuestion asking for the single most helpful detail (such as a rear model sticker, stamp on the base, tag RN number, or exact measurement).',
        userDescription ? `Seller description / typed clue: ${userDescription}` : '',
        conditionNotes ? `Seller condition notes: ${conditionNotes}` : '',
        'Return accurate structured JSON.',
      ].filter(Boolean);

      parts.push({ text: promptLines.join('\n') });

      const ai = getGeminiClient();
      const response = await generateWithFallback((model, isPrimary) =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config: {
            ...(isPrimary ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              suggestedName: { type: Type.STRING, description: 'Clear resale item title.' },
              suggestedCategory: {
                type: Type.STRING,
                description:
                  'One of: Electronics & Audio, Clothing & Shoes, Kitchen & Dining, Home & Decor, Tools & Hardware, Collectibles & Vintage, Sports & Outdoors, Toys & Games, Books & Media, Furniture, Other',
              },
              suggestedBrand: { type: Type.STRING, description: 'Maker or brand name, or empty string if unclear.' },
              suggestedModel: { type: Type.STRING, description: 'Specific model/line if clearly identifiable, otherwise best general model name.' },
              suggestedCondition: {
                type: Type.STRING,
                description: 'One of: new, like_new, good, fair, parts, unknown',
              },
              visibleConditionDetails: {
                type: Type.STRING,
                description: 'Objective visible condition notes (wear, scratches, missing parts, intact labels).',
              },
              candidates: {
                type: Type.ARRAY,
                description: 'Likely candidate models if multiple models look similar; empty array if model is clearly confirmed from a visible label.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    modelName: { type: Type.STRING },
                    brand: { type: Type.STRING },
                    distinguishingDetail: { type: Type.STRING },
                  },
                  required: ['modelName', 'brand', 'distinguishingDetail'],
                },
              },
              distinguishingQuestion: {
                type: Type.STRING,
                description: 'Single concrete question or photo check that would disambiguate candidates, or empty string if already certain.',
              },
            },
            required: [
              'suggestedName',
              'suggestedCategory',
              'suggestedBrand',
              'suggestedModel',
              'suggestedCondition',
              'visibleConditionDetails',
              'candidates',
              'distinguishingQuestion',
            ],
          },
        },
        }),
      );

      const parsed = extractJsonObject(response.text ?? '');
      if (!parsed) {
        res.status(502).json({ error: 'Could not parse identification result. Try again or edit manually.' });
        return;
      }

      const validConditions = ['new', 'like_new', 'good', 'fair', 'parts', 'unknown'];
      const rawCondition = String(parsed.suggestedCondition || 'unknown').toLowerCase();
      const suggestedCondition = validConditions.includes(rawCondition) ? rawCondition : 'unknown';

      const candidates = Array.isArray(parsed.candidates)
        ? parsed.candidates.slice(0, 6).map((c: Record<string, unknown>) => ({
            modelName: String(c?.modelName || '').slice(0, 120),
            brand: String(c?.brand || '').slice(0, 100),
            distinguishingDetail: String(c?.distinguishingDetail || '').slice(0, 240),
          }))
        : [];

      res.json({
        suggestedName: String(parsed.suggestedName || '').slice(0, 180),
        suggestedCategory: String(parsed.suggestedCategory || 'Other').slice(0, 80),
        suggestedBrand: String(parsed.suggestedBrand || '').slice(0, 100),
        suggestedModel: String(parsed.suggestedModel || '').slice(0, 120),
        suggestedCondition,
        visibleConditionDetails: String(parsed.visibleConditionDetails || '').slice(0, 1000),
        candidates,
        distinguishingQuestion: String(parsed.distinguishingQuestion || '').slice(0, 400),
      });
    } catch (err) {
      if (isQuotaError(err)) {
        console.warn('Gemini identify quota/rate limit reached (HTTP 429).');
      } else {
        console.error('Gemini identify error:', err);
      }
      const formatted = formatGeminiErrorResponse(
        err,
        'Item identification failed. Retry or enter details manually.',
      );
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // --- Server-Side Google Search Grounded Comps ---

  app.post('/api/research/comps', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        name?: unknown;
        brand?: unknown;
        model?: unknown;
        category?: unknown;
        condition?: unknown;
        conditionNotes?: unknown;
        cityZip?: unknown;
        fulfillmentMode?: unknown;
      };

      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 180) : '';
      const brand = typeof body.brand === 'string' ? body.brand.trim().slice(0, 100) : '';
      const model = typeof body.model === 'string' ? body.model.trim().slice(0, 120) : '';
      const category = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
      const condition = typeof body.condition === 'string' ? body.condition.trim().slice(0, 40) : 'unknown';
      const conditionNotes = typeof body.conditionNotes === 'string' ? body.conditionNotes.trim().slice(0, 600) : '';
      const cityZip = typeof body.cityZip === 'string' ? body.cityZip.trim().slice(0, 60) : '';
      const fulfillmentMode = typeof body.fulfillmentMode === 'string' ? body.fulfillmentMode : 'both';

      if (!name && !model) {
        res.status(400).json({ error: 'Provide an item name or model before searching for comparable listings.' });
        return;
      }

      const queryContext = [
        `Item: ${name}`,
        brand ? `Brand: ${brand}` : '',
        model ? `Model: ${model}` : '',
        category ? `Category: ${category}` : '',
        `Condition: ${condition}`,
        conditionNotes ? `Condition notes: ${conditionNotes}` : '',
        cityZip ? `Seller location: ${cityZip}` : '',
        `Fulfillment: ${fulfillmentMode}`,
      ]
        .filter(Boolean)
        .join('\n');

      const prompt = `Search the live web for secondhand / resale comparable listings and completed sales for this item:
${queryContext}

STRICT EVIDENCE RULES:
1. Only include comparables that you actually found via Google Search results. Never invent URLs, prices, or dates.
2. Classify each comparable's "priceType" strictly:
   - "verified_sold": ONLY when the search result explicitly shows a COMPLETED sale AND the actual transaction price (not an active asking listing).
   - "asking_price": Active for-sale listings, Buy-It-Now offers, Reverb/eBay/Poshmark/Etsy/Mercari/Craigslist/FB/OfferUp asking prices.
   - "unknown_accepted_offer": Completed sales where a Best Offer was accepted and the actual accepted price is hidden/crossed out. For these, set priceCents to null!
3. Convert observed prices to integer cents in priceCents (e.g. $85.00 -> 8500). Always record currency (e.g. "USD").
4. Compute conservative resale guidance ONLY if you found reliable comps:
   - rangeLowCents, rangeHighCents, quickSaleCents, recommendedAskCents (integer cents).
   - If you only found active asking prices (no verified sold), note that in biggestRangeFactor and discount estimates conservatively from asking prices.
   - If reliable comps are sparse or missing (fewer than 2 usable matching comps), set sparse: true, explain why in sparseReason, and leave unsupported price fields as null rather than guessing.
5. In biggestRangeFactor, explain in 1-2 plain sentences the #1 reason the resale price could swing (e.g., untested electronics, missing dust cover/accessories, asking-only comps, or unconfirmed sub-model).

Respond ONLY with a valid JSON object matching this exact structure (no surrounding markdown prose):
{
  "sparse": boolean,
  "sparseReason": string,
  "rangeLowCents": number | null,
  "rangeHighCents": number | null,
  "quickSaleCents": number | null,
  "recommendedAskCents": number | null,
  "biggestRangeFactor": string,
  "comps": [
    {
      "title": string,
      "url": string,
      "sourceName": string,
      "priceCents": number | null,
      "currency": string,
      "priceType": "verified_sold" | "asking_price" | "unknown_accepted_offer",
      "condition": string,
      "observedDate": string
    }
  ]
}`;

      const ai = getGeminiClient();
      const response = await generateWithFallback((model, isPrimary) =>
        ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            ...(isPrimary ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            tools: [{ googleSearch: {} }],
          },
        }),
      );

      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const searchSources: Array<{ title: string; uri: string }> = [];
      const seenUris = new Set<string>();
      for (const chunk of groundingChunks) {
        const uri = sanitizeHttpUrl((chunk as { web?: { uri?: string; title?: string } })?.web?.uri);
        const title = String((chunk as { web?: { uri?: string; title?: string } })?.web?.title || uri).slice(0, 160);
        if (uri && !seenUris.has(uri)) {
          seenUris.add(uri);
          searchSources.push({ title, uri });
        }
      }

      const parsed = extractJsonObject(response.text ?? '');
      if (!parsed) {
        res.json({
          status: 'sparse',
          sparseReason: 'Search returned unstructured results without reliable comparable prices. Add manual comps or edit your prices directly.',
          rangeLowCents: null,
          rangeHighCents: null,
          quickSaleCents: null,
          recommendedAskCents: null,
          biggestRangeFactor: 'Reliable comparable pricing was not confirmed from web search.',
          comps: [],
          searchSources: searchSources.slice(0, 20),
        });
        return;
      }

      const rawComps = Array.isArray(parsed.comps) ? parsed.comps : [];
      const usedSourceUris = new Set<string>();
      const comps = rawComps
        .slice(0, 20)
        .map((c: Record<string, unknown>) => {
          const rawType = String(c?.priceType || 'asking_price');
          const priceType =
            rawType === 'verified_sold' || rawType === 'asking_price' || rawType === 'unknown_accepted_offer'
              ? rawType
              : 'asking_price';
          const priceCents =
            priceType === 'unknown_accepted_offer' ? null : toNullableNonNegativeInt(c?.priceCents);
          const compTitle = String(c?.title || 'Comparable listing').slice(0, 180);
          const rawSourceName = String(c?.sourceName || '').slice(0, 80);
          const directUrl = sanitizeHttpUrl(c?.url);
          if (directUrl) usedSourceUris.add(directUrl);
          const url = directUrl || matchGroundedSourceUrl(compTitle, rawSourceName, searchSources, usedSourceUris);
          let resolvedSourceName = rawSourceName;
          if (!resolvedSourceName && url) {
            try {
              resolvedSourceName = new URL(url).hostname.replace(/^www\./, '');
            } catch {
              resolvedSourceName = 'Web';
            }
          }
          return {
            id: `cmp_${crypto.randomBytes(6).toString('hex')}`,
            title: compTitle,
            url,
            sourceName: (resolvedSourceName || 'Web').slice(0, 80),
            priceCents,
            currency: String(c?.currency || 'USD').slice(0, 8).toUpperCase(),
            priceType,
            condition: String(c?.condition || '').slice(0, 60),
            observedDate: String(c?.observedDate || '').slice(0, 40),
            isManual: false,
          };
        })
        .filter((c) => Boolean(c.title) && (c.url !== '' || c.priceCents !== null));

      const usablePricedComps = comps.filter((c) => c.priceCents !== null && c.priceType !== 'unknown_accepted_offer');
      const isSparse = Boolean(parsed.sparse) || usablePricedComps.length === 0;

      res.json({
        status: isSparse ? 'sparse' : 'researched',
        sparseReason: isSparse
          ? String(
              parsed.sparseReason ||
                'Few matching comparable listings were found with clear pricing. Add your own comp links or enter pricing manually.',
            ).slice(0, 600)
          : '',
        rangeLowCents: usablePricedComps.length > 0 ? toNullableNonNegativeInt(parsed.rangeLowCents) : null,
        rangeHighCents: usablePricedComps.length > 0 ? toNullableNonNegativeInt(parsed.rangeHighCents) : null,
        quickSaleCents: usablePricedComps.length > 0 ? toNullableNonNegativeInt(parsed.quickSaleCents) : null,
        recommendedAskCents: usablePricedComps.length > 0 ? toNullableNonNegativeInt(parsed.recommendedAskCents) : null,
        biggestRangeFactor: String(
          parsed.biggestRangeFactor ||
            (comps.every((c) => c.priceType !== 'verified_sold') && comps.length > 0
              ? 'Comps are active asking prices rather than verified completed sales; actual sale price may settle lower.'
              : 'Condition, testing status, and included accessories strongly affect final sale price.'),
        ).slice(0, 600),
        comps,
        searchSources: searchSources.slice(0, 20),
      });
    } catch (err) {
      if (isQuotaError(err)) {
        console.warn('Gemini comps quota/rate limit reached (HTTP 429).');
      } else {
        console.error('Gemini comps error:', err);
      }
      const formatted = formatGeminiErrorResponse(
        err,
        'Comparable search failed. Retry or add manual comp links.',
      );
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // --- Server-Side Marketplace Listing Copy Generator ---

  app.post('/api/listings/generate', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const body = req.body as {
        item?: Record<string, unknown>;
      };
      const item = body.item;
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: 'Item details are required to generate listing drafts.' });
        return;
      }

      const facts = [
        `Item Name: ${String(item.name || '').slice(0, 180)}`,
        item.brand ? `Brand: ${String(item.brand).slice(0, 100)}` : '',
        item.model ? `Model: ${String(item.model).slice(0, 120)}` : '',
        item.category ? `Category: ${String(item.category).slice(0, 80)}` : '',
        item.condition ? `Condition: ${String(item.condition).slice(0, 40)}` : '',
        item.conditionNotes ? `Condition Notes: ${String(item.conditionNotes).slice(0, 1000)}` : '',
        item.confirmedMeasurements ? `Confirmed Measurements: ${String(item.confirmedMeasurements).slice(0, 500)}` : '',
        item.confirmedTesting ? `Confirmed Testing Results: ${String(item.confirmedTesting).slice(0, 500)}` : '',
        item.includedAccessories ? `Included Accessories: ${String(item.includedAccessories).slice(0, 500)}` : '',
        item.cityZip ? `Location (City/ZIP): ${String(item.cityZip).slice(0, 60)}` : '',
        item.fulfillmentMode ? `Fulfillment: ${String(item.fulfillmentMode).slice(0, 30)}` : '',
        item.notes ? `Additional Seller Notes: ${String(item.notes).slice(0, 1000)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const ai = getGeminiClient();
      const response = await generateWithFallback((model, isPrimary) =>
        ai.models.generateContent({
          model,
          contents: `Write honest, practical resale listing drafts for four marketplaces based ONLY on these seller-confirmed facts:
${facts}

RULES:
- NEVER invent measurements, testing results, accessories, age, or flaws that are not listed above. If a detail is unknown, simply omit it (do not write "[insert measurement]" placeholders unless flagging missing detail in missingFactsNote).
- Facebook Marketplace: Warm, direct plain text written for a local buyer. Mention local pickup (and shipping if fulfillment allows) and city/ZIP if given. No markdown symbols or HTML.
- eBay: Keyword-rich title (max 80 chars) centered on Brand, Model, and key condition/spec. Plain-text structured description focusing on model, condition, confirmed measurements, testing, and what is included. Also provide ebayHtml using ONLY basic tags (<h3>, <p>, <ul>, <li>, <strong>, <br>).
- Craigslist: Concise specs, bullet-like plain text lines using "- ", clear condition, and local pickup info. No HTML or markdown bold syntax.
- OfferUp: Short, mobile-friendly plain-text title and description; mention confirmed condition, included items, and pickup location only when provided. Do not invent shipping or payment options.`,
          config: {
            ...(isPrimary ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              facebook: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['title', 'description'],
              },
              ebay: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  ebayHtml: { type: Type.STRING },
                },
                required: ['title', 'description', 'ebayHtml'],
              },
              craigslist: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['title', 'description'],
              },
              offerup: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['title', 'description'],
              },
            },
            required: ['facebook', 'ebay', 'craigslist', 'offerup'],
          },
        },
        }),
      );

      const parsed = extractJsonObject(response.text ?? '');
      if (!parsed) {
        res.status(502).json({ error: 'Could not generate listing drafts. You can edit the drafts manually.' });
        return;
      }

      const fb = (parsed.facebook as Record<string, unknown>) || {};
      const eb = (parsed.ebay as Record<string, unknown>) || {};
      const cl = (parsed.craigslist as Record<string, unknown>) || {};
      const ou = (parsed.offerup as Record<string, unknown>) || {};

      res.json({
        facebook: {
          title: String(fb.title || item.name || '').slice(0, 180),
          description: String(fb.description || '').slice(0, 7500),
        },
        ebay: {
          title: String(eb.title || item.name || '').slice(0, 80),
          description: String(eb.description || '').slice(0, 7500),
          ebayHtml: sanitizeBasicEbayHtml(eb.ebayHtml || ''),
        },
        craigslist: {
          title: String(cl.title || item.name || '').slice(0, 120),
          description: String(cl.description || '').slice(0, 7500),
        },
        offerup: {
          title: String(ou.title || item.name || '').slice(0, 90),
          description: String(ou.description || '').slice(0, 7500),
        },
      });
    } catch (err) {
      if (isQuotaError(err)) {
        console.warn('Gemini listing draft quota/rate limit reached (HTTP 429).');
      } else {
        console.error('Gemini listing draft error:', err);
      }
      const formatted = formatGeminiErrorResponse(
        err,
        'Listing generation failed. You can still edit every draft manually.',
      );
      res.status(formatted.status).json({ error: formatted.error });
    }
  });

  // --- Vite Dev Middleware / Production Static Hosting ---

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Thrift Pilot server listening on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Thrift Pilot server:', err);
  process.exit(1);
});
