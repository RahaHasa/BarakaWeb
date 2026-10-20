import express from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../database/db.js';

const app = express();
const port = process.env.PORT || 3001;
const jwtSecret = process.env.JWT_SECRET || 'baraka-development-secret-change-me';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, isActive: Boolean(user.is_active) });
const roleNames = { admin: 'Руководитель цеха', manager: 'Руководитель цеха', technologist: 'Технолог', otk: 'ОТК-оператор', sanitation: 'Сотрудник по дезинфекции', dryer: 'Сотрудник сушилки', shipping: 'Сотрудник отгрузки', operator: 'ОТК-оператор', laboratory: 'Технолог' };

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

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(email?.trim());
  if (!user || !password || !bcrypt.compareSync(password, user.password_hash)) return res.status(401).json({ message: 'Неверный email или пароль' });
  res.json({ token: issueToken(user), user: publicUser(user) });
});
app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.get('/api/dashboard', auth, (_req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const reports = db.prepare("SELECT type,status,payload_json FROM reports WHERE substr(created_at,1,10)=?").all(today);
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
  const openCapa = db.prepare("SELECT COUNT(*) AS count FROM capa_actions WHERE status != 'closed'").get().count;
  res.json({ date: today, totals, openCapa, roleNames });
});
app.get('/api/journals', auth, (_req, res) => res.json({ journals: db.prepare('SELECT id,code,title,description,category FROM journals WHERE is_active = 1 ORDER BY id').all() }));
app.get('/api/journals/:id/entries', auth, (req, res) => {
  const entries = db.prepare(`SELECT e.id,e.shift_date as shiftDate,e.batch_number as batchNumber,e.status,e.data_json as data,e.note,e.created_at as createdAt,u.name as author
    FROM journal_entries e JOIN users u ON u.id=e.author_id WHERE e.journal_id=? ORDER BY e.created_at DESC`).all(req.params.id)
    .map((entry) => ({ ...entry, data: JSON.parse(entry.data) }));
  res.json({ entries });
});
app.post('/api/journals/:id/entries', auth, (req, res) => {
  const journal = db.prepare('SELECT id FROM journals WHERE id = ? AND is_active = 1').get(req.params.id);
  if (!journal) return res.status(404).json({ message: 'Журнал не найден' });
  const { shiftDate, batchNumber, status = 'draft', data = {}, note = '' } = req.body;
  if (!shiftDate || !['draft', 'submitted'].includes(status)) return res.status(400).json({ message: 'Дата смены и корректный статус обязательны' });
  const result = db.prepare(`INSERT INTO journal_entries (journal_id,author_id,shift_date,batch_number,status,data_json,note) VALUES (?,?,?,?,?,?,?)`)
    .run(journal.id, req.user.id, shiftDate, batchNumber || null, status, JSON.stringify(data), note);
  res.status(201).json({ id: result.lastInsertRowid, message: 'Запись сохранена' });
});
app.get('/api/users', auth, onlyAdmin, (_req, res) => res.json({ users: db.prepare('SELECT id,name,email,role,is_active,created_at FROM users ORDER BY created_at DESC').all().map(publicUser) }));
app.post('/api/users', auth, onlyAdmin, (req, res) => {
  const { name, email, password, role = 'technologist' } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 8) return res.status(400).json({ message: 'Имя, email и пароль от 8 символов обязательны' });
  if (!['manager', 'technologist', 'otk', 'sanitation', 'dryer', 'shipping'].includes(role)) return res.status(400).json({ message: 'Недопустимая роль' });
  try {
    const result = db.prepare('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)')
      .run(name.trim(), email.trim(), bcrypt.hashSync(password, 10), role);
    res.status(201).json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid)) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ message: 'Этот email уже зарегистрирован' });
    throw error;
  }
});
app.get('/api/parties', auth, (_req, res) => res.json({ parties: db.prepare("SELECT id,number,product,status,created_at as createdAt FROM parties ORDER BY id DESC LIMIT 100").all() }));
app.post('/api/parties', auth, (req, res) => {
  const { number, product = 'Био-курт' } = req.body;
  if (!number?.trim()) return res.status(400).json({ message: 'Номер партии обязателен' });
  try {
    const result = db.prepare('INSERT INTO parties (number,product,created_by) VALUES (?,?,?)').run(number.trim(), product, req.user.id);
    res.status(201).json({ party: db.prepare('SELECT id,number,product,status FROM parties WHERE id=?').get(result.lastInsertRowid) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ message: 'Такая партия уже существует' });
    throw error;
  }
});
app.get('/api/reports', auth, (req, res) => {
  const conditions = []; const params = [];
  if (req.query.type) { conditions.push('r.type=?'); params.push(req.query.type); }
  if (req.query.status) { conditions.push('r.status=?'); params.push(req.query.status); }
  if (req.query.partyId) { conditions.push('r.party_id=?'); params.push(req.query.partyId); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const reports = db.prepare(`SELECT r.id,r.type,r.shift,r.status,r.payload_json as payload,r.comment,r.created_at as createdAt,r.updated_at as updatedAt,
    u.name as author,p.number as partyNumber FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN parties p ON p.id=r.party_id ${where} ORDER BY r.created_at DESC LIMIT 200`).all(...params)
    .map(report => ({ ...report, payload: JSON.parse(report.payload) }));
  res.json({ reports });
});
app.post('/api/reports', auth, (req, res) => {
  const { type, shift = 'day', status = 'draft', partyId = null, payload = {}, comment = '' } = req.body;
  const allowed = ['manager', 'technologist', 'otk', 'sanitation', 'dryer', 'shipping'];
  if (!allowed.includes(type) || !['day', 'night'].includes(shift) || !['draft', 'submitted'].includes(status)) return res.status(400).json({ message: 'Некорректный тип отчёта, смена или статус' });
  const roleType = { admin: 'manager', manager: 'manager', technologist: 'technologist', otk: 'otk', operator: 'otk', sanitation: 'sanitation', dryer: 'dryer', shipping: 'shipping', laboratory: 'technologist' }[req.user.role];
  if (type !== roleType && !['admin', 'manager'].includes(req.user.role)) return res.status(403).json({ message: 'Эта форма недоступна для вашей роли' });
  if (type === 'shipping' && payload.otkStatus && ['Удерживается', 'Отклонён'].includes(payload.otkStatus) && payload.finalResult === 'Отгружено') {
    return res.status(409).json({ message: 'Нельзя отгрузить партию со статусом ОТК «Удерживается» или «Отклонён»' });
  }
  const result = db.prepare('INSERT INTO reports (type,author_id,party_id,shift,status,payload_json,comment) VALUES (?,?,?,?,?,?,?)').run(type, req.user.id, partyId, shift, status, JSON.stringify(payload), comment);
  const reportId = result.lastInsertRowid;
  db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(reportId, req.user.id, 'created', JSON.stringify(payload));
  if (Array.isArray(payload.measurements)) {
    const insert = db.prepare('INSERT INTO measurements (report_id,name,value,unit,measured_at,sampling_point,instrument_id,min_value,max_value,result) VALUES (?,?,?,?,?,?,?,?,?,?)');
    payload.measurements.forEach(measurement => insert.run(reportId, measurement.name, Number(measurement.value), measurement.unit, measurement.measuredAt || new Date().toISOString(), measurement.samplingPoint || null, measurement.instrumentId || null, measurement.minValue ?? null, measurement.maxValue ?? null, measurement.result || 'not_evaluated'));
  }
  res.status(201).json({ id: reportId, message: 'Отчёт сохранён' });
});
app.patch('/api/reports/:id', auth, (req, res) => {
  const existing = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!existing) return res.status(404).json({ message: 'Отчёт не найден' });
  if (req.user.role !== 'admin' && existing.author_id !== req.user.id) return res.status(403).json({ message: 'Изменять отчёт может только автор или руководитель' });
  const nextStatus = req.body.status || existing.status;
  const nextPayload = req.body.payload || JSON.parse(existing.payload_json);
  db.prepare('UPDATE reports SET status=?,payload_json=?,comment=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(nextStatus, JSON.stringify(nextPayload), req.body.comment ?? existing.comment, existing.id);
  db.prepare('INSERT INTO report_history (report_id,changed_by,action,payload_json) VALUES (?,?,?,?)').run(existing.id, req.user.id, 'updated', JSON.stringify(nextPayload));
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
  const { role, isActive } = req.body;
  if (role && !Object.keys({ admin: 1, technologist: 1, operator: 1, laboratory: 1 }).includes(role)) return res.status(400).json({ message: 'Недопустимая роль' });
  db.prepare('UPDATE users SET role = COALESCE(?, role), is_active = COALESCE(?, is_active) WHERE id = ?').run(role || null, isActive === undefined ? null : Number(Boolean(isActive)), req.params.id);
  res.json({ message: 'Пользователь обновлён' });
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
