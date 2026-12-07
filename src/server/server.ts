import express, { Request, Response } from 'express';
import path from 'path';
import crypto from 'crypto';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ensureSchema, pool } from './db';

export type VisualizerMode = 'architecture' | 'code_flow';
export type SnippetLanguage = 'dsl' | 'python' | 'typescript';

export interface ProgressEvent {
  date: string; // YYYY-MM-DD (local date)
  timestamp: number;
  solved: boolean;
  topic: string;
  language: 'python' | 'typescript';
  source: 'current' | 'topic';
  problemId: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, hashHex] = stored.split(':');
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

export function isValidMode(mode: unknown): mode is VisualizerMode {
  return mode === 'architecture' || mode === 'code_flow';
}

export function isValidLanguage(lang: unknown): lang is SnippetLanguage {
  return lang === 'dsl' || lang === 'python' || lang === 'typescript';
}

export function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeEvent(raw: unknown): ProgressEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.language !== 'python' && obj.language !== 'typescript') return null;
  const rawDate = typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date) ? obj.date : localDateKey();
  const rawTs = Number(obj.timestamp);
  const timestamp = Number.isFinite(rawTs) && rawTs > 0 ? Math.trunc(rawTs) : Date.now();
  return {
    date: rawDate,
    timestamp,
    solved: Boolean(obj.solved),
    topic: String(obj.topic || 'General').slice(0, 60),
    language: obj.language,
    source: obj.source === 'topic' ? 'topic' : 'current',
    problemId: String(obj.problemId || 'custom').slice(0, 80),
  };
}

// ---------- MySQL helpers ----------

async function findUser(email: string): Promise<{ id: number; passwordHash: string | null } | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT id, password_hash FROM users WHERE email = ? LIMIT 1',
    [email]
  );
  if (!rows[0]) return null;
  return { id: rows[0].id as number, passwordHash: (rows[0].password_hash as string | null) ?? null };
}

async function ensureUserId(email: string): Promise<number> {
  const existing = await findUser(email);
  if (existing) return existing.id;
  const now = new Date();
  await pool.query('INSERT IGNORE INTO users (email, created_at, last_login_at) VALUES (?, ?, ?)', [email, now, now]);
  const created = await findUser(email);
  return created!.id;
}

async function insertProgressEvents(userId: number, events: ProgressEvent[]): Promise<number> {
  let inserted = 0;
  for (const ev of events) {
    const [result] = await pool.query<ResultSetHeader>(
      'INSERT IGNORE INTO progress_events (user_id, `date`, `timestamp`, solved, topic, language, source, problem_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, ev.date, ev.timestamp, ev.solved ? 1 : 0, ev.topic, ev.language, ev.source, ev.problemId]
    );
    inserted += result.affectedRows;
  }
  return inserted;
}

async function getEvents(userId: number): Promise<ProgressEvent[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    'SELECT `date`, `timestamp`, solved, topic, language, source, problem_id FROM progress_events WHERE user_id = ? ORDER BY `timestamp` ASC, id ASC',
    [userId]
  );
  return rows.map((r) => ({
    date: r.date as string,
    timestamp: Number(r.timestamp),
    solved: Boolean(r.solved),
    topic: r.topic as string,
    language: r.language as 'python' | 'typescript',
    source: r.source as 'current' | 'topic',
    problemId: r.problem_id as string,
  }));
}

function dbError(res: Response, err: unknown): void {
  console.error('Database error:', err);
  res.status(500).json({ error: 'Database error. Please check MySQL connection and try again.' });
}

// ---------- App ----------

export const app = express();
app.use(express.json({ limit: '1mb' }));

// Local vendor libraries (works offline and online)
app.get('/vendor/acorn.js', (_req: Request, res: Response) => {
  res.sendFile(path.join(ROOT_DIR, 'node_modules', 'acorn', 'dist', 'acorn.js'));
});

app.get('/vendor/typescript.js', (_req: Request, res: Response) => {
  res.sendFile(path.join(ROOT_DIR, 'node_modules', 'typescript', 'lib', 'typescript.js'));
});

app.use(express.static(PUBLIC_DIR));

app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    await ensureSchema();
    await pool.query('SELECT 1');
    res.json({ ok: true, db: true });
  } catch {
    res.status(503).json({ ok: false, db: false });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const rawEmail = req.body?.email;
  const rawPassword = req.body?.password;
  if (!isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (typeof rawPassword !== 'string' || rawPassword.length < 4) {
    res.status(400).json({ error: 'Password must be at least 4 characters.' });
    return;
  }
  const email = rawEmail.trim().toLowerCase();
  const now = new Date();

  try {
    await ensureSchema();
    const existing = await findUser(email);

    if (existing?.passwordHash && !verifyPassword(rawPassword, existing.passwordHash)) {
      res.status(401).json({ error: 'Incorrect password for this email.' });
      return;
    }

    let userId: number;
    if (!existing) {
      await pool.query(
        'INSERT IGNORE INTO users (email, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)',
        [email, hashPassword(rawPassword), now, now]
      );
      userId = (await findUser(email))!.id;
    } else {
      userId = existing.id;
      if (!existing.passwordHash) {
        // legacy user without a password: first login sets it
        await pool.query('UPDATE users SET password_hash = ?, last_login_at = ? WHERE id = ?', [
          hashPassword(rawPassword),
          now,
          userId,
        ]);
      } else {
        await pool.query('UPDATE users SET last_login_at = ? WHERE id = ?', [now, userId]);
      }
    }

    res.json({ email, events: await getEvents(userId) });
  } catch (err) {
    dbError(res, err);
  }
});

app.get('/api/progress', async (req: Request, res: Response) => {
  const rawEmail = req.query.email;
  if (!isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  const email = rawEmail.trim().toLowerCase();
  try {
    await ensureSchema();
    const user = await findUser(email);
    res.json({ email, exists: Boolean(user), events: user ? await getEvents(user.id) : [] });
  } catch (err) {
    dbError(res, err);
  }
});

app.post('/api/progress', async (req: Request, res: Response) => {
  const { email: rawEmail, solved, topic, language, source, problemId } = req.body || {};
  if (!isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  if (language !== 'python' && language !== 'typescript') {
    res.status(400).json({ error: 'Language must be python or typescript.' });
    return;
  }
  const email = rawEmail.trim().toLowerCase();

  const event: ProgressEvent = {
    date: localDateKey(),
    timestamp: Date.now(),
    solved: Boolean(solved),
    topic: String(topic || 'General').slice(0, 60),
    language,
    source: source === 'topic' ? 'topic' : 'current',
    problemId: String(problemId || 'custom').slice(0, 80),
  };

  try {
    await ensureSchema();
    const userId = await ensureUserId(email);
    await insertProgressEvents(userId, [event]);
    res.status(201).json({ email, events: await getEvents(userId) });
  } catch (err) {
    dbError(res, err);
  }
});

// Sync legacy localStorage progress events into MySQL (deduplicated by user_id, timestamp, problem_id)
app.post('/api/progress/sync', async (req: Request, res: Response) => {
  const { email: rawEmail, events: rawEvents } = req.body || {};
  if (!isValidEmail(rawEmail)) {
    res.status(400).json({ error: 'Valid email is required.' });
    return;
  }
  if (!Array.isArray(rawEvents)) {
    res.status(400).json({ error: 'events must be an array.' });
    return;
  }

  const email = rawEmail.trim().toLowerCase();
  const validEvents = rawEvents.map(sanitizeEvent).filter((ev): ev is ProgressEvent => ev !== null);

  try {
    await ensureSchema();
    const userId = await ensureUserId(email);
    const synced = await insertProgressEvents(userId, validEvents);
    res.json({ email, synced, events: await getEvents(userId) });
  } catch (err) {
    dbError(res, err);
  }
});

function startServer(port: number, attemptsLeft = 20): void {
  const server = app.listen(port, () => {
    console.log(`Live Code & Architecture Visualizer running at http://localhost:${port}`);
    void ensureSchema().catch((err) => {
      console.warn('Warning: could not initialize MySQL schema on startup:', err?.message || err);
    });
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      console.log(`Port ${port} is busy, trying port ${port + 1}...`);
      startServer(port + 1, attemptsLeft - 1);
      return;
    }
    throw err;
  });
}

const PORT = Number(process.env.PORT) || 3000;
if (require.main === module) {
  startServer(PORT);
}
