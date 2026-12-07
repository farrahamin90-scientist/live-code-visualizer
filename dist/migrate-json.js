"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const db_1 = require("./db");
// dist/migrate-json.js -> ../data/store.json
const STORE_PATH = path_1.default.resolve(__dirname, '..', 'data', 'store.json');
async function main() {
    await (0, db_1.ensureSchema)();
    if (!fs_1.default.existsSync(STORE_PATH)) {
        console.log(`No ${STORE_PATH} found, nothing to migrate.`);
        return;
    }
    const store = JSON.parse(fs_1.default.readFileSync(STORE_PATH, 'utf8'));
    const emails = new Set([...Object.keys(store.users || {}), ...Object.keys(store.progress || {})]);
    let userCount = 0;
    let eventCount = 0;
    for (const email of emails) {
        const u = store.users?.[email];
        const created = u?.createdAt ? new Date(u.createdAt) : new Date();
        const lastLogin = u?.lastLoginAt ? new Date(u.lastLoginAt) : created;
        await db_1.pool.query('INSERT IGNORE INTO users (email, password_hash, created_at, last_login_at) VALUES (?, ?, ?, ?)', [email, u?.passwordHash ?? null, created, lastLogin]);
        const [rows] = await db_1.pool.query('SELECT id FROM users WHERE email = ?', [email]);
        const userId = rows[0].id;
        userCount++;
        for (const ev of store.progress?.[email] || []) {
            const [r] = await db_1.pool.query('INSERT IGNORE INTO progress_events (user_id, `date`, `timestamp`, solved, topic, language, source, problem_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [userId, ev.date, ev.timestamp, ev.solved ? 1 : 0, ev.topic, ev.language, ev.source, ev.problemId]);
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
    .finally(() => db_1.pool.end());
