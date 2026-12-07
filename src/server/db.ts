import mysql, { Pool } from 'mysql2/promise';
import path from 'path';

// Load .env if not already passed via `node --env-file=.env`
try {
  const loadEnv = (process as unknown as { loadEnvFile?: (p?: string) => void }).loadEnvFile;
  if (!process.env.DB_NAME && typeof loadEnv === 'function') {
    loadEnv(path.resolve(__dirname, '..', '.env'));
  }
} catch {
  // .env optional if environment variables are already set
}

const RAW_DB_NAME = process.env.DB_NAME || 'lcv';
export const DB_NAME = /^[a-zA-Z0-9_]+$/.test(RAW_DB_NAME) ? RAW_DB_NAME : 'lcv';

const baseConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  timezone: 'Z', // store/read DATETIME as UTC
};

// Credentials come from .env (loaded via `node --env-file=.env`)
export const pool: Pool = mysql.createPool({
  ...baseConfig,
  database: DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
});

let schemaPromise: Promise<void> | null = null;

/**
 * Automatically creates the MySQL database and required tables if they do not exist.
 */
export function ensureSchema(): Promise<void> {
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    const conn = await mysql.createConnection(baseConfig);
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await conn.end();
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id             INT AUTO_INCREMENT PRIMARY KEY,
        email          VARCHAR(255) NOT NULL,
        password_hash  VARCHAR(255) NULL,
        created_at     DATETIME NOT NULL,
        last_login_at  DATETIME NOT NULL,
        UNIQUE KEY uq_users_email (email)
      ) ENGINE=InnoDB
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS progress_events (
        id          INT AUTO_INCREMENT PRIMARY KEY,
        user_id     INT NOT NULL,
        \`date\`      CHAR(10) NOT NULL,
        \`timestamp\` BIGINT NOT NULL,
        solved      TINYINT(1) NOT NULL,
        topic       VARCHAR(60) NOT NULL,
        language    ENUM('python','typescript') NOT NULL,
        source      ENUM('current','topic') NOT NULL,
        problem_id  VARCHAR(80) NOT NULL,
        CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE KEY uq_progress_event (user_id, \`timestamp\`, problem_id),
        KEY idx_progress_user (user_id)
      ) ENGINE=InnoDB
    `);
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });
  return schemaPromise;
}
