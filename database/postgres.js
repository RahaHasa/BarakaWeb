import { AsyncLocalStorage } from 'node:async_hooks';
import bcrypt from 'bcryptjs';
import { Pool, types } from 'pg';

types.setTypeParser(20, value => Number(value));

const schema = [
  `CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email))`,
  `CREATE TABLE IF NOT EXISTS journals (
    id BIGSERIAL PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  )`,
  `CREATE TABLE IF NOT EXISTS suppliers (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    raw_material TEXT NOT NULL CHECK (raw_material IN ('curd','suzme','salt','packaging','other')),
    work_date TEXT NOT NULL DEFAULT (CURRENT_DATE::text),
    contact TEXT,
    note TEXT,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    collection_place TEXT NOT NULL DEFAULT 'Основная точка приёмки',
    rating INTEGER NOT NULL DEFAULT 0,
    rating_note TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS idx_suppliers_date ON suppliers(work_date)`,
  `CREATE TABLE IF NOT EXISTS parties (
    id BIGSERIAL PRIMARY KEY,
    number TEXT NOT NULL UNIQUE,
    product TEXT NOT NULL DEFAULT 'Био-курт',
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_by BIGINT NOT NULL REFERENCES users(id),
    supplier_id BIGINT REFERENCES suppliers(id),
    received_kg DOUBLE PRECISION CHECK (received_kg IS NULL OR received_kg > 0),
    work_date TEXT NOT NULL DEFAULT (CURRENT_DATE::text),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_demo INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS journal_entries (
    id BIGSERIAL PRIMARY KEY,
    journal_id BIGINT NOT NULL REFERENCES journals(id),
    author_id BIGINT NOT NULL REFERENCES users(id),
    shift_date TEXT NOT NULL,
    batch_number TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected')),
    data_json TEXT NOT NULL DEFAULT '{}',
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_demo INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS idx_entries_journal_date ON journal_entries(journal_id, shift_date)`,
  `CREATE TABLE IF NOT EXISTS supplier_daily_ratings (
    supplier_id BIGINT NOT NULL REFERENCES suppliers(id),
    work_date TEXT NOT NULL,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    rating_note TEXT NOT NULL DEFAULT '',
    rated_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (supplier_id, work_date)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_supplier_daily_ratings_date ON supplier_daily_ratings(work_date, supplier_id)`,
  `CREATE TABLE IF NOT EXISTS reports (
    id BIGSERIAL PRIMARY KEY,
    type TEXT NOT NULL,
    author_id BIGINT NOT NULL REFERENCES users(id),
    party_id BIGINT REFERENCES parties(id),
    shift TEXT NOT NULL CHECK (shift IN ('day','night')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','accepted','returned')),
    payload_json TEXT NOT NULL DEFAULT '{}',
    comment TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    work_date TEXT NOT NULL DEFAULT (CURRENT_DATE::text),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS warehouses (
    id BIGSERIAL PRIMARY KEY,
    region TEXT NOT NULL,
    name TEXT NOT NULL,
    created_by BIGINT NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_warehouses_name_lower ON warehouses (LOWER(region), LOWER(name))`,
  `CREATE TABLE IF NOT EXISTS kurut_returns (
    id BIGSERIAL PRIMARY KEY,
    work_date TEXT NOT NULL,
    packages_count INTEGER NOT NULL CHECK (packages_count > 0),
    kurut_type TEXT NOT NULL,
    batch_number TEXT NOT NULL,
    author_name TEXT NOT NULL,
    warehouse_id BIGINT REFERENCES warehouses(id),
    submission_id TEXT,
    return_reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_kurut_returns_date ON kurut_returns(work_date, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_reports_type_date ON reports(type, created_at)`,
  `CREATE TABLE IF NOT EXISTS report_history (
    id BIGSERIAL PRIMARY KEY,
    report_id BIGINT NOT NULL REFERENCES reports(id),
    changed_by BIGINT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS report_access_log (
    id BIGSERIAL PRIMARY KEY,
    report_id BIGINT NOT NULL REFERENCES reports(id),
    user_id BIGINT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL DEFAULT 'opened',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_report_access_report ON report_access_log(report_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS measurements (
    id BIGSERIAL PRIMARY KEY,
    report_id BIGINT NOT NULL REFERENCES reports(id),
    name TEXT NOT NULL,
    value DOUBLE PRECISION NOT NULL,
    unit TEXT NOT NULL,
    measured_at TEXT NOT NULL,
    sampling_point TEXT,
    instrument_id TEXT,
    min_value DOUBLE PRECISION,
    max_value DOUBLE PRECISION,
    result TEXT NOT NULL DEFAULT 'not_evaluated'
  )`,
  `CREATE TABLE IF NOT EXISTS capa_actions (
    id BIGSERIAL PRIMARY KEY,
    report_id BIGINT NOT NULL REFERENCES reports(id),
    description TEXT NOT NULL,
    stage TEXT,
    quantity DOUBLE PRECISION,
    cause_assumed TEXT,
    cause_confirmed TEXT,
    immediate_action TEXT,
    responsible_id BIGINT REFERENCES users(id),
    due_date TEXT,
    verification_result TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','closed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS system_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id BIGSERIAL PRIMARY KEY,
    actor_id BIGINT NOT NULL REFERENCES users(id),
    recipient_role TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    link TEXT,
    work_date TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at)`
];

function parameterize(sql) {
  let index = 0;
  let inString = false;
  let result = '';
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (char === "'" && sql[i + 1] === "'" && inString) {
      result += "''";
      i += 1;
    } else if (char === "'") {
      inString = !inString;
      result += char;
    } else if (char === '?' && !inString) {
      index += 1;
      result += `$${index}`;
    } else {
      result += char;
    }
  }
  return result.replace(/'(?:''|[^'])*'|\bAS\s+([A-Za-z_][A-Za-z0-9_]*)/gi, (match, alias) => alias ? `AS "${alias}"` : match);
}

function appendReturningId(sql) {
  const insert = sql.match(/^\s*INSERT\s+INTO\s+([A-Za-z_][A-Za-z0-9_]*)/i);
  if (!insert || ['system_meta', 'supplier_daily_ratings'].includes(insert[1].toLowerCase()) || /\bRETURNING\b/i.test(sql)) {
    return sql;
  }
  return `${sql.replace(/;\s*$/, '')} RETURNING id`;
}

export default class PostgresDatabase {
  constructor(connectionString) {
    this.dialect = 'postgres';
    this.pool = new Pool({ connectionString, max: 5 });
    this.requestStorage = new AsyncLocalStorage();
  }

  runInRequestContext(next) {
    this.requestStorage.run({ client: null }, next);
  }

  prepare(sql) {
    const query = parameterize(sql);
    return {
      all: async (...params) => (await this.execute(query, params)).rows,
      get: async (...params) => (await this.execute(query, params)).rows[0],
      run: async (...params) => {
        const insertQuery = appendReturningId(query);
        const result = await this.execute(insertQuery, params);
        return { lastInsertRowid: result.rows[0]?.id, changes: result.rowCount };
      }
    };
  }

  async exec(sql) {
    const command = sql.trim().replace(/;$/, '').toUpperCase();
    const context = this.requestStorage.getStore();
    if (command === 'BEGIN' || command === 'BEGIN IMMEDIATE') {
      if (!context || context.client) throw new Error('Transaction requires a request context and cannot be nested');
      context.client = await this.pool.connect();
      try {
        await context.client.query('BEGIN');
      } catch (error) {
        context.client.release();
        context.client = null;
        throw error;
      }
      return;
    }
    if (command === 'COMMIT' || command === 'ROLLBACK') {
      if (!context?.client) throw new Error('No active transaction to finish');
      const client = context.client;
      if (command === 'COMMIT') {
        await client.query(command);
        context.client = null;
        client.release();
        return;
      }
      context.client = null;
      try {
        await client.query(command);
      } finally {
        client.release();
      }
      return;
    }
    await this.execute(sql);
  }

  async execute(sql, params = []) {
    const client = this.requestStorage.getStore()?.client;
    return client ? client.query(sql, params) : this.pool.query(sql, params);
  }

  async initialize() {
    for (const statement of schema) await this.pool.query(statement);
    if (process.env.NODE_ENV === 'production' && !(await this.pool.query("SELECT id FROM users WHERE role='admin' LIMIT 1")).rows[0]) {
      const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
      const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
      if (!email || !password || password.length < 12) {
        throw new Error('First production startup requires BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (12+ characters)');
      }
      await this.pool.query(
        'INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4)',
        ['Администратор', email, bcrypt.hashSync(password, 10), 'admin']
      );
    }
    await this.pool.query('SELECT 1');
  }

  async close() {
    await this.pool.end();
  }
}
