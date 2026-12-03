import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../database/db.js';

const app = express();
const port = process.env.PORT || 3001;
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)) {
  throw new Error('Production requires JWT_SECRET with at least 32 characters');
}
const jwtSecret = process.env.JWT_SECRET || 'baraka-development-secret-change-me';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, isActive: Boolean(user.is_active) });
const roleNames = { admin: 'Администратор', manager: 'Директор производства', technologist: 'Технолог', otk: 'ОТК / журнал качества', sanitation: 'Сотрудник по дезинфекции', dryer: 'Сотрудник сушилки', shipping: 'Сотрудник отгрузки', operator: 'ОТК / журнал качества', laboratory: 'Технолог' };
const allowedRoles = ['manager', 'technologist', 'otk', 'sanitation', 'dryer', 'shipping'];
function isDemoRequest(req) { return req.headers['x-data-mode'] === 'demo'; }
function modeFilter(req, column = 'is_demo') { return `${column}=${isDemoRequest(req) ? 1 : 0}`; }
function dateCode(date = new Date()) {
  return `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}${date.getFullYear()}`;
}
function isValidPartyNumber(number, rawMaterial) {
  if (!/^\d{10}$/.test(number)) return false;
  const suffix = Number(number.slice(-2));
  return rawMaterial === 'suzme' ? suffix >= 11 && suffix <= 19 : suffix >= 1 && suffix <= 9;
}
function nextPartyNumber(rawMaterial, demo, workDate) {
  const [year, month, day] = workDate.split('-').map(Number);
  const prefix = dateCode(new Date(year, month - 1, day));
  const base = rawMaterial === 'suzme' ? 11 : 1;
  const end = rawMaterial === 'suzme' ? 19 : 9;
  const numbers = db.prepare(`SELECT number FROM parties WHERE is_demo=? AND work_date=? AND number GLOB ?`).all(demo ? 1 : 0, workDate, `${prefix}[0-9][0-9]`)
    .map(item => Number(item.number.slice(-2)))
    .filter(number => number >= base && number <= end);
  const next = numbers.length ? Math.max(...numbers) + 1 : base;
  if (next > end) throw new Error(`Для этой даты закончились номера партий (${String(base).padStart(2, '0')}–${end})`);
  return `${prefix}${String(next).padStart(2, '0')}`;
}

app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'baraka-control', database: 'sqlite' }));
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ message: 'Требуется авторизация' });
  try {
    const payload = jwt.verify(header.slice(7), jwtSecret);
    const user = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(payload.id);
    if (!user) return res.status(401).json({ message: 'Пользователь не найден или заблокирован' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: 'Недействительный токен' });
  }
}
function onlyAdmin(req, res, next) {
  if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ message: 'Доступ только для руководителя' });
  next();
}
function issueToken(user) { return jwt.sign({ id: user.id, role: user.role }, jwtSecret, { expiresIn: '8h' }); }
function addNotification(actorId, title, message, link = null, workDate = null, recipientRole = null) {
  db.prepare('INSERT INTO notifications (actor_id,recipient_role,title,message,link,work_date) VALUES (?,?,?,?,?,?)')
    .run(actorId, recipientRole, title, message, link, workDate);
}

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(email?.trim());
  if (!user || !password || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ message: 'Неверный email или пароль' });
  res.json({ token: issueToken(user), user: publicUser(user) });
});
app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/notifications', auth, (req, res) => {
  const rows = db.prepare(`SELECT n.id,n.title,n.message,n.link,n.work_date as workDate,n.is_read as isRead,n.created_at as createdAt,u.name as actor
    FROM notifications n JOIN users u ON u.id=n.actor_id
    WHERE n.recipient_role IS NULL OR n.recipient_role=? OR n.actor_id=?
    ORDER BY n.created_at DESC LIMIT 50`).all(req.user.role, req.user.id);
  res.json({ notifications: rows, unread: rows.filter(item => !item.isRead).length });
});
app.post('/api/notifications/read', auth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE recipient_role IS NULL OR recipient_role=? OR actor_id=?').run(req.user.role, req.user.id);
  res.json({ message: 'Уведомления отмечены как прочитанные' });
});
app.get('/api/dashboard', auth, (req, res) => {
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  const reports = db.prepare(`SELECT r.id,r.type,r.status,r.payload_json,u.name as author,u.role,p.number as partyNumber,r.created_at as createdAt
    FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN parties p ON p.id=r.party_id
    WHERE r.work_date=? AND r.is_demo=0 ORDER BY r.created_at DESC`).all(selectedDate);
  const totals = reports.reduce((result, report) => {
    const data = JSON.parse(report.payload_json);
    result.reports += 1;
    result.submitted += ['submitted', 'accepted'].includes(report.status) ? 1 : 0;
    result.production += Number(data.actualOutputKg || data.finishedKg || data.netMassKg || 0);
    result.defects += Number(data.defectKg || data.rejectedKg || data.holdKg || 0);
    result.losses += Number(data.lossKg || data.productionLossKg || 0);
    result.downtime += Number(data.downtimeMinutes || data.stopDurationMinutes || 0);
    return result;
  }, { reports: 0, submitted: 0, production: 0, defects: 0, losses: 0, downtime: 0 });
  const openCapa = db.prepare("SELECT COUNT(*) AS count FROM capa_actions c JOIN reports r ON r.id=c.report_id WHERE c.status != 'closed' AND r.work_date=? AND r.is_demo=0").get(selectedDate).count;
  const parties = db.prepare(`SELECT id,number,product,status,created_at as createdAt FROM parties
    WHERE work_date=? AND is_demo=0 ORDER BY created_at DESC`).all(selectedDate);
  res.json({
    date: selectedDate,
    mode: 'real',
    totals,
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
app.get('/api/journals', auth, (_req, res) => res.json({ journals: db.prepare('SELECT id,code,title,description,category FROM journals WHERE is_active = 1 ORDER BY id').all() }));
app.get('/api/journals/:id/entries', auth, (req, res) => {
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : null;
  const entries = db.prepare(`SELECT e.id,e.shift_date as shiftDate,e.batch_number as batchNumber,e.status,e.data_json as data,e.note,e.created_at as createdAt,u.name as author
    FROM journal_entries e JOIN users u ON u.id=e.author_id WHERE e.journal_id=? AND ${modeFilter(req, 'e.is_demo')} ${selectedDate ? 'AND e.shift_date=?' : ''} ORDER BY e.created_at DESC`).all(...(selectedDate ? [req.params.id, selectedDate] : [req.params.id]))
    .map((entry) => ({ ...entry, data: JSON.parse(entry.data) }));
  res.json({ entries });
});
app.post('/api/journals/:id/entries', auth, (req, res) => {
  const journal = db.prepare('SELECT id FROM journals WHERE id = ? AND is_active = 1').get(req.params.id);
  if (!journal) return res.status(404).json({ message: 'Журнал не найден' });
  const { shiftDate, batchNumber, status = 'draft', data = {}, note = '' } = req.body;
  if (!shiftDate || !['draft', 'submitted'].includes(status)) return res.status(400).json({ message: 'Дата смены и корректный статус обязательны' });
  const result = db.prepare(`INSERT INTO journal_entries (journal_id,author_id,shift_date,batch_number,status,data_json,note,is_demo) VALUES (?,?,?,?,?,?,?,?)`)
    .run(journal.id, req.user.id, shiftDate, batchNumber || null, status, JSON.stringify(data), note, isDemoRequest(req) ? 1 : 0);
  addNotification(req.user.id, 'Сохранена сменная запись', `${req.user.name}: журнал №${journal.id} · партия ${batchNumber || '—'}`, 'journals', shiftDate);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Запись сохранена' });
});
app.get('/api/users', auth, onlyAdmin, (_req, res) => res.json({ users: db.prepare('SELECT id,name,email,role,is_active,created_at FROM users ORDER BY created_at DESC').all().map(publicUser) }));
app.post('/api/users', auth, onlyAdmin, (req, res) => {
  const { name, email, password, role = 'technologist' } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) return res.status(400).json({ message: 'Имя, email и пароль от 8 символов обязательны' });
  if (!allowedRoles.includes(role)) return res.status(400).json({ message: 'Недопустимая роль' });
  try {
    const result = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name.trim(), email.trim(), bcrypt.hashSync(password, 10), role);
    addNotification(req.user.id, 'Добавлен сотрудник', `${req.user.name}: ${name.trim()} · ${roleNames[role] || role}`, 'users');
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ message: 'Этот email уже зарегистрирован' });
    throw error;
  }
});
app.get('/api/parties', auth, (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : null;
  const rawMaterial = ['curd', 'suzme'].includes(req.query.rawMaterial) ? req.query.rawMaterial : null;
  const conditions = ['p.is_demo=0']; const params = [];
  if (date) { conditions.push('p.work_date=?'); params.push(date); }
  if (rawMaterial) conditions.push(rawMaterial === 'suzme' ? "length(p.number)=10 AND p.number GLOB '*1[1-9]'" : "length(p.number)=10 AND p.number GLOB '*0[1-9]'");
  const parties = db.prepare(`SELECT p.id,p.number,p.product,p.status,p.supplier_id as supplierId,s.name as supplierName,p.work_date as workDate,p.created_at as createdAt FROM parties p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE ${conditions.join(' AND ')} ORDER BY p.number`).all(...params);
  res.json({ parties });
});
app.get('/api/parties/:id/traceability', auth, (req, res) => {
  const party = db.prepare(`SELECT p.id,p.number,p.product,p.status,p.supplier_id as supplierId,s.name as supplierName,p.work_date as workDate,
    creator.name as createdBy,p.created_at as createdAt
    FROM parties p JOIN users creator ON creator.id=p.created_by LEFT JOIN suppliers s ON s.id=p.supplier_id
    WHERE p.id=? AND p.is_demo=0`).get(req.params.id);
  if (!party) return res.status(404).json({ message: 'Партия не найдена' });
  const reports = db.prepare(`SELECT r.id,r.type,r.shift,r.status,r.work_date as workDate,
    r.payload_json as payload,r.comment,r.created_at as createdAt,r.updated_at as updatedAt,
    author.name as author,author.role,p.number as partyNumber
    FROM reports r JOIN users author ON author.id=r.author_id
    JOIN parties p ON p.id=r.party_id
    WHERE r.party_id=? AND r.is_demo=0 ORDER BY r.created_at ASC`).all(req.params.id)
    .map(report => ({ ...report, payload: JSON.parse(report.payload) }));
  const access = db.prepare(`SELECT a.action,a.created_at as createdAt,u.name as user
    FROM report_access_log a JOIN users u ON u.id=a.user_id
    JOIN reports r ON r.id=a.report_id
    WHERE r.party_id=? ORDER BY a.created_at DESC LIMIT 100`).all(req.params.id);
  res.json({ party, reports, access });
});
app.get('/api/suppliers', auth, (req, res) => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  res.json({ suppliers: db.prepare(`SELECT s.id,s.name,s.raw_material as rawMaterial,s.work_date as workDate,s.contact,s.note,s.collection_place as collectionPlace,s.rating,s.rating_note as ratingNote,s.created_at as createdAt,u.name as author
    FROM suppliers s JOIN users u ON u.id=s.created_by WHERE s.work_date=? ORDER BY s.created_at DESC`).all(date) });
});
app.post('/api/suppliers', auth, (req, res) => {
  if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ message: 'Создавать поставщиков может только директор или администратор' });
  const { name, rawMaterial = 'other', contact = '', note = '', collectionPlace = 'Основная точка приёмки' } = req.body;
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  if (!name?.trim() || !['curd', 'suzme', 'salt', 'packaging', 'other'].includes(rawMaterial)) return res.status(400).json({ message: 'Название и вид сырья обязательны' });
  const result = db.prepare('INSERT INTO suppliers (name,raw_material,work_date,contact,note,collection_place,created_by) VALUES (?,?,?,?,?,?,?)').run(name.trim(), rawMaterial, workDate, contact.trim(), note.trim(), collectionPlace.trim() || 'Основная точка приёмки', req.user.id);
  addNotification(req.user.id, 'Добавлен поставщик', `${req.user.name}: ${name.trim()} · ${workDate}`, 'suppliers', workDate);
  res.status(201).json({ supplier: db.prepare('SELECT id,name,raw_material as rawMaterial,work_date as workDate,contact,note,collection_place as collectionPlace,rating,rating_note as ratingNote FROM suppliers WHERE id=?').get(result.lastInsertRowid) });
});
app.patch('/api/suppliers/:id/rating', auth, (req, res) => {
  if (!['admin', 'manager', 'technologist'].includes(req.user.role)) return res.status(403).json({ message: 'Рейтинг поставщика может ставить только технолог или директор' });
  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ message: 'Рейтинг должен быть от 1 до 5' });
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id=?').get(req.params.id);
  if (!supplier) return res.status(404).json({ message: 'Поставщик не найден' });
  const ratingNote = String(req.body.ratingNote || '').trim();
  db.prepare('UPDATE suppliers SET rating=?,rating_note=? WHERE id=?').run(rating, ratingNote, req.params.id);
  addNotification(req.user.id, 'Оценён поставщик', `${req.user.name}: рейтинг ${rating}/5 поставщика №${req.params.id}`, 'suppliers');
  res.json({ supplier: db.prepare('SELECT id,name,rating,rating_note as ratingNote FROM suppliers WHERE id=?').get(req.params.id) });
});
app.delete('/api/suppliers/:id', auth, (req, res) => {
  if (!['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ message: 'Удалять поставщиков может только директор или администратор' });
  const result = db.prepare('DELETE FROM suppliers WHERE id=?').run(req.params.id);
  if (!result.changes) return res.status(404).json({ message: 'Поставщик не найден' });
  res.json({ message: 'Поставщик удалён' });
});
app.get('/api/parties/next-number', auth, (req, res) => {
  const rawMaterial = req.query.rawMaterial === 'suzme' ? 'suzme' : 'curd';
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : new Date().toISOString().slice(0, 10);
  res.json({ number: nextPartyNumber(rawMaterial, false, workDate), rawMaterial, workDate });
});
app.post('/api/parties', auth, (req, res) => {
  const rawMaterial = req.body.rawMaterial === 'suzme' ? 'suzme' : 'curd';
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  const number = req.body.number?.trim() || nextPartyNumber(rawMaterial, false, workDate);
  const product = req.body.product || (rawMaterial === 'suzme' ? 'Сузме' : 'Творог');
  const supplierId = Number(req.body.supplierId);
  if (!Number.isInteger(supplierId)) return res.status(400).json({ message: 'Выберите поставщика для партии' });
  const supplier = db.prepare('SELECT id FROM suppliers WHERE id=? AND work_date=?').get(supplierId, workDate);
  if (!supplier) return res.status(400).json({ message: 'Выбранный поставщик не найден за эту дату' });
  if (!isDemoRequest(req) && !isValidPartyNumber(number, rawMaterial)) {
    return res.status(400).json({ message: 'Номер партии должен быть в формате ДДММГГГГ01–09 для творога или ДДММГГГГ11–19 для сузме' });
  }
  if (db.prepare('SELECT id FROM parties WHERE number=?').get(number)) {
    return res.status(409).json({ message: 'Такой номер партии уже существует. Обновите номер и повторите.' });
  }
  try {
    const result = db.prepare('INSERT INTO parties (number,product,created_by,supplier_id,work_date,is_demo) VALUES (?,?,?,?,?,0)').run(number.trim(), product, req.user.id, supplierId, workDate);
    addNotification(req.user.id, 'Создана партия', `${req.user.name}: партия ${number.trim()} · ${product}`, 'parties', workDate);
    res.status(201).json({ party: db.prepare('SELECT p.id,p.number,p.product,p.status,s.name as supplierName FROM parties p JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?').get(Number(result.lastInsertRowid)) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE' || error.code === 'ERR_SQLITE_ERROR') return res.status(409).json({ message: 'Такой номер партии уже существует. Обновите номер и повторите.' });
    throw error;
  }
});
app.delete('/api/parties/:id', auth, (req, res) => {
  const party = db.prepare('SELECT id,number FROM parties WHERE id=? AND is_demo=0').get(req.params.id);
  if (!party) return res.status(404).json({ message: 'Партия не найдена' });
  const linked = db.prepare('SELECT COUNT(*) AS count FROM reports WHERE party_id=? AND is_demo=0').get(party.id).count;
  if (linked > 0) return res.status(409).json({ message: `Нельзя удалить партию: к ней привязано отчетов — ${linked}. Сначала удалите или завершите связанные отчеты.` });
  db.prepare('DELETE FROM report_access_log WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  db.prepare('DELETE FROM report_history WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  db.prepare('DELETE FROM measurements WHERE report_id IN (SELECT id FROM reports WHERE party_id=?)').run(party.id);
  db.prepare('DELETE FROM reports WHERE party_id=?').run(party.id);
  db.prepare('DELETE FROM parties WHERE id=?').run(party.id);
  res.json({ message: `Партия ${party.number} удалена` });
});
app.get('/api/reports', auth, (req, res) => {
  const conditions = []; const params = [];
  if (req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) { conditions.push('r.work_date=?'); params.push(req.query.date); }
  if (req.query.type) { conditions.push('r.type=?'); params.push(req.query.type); }
  if (req.query.status) { conditions.push('r.status=?'); params.push(req.query.status); }
  if (req.query.partyId) { conditions.push('r.party_id=?'); params.push(req.query.partyId); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  conditions.push('r.is_demo=0');
  const reports = db.prepare(`SELECT r.id,r.type,r.shift,r.status,r.payload_json as payload,r.comment,r.created_at as createdAt,r.updated_at as updatedAt,
    u.name as author,u.role,p.id as partyId,p.number as partyNumber FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN parties p ON p.id=r.party_id ${where ? `${where} AND` : 'WHERE'} ${modeFilter(req, 'r.is_demo')} ORDER BY r.created_at DESC LIMIT 200`).all(...params)
    .map(report => ({ ...report, payload: JSON.parse(report.payload) }));
  const logAccess = db.prepare('INSERT INTO report_access_log (report_id,user_id,action) VALUES (?,?,?)');
  reports.forEach(report => logAccess.run(report.id, req.user.id, 'opened'));
  res.json({ reports });
});
app.post('/api/reports', auth, (req, res) => {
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
  if (!isDemoRequest(req) && payload.partyNumber && !isValidPartyNumber(payload.partyNumber, payload.rawMaterial)) {
    return res.status(400).json({ message: 'Номер партии должен соответствовать выбранному сырью: творог 01–09, сузме 11–19' });
  }
  if (type === 'shipping' && payload.otkStatus && ['Удерживается', 'Отклонён'].includes(payload.otkStatus) && payload.finalResult === 'Отгружено') {
    return res.status(409).json({ message: 'Нельзя отгрузить партию со статусом ОТК «Удерживается» или «Отклонён»' });
  }
  const workDate = /^\d{4}-\d{2}-\d{2}$/.test(req.body.workDate || '') ? req.body.workDate : new Date().toISOString().slice(0, 10);
  const selectedParty = partyId ? db.prepare('SELECT id,number FROM parties WHERE id=? AND work_date=? AND is_demo=0').get(partyId, workDate) : null;
  if (partyId && !selectedParty) return res.status(400).json({ message: 'Выбранная партия не найдена в базе за дату смены' });
  const linkedParty = selectedParty?.id || (payload.partyNumber ? db.prepare('SELECT id FROM parties WHERE number=? AND work_date=? AND is_demo=0').get(payload.partyNumber, workDate)?.id : null);
  if (!linkedParty) return res.status(400).json({ message: 'Отчёт можно создать только для партии из базы' });
  const result = db.prepare('INSERT INTO reports (type,author_id,party_id,shift,status,payload_json,comment,is_demo,work_date) VALUES (?,?,?,?,?,?,?,?,?)').run(type, req.user.id, linkedParty, shift, status, JSON.stringify(payload), comment, 0, workDate);
  const reportId = result.lastInsertRowid;
  db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(reportId, req.user.id, 'created', JSON.stringify(payload));
  addNotification(req.user.id, 'Отправлен отчёт', `${req.user.name}: ${roleNames[type] || type} · партия ${payload.partyNumber || '—'}`, 'reports', workDate);
  if (Array.isArray(payload.measurements)) {
    const insert = db.prepare('INSERT INTO measurements (report_id,name,value,unit,measured_at,sampling_point,instrument_id,min_value,max_value,result) VALUES (?,?,?,?,?,?,?,?,?,?)');
    payload.measurements.forEach(measurement => insert.run(reportId, measurement.name, Number(measurement.value), measurement.unit, measurement.measuredAt || new Date().toISOString(), measurement.samplingPoint || null, measurement.instrumentId || null, measurement.minValue ?? null, measurement.maxValue ?? null, measurement.result || 'not_evaluated'));
  }
  res.status(201).json({ id: reportId, message: 'Отчёт сохранён' });
});
app.patch('/api/reports/:id', auth, (req, res) => {
  const existing = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Отчёт не найден' });
  if (!['admin', 'manager'].includes(req.user.role) && existing.author_id !== req.user.id) return res.status(403).json({ message: 'Изменять отчёт может только автор или руководитель' });
  const nextStatus = req.body.status || existing.status;
  const nextPayload = req.body.payload || JSON.parse(existing.payload_json);
  db.prepare('UPDATE reports SET status=?,payload_json=?,comment=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(nextStatus, JSON.stringify(nextPayload), req.body.comment ?? existing.comment, existing.id);
  db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(existing.id, req.user.id, 'updated', JSON.stringify(nextPayload));
  addNotification(req.user.id, 'Изменён отчёт', `${req.user.name}: отчёт №${existing.id} обновлён`, 'reports', existing.work_date);
  res.json({ message: 'Изменения сохранены в истории' });
});
app.get('/api/reports/:id/history', auth, (req, res) => res.json({ history: db.prepare('SELECT h.id,h.action,h.payload_json as payload,h.created_at as createdAt,u.name as changedBy FROM report_history h JOIN users u ON u.id=h.changed_by WHERE h.report_id=? ORDER BY h.created_at DESC').all(req.params.id).map(item => ({ ...item, payload: JSON.parse(item.payload) })) }));
app.post('/api/capa', auth, (req, res) => {
  const { reportId, description, stage, quantity, causeAssumed, immediateAction, responsibleId, dueDate } = req.body;
  if (!reportId || !description?.trim()) return res.status(400).json({ message: 'Отчёт и описание отклонения обязательны' });
  const result = db.prepare('INSERT INTO capa_actions (report_id,description,stage,quantity,cause_assumed,immediate_action,responsible_id,due_date) VALUES (?,?,?,?,?,?,?,?)').run(reportId, description.trim(), stage || null, quantity || null, causeAssumed || null, immediateAction || null, responsibleId || null, dueDate || null);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Корректирующее действие создано' });
});
app.patch('/api/users/:id', auth, onlyAdmin, (req, res) => {
  const { name, email, password, role, isActive } = req.body;
  if (role && !allowedRoles.includes(role) && role !== 'admin') return res.status(400).json({ message: 'Недопустимая роль' });
  if (email !== undefined && !email.trim()) return res.status(400).json({ message: 'Email не может быть пустым' });
  if (password !== undefined && password && password.length < 8) return res.status(400).json({ message: 'Пароль должен содержать минимум 8 символов' });
  try {
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
    if (!user) return res.status(404).json({ message: 'Пользователь не найден' });
    db.prepare(`UPDATE users SET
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
    addNotification(req.user.id, 'Изменён сотрудник', `${req.user.name}: обновлены данные ${name?.trim() || user.name}`, 'users');
    res.json({ message: 'Данные сотрудника и пароль обновлены' });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ message: 'Такой email уже используется другим пользователем' });
    throw error;
  }
});

if (process.env.NODE_ENV === 'production') {
  const frontendDist = path.join(__dirname, '..', 'frontend', 'dist');
  app.use(express.static(frontendDist));
  app.get('*', (_req, res) => res.sendFile(path.join(frontendDist, 'index.html')));
}
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ message: 'Внутренняя ошибка сервера' });
});
app.listen(port, () => console.log(`Baraka API listening on http://localhost:${port}`));
