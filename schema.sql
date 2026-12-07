CREATE DATABASE IF NOT EXISTS lcv CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE lcv;

CREATE TABLE IF NOT EXISTS users (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  email          VARCHAR(255) NOT NULL,
  password_hash  VARCHAR(255) NULL,          -- "salt:hash" (scrypt), NULL for legacy users
  created_at     DATETIME NOT NULL,
  last_login_at  DATETIME NOT NULL,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS progress_events (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  `date`      CHAR(10) NOT NULL,             -- YYYY-MM-DD (local date)
  `timestamp` BIGINT NOT NULL,               -- Date.now()
  solved      TINYINT(1) NOT NULL,
  topic       VARCHAR(60) NOT NULL,
  language    ENUM('python','typescript') NOT NULL,
  source      ENUM('current','topic') NOT NULL,
  problem_id  VARCHAR(80) NOT NULL,
  CONSTRAINT fk_progress_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_progress_event (user_id, `timestamp`, problem_id),
  KEY idx_progress_user (user_id)
) ENGINE=InnoDB;
