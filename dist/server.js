"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.app = void 0;
exports.isValidMode = isValidMode;
exports.isValidLanguage = isValidLanguage;
exports.isValidEmail = isValidEmail;
const express_1 = __importDefault(require("express"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
const db_1 = require("./db");
function hashPassword(password) {
    const salt = crypto_1.default.randomBytes(16).toString('hex');
    const hash = crypto_1.default.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
    const [salt, hashHex] = stored.split(':');
    if (!salt || !hashHex)
        return false;
    const derived = crypto_1.default.scryptSync(password, salt, 64);
    const expected = Buffer.from(hashHex, 'hex');
    return derived.length === expected.length && crypto_1.default.timingSafeEqual(derived, expected);
}
const ROOT_DIR = path_1.default.resolve(__dirname, '..');
const PUBLIC_DIR = path_1.default.join(ROOT_DIR, 'public');
function isValidMode(mode) {
    return mode === 'architecture' || mode === 'code_flow';
}
function isValidLanguage(lang) {
    return lang === 'dsl' || lang === 'python' || lang === 'typescript';
}
function isValidEmail(email) {
    return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
function localDateKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function sanitizeEvent(raw) {
    if (!raw || typeof raw !== 'object')
        return null;
    const obj = raw;
    if (obj.language !== 'python' && obj.language !== 'typescript')
        return null;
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
async function findUser(email) {
    const [rows] = await db_1.pool.query('SELECT id, password_hash FROM users WHERE email = ? LIMIT 1', [email]);
    if (!rows[0])
        return null;
    return { id: rows[0].id, passwordHash: rows[0].password_hash ?? null };
}
async function ensureUserId(email) {
    const existing = await findUser(email);
    if (existing)
        return existing.id;
    const now = new Date();
    await db_1.pool.query('INSERT IGNORE INTO users (email, created_at, last_login_at) VALUES (?, ?, ?)', [email, now, now]);
    const created = await findUser(email);
    return created.id;
}
async function insertProgressEvents(userId, events) {
    let inserted = 0;
    for (const ev of events) {
        const [result] = await db_1.pool.query('INSERT IGNORE INTO progress_events (user_id, `date`, `timestamp`, solved, topic, language, source, problem_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [userId, ev.date, ev.timestamp, ev.solved ? 1 : 0, ev.topic, ev.language, ev.source, ev.problemId]);
        inserted += result.affectedRows;
    }
    return inserted;
}
async function getEvents(userId) {
    const [rows] = await db_1.pool.query('SELECT `date`, `timestamp`, solved, topic, language, source, problem_id FROM progress_events WHERE user_id = ? ORDER BY `timestamp` ASC, id ASC', [userId]);
    return rows.map((r) => ({
        date: r.date,
        timestamp: Number(r.timestamp),
        solved: Boolean(r.solved),
        topic: r.topic,
        language: r.language,
        source: r.source,
        problemId: r.problem_id,
    }));
}
function dbError(res, err) {
    console.error('Database error:', err);
    res.status(500).json({ error: 'Database error. Please check MySQL connection and try again.' });
}
// ---------- App ----------
exports.app = (0, express_1.default)();
exports.app.use(express_1.default.json({ limit: '1mb' }));
// Local vendor libraries (works offline and online)
exports.app.get('/vendor/acorn.js', (_req, res) => {
    res.sendFile(path_1.default.join(ROOT_DIR, 'node_modules', 'acorn', 'dist', 'acorn.js'));
});
exports.app.get('/vendor/typescript.js', (_req, res) => {
    res.sendFile(path_1.default.join(ROOT_DIR, 'node_modules', 'typescript', 'lib', 'typescript.js'));
});
exports.app.use(express_1.default.static(PUBLIC_DIR));
exports.app.get('/api/health', async (_req, res) => {
    try {
        await (0, db_1.ensureSchema)();
        await db_1.pool.query('SELECT 1');
        res.json({ ok: true, db: true });
    }
    catch {
        res.status(503).json({ ok: false, db: false });
    }
});
exports.app.post('/api/auth/login', async (req, res) => {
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
        await (0, db_1.ensureSchema)();
        const existing = await findUser(email);
        if (existing?.passwordHash && !verifyPassword(rawPassword, existing.passwordHash)) {
            res.status(401).json({ error: 'Incorrect password for this email.' });
            return;
        }
        let userId;
        if (!existing) {
            await db_1.pool.query('INSERT IGNORE INTO users (email, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)', [email, hashPassword(rawPassword), now, now]);
            userId = (await findUser(email)).id;
        }
        else {
            userId = existing.id;
            if (!existing.passwordHash) {
                // legacy user without a password: first login sets it
                await db_1.pool.query('UPDATE users SET password_hash = ?, last_login_at = ? WHERE id = ?', [
                    hashPassword(rawPassword),
                    now,
                    userId,
                ]);
            }
            else {
                await db_1.pool.query('UPDATE users SET last_login_at = ? WHERE id = ?', [now, userId]);
            }
        }
        res.json({ email, events: await getEvents(userId) });
    }
    catch (err) {
        dbError(res, err);
    }
});
exports.app.get('/api/progress', async (req, res) => {
    const rawEmail = req.query.email;
    if (!isValidEmail(rawEmail)) {
        res.status(400).json({ error: 'Valid email is required.' });
        return;
    }
    const email = rawEmail.trim().toLowerCase();
    try {
        await (0, db_1.ensureSchema)();
        const user = await findUser(email);
        res.json({ email, exists: Boolean(user), events: user ? await getEvents(user.id) : [] });
    }
    catch (err) {
        dbError(res, err);
    }
});
exports.app.post('/api/progress', async (req, res) => {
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
    const event = {
        date: localDateKey(),
        timestamp: Date.now(),
        solved: Boolean(solved),
        topic: String(topic || 'General').slice(0, 60),
        language,
        source: source === 'topic' ? 'topic' : 'current',
        problemId: String(problemId || 'custom').slice(0, 80),
    };
    try {
        await (0, db_1.ensureSchema)();
        const userId = await ensureUserId(email);
        await insertProgressEvents(userId, [event]);
        res.status(201).json({ email, events: await getEvents(userId) });
    }
    catch (err) {
        dbError(res, err);
    }
});
// Sync legacy localStorage progress events into MySQL (deduplicated by user_id, timestamp, problem_id)
exports.app.post('/api/progress/sync', async (req, res) => {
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
    const validEvents = rawEvents.map(sanitizeEvent).filter((ev) => ev !== null);
    try {
        await (0, db_1.ensureSchema)();
        const userId = await ensureUserId(email);
        const synced = await insertProgressEvents(userId, validEvents);
        res.json({ email, synced, events: await getEvents(userId) });
    }
    catch (err) {
        dbError(res, err);
    }
});
function startServer(port, attemptsLeft = 20) {
    const server = exports.app.listen(port, () => {
        console.log(`Live Code & Architecture Visualizer running at http://localhost:${port}`);
        void (0, db_1.ensureSchema)().catch((err) => {
            console.warn('Warning: could not initialize MySQL schema on startup:', err?.message || err);
        });
    });
    server.on('error', (err) => {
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
