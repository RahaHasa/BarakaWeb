import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowRight, BarChart3, Bell, Box, Check, ChevronDown,
  ClipboardCheck, Factory, FileText, FlaskConical, LayoutDashboard, LogIn, LogOut,
  CalendarDays, Download, Eye, EyeOff, Menu, PackageCheck, Plus, Settings2, ShieldCheck, Truck, UserRound, Users as UsersIcon, X
} from 'lucide-react';
import './styles.css';
import logo from './photo/baraka.jpeg';

const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const apiFetch = (path, options) => window.fetch(`${API_BASE_URL}${path}`, options);

const stages = [
  ['Приёмка сырья', ClipboardCheck, 'Проверка поставщика, творога и сузмы'],
  ['ОТК сырья', ShieldCheck, 'Температура, внешний вид и документы'],
  ['Посол и смешивание', FlaskConical, 'Рецептура, соль и прослеживаемость'],
  ['Формовка', Box, 'Вес, размер и целостность формы'],
  ['Сушка', Activity, 'Температура, влажность и время'],
  ['Упаковка на отправку', PackageCheck, 'Маркировка и подготовка партии'],
  ['Доставка в цех', Truck, 'Передача партии и документы'],
  ['Вакуумация', Settings2, 'Герметичность и вакуумная упаковка'],
  ['ОТК упаковки', Check, 'Финальная проверка упаковки'],
  ['Склад', Factory, 'Приёмка готовой продукции и отгрузка']
];
const roleNames = { admin: 'Руководитель цеха', manager: 'Руководитель цеха', technologist: 'Технолог', returns: 'Сотрудник по возвратам', otk: 'ОТК-оператор', operator: 'ОТК-оператор', sanitation: 'Сотрудник по дезинфекции', dryer: 'Сотрудник сушилки', shipping: 'Сотрудник отгрузки', laboratory: 'Технолог' };
const fullAccessRoles = ['admin', 'manager', 'technologist'];
const statusNames = { draft: 'Черновик', submitted: 'Отправлен', approved: 'Одобрен', rejected: 'Отклонён', accepted: 'Принят', returned: 'Возвращён', in_progress: 'В работе' };
const pagePaths = {
  overview: '/main',
  parties: '/main/parties',
  process: '/main/process',
  suppliers: '/main/suppliers',
  quality: '/main/quality',
  'kurut-returns': '/main/kurut-returns',
  reports: '/main/reports',
  users: '/main/users',
  'reports-all': '/main/reports-all',
  settings: '/main/settings'
};
const pageByPath = Object.fromEntries(Object.entries(pagePaths).map(([page, path]) => [path, page]));
pageByPath['/main/overview'] = 'overview';
const kurutProductGroups = [
  { title: 'Bio Qurt', products: ['Bio Qurt штучный 1000 г в пакете', 'Bio Qurt Baraka 40 г', 'Bio Qurt Baraka 90 г «Батон»', 'Bio Qurt Baraka 90 г круглый', 'Bio Qurt Baraka 90 г сжатый'] },
  { title: 'Premium', products: ['Premium 70 г копчёный', 'Premium 70 г молочный', 'Premium mini 50 г копчёный', 'Premium mini 50 г молочный', 'Premium «Ромашка смайлик» 40 г', 'Premium «Ромашка смайлик» 40 г копчёный'] },
  { title: 'Super Qurt', products: ['Super Qurt 30 г копчёный', 'Super Qurt 30 г молочный', 'Super Qurt 60 г молочный', 'Super Qurt 60 г с перцем'] }
];
const excelColors = { navy: 'FF174A6E', blue: 'FF2F75A5', paleBlue: 'FFE8F2F8', stripe: 'FFF5F9FC', green: 'FFE4F1E5', border: 'FFD7E3EB', white: 'FFFFFFFF', text: 'FF29495D', muted: 'FF58788C' };
function styleExcelSheet(sheet, { columnWidths = [], sectionRows = [], headerRows = [], metadataRows = [], totalRows = [], numberColumns = [] } = {}) {
  const columnCount = Math.max(sheet.columnCount, 1);
  columnWidths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  sheet.mergeCells(1, 1, 1, columnCount);
  sheet.mergeCells(2, 1, 2, columnCount);
  sectionRows.forEach(rowNumber => sheet.mergeCells(rowNumber, 1, rowNumber, columnCount));
  sheet.properties.defaultRowHeight = 22;
  sheet.properties.tabColor = { argb: excelColors.blue };
  sheet.views = [{ state: 'frozen', ySplit: 2 }];
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  sheet.headerFooter.oddFooter = '&LBaraka&CСтраница &P из &N&RВнутренний отчёт';
  sheet.eachRow((row, rowNumber) => {
    row.height = rowNumber === 1 ? 34 : rowNumber === 2 ? 25 : 24;
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      const isTitle = rowNumber === 1;
      const isSubtitle = rowNumber === 2;
      const isSection = sectionRows.includes(rowNumber);
      const isHeader = headerRows.includes(rowNumber);
      const isMetadata = metadataRows.includes(rowNumber) && (columnNumber === 1 || columnNumber === 3);
      const isTotal = totalRows.includes(rowNumber);
      const isStriped = !isTitle && !isSubtitle && !isSection && !isHeader && !isMetadata && !isTotal && rowNumber % 2 === 0;
      cell.font = {
        name: 'Aptos',
        size: isTitle ? 16 : isSubtitle ? 11 : isHeader || isSection || isTotal || isMetadata ? 10 : 10,
        bold: isTitle || isSubtitle || isHeader || isSection || isTotal || isMetadata,
        color: { argb: isTitle || isHeader || isSection ? excelColors.white : isSubtitle ? excelColors.navy : excelColors.text }
      };
      cell.alignment = { vertical: 'middle', horizontal: numberColumns.includes(columnNumber) ? 'right' : 'left', wrapText: true };
      cell.border = { bottom: { style: 'thin', color: { argb: excelColors.border } } };
      if (isTitle) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.navy } };
      else if (isSubtitle) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.paleBlue } };
      else if (isSection || isHeader) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.blue } };
      else if (isTotal) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.green } };
      else if (isMetadata) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.paleBlue } };
      else if (isStriped) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: excelColors.stripe } };
      if (numberColumns.includes(columnNumber)) cell.numFmt = '#,##0';
    });
  });
}
async function createExcelWorkbook(subject) {
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Baraka';
  workbook.subject = subject;
  workbook.created = new Date();
  return workbook;
}
function formatExcelDate(date) {
  const parsedDate = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsedDate.getTime()) ? date : parsedDate.toLocaleDateString('ru-RU');
}
function safeExcelFilenamePart(value) {
  return String(value).replace(/[<>:"/\\|?*\p{C}]/gu, '').replace(/\s+/g, '_').slice(0, 40);
}
async function downloadExcelWorkbook(workbook, filename) {
  const buffer = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Brand({ light = false }) {
  return <div className={`brand ${light ? 'brand-light' : ''}`}><img className="brand-logo" src={logo} alt="Барака" /></div>;
}

function Home({ onLogin }) {
  return <main className="public-home">
    <header className="public-header"><Brand /><nav><a href="#about">О компании</a><a href="#process">Производство</a><a href="#quality">Качество</a></nav><button className="button outline" onClick={onLogin}><LogIn size={16} /> Войти в систему</button></header>
    <section className="hero-section"><div className="hero-copy"><span className="eyebrow">ТОО «БАРАКА» · С 2014 ГОДА</span><h1>Стабильное<br /><em>качество.</em><br />Каждый день.</h1><p>Производим натуральные продукты и контролируем каждый этап — от приёмки сырья до готовой упаковки.</p><button className="button primary large-button" onClick={onLogin}>Рабочая система <ArrowRight size={17} /></button></div><div className="hero-visual"><div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-product"><span>БАРАКА</span><b>TRADITION<br />& QUALITY</b><i>since 2014</i></div><div className="hero-stamp">100%<small>КОНТРОЛЬ<br />КАЧЕСТВА</small></div></div></section>
    <section className="trust-strip"><div><strong>10</strong><span>этапов<br />контроля</span></div><div><strong>1</strong><span>цепочка<br />производства</span></div><div><strong>100%</strong><span>прослеживаемость<br />партий</span></div><div><strong>18</strong><span>лет<br />производства</span></div></section>
    <section className="public-section" id="about"><div className="section-heading"><span className="eyebrow">НАШ ПОДХОД</span><h2>Порядок в каждом<br /><em>процессе.</em></h2></div><div className="feature-grid"><article><span className="feature-number">01</span><ShieldCheck size={26} /><h3>Контроль качества</h3><p>Каждая партия проходит обязательные проверки по внутренним стандартам и плану ХАССП.</p></article><article><span className="feature-number">02</span><FileText size={26} /><h3>Связанные отчёты</h3><p>Отчёты сотрудников привязаны к партии и сохраняют историю производственных этапов.</p></article><article><span className="feature-number">03</span><Truck size={26} /><h3>Полная прослеживаемость</h3><p>От поставщика сырья до склада готовой продукции — история каждой партии под рукой.</p></article></div></section>
    <section className="process-public" id="process"><div className="section-heading"><span className="eyebrow">ПРОИЗВОДСТВЕННЫЙ ЦИКЛ</span><h2>От сырья<br /><em>до склада.</em></h2></div><div className="public-stage-line">{stages.map(([name, Icon], i) => <div key={name}><span>{String(i + 1).padStart(2, '0')}</span><Icon size={19} /><b>{name}</b></div>)}</div></section>
    <footer className="public-footer"><Brand light /><span>© 2026 ТОО «БАРАКА» · Система производственного контроля</span><button onClick={onLogin}>Вход для сотрудников <ArrowRight size={15} /></button></footer>
  </main>;
}

function Login({ onAuth, onBack }) {
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const submit = async event => {
    event.preventDefault(); setLoading(true); setError('');
    try {
      const response = await apiFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) });
      const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Ошибка входа');
      onAuth(data.user, data.token);
    } catch (requestError) { setError(requestError.message); } finally { setLoading(false); }
  };
  return <main className="login-page"><div className="login-image"><Brand light /><div><span className="eyebrow">ЗАКРЫТАЯ РАБОЧАЯ СИСТЕМА</span><h1>Контроль<br /><em>в каждом продукте.</em></h1><p>Для сотрудников ТОО «БАРАКА»</p></div><button className="back-link" onClick={onBack}>← Вернуться на сайт</button></div><div className="login-card"><span className="eyebrow">ВХОД ДЛЯ СОТРУДНИКОВ</span><h2>Добро пожаловать</h2><p>Войдите с рабочими данными, чтобы открыть смену.</p><form onSubmit={submit}><label>Рабочий email<input required type="email" placeholder="name@baraka.kz" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label><label>Пароль<div className="password-field"><input required type={showPassword ? 'text' : 'password'} placeholder="Введите пароль" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /><button type="button" className="password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label>{error && <div className="form-error">{error}</div>}<button className="button primary full" disabled={loading}>{loading ? 'Проверяем данные...' : 'Войти в систему'} <ArrowRight size={17} /></button></form><div className="login-security"><ShieldCheck size={16} /><span>Доступ создаёт только администратор.<br />Регистрация сотрудников закрыта.</span></div></div></main>;
}

function Sidebar({ active, setActive, user, onLogout, open, onClose }) {
  const navigate = page => { setActive(page); onClose(); };
  const returnsOnly = user.role === 'returns';
  return <>
    <div className={`sidebar-backdrop ${open ? 'visible' : ''}`} onClick={onClose} />
    <aside className={`sidebar ${open ? 'mobile-open' : ''}`}>
      <div className="sidebar-header"><Brand /><button className="sidebar-close" onClick={onClose}><X size={20} /></button></div>
      <div className="side-label">РАБОЧЕЕ МЕСТО</div>
      <nav>
        {!returnsOnly && <>
          <button className={active === 'overview' ? 'active' : ''} onClick={() => navigate('overview')}><LayoutDashboard size={18} /> Главная</button>
          <button className={active === 'parties' ? 'active' : ''} onClick={() => navigate('parties')}><Box size={18} /> Партии и связь</button>
          <button className={active === 'process' ? 'active' : ''} onClick={() => navigate('process')}><Factory size={18} /> Этапы производства</button>
          <button className={active === 'reports' ? 'active' : ''} onClick={() => navigate('reports')}><FileText size={18} /> Мои отчёты</button>
          <button className={active === 'suppliers' ? 'active' : ''} onClick={() => navigate('suppliers')}><Truck size={18} /> Поставщики</button>
          <button className={active === 'quality' ? 'active' : ''} onClick={() => navigate('quality')}><ShieldCheck size={18} /> Качество / ОТК</button>
        </>}
        {['admin', 'manager', 'technologist', 'returns'].includes(user.role) && <button className={active === 'kurut-returns' ? 'active' : ''} onClick={() => navigate('kurut-returns')}><PackageCheck size={18} /> Возврат курта</button>}
        {fullAccessRoles.includes(user.role) && <>
          <div className="side-label admin-label">УПРАВЛЕНИЕ</div>
          <button className={active === 'users' ? 'active' : ''} onClick={() => navigate('users')}><UsersIcon size={18} /> Сотрудники</button>
          <button className={active === 'reports-all' ? 'active' : ''} onClick={() => navigate('reports-all')}><BarChart3 size={18} /> Все отчёты</button>
          <button className={active === 'settings' ? 'active' : ''} onClick={() => navigate('settings')}><Settings2 size={18} /> Настройки</button>
        </>}
      </nav>
      <div className="side-bottom">
        <div className="profile"><div className="avatar">{user.name.slice(0, 2)}</div><div><b>{user.name}</b><small>{roleNames[user.role]}</small></div><ChevronDown size={15} /></div>
        <button className="logout" onClick={onLogout}><LogOut size={16} /> Выйти из системы</button>
      </div>
    </aside>
  </>;
}

function Header({ title, user, token, onMenu, selectedDate, onDateChange, setActive }) {
  const displayDate = new Date(`${selectedDate}T00:00:00`).toLocaleDateString('ru-RU', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const load = () => apiFetch('/api/notifications', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()).then(data => { setNotifications(data.notifications || []); setUnread(data.unread || 0); });
  useEffect(() => {
    if (user.role === 'returns') return;
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [token, user.role]);
  const markRead = async () => { await apiFetch('/api/notifications/read', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }); setUnread(0); setNotifications(items => items.map(item => ({ ...item, isRead: 1 }))); };
  const openLink = link => { if (link) setActive(link); setOpen(false); };
  return <header className="topbar"><div><button className="mobile-menu" onClick={onMenu} aria-label="Открыть меню"><Menu size={21} /></button><h1>{title}</h1><span className="date-label">{displayDate}</span></div><div className="top-actions"><label className="header-calendar" title="Выбрать дату"><CalendarDays size={17} /><input type="date" value={selectedDate} onChange={event => onDateChange(event.target.value)} /></label>{user.role !== 'returns' && <div className="notification-wrap"><button className="icon-btn" type="button" onClick={() => { setOpen(value => !value); if (!open) markRead(); }} aria-label="Уведомления"><Bell size={18} />{unread > 0 && <i />}</button>{open && <div className="notification-panel"><div className="notification-head"><b>Уведомления</b><span>{notifications.length}</span></div>{notifications.length ? notifications.map(item => <button type="button" className={`notification-item ${item.isRead ? '' : 'unread'}`} key={item.id} onClick={() => openLink(item.link)}><span className="notification-dot" /><div><b>{item.title}</b><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString('ru-RU')}</small></div></button>) : <p className="notification-empty">Новых изменений пока нет.</p>}</div>}</div>}<div className="top-user"><div className="avatar">{user.name.slice(0, 2)}</div><span>{user.name}</span><ChevronDown size={15} /></div></div></header>;
}

function Overview({ setActive, token, selectedDate }) {
  const [dashboard, setDashboard] = useState(null);
  useEffect(() => { apiFetch(`/api/dashboard?date=${selectedDate}`, { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()).then(setDashboard); }, [token, selectedDate]);
  const totals = dashboard?.totals || {};
  const incoming = dashboard?.incoming || {};
  const submitted = totals.submitted || 0;
  const productionReported = Boolean(totals.productionReported);
  const plannedProduction = Number(totals.plannedProduction || 0);
  const productionPercent = productionReported && plannedProduction > 0
    ? `${Math.round(Number(totals.production || 0) / plannedProduction * 100)}%`
    : '—';
  const formatKg = value => Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return <>
    <div className="welcome">
      <div><span className="eyebrow">БИО-ЦЕХ · ВЫБРАННАЯ ДАТА {selectedDate}</span><h2>Панель руководителя</h2><p>Фактическая картина приёмки и производства за выбранный день.</p></div>
      <button className="button primary" onClick={() => setActive('reports')}><Plus size={17} /> Заполнить отчёт</button>
    </div>
    <div className="metric-grid">
      <Metric icon={ClipboardCheck} label="Отчёты сотрудников" value={`${submitted} / 5`} trend="Отправлены за выбранную дату" tone="green" />
      <Metric icon={Check} label="Выполнение плана" value={productionPercent} trend={productionPercent === '—' ? 'Нет данных для расчёта' : 'Факт к плану из отчёта'} tone="blue" />
      <Metric icon={Activity} label="Выпуск продукции" value={productionReported ? `${Number(totals.production).toLocaleString('ru-RU')} кг` : '—'} trend={productionReported ? 'Из отчёта руководителя' : 'Нет отчёта о выпуске'} tone="orange" />
      <Metric icon={ShieldCheck} label="Открытые корректирующие действия" value={dashboard?.openCapa ?? 0} trend="Требуют решения" tone="red" />
    </div>
    <section className="card incoming-summary">
      <div className="incoming-summary-head"><div><span className="eyebrow">ФАКТИЧЕСКАЯ ПРИЁМКА</span><h3>Получено сырья за день</h3></div><span>{selectedDate}</span></div>
      <div className="incoming-summary-grid">
        <article className="incoming-total curd-total">
          <span>Творог</span><strong>{formatKg(incoming.curdKg)} кг</strong>
          <small>{incoming.curdDeliveries || 0} поставок{incoming.curdUnknownWeight ? ` · вес не указан у ${incoming.curdUnknownWeight}` : ''}</small>
        </article>
        <article className="incoming-total suzme-total">
          <span>Сузьме</span><strong>{formatKg(incoming.suzmeKg)} кг</strong>
          <small>{incoming.suzmeDeliveries || 0} поставок{incoming.suzmeUnknownWeight ? ` · вес не указан у ${incoming.suzmeUnknownWeight}` : ''}</small>
        </article>
      </div>
    </section>
    <div className="content-grid">
      <section className="card process-card">
        <div className="card-head"><div><span className="eyebrow">ОТЧЁТЫ И ЭТАПЫ ИЗ БД</span><h3>Что произошло за день</h3></div></div>
        <div className="process-list">
          {(dashboard?.reports || []).map(report => <div className="process-item" key={report.id}>
            <div className="stage-icon done"><Check size={17} /></div>
            <div className="stage-copy"><b>{reportTitles[report.type] || report.type} · {report.author}</b><small>Партия {report.partyNumber || '—'} · {statusNames[report.status] || report.status}</small></div>
            <span className="status-badge"><i />{statusNames[report.status] || report.status}</span>
          </div>)}
          {!dashboard?.reports?.length && <p className="empty-state">За выбранную дату отчётов нет.</p>}
        </div>
      </section>
      <section className="card incoming-list-card">
        <div className="card-head"><div><span className="eyebrow">ПОСТАВЩИКИ И ПАРТИИ</span><h3>Приёмка и события</h3></div><FileText size={17} color="#789184" /></div>
        {(dashboard?.parties || []).map(party => <article className="incoming-party" key={party.id}>
          <div className={`incoming-party-mark ${party.rawMaterial}`}><PackageCheck size={16} /></div>
          <div className="incoming-party-info">
            <div className="incoming-party-title"><b>{party.product}</b><span>{party.receivedKg === null ? 'Вес не указан' : `${formatKg(party.receivedKg)} кг`}</span></div>
            <small>{party.supplierName || 'Поставщик не указан'} · партия {party.number}</small>
            <small>Место: {party.collectionPlace || 'не указано'}</small>
            <div className="incoming-event">
              <b>{party.lastEventType ? reportTitles[party.lastEventType] || party.lastEventType : 'Приёмка сырья'}</b>
              <span>{party.lastEventType ? `${statusNames[party.lastEventStatus] || party.lastEventStatus} · ${party.lastEventAuthor}` : 'Партия зарегистрирована; производственный отчёт ещё не отправлен'}</span>
              {party.lastEventComment && <small>Примечание: {party.lastEventComment}</small>}
            </div>
          </div>
        </article>)}
        {!dashboard?.parties?.length && <p className="empty-state">За выбранную дату поставок нет.</p>}
      </section>
    </div>
  </>;
}
function Metric({ icon: Icon, label, value, trend, tone }) { return <div className="metric"><div className={`metric-icon ${tone}`}><Icon size={19} /></div><span>{label}</span><strong>{value}</strong><small className={tone === 'red' ? 'alert' : ''}>{trend}</small></div>; }

function Parties({ token, selectedDate }) {
  const [parties, setParties] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [trace, setTrace] = useState(null);
  const [form, setForm] = useState({ rawMaterial: 'curd', product: 'Творог', receivedKg: '' });
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const numberRequest = useRef(0);
  const headers = { Authorization: `Bearer ${token}` };
  const material = { curd: 'Творог', suzme: 'Сузме' };
  const availableSuppliers = suppliers.filter(supplier => supplier.rawMaterial === form.rawMaterial);
  const load = async () => {
    const response = await apiFetch(`/api/parties?date=${selectedDate}`, { headers });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Не удалось загрузить партии');
    setParties(data.parties || []);
  };
  useEffect(() => { load().catch(error => setNotice(error.message)); setTrace(null); }, [token, selectedDate]);
  useEffect(() => {
    apiFetch('/api/suppliers', { headers }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось загрузить поставщиков');
      setSuppliers(data.suppliers || []);
    }).catch(error => setNotice(error.message));
  }, [token]);
  useEffect(() => {
    const requestId = ++numberRequest.current;
    const rawMaterial = form.rawMaterial;
    apiFetch(`/api/parties/next-number?date=${selectedDate}&rawMaterial=${rawMaterial}`, { headers })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Не удалось получить номер партии');
        if (requestId === numberRequest.current && data.number) {
          setForm(current => current.rawMaterial === rawMaterial ? { ...current, number: String(data.number) } : current);
        }
      })
      .catch(error => setNotice(error.message));
  }, [token, selectedDate, form.rawMaterial, parties.length]);
  const create = async event => {
    event.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      const response = await apiFetch('/api/parties', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, workDate: selectedDate })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось создать партию');
      setForm(current => ({ ...current, receivedKg: '' }));
      setNotice(`Партия ${data.party.number} сохранена: ${data.party.receivedKg} кг`);
      await load();
    } catch (error) {
      setNotice(error.message || 'Сервер недоступен. Проверьте запуск backend.');
    } finally {
      setSaving(false);
    }
  };
  const openTrace = async id => {
    try {
      const response = await apiFetch(`/api/parties/${id}/traceability`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось загрузить историю партии');
      setTrace(data);
    } catch (error) {
      setNotice(error.message);
    }
  };
  const remove = async id => {
    if (!window.confirm('Удалить эту партию? Удаление невозможно, если к партии привязаны отчёты.')) return;
    try {
      const response = await apiFetch(`/api/parties/${id}`, { method: 'DELETE', headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось удалить партию');
      setNotice(data.message);
      setTrace(null);
      await load();
    } catch (error) {
      setNotice(error.message);
    }
  };
  const changeMaterial = rawMaterial => setForm(current => ({
    ...current,
    rawMaterial,
    product: material[rawMaterial],
    supplierId: '',
    receivedKg: '',
    number: ''
  }));
  const formatKg = value => Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
  return <>
    <div className="page-intro"><div><span className="eyebrow">ПРОСЛЕЖИВАЕМОСТЬ · РЕАЛЬНЫЕ ДАННЫЕ</span><h2>Партии и связь отчётов</h2><p>Зафиксируйте фактическое сырьё, поставщика и вес. Сотрудники привяжут к партии отчёты.</p></div></div>
    {notice && <div className="success-message"><Check size={15} /> {notice}</div>}
    <div className="content-grid">
      <form className="card report-form party-create-form" onSubmit={create}>
        <div className="form-section-head"><div><span className="eyebrow">НОВАЯ ПОСТАВКА</span><h3>Зарегистрировать сырьё</h3></div></div>
        <label>Дата приёмки<input type="date" value={selectedDate} readOnly /></label>
        <fieldset className="material-choice">
          <legend>Вид сырья</legend>
          <button type="button" className={form.rawMaterial === 'curd' ? 'selected' : ''} onClick={() => changeMaterial('curd')}><strong>Творог</strong><span>Код партии 01–09</span></button>
          <button type="button" className={form.rawMaterial === 'suzme' ? 'selected' : ''} onClick={() => changeMaterial('suzme')}><strong>Сузме</strong><span>Код партии 11–19</span></button>
        </fieldset>
        <label>Поставщик
          <select required value={form.supplierId || ''} onChange={event => setForm(current => ({ ...current, supplierId: event.target.value }))}>
            <option value="">Выберите поставщика...</option>
            {availableSuppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
          {!availableSuppliers.length && <small>Для этого вида сырья нет поставщиков. Добавьте поставщика в справочнике.</small>}
        </label>
        <label>Получено, кг
          <input required type="number" min="0.01" step="0.01" value={form.receivedKg} onChange={event => setForm(current => ({ ...current, receivedKg: event.target.value }))} placeholder="Например, 250" />
          <small>Укажите массу по факту приёмки.</small>
        </label>
        <label>Номер партии
          <input required readOnly value={form.number || ''} />
          <small>Номер присваивается автоматически для выбранного сырья.</small>
        </label>
        <button className="button primary full" disabled={saving || !form.supplierId || !form.receivedKg}>{saving ? 'Сохраняем...' : 'Сохранить поставку'} <Plus size={16} /></button>
      </form>
      <section className="card table-card party-list-card">
        <div className="table-head"><h3>Поставки за {selectedDate}</h3><span>{parties.length} записей</span></div>
        {parties.length ? <table>
          <thead><tr><th>Номер</th><th>Сырьё</th><th>Поставщик и место</th><th>Получено</th><th>Статус</th><th /></tr></thead>
          <tbody>{parties.map(party => <tr key={party.id}>
            <td><button className="text-button" type="button" onClick={() => openTrace(party.id)}>{party.number}</button></td>
            <td>{material[party.rawMaterial] || party.product}</td>
            <td>{party.supplierName || '—'}<small>{party.collectionPlace || 'Место не указано'}</small></td>
            <td>{party.receivedKg === null ? 'Не указано' : `${formatKg(party.receivedKg)} кг`}</td>
            <td>{statusNames[party.status] || party.status}</td>
            <td><button className="button outline" type="button" onClick={() => openTrace(party.id)}>Открыть</button><button className="button danger" type="button" onClick={() => remove(party.id)}>Удалить</button></td>
          </tr>)}</tbody>
        </table> : <p className="empty-state">За выбранную дату поставок нет. Зарегистрируйте первую приёмку.</p>}
      </section>
    </div>
    {trace && <div className="card trace-card">
      <div className="card-head"><div><span className="eyebrow">ИСТОРИЯ ПАРТИИ {trace.party.number}</span><h3>{trace.party.product}</h3></div><button className="button outline" onClick={() => setTrace(null)}>Закрыть</button></div>
      <p className="muted">Поставщик: {trace.party.supplierName || '—'} · Место: {trace.party.collectionPlace || '—'} · Получено: {trace.party.receivedKg === null ? 'вес не указан' : `${formatKg(trace.party.receivedKg)} кг`} · Создал: {trace.party.createdBy} · {trace.party.workDate}</p>
      <div className="process-list">{trace.reports.map(report => <div className="process-item" key={report.id}><div className="stage-icon done"><Check size={17} /></div><div className="stage-copy"><b>{reportTitles[report.type] || report.type} · {statusNames[report.status] || report.status}</b><small>{report.author} · {report.workDate} · отчёт №{report.id}</small>{report.comment && <small>Примечание: {report.comment}</small>}</div></div>)}{!trace.reports.length && <p className="empty-state">Связанных отчётов пока нет.</p>}</div>
      <h4>Кто открывал отчёты</h4>{trace.access.map(item => <div className="activity" key={`${item.user}-${item.createdAt}`}><div><b>{item.user}</b><span>{item.action} · {item.createdAt}</span></div></div>)}{!trace.access.length && <p className="empty-state">Открытий пока нет.</p>}
    </div>}
  </>;
}

function Process() {
  return <><div className="page-intro"><div><span className="eyebrow">ПРОИЗВОДСТВЕННЫЙ ЦИКЛ · 10 ЭТАПОВ</span><h2>Этапы производства</h2><p>Последовательность контроля продукции от сырья до склада.</p></div><span className="live-status"><i /> Данные из БД</span></div><div className="process-hero"><div><span className="eyebrow">ПАРТИЯ И СТАТУСЫ</span><h3>Выберите партию в отчёте</h3><p>Статус каждого этапа появится после создания связанного отчёта сотрудником.</p></div><div className="progress-track"><span style={{ width: '0%' }} /></div><strong>0%</strong></div><div className="production-board">{stages.map(([name, Icon, description]) => <div className="production-stage" key={name}><div className="stage-top"><span>—</span><div className="stage-icon"><Icon size={20} /></div></div><h3>{name}</h3><p>{description}</p><span className="stage-wait">Ожидает отчёта</span></div>)}</div></>;
}

function UsersAdmin({ token }) {
  const [users, setUsers] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'technologist', isActive: true });
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const load = () => apiFetch('/api/users', { headers: { Authorization: `Bearer ${token}` } }).then(r => r.json()).then(d => setUsers(d.users || []));
  useEffect(() => { load(); }, [token]);
  const closeModal = () => { setShowForm(false); setEditing(null); setError(''); setShowPassword(false); setForm({ name: '', email: '', password: '', role: 'technologist', isActive: true }); };
  const create = async e => {
    e.preventDefault(); setError('');
    const r = await apiFetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(form) });
    const d = await r.json();
    if (!r.ok) return setError(d.message);
    closeModal(); load();
  };
  const startEdit = user => {
    setEditing(user); setError('');
    setForm({ name: user.name, email: user.email, password: '', role: user.role, isActive: user.isActive });
  };
  const saveEdit = async e => {
    e.preventDefault(); setError('');
    const body = { name: form.name, email: form.email, role: form.role, isActive: form.isActive };
    if (form.password) body.password = form.password;
    const r = await apiFetch(`/api/users/${editing.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) return setError(d.message);
    closeModal(); load();
  };
  return <><div className="page-intro"><div><span className="eyebrow">ДОСТУП И РОЛИ</span><h2>Пользователи</h2><p>Администратор создаёт, редактирует и отключает аккаунты сотрудников.</p></div><button className="button primary" onClick={() => { setEditing(null); setShowForm(true); }}><Plus size={17} /> Добавить сотрудника</button></div><div className="card table-card"><div className="table-head"><h3>Команда Барака</h3><span>{users.length} сотрудников</span></div><table><thead><tr><th>Сотрудник</th><th>Роль</th><th>Email / логин</th><th>Статус</th><th>Действие</th></tr></thead><tbody>{users.map(user => <tr key={user.id}><td><div className="table-user"><div className="avatar">{user.name.slice(0, 2)}</div><b>{user.name}</b></div></td><td>{roleNames[user.role]}</td><td>{user.email}</td><td><span className="status-badge"><i /> {user.isActive ? 'Активен' : 'Заблокирован'}</span></td><td><button type="button" className="button outline" onClick={() => startEdit(user)}><Settings2 size={14} /> Редактировать</button></td></tr>)}</tbody></table></div>{(showForm || editing) && <div className="modal-backdrop" onClick={closeModal}><form className="entry-modal" onSubmit={editing ? saveEdit : create} onClick={e => e.stopPropagation()}><button type="button" className="modal-close" onClick={closeModal}><X size={17} /></button><span className="eyebrow">{editing ? 'ИЗМЕНЕНИЕ ДОСТУПА' : 'НОВЫЙ ДОСТУП'}</span><h3>{editing ? 'Редактировать сотрудника' : 'Добавить сотрудника'}</h3><label>Имя и фамилия<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label><label>Email / логин<input required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label><label>{editing ? 'Новый пароль (необязательно)' : 'Временный пароль'}<div className="password-field"><input required={!editing} minLength="8" type={showPassword ? 'text' : 'password'} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} placeholder={editing ? 'Оставьте пустым, чтобы не менять' : ''} /><button type="button" className="password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></label><label>Роль<select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>{Object.entries(roleNames).filter(([key]) => ['admin', 'manager', 'technologist', 'returns', 'otk', 'sanitation', 'dryer', 'shipping'].includes(key)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>{editing && <label>Статус аккаунта<select value={form.isActive ? 'active' : 'blocked'} onChange={e => setForm({ ...form, isActive: e.target.value === 'active' })}><option value="active">Активен</option><option value="blocked">Заблокирован</option></select></label>} {error && <div className="form-error">{error}</div>}<button className="button primary full">{editing ? 'Сохранить изменения' : 'Создать доступ'} <Check size={16} /></button></form></div>}</>;
}

const reportFields = {
  manager: [['planKg', 'План выпуска, кг', 'number'], ['actualOutputKg', 'Фактический выпуск, кг', 'number'], ['curdKg', 'Обработано творога, кг', 'number'], ['saltKg', 'Использовано соли, кг', 'number'], ['finishedKg', 'Готовый курт, кг', 'number'], ['packedKg', 'Упакованный продукт, кг', 'number'], ['defectKg', 'Брак, кг', 'number'], ['productionLossKg', 'Производственные потери, кг', 'number'], ['staffPlanned', 'Сотрудников по плану', 'number'], ['staffActual', 'Сотрудников фактически', 'number'], ['downtimeMinutes', 'Простой, мин', 'number'], ['absent', 'Кто отсутствует', 'text'], ['problems', 'Проблемы и отклонения', 'textarea'], ['correctiveActions', 'Открытые корректирующие действия', 'textarea'], ['nextShiftTasks', 'Передача следующей смене', 'textarea'], ['comment', 'Комментарий руководителя', 'textarea']],
  technologist: [['supplier', 'Поставщик творога', 'text'], ['rawBatch', 'Номер партии сырья', 'text'], ['receivedKg', 'Масса творога, кг', 'number'], ['temperature', 'Температура при приёмке, °C', 'number'], ['ph', 'pH', 'number'], ['moisture', 'Влажность, %', 'number'], ['sensory', 'Запах, вкус, цвет и консистенция', 'textarea'], ['decision', 'Решение', 'select', ['Принят', 'Условно задержан', 'Отклонён']], ['mixStart', 'Начало смешивания', 'datetime-local'], ['mixEnd', 'Окончание смешивания', 'datetime-local'], ['mixMoisture', 'Влажность смеси, %', 'number'], ['mixPh', 'pH смеси', 'number'], ['formingDefects', 'Дефекты при формовании', 'textarea'], ['dryingDecision', 'Решение после сушки', 'select', ['Допустить', 'Задержать', 'Дополнительный контроль']], ['deviation', 'Отклонение и корректирующее действие', 'textarea']],
  otk: [['stage', 'Этап проверки', 'select', ['Сырьё', 'Смесь', 'Формование', 'После сушки', 'Упаковка', 'Готовая продукция']], ['samples', 'Количество образцов', 'number'], ['samplingPoint', 'Место отбора', 'select', ['Основная точка приёмки']], ['color', 'Цвет', 'select', ['Соответствует', 'Не соответствует']], ['odor', 'Запах', 'select', ['Соответствует', 'Не соответствует']], ['appearance', 'Внешний вид', 'select', ['Соответствует', 'Не соответствует']], ['massNominal', 'Номинальная масса, г', 'number'], ['massActual', 'Фактическая масса, г', 'number'], ['packages', 'Проверено упаковок, шт.', 'number'], ['defectCount', 'Количество дефектов', 'number'], ['holdKg', 'Продукция на удержании, кг', 'number'], ['result', 'Результат проверки', 'select', ['Соответствует', 'Не соответствует', 'Дополнительная проверка']], ['reason', 'Причина несоответствия', 'textarea']],
  sanitation: [['zone', 'Зона обработки', 'select', ['Пол', 'Стены', 'Оборудование', 'Инвентарь', 'Контактные поверхности', 'Другая зона']], ['objectName', 'Наименование объекта', 'text'], ['processingType', 'Вид обработки', 'select', ['Мойка', 'Ополаскивание', 'Дезинфекция']], ['agent', 'Моющее/дезинфицирующее средство', 'text'], ['agentBatch', 'Партия средства', 'text'], ['concentration', 'Фактическая концентрация', 'number'], ['solutionVolume', 'Объём раствора, л', 'number'], ['contactMinutes', 'Время контакта, мин', 'number'], ['startedAt', 'Начало обработки', 'datetime-local'], ['finishedAt', 'Окончание обработки', 'datetime-local'], ['repeatRequired', 'Требуется повторная обработка', 'select', ['Нет', 'Да']], ['violations', 'Обнаруженные нарушения', 'textarea'], ['admission', 'Допуск участка', 'select', ['Готов к работе', 'Не допущен']]],
  dryer: [['dryerNumber', 'Номер сушильной камеры', 'text'], ['size', 'Типоразмер курта', 'select', ['40 г', '90 г', '1 000 г', 'Другой']], ['pieces', 'Количество изделий, шт.', 'number'], ['loadKg', 'Масса загрузки, кг', 'number'], ['trays', 'Количество лотков/рам', 'number'], ['loadedAt', 'Время загрузки', 'datetime-local'], ['startedAt', 'Время запуска', 'datetime-local'], ['temperature', 'Температура камеры, °C', 'number'], ['humidity', 'Относительная влажность, %', 'number'], ['stops', 'Аварии и остановки', 'textarea'], ['stopDurationMinutes', 'Продолжительность остановок, мин', 'number'], ['finishedAt', 'Время окончания', 'datetime-local'], ['afterKg', 'Масса после сушки, кг', 'number'], ['afterPieces', 'Количество изделий после сушки', 'number'], ['appearance', 'Внешний вид и дефекты', 'textarea'], ['handoverTo', 'Кому передана продукция', 'text'], ['status', 'Статус партии', 'select', ['Ожидает контроля', 'Допущена', 'Удерживается']]],
  shipping: [['product', 'Наименование продукта', 'text'], ['size', 'Типоразмер', 'select', ['40 г', '90 г', '1 000 г', 'Другой']], ['boxes', 'Количество коробок, шт.', 'number'], ['packages', 'Количество упаковок, шт.', 'number'], ['netMassKg', 'Общая масса нетто, кг', 'number'], ['manufacturedAt', 'Дата изготовления', 'date'], ['expiryAt', 'Срок годности', 'date'], ['warehouseZone', 'Складская зона', 'text'], ['openingBalanceKg', 'Остаток на начало, кг', 'number'], ['receivedKg', 'Поступило, кг', 'number'], ['shippedKg', 'Отгружено, кг', 'number'], ['returnKg', 'Возврат на склад, кг', 'number'], ['writtenOffKg', 'Списано, кг', 'number'], ['invoice', 'Номер накладной', 'text'], ['buyer', 'Покупатель/точка', 'text'], ['vehicle', 'Транспорт', 'text'], ['otkStatus', 'Статус ОТК', 'select', ['Допущен', 'Удерживается', 'Отклонён']], ['finalResult', 'Итог отгрузки', 'select', ['Отгружено', 'Задержано', 'Расхождение']], ['comment', 'Комментарий', 'textarea']]
};

const localDateCode = () => { const date = new Date(); return `${String(date.getDate()).padStart(2, '0')}${String(date.getMonth() + 1).padStart(2, '0')}${date.getFullYear()}`; };
const makePartyNumber = rawMaterial => `${localDateCode()}${rawMaterial === 'suzme' ? '11' : '01'}`;
const reportTitles = { manager: 'Ежедневный отчёт руководителя', technologist: 'Технологический контроль био-курта', otk: 'Журнал контроля качества', sanitation: 'Санитарная обработка и дезинфекция', dryer: 'Журнал загрузки и режима сушки', shipping: 'Готовая продукция и отгрузка' };

function Reports({ token, user, selectedDate }) {
  const [type, setType] = useState(user.role === 'admin' ? 'manager' : ({ operator: 'otk', laboratory: 'technologist' }[user.role] || user.role));
  const [form, setForm] = useState({ shift: 'day', rawMaterial: 'curd', partyNumber: '', partyId: '', comment: '' });
  const [parties, setParties] = useState([]);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState(''); const [submittedReports, setSubmittedReports] = useState([]); const fields = reportFields[type] || reportFields.technologist;
  useEffect(() => { apiFetch(`/api/reports?date=${selectedDate}`, { headers: { Authorization: `Bearer ${token}` } }).then(response => response.json()).then(data => setSubmittedReports(data.reports || [])); }, [token, selectedDate]);
  useEffect(() => { apiFetch(`/api/parties?date=${selectedDate}`, { headers: { Authorization: `Bearer ${token}` } }).then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.message || 'Не удалось загрузить партии'); return data; }).then(data => { const nextParties = data.parties || []; setParties(nextParties); setForm(current => editing ? current : ({ ...current, partyId: nextParties[0]?.id || '', partyNumber: nextParties[0]?.number || '' })); }).catch(error => setNotice(error.message)); }, [token, selectedDate, editing]);
  const update = (key, value) => setForm(current => ({ ...current, [key]: value })); const changeRawMaterial = value => setForm(current => ({ ...current, rawMaterial: value, partyId: '', partyNumber: '' })); const changeParty = value => { const party = parties.find(item => String(item.id) === String(value)); setForm(current => ({ ...current, partyId: value, partyNumber: party?.number || '' })); };
  const planPercent = form.planKg && form.actualOutputKg ? Math.round(Number(form.actualOutputKg) / Number(form.planKg) * 100) : null;
  const lossPercent = form.loadKg && form.afterKg ? ((Number(form.loadKg) - Number(form.afterKg)) / Number(form.loadKg) * 100).toFixed(1) : null;
  const exportReport = async report => {
    const payload = report.payload || {};
    const department = roleNames[report.role] || report.role || 'Отдел';
    const reportDate = report.workDate || selectedDate;
    const reportDateLabel = formatExcelDate(reportDate);
    const nameParts = String(report.author || '').trim().split(/\s+/).filter(Boolean);
    const initials = nameParts.length
      ? nameParts.slice(0, 3).map(part => part.charAt(0).toUpperCase()).join('')
      : 'НД';
    const common = [
      ['Отчёт', reportTitles[report.type] || report.type],
      ['ID отчёта', report.id],
      ['Сотрудник', report.author],
      ['Отдел', department],
      ['Инициалы ФИО', initials],
      ['Номер партии', report.partyNumber || '—'],
      ['Смена', report.shift === 'night' ? 'Ночная' : 'Дневная'],
      ['Дата отчёта', reportDateLabel],
      ['Статус', statusNames[report.status] || report.status],
      ['Дата создания', new Date(report.createdAt).toLocaleString('ru-RU')],
      ['Комментарий', report.comment || payload.comment || ''],
    ];
    const asCellValue = value => value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value;
    const fields = (reportFields[report.type] || []).map(([key, label]) => [label, asCellValue(payload[key])]);
    const extraFieldLabels = { planPercent: 'Выполнение плана, %', lossPercent: 'Потеря массы при сушке, %' };
    const extras = Object.entries(payload)
      .filter(([key]) => !['shift', 'rawMaterial', 'partyNumber', 'partyId', 'comment'].includes(key))
      .filter(([key]) => !(reportFields[report.type] || []).some(([fieldKey]) => fieldKey === key))
      .map(([key, value]) => [extraFieldLabels[key] || key, asCellValue(value)]);
    const sectionRow = common.length + 4;
    const headerRow = common.length + 5;
    const rows = [
      ['БАРАКА · ОТЧЁТ СОТРУДНИКА'],
      [`${reportTitles[report.type] || report.type} · за ${reportDateLabel}`],
      ['ОСНОВНАЯ ИНФОРМАЦИЯ'],
      ...common,
      ['ПОКАЗАТЕЛИ ОТЧЁТА'],
      ['Показатель', 'Значение'],
      ...fields,
      ...extras
    ];
    const workbook = await createExcelWorkbook('Производственный отчёт');
    const sheet = workbook.addWorksheet('Отчёт');
    sheet.addRows(rows);
    sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: rows.length, column: 2 } };
    styleExcelSheet(sheet, {
      columnWidths: [34, 60],
      sectionRows: [3, sectionRow],
      headerRows: [headerRow],
      metadataRows: Array.from({ length: common.length }, (_, index) => index + 4)
    });
    try {
      await downloadExcelWorkbook(workbook, `Отчёт_${safeExcelFilenamePart(reportDateLabel)}_${report.id}_${safeExcelFilenamePart(department)}_${safeExcelFilenamePart(initials)}.xlsx`);
    } catch (exportError) {
      setNotice(exportError.message || 'Не удалось создать файл Excel');
    }
  };
  const loadSubmitted = () => apiFetch(`/api/reports?date=${selectedDate}`, { headers: { Authorization: `Bearer ${token}` } }).then(response => response.json()).then(data => setSubmittedReports(data.reports || []));
  const startEdit = report => {
    const payload = report.payload || {};
    const party = parties.find(item => item.number === report.partyNumber);
    setEditing(report);
    setType(report.type);
    setForm({ ...payload, shift: report.shift || 'day', rawMaterial: payload.rawMaterial || 'curd', partyId: report.partyId ? String(report.partyId) : (party?.id ? String(party.id) : ''), partyNumber: report.partyNumber || '', comment: report.comment || payload.comment || '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const cancelEdit = () => { setEditing(null); setForm({ shift: 'day', rawMaterial: 'curd', partyNumber: '', partyId: '', comment: '' }); };
  const submit = async event => {
    event.preventDefault();
    if (!form.partyId) return setNotice('Сначала выберите созданную партию из базы');
    const payload = { ...form, planPercent, lossPercent, ...(type === 'otk' ? { samplingPoint: 'Основная точка приёмки' } : {}) };
    const url = editing ? `/api/reports/${editing.id}` : '/api/reports';
    const method = editing ? 'PATCH' : 'POST';
    const body = editing
      ? JSON.stringify({ status: 'submitted', payload, comment: form.comment })
      : JSON.stringify({ type, shift: form.shift, partyId: form.partyId, workDate: selectedDate, status: 'submitted', payload, comment: form.comment });
    const response = await apiFetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body });
    const data = await response.json();
    if (!response.ok) return setNotice(data.message);
    setNotice(editing ? 'Изменения отчёта сохранены в базе' : 'Рабочий отчёт отправлен и сохранён в базе');
    setEditing(null);
    loadSubmitted();
  };
  const available = Object.keys(reportFields).filter(item => ['admin', 'manager'].includes(user.role) || item === ({ operator: 'otk', laboratory: 'technologist' }[user.role] || user.role));
  if (['admin', 'manager'].includes(user.role) && !editing) {
    return <><div className="page-intro"><div><span className="eyebrow">КОНТРОЛЬ · ВСЕ ОТЧЁТЫ</span><h2>Отчёты сотрудников</h2><p>Дата: {selectedDate}. Просмотр и редактирование отчётов сотрудников.</p></div></div><section className="card daily-reports"><div className="table-head"><h3>Отчёты за {selectedDate}</h3><span>{submittedReports.length} записей из базы</span></div>{submittedReports.length > 0 ? <div className="report-list">{submittedReports.map(report => <article className="report-row" key={report.id}><div className="report-row-main"><div className="report-time">{new Date(report.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</div><div className="report-author"><b>{report.author}</b><span>{roleNames[report.role] || report.role}</span></div><div className="report-stage"><span>Этап</span><b>{reportTitles[report.type] || report.type}</b></div><div className="report-party"><span>Партия</span><b>{report.partyNumber || '—'}</b></div><span className="status-badge"><i />{statusNames[report.status] || report.status}</span></div><div className="report-actions"><button type="button" className="button outline" onClick={() => startEdit(report)}><Settings2 size={14} /> Редактировать</button><button type="button" className="button outline" onClick={() => exportReport(report)}><Download size={14} /> Excel</button></div></article>)}</div> : <p className="empty-state card-empty-state">За выбранную дату отчётов пока нет.</p>}</section></>;
  }
  return <><div className="page-intro"><div><span className="eyebrow">ОТЧЁТНОСТЬ · ФОРМА ДОЛЖНОСТИ</span><h2>Мои отчёты</h2><p>Дата: {selectedDate}. Здесь видны отчёты всех сотрудников.</p></div><div className="report-role-select">{available.map(item => <button type="button" className={type === item ? 'active' : ''} key={item} onClick={() => { if (!editing) setType(item); }}>{reportTitles[item]}</button>)}</div></div><div className="report-form-layout"><form className="card report-form" onSubmit={submit}><div className="form-section-head"><div><span className="eyebrow">{reportTitles[type]}</span><h3>{editing ? `Редактирование отчёта №${editing.id}` : 'Заполнить отчёт'}</h3></div><span className="auto-badge"><Check size={13} /> Дата и ФИО автоматически</span></div><div className="form-meta"><label>Смена<select value={form.shift} onChange={e => update('shift', e.target.value)}><option value="day">Дневная</option><option value="night">Ночная</option></select></label><label>Тип сырья<select value={form.rawMaterial} onChange={e => changeRawMaterial(e.target.value)}><option value="curd">Творог · код 01–09</option><option value="suzme">Сузме · код 11–19</option></select></label><label>Партия из базы<select required value={form.partyId} onChange={e => changeParty(e.target.value)}><option value="">Выберите созданную партию...</option>{parties.map(party => <option key={party.id} value={party.id}>{party.number} · {party.product}</option>)}</select>{!parties.length && <small>За дату {selectedDate} нет созданных партий. Выберите дату партии в календаре.</small>}</label></div><div className="report-fields">{fields.map(([key, label, inputType, options]) => <label key={key}>{label}{inputType === 'textarea' ? <textarea value={form[key] || ''} onChange={e => update(key, e.target.value)} /> : inputType === 'select' ? <select value={form[key] || ''} onChange={e => update(key, e.target.value)}><option value="">Выберите...</option>{options.map(option => <option key={option}>{option}</option>)}</select> : <input type={inputType} value={form[key] || ''} onChange={e => update(key, e.target.value)} />}</label>)}</div>{planPercent !== null && <div className="calculation">Выполнение плана: <b>{planPercent}%</b></div>}{lossPercent !== null && <div className="calculation">Потеря массы при сушке: <b>{lossPercent}%</b></div>}<label className="wide-field">Комментарий / причина отклонения<textarea value={form.comment} onChange={e => update('comment', e.target.value)} /></label>{notice && <div className="success-message">{notice}</div>}  {editing && <button type="button" className="button outline full report-cancel" onClick={cancelEdit}>Отменить редактирование</button>}<button className="button primary full">{editing ? 'Сохранить изменения' : 'Отправить отчёт'} <ArrowRight size={16} /></button></form><aside className="report-help card"><span className="eyebrow">ПРАВИЛА ЗАПОЛНЕНИЯ</span><h3>Фиксируйте фактические данные</h3><p>Номер партии связывает отчёты всех этапов производства.</p><div><ShieldCheck size={17} /> Критическое отклонение будет видно технологу и руководителю.</div><div><FileText size={17} /> После отправки изменения сохраняются в истории.</div><div><ClockIcon size={17} /> Время создания добавляется автоматически.</div></aside></div>  <section className="card daily-reports"><div className="table-head"><h3>Отчёты сотрудников за {selectedDate}</h3><span>{submittedReports.length} записей из базы</span></div>{submittedReports.length > 0 ? <div className="report-list">{submittedReports.map(report => <article className="report-row" key={report.id}><div className="report-row-main"><div className="report-time">{new Date(report.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}</div><div className="report-author"><b>{report.author}</b><span>{roleNames[report.role] || report.role}</span></div><div className="report-stage"><span>Этап</span><b>{reportTitles[report.type] || report.type}</b></div><div className="report-party"><span>Партия</span><b>{report.partyNumber || '—'}</b></div><span className="status-badge"><i />{statusNames[report.status] || report.status}</span></div><div className="report-actions"><button type="button" className="button outline" onClick={() => startEdit(report)}><Settings2 size={14} /> Редактировать</button><button type="button" className="button outline" onClick={() => exportReport(report)}><Download size={14} /> Excel</button></div></article>)}</div> : <p className="empty-state report-empty-state">За выбранную дату отчётов пока нет.</p>}</section></>;
}

function ClockIcon({ size }) { return <Activity size={size} />; }

function Suppliers({ token, user }) {
  const [suppliers, setSuppliers] = useState([]);
  const [monthlyData, setMonthlyData] = useState({ dailyRatings: [], summaries: [] });
  const [ratingMonth, setRatingMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [form, setForm] = useState({ name: '', rawMaterial: 'curd', contact: '', note: '', collectionPlace: '' });
  const [notice, setNotice] = useState('');
  const [ratingsLoading, setRatingsLoading] = useState(false);
  const [savingRatingKey, setSavingRatingKey] = useState('');
  const canManage = fullAccessRoles.includes(user.role);
  const canRate = fullAccessRoles.includes(user.role);
  const headers = { Authorization: `Bearer ${token}` };
  const material = { curd: 'Творог', suzme: 'Сузме', salt: 'Соль', packaging: 'Упаковка', other: 'Другое' };
  const load = async () => {
    const response = await apiFetch('/api/suppliers', { headers });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Не удалось загрузить справочник поставщиков');
    setSuppliers(data.suppliers || []);
  };
  const loadMonthlyRatings = async () => {
    setRatingsLoading(true);
    try {
      const response = await apiFetch(`/api/suppliers/ratings?month=${ratingMonth}`, { headers });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось загрузить оценки поставщиков');
      setMonthlyData({ dailyRatings: data.dailyRatings || [], summaries: data.summaries || [] });
    } finally {
      setRatingsLoading(false);
    }
  };
  useEffect(() => { load().catch(error => setNotice(error.message)); }, [token]);
  useEffect(() => { loadMonthlyRatings().catch(error => setNotice(error.message)); }, [token, ratingMonth]);
  const save = async event => {
    event.preventDefault();
    setNotice('');
    try {
      const response = await apiFetch('/api/suppliers', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось добавить поставщика');
      setForm({ name: '', rawMaterial: 'curd', contact: '', note: '', collectionPlace: '' });
      setNotice('Поставщик добавлен в общий справочник');
      await load();
    } catch (error) {
      setNotice(error.message || 'Не удалось добавить поставщика');
    }
  };
  const remove = async id => {
    try {
      const previewResponse = await apiFetch(`/api/suppliers/${id}/deletion-preview`, { headers });
      const preview = await previewResponse.json();
      if (!previewResponse.ok) throw new Error(preview.message || 'Не удалось проверить связи поставщика');
      const partyDetails = preview.parties.map(party => {
        const reports = party.reports.map(report => `  — ${reportTitles[report.type] || report.type}; ${report.author}; ${report.workDate}; ${statusNames[report.status] || report.status}`).join('\n');
        return `• ${party.number} · ${party.product} · ${party.workDate}\n${reports || '  — Отчётов нет'}`;
      }).join('\n');
      const { totals } = preview;
      const linkedSummary = `Партии: ${totals.parties}; отчёты: ${totals.reports}; оценки поставок: ${totals.dailyRatings}; история изменений: ${totals.reportHistory}; записи об открытиях: ${totals.accessLogs}; замеры: ${totals.measurements}; корректирующие действия: ${totals.capaActions}.`;
      const confirmation = preview.parties.length
        ? `Поставщик: ${preview.supplier.name}\n\nСвязанные партии и отчёты:\n${partyDetails}\n\nБудут удалены: ${linkedSummary}\n\nУдаление безвозвратное. Нажмите ОК, чтобы удалить поставщика и все связанные данные.`
        : `У поставщика «${preview.supplier.name}» нет связанных партий и отчётов.\n\nУдалить поставщика?`;
      if (!window.confirm(confirmation)) return;
      const response = await apiFetch(`/api/suppliers/${id}`, {
        method: 'DELETE',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось удалить поставщика');
      setNotice(data.message);
      load();
    } catch (error) {
      setNotice(error.message || 'Не удалось удалить поставщика');
    }
  };
  const setDailyRating = async (item, value) => {
    const key = `${item.supplierId}:${item.workDate}`;
    setSavingRatingKey(key);
    setNotice('');
    try {
      const response = await apiFetch(`/api/suppliers/${item.supplierId}/daily-rating`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ workDate: item.workDate, rating: Number(value) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось сохранить оценку');
      setNotice(data.message || 'Оценка поставки сохранена');
      await loadMonthlyRatings();
    } catch (error) {
      setNotice(error.message || 'Не удалось сохранить оценку');
    } finally {
      setSavingRatingKey('');
    }
  };
  const exportMonthlyRatings = async () => {
    try {
      const workbook = await createExcelWorkbook('Ежемесячная оценка поставщиков');
      const monthLabel = new Date(`${ratingMonth}-01T00:00:00`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
      const summaryRows = [
        ['БАРАКА · ОЦЕНКА ПОСТАВЩИКОВ'],
        [`Сводка за ${monthLabel}`],
        ['СРЕДНЯЯ ОЦЕНКА ПО ПОСТАВЩИКАМ'],
        ['Поставщик', 'Сырьё', 'Поставок', 'Оценено дней', 'Средняя оценка']
      ];
      monthlyData.summaries.forEach(item => summaryRows.push([
        item.supplierName, material[item.rawMaterial] || item.rawMaterial,
        item.deliveryCount, item.ratedDays, item.averageRating === null ? '—' : `${item.averageRating.toFixed(2)} / 5`
      ]));
      summaryRows.push(['Средняя оценка = сумма ежедневных оценок / число оценённых дней']);
      const summarySheet = workbook.addWorksheet('Средняя за месяц');
      summarySheet.addRows(summaryRows);
      styleExcelSheet(summarySheet, {
        columnWidths: [36, 20, 16, 18, 22],
        sectionRows: [3],
        headerRows: [4],
        numberColumns: [3, 4]
      });
      summarySheet.mergeCells(summaryRows.length, 1, summaryRows.length, 5);

      const dailyRows = [
        ['БАРАКА · ЕЖЕДНЕВНЫЕ ОЦЕНКИ ПОСТАВОК'],
        [`Подробный отчёт за ${monthLabel}`],
        ['ПОСТАВКИ ПО ДНЯМ'],
        ['Дата', 'Поставщик', 'Сырьё', 'Количество поставок', 'Номера партий', 'Оценка', 'Оценил']
      ];
      monthlyData.dailyRatings.forEach(item => dailyRows.push([
        formatExcelDate(item.workDate), item.supplierName, material[item.rawMaterial] || item.rawMaterial,
        item.deliveryCount, item.parties, item.rating === null ? '—' : `${item.rating} / 5`, item.ratedBy || '—'
      ]));
      const dailySheet = workbook.addWorksheet('Оценки по дням');
      dailySheet.addRows(dailyRows);
      styleExcelSheet(dailySheet, {
        columnWidths: [17, 34, 20, 20, 42, 16, 25],
        sectionRows: [3],
        headerRows: [4],
        numberColumns: [4]
      });
      await downloadExcelWorkbook(workbook, `Оценки_поставщиков_${ratingMonth}.xlsx`);
    } catch (error) {
      setNotice(error.message || 'Не удалось создать файл Excel');
    }
  };
  return <>
    <div className="page-intro">
      <div>
        <span className="eyebrow">ПОСТОЯННЫЙ СПРАВОЧНИК</span>
        <h2>Поставщики</h2>
        <p>Поставки связываются с партией, датой и выбранным поставщиком.</p>
      </div>
    </div>
    {notice && <div className="success-message"><Check size={15} /> {notice}</div>}
    <div className={`supplier-layout ${canManage ? '' : 'supplier-readonly'}`}>
      {canManage && <form className="card report-form supplier-form" onSubmit={save}>
        <div className="form-section-head">
          <div><span className="eyebrow">ОБЩИЙ СПРАВОЧНИК</span><h3>Добавить поставщика</h3></div>
        </div>
        <label>Название поставщика
          <input required maxLength="150" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} />
        </label>
        <label>Сырьё или материал
          <select value={form.rawMaterial} onChange={event => setForm({ ...form, rawMaterial: event.target.value })}>
            {Object.entries(material).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label>Место приёмки / отбора
          <input required maxLength="150" value={form.collectionPlace} onChange={event => setForm({ ...form, collectionPlace: event.target.value })} />
        </label>
        <label>Контакт
          <input value={form.contact} onChange={event => setForm({ ...form, contact: event.target.value })} />
        </label>
        <label>Примечание
          <textarea value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} />
        </label>
        <button className="button primary full">Сохранить поставщика <Check size={16} /></button>
      </form>}
      <section className="card supplier-list-card">
        <div className="table-head"><h3>Все поставщики</h3><span>{suppliers.length} записей</span></div>
        {!canManage && <div className="readonly-hint"><ShieldCheck size={16} /> Справочник общий. Оценивать поставки могут технолог и руководитель.</div>}
        {suppliers.length ? <div className="supplier-list">
          {suppliers.map(item => <article className="supplier-row" key={item.id}>
            <div className="supplier-avatar">{item.name.slice(0, 2).toUpperCase()}</div>
            <div className="supplier-main">
              <b>{item.name}</b>
              <span>{material[item.rawMaterial]}</span>
              {item.collectionPlace && <small>{item.collectionPlace}</small>}
              {item.note && <small>{item.note}</small>}
            </div>
            <div className="supplier-meta">
              <span>Контакт</span><b>{item.contact || '—'}</b><small>Добавил: {item.author}</small>
            </div>
            {canManage && <button className="button outline" type="button" onClick={() => remove(item.id)}>Удалить</button>}
          </article>)}
        </div> : <p className="empty-state">Справочник пока пуст. Добавьте поставщика, чтобы регистрировать поставки.</p>}
      </section>
    </div>
    <section className="card supplier-evaluation-card">
      <div className="supplier-evaluation-head">
        <div>
          <span className="eyebrow">ЕЖЕДНЕВНАЯ ОЦЕНКА</span>
          <h3>Поставки за месяц</h3>
          <p>Одна оценка на поставщика за день, независимо от количества партий.</p>
        </div>
        <label className="supplier-month-filter">Месяц
          <input type="month" value={ratingMonth} onChange={event => { if (event.target.value) setRatingMonth(event.target.value); }} />
        </label>
      </div>
      {canRate && <div className="supplier-rating-hint">Оцените качество каждой дневной поставки от 1 до 5. Средний балл считается автоматически по оценённым дням.</div>}
      {ratingsLoading ? <p className="empty-state">Загружаем поставки...</p> : monthlyData.dailyRatings.length ? <div className="supplier-evaluation-table-wrap">
        <table className="supplier-evaluation-table">
          <thead><tr><th>Дата</th><th>Поставщик</th><th>Сырьё</th><th>Поставок</th><th>Партии</th><th>Оценка дня</th></tr></thead>
          <tbody>{monthlyData.dailyRatings.map(item => {
            const key = `${item.supplierId}:${item.workDate}`;
            return <tr key={key}>
              <td data-label="Дата">{formatExcelDate(item.workDate)}</td>
              <td data-label="Поставщик"><b>{item.supplierName}</b></td>
              <td data-label="Сырьё">{material[item.rawMaterial]}</td>
              <td data-label="Поставок">{item.deliveryCount}</td>
              <td data-label="Партии">{item.parties}</td>
              <td data-label="Оценка дня">
                {canRate ? <select className="supplier-rating-select" aria-label={`Оценка ${item.supplierName} за ${item.workDate}`} disabled={savingRatingKey === key} value={item.rating || ''} onChange={event => setDailyRating(item, event.target.value)}>
                  <option value="">Выбрать</option>
                  {[1, 2, 3, 4, 5].map(rating => <option key={rating} value={rating}>{rating} / 5</option>)}
                </select> : <span>{item.rating ? `${item.rating} / 5` : 'Не оценено'}</span>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <p className="empty-state">За этот месяц поставки не зарегистрированы. Создайте партию с поставщиком — она появится здесь.</p>}
      <div className="supplier-month-summary">
        <div className="supplier-month-summary-head"><div><h4>Средняя оценка за месяц</h4><p>Среднее арифметическое по дням, за которые поставка оценена.</p></div></div>
        {monthlyData.summaries.length ? <div className="supplier-evaluation-table-wrap">
          <table className="supplier-evaluation-table supplier-summary-table">
            <thead><tr><th>Поставщик</th><th>Сырьё</th><th>Поставок</th><th>Оценено дней</th><th>Средний балл</th></tr></thead>
            <tbody>{monthlyData.summaries.map(item => <tr key={item.supplierId}>
              <td data-label="Поставщик"><b>{item.supplierName}</b></td>
              <td data-label="Сырьё">{material[item.rawMaterial]}</td>
              <td data-label="Поставок">{item.deliveryCount}</td>
              <td data-label="Оценено дней">{item.ratedDays}</td>
              <td data-label="Средний балл"><strong className={item.averageRating === null ? 'supplier-average-empty' : 'supplier-average'}>{item.averageRating === null ? 'Нет оценок' : `${item.averageRating.toFixed(2)} / 5`}</strong></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="empty-state">Оценки появятся после регистрации поставок.</p>}
        <div className="supplier-month-download">
          <span>Выгрузка включает дневные оценки и средний балл по каждому поставщику.</span>
          <button type="button" className="button primary" disabled={!monthlyData.summaries.length || ratingsLoading} onClick={exportMonthlyRatings}><Download size={16} /> Скачать оценки за месяц</button>
        </div>
      </div>
    </section>
  </>;
}

function KurutReturns({ token, selectedDate }) {
  const [returns, setReturns] = useState([]);
  const [regions, setRegions] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [region, setRegion] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [newWarehouseName, setNewWarehouseName] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantities, setQuantities] = useState({});
  const [returnReasons, setReturnReasons] = useState({});
  const [customProducts, setCustomProducts] = useState([]);
  const customProductId = useRef(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [addingWarehouse, setAddingWarehouse] = useState(false);
  const headers = { Authorization: `Bearer ${token}` };
  const load = async () => {
    const response = await apiFetch(`/api/kurut-returns?date=${selectedDate}`, { headers });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || 'Не удалось загрузить возвраты');
    setReturns(data.returns || []);
  };
  const loadCatalogs = async () => {
    const [regionsResponse, warehousesResponse] = await Promise.all([
      apiFetch('/api/regions', { headers }),
      apiFetch('/api/warehouses', { headers })
    ]);
    const [regionsData, warehousesData] = await Promise.all([regionsResponse.json(), warehousesResponse.json()]);
    if (!regionsResponse.ok) throw new Error(regionsData.message || 'Не удалось загрузить регионы');
    if (!warehousesResponse.ok) throw new Error(warehousesData.message || 'Не удалось загрузить склады');
    setRegions(regionsData.regions || []);
    setWarehouses(warehousesData.warehouses || []);
  };
  useEffect(() => { load().catch(loadError => setError(loadError.message)); }, [token, selectedDate]);
  useEffect(() => { loadCatalogs().catch(loadError => setError(loadError.message)); }, [token]);
  const availableWarehouses = warehouses.filter(item => item.region === region);
  const addWarehouse = async () => {
    setAddingWarehouse(true); setError(''); setNotice('');
    try {
      const response = await apiFetch('/api/warehouses', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ region, name: newWarehouseName })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось добавить склад');
      setWarehouses(current => [...current, data.warehouse]);
      setWarehouseId(String(data.warehouse.id));
      setNewWarehouseName('');
      setNotice(`Склад «${data.warehouse.name}» добавлен`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAddingWarehouse(false);
    }
  };
  const updateCustomProduct = (id, field, value) => {
    setCustomProducts(current => current.map(item => item.id === id ? { ...item, [field]: value } : item));
  };
  const addCustomProduct = () => {
    customProductId.current += 1;
    setCustomProducts(current => [...current, { id: customProductId.current, product: '', quantity: '', reason: '' }]);
  };
  const submit = async event => {
    event.preventDefault();
    setSaving(true); setNotice(''); setError('');
    try {
      const invalidStandardQuantity = Object.values(quantities).some(value => value !== '' && (!Number.isSafeInteger(Number(value)) || Number(value) < 0));
      if (invalidStandardQuantity) throw new Error('Количество товара должно быть целым числом не меньше нуля');
      const incompleteCustomProduct = customProducts.some(item => {
        const hasProduct = item.product.trim().length > 0;
        const hasQuantity = item.quantity !== '';
        return (hasProduct || hasQuantity) && (!hasProduct || !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) < 1);
      });
      if (incompleteCustomProduct) throw new Error('Для другого товара укажите название и целое количество больше нуля');
      const items = kurutProductGroups.flatMap(group => group.products)
        .filter(product => Number(quantities[product]) > 0)
        .map(product => ({ product, quantity: Number(quantities[product]), reason: (returnReasons[product] || '').trim() }));
      items.push(...customProducts.filter(item => item.product.trim() && Number(item.quantity) > 0)
        .map(item => ({ product: item.product.trim(), quantity: Number(item.quantity), reason: item.reason.trim() })));
      if (!items.length) throw new Error('Укажите количество хотя бы для одного товара');
      const missingReasonItem = items.find(item => !item.reason);
      if (missingReasonItem) throw new Error(`Укажите понятную причину возврата для товара «${missingReasonItem.product}»`);
      const response = await apiFetch('/api/kurut-returns', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ warehouseId: Number(warehouseId), batchNumber, items, workDate: selectedDate })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Не удалось сохранить возврат');
      setBatchNumber('');
      setQuantities({});
      setReturnReasons({});
      setCustomProducts([]);
      setNotice(data.message || 'Возврат сохранён');
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };
  const exportReturns = async () => {
    try {
      const workbook = await createExcelWorkbook('Отчёт по возвратам');
      const reportDateLabel = formatExcelDate(selectedDate);
      const totalItems = returns.reduce((sum, report) => sum + report.items.length, 0);
      const rows = [
        ['БАРАКА · ОТЧЁТЫ ПО ВОЗВРАТАМ'],
        [`Сводный отчёт за ${reportDateLabel}`],
        ['СВОДКА'],
        ['Отчётов', returns.length, 'Товарных позиций', totalItems]
      ];
      const sectionRows = [3];
      const headerRows = [];
      const metadataRows = [4];
      const totalRows = [];
      returns.forEach((report, index) => {
        rows.push(['']);
        rows.push([`ОТЧЁТ ${String(index + 1).padStart(2, '0')}`]);
        sectionRows.push(rows.length);
        rows.push(['Регион', report.region || '—', 'Склад', report.warehouse || '—']);
        metadataRows.push(rows.length);
        rows.push(['Партия', report.batchNumber, 'Сотрудник', report.author]);
        metadataRows.push(rows.length);
        rows.push(['Дата и время', new Date(report.createdAt).toLocaleString('ru-RU'), 'Позиций', report.items.length]);
        metadataRows.push(rows.length);
        rows.push(['Товар', 'Количество', 'Единица', 'Причина возврата']);
        headerRows.push(rows.length);
        report.items.forEach(item => rows.push([item.product, item.quantity, 'шт.', item.reason || '—']));
        rows.push(['ИТОГО ПО ОТЧЁТУ', report.totalQuantity, 'шт.', '']);
        totalRows.push(rows.length);
      });
      const sheet = workbook.addWorksheet('Возвраты');
      sheet.addRows(rows);
      styleExcelSheet(sheet, {
        columnWidths: [42, 18, 24, 34],
        sectionRows,
        headerRows,
        metadataRows,
        totalRows,
        numberColumns: [2]
      });
      await downloadExcelWorkbook(workbook, `Возвраты_${safeExcelFilenamePart(reportDateLabel)}.xlsx`);
    } catch (exportError) {
      setError(exportError.message || 'Не удалось создать файл Excel');
    }
  };
  return <>
    <div className="page-intro">
      <div>
        <span className="eyebrow">УЧЁТ ПО РЕГИОНАМ И СКЛАДАМ</span>
        <h2>Возврат курта</h2>
        <p>Для каждой возвращаемой позиции укажите количество и понятную причину возврата. Дата: {selectedDate}.</p>
      </div>
    </div>
    {notice && <div className="success-message"><Check size={15} /> {notice}</div>}
    {error && <div className="form-error">{error}</div>}
    <div className="content-grid return-layout">
      <form className="card report-form return-form" onSubmit={submit}>
        <div className="form-section-head">
          <div><span className="eyebrow">НОВАЯ ЗАПИСЬ</span><h3>Регион, склад и товары</h3></div>
        </div>
        <div className="form-meta return-location-fields">
          <label>Область или город
            <select required value={region} onChange={event => { setRegion(event.target.value); setWarehouseId(''); }}>
              <option value="">Выберите регион...</option>
              {regions.map(item => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label>Склад
            <select required value={warehouseId} onChange={event => setWarehouseId(event.target.value)}>
              <option value="">Выберите склад...</option>
              {availableWarehouses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>
        <div className="warehouse-create-row">
          <label>Добавить склад для выбранного региона
            <input maxLength="100" value={newWarehouseName} onChange={event => setNewWarehouseName(event.target.value)} placeholder="Название нового склада" />
          </label>
          <button type="button" className="button outline" disabled={!region || !newWarehouseName.trim() || addingWarehouse} onClick={addWarehouse}>
            {addingWarehouse ? 'Добавляем...' : 'Добавить склад'} <Plus size={15} />
          </button>
        </div>
        {!availableWarehouses.length && region && <p className="warehouse-hint">Для этого региона пока нет складов. Добавьте первый склад выше.</p>}
        <section className="return-product-catalog">
          <div className="return-section-heading"><h4>Товар, количество и причина</h4><span>Цены не используются</span></div>
          {kurutProductGroups.map(group => <div className="return-product-group" key={group.title}>
            <h5>{group.title} <span>({group.products.length} позиций)</span></h5>
            <div className="return-product-list">
              {group.products.map(product => <div className="return-product-row" key={product}>
                <span>{product}</span>
                <input aria-label={`Количество: ${product}`} type="number" min="0" step="1" placeholder="0" value={quantities[product] || ''} onChange={event => setQuantities(current => ({ ...current, [product]: event.target.value }))} />
                <input aria-label={`Причина возврата: ${product}`} maxLength="500" placeholder="Например: повреждена упаковка" value={returnReasons[product] || ''} onChange={event => setReturnReasons(current => ({ ...current, [product]: event.target.value }))} />
              </div>)}
            </div>
          </div>)}
          {customProducts.length > 0 && <div className="return-product-group custom-products-group">
            <h5>Другие товары</h5>
            <div className="return-product-list">
              {customProducts.map(item => <div className="return-product-row custom-return-product" key={item.id}>
                <input aria-label="Название другого товара" maxLength="150" placeholder="Название товара" value={item.product} onChange={event => updateCustomProduct(item.id, 'product', event.target.value)} />
                <input aria-label="Количество другого товара" type="number" min="1" step="1" placeholder="Кол-во" value={item.quantity} onChange={event => updateCustomProduct(item.id, 'quantity', event.target.value)} />
                <input aria-label="Причина возврата другого товара" maxLength="500" placeholder="Например: повреждена упаковка" value={item.reason} onChange={event => updateCustomProduct(item.id, 'reason', event.target.value)} />
                <button type="button" className="remove-custom-product" aria-label="Удалить товар" onClick={() => setCustomProducts(current => current.filter(product => product.id !== item.id))}><X size={15} /></button>
              </div>)}
            </div>
          </div>}
          <button type="button" className="button outline add-product-button" onClick={addCustomProduct}><Plus size={15} /> Добавить другой товар</button>
        </section>
        <label className="return-batch-field">Партия курта
          <input required maxLength="100" value={batchNumber} onChange={event => setBatchNumber(event.target.value)} placeholder="Введите номер партии" />
        </label>
        <button className="button primary full" disabled={saving || !warehouseId}>{saving ? 'Сохраняем...' : 'Сохранить возврат'} <Check size={16} /></button>
      </form>
      <section className="card table-card">
        <div className="table-head return-history-head"><div><h3>Отчёты возврата за {selectedDate}</h3><span>{returns.length} отчётов</span></div><button type="button" className="button outline" disabled={!returns.length} onClick={exportReturns}><Download size={15} /> Excel</button></div>
        {returns.length ? <table className="return-history-table"><thead><tr><th>Регион</th><th>Склад</th><th>Товары</th><th>Кол-во всего</th><th>Партия</th><th>Добавил</th></tr></thead>
          <tbody>{returns.map(report => <tr key={report.id}><td data-label="Регион">{report.region || '—'}</td><td data-label="Склад">{report.warehouse || '—'}</td><td data-label="Товары"><div className="return-history-items">{report.items.map(item => <div key={item.id}><b>{item.product}</b> — {item.quantity} шт.<br /><small>Причина: {item.reason || 'не указана'}</small></div>)}</div></td><td data-label="Кол-во всего">{report.totalQuantity}</td><td data-label="Партия">{report.batchNumber}</td><td data-label="Добавил">{report.author}</td></tr>)}</tbody></table>
          : <p className="empty-state card-empty-state">За выбранную дату возвратов пока нет.</p>}
      </section>
    </div>
  </>;
}

function Settings({ user }) {
  return <><div className="page-intro"><div><span className="eyebrow">СИСТЕМА</span><h2>Настройки</h2><p>Параметры рабочего пространства и вашего профиля.</p></div></div><div className="settings-grid"><section className="card settings-card"><span className="eyebrow">ПРОФИЛЬ</span><h3>{user.name}</h3><p>{user.email}</p><div className="settings-line"><span>Роль</span><b>{roleNames[user.role]}</b></div><div className="settings-line"><span>Доступ</span><b className="ok-text">Активен</b></div></section><section className="card settings-card"><span className="eyebrow">РАБОЧЕЕ ПРОСТРАНСТВО</span><h3>ТОО «БАРАКА»</h3><p>Производственный контроль</p><div className="settings-line"><span>Часовой пояс</span><b>Asia / Almaty</b></div><div className="settings-line"><span>Версия системы</span><b>1.0.0</b></div></section></div></>;
}

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname.replace(/\/+$/, '') || '/');
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('baraka_user') || 'null'));
  const [token, setToken] = useState(() => localStorage.getItem('baraka_token') || '');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const navigateTo = useCallback((path, replace = false) => {
    const nextPath = path.replace(/\/+$/, '') || '/';
    if (window.location.pathname !== nextPath) {
      const method = replace ? 'replaceState' : 'pushState';
      window.history[method]({}, '', nextPath);
    }
    setPathname(nextPath);
  }, []);
  const setActive = useCallback(page => navigateTo(pagePaths[page] || '/main'), [navigateTo]);
  const active = pageByPath[pathname] || 'overview';
  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname.replace(/\/+$/, '') || '/');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  useEffect(() => {
    const authenticated = Boolean(user && token);
    if (!authenticated) {
      if (pathname.startsWith('/main')) navigateTo('/login', true);
      else if (pathname !== '/' && pathname !== '/login') navigateTo('/', true);
      return;
    }
    if (pathname === '/' || pathname === '/login') {
      navigateTo(user.role === 'returns' ? '/main/kurut-returns' : '/main', true);
      return;
    }
    const routePage = pageByPath[pathname];
    if (!routePage) {
      navigateTo('/main', true);
      return;
    }
    if (user.role === 'returns' && routePage !== 'kurut-returns') {
      navigateTo('/main/kurut-returns', true);
      return;
    }
    if (!fullAccessRoles.includes(user.role) && ['users', 'reports-all'].includes(routePage)) navigateTo('/main', true);
  }, [user, token, pathname, navigateTo]);
  const login = (nextUser, nextToken) => {
    localStorage.setItem('baraka_user', JSON.stringify(nextUser));
    localStorage.setItem('baraka_token', nextToken);
    setUser(nextUser);
    setToken(nextToken);
    navigateTo(nextUser.role === 'returns' ? '/main/kurut-returns' : '/main');
  };
  const logout = () => { localStorage.clear(); setUser(null); setToken(''); navigateTo('/', true); };
  useEffect(() => {
    if (!token) return;
    apiFetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(async response => {
        if (!response.ok) return logout();
        const data = await response.json();
        setUser(data.user);
      })
      .catch(() => {});
  }, [token]);
  if (!user || !token) {
    if (pathname === '/login' || pathname.startsWith('/main')) return <Login onAuth={login} onBack={() => navigateTo('/')} />;
    return <Home onLogin={() => navigateTo('/login')} />;
  }
  const canAccessKurutReturns = ['admin', 'manager', 'technologist', 'returns'].includes(user.role);
  const activePage = user.role === 'returns' ? 'kurut-returns' : active;
  const title = { overview: 'Главная', parties: 'Партии и связь', process: 'Этапы производства', suppliers: 'Поставщики', quality: 'Качество / ОТК', 'kurut-returns': 'Возврат курта', reports: 'Отчёты', users: 'Пользователи', 'reports-all': 'Все отчёты', settings: 'Настройки' }[activePage];
  const content = activePage === 'parties' ? <Parties token={token} selectedDate={selectedDate} /> : activePage === 'suppliers' ? <Suppliers token={token} user={user} /> : activePage === 'kurut-returns' && canAccessKurutReturns ? <KurutReturns token={token} selectedDate={selectedDate} /> : activePage === 'process' ? <Process /> : activePage === 'reports' || activePage === 'quality' ? <Reports token={token} user={user} selectedDate={selectedDate} /> : activePage === 'settings' ? <Settings user={user} /> : activePage === 'users' && fullAccessRoles.includes(user.role) ? <UsersAdmin token={token} /> : activePage === 'reports-all' && fullAccessRoles.includes(user.role) ? <Reports token={token} user={{ ...user, role: 'admin' }} selectedDate={selectedDate} /> : <Overview setActive={setActive} token={token} selectedDate={selectedDate} />;
  return <div className="app-shell"><Sidebar active={activePage} setActive={setActive} user={user} onLogout={logout} open={sidebarOpen} onClose={() => setSidebarOpen(false)} /><main className="main"><Header title={title} user={user} token={token} selectedDate={selectedDate} onDateChange={setSelectedDate} onMenu={() => setSidebarOpen(true)} setActive={setActive} /><div className="main-content">{content}</div></main></div>;
}

createRoot(document.getElementById('root')).render(<App />);
