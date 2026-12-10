# Live Code & Architecture Visualizer

একটি web-based tool যা JavaScript কোড analyze করে তার structure ও architecture visualize করে। Node.js, TypeScript ও MySQL দিয়ে বানানো।
![Screenshot](docs/Screenshot_1.png)


## Features

- JavaScript কোড parse করে structure বিশ্লেষণ (Acorn parser দিয়ে)
- Code architecture visualization
- Live দেখার জন্য web interface (`http://localhost:3001`)
- MySQL database-এ data সংরক্ষণ
- পুরোনো JSON data MySQL-এ migrate করার script
- Automated verification test

## Tech Stack

- **Runtime:** Node.js (v20.6+ প্রয়োজন, কারণ `--env-file` ব্যবহার হয়েছে)
- **Language:** TypeScript
- **Backend:** Express
- **Database:** MySQL (`mysql2`)
- **Code parsing:** Acorn

## Prerequisites

- Node.js v20.6 বা তার উপরে
- MySQL server চালু থাকতে হবে

## Installation

```bash
git clone https://github.com/farrahamin90-scientist/live-code-visualizer.git
cd live-code-visualizer
npm install
```

## Database Setup

১. MySQL-এ `lcv` নামে database বানাও:

```sql
CREATE DATABASE lcv;
```

২. `schema.sql` import করো:

```bash
mysql -u root -p lcv < schema.sql
```

## Environment Setup

`.env.example` কপি করে `.env` বানাও:

```bash
cp .env.example .env
```

Windows PowerShell-এ:

```powershell
copy .env.example .env
```

তারপর `.env` ফাইলে নিজের MySQL-এর মান বসাও:

| Variable | বর্ণনা | Default |
|---|---|---|
| `DB_HOST` | MySQL server-এর host | `localhost` |
| `DB_PORT` | MySQL-এর port | `3306` |
| `DB_USER` | MySQL username | `root` |
| `DB_PASSWORD` | MySQL password | (খালি) |
| `DB_NAME` | Database-এর নাম | `lcv` |

> `.env` ফাইল কখনো GitHub-এ push করো না, এতে password থাকে।

## Usage

```bash
npm start
```

এটা প্রথমে project build করে, তারপর server চালু করে। এরপর browser-এ খোলো:

```
http://localhost:3001
```

## Available Scripts

| Command | কাজ |
|---|---|
| `npm start` | Build করে server চালু করে |
| `npm run build` | Server ও client দুটোই compile করে |
| `npm run build:server` | শুধু server compile করে |
| `npm run build:client` | শুধু client compile করে |
| `npm run migrate` | JSON data MySQL-এ migrate করে |
| `npm test` | Build করে verification test চালায় |

## Project Structure

```
├── data/        # Data files
├── public/      # Frontend (static files)
├── src/         # TypeScript source code
├── tests/       # Tests
├── schema.sql   # Database schema
├── .env.example # Environment variable template
└── package.json
```

## Author

Farrah Amin
