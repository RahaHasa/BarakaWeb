import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databasePath = process.env.DB_PATH || path.join(__dirname, 'baraka.sqlite');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });
const db = new DatabaseSync(databasePath);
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
    supplier_id INTEGER REFERENCES suppliers(id),
    work_date TEXT NOT NULL DEFAULT (date('now')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    raw_material TEXT NOT NULL CHECK (raw_material IN ('curd','suzme','salt','packaging','other')),
    work_date TEXT NOT NULL DEFAULT (date('now')),
    contact TEXT,
    note TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_suppliers_date ON suppliers(work_date);
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    author_id INTEGER NOT NULL REFERENCES users(id),
    party_id INTEGER REFERENCES parties(id),
    shift TEXT NOT NULL CHECK (shift IN ('day','night')),
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','accepted','returned')),
    payload_json TEXT NOT NULL DEFAULT '{}',
    comment TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0,
    work_date TEXT NOT NULL DEFAULT (date('now')),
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
  CREATE TABLE IF NOT EXISTS report_access_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL REFERENCES reports(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL DEFAULT 'opened',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_report_access_report ON report_access_log(report_id, created_at);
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
  CREATE TABLE IF NOT EXISTS system_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER NOT NULL REFERENCES users(id),
    recipient_role TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    link TEXT,
    work_date TEXT,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at);
`);

const tableColumns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
if (!tableColumns('reports').includes('is_demo')) db.exec('ALTER TABLE reports ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
if (!tableColumns('parties').includes('supplier_id')) db.exec('ALTER TABLE parties ADD COLUMN supplier_id INTEGER REFERENCES suppliers(id)');
if (!tableColumns('parties').includes('is_demo')) db.exec('ALTER TABLE parties ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
if (!tableColumns('journal_entries').includes('is_demo')) db.exec('ALTER TABLE journal_entries ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0');
if (!tableColumns('suppliers').includes('collection_place')) db.exec("ALTER TABLE suppliers ADD COLUMN collection_place TEXT NOT NULL DEFAULT 'Основная точка приёмки'");
if (!tableColumns('suppliers').includes('rating')) db.exec('ALTER TABLE suppliers ADD COLUMN rating INTEGER NOT NULL DEFAULT 0');
if (!tableColumns('suppliers').includes('rating_note')) db.exec("ALTER TABLE suppliers ADD COLUMN rating_note TEXT NOT NULL DEFAULT ''");
if (!tableColumns('reports').includes('work_date')) {
  db.exec("ALTER TABLE reports ADD COLUMN work_date TEXT NOT NULL DEFAULT '1970-01-01'");
  db.exec("UPDATE reports SET work_date=substr(created_at,1,10) WHERE work_date='1970-01-01'");
}
if (!tableColumns('parties').includes('work_date')) {
  db.exec("ALTER TABLE parties ADD COLUMN work_date TEXT NOT NULL DEFAULT '1970-01-01'");
  db.exec("UPDATE parties SET work_date=substr(created_at,1,10) WHERE work_date='1970-01-01'");
}
if (!db.prepare("SELECT value FROM system_meta WHERE key='demo_data_migrated'").get()) {
  db.exec('UPDATE reports SET is_demo=1; UPDATE parties SET is_demo=1; UPDATE journal_entries SET is_demo=1;');
  db.prepare("INSERT INTO system_meta (key,value) VALUES ('demo_data_migrated','1')").run();
}
if (!db.prepare("SELECT value FROM system_meta WHERE key='party_number_format_v2'").get()) {
  const legacyParties = db.prepare("SELECT id,number FROM parties WHERE length(number)=11").all();
  const updateParty = db.prepare('UPDATE parties SET number=? WHERE id=?');
  const updateReports = db.prepare('SELECT id,payload_json FROM reports WHERE party_id=?');
  const updateReport = db.prepare('UPDATE reports SET payload_json=? WHERE id=?');
  legacyParties.forEach((party) => {
    const suffix = Number(party.number.slice(-3));
    const nextSuffix = suffix >= 101 && suffix <= 109 ? suffix - 90 : suffix >= 1 && suffix <= 9 ? suffix : null;
    if (nextSuffix === null) return;
    const nextNumber = `${party.number.slice(0, -3)}${String(nextSuffix).padStart(2, '0')}`;
    if (db.prepare('SELECT id FROM parties WHERE number=? AND id<>?').get(nextNumber, party.id)) return;
    updateParty.run(nextNumber, party.id);
    updateReports.all(party.id).forEach((report) => {
      const payload = JSON.parse(report.payload_json);
      if (payload.partyNumber === party.number) payload.partyNumber = nextNumber;
      updateReport.run(JSON.stringify(payload), report.id);
    });
  });
  db.prepare("INSERT INTO system_meta (key,value) VALUES ('party_number_format_v2','1')").run();
}
if (!db.prepare("SELECT value FROM system_meta WHERE key='party_number_product_alignment_v3'").get()) {
  const parties = db.prepare("SELECT id,number,product FROM parties WHERE length(number)=10").all();
  const updateParty = db.prepare('UPDATE parties SET number=? WHERE id=?');
  const reports = db.prepare('SELECT id,payload_json FROM reports WHERE party_id=?');
  const updateReport = db.prepare('UPDATE reports SET payload_json=? WHERE id=?');
  parties.forEach((party) => {
    const suffix = Number(party.number.slice(-2));
    const isCurd = party.product.toLowerCase().includes('твор');
    const isSuzme = party.product.toLowerCase().includes('суз');
    const nextSuffix = isCurd && suffix >= 11 && suffix <= 19 ? suffix - 10 : isSuzme && suffix >= 1 && suffix <= 9 ? suffix + 10 : null;
    if (nextSuffix === null) return;
    const nextNumber = `${party.number.slice(0, -2)}${String(nextSuffix).padStart(2, '0')}`;
    if (db.prepare('SELECT id FROM parties WHERE number=? AND id<>?').get(nextNumber, party.id)) return;
    updateParty.run(nextNumber, party.id);
    reports.all(party.id).forEach((report) => {
      const payload = JSON.parse(report.payload_json);
      if (payload.partyNumber === party.number) payload.partyNumber = nextNumber;
      updateReport.run(JSON.stringify(payload), report.id);
    });
  });
  db.prepare("INSERT INTO system_meta (key,value) VALUES ('party_number_product_alignment_v3','1')").run();
}
db.exec(`
  DELETE FROM capa_actions WHERE report_id IN (SELECT id FROM reports WHERE is_demo=1);
  DELETE FROM report_history WHERE report_id IN (SELECT id FROM reports WHERE is_demo=1);
  DELETE FROM measurements WHERE report_id IN (SELECT id FROM reports WHERE is_demo=1);
  DELETE FROM reports WHERE is_demo=1;
  DELETE FROM journal_entries WHERE is_demo=1;
  DELETE FROM parties WHERE is_demo=1;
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

const insertUser = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)');
if (process.env.NODE_ENV === 'production') {
  if (!db.prepare("SELECT id FROM users WHERE role='admin'").get()) {
    const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (!email || !password || password.length < 12) {
      throw new Error('First production startup requires BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (12+ characters)');
    }
    insertUser.run('Администратор', email, bcrypt.hashSync(password, 10), 'admin');
  }
} else {
  const admin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@baraka.kz');
  if (!admin) insertUser.run('Администратор', 'admin@baraka.kz', bcrypt.hashSync('Baraka123!', 10), 'admin');
  const demoUsers = [
    ['Айдана Сарсенова', 'technologist@baraka.kz', 'technologist'],
    ['Данияр Ибрагимов', 'otk@baraka.kz', 'otk'],
    ['Меруерт Ермекова', 'sanitation@baraka.kz', 'sanitation'],
    ['Руслан Омаров', 'dryer@baraka.kz', 'dryer'],
    ['Алия Нуртаева', 'shipping@baraka.kz', 'shipping'],
    ['Директор производства', 'director@baraka.kz', 'manager'],
    ['Бекзат Ахметов', 'raw.materials@baraka.kz', 'technologist'],
    ['Нурлан Касымов', 'packaging@baraka.kz', 'otk'],
    ['Жанар Тлеубаева', 'warehouse@baraka.kz', 'shipping']
  ];
  demoUsers.forEach(([name, email, role]) => {
    if (!db.prepare('SELECT id FROM users WHERE email=?').get(email)) {
      insertUser.run(name, email, bcrypt.hashSync('Baraka123!', 10), role);
    }
  });
}

export default db;
