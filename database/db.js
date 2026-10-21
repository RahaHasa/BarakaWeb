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

const demoUsers = [
  ['Айдана Сарсенова', 'technologist@baraka.kz', 'technologist'],
  ['Данияр Ибрагимов', 'otk@baraka.kz', 'otk'],
  ['Меруерт Ермекова', 'sanitation@baraka.kz', 'sanitation'],
  ['Руслан Омаров', 'dryer@baraka.kz', 'dryer'],
  ['Алия Нуртаева', 'shipping@baraka.kz', 'shipping']
];
const insertUser = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)');
demoUsers.forEach(([name, email, role]) => {
  if (!db.prepare('SELECT id FROM users WHERE email=?').get(email)) {
    insertUser.run(name, email, bcrypt.hashSync('Baraka123!', 10), role);
  }
});

const demoPartyNumber = `БК-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-01`;
const existingDemoParty = db.prepare('SELECT id FROM parties WHERE number=?').get(demoPartyNumber);
if (!existingDemoParty) {
  const manager = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
  const technologist = db.prepare("SELECT id FROM users WHERE role='technologist' LIMIT 1").get();
  const otk = db.prepare("SELECT id FROM users WHERE role='otk' LIMIT 1").get();
  const dryer = db.prepare("SELECT id FROM users WHERE role='dryer' LIMIT 1").get();
  const shipping = db.prepare("SELECT id FROM users WHERE role='shipping' LIMIT 1").get();
  const party = db.prepare('INSERT INTO parties (number,product,status,created_by) VALUES (?,?,?,?)')
    .run(demoPartyNumber, 'Био-курт 90 г', 'in_progress', manager.id);
  const partyId = party.lastInsertRowid;
  const today = new Date().toISOString().slice(0, 10);
  const demoReports = [
    ['manager', manager.id, 'accepted', { planKg: 2000, actualOutputKg: 1800, curdKg: 2500, saltKg: 75, finishedKg: 1800, packedKg: 1750, defectKg: 12, productionLossKg: 38, staffPlanned: 5, staffActual: 5, downtimeMinutes: 18, planPercent: 90 }],
    ['technologist', technologist.id, 'submitted', { supplier: 'ТОО «Сүт-Асыл»', rawBatch: 'СА-2110-04', receivedKg: 2500, temperature: 4.2, ph: 4.55, moisture: 72.1, decision: 'Принят', mixMoisture: 70.8, mixPh: 4.62 }],
    ['otk', otk.id, 'submitted', { stage: 'После сушки', samples: 12, samplingPoint: 'Линия №1', color: 'Соответствует', odor: 'Соответствует', appearance: 'Соответствует', massNominal: 90, massActual: 89.6, defectCount: 2, holdKg: 12, result: 'Дополнительная проверка' }],
    ['dryer', dryer.id, 'submitted', { dryerNumber: 'С-02', size: '90 г', pieces: 20000, loadKg: 2100, trays: 84, temperature: 58.5, humidity: 18.4, stopDurationMinutes: 18, afterKg: 1800, lossPercent: 14.3, status: 'Ожидает контроля' }],
    ['shipping', shipping.id, 'submitted', { product: 'Био-курт 90 г', boxes: 72, packages: 1440, netMassKg: 129.6, otkStatus: 'Допущен', finalResult: 'Отгружено', buyer: 'Торговая сеть «Береке»', invoice: 'НК-2110-18' }]
  ];
  const insertReport = db.prepare('INSERT INTO reports (type,author_id,party_id,shift,status,payload_json,comment) VALUES (?,?,?,?,?,?,?)');
  const insertHistory = db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)');
  demoReports.forEach(([type, authorId, status, payload]) => {
    const report = insertReport.run(type, authorId, partyId, 'day', status, JSON.stringify(payload), 'Демонстрационная запись для проверки системы');
    insertHistory.run(report.lastInsertRowid, authorId, 'created', JSON.stringify(payload));
  });
  const reportId = db.prepare("SELECT id FROM reports WHERE type='otk' AND party_id=? ORDER BY id DESC LIMIT 1").get(partyId);
  db.prepare('INSERT INTO capa_actions (report_id,description,stage,quantity,cause_assumed,immediate_action,responsible_id,due_date,status) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(reportId.id, 'Повторно проверить две упаковки с нарушением геометрии', 'После сушки', 12, 'Неравномерная укладка на лотке', 'Партия помещена на удержание', technologist.id, today, 'open');
}

export default db;
