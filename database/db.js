import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const db = new DatabaseSync(path.join(__dirname, 'baraka.sqlite'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS journals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_id INTEGER NOT NULL REFERENCES journals(id),
    author_id INTEGER NOT NULL REFERENCES users(id),
    shift_date TEXT NOT NULL,
    batch_number TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved','rejected')),
    data_json TEXT NOT NULL DEFAULT '{}',
    note TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_entries_journal_date ON journal_entries(journal_id, shift_date);
  CREATE TABLE IF NOT EXISTS parties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE,
    product TEXT NOT NULL DEFAULT 'Био-курт',
    status TEXT NOT NULL DEFAULT 'in_progress',
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    author_id INTEGER NOT NULL REFERENCES users(id),
    party_id INTEGER REFERENCES parties(id),
    shift TEXT NOT NULL CHECK (shift IN ('day','night')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','accepted','returned')),
    payload_json TEXT NOT NULL DEFAULT '{}',
    comment TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_reports_type_date ON reports(type, created_at);
  CREATE TABLE IF NOT EXISTS report_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    changed_by INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS measurements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    name TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT NOT NULL,
    measured_at TEXT NOT NULL,
    sampling_point TEXT,
    instrument_id TEXT,
    min_value REAL,
    max_value REAL,
    result TEXT NOT NULL DEFAULT 'not_evaluated'
  );
  CREATE TABLE IF NOT EXISTS capa_actions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    description TEXT NOT NULL,
    stage TEXT,
    quantity REAL,
    cause_assumed TEXT,
    cause_confirmed TEXT,
    immediate_action TEXT,
    responsible_id INTEGER REFERENCES users(id),
    due_date TEXT,
    verification_result TEXT,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','closed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

const userTable = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
if (userTable?.sql?.includes("CHECK (role IN")) {
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec(`CREATE TABLE users_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL, role TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  db.exec('INSERT INTO users_new SELECT id,name,email,password_hash,role,is_active,created_at FROM users');
  db.exec('DROP TABLE users');
  db.exec('ALTER TABLE users_new RENAME TO users');
  db.exec('PRAGMA foreign_keys = ON');
}

const journalSeed = [
  ['БК-Ж01','Входной контроль сырья','Приёмка творога и сузмы','Сырьё и производство'],
  ['БК-Ж02','Входной контроль соли и упаковки','Проверка материалов','Сырьё и производство'],
  ['БК-Ж03','Температура хранения сырья','Холодильные камеры','Сырьё и производство'],
  ['БК-Ж04','Замес и прослеживаемость сырья','Партии и рецептура','Сырьё и производство'],
  ['БК-Ж05','Контроль формования','Размер и вес','Сырьё и производство'],
  ['БК-Ж06','Контроль режима сушки','Температура и влажность','Сырьё и производство'],
  ['БК-Ж07','Влажность, pH и активность воды','Лабораторные показатели','Сырьё и производство'],
  ['БК-Ж08','Контроль упаковки и маркировки','Этикетка и вакуум','Упаковка и выпуск'],
  ['БК-Ж09','Приёмка и выпуск готовой продукции','Разрешение на отгрузку','Упаковка и выпуск'],
  ['БК-Ж10','Условия хранения готовой продукции','Склад готовой продукции','Упаковка и выпуск'],
  ['БК-Ж11','Отбор контрольных образцов','Образцы партий','Упаковка и выпуск'],
  ['БК-Ж12','Наблюдение за контрольными образцами','Сроки хранения','Упаковка и выпуск'],
  ['БК-Ж13','Лабораторный контроль продукции','Протоколы анализов','Санитария и ХАССП'],
  ['БК-Ж14','Контроль воды и санитарных смывов','Санитарные нормы','Санитария и ХАССП'],
  ['БК-Ж15','Мойка и дезинфекция оборудования','Оборудование','Санитария и ХАССП'],
  ['БК-Ж16','Уборка и дезинфекция помещений','Помещения','Санитария и ХАССП'],
  ['БК-Ж17','Приготовление и контроль растворов','Концентрация растворов','Санитария и ХАССП'],
  ['БК-Ж18','Предсменный санитарный осмотр','Допуск сотрудников','Санитария и ХАССП'],
  ['БК-Ж19','Удаление отходов','Журнал отходов','Санитария и ХАССП'],
  ['БК-Ж20','Проверка измерительных приборов','Поверка приборов','Санитария и ХАССП'],
  ['БК-Ж21','Отгрузка и прослеживаемость','Доставка в цех','Упаковка и выпуск'],
  ['БК-Ж22','Контроль ККТ по плану ХАССП','Критические точки','Санитария и ХАССП'],
  ['БК-Ж23','Учёт выпуска, брака и потерь','Итоги смены','Санитария и ХАССП']
];
const insertJournal = db.prepare('INSERT OR IGNORE INTO journals (code,title,description,category) VALUES (?,?,?,?)');
journalSeed.forEach((journal) => insertJournal.run(...journal));

const admin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@baraka.kz');
if (!admin) {
  db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
    .run('Администратор', 'admin@baraka.kz', bcrypt.hashSync('Baraka123!', 10), 'admin');
}

export default db;
