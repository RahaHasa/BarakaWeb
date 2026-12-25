import 'express-async-errors';
import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import connectDatabase from '../database/connection.js';

const app = express();
const db = await connectDatabase();
const port = process.env.PORT || 3001;
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('Production requires JWT_SECRET with at least 32 characters');
}
const jwtSecret = process.env.JWT_SECRET || 'baraka-development-secret-change-me';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, isActive: Boolean(user.is_active) });
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map(origin => origin.trim()).filter(Boolean);
const roleNames = { admin: 'Администратор', manager: 'Директор производства', technologist: 'Технолог', returns: 'Сотрудник по возвратам', otk: 'ОТК / журнал качества', sanitation: 'Сотрудник по дезинфекции', dryer: 'Сотрудник сушилки', shipping: 'Сотрудник отгрузки', operator: 'ОТК / журнал качества', laboratory: 'Технолог' };
const kazakhstanRegions = [
  'Абайская область', 'Акмолинская область', 'Актюбинская область', 'Алматинская область',
  'Атырауская область', 'Восточно-Казахстанская область', 'Жамбылская область',
  'Жетысуская область', 'Западно-Казахстанская область', 'Карагандинская область',
  'Костанайская область', 'Кызылординская область', 'Мангистауская область',
  'Павлодарская область', 'Северо-Казахстанская область', 'Туркестанская область',
  'Улытауская область', 'Астана', 'Алматы', 'Шымкент'
];
const allowedRoles = ['manager', 'technologist', 'returns', 'otk', 'sanitation', 'dryer', 'shipping'];
const fullAccessRoles = ['admin', 'manager', 'technologist'];
const returnsAllowedRoutes = [
  { path: '/api/auth/me', methods: ['GET'] },
  { path: '/api/regions', methods: ['GET'] },
  { path: '/api/warehouses', methods: ['GET', 'POST'] },
  { path: '/api/kurut-returns', methods: ['GET', 'POST'] }
];
function dateCode(date = new Date()) {
  return `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}${date.getFullYear()}`;
}
function isValidPartyNumber(number, rawMaterial) {
  if (!/^\d{10}$/.test(number)) return false;
  const suffix = Number(number.slice(-2));
  return rawMaterial === 'suzme' ? suffix >= 11 && suffix <= 19 : suffix >= 1 && suffix <= 9;
}
async function nextPartyNumber(rawMaterial, workDate) {
  const [year, month, day] = workDate.split('-').map(Number);
  const prefix = dateCode(new Date(year, month - 1, day));
  const base = rawMaterial === 'suzme' ? 11 : 1;
  const end = rawMaterial === 'suzme' ? 19 : 9;
  const numbers = (await db.prepare('SELECT number FROM parties WHERE is_demo=0 AND work_date=?').all(workDate))
    .filter(item => item.number.startsWith(prefix) && /^\d{2}$/.test(item.number.slice(-2)))
    .map(item => Number(item.number.slice(-2)))
    .filter(number => number >= base && number <= end);
  const next = numbers.length ? Math.max(...numbers) + 1 : base;
  if (next > end) throw new Error(`Для этой даты закончились номера партий (${String(base).padStart(2, '0')}–${end})`);
  return `${prefix}${String(next).padStart(2, '0')}`;
}

app.use((req, res, next) => db.runInRequestContext ? db.runInRequestContext(next) : next());
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.vary('Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigins.includes(origin)) return res.status(403).json({ message: 'Origin not allowed' });
    return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', async (_req, res) => res.json({ status: 'ok', service: 'baraka-control', database: db.dialect || 'sqlite' }));
async function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ message: 'Требуется авторизация' });
  let payload;
  try {
    payload = jwt.verify(header.slice(7), jwtSecret);
  } catch {
    return res.status(401).json({ message: 'Недействительный токен' });
  }
  const user = await db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(payload.id);
  if (!user) return res.status(401).json({ message: 'Пользователь не найден или заблокирован' });
  if (user.role === 'returns' && !returnsAllowedRoutes.some(route => route.path === req.path && route.methods.includes(req.method))) {
    return res.status(403).json({ message: 'Профилю сотрудника возвратов доступен только раздел возвратов' });
  }
  req.user = user;
  next();
}
function requireFullAccess(req, res, next) {
  if (!fullAccessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Доступ только для пользователей с полным доступом' });
  next();
}
function issueToken(user) { return jwt.sign({ id: user.id, role: user.role }, jwtSecret, { expiresIn: '8h' }); }
function isUniqueViolation(error) {
  return error.code === '23505' || error.code === 'SQLITE_CONSTRAINT_UNIQUE';
}
async function addNotification(actorId, title, message, link = null, workDate = null, recipientRole = null) {
  await db.prepare('INSERT INTO notifications (actor_id,recipient_role,title,message,link,work_date) VALUES (?,?,?,?,?,?)')
    .run(actorId, recipientRole, title, message, link, workDate);
}

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const user = await db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(email?.trim().toLowerCase());
  if (!user || !password || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ message: 'Неверный email или пароль' });
  res.json({ token: issueToken(user), user: publicUser(user) });
});
app.get('/api/auth/me', auth, async (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/notifications', auth, async (req, res) => {
  const rows = await db.prepare(`SELECT n.id,n.title,n.message,n.link,n.work_date as workDate,n.is_read as isRead,n.created_at as createdAt,u.name as actor
    FROM notifications n JOIN users u ON u.id=n.actor_id
    WHERE n.recipient_role IS NULL OR n.recipient_role=? OR n.actor_id=?
    ORDER BY n.created_at DESC LIMIT 50`).all(req.user.role, req.user.id);
  res.json({ notifications: rows, unread: rows.filter(item => !item.isRead).length });
});
app.post('/api/notifications/read', auth, async (req, res) => {
  await db.prepare('UPDATE notifications SET is_read=1 WHERE recipient_role IS NULL OR recipient_role=? OR actor_id=?').run(req.user.role, req.user.id);
  res.json({ message: 'Уведомления отмечены как прочитанные' });
});
app.get('/api/dashboard', auth, async (req, res) => {
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  const reports = await db.prepare(`SELECT r.id,r.type,r.status,r.payload_json,u.name as author,u.role,p.number as partyNumber,r.created_at as createdAt
    FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN parties p ON p.id=r.party_id
    WHERE r.work_date=? AND r.is_demo=0 ORDER BY r.created_at DESC`).all(selectedDate);
  const totals = reports.reduce((result, report) => {
    const data = JSON.parse(report.payload_json);
    result.reports += 1;
    result.submitted += ['submitted', 'accepted'].includes(report.status) ? 1 : 0;
    if (report.type === 'manager') {
      const actualOutput = [data.actualOutputKg, data.finishedKg].find(value => value !== undefined && value !== null && value !== '');
      if (actualOutput !== undefined && Number.isFinite(Number(actualOutput)) && Number(actualOutput) >= 0) {
        result.production += Number(actualOutput);
        result.productionReported = true;
      }
      const plannedOutput = Number(data.planKg);
      if (data.planKg !== undefined && data.planKg !== '' && Number.isFinite(plannedOutput) && plannedOutput > 0) {
        result.plannedProduction += plannedOutput;
      }
    }
    result.defects += Number(data.defectKg || data.rejectedKg || data.holdKg || 0);
    result.losses += Number(data.lossKg || data.productionLossKg || 0);
    result.downtime += Number(data.downtimeMinutes || data.stopDurationMinutes || 0);
    return result;
  }, { reports: 0, submitted: 0, production: 0, productionReported: false, plannedProduction: 0, defects: 0, losses: 0, downtime: 0 });
  const openCapa = (await db.prepare("SELECT COUNT(*) AS count FROM capa_actions c JOIN reports r ON r.id=c.report_id WHERE c.status != 'closed' AND r.work_date=? AND r.is_demo=0").get(selectedDate)).count;
  const parties = await db.prepare(`SELECT p.id,p.number,p.product,p.status,p.received_kg as receivedKg,
    p.work_date as workDate,p.created_at as createdAt,s.name as supplierName,s.collection_place as collectionPlace,
    CASE WHEN s.raw_material IN ('curd','suzme') THEN s.raw_material
      WHEN lower(p.product) LIKE '%суз%' THEN 'suzme' ELSE 'curd' END as rawMaterial,
    latestReport.type as lastEventType,latestReport.status as lastEventStatus,
    latestReport.comment as lastEventComment,latestAuthor.name as lastEventAuthor
    FROM parties p LEFT JOIN suppliers s ON s.id=p.supplier_id
    LEFT JOIN reports latestReport ON latestReport.id=(
      SELECT id FROM reports WHERE party_id=p.id AND is_demo=0 ORDER BY created_at DESC,id DESC LIMIT 1
    )
    LEFT JOIN users latestAuthor ON latestAuthor.id=latestReport.author_id
    WHERE p.work_date=? AND p.is_demo=0 ORDER BY p.created_at DESC`).all(selectedDate);
  const incoming = {
    curdKg: 0, curdDeliveries: 0, curdUnknownWeight: 0,
    suzmeKg: 0, suzmeDeliveries: 0, suzmeUnknownWeight: 0
  };
  for (const party of parties) {
    const materialKey = party.rawMaterial === 'suzme' ? 'suzme' : 'curd';
    incoming[`${materialKey}Deliveries`] += 1;
    if (party.receivedKg === null) incoming[`${materialKey}UnknownWeight`] += 1;
    else incoming[`${materialKey}Kg`] += party.receivedKg;
  }
  incoming.curdKg = Math.round(incoming.curdKg * 100) / 100;
  incoming.suzmeKg = Math.round(incoming.suzmeKg * 100) / 100;
  res.json({
    date: selectedDate,
    mode: 'real',
    totals,
    incoming,
    openCapa,
    roleNames,
    reports: reports.map(report => ({
      id: report.id,
      type: report.type,
      status: report.status,
      author: report.author,
      role: roleNames[report.role] || report.role,
      partyNumber: report.partyNumber,
      createdAt: report.createdAt,
      payload: JSON.parse(report.payload_json)
    })),
    parties
  });
});
app.get('/api/users', auth, requireFullAccess, async (_req, res) => res.json({ users: (await db.prepare('SELECT id,name,email,role,is_active,created_at FROM users ORDER BY created_at DESC').all()).map(publicUser) }));
app.post('/api/users', auth, requireFullAccess, async (req, res) => {
  const { name, email, password, role = 'technologist' } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) return res.status(400).json({ message: 'Имя, email и пароль от 8 символов обязательны' });
  if (!allowedRoles.includes(role)) return res.status(400).json({ message: 'Недопустимая роль' });
  try {
    const result = await db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name.trim(), email.trim().toLowerCase(), bcrypt.hashSync(password, 10), role);
    await addNotification(req.user.id, 'Добавлен сотрудник', `${req.user.name}: ${name.trim()} · ${roleNames[role] || role}`, 'users');
    res.status(201).json({ user: publicUser(await db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)) });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ message: 'Этот email уже зарегистрирован' });
    throw error;
  }
});
app.get('/api/parties', auth, async (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : null;
  const rawMaterial = ['curd', 'suzme'].includes(req.query.rawMaterial) ? req.query.rawMaterial : null;
  const conditions = ['p.is_demo=0']; const params = [];
  if (date) { conditions.push('p.work_date=?'); params.push(date); }
  const parties = await db.prepare(`SELECT p.id,p.number,p.product,p.status,p.supplier_id as supplierId,p.received_kg as receivedKg,
    s.name as supplierName,s.raw_material as rawMaterial,s.collection_place as collectionPlace,p.work_date as workDate,p.created_at as createdAt
    FROM parties p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE ${conditions.join(' AND ')} ORDER BY p.number`).all(...params);
  const filteredParties = rawMaterial ? parties.filter(({ number }) => rawMaterial === 'suzme'
    ? /^\d{8}1[1-9]$/.test(number)
    : /^\d{8}0[1-9]$/.test(number)) : parties;
  res.json({ parties: filteredParties });
});
app.get('/api/parties/:id/traceability', auth, async (req, res) => {
  const party = await db.prepare(`SELECT p.id,p.number,p.product,p.status,p.supplier_id as supplierId,p.received_kg as receivedKg,s.name as supplierName,s.collection_place as collectionPlace,p.work_date as workDate,
    creator.name as createdBy,p.created_at as createdAt
    FROM parties p JOIN users creator ON creator.id=p.created_by LEFT JOIN suppliers s ON s.id=p.supplier_id
    WHERE p.id=? AND p.is_demo=0`).get(req.params.id);
  if (!party) return res.status(404).json({ message: 'Партия не найдена' });
  const reports = (await db.prepare(`SELECT r.id,r.type,r.shift,r.status,r.work_date as workDate,
    r.payload_json as payload,r.comment,r.created_at as createdAt,r.updated_at as updatedAt,
    author.name as author,author.role,p.number as partyNumber
    FROM reports r JOIN users author ON author.id=r.author_id
    JOIN parties p ON p.id=r.party_id
    WHERE r.party_id=? AND r.is_demo=0 ORDER BY r.created_at ASC`).all(req.params.id))
    .map(report => ({ ...report, payload: JSON.parse(report.payload) }));
  const access = await db.prepare(`SELECT a.action,a.created_at as createdAt,u.name as user
    FROM report_access_log a JOIN users u ON u.id=a.user_id
    JOIN reports r ON r.id=a.report_id
    WHERE r.party_id=? ORDER BY a.created_at DESC LIMIT 100`).all(req.params.id);
  res.json({ party, reports, access });
});
app.get('/api/suppliers/ratings', auth, async (req, res) => {
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month : new Date().toISOString().slice(0, 7);
  const nextMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  const dailyRatings = await db.prepare(`SELECT s.id as supplierId,s.name as supplierName,s.raw_material as rawMaterial,
    p.work_date as workDate,COUNT(p.id) as deliveryCount,STRING_AGG(p.number || ' · ' || p.product, ', ') as parties,
    r.rating,ratedUser.name as ratedBy
    FROM parties p JOIN suppliers s ON s.id=p.supplier_id
    LEFT JOIN supplier_daily_ratings r ON r.supplier_id=s.id AND r.work_date=p.work_date
    LEFT JOIN users ratedUser ON ratedUser.id=r.rated_by
    WHERE p.is_demo=0 AND p.work_date>=? AND p.work_date<?
    GROUP BY s.id,p.work_date,r.rating,ratedUser.name
    ORDER BY LOWER(s.name),p.work_date DESC`).all(`${month}-01`, nextMonth);
  const summaryBySupplier = new Map();
  for (const row of dailyRatings) {
    if (!summaryBySupplier.has(row.supplierId)) summaryBySupplier.set(row.supplierId, {
      supplierId: row.supplierId, supplierName: row.supplierName, rawMaterial: row.rawMaterial,
      deliveryCount: 0, ratedDays: 0, ratingTotal: 0
    });
    const summary = summaryBySupplier.get(row.supplierId);
    summary.deliveryCount += row.deliveryCount;
    if (row.rating !== null) {
      summary.ratedDays += 1;
      summary.ratingTotal += row.rating;
    }
  }
  const summaries = [...summaryBySupplier.values()].map(summary => ({
    ...summary,
    averageRating: summary.ratedDays ? Math.round((summary.ratingTotal / summary.ratedDays) * 100) / 100 : null
  }));
  res.json({ month, dailyRatings, summaries });
});
app.get('/api/suppliers', auth, async (req, res) => {
  res.json({ suppliers: await db.prepare(`SELECT s.id,s.name,s.raw_material as rawMaterial,s.contact,s.note,s.collection_place as collectionPlace,s.created_at as createdAt,u.name as author
    FROM suppliers s JOIN users u ON u.id=s.created_by ORDER BY LOWER(s.name)`).all() });
});
app.post('/api/suppliers', auth, async (req, res) => {
  if (!fullAccessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Создавать поставщиков могут только пользователи с полным доступом' });
  const { name, rawMaterial = 'other', contact = '', note = '', collectionPlace = '' } = req.body;
  if (!name?.trim() || !collectionPlace?.trim() || !['curd', 'suzme', 'salt', 'packaging', 'other'].includes(rawMaterial)) return res.status(400).json({ message: 'Укажите название поставщика, сырьё и место приёмки' });
  const result = await db.prepare('INSERT INTO suppliers (name,raw_material,contact,note,collection_place,created_by) VALUES (?,?,?,?,?,?)').run(name.trim(), rawMaterial, contact.trim(), note.trim(), collectionPlace.trim(), req.user.id);
  await addNotification(req.user.id, 'Добавлен поставщик', `${req.user.name}: ${name.trim()}`, 'suppliers');
  res.status(201).json({ supplier: await db.prepare('SELECT id,name,raw_material as rawMaterial,contact,note,collection_place as collectionPlace FROM suppliers WHERE id=?').get(result.lastInsertRowid) });
});
app.patch('/api/suppliers/:id/daily-rating', auth, async (req, res) => {
  if (!['admin', 'manager', 'technologist'].includes(req.user.role)) return res.status(403).json({ message: 'Рейтинг поставщика может ставить только технолог или директор' });
  const supplierId = Number(req.params.id);
  const workDate = typeof req.body.workDate === 'string' ? req.body.workDate : '';
  const rating = Number(req.body.rating);
  if (!Number.isInteger(supplierId) || supplierId < 1) return res.status(400).json({ message: 'Некорректный номер поставщика' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(workDate)) return res.status(400).json({ message: 'Укажите дату поставки' });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ message: 'Рейтинг должен быть от 1 до 5' });
  const supplier = await db.prepare('SELECT id,name FROM suppliers WHERE id=?').get(supplierId);
  if (!supplier) return res.status(404).json({ message: 'Поставщик не найден' });
  const hasDelivery = await db.prepare('SELECT id FROM parties WHERE supplier_id=? AND work_date=? AND is_demo=0 LIMIT 1').get(supplierId, workDate);
  if (!hasDelivery) return res.status(404).json({ message: 'За эту дату у поставщика нет зарегистрированных поставок' });
  await db.prepare(`INSERT INTO supplier_daily_ratings (supplier_id,work_date,rating,rated_by)
    VALUES (?,?,?,?) ON CONFLICT(supplier_id,work_date) DO UPDATE SET
    rating=excluded.rating,rated_by=excluded.rated_by,updated_at=CURRENT_TIMESTAMP`).run(supplierId, workDate, rating, req.user.id);
  await addNotification(req.user.id, 'Оценена поставка', `${req.user.name}: ${supplier.name} · ${workDate} · ${rating}/5`, 'suppliers', workDate);
  res.json({ supplierId, workDate, rating, message: 'Оценка поставки сохранена' });
});
async function getSupplierDeletionPreview(supplierId) {
  const supplier = await db.prepare('SELECT id,name FROM suppliers WHERE id=?').get(supplierId);
  if (!supplier) return null;
  const partyRows = await db.prepare(`SELECT p.id,p.number,p.product,p.work_date AS workDate,
    r.id AS reportId,r.type AS reportType,r.work_date AS reportWorkDate,r.status AS reportStatus,u.name AS reportAuthor
    FROM parties p
    LEFT JOIN reports r ON r.party_id=p.id
    LEFT JOIN users u ON u.id=r.author_id
    WHERE p.supplier_id=?
    ORDER BY p.work_date DESC,p.number,r.work_date,r.created_at`).all(supplierId);
  const partiesById = new Map();
  for (const row of partyRows) {
    if (!partiesById.has(row.id)) partiesById.set(row.id, {
      id: row.id, number: row.number, product: row.product, workDate: row.workDate, reports: []
    });
    if (row.reportId !== null) partiesById.get(row.id).reports.push({
      id: row.reportId, type: row.reportType, workDate: row.reportWorkDate,
      status: row.reportStatus, author: row.reportAuthor
    });
  }
  const parties = [...partiesById.values()];
  const reportChildren = async table => (await db.prepare(`SELECT COUNT(*) AS count FROM ${table}
    WHERE report_id IN (SELECT r.id FROM reports r JOIN parties p ON p.id=r.party_id WHERE p.supplier_id=?)`).get(supplierId)).count;
  const totals = {
    parties: parties.length,
    reports: parties.reduce((sum, party) => sum + party.reports.length, 0),
    dailyRatings: (await db.prepare('SELECT COUNT(*) AS count FROM supplier_daily_ratings WHERE supplier_id=?').get(supplierId)).count,
    reportHistory: await reportChildren('report_history'),
    accessLogs: await reportChildren('report_access_log'),
    measurements: await reportChildren('measurements'),
    capaActions: await reportChildren('capa_actions')
  };
  return { supplier, parties, totals };
}
app.get('/api/suppliers/:id/deletion-preview', auth, async (req, res) => {
  if (!fullAccessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Удалять поставщиков могут только пользователи с полным доступом' });
  const supplierId = Number(req.params.id);
  if (!Number.isInteger(supplierId) || supplierId < 1) return res.status(400).json({ message: 'Некорректный номер поставщика' });
  const preview = await getSupplierDeletionPreview(supplierId);
  if (!preview) return res.status(404).json({ message: 'Поставщик не найден' });
  res.json(preview);
});
app.delete('/api/suppliers/:id', auth, async (req, res) => {
  if (!fullAccessRoles.includes(req.user.role)) return res.status(403).json({ message: 'Удалять поставщиков могут только пользователи с полным доступом' });
  if (req.body.confirm !== true) return res.status(400).json({ message: 'Для удаления поставщика и связанных данных требуется подтверждение' });
  const supplierId = Number(req.params.id);
  if (!Number.isInteger(supplierId) || supplierId < 1) return res.status(400).json({ message: 'Некорректный номер поставщика' });
  await db.exec('BEGIN IMMEDIATE');
  try {
    const preview = await getSupplierDeletionPreview(supplierId);
    if (!preview) {
      await db.exec('ROLLBACK');
      return res.status(404).json({ message: 'Поставщик не найден' });
    }
    await db.prepare('DELETE FROM supplier_daily_ratings WHERE supplier_id=?').run(supplierId);
    await db.prepare(`DELETE FROM report_access_log WHERE report_id IN
      (SELECT r.id FROM reports r JOIN parties p ON p.id=r.party_id WHERE p.supplier_id=?)`).run(supplierId);
    await db.prepare(`DELETE FROM report_history WHERE report_id IN
      (SELECT r.id FROM reports r JOIN parties p ON p.id=r.party_id WHERE p.supplier_id=?)`).run(supplierId);
    await db.prepare(`DELETE FROM measurements WHERE report_id IN
      (SELECT r.id FROM reports r JOIN parties p ON p.id=r.party_id WHERE p.supplier_id=?)`).run(supplierId);
    await db.prepare(`DELETE FROM capa_actions WHERE report_id IN
      (SELECT r.id FROM reports r JOIN parties p ON p.id=r.party_id WHERE p.supplier_id=?)`).run(supplierId);
    await db.prepare('DELETE FROM reports WHERE party_id IN (SELECT id FROM parties WHERE supplier_id=?)').run(supplierId);
    await db.prepare('DELETE FROM parties WHERE supplier_id=?').run(supplierId);
    await db.prepare('DELETE FROM suppliers WHERE id=?').run(supplierId);
    await db.exec('COMMIT');
    res.json({
      message: `Поставщик «${preview.supplier.name}» и связанные данные удалены`,
      deleted: preview.totals
    });
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
});
const canManageKurutReturns = user => fullAccessRoles.includes(user.role) || user.role === 'returns';
app.get('/api/regions', auth, async (req, res) => {
  if (!canManageKurutReturns(req.user)) return res.status(403).json({ message: 'Справочник регионов доступен только профилям, работающим с возвратами' });
  res.json({ regions: kazakhstanRegions });
});
app.get('/api/warehouses', auth, async (req, res) => {
  if (!canManageKurutReturns(req.user)) return res.status(403).json({ message: 'Справочник складов доступен только профилям, работающим с возвратами' });
  res.json({ warehouses: await db.prepare('SELECT id,name,region FROM warehouses ORDER BY region,LOWER(name)').all() });
});
app.post('/api/warehouses', auth, async (req, res) => {
  if (!canManageKurutReturns(req.user)) return res.status(403).json({ message: 'Добавлять склады могут только профили, работающие с возвратами' });
  const region = typeof req.body.region === 'string' ? req.body.region : '';
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!kazakhstanRegions.includes(region)) return res.status(400).json({ message: 'Выберите регион Казахстана из списка' });
  if (!name || name.length > 100) return res.status(400).json({ message: 'Введите название склада (не более 100 символов)' });
  try {
    const result = await db.prepare('INSERT INTO warehouses (region,name,created_by) VALUES (?,?,?)').run(region, name, req.user.id);
    res.status(201).json({ warehouse: await db.prepare('SELECT id,name,region FROM warehouses WHERE id=?').get(Number(result.lastInsertRowid)) });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ message: 'Такой склад уже добавлен для этого региона' });
    throw error;
  }
});
app.get('/api/kurut-returns', auth, async (req, res) => {
  if (!canManageKurutReturns(req.user)) return res.status(403).json({ message: 'Нет доступа к возвратам курта' });
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  const rows = await db.prepare(`SELECT r.id,r.work_date as workDate,r.packages_count as packagesCount,r.kurut_type as kurutType,
    r.return_reason as returnReason,
    r.batch_number as batchNumber,r.author_name as author,r.created_at as createdAt,r.submission_id as submissionId,
    w.id as warehouseId,w.name as warehouse,w.region as region
    FROM kurut_returns r LEFT JOIN warehouses w ON w.id=r.warehouse_id
    WHERE r.work_date=? ORDER BY r.created_at DESC,r.id`).all(date);
  const reportsByKey = new Map();
  for (const row of rows) {
    const key = row.submissionId || `legacy:${JSON.stringify([row.workDate,row.warehouseId,row.batchNumber,row.author,row.createdAt])}`;
    if (!reportsByKey.has(key)) reportsByKey.set(key, {
      id: key, workDate: row.workDate, batchNumber: row.batchNumber, author: row.author,
      createdAt: row.createdAt, warehouseId: row.warehouseId, warehouse: row.warehouse,
      region: row.region, items: [], totalQuantity: 0
    });
    const report = reportsByKey.get(key);
    report.items.push({ id: row.id, product: row.kurutType, quantity: row.packagesCount, reason: row.returnReason });
    report.totalQuantity += row.packagesCount;
  }
  const returns = [...reportsByKey.values()];
  res.json({ returns });
});
app.post('/api/kurut-returns', auth, async (req, res) => {
  if (!canManageKurutReturns(req.user)) return res.status(403).json({ message: 'Нет доступа к возвратам курта' });
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  const warehouseId = Number(req.body.warehouseId);
  const items = req.body.items;
  const batchNumber = typeof req.body.batchNumber === 'string' ? req.body.batchNumber.trim() : '';
  if (!Number.isSafeInteger(warehouseId) || warehouseId < 1 || !await db.prepare('SELECT id FROM warehouses WHERE id=?').get(warehouseId)) return res.status(400).json({ message: 'Выберите склад из справочника' });
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) return res.status(400).json({ message: 'Укажите хотя бы один товар' });
  if (!batchNumber || batchNumber.length > 100) return res.status(400).json({ message: 'Укажите номер партии (не более 100 символов)' });
  const normalizedItems = [];
  for (const item of items) {
    const product = typeof item.product === 'string' ? item.product.trim() : '';
    const reason = typeof item.reason === 'string' ? item.reason.trim() : '';
    const quantity = Number(item.quantity);
    if (!product || product.length > 150) return res.status(400).json({ message: 'Название товара обязательно и не должно превышать 150 символов' });
    if (!Number.isSafeInteger(quantity) || quantity < 1) return res.status(400).json({ message: `Укажите целое количество больше нуля для товара «${product}»` });
    if (!reason || reason.length > 500) return res.status(400).json({ message: `Укажите причину возврата для товара «${product}» (не более 500 символов)` });
    normalizedItems.push({ product, quantity, reason });
  }
  const submissionId = randomUUID();
  await db.exec('BEGIN IMMEDIATE');
  try {
    const insertReturn = await db.prepare(`INSERT INTO kurut_returns (work_date,packages_count,kurut_type,return_reason,batch_number,author_name,warehouse_id,submission_id)
      VALUES (?,?,?,?,?,?,?,?)`);
    const ids = [];
    for (const item of normalizedItems) {
      const result = await insertReturn.run(workDate, item.quantity, item.product, item.reason, batchNumber, req.user.name, warehouseId, submissionId);
      ids.push(Number(result.lastInsertRowid));
    }
    await db.exec('COMMIT');
    res.status(201).json({ id: submissionId, itemIds: ids, message: 'Отчёт по возврату сохранён' });
  } catch (error) {
    await db.exec('ROLLBACK');
    throw error;
  }
});
app.get('/api/parties/next-number', auth, async (req, res) => {
  const rawMaterial = req.query.rawMaterial === 'suzme' ? 'suzme' : 'curd';
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  res.json({ number: await nextPartyNumber(rawMaterial, workDate), rawMaterial, workDate });
});
app.post('/api/parties', auth, async (req, res) => {
  const rawMaterial = req.body.rawMaterial === 'suzme' ? 'suzme' : 'curd';
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  const number = req.body.number?.trim() || await nextPartyNumber(rawMaterial, workDate);
  const product = req.body.product || (rawMaterial === 'suzme' ? 'Сузме' : 'Творог');
  const supplierId = Number(req.body.supplierId);
  const receivedKg = Number(req.body.receivedKg);
  if (!Number.isInteger(supplierId)) return res.status(400).json({ message: 'Выберите поставщика для партии' });
  if (!Number.isFinite(receivedKg) || receivedKg <= 0) return res.status(400).json({ message: 'Укажите полученное количество сырья в килограммах больше нуля' });
  const supplier = await db.prepare('SELECT id,raw_material as rawMaterial FROM suppliers WHERE id=?').get(supplierId);
  if (!supplier) return res.status(400).json({ message: 'Выбранный поставщик не найден в справочнике' });
  if (supplier.rawMaterial !== rawMaterial) return res.status(400).json({ message: 'Выбранный поставщик зарегистрирован для другого вида сырья' });
  if (!isValidPartyNumber(number, rawMaterial)) {
    return res.status(400).json({ message: 'Номер партии должен быть в формате ДДММГГГГ01–09 для творога или ДДММГГГГ11–19 для сузме' });
  }
  if (await db.prepare('SELECT id FROM parties WHERE number=?').get(number)) {
    return res.status(409).json({ message: 'Такой номер партии уже существует. Обновите номер и повторите.' });
  }
  try {
    const result = await db.prepare('INSERT INTO parties (number,product,created_by,supplier_id,received_kg,work_date,is_demo) VALUES (?,?,?,?,?,?,0)').run(number.trim(), product, req.user.id, supplierId, receivedKg, workDate);
    await addNotification(req.user.id, 'Создана партия', `${req.user.name}: партия ${number.trim()} · ${product}`, 'parties', workDate);
    res.status(201).json({ party: await db.prepare('SELECT p.id,p.number,p.product,p.status,p.received_kg as receivedKg,s.name as supplierName FROM parties p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?').get(Number(result.lastInsertRowid)) });
  } catch (error) {
    if (isUniqueViolation(error) || error.code === 'ERR_SQLITE_ERROR') return res.status(409).json({ message: 'Такой номер партии уже существует. Обновите номер и повторите.' });
    throw error;
  }
});
app.delete('/api/parties/:id', auth, async (req, res) => {
  const party = await db.prepare('SELECT id,number FROM parties WHERE id=? AND is_demo=0').get(req.params.id);
  if (!party) return res.status(404).json({ message: 'Партия не найдена' });
  const linked = (await db.prepare('SELECT COUNT(*) AS count FROM reports WHERE party_id=? AND is_demo=0').get(party.id)).count;
  if (linked > 0) return res.status(409).json({ message: `Нельзя удалить партию: к ней привязано отчетов — ${linked}. Сначала удалите или завершите связанные отчеты.` });
  await db.prepare('DELETE FROM report_access_log WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  await db.prepare('DELETE FROM report_history WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  await db.prepare('DELETE FROM measurements WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  await db.prepare('DELETE FROM reports WHERE party_id=?').run(party.id);
  await db.prepare('DELETE FROM parties WHERE id=?').run(party.id);
  res.json({ message: `Партия ${party.number} удалена` });
});
app.get('/api/reports', auth, async (req, res) => {
  const conditions = []; const params = [];
  if (req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) { conditions.push('r.work_date=?'); params.push(req.query.date); }
  if (req.query.type) { conditions.push('r.type=?'); params.push(req.query.type); }
  if (req.query.status) { conditions.push('r.status=?'); params.push(req.query.status); }
  if (req.query.partyId) { conditions.push('r.party_id=?'); params.push(req.query.partyId); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const reports = (await db.prepare(`SELECT r.id,r.type,r.shift,r.status,r.payload_json as payload,r.comment,r.created_at as createdAt,r.updated_at as updatedAt,
    u.name as author,u.role,p.id as partyId,p.number as partyNumber FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN parties p ON p.id=r.party_id ${where ? `${where} AND` : 'WHERE'} r.is_demo=0 ORDER BY r.created_at DESC LIMIT 200`).all(...params))
    .map(report => ({ ...report, payload: JSON.parse(report.payload) }));
  const logAccess = await db.prepare('INSERT INTO report_access_log (report_id,user_id,action) VALUES (?,?,?)');
  for (const report of reports) await logAccess.run(report.id, req.user.id, 'opened');
  res.json({ reports });
});
app.post('/api/reports', auth, async (req, res) => {
  if (['admin', 'manager'].includes(req.user.role)) {
    return res.status(403).json({ message: 'Руководитель может просматривать и редактировать отчёты, но не создавать их' });
  }
  const { type, shift = 'day', status = 'draft', partyId = null, payload = {}, comment = '' } = req.body;
  const allowed = ['manager', 'technologist', 'otk', 'sanitation', 'dryer', 'shipping'];
  if (!allowed.includes(type) || !['day', 'night'].includes(shift) || !['draft', 'submitted'].includes(status)) return res.status(400).json({ message: 'Некорректный тип отчёта, смена или статус' });
  const roleType = { admin: 'manager', manager: 'manager', technologist: 'technologist', otk: 'otk', operator: 'otk', sanitation: 'sanitation', dryer: 'dryer', shipping: 'shipping', laboratory: 'technologist' }[req.user.role];
  if (type !== roleType && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ message: 'Эта форма недоступна для вашей роли' });
  if (type === 'technologist') {
    const phValues = [payload.ph, payload.mixPh].filter(value => value !== undefined && value !== '').map(Number);
    if (!phValues.length || phValues.some(value => !Number.isFinite(value) || value < 4.3 || value > 4.9)) {
      return res.status(400).json({ message: 'pH должен быть в диапазоне от 4,3 до 4,9' });
    }
  }
  if (payload.partyNumber && !isValidPartyNumber(payload.partyNumber, payload.rawMaterial)) {
    return res.status(400).json({ message: 'Номер партии должен соответствовать выбранному сырью: творог 01–09, сузме 11–19' });
  }
  if (type === 'shipping' && payload.otkStatus && ['Удерживается', 'Отклонён'].includes(payload.otkStatus) && payload.finalResult === 'Отгружено') {
    return res.status(409).json({ message: 'Нельзя отгрузить партию со статусом ОТК «Удерживается» или «Отклонён»' });
  }
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  const selectedParty = partyId ? await db.prepare('SELECT id,number FROM parties WHERE id=? AND work_date=? AND is_demo=0').get(partyId, workDate) : null;
  if (partyId && !selectedParty) return res.status(400).json({ message: 'Выбранная партия не найдена в базе за дату смены' });
  const linkedParty = selectedParty?.id || (payload.partyNumber ? (await db.prepare('SELECT id FROM parties WHERE number=? AND work_date=? AND is_demo=0').get(payload.partyNumber, workDate))?.id : null);
  if (!linkedParty) return res.status(400).json({ message: 'Отчёт можно создать только для партии из базы' });
  const result = await db.prepare('INSERT INTO reports (type,author_id,party_id,shift,status,payload_json,comment,is_demo,work_date) VALUES (?,?,?,?,?,?,?,?,?)').run(type, req.user.id, linkedParty, shift, status, JSON.stringify(payload), comment, 0, workDate);
  const reportId = result.lastInsertRowid;
  await db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(reportId, req.user.id, 'created', JSON.stringify(payload));
  await addNotification(req.user.id, 'Отправлен отчёт', `${req.user.name}: ${roleNames[type] || type} · партия ${payload.partyNumber || '—'}`, 'reports', workDate);
  if (Array.isArray(payload.measurements)) {
    const insert = await db.prepare('INSERT INTO measurements (report_id,name,value,unit,measured_at,sampling_point,instrument_id,min_value,max_value,result) VALUES (?,?,?,?,?,?,?,?,?,?)');
    for (const measurement of payload.measurements) {
      await insert.run(reportId, measurement.name, Number(measurement.value), measurement.unit, measurement.measuredAt || new Date().toISOString(), measurement.samplingPoint || null, measurement.instrumentId || null, measurement.minValue ?? null, measurement.maxValue ?? null, measurement.result || 'not_evaluated');
    }
  }
  res.status(201).json({ id: reportId, message: 'Отчёт сохранён' });
});
app.patch('/api/reports/:id', auth, async (req, res) => {
  const existing = await db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Отчёт не найден' });
  if (!fullAccessRoles.includes(req.user.role) && existing.author_id !== req.user.id) return res.status(403).json({ message: 'Изменять отчёт может только автор или пользователь с полным доступом' });
  const nextStatus = req.body.status || existing.status;
  const nextPayload = req.body.payload || JSON.parse(existing.payload_json);
  await db.prepare('UPDATE reports SET status=?,payload_json=?,comment=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(nextStatus, JSON.stringify(nextPayload), req.body.comment ?? existing.comment, existing.id);
  await db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(existing.id, req.user.id, 'updated', JSON.stringify(nextPayload));
  await addNotification(req.user.id, 'Изменён отчёт', `${req.user.name}: отчёт №${existing.id} обновлён`, 'reports', existing.work_date);
  res.json({ message: 'Изменения сохранены в истории' });
});
app.get('/api/reports/:id/history', auth, async (req, res) => res.json({ history: (await db.prepare('SELECT h.id,h.action,h.payload_json as payload,h.created_at as createdAt,u.name as changedBy FROM report_history h JOIN users u ON u.id=h.changed_by WHERE h.report_id=? ORDER BY h.created_at DESC').all(req.params.id)).map(item => ({ ...item, payload: JSON.parse(item.payload) })) }));
app.post('/api/capa', auth, async (req, res) => {
  const { reportId, description, stage, quantity, causeAssumed, immediateAction, responsibleId, dueDate } = req.body;
  if (!reportId || !description?.trim()) return res.status(400).json({ message: 'Отчёт и описание отклонения обязательны' });
  const result = await db.prepare('INSERT INTO capa_actions (report_id,description,stage,quantity,cause_assumed,immediate_action,responsible_id,due_date) VALUES (?,?,?,?,?,?,?,?)').run(reportId, description.trim(), stage || null, quantity || null, causeAssumed || null, immediateAction || null, responsibleId || null, dueDate || null);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Корректирующее действие создано' });
});
app.patch('/api/users/:id', auth, requireFullAccess, async (req, res) => {
  const { name, email, password, role, isActive } = req.body;
  if (role && !allowedRoles.includes(role) && role !== 'admin') return res.status(400).json({ message: 'Недопустимая роль' });
  if (email !== undefined && !email.trim()) return res.status(400).json({ message: 'Email не может быть пустым' });
  if (password !== undefined && password && password.length < 8) return res.status(400).json({ message: 'Пароль должен содержать минимум 8 символов' });
  try {
    const user = await db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ message: 'Пользователь не найден' });
    await db.prepare(`UPDATE users SET
      name=COALESCE(?, name),
      email=COALESCE(?, email),
      password_hash=COALESCE(?, password_hash),
      role=COALESCE(?, role),
      is_active=COALESCE(?, is_active)
      WHERE id=?`).run(
      name?.trim() || null,
      email?.trim().toLowerCase() || null,
      password ? bcrypt.hashSync(password, 10) : null,
      role || null,
      isActive === undefined ? null : Number(Boolean(isActive)),
      req.params.id
    );
    await addNotification(req.user.id, 'Изменён сотрудник', `${req.user.name}: обновлены данные ${name?.trim() || user.name}`, 'users');
    res.json({ message: 'Данные сотрудника и пароль обновлены' });
  } catch (error) {
    if (isUniqueViolation(error)) return res.status(409).json({ message: 'Такой email уже используется другим пользователем' });
    throw error;
  }
});

if (process.env.NODE_ENV === 'production') {
  const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(frontendDist));
  app.get('*', async (_req, res) => res.sendFile(path.join(frontendDist, 'index.html')));
}
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: 'Внутренняя ошибка сервера' });
});
app.listen(port, () => console.log(`Baraka API listening on http://localhost:${port}`));
