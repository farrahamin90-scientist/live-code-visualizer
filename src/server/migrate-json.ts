import fs from 'fs';
import path from 'path';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ensureSchema, pool } from './db';

interface LegacyEvent {
  date: string;
  timestamp: number;
  solved: boolean;
  topic: string;
  language: 'python' | 'typescript';
  source: 'current' | 'topic';
  problemId: string;
}

interface LegacyStore {
  users: Record<string, { email: string; passwordHash?: string; createdAt: string; lastLoginAt: string }>;
  progress: Record<string, LegacyEvent[]>;
}

// dist/migrate-json.js -> ../data/store.json
const STORE_PATH = path.resolve(__dirname, '..', 'data', 'store.json');

async function main(): Promise<void> {
  await ensureSchema();

  if (!fs.existsSync(STORE_PATH)) {
    console.log(`No ${STORE_PATH} found, nothing to migrate.`);
    return;
  }
  const store = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as LegacyStore;
  const emails = new Set([...Object.keys(store.users || {}), ...Object.keys(store.progress || {})]);

  let userCount = 0;
  let eventCount = 0;

  for (const email of emails) {
    const u = store.users?.[email];
    const created = u?.createdAt ? new Date(u.createdAt) : new Date();
    const lastLogin = u?.lastLoginAt ? new Date(u.lastLoginAt) : created;

    await pool.query(
      'INSERT IGNORE INTO users (email, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)',
      [email, u?.passwordHash ?? null, created, lastLogin]
    );
    const [rows] = await pool.query<RowDataPacket[]>('SELECT id FROM users WHERE email = ?', [email]);
    const userId = rows[0].id as number;
    userCount++;

    for (const ev of store.progress?.[email] || []) {
      const [r] = await pool.query<ResultSetHeader>(
        'INSERT IGNORE INTO progress_events (user_id, `date`, `timestamp`, solved, topic, language, source, problem_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [userId, ev.date, ev.timestamp, ev.solved ? 1 : 0, ev.topic, ev.language, ev.source, ev.problemId]
      );
      eventCount += r.affectedRows;
    }
  }

  console.log(`Migrated ${userCount} users and ${eventCount} new progress events to MySQL.`);
}

main()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
