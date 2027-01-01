'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { spawn } = require('child_process');
const { initDatabase, hashPassword, verifyPassword } = require('./db');
const {
  autoSchedule, nextPlanningStart, calcDurationMinutes, fmtDateTime, parseLocalDT, parseDateOnly, loadSettings,
  alignToWindow, advanceWork,
} = require('./scheduler');

let PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const productionDb = initDatabase({ reset: process.env.RESET_DB === '1' });
// 独立的内存演示库：正式数据与演示数据完全隔离，每次「演示账号登录」都会重置为默认演示数据
const demoContext = new AsyncLocalStorage();
let demoDb = initDatabase({ file: ':memory:' });
function resetDemoDb() {
  try { demoDb.close(); } catch (e) { /* ignore */ }
  demoDb = initDatabase({ file: ':memory:' });
}
// 通过请求上下文把数据库访问路由到正式库或演示库，正式会话永远碰不到演示库，演示会话也写不进正式库
const db = new Proxy({}, {
  get(_target, prop) {
    const ctx = demoContext.getStore();
    const active = ctx && ctx.mode === 'demo' ? demoDb : productionDb;
    const value = active[prop];
    return typeof value === 'function' ? value.bind(active) : value;
  },
  set(_target, prop, value) {
    const ctx = demoContext.getStore();
    const active = ctx && ctx.mode === 'demo' ? demoDb : productionDb;
    active[prop] = value;
    return true;
  },
});

const sessions = new Map(); // token -> { type, id, name, role, username }

// ---------------------------------------------------------------------------
// 通用工具
// ---------------------------------------------------------------------------
function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function compactDate(d) { return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }
function dayStart(d, h) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, 0, 0, 0); }
function addDaysDate(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function round1(n) { return Math.round(n * 10) / 10; }
function pct(a, b) { return b > 0 ? Math.round((a / b) * 1000) / 10 : 0; }
function parseArray(text) {
  try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
function intval(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : fallback; }
function numval(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function strval(v) { return String(v == null ? '' : v).trim(); }
function normalizeDateStr(v) {
  const s = strval(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime()) || fmtDate(d) !== s) return '';
  return s;
}
// 员工照片仅接受离线内嵌图片（前端会压缩为 360px JPEG），限制体积避免数据库膨胀
function sanitizePhotoData(v) {
  if (v == null) return { present: false, value: '' };
  const s = String(v).trim();
  if (!s) return { present: true, value: '' };
  if (s.length > 900 * 1024) return { error: '员工照片过大，请重新选择图片（建议小于 600KB）' };
  const raster = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(s);
  const seedSvg = /^data:image\/svg\+xml;charset=UTF-8,[A-Za-z0-9%()._\-!*'~]+$/i.test(s);
  if (!raster && !seedSvg) return { error: '照片格式不支持，请上传 JPG / PNG / WebP 图片' };
  return { present: true, value: s };
}
function genPassword(prefix) { return `${prefix}@${crypto.randomInt(1000, 10000)}`; }

function getSettingsObj() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) obj[r.key] = r.value;
  return obj;
}

function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, String(value));
}

function getLanUrl() {
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const ni of nets[name] || []) {
        if (ni.family === 'IPv4' && !ni.internal && ni.address && !ni.address.startsWith('169.254.')) {
          return `http://${ni.address}:${PORT}`;
        }
      }
    }
  } catch (e) { /* ignore */ }
  return `http://localhost:${PORT}`;
}

// 手机扫码后直达系统登录页（不携带员工工牌凭证，不会自动登录他人账号）
function getLoginUrl() {
  return `${getLanUrl()}/#/login`;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch (e) { /* ignore */ }
}

function logActivity(orderId, type, title, detail, actor, at = null) {
  db.prepare('INSERT INTO activity_logs (order_id, type, title, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(orderId || null, type, title, detail || '', actor || '', at || fmtDateTime(new Date()));
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) { reject(new Error('请求内容过大')); req.destroy(); return; }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('请求数据格式有误')); }
    });
    req.on('error', reject);
  });
}

// ---------------------------------------------------------------------------
// 鉴权
// ---------------------------------------------------------------------------
function authUser(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  return sessions.get(token) || null;
}

function withMode(user, mode) {
  return { ...user, demo_mode: mode === 'demo' };
}
function makeSession(res, user, mode = 'prod') {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, { ...user, mode });
  return sendJson(res, 200, { token, user: withMode(user, mode) });
}

function currentAdmin(req, res) {
  const s = authUser(req);
  if (!s) { sendJson(res, 401, { error: '登录已失效，请重新登录' }); return null; }
  if (s.type !== 'admin') { sendJson(res, 403, { error: '仅管理员可以执行该操作' }); return null; }
  return s;
}

// 管理员账号管理仅限在职超级管理员；返回数据库中的最新角色，避免使用旧会话快照
function requireSuperAdmin(admin, res) {
  const row = db.prepare('SELECT id, name, username, role, status FROM admins WHERE id = ?').get(admin.id);
  if (!row || row.status !== '在职') { sendJson(res, 401, { error: '管理员账号不可用，请重新登录' }); return null; }
  if (row.role !== '超级管理员') { sendJson(res, 403, { error: '仅超级管理员可以管理管理员账号' }); return null; }
  return row;
}

function revokeAdminSessions(id) {
  for (const [tk, sess] of sessions) {
    if (sess && sess.type === 'admin' && sess.id === id) sessions.delete(tk);
  }
}

function currentEmployee(req, res) {
  const s = authUser(req);
  if (!s) { sendJson(res, 401, { error: '登录已失效，请重新登录' }); return null; }
  if (s.type !== 'employee') { sendJson(res, 403, { error: '请使用员工账号登录' }); return null; }
  return s;
}

function publicUser(u) {
  if (u.type === 'admin') return { type: 'admin', id: u.id, name: u.name, username: u.username, role: u.role };
  return { type: 'employee', id: u.id, name: u.name, username: u.username, emp_no: u.emp_no, role: '员工' };
}

// ---------------------------------------------------------------------------
// 业务读取辅助
// ---------------------------------------------------------------------------
function getEmployeeRaw(id) {
  const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!e) return null;
  return { ...e, skills: parseArray(e.skills), machine_ids: parseArray(e.machine_ids).map(Number).filter(Boolean) };
}

function querySchedules(where = '', params = []) {
  const sql = `
    SELECT s.*, o.order_no, o.customer, o.product_name, o.due_date, o.priority AS order_priority, o.status AS order_status,
      o.unit_price, o.notes AS order_notes,
      p.name AS process_name, p.machine_type AS req_machine_type, p.minutes_per_piece, p.setup_minutes,
      (SELECT COUNT(*) FROM order_processes op WHERE op.order_id = o.id) AS process_count,
      m.code AS machine_code, m.name AS machine_name, m.type AS machine_type, m.capacity_hours,
      e.name AS employee_name, e.emp_no AS employee_no
    FROM schedules s
    JOIN orders o ON o.id = s.order_id
    JOIN order_processes p ON p.id = s.process_id
    LEFT JOIN machines m ON m.id = s.machine_id
    LEFT JOIN employees e ON e.id = s.employee_id
    ${where}
  `;
  return db.prepare(sql).all(...params).map(decorateSchedule);
}

function decorateSchedule(s) {
  const plannedQty = Number(s.planned_qty) || 0;
  const actualQty = Number(s.actual_qty) || 0;
  const start = parseLocalDT(s.planned_start);
  const end = parseLocalDT(s.planned_end);
  const now = Date.now();
  return {
    ...s,
    progress_pct: plannedQty > 0 ? Math.min(100, Math.round((actualQty / plannedQty) * 100)) : 0,
    remaining_qty: Math.max(0, plannedQty - actualQty),
    duration_hours: round1(Math.max(0, (end.getTime() - start.getTime()) / 3600000)),
    is_overdue: s.status !== '已完成' && end.getTime() < now,
    is_current: s.status === '进行中',
  };
}

function decorateOrder(order, procs, scheds, now = new Date()) {
  const today = fmtDate(now);
  const dueEnd = new Date(order.due_date + 'T23:59:59');
  const myProcs = procs.filter(p => p.order_id === order.id).sort((a, b) => a.seq - b.seq);
  const myScheds = scheds.filter(s => s.order_id === order.id).sort((a, b) => a.seq - b.seq || String(a.planned_start).localeCompare(String(b.planned_start)));
  const processCount = myProcs.length;
  // 同一道工序可能拆成多个并行批次：该工序所有批次全部完成且计划数量覆盖订单数量，才算该道工序完成
  let completedCount = 0;
  for (const p of myProcs) {
    const rows = myScheds.filter(s => s.process_id === p.id);
    if (!rows.length) continue;
    const plannedQty = rows.reduce((sum, s) => sum + (Number(s.planned_qty) || 0), 0);
    if (rows.every(s => s.status === '已完成') && plannedQty >= Number(order.qty || 0)) completedCount++;
  }
  const plannedEnd = myScheds.reduce((m, s) => (!m || String(s.planned_end) > m ? String(s.planned_end) : m), '');
  const plannedStart = myScheds.reduce((m, s) => (!m || String(s.planned_start) < m ? String(s.planned_start) : m), '');
  const overdueTasks = myScheds.filter(s => s.is_overdue);
  const status = order.status;
  let risk = false, risk_reason = '', delay_days = 0;

  if (status === '已发货' || status === '已完成') {
    if (order.shipped_at && String(order.shipped_at).slice(0, 10) > order.due_date) {
      risk = true;
      risk_reason = `实际发货晚于承诺交期（${String(order.shipped_at).slice(0, 10)}）`;
      delay_days = Math.max(1, Math.ceil((parseLocalDT(order.shipped_at).getTime() - dueEnd.getTime()) / 86400000));
    }
  } else if (status === '待发货') {
    if (today > order.due_date) {
      risk = true;
      risk_reason = '成品已完工入库，但已超过承诺交期，请尽快安排发货';
      delay_days = Math.ceil((parseLocalDT(today + ' 00:00:00').getTime() - dueEnd.getTime()) / 86400000);
    }
  } else if (status === '待排产') {
    const daysLeft = Math.ceil((dueEnd.getTime() - now.getTime()) / 86400000);
    if (daysLeft <= 2) {
      risk = true;
      delay_days = Math.max(0, Math.abs(daysLeft));
      risk_reason = daysLeft < 0 ? `已超交期 ${Math.abs(daysLeft)} 天，尚未排产` : `距交期仅剩 ${daysLeft} 天，尚未排产`;
    }
  } else if (status === '已排产' || status === '生产中') {
    if (plannedEnd && plannedEnd > order.due_date + ' 23:59:59') {
      risk = true;
      delay_days = Math.max(1, Math.ceil((parseLocalDT(plannedEnd).getTime() - dueEnd.getTime()) / 86400000));
      risk_reason = `排程预计 ${plannedEnd.slice(5, 16)} 完工，超出交期 ${delay_days} 天`;
    } else if (overdueTasks.length > 0 && status === '生产中') {
      risk = true;
      risk_reason = `有 ${overdueTasks.length} 道工序已超计划完成时间（${overdueTasks[0].process_name}）`;
    } else if (!plannedEnd && status === '已排产') {
      risk = true;
      risk_reason = '订单缺少排产明细，请重新排产';
    }
  }

  let progressPct;
  if (status === '待发货' || status === '已发货' || status === '已完成') progressPct = 100;
  else progressPct = processCount > 0 ? Math.round((completedCount / processCount) * 100) : 0;

  let currentProcess = null;
  for (const st of ['进行中', '暂停', '待开始']) {
    const f = myScheds.find(s => s.status === st);
    if (f) { currentProcess = f; break; }
  }

  return {
    ...order,
    process_count: processCount,
    completed_count: completedCount,
    progress_pct: progressPct,
    planned_start: plannedStart || null,
    planned_end: plannedEnd || null,
    risk,
    risk_reason,
    delay_days,
    current_process: currentProcess ? {
      name: currentProcess.process_name, seq: currentProcess.seq, status: currentProcess.status,
      machine_code: currentProcess.machine_code, employee_name: currentProcess.employee_name,
    } : null,
    processes: myProcs,
    schedules: myScheds,
  };
}

function getDecoratedOrders(now = new Date()) {
  const orders = db.prepare('SELECT * FROM orders ORDER BY datetime(created_at) DESC, id DESC').all();
  const procs = db.prepare('SELECT * FROM order_processes ORDER BY order_id, seq').all();
  const scheds = querySchedules('ORDER BY s.order_id, s.seq, s.planned_start');
  return orders.map(o => decorateOrder(o, procs, scheds, now));
}

function getOrderDetail(id) {
  const order = getDecoratedOrders().find(o => o.id === id);
  if (!order) return null;
  order.logs = db.prepare('SELECT * FROM activity_logs WHERE order_id = ? ORDER BY datetime(created_at) DESC, id DESC').all(id);
  order.shipments = db.prepare('SELECT * FROM shipments WHERE order_id = ? ORDER BY datetime(shipped_at) DESC').all(id);
  order.report_count = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE order_id = ?').get(id).c;
  order.shipment_count = order.shipments.length;
  return order;
}

function nextOrderNo() {
  const prefix = `SO-${compactDate(new Date())}-`;
  const rows = db.prepare('SELECT order_no FROM orders WHERE order_no LIKE ?').all(prefix + '%');
  let max = 0;
  for (const r of rows) max = Math.max(max, intval(r.order_no.slice(prefix.length)));
  return prefix + String(max + 1).padStart(3, '0');
}

function nextShipmentNo() {
  const prefix = `SH-${compactDate(new Date())}-`;
  const rows = db.prepare('SELECT shipment_no FROM shipments WHERE shipment_no LIKE ?').all(prefix + '%');
  let max = 0;
  for (const r of rows) max = Math.max(max, intval(r.shipment_no.slice(prefix.length)));
  return prefix + String(max + 1).padStart(3, '0');
}

function nextIncidentNo() {
  const prefix = `EX-${compactDate(new Date())}-`;
  const rows = db.prepare('SELECT incident_no FROM incidents WHERE incident_no LIKE ?').all(prefix + '%');
  let max = 0;
  for (const r of rows) max = Math.max(max, intval(r.incident_no.slice(prefix.length)));
  return prefix + String(max + 1).padStart(3, '0');
}

/** 某设备在某个自然日的可用窗口内，被排程占用的工时（小时） */
function overlapHoursForDay(schedule, dayDate, startHour, capacityHours) {
  const ds = dayStart(dayDate, startHour);
  const de = new Date(ds.getTime() + capacityHours * 3600000);
  const s = parseLocalDT(schedule.planned_start).getTime();
  const e = parseLocalDT(schedule.planned_end).getTime();
  return Math.max(0, Math.min(e, de.getTime()) - Math.max(s, ds.getTime())) / 3600000;
}

function buildCapacityForecast(days = 7, now = new Date()) {
  const settings = getSettingsObj();
  const startHour = Number(settings.work_start_hour ?? 8);
  const machines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const schedules = db.prepare('SELECT s.*, m.capacity_hours, m.type AS mtype FROM schedules s JOIN machines m ON m.id = s.machine_id').all();
  const types = [...new Set(machines.map(m => m.type))];
  const rows = [];
  let totalCap = 0, totalSched = 0;
  for (let i = 0; i < days; i++) {
    const d0 = addDaysDate(now, i);
    let cap = 0, sched = 0;
    const byType = {};
    for (const t of types) byType[t] = 0;
    for (const m of machines) {
      if (['维修', '保养'].includes(m.status)) continue;
      cap += Number(m.capacity_hours) || 0;
    }
    for (const s of schedules) {
      const h = overlapHoursForDay(s, d0, startHour, Number(s.capacity_hours) || 8);
      if (h > 0) {
        sched += h;
        byType[s.mtype] = (byType[s.mtype] || 0) + h;
      }
    }
    totalCap += cap; totalSched += sched;
    const cleanByType = {};
    for (const t of types) cleanByType[t] = round1(byType[t] || 0);
    rows.push({
      date: fmtDate(d0),
      label: `${d0.getMonth() + 1}/${d0.getDate()}`,
      weekday: '周' + ['日', '一', '二', '三', '四', '五', '六'][d0.getDay()],
      is_today: i === 0,
      capacity_hours: round1(cap),
      scheduled_hours: round1(sched),
      load_pct: cap > 0 ? Math.round((sched / cap) * 100) : 0,
      by_type: cleanByType,
    });
  }
  return {
    days: rows, types,
    total_capacity: round1(totalCap), total_scheduled: round1(totalSched),
    avg_load: totalCap > 0 ? Math.round((totalSched / totalCap) * 100) : 0,
  };
}

function buildMachineUtil(machines, schedules, days, now) {
  const startHour = Number(getSettingsObj().work_start_hour ?? 8);
  const result = [];
  for (const m of machines) {
    let hours = 0;
    const mine = schedules.filter(s => s.machine_id === m.id);
    for (let i = 0; i < days; i++) {
      const d0 = addDaysDate(now, i);
      for (const s of mine) hours += overlapHoursForDay(s, d0, startHour, Number(m.capacity_hours) || 8);
    }
    const cap = days * (Number(m.capacity_hours) || 0);
    result.push({ id: m.id, code: m.code, name: m.name, type: m.type, status: m.status, hours: round1(hours), capacity: round1(cap), pct: pct(hours, cap) });
  }
  return result.sort((a, b) => b.pct - a.pct);
}

// ---------------------------------------------------------------------------
// 仪表盘
// ---------------------------------------------------------------------------
function buildDashboard() {
  const now = new Date();
  const today = fmtDate(now);
  const orders = getDecoratedOrders(now);
  const machines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const scheds = querySchedules();
  const reports = db.prepare('SELECT wr.*, o.unit_price, o.order_no, o.product_name FROM work_reports wr JOIN orders o ON o.id = wr.order_id').all();
  const incidents = db.prepare('SELECT i.*, o.order_no, m.code AS machine_code, m.name AS machine_name FROM incidents i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN machines m ON m.id = i.machine_id ORDER BY datetime(i.created_at) DESC').all();
  const settings = getSettingsObj();

  const openOrders = orders.filter(o => ['待排产', '已排产', '生产中', '待发货'].includes(o.status));
  const activeValue = orders.filter(o => ['已排产', '生产中'].includes(o.status)).reduce((s, o) => s + (Number(o.amount) || 0), 0);
  const pendingCount = orders.filter(o => o.status === '待排产').length;
  const runningMachines = machines.filter(m => m.status === '运行').length;
  const todayReports = reports.filter(r => String(r.reported_at).slice(0, 10) === today);
  const todayGood = todayReports.reduce((s, r) => s + (Number(r.good_qty) || 0), 0);
  const todayDefect = todayReports.reduce((s, r) => s + (Number(r.defect_qty) || 0), 0);
  const totalGood = reports.reduce((s, r) => s + (Number(r.good_qty) || 0), 0);
  const totalDefect = reports.reduce((s, r) => s + (Number(r.defect_qty) || 0), 0);
  const totalQty = totalGood + totalDefect;
  const riskOrders = orders.filter(o => o.risk);
  const evaluated = orders.filter(o => o.status !== '已取消').length;
  const onTimeRate = evaluated > 0 ? Math.round(((evaluated - riskOrders.length) / evaluated) * 1000) / 10 : 100;

  const forecast = buildCapacityForecast(7, now);

  const machineCounts = {
    '运行': machines.filter(m => m.status === '运行').length,
    '待机': machines.filter(m => m.status === '待机').length,
    '保养': machines.filter(m => m.status === '保养').length,
    '维修': machines.filter(m => m.status === '维修').length,
  };

  const sortedActive = [...openOrders].sort((a, b) => {
    if (a.risk !== b.risk) return a.risk ? -1 : 1;
    if (a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
    const pw = { '高': 0, '中': 1, '低': 2 };
    return (pw[a.priority] ?? 1) - (pw[b.priority] ?? 1);
  }).slice(0, 6).map(o => ({
    id: o.id, order_no: o.order_no, customer: o.customer, product_name: o.product_name, qty: o.qty,
    due_date: o.due_date, priority: o.priority, status: o.status, progress_pct: o.progress_pct,
    completed_count: o.completed_count, process_count: o.process_count, risk: o.risk, risk_reason: o.risk_reason,
    amount: o.amount, current_process: o.current_process, planned_end: o.planned_end,
  }));

  const events = db.prepare('SELECT * FROM activity_logs ORDER BY datetime(created_at) DESC, id DESC LIMIT 9').all();

  const machineUtil = buildMachineUtil(machines, scheds, 7, now);

  // 风险与异常提示
  const alerts = [];
  for (const o of riskOrders.slice(0, 4)) {
    alerts.push({
      kind: 'order', level: (o.delay_days > 0 || o.status === '待排产') ? 'high' : 'medium',
      title: `${o.order_no} · ${o.customer}`, detail: o.risk_reason, page: 'orders', order_id: o.id,
    });
  }
  for (const inc of incidents.filter(i => i.status !== '已解决').slice(0, 3)) {
    alerts.push({
      kind: 'incident', level: inc.severity === '高' ? 'high' : inc.severity === '中' ? 'medium' : 'info',
      title: `${inc.type} · ${inc.incident_no}`, detail: inc.description, page: 'quality',
    });
  }
  for (const m of machines.filter(m => ['保养', '维修'].includes(m.status))) {
    alerts.push({
      kind: 'machine', level: m.status === '维修' ? 'high' : 'info',
      title: `${m.code} ${m.name} · ${m.status}`, detail: m.status === '保养' ? '设备处于保养状态，暂不参与自动排产' : '设备维修中，暂不参与自动排产', page: 'machines',
    });
  }
  const levelOrder = { high: 0, medium: 1, info: 2 };
  alerts.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);

  return {
    generated_at: fmtDateTime(now),
    today,
    company_name: settings.company_name || '鼎峰精密制造有限公司',
    kpis: {
      active_orders: openOrders.length,
      active_value: activeValue,
      pending_count: pendingCount,
      running_machines: runningMachines,
      total_machines: machines.length,
      running_rate: pct(runningMachines, machines.length),
      avg_load: forecast.avg_load,
      today_good: todayGood,
      today_defect: todayDefect,
      today_yield: totalQtyToday(todayGood, todayDefect),
      risk_count: riskOrders.length,
      on_time_rate: onTimeRate,
      evaluated_orders: evaluated,
      overall_yield: pct(totalGood, totalQty),
      total_qty: totalQty,
      total_good: totalGood,
      total_defect: totalDefect,
      active_production: orders.filter(o => o.status === '生产中').length,
    },
    forecast,
    machine_counts: machineCounts,
    active_orders: sortedActive,
    events,
    machine_util: machineUtil,
    alerts: alerts.slice(0, 6),
  };
}

function totalQtyToday(good, defect) { return pct(good, good + defect); }

// ---------------------------------------------------------------------------
// 排产看板
// ---------------------------------------------------------------------------
function buildScheduleBoard(days = 10) {
  const now = new Date();
  const today = fmtDate(now);
  const rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const rangeEnd = addDaysDate(rangeStart, days);
  const machines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const allScheds = querySchedules('ORDER BY s.planned_start ASC');
  const schedules = allScheds.filter(s => {
    const st = parseLocalDT(s.planned_start).getTime();
    const en = parseLocalDT(s.planned_end).getTime();
    return en > rangeStart.getTime() && st < rangeEnd.getTime();
  });
  const orders = getDecoratedOrders(now);
  const pending = orders.filter(o => o.status === '待排产').sort((a, b) => {
    if (a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
    const pw = { '高': 0, '中': 1, '低': 2 };
    return (pw[a.priority] ?? 1) - (pw[b.priority] ?? 1);
  });
  const settings = getSettingsObj();
  const efficiency = Number(settings.work_efficiency ?? 0.9);
  const pendingOrders = pending.map(o => {
    const hours = o.processes.reduce((sum, p) => sum + ((Number(p.setup_minutes) || 0) + (Number(p.minutes_per_piece) || 0) * o.qty), 0) / 60 / Math.max(0.1, efficiency);
    return {
      id: o.id, order_no: o.order_no, customer: o.customer, product_name: o.product_name, qty: o.qty,
      due_date: o.due_date, priority: o.priority, process_count: o.process_count, amount: o.amount,
      estimated_hours: round1(hours), risk: o.risk, risk_reason: o.risk_reason, created_at: o.created_at,
    };
  });
  const forecast = buildCapacityForecast(7, now);
  const availMachines = machines.filter(m => ['运行', '待机'].includes(m.status));
  const daysArr = [];
  for (let i = 0; i < days; i++) {
    const d = addDaysDate(now, i);
    daysArr.push({ date: fmtDate(d), day: d.getDate(), month: d.getMonth() + 1, weekday: ['日', '一', '二', '三', '四', '五', '六'][d.getDay()], is_today: i === 0 });
  }
  const nextStart = nextPlanningStart(now, Number(settings.work_start_hour ?? 8));
  const recentLogs = db.prepare("SELECT * FROM activity_logs WHERE type = 'schedule' ORDER BY datetime(created_at) DESC, id DESC LIMIT 4").all();
  return {
    generated_at: fmtDateTime(now),
    today,
    range: { start: fmtDateTime(rangeStart), end: fmtDateTime(rangeEnd), days },
    days: daysArr,
    machines,
    schedules,
    pending_orders: pendingOrders,
    stats: {
      pending_count: pendingOrders.length,
      pending_hours: round1(pendingOrders.reduce((s, o) => s + o.estimated_hours, 0)),
      available_machines: availMachines.length,
      total_machines: machines.length,
      capacity_7d: forecast.total_capacity,
      planned_7d: forecast.total_scheduled,
      load_pct: forecast.avg_load,
      next_start: fmtDateTime(nextStart),
      efficiency: Math.round(efficiency * 100),
      work_start_hour: Number(settings.work_start_hour ?? 8),
    },
    capacity: forecast,
    recent_logs: recentLogs,
  };
}

// ---------------------------------------------------------------------------
// 员工工作台
// ---------------------------------------------------------------------------
function buildEmployeeWorkspace(empId) {
  const emp = getEmployeeRaw(empId);
  if (!emp) return null;
  const now = new Date();
  const today = fmtDate(now);
  const allMachines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const scheds = querySchedules('WHERE s.employee_id = ? ORDER BY s.planned_start ASC', [empId]);
  const statusWeight = { '进行中': 0, '暂停': 1, '待开始': 2, '已完成': 3 };
  const active = scheds.filter(s => s.status !== '已完成').sort((a, b) => {
    const wa = statusWeight[a.status] ?? 9, wb = statusWeight[b.status] ?? 9;
    if (wa !== wb) return wa - wb;
    return String(a.planned_start).localeCompare(String(b.planned_start));
  });
  const completedToday = scheds.filter(s => s.status === '已完成' && (
    String(s.actual_end || s.planned_end || '').slice(0, 10) === today || String(s.planned_end || '').slice(0, 10) === today
  )).sort((a, b) => String(b.actual_end || b.planned_end).localeCompare(String(a.actual_end || a.planned_end)));

  const machineIdSet = new Set(emp.machine_ids.map(Number));
  for (const s of [...active, ...completedToday]) if (s.machine_id) machineIdSet.add(Number(s.machine_id));
  const machines = allMachines.filter(m => machineIdSet.has(m.id)).map(m => {
    const tasks = active.filter(s => s.machine_id === m.id);
    const doneToday = completedToday.filter(s => s.machine_id === m.id);
    return { ...m, tasks, completed_today: doneToday, current_task: tasks.find(t => t.status === '进行中' || t.status === '暂停') || tasks[0] || null };
  });

  const reports = db.prepare(`
    SELECT wr.*, o.order_no, o.customer, o.product_name, p.name AS process_name, m.code AS machine_code
    FROM work_reports wr JOIN orders o ON o.id = wr.order_id
    LEFT JOIN order_processes p ON p.id = wr.process_id
    LEFT JOIN machines m ON m.id = wr.machine_id
    WHERE wr.employee_id = ? ORDER BY datetime(wr.reported_at) DESC, wr.id DESC LIMIT 30
  `).all(empId);

  const tasks = [...active, ...completedToday];
  const todayTasks = tasks.filter(s => String(s.planned_start).slice(0, 10) === today || ['进行中', '暂停'].includes(s.status));
  return {
    generated_at: fmtDateTime(now),
    today,
    emp: {
      id: emp.id, emp_no: emp.emp_no, name: emp.name, position: emp.position, shift: emp.shift, phone: emp.phone,
      username: emp.username, initial_password: emp.initial_password, skills: emp.skills, machine_ids: emp.machine_ids,
      must_change_password: emp.must_change_password,
    },
    summary: {
      machine_count: machines.length,
      active_task_count: active.length,
      today_task_count: todayTasks.length,
      in_progress_count: tasks.filter(s => s.status === '进行中').length,
      paused_count: tasks.filter(s => s.status === '暂停').length,
      completed_today_count: completedToday.length,
    },
    machines,
    tasks,
    reports,
  };
}

function refreshMachineStatus(machineId) {
  if (!machineId) return;
  const m = db.prepare('SELECT id, status FROM machines WHERE id = ?').get(machineId);
  if (!m || !['运行', '待机'].includes(m.status)) return;
  const activeCount = db.prepare("SELECT COUNT(*) AS c FROM schedules WHERE machine_id = ? AND status = '进行中'").get(machineId).c;
  const target = activeCount > 0 ? '运行' : '待机';
  if (target !== m.status) db.prepare('UPDATE machines SET status = ? WHERE id = ?').run(target, machineId);
}

function isOrderFullyScheduled(orderId, orderQty) {
  const totalProcs = db.prepare('SELECT COUNT(*) AS c FROM order_processes WHERE order_id = ?').get(orderId).c;
  if (!totalProcs) return false;
  const rows = db.prepare('SELECT process_id, SUM(planned_qty) AS planned FROM schedules WHERE order_id = ? GROUP BY process_id').all(orderId);
  if (rows.length < totalProcs) return false;
  return rows.every(r => Number(r.planned || 0) >= Number(orderQty || 0));
}

function isOrderAllProcessesComplete(orderId, orderQty) {
  const procs = db.prepare('SELECT id FROM order_processes WHERE order_id = ?').all(orderId);
  if (!procs.length) return false;
  for (const p of procs) {
    const rows = db.prepare('SELECT status, planned_qty, actual_qty FROM schedules WHERE order_id = ? AND process_id = ?').all(orderId, p.id);
    if (!rows.length) return false;
    if (!rows.every(r => r.status === '已完成')) return false;
    const actualTotal = rows.reduce((sum, r) => sum + (Number(r.actual_qty) || 0), 0);
    const plannedTotal = rows.reduce((sum, r) => sum + (Number(r.planned_qty) || 0), 0);
    if (actualTotal < Number(orderQty || 0) || plannedTotal < Number(orderQty || 0)) return false;
  }
  return true;
}

function maybeAdvanceOrder(orderId, actor, at) {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
  if (!order) return null;
  const total = db.prepare('SELECT COUNT(*) AS c FROM schedules WHERE order_id = ?').get(orderId).c;
  const started = db.prepare("SELECT COUNT(*) AS c FROM schedules WHERE order_id = ? AND (status IN ('进行中','暂停','已完成') OR actual_start IS NOT NULL)").get(orderId).c;
  if (total > 0 && isOrderAllProcessesComplete(orderId, order.qty) && !['待发货', '已发货', '已完成', '已取消'].includes(order.status)) {
    const procCount = db.prepare('SELECT COUNT(*) AS c FROM order_processes WHERE order_id = ?').get(orderId).c;
    db.prepare("UPDATE orders SET status = '待发货', completed_at = COALESCE(completed_at, ?) WHERE id = ?").run(at, orderId);
    logActivity(orderId, 'complete', '全部工序完工', `${procCount} 道工序全部完成（含并行批次），${order.qty} 件成品已入库，进入待发货`, actor, at);
  } else if (started > 0 && order.status === '已排产') {
    db.prepare("UPDATE orders SET status = '生产中' WHERE id = ?").run(orderId);
  }
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
}

function getScheduleForEmployee(scheduleId, empId) {
  const rows = querySchedules('WHERE s.id = ? AND s.employee_id = ?', [scheduleId, empId]);
  return rows[0] || null;
}

// ---------------------------------------------------------------------------
// 质量与异常
// ---------------------------------------------------------------------------
function buildQuality() {
  const reports = db.prepare(`
    SELECT wr.*, o.order_no, o.customer, o.product_name, o.unit_price, o.qty AS order_qty,
      p.name AS process_name, e.name AS employee_name, e.emp_no, m.code AS machine_code
    FROM work_reports wr JOIN orders o ON o.id = wr.order_id
    LEFT JOIN order_processes p ON p.id = wr.process_id
    LEFT JOIN employees e ON e.id = wr.employee_id
    LEFT JOIN machines m ON m.id = wr.machine_id
    ORDER BY datetime(wr.reported_at) DESC, wr.id DESC
  `).all();
  const incidents = db.prepare(`
    SELECT i.*, o.order_no, o.customer, o.product_name, m.code AS machine_code, m.name AS machine_name
    FROM incidents i LEFT JOIN orders o ON o.id = i.order_id LEFT JOIN machines m ON m.id = i.machine_id
    ORDER BY datetime(i.created_at) DESC, i.id DESC
  `).all();
  let totalQty = 0, totalGood = 0, totalDefect = 0, defectValue = 0;
  const reasonMap = new Map();
  const processMap = new Map();
  const empMap = new Map();
  for (const r of reports) {
    const q = Number(r.qty) || 0, g = Number(r.good_qty) || 0, d = Number(r.defect_qty) || 0;
    totalQty += q; totalGood += g; totalDefect += d;
    defectValue += d * (Number(r.unit_price) || 0);
    if (d > 0) {
      const reason = r.defect_reason || '未填写原因';
      const rr = reasonMap.get(reason) || { reason, count: 0, qty: 0 };
      rr.count += 1; rr.qty += d; reasonMap.set(reason, rr);
    }
    if (r.process_name) {
      const pp = processMap.get(r.process_name) || { process_name: r.process_name, good: 0, defect: 0, qty: 0 };
      pp.good += g; pp.defect += d; pp.qty += q; processMap.set(r.process_name, pp);
    }
    if (r.employee_name) {
      const key = `${r.emp_no || ''}|${r.employee_name}`;
      const ee = empMap.get(key) || { employee_name: r.employee_name, emp_no: r.emp_no || '', good: 0, defect: 0, qty: 0 };
      ee.good += g; ee.defect += d; ee.qty += q; empMap.set(key, ee);
    }
  }
  const reasons = [...reasonMap.values()].sort((a, b) => b.qty - a.qty);
  const maxReason = reasons.length ? reasons[0].qty : 1;
  reasons.forEach(r => { r.share_pct = totalDefect > 0 ? Math.round((r.qty / totalDefect) * 1000) / 10 : 0; r.bar_pct = Math.round((r.qty / maxReason) * 100); });
  const processYield = [...processMap.values()].map(p => ({ ...p, yield_rate: pct(p.good, p.qty) })).sort((a, b) => a.yield_rate - b.yield_rate);
  const employeeQuality = [...empMap.values()].map(e => ({ ...e, yield_rate: pct(e.good, e.qty) })).sort((a, b) => b.qty - a.qty);
  return {
    summary: {
      total_reports: reports.length, total_qty: totalQty, good_qty: totalGood, defect_qty: totalDefect,
      yield_rate: pct(totalGood, totalQty), defect_value: Math.round(defectValue),
      open_incidents: incidents.filter(i => i.status !== '已解决').length,
      total_incidents: incidents.length,
    },
    reasons, process_yield: processYield, employee_quality: employeeQuality,
    defect_reports: reports.filter(r => (Number(r.defect_qty) || 0) > 0).slice(0, 40),
    incidents,
  };
}

// ---------------------------------------------------------------------------
// 设备与员工列表
// ---------------------------------------------------------------------------
function buildMachinesData() {
  const now = new Date();
  const today = fmtDate(now);
  const machines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const scheds = querySchedules('ORDER BY s.planned_start ASC');
  const util = buildMachineUtil(machines, scheds, 7, now);
  const utilMap = new Map(util.map(u => [u.id, u]));
  const data = machines.map(m => {
    const mine = scheds.filter(s => s.machine_id === m.id);
    const active = mine.filter(s => s.status !== '已完成');
    const current = mine.find(s => s.status === '进行中') || mine.find(s => s.status === '暂停') || null;
    const next = active.filter(s => s.status === '待开始').sort((a, b) => String(a.planned_start).localeCompare(String(b.planned_start)))[0] || null;
    const todayTasks = active.filter(s => String(s.planned_start).slice(0, 10) === today || ['进行中', '暂停'].includes(s.status));
    return { ...m, current_task: current, next_task: next, today_task_count: todayTasks.length, util_7d: utilMap.get(m.id)?.pct || 0, scheduled_hours_7d: utilMap.get(m.id)?.hours || 0 };
  });
  return {
    machines: data,
    summary: {
      total: machines.length,
      running: machines.filter(m => m.status === '运行').length,
      idle: machines.filter(m => m.status === '待机').length,
      maintenance: machines.filter(m => m.status === '保养').length,
      repair: machines.filter(m => m.status === '维修').length,
      avg_util: util.length ? Math.round(util.reduce((s, u) => s + u.pct, 0) / util.length) : 0,
    },
    types: [...new Set(machines.map(m => m.type))],
  };
}

function buildEmployeesData() {
  const now = new Date();
  const today = fmtDate(now);
  const employees = db.prepare('SELECT * FROM employees ORDER BY emp_no').all().map(e => ({ ...e, skills: parseArray(e.skills), machine_ids: parseArray(e.machine_ids).map(Number).filter(Boolean) }));
  const machines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const scheds = querySchedules('ORDER BY s.planned_start ASC');
  const machineMap = new Map(machines.map(m => [m.id, m]));
  const list = employees.map(e => {
    const tasks = scheds.filter(s => s.employee_id === e.id);
    const active = tasks.filter(s => s.status !== '已完成');
    const current = tasks.find(s => s.status === '进行中') || tasks.find(s => s.status === '暂停') || null;
    const todayTasks = active.filter(s => String(s.planned_start).slice(0, 10) === today || ['进行中', '暂停'].includes(s.status));
    const { password_hash, ...safeEmployee } = e;
    return {
      ...safeEmployee,
      machine_names: e.machine_ids.map(id => machineMap.get(id)).filter(Boolean).map(m => ({ id: m.id, code: m.code, name: m.name, type: m.type, status: m.status })),
      active_task_count: active.length,
      today_task_count: todayTasks.length,
      current_task: current ? { id: current.id, order_no: current.order_no, process_name: current.process_name, machine_code: current.machine_code, status: current.status, progress_pct: current.progress_pct } : null,
      next_task: active[0] ? { id: active[0].id, order_no: active[0].order_no, process_name: active[0].process_name, machine_code: active[0].machine_code, planned_start: active[0].planned_start, status: active[0].status } : null,
    };
  });
  return { employees: list, summary: { total: list.length, active: list.filter(e => e.status === '在职').length, on_task: list.filter(e => e.current_task).length, today_tasks: list.reduce((s, e) => s + e.today_task_count, 0) } };
}

// ---------------------------------------------------------------------------
// API 处理
// ---------------------------------------------------------------------------
async function handleApi(req, res, pathname, url) {
  const method = req.method.toUpperCase();

  // ---------- 公共接口 ----------
  if (method === 'GET' && pathname === '/api/meta') {
    const s = getSettingsObj();
    return sendJson(res, 200, {
      app: 'axis-cnc-mes',
      edition: 'demo-isolated',
      company_name: s.company_name || '', system_name: s.system_name || '泽云工作台',
      lan_url: getLanUrl(), login_url: getLoginUrl(), port: PORT, offline: true, now: fmtDateTime(new Date()),
      has_custom_super_admin: productionDb.prepare("SELECT COUNT(*) AS c FROM admins WHERE role = '超级管理员' AND status = '在职' AND username <> 'admin'").get().c > 0,
      demo_available: true,
    });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJsonBody(req);
    const username = strval(body.username);
    const password = String(body.password || '');
    const mode = strval(body.mode) === 'demo' ? 'demo' : 'prod';
    if (!username || !password) return sendJson(res, 400, { error: '请输入账号和密码' });
    if (mode === 'demo') {
      // 每次进入演示登录都还原默认演示数据；仅操作内存演示库，不影响正式订单 / 员工 / 管理员数据
      resetDemoDb();
      const admin = demoDb.prepare('SELECT * FROM admins WHERE username = ? COLLATE NOCASE').get(username);
      if (admin && verifyPassword(password, admin.password_hash)) {
        if (admin.status !== '在职') return sendJson(res, 403, { error: '演示管理员账号已停用' });
        return makeSession(res, publicUser({ type: 'admin', id: admin.id, name: admin.name, username: admin.username, role: admin.role }), 'demo');
      }
      const emp = demoDb.prepare('SELECT * FROM employees WHERE username = ? COLLATE NOCASE').get(username);
      if (emp && verifyPassword(password, emp.password_hash)) {
        if (emp.status !== '在职') return sendJson(res, 403, { error: '演示员工账号已停用' });
        return makeSession(res, publicUser({ type: 'employee', id: emp.id, name: emp.name, username: emp.username, emp_no: emp.emp_no }), 'demo');
      }
      return sendJson(res, 401, { error: '演示账号或密码不正确（演示管理员 admin / Admin@123，演示员工 CNC1001 / Cnc@1001）' });
    }
    const admin = db.prepare('SELECT * FROM admins WHERE username = ? COLLATE NOCASE').get(username);
    if (admin && verifyPassword(password, admin.password_hash)) {
      if (admin.status !== '在职') return sendJson(res, 403, { error: '管理员账号已停用，请联系超级管理员' });
      return makeSession(res, publicUser({ type: 'admin', id: admin.id, name: admin.name, username: admin.username, role: admin.role }));
    }
    const emp = db.prepare('SELECT * FROM employees WHERE username = ? COLLATE NOCASE').get(username);
    if (emp && verifyPassword(password, emp.password_hash)) {
      if (emp.status !== '在职') return sendJson(res, 403, { error: '员工账号已停用，请联系管理员' });
      return makeSession(res, publicUser({ type: 'employee', id: emp.id, name: emp.name, username: emp.username, emp_no: emp.emp_no }));
    }
    return sendJson(res, 401, { error: '账号或密码不正确，请重新输入' });
  }

  if (method === 'POST' && pathname === '/api/auth/scan-login') {
    const body = await readJsonBody(req);
    let token = strval(body.token || body.badge || '');
    if (token && token.includes('badge=')) {
      try { token = new URL(token).searchParams.get('badge') || token.split('badge=')[1].split('&')[0]; } catch (e) { token = token.split('badge=')[1].split('&')[0]; }
    }
    token = token.trim();
    if (!token) return sendJson(res, 400, { error: '未识别到有效的工牌二维码' });
    const emp = db.prepare('SELECT * FROM employees WHERE qr_token = ?').get(token);
    if (!emp) return sendJson(res, 404, { error: '工牌无效或已被重置，请联系管理员重新打印' });
    if (emp.status !== '在职') return sendJson(res, 403, { error: '该员工账号已停用，请联系管理员' });
    return makeSession(res, publicUser({ type: 'employee', id: emp.id, name: emp.name, username: emp.username, emp_no: emp.emp_no }));
  }

  // 以下接口均需登录
  const session = authUser(req);
  if (!session) return sendJson(res, 401, { error: '登录已失效，请重新登录' });

  if (method === 'GET' && pathname === '/api/auth/me') {
    if (session.type === 'admin') {
      const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(session.id);
      if (!a || a.status !== '在职') return sendJson(res, 401, { error: '账号不可用，请重新登录' });
      return sendJson(res, 200, { user: withMode(publicUser({ type: 'admin', id: a.id, name: a.name, username: a.username, role: a.role }), session.mode || 'prod') });
    }
    const e = db.prepare('SELECT * FROM employees WHERE id = ?').get(session.id);
    if (!e || e.status !== '在职') return sendJson(res, 401, { error: '账号不可用，请重新登录' });
    return sendJson(res, 200, { user: withMode(publicUser({ type: 'employee', id: e.id, name: e.name, username: e.username, emp_no: e.emp_no }), session.mode || 'prod') });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) sessions.delete(header.slice(7).trim());
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const body = await readJsonBody(req);
    const oldPw = String(body.old_password || ''), newPw = String(body.new_password || '');
    if (newPw.length < 6) return sendJson(res, 400, { error: '新密码至少需要 6 位' });
    if (oldPw === newPw) return sendJson(res, 400, { error: '新密码不能与原密码相同' });
    const table = session.type === 'admin' ? 'admins' : 'employees';
    const user = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(session.id);
    if (!user || !verifyPassword(oldPw, user.password_hash)) return sendJson(res, 400, { error: '原密码不正确' });
    db.prepare(`UPDATE ${table} SET password_hash = ?, initial_password = NULL, must_change_password = 0 WHERE id = ?`).run(hashPassword(newPw), session.id);
    logActivity(null, 'system', '修改登录密码', `${session.name}（${session.username}）修改了登录密码`, session.name);
    return sendJson(res, 200, { ok: true });
  }

  // ===================== 员工端接口 =====================
  if (pathname.startsWith('/api/employee/')) {
    const empSession = currentEmployee(req, res);
    if (!empSession) return;
    const emp = db.prepare('SELECT * FROM employees WHERE id = ?').get(empSession.id);
    if (!emp || emp.status !== '在职') return sendJson(res, 401, { error: '员工账号不可用' });

    if (method === 'GET' && pathname === '/api/employee/workspace') {
      return sendJson(res, 200, buildEmployeeWorkspace(emp.id));
    }

    if (method === 'POST' && pathname === '/api/employee/incidents') {
      const body = await readJsonBody(req);
      const type = strval(body.type) || '其他';
      const description = strval(body.description);
      if (!description) return sendJson(res, 400, { error: '请填写异常描述' });
      const nowStr = fmtDateTime(new Date());
      const incidentNo = nextIncidentNo();
      const severity = ['高', '中', '低'].includes(body.severity) ? body.severity : '中';
      let orderId = body.order_id ? intval(body.order_id) : null;
      let machineId = body.machine_id ? intval(body.machine_id) : null;
      let scheduleId = null;
      if (body.schedule_id) {
        const sc = db.prepare('SELECT * FROM schedules WHERE id = ?').get(intval(body.schedule_id));
        if (sc) {
          scheduleId = sc.id; orderId = sc.order_id; machineId = sc.machine_id;
        }
      }
      db.prepare(`INSERT INTO incidents (incident_no, type, severity, order_id, machine_id, schedule_id, reported_by_type, reported_by_name, description, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'employee', ?, ?, '待处理', ?)`).run(incidentNo, type, severity, orderId, machineId, scheduleId, emp.name, description, nowStr);
      logActivity(orderId, 'incident', '员工异常上报 · ' + type, `${emp.name}：${description}`, emp.name, nowStr);
      return sendJson(res, 200, { ok: true, incident_no: incidentNo });
    }

    const actionMatch = pathname.match(/^\/api\/employee\/schedules\/(\d+)\/(start|pause|resume|report|complete)$/);
    if (method === 'POST' && actionMatch) {
      const scheduleId = Number(actionMatch[1]);
      const action = actionMatch[2];
      const sc = db.prepare(`
        SELECT s.*, o.order_no, o.status AS order_status, o.qty AS order_qty, p.name AS process_name,
          (SELECT COUNT(*) FROM order_processes op WHERE op.order_id = o.id) AS process_count,
          m.code AS machine_code, m.id AS machine_id
        FROM schedules s JOIN orders o ON o.id = s.order_id JOIN order_processes p ON p.id = s.process_id
        LEFT JOIN machines m ON m.id = s.machine_id WHERE s.id = ?
      `).get(scheduleId);
      if (!sc) return sendJson(res, 404, { error: '任务不存在' });
      if (sc.employee_id !== emp.id) return sendJson(res, 403, { error: '该任务未指派给您，无法操作' });
      const now = new Date();
      const nowStr = fmtDateTime(now);
      const opName = sc.process_name;

      if (action === 'start' || action === 'resume') {
        const expected = action === 'start' ? '待开始' : '暂停';
        if (sc.status !== expected) return sendJson(res, 400, { error: action === 'start' ? '该任务已开始或已完成' : '仅已暂停的任务可以继续' });
        db.prepare("UPDATE schedules SET status = '进行中', actual_start = COALESCE(actual_start, ?), updated_at = ? WHERE id = ?").run(nowStr, nowStr, scheduleId);
        logActivity(sc.order_id, action === 'start' ? 'start' : 'start', action === 'start' ? `开始加工 · ${opName}` : `继续加工 · ${opName}`,
          `${sc.machine_code || ''} · ${sc.order_no} 第 ${sc.seq}/${sc.process_count} 道工序`, emp.name, nowStr);
        if (sc.order_status === '已排产') db.prepare("UPDATE orders SET status = '生产中' WHERE id = ?").run(sc.order_id);
        refreshMachineStatus(sc.machine_id);
        return sendJson(res, 200, { ok: true });
      }

      if (action === 'pause') {
        if (sc.status !== '进行中') return sendJson(res, 400, { error: '仅正在加工的任务可以暂停' });
        db.prepare("UPDATE schedules SET status = '暂停', updated_at = ? WHERE id = ?").run(nowStr, scheduleId);
        logActivity(sc.order_id, 'pause', `暂停加工 · ${opName}`, `${sc.machine_code || ''} · ${sc.order_no} 已暂停，当前完成 ${sc.actual_qty}/${sc.planned_qty} 件`, emp.name, nowStr);
        refreshMachineStatus(sc.machine_id);
        return sendJson(res, 200, { ok: true });
      }

      const body = action === 'report' ? await readJsonBody(req) : {};
      if (sc.status === '已完成') return sendJson(res, 400, { error: '该工序已全部完成，无需重复报工' });
      const remaining = Number(sc.planned_qty) - Number(sc.actual_qty);
      if (remaining <= 0 && action === 'report') return sendJson(res, 400, { error: '该工序已完成全部数量' });

      let goodAdd = 0, defectAdd = 0;
      if (action === 'report') {
        goodAdd = intval(body.good_qty, 0);
        defectAdd = intval(body.defect_qty, 0);
        if (goodAdd < 0 || defectAdd < 0) return sendJson(res, 400, { error: '报工数量不能为负数' });
        if (goodAdd + defectAdd <= 0) return sendJson(res, 400, { error: '本次合格数与不良数之和必须大于 0' });
        if (goodAdd + defectAdd > remaining) return sendJson(res, 400, { error: `本次报工数量超出剩余数量（剩余 ${remaining} 件）` });
      } else {
        goodAdd = remaining; defectAdd = 0;
      }
      const newActual = Number(sc.actual_qty) + goodAdd + defectAdd;
      const newGood = Number(sc.good_qty) + goodAdd;
      const newDefect = Number(sc.defect_qty) + defectAdd;
      const finished = newActual >= Number(sc.planned_qty);
      const wasWaitingOrPaused = sc.status === '待开始' || sc.status === '暂停';
      const startStr = sc.actual_start || nowStr;
      const lastRep = db.prepare('SELECT reported_at FROM work_reports WHERE schedule_id = ? ORDER BY datetime(reported_at) DESC, id DESC LIMIT 1').get(scheduleId);
      const baseTime = parseLocalDT(lastRep ? lastRep.reported_at : startStr);
      const workMinutes = Math.max(1, Math.min(720, Math.round((now.getTime() - baseTime.getTime()) / 60000)));

      if (wasWaitingOrPaused) {
        db.prepare("UPDATE schedules SET actual_start = COALESCE(actual_start, ?) WHERE id = ?").run(nowStr, scheduleId);
        if (sc.status === '待开始') {
          logActivity(sc.order_id, 'start', `开始加工 · ${opName}`, `${sc.machine_code || ''} · ${sc.order_no} 第 ${sc.seq}/${sc.process_count} 道工序`, emp.name, nowStr);
          if (sc.order_status === '已排产') db.prepare("UPDATE orders SET status = '生产中' WHERE id = ?").run(sc.order_id);
        } else {
          logActivity(sc.order_id, 'start', `继续加工 · ${opName}`, `${sc.machine_code || ''} · ${sc.order_no} 恢复加工`, emp.name, nowStr);
        }
      }
      db.prepare(`INSERT INTO work_reports (schedule_id, order_id, process_id, employee_id, machine_id, qty, good_qty, defect_qty, defect_reason, note, work_minutes, reported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        scheduleId, sc.order_id, sc.process_id, emp.id, sc.machine_id, goodAdd + defectAdd, goodAdd, defectAdd,
        defectAdd > 0 ? (strval(body.defect_reason) || '未填写原因') : '', strval(body.note) || '', workMinutes, nowStr
      );
      const hadFirstPiece = Number(sc.actual_qty) >= 1;
      db.prepare(`UPDATE schedules SET status = ?, actual_qty = ?, good_qty = ?, defect_qty = ?, actual_end = ?, updated_at = ? WHERE id = ?`)
        .run(finished ? '已完成' : '进行中', newActual, newGood, newDefect, finished ? nowStr : null, nowStr, scheduleId);
      logActivity(sc.order_id, 'report', `工序报工 · ${opName}`,
        `合格 +${goodAdd} 件${defectAdd > 0 ? `，不良 +${defectAdd} 件（${strval(body.defect_reason) || '未填写原因'}）` : ''} · 累计 ${newActual}/${sc.planned_qty}`,
        emp.name, nowStr);
      if (!hadFirstPiece && newActual >= 1) {
        // 首件完工即流转：通知下道工序可以开始加工（即使本批次还有剩余数量）
        logActivity(sc.order_id, 'report', `首件完工 · ${opName}`,
          `${sc.machine_code || ''} · ${sc.order_no} 第 ${sc.seq}/${sc.process_count} 道首件已完成，下道工序可立即流转加工`,
          emp.name, nowStr);
      }
      if (finished) {
        logActivity(sc.order_id, 'complete', `工序完成 · ${opName}`, `计划 ${sc.planned_qty} 件已全部完成（合格 ${newGood} 件，不良 ${newDefect} 件）`, emp.name, nowStr);
      }
      if (defectAdd > 0 && strval(body.note)) {
        // 报工备注中带有质量说明时，保留在日志中便于追溯
        logActivity(sc.order_id, 'quality', `质量备注 · ${opName}`, strval(body.note), emp.name, nowStr);
      }
      refreshMachineStatus(sc.machine_id);
      maybeAdvanceOrder(sc.order_id, emp.name, nowStr);
      return sendJson(res, 200, { ok: true, finished, actual_qty: newActual, good_qty: newGood, defect_qty: newDefect, planned_qty: sc.planned_qty });
    }

    return sendJson(res, 404, { error: '接口不存在' });
  }

  // ===================== 管理员端接口 =====================
  const admin = currentAdmin(req, res);
  if (!admin) return;

  if (method === 'GET' && pathname === '/api/dashboard') {
    return sendJson(res, 200, buildDashboard());
  }

  // ---------- 订单 ----------
  if (method === 'GET' && pathname === '/api/orders') {
    return sendJson(res, 200, { orders: getDecoratedOrders(), today: fmtDate(new Date()) });
  }

  if (method === 'POST' && pathname === '/api/orders') {
    const body = await readJsonBody(req);
    const customer = strval(body.customer);
    const productName = strval(body.product_name);
    const qty = intval(body.qty, 0);
    const unitPrice = numval(body.unit_price, 0);
    const dueDate = strval(body.due_date);
    const priority = ['高', '中', '低'].includes(body.priority) ? body.priority : '中';
    const processes = Array.isArray(body.processes) ? body.processes : [];
    if (!customer) return sendJson(res, 400, { error: '请填写客户名称' });
    if (!productName) return sendJson(res, 400, { error: '请填写产品名称' });
    if (qty <= 0) return sendJson(res, 400, { error: '订单数量必须大于 0' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return sendJson(res, 400, { error: '请选择有效的交期' });
    if (unitPrice < 0) return sendJson(res, 400, { error: '单价不能为负数' });
    if (!processes.length) return sendJson(res, 400, { error: '请至少配置一道工序' });
    for (let i = 0; i < processes.length; i++) {
      const p = processes[i];
      if (!strval(p.name) || !strval(p.machine_type)) return sendJson(res, 400, { error: `第 ${i + 1} 道工序缺少名称或设备类型` });
      if (numval(p.minutes_per_piece, -1) < 0 || numval(p.setup_minutes, 0) < 0) return sendJson(res, 400, { error: `第 ${i + 1} 道工序工时填写有误` });
    }
    const nowStr = fmtDateTime(new Date());
    const orderNo = nextOrderNo();
    const amount = Math.round(qty * unitPrice * 100) / 100;
    let orderId;
    db.exec('BEGIN');
    try {
      const info = db.prepare(`INSERT INTO orders (order_no, customer, product_name, drawing_no, qty, unit_price, amount, due_date, priority, status, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '待排产', ?, ?)`).run(orderNo, customer, productName, strval(body.drawing_no), qty, unitPrice, amount, dueDate, priority, strval(body.notes), nowStr);
      orderId = Number(info.lastInsertRowid);
      const insP = db.prepare('INSERT INTO order_processes (order_id, seq, name, machine_type, minutes_per_piece, setup_minutes, inspection) VALUES (?, ?, ?, ?, ?, ?, ?)');
      processes.forEach((p, i) => {
        insP.run(orderId, i + 1, strval(p.name), strval(p.machine_type), numval(p.minutes_per_piece, 0), numval(p.setup_minutes, 0), p.machine_type === '质检' ? 1 : 0);
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return sendJson(res, 500, { error: '创建订单失败：' + err.message });
    }
    logActivity(orderId, 'order', '订单创建', `客户 ${customer} · ${productName} × ${qty} 件 · 交期 ${dueDate}`, admin.name, nowStr);
    return sendJson(res, 200, { ok: true, order: getOrderDetail(orderId) });
  }

  let m = pathname.match(/^\/api\/orders\/(\d+)$/);
  if (m && method === 'GET') {
    const order = getOrderDetail(Number(m[1]));
    if (!order) return sendJson(res, 404, { error: '订单不存在' });
    return sendJson(res, 200, { order });
  }

  if (m && method === 'PUT') {
    const orderId = Number(m[1]);
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在' });
    const repCount = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE order_id = ?').get(orderId).c;
    const shipCount = db.prepare('SELECT COUNT(*) AS c FROM shipments WHERE order_id = ?').get(orderId).c;
    if (repCount > 0 || shipCount > 0) return sendJson(res, 400, { error: '该订单已有报工或发货记录，不能修改订单内容' });
    const body = await readJsonBody(req);
    const customer = strval(body.customer);
    const productName = strval(body.product_name);
    const qty = intval(body.qty, 0);
    const unitPrice = numval(body.unit_price, 0);
    const dueDate = strval(body.due_date);
    const priority = ['高', '中', '低'].includes(body.priority) ? body.priority : '中';
    const processes = Array.isArray(body.processes) ? body.processes : [];
    if (!customer || !productName || qty <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return sendJson(res, 400, { error: '订单信息填写不完整' });
    if (!processes.length) return sendJson(res, 400, { error: '请至少配置一道工序' });
    for (let i = 0; i < processes.length; i++) {
      const p = processes[i];
      if (!strval(p.name) || !strval(p.machine_type)) return sendJson(res, 400, { error: `第 ${i + 1} 道工序缺少名称或设备类型` });
    }
    const nowStr = fmtDateTime(new Date());
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM schedules WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM order_processes WHERE order_id = ?').run(orderId);
      db.prepare(`UPDATE orders SET customer = ?, product_name = ?, drawing_no = ?, qty = ?, unit_price = ?, amount = ?, due_date = ?, priority = ?, status = '待排产', notes = ?, completed_at = NULL WHERE id = ?`)
        .run(customer, productName, strval(body.drawing_no), qty, unitPrice, Math.round(qty * unitPrice * 100) / 100, dueDate, priority, strval(body.notes), orderId);
      const insP = db.prepare('INSERT INTO order_processes (order_id, seq, name, machine_type, minutes_per_piece, setup_minutes, inspection) VALUES (?, ?, ?, ?, ?, ?, ?)');
      processes.forEach((p, i) => insP.run(orderId, i + 1, strval(p.name), strval(p.machine_type), numval(p.minutes_per_piece, 0), numval(p.setup_minutes, 0), p.machine_type === '质检' ? 1 : 0));
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return sendJson(res, 500, { error: '修改订单失败：' + err.message });
    }
    logActivity(orderId, 'order', '订单已修改', `客户 ${customer} · ${productName} × ${qty} 件 · 交期 ${dueDate}，需重新排产`, admin.name, nowStr);
    return sendJson(res, 200, { ok: true, order: getOrderDetail(orderId) });
  }

  if (m && method === 'DELETE') {
    const orderId = Number(m[1]);
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在' });
    const repCount = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE order_id = ?').get(orderId).c;
    const shipCount = db.prepare('SELECT COUNT(*) AS c FROM shipments WHERE order_id = ?').get(orderId).c;
    if (repCount > 0 || shipCount > 0) return sendJson(res, 400, { error: '该订单已有报工或发货记录，不能删除' });
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM schedules WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM order_processes WHERE order_id = ?').run(orderId);
      db.prepare('UPDATE incidents SET order_id = NULL WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM activity_logs WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return sendJson(res, 500, { error: '删除订单失败：' + err.message });
    }
    logActivity(null, 'order', '订单已删除', `订单 ${existing.order_no}（${existing.customer} · ${existing.product_name}）已删除`, admin.name);
    return sendJson(res, 200, { ok: true });
  }

  // 订单作废 / 强制删除：仅管理员可操作；须再次校验管理员登录密码 + 输入完整订单号 + 前端二次确认
  // 会一并清除该订单的工序、排程、报工记录与发货记录，并把完整的作废摘要写入系统操作日志
  m = pathname.match(/^\/api\/orders\/(\d+)\/void$/);
  if (m && method === 'POST') {
    const orderId = Number(m[1]);
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在或已被删除' });
    const body = await readJsonBody(req);
    const adminRow = db.prepare('SELECT * FROM admins WHERE id = ?').get(admin.id);
    if (!adminRow || adminRow.status !== '在职') return sendJson(res, 401, { error: '管理员账号不可用，请重新登录' });
    if (!verifyPassword(strval(body.password), adminRow.password_hash)) return sendJson(res, 403, { error: '管理员密码验证失败，无法作废订单' });
    const confirmOrderNo = strval(body.confirm_order_no);
    if (!confirmOrderNo || confirmOrderNo !== existing.order_no) return sendJson(res, 400, { error: `订单号确认不一致，请输入完整订单号 ${existing.order_no}` });
    const reason = strval(body.reason).slice(0, 200);
    const repAgg = db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(qty), 0) AS qty, COALESCE(SUM(good_qty), 0) AS good_qty, COALESCE(SUM(defect_qty), 0) AS defect_qty FROM work_reports WHERE order_id = ?').get(orderId);
    const shipAgg = db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(qty), 0) AS qty FROM shipments WHERE order_id = ?').get(orderId);
    const schedCount = db.prepare('SELECT COUNT(*) AS c FROM schedules WHERE order_id = ?').get(orderId).c;
    const procCount = db.prepare('SELECT COUNT(*) AS c FROM order_processes WHERE order_id = ?').get(orderId).c;
    const affectedMachines = db.prepare('SELECT DISTINCT machine_id FROM schedules WHERE order_id = ? AND machine_id IS NOT NULL').all(orderId).map(r => r.machine_id);
    const nowStr = fmtDateTime(new Date());
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM work_reports WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM shipments WHERE order_id = ?').run(orderId);
      db.prepare('UPDATE incidents SET order_id = NULL, schedule_id = NULL WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM schedules WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM order_processes WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM activity_logs WHERE order_id = ?').run(orderId);
      db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (e) { /* ignore */ }
      return sendJson(res, 500, { error: '作废订单失败：' + err.message });
    }
    for (const mid of affectedMachines) {
      try { refreshMachineStatus(mid); } catch (e) { /* ignore */ }
    }
    const detail = `订单 ${existing.order_no}（${existing.customer} · ${existing.product_name} × ${existing.qty} 件，状态：${existing.status}）已作废并永久删除；同时清除工序 ${procCount} 道、排程 ${schedCount} 条、报工 ${repAgg.c} 条（合格 ${repAgg.good_qty} / 不良 ${repAgg.defect_qty}）、发货 ${shipAgg.c} 条（${shipAgg.qty} 件）${reason ? `；作废原因：${reason}` : ''}`;
    logActivity(null, 'order', '订单作废并强制删除', detail, `${adminRow.name}（${adminRow.username}）`, nowStr);
    return sendJson(res, 200, {
      ok: true, message: '订单已作废并强制删除',
      voided: {
        order_no: existing.order_no, customer: existing.customer, product_name: existing.product_name,
        qty: existing.qty, status: existing.status, processes: procCount, schedules: schedCount,
        reports: repAgg.c, report_qty: repAgg.qty, good_qty: repAgg.good_qty, defect_qty: repAgg.defect_qty,
        shipments: shipAgg.c, shipment_qty: shipAgg.qty, reason, voided_at: nowStr, voided_by: adminRow.name,
      },
    });
  }

  m = pathname.match(/^\/api\/orders\/(\d+)\/reschedule$/);
  if (m && method === 'POST') {
    const orderId = Number(m[1]);
    const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!existing) return sendJson(res, 404, { error: '订单不存在' });
    if (['待发货', '已发货', '已完成'].includes(existing.status)) return sendJson(res, 400, { error: '该订单已完工或已发货，无需重新排产' });
    const repCount = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE order_id = ?').get(orderId).c;
    if (repCount > 0) return sendJson(res, 400, { error: '该订单已有报工记录，无法重新排产' });
    if (existing.status === '待排产') {
      // 直接调用自动排产，不删除任何数据
    } else {
      db.prepare('DELETE FROM schedules WHERE order_id = ?').run(orderId);
      db.prepare("UPDATE orders SET status = '待排产' WHERE id = ?").run(orderId);
    }
    const result = autoSchedule(db, { orderIds: [orderId], actor: admin.name });
    if (!result.orders.length) {
      const reason = result.unscheduled[0]?.reason || '当前没有可用产能';
      return sendJson(res, 400, { error: '排产失败：' + reason, result });
    }
    return sendJson(res, 200, { ok: true, result, order: getOrderDetail(orderId) });
  }

  // ---------- 手动排产：指定订单/产品、工序、设备、操作员与计划时间 ----------
  if (method === 'POST' && pathname === '/api/schedule/manual') {
    const body = await readJsonBody(req);
    const orderId = intval(body.order_id);
    const processId = intval(body.process_id);
    const machineId = intval(body.machine_id);
    const employeeId = intval(body.employee_id);
    if (!orderId || !processId || !machineId || !employeeId) return sendJson(res, 400, { error: '请完整选择订单/产品、工序、设备和操作员' });
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) return sendJson(res, 404, { error: '订单不存在' });
    if (['待发货', '已发货', '已完成', '已取消'].includes(order.status)) return sendJson(res, 400, { error: '该订单已完工或已发货，不能再排产' });
    const proc = db.prepare('SELECT * FROM order_processes WHERE id = ? AND order_id = ?').get(processId, orderId);
    if (!proc) return sendJson(res, 400, { error: '所选工序不属于该订单/产品' });
    const machine = db.prepare('SELECT * FROM machines WHERE id = ?').get(machineId);
    if (!machine) return sendJson(res, 404, { error: '设备不存在' });
    if (['保养', '维修'].includes(machine.status)) return sendJson(res, 400, { error: `设备 ${machine.code} 当前为「${machine.status}」，请先将其状态调整为运行/待机后再排产` });
    const employee = getEmployeeRaw(employeeId);
    if (!employee) return sendJson(res, 404, { error: '操作员不存在' });
    if (employee.status !== '在职') return sendJson(res, 400, { error: `员工 ${employee.name} 已离职，不能安排任务` });
    const plannedQtyInput = body.planned_qty != null && body.planned_qty !== '' ? intval(body.planned_qty) : 0;
    // 同一道工序支持多台同型号设备并行加工：每次保存新增一个并行批次，批次数量之和不能超过订单数量
    const existingLotRows = db.prepare('SELECT id, planned_qty, status FROM schedules WHERE order_id = ? AND process_id = ?').all(orderId, processId);
    const alreadyQty = existingLotRows.reduce((sum, r) => sum + (Number(r.planned_qty) || 0), 0);
    const remainingQty = Math.max(0, intval(order.qty) - alreadyQty);
    if (remainingQty <= 0) {
      return sendJson(res, 400, { error: `该工序已排满计划数量（已排 ${alreadyQty}/${order.qty} 件），如需调整请先在甘特图或订单详情移除未开始的排程批次` });
    }
    const plannedQty = plannedQtyInput > 0 ? plannedQtyInput : remainingQty;
    if (plannedQty <= 0) return sendJson(res, 400, { error: '计划数量必须大于 0' });
    if (plannedQty > remainingQty) return sendJson(res, 400, { error: `该工序还可排 ${remainingQty} 件（已排 ${alreadyQty}/${order.qty} 件），本批次计划数量不能超过剩余数量` });
    const settings = loadSettings(db);
    const startHour = Number(settings.work_start_hour ?? 8);
    const efficiency = Number(settings.work_efficiency ?? 0.9);
    const capMin = Math.max(60, Math.round(Number(machine.capacity_hours) * 60));
    let start = parseLocalDT(strval(body.planned_start));
    if (!strval(body.planned_start) || Number.isNaN(start.getTime())) return sendJson(res, 400, { error: '请填写有效的计划开始时间' });
    const duration = calcDurationMinutes(proc, plannedQty, efficiency);
    const customEnd = strval(body.planned_end);
    let end;
    if (customEnd) {
      end = parseLocalDT(customEnd);
      if (Number.isNaN(end.getTime())) return sendJson(res, 400, { error: '请填写有效的计划结束时间' });
      if (end.getTime() <= start.getTime()) return sendJson(res, 400, { error: '计划结束时间必须晚于开始时间' });
    } else {
      start = alignToWindow(start, capMin, startHour);
      end = advanceWork(start, duration, capMin, startHour);
    }
    const startStr = fmtDateTime(start), endStr = fmtDateTime(end);
    // 仅校验设备时间冲突；同一员工可同时操作多台设备，不再校验人员时段冲突（首尾相接不冲突）
    const overlapRows = db.prepare(`SELECT s.id, s.order_id, s.process_id, s.machine_id, s.employee_id, s.planned_start, s.planned_end,
        o.order_no, p.name AS process_name, m.code AS machine_code, e.name AS employee_name
      FROM schedules s JOIN orders o ON o.id = s.order_id JOIN order_processes p ON p.id = s.process_id
      LEFT JOIN machines m ON m.id = s.machine_id LEFT JOIN employees e ON e.id = s.employee_id
      WHERE datetime(s.planned_start) < datetime(?) AND datetime(s.planned_end) > datetime(?)`)
      .all(endStr, startStr);
    const mConflict = overlapRows.find(r => Number(r.machine_id) === machineId);
    if (mConflict) return sendJson(res, 409, { error: `设备 ${machine.code} 在该时段已有排程：${mConflict.order_no} · ${mConflict.process_name}（${String(mConflict.planned_start).slice(5, 16)} 至 ${String(mConflict.planned_end).slice(5, 16)}），请调整时间或更换设备` });
    const nowStr = fmtDateTime(new Date());
    const note = strval(body.note).slice(0, 200);
    const createdBy = `手动排产 · ${admin.name}`;
    const lotIndex = existingLotRows.length + 1;
    let scheduleId;
    db.exec('BEGIN');
    try {
      const info = db.prepare(`INSERT INTO schedules (order_id, process_id, machine_id, employee_id, seq, planned_qty, planned_start, planned_end,
        status, actual_qty, good_qty, defect_qty, note, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, '待开始', 0, 0, 0, ?, ?, ?, ?)`)
        .run(orderId, processId, machineId, employeeId, proc.seq, plannedQty, startStr, endStr, note, createdBy, nowStr, nowStr);
      scheduleId = Number(info.lastInsertRowid);
      if (order.status === '待排产' && isOrderFullyScheduled(orderId, intval(order.qty))) {
        db.prepare("UPDATE orders SET status = '已排产' WHERE id = ?").run(orderId);
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (e) { /* ignore */ }
      return sendJson(res, 500, { error: '保存手动排程失败：' + err.message });
    }
    logActivity(orderId, 'schedule', existingLotRows.length ? '手动排产 · 新增并行批次' : '手动排产',
      `${order.order_no} · ${order.product_name} · 第 ${proc.seq} 道「${proc.name}」第 ${lotIndex} 批 → ${machine.code} ${machine.name} · 操作员 ${employee.name}（${employee.emp_no}）· ${plannedQty} 件（该工序累计已排 ${alreadyQty + plannedQty}/${order.qty} 件）· ${startStr.slice(0, 16)} 至 ${endStr.slice(0, 16)}${existingLotRows.length ? '（同工序多机并行）' : ''}`,
      admin.name, nowStr);
    const schedule = querySchedules('WHERE s.id = ?', [scheduleId])[0] || null;
    return sendJson(res, 200, {
      ok: true, mode: 'created',
      message: existingLotRows.length ? '已新增并行排产批次' : '手动排程已保存',
      remaining_qty: Math.max(0, remainingQty - plannedQty),
      schedule, order: getOrderDetail(orderId), board: buildScheduleBoard(10),
    });
  }

  // 移除未开始的排程批次（手动排错时使用；已开始或已报工的排程不允许删除）
  m = pathname.match(/^\/api\/schedules\/(\d+)$/);
  if (m && method === 'DELETE') {
    const schedId = Number(m[1]);
    const sc = db.prepare(`SELECT s.*, o.order_no, o.status AS order_status, o.qty AS order_qty, p.name AS process_name
      FROM schedules s JOIN orders o ON o.id = s.order_id JOIN order_processes p ON p.id = s.process_id
      WHERE s.id = ?`).get(schedId);
    if (!sc) return sendJson(res, 404, { error: '排程不存在' });
    const repCount = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE schedule_id = ?').get(schedId).c;
    if (sc.status !== '待开始' || Number(sc.actual_qty) > 0 || repCount > 0) return sendJson(res, 400, { error: '该排程批次已开始加工或已报工，不能移除排程' });
    db.prepare('DELETE FROM schedules WHERE id = ?').run(schedId);
    if (sc.order_status === '已排产' && !isOrderFullyScheduled(sc.order_id, sc.order_qty)) {
      db.prepare("UPDATE orders SET status = '待排产' WHERE id = ?").run(sc.order_id);
    }
    logActivity(sc.order_id, 'schedule', '移除排程批次', `${sc.order_no} · 第 ${sc.seq} 道「${sc.process_name}」批次（${sc.planned_qty} 件，${String(sc.planned_start).slice(0, 16)} 至 ${String(sc.planned_end).slice(0, 16)}）已移除`, admin.name, fmtDateTime(new Date()));
    return sendJson(res, 200, { ok: true, message: '排程批次已移除，如该工序仍未排满可继续补排', order: getOrderDetail(sc.order_id) });
  }

  // ---------- 智能排产 ----------
  if (method === 'POST' && pathname === '/api/schedule/auto') {
    const body = await readJsonBody(req);
    let orderIds;
    if (Array.isArray(body.orderIds) && body.orderIds.length) orderIds = body.orderIds.map(Number).filter(Boolean);
    if (body.orderId) orderIds = [intval(body.orderId)];
    const result = autoSchedule(db, { orderIds, actor: admin.name });
    return sendJson(res, 200, { ok: true, result, board: buildScheduleBoard(10) });
  }

  if (method === 'GET' && pathname === '/api/schedule/board') {
    const days = Math.min(21, Math.max(3, intval(url.searchParams.get('days'), 10)));
    return sendJson(res, 200, buildScheduleBoard(days));
  }

  // ---------- 设备 ----------
  if (method === 'GET' && pathname === '/api/machines') {
    return sendJson(res, 200, buildMachinesData());
  }

  if (method === 'POST' && pathname === '/api/machines') {
    const body = await readJsonBody(req);
    const code = strval(body.code).toUpperCase();
    const name = strval(body.name);
    const type = strval(body.type);
    const capacity = numval(body.capacity_hours, 8);
    const rate = numval(body.hourly_rate, 0);
    const status = ['运行', '待机', '保养', '维修'].includes(body.status) ? body.status : '待机';
    if (!code || !name || !type) return sendJson(res, 400, { error: '请填写设备编号、名称和设备类型' });
    if (capacity <= 0 || capacity > 24) return sendJson(res, 400, { error: '每日可用工时需在 0–24 小时之间' });
    if (rate < 0) return sendJson(res, 400, { error: '设备小时费率不能为负数' });
    if (db.prepare('SELECT id FROM machines WHERE code = ?').get(code)) return sendJson(res, 400, { error: `设备编号 ${code} 已存在` });
    const today = new Date();
    const lastMaint = /^\d{4}-\d{2}-\d{2}$/.test(strval(body.last_maintenance)) ? strval(body.last_maintenance) : fmtDate(today);
    const nextMaint = /^\d{4}-\d{2}-\d{2}$/.test(strval(body.next_maintenance)) ? strval(body.next_maintenance) : fmtDate(addDaysDate(today, 30));
    const info = db.prepare(`INSERT INTO machines (code, name, type, brand_model, capacity_hours, hourly_rate, status, location, last_maintenance, next_maintenance, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(code, name, type, strval(body.brand_model), capacity, rate, status, strval(body.location), lastMaint, nextMaint, fmtDateTime(new Date()));
    logActivity(null, 'machine', '新增设备', `${code} ${name}（${type}），每日可用 ${capacity} 小时`, admin.name);
    return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid) });
  }

  m = pathname.match(/^\/api\/machines\/(\d+)$/);
  if (m && method === 'PUT') {
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM machines WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '设备不存在' });
    const body = await readJsonBody(req);
    const code = body.code != null ? strval(body.code).toUpperCase() : existing.code;
    const name = body.name != null ? strval(body.name) : existing.name;
    const type = body.type != null ? strval(body.type) : existing.type;
    const capacity = body.capacity_hours != null ? numval(body.capacity_hours, existing.capacity_hours) : existing.capacity_hours;
    const rate = body.hourly_rate != null ? numval(body.hourly_rate, existing.hourly_rate) : existing.hourly_rate;
    const status = ['运行', '待机', '保养', '维修'].includes(body.status) ? body.status : existing.status;
    if (!code || !name || !type) return sendJson(res, 400, { error: '设备编号、名称和类型不能为空' });
    if (capacity <= 0 || capacity > 24) return sendJson(res, 400, { error: '每日可用工时需在 0–24 小时之间' });
    const dup = db.prepare('SELECT id FROM machines WHERE code = ? AND id <> ?').get(code, id);
    if (dup) return sendJson(res, 400, { error: `设备编号 ${code} 已存在` });
    db.prepare(`UPDATE machines SET code = ?, name = ?, type = ?, brand_model = ?, capacity_hours = ?, hourly_rate = ?, status = ?, location = ?, last_maintenance = ?, next_maintenance = ? WHERE id = ?`)
      .run(code, name, type, body.brand_model != null ? strval(body.brand_model) : existing.brand_model, capacity, rate, status,
        body.location != null ? strval(body.location) : existing.location,
        body.last_maintenance != null ? strval(body.last_maintenance) : existing.last_maintenance,
        body.next_maintenance != null ? strval(body.next_maintenance) : existing.next_maintenance, id);
    if (status !== existing.status) logActivity(null, 'machine', '设备状态变更', `${code} ${name}：${existing.status} → ${status}`, admin.name);
    else logActivity(null, 'machine', '设备信息更新', `${code} ${name} 信息已更新`, admin.name);
    return sendJson(res, 200, { ok: true });
  }

  if (m && method === 'DELETE') {
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM machines WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '设备不存在' });
    const sc = db.prepare('SELECT COUNT(*) AS c FROM schedules WHERE machine_id = ?').get(id).c;
    const inc = db.prepare('SELECT COUNT(*) AS c FROM incidents WHERE machine_id = ?').get(id).c;
    if (sc > 0 || inc > 0) return sendJson(res, 400, { error: '该设备已有排产或异常记录，不能删除，可将状态设为维修/停用' });
    db.prepare('DELETE FROM machines WHERE id = ?').run(id);
    logActivity(null, 'machine', '设备已删除', `${existing.code} ${existing.name}`, admin.name);
    return sendJson(res, 200, { ok: true });
  }

  // ---------- 员工 ----------
  if (method === 'GET' && pathname === '/api/employees') {
    return sendJson(res, 200, buildEmployeesData());
  }

  if (method === 'POST' && pathname === '/api/employees') {
    const body = await readJsonBody(req);
    const name = strval(body.name);
    if (!name) return sendJson(res, 400, { error: '请填写员工姓名' });
    const rows = db.prepare('SELECT emp_no FROM employees').all();
    let max = 1000;
    for (const r of rows) {
      const mm = String(r.emp_no).match(/^CNC(\d+)$/i);
      if (mm) max = Math.max(max, Number(mm[1]));
    }
    const empNo = `CNC${max + 1}`;
    const username = empNo;
    const password = genPassword('Cnc');
    const qrToken = crypto.randomBytes(12).toString('hex');
    const machineIds = Array.isArray(body.machine_ids) ? body.machine_ids.map(Number).filter(Boolean) : [];
    let skills = Array.isArray(body.skills) ? body.skills.map(strval).filter(Boolean) : [];
    if (!skills.length && machineIds.length) {
      const ms = db.prepare('SELECT id, type FROM machines').all().filter(x => machineIds.includes(x.id));
      skills = [...new Set(ms.map(x => x.type))];
    }
    const nowStr = fmtDateTime(new Date());
    const hireDate = body.hire_date ? normalizeDateStr(body.hire_date) : fmtDate(new Date());
    if (!hireDate) return sendJson(res, 400, { error: '入职时间格式应为 YYYY-MM-DD' });
    const photo = sanitizePhotoData(body.photo_data);
    if (photo.error) return sendJson(res, 400, { error: photo.error });
    const info = db.prepare(`INSERT INTO employees (emp_no, name, position, shift, phone, skills, machine_ids, status, username, password_hash, initial_password, qr_token, must_change_password, hire_date, photo_data, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '在职', ?, ?, ?, ?, 1, ?, ?, ?)`).run(
      empNo, name, strval(body.position) || '操作工', strval(body.shift) || '白班', strval(body.phone),
      JSON.stringify(skills), JSON.stringify(machineIds), username, hashPassword(password), password, qrToken,
      hireDate, photo.value, nowStr
    );
    const id = Number(info.lastInsertRowid);
    logActivity(null, 'employee', '新增员工并生成工牌', `${name}（${empNo}）账号 ${username}，已生成专属二维码`, admin.name, nowStr);
    return sendJson(res, 200, { ok: true, employee: getEmployeeRaw(id) });
  }

  m = pathname.match(/^\/api\/employees\/(\d+)$/);
  if (m && method === 'PUT') {
    const id = Number(m[1]);
    const existing = getEmployeeRaw(id);
    if (!existing) return sendJson(res, 404, { error: '员工不存在' });
    const body = await readJsonBody(req);
    const name = body.name != null ? strval(body.name) : existing.name;
    if (!name) return sendJson(res, 400, { error: '员工姓名不能为空' });
    const status = ['在职', '离职'].includes(body.status) ? body.status : existing.status;
    const machineIds = Array.isArray(body.machine_ids) ? body.machine_ids.map(Number).filter(Boolean) : existing.machine_ids;
    let skills = Array.isArray(body.skills) ? body.skills.map(strval).filter(Boolean) : existing.skills;
    if (!skills.length && machineIds.length) {
      const ms = db.prepare('SELECT id, type FROM machines').all().filter(x => machineIds.includes(x.id));
      skills = [...new Set(ms.map(x => x.type))];
    }
    let hireDate = existing.hire_date || String(existing.created_at || '').slice(0, 10);
    if (body.hire_date != null) {
      const v = normalizeDateStr(body.hire_date);
      if (!v) return sendJson(res, 400, { error: '入职时间格式应为 YYYY-MM-DD' });
      hireDate = v;
    }
    let photoData = existing.photo_data || '';
    if (body.photo_data !== undefined) {
      const p = sanitizePhotoData(body.photo_data);
      if (p.error) return sendJson(res, 400, { error: p.error });
      photoData = p.value;
    }
    db.prepare(`UPDATE employees SET name = ?, position = ?, shift = ?, phone = ?, skills = ?, machine_ids = ?, status = ?, hire_date = ?, photo_data = ? WHERE id = ?`)
      .run(name, body.position != null ? strval(body.position) : existing.position, body.shift != null ? strval(body.shift) : existing.shift,
        body.phone != null ? strval(body.phone) : existing.phone, JSON.stringify(skills), JSON.stringify(machineIds), status, hireDate, photoData, id);
    logActivity(null, 'employee', '员工信息更新', `${name}（${existing.emp_no}）信息已更新${status !== existing.status ? `，状态：${existing.status} → ${status}` : ''}`, admin.name);
    return sendJson(res, 200, { ok: true, employee: getEmployeeRaw(id) });
  }

  if (m && method === 'DELETE') {
    const id = Number(m[1]);
    const existing = getEmployeeRaw(id);
    if (!existing) return sendJson(res, 404, { error: '员工不存在' });
    const sc = db.prepare('SELECT COUNT(*) AS c FROM schedules WHERE employee_id = ?').get(id).c;
    const wr = db.prepare('SELECT COUNT(*) AS c FROM work_reports WHERE employee_id = ?').get(id).c;
    if (sc > 0 || wr > 0) return sendJson(res, 400, { error: '该员工已有排产或报工记录，不能删除，建议将状态设为「离职」' });
    db.prepare('DELETE FROM employees WHERE id = ?').run(id);
    logActivity(null, 'employee', '员工已删除', `${existing.name}（${existing.emp_no}）`, admin.name);
    return sendJson(res, 200, { ok: true });
  }

  m = pathname.match(/^\/api\/employees\/(\d+)\/reset-password$/);
  if (m && method === 'POST') {
    const id = Number(m[1]);
    const existing = getEmployeeRaw(id);
    if (!existing) return sendJson(res, 404, { error: '员工不存在' });
    const password = genPassword('Cnc');
    db.prepare('UPDATE employees SET password_hash = ?, initial_password = ?, must_change_password = 1 WHERE id = ?').run(hashPassword(password), password, id);
    logActivity(null, 'employee', '重置员工密码', `${existing.name}（${existing.emp_no}）密码已重置`, admin.name);
    return sendJson(res, 200, { ok: true, password });
  }

  // ---------- 质量与异常 ----------
  if (method === 'GET' && pathname === '/api/quality') {
    return sendJson(res, 200, buildQuality());
  }

  if (method === 'POST' && pathname === '/api/incidents') {
    const body = await readJsonBody(req);
    const type = strval(body.type) || '其他';
    const severity = ['高', '中', '低'].includes(body.severity) ? body.severity : '中';
    const description = strval(body.description);
    if (!description) return sendJson(res, 400, { error: '请填写异常描述' });
    const nowStr = fmtDateTime(new Date());
    const incidentNo = nextIncidentNo();
    const orderId = body.order_id ? intval(body.order_id) : null;
    const machineId = body.machine_id ? intval(body.machine_id) : null;
    db.prepare(`INSERT INTO incidents (incident_no, type, severity, order_id, machine_id, schedule_id, reported_by_type, reported_by_name, description, status, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, 'admin', ?, ?, '待处理', ?)`).run(incidentNo, type, severity, orderId || null, machineId || null, admin.name, description, nowStr);
    logActivity(orderId || null, 'incident', '登记异常 · ' + type, description, admin.name, nowStr);
    return sendJson(res, 200, { ok: true, incident_no: incidentNo });
  }

  m = pathname.match(/^\/api\/incidents\/(\d+)$/);
  if (m && method === 'PUT') {
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '异常记录不存在' });
    const body = await readJsonBody(req);
    const status = ['待处理', '处理中', '已解决'].includes(body.status) ? body.status : existing.status;
    const resolution = body.resolution != null ? strval(body.resolution) : existing.resolution;
    const nowStr = fmtDateTime(new Date());
    if (status === '已解决' && !resolution) return sendJson(res, 400, { error: '请填写处理结果后再关闭异常' });
    const resolvedAt = status === '已解决' ? (existing.resolved_at || nowStr) : null;
    const resolvedBy = status === '已解决' ? admin.name : null;
    db.prepare('UPDATE incidents SET status = ?, resolution = ?, resolved_at = ?, resolved_by = ? WHERE id = ?').run(status, resolution, resolvedAt, resolvedBy, id);
    logActivity(existing.order_id, 'incident', status === '已解决' ? '异常已解决' : '异常状态更新', `${existing.incident_no} · ${existing.type}：${status}${resolution ? ' · ' + resolution : ''}`, admin.name, nowStr);
    return sendJson(res, 200, { ok: true });
  }

  // ---------- 发货 ----------
  if (method === 'GET' && pathname === '/api/shipments') {
    const orders = getDecoratedOrders();
    const pending = orders.filter(o => o.status === '待发货');
    const shipments = db.prepare(`
      SELECT sh.*, o.order_no, o.customer, o.product_name, o.due_date, o.status AS order_status, o.unit_price
      FROM shipments sh JOIN orders o ON o.id = sh.order_id ORDER BY datetime(sh.shipped_at) DESC, sh.id DESC
    `).all();
    const settings = getSettingsObj();
    const now = new Date();
    const monthPrefix = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    return sendJson(res, 200, {
      pending_orders: pending,
      shipments,
      defaults: { receiver: settings.default_receiver || '', address: settings.default_address || '' },
      summary: {
        pending_count: pending.length,
        pending_value: pending.reduce((s, o) => s + (Number(o.amount) || 0), 0),
        month_shipments: shipments.filter(s => String(s.shipped_at).startsWith(monthPrefix)).length,
        month_qty: shipments.filter(s => String(s.shipped_at).startsWith(monthPrefix)).reduce((s, x) => s + (Number(x.qty) || 0), 0),
        total_shipments: shipments.length,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/shipments') {
    const body = await readJsonBody(req);
    const orderId = intval(body.order_id);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) return sendJson(res, 404, { error: '订单不存在' });
    if (order.status !== '待发货') return sendJson(res, 400, { error: '只有「待发货」状态的订单可以创建发货单' });
    const already = db.prepare('SELECT COALESCE(SUM(qty),0) AS q FROM shipments WHERE order_id = ?').get(orderId).q;
    const remain = Number(order.qty) - Number(already);
    const qty = intval(body.qty, remain);
    if (qty <= 0 || qty > remain) return sendJson(res, 400, { error: `发货数量需在 1–${remain} 件之间` });
    const logistics = strval(body.logistics_company);
    const tracking = strval(body.tracking_no);
    if (!logistics) return sendJson(res, 400, { error: '请填写物流公司' });
    if (!tracking) return sendJson(res, 400, { error: '请填写物流单号' });
    const nowStr = fmtDateTime(new Date());
    const shipmentNo = nextShipmentNo();
    const full = qty >= remain;
    db.exec('BEGIN');
    try {
      db.prepare(`INSERT INTO shipments (shipment_no, order_id, qty, logistics_company, tracking_no, receiver, phone, address, notes, shipped_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(shipmentNo, orderId, qty, logistics, tracking, strval(body.receiver), strval(body.phone), strval(body.address), strval(body.notes), nowStr, admin.name);
      if (full) db.prepare("UPDATE orders SET status = '已发货', shipped_at = ? WHERE id = ?").run(nowStr, orderId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return sendJson(res, 500, { error: '创建发货单失败：' + err.message });
    }
    logActivity(orderId, 'shipment', full ? '订单发货出库' : '订单部分发货', `发货单 ${shipmentNo} · ${qty} 件 · ${logistics} ${tracking}`, admin.name, nowStr);
    return sendJson(res, 200, { ok: true, shipment_no: shipmentNo, order_status: full ? '已发货' : '待发货', remaining: remain - qty });
  }

  // ---------- 设置与管理员 ----------
  if (method === 'GET' && pathname === '/api/settings') {
    const admins = db.prepare('SELECT id, name, username, initial_password, role, status, created_at FROM admins ORDER BY id').all();
    const logs = db.prepare('SELECT * FROM activity_logs ORDER BY datetime(created_at) DESC, id DESC LIMIT 60').all();
    const dataCounts = {
      orders: db.prepare('SELECT COUNT(*) AS c FROM orders').get().c,
      schedules: db.prepare('SELECT COUNT(*) AS c FROM schedules').get().c,
      reports: db.prepare('SELECT COUNT(*) AS c FROM work_reports').get().c,
      shipments: db.prepare('SELECT COUNT(*) AS c FROM shipments').get().c,
      incidents: db.prepare('SELECT COUNT(*) AS c FROM incidents').get().c,
      machines: db.prepare('SELECT COUNT(*) AS c FROM machines').get().c,
      employees: db.prepare('SELECT COUNT(*) AS c FROM employees').get().c,
      logs: db.prepare('SELECT COUNT(*) AS c FROM activity_logs').get().c,
    };
    return sendJson(res, 200, { settings: getSettingsObj(), admins, logs, data_counts: dataCounts, current_admin_id: admin.id, current_admin_role: admin.role, demo_mode: admin.mode === 'demo', meta: { lan_url: getLanUrl(), login_url: getLoginUrl(), port: PORT, demo_mode: admin.mode === 'demo' } });
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    const body = await readJsonBody(req);
    const s = getSettingsObj();
    const companyName = body.company_name != null ? strval(body.company_name) : s.company_name;
    if (!companyName) return sendJson(res, 400, { error: '公司名称不能为空' });
    const startHour = body.work_start_hour != null ? intval(body.work_start_hour, 8) : intval(s.work_start_hour, 8);
    if (startHour < 0 || startHour > 23) return sendJson(res, 400, { error: '每日排产起始小时需在 0–23 之间' });
    const effPct = body.work_efficiency_pct != null ? numval(body.work_efficiency_pct, 90) : numval(s.work_efficiency, 0.9) * 100;
    if (effPct < 30 || effPct > 130) return sendJson(res, 400, { error: '排产效率系数需在 30%–130% 之间' });
    const dueDays = body.default_due_days != null ? intval(body.default_due_days, 7) : intval(s.default_due_days, 7);
    if (dueDays < 1 || dueDays > 120) return sendJson(res, 400, { error: '默认交期天数需在 1–120 天之间' });
    setSetting('company_name', companyName);
    setSetting('system_name', body.system_name != null ? (strval(body.system_name) || '泽云工作台') : (s.system_name || '泽云工作台'));
    setSetting('work_start_hour', startHour);
    setSetting('work_efficiency', String(Math.round(effPct) / 100));
    setSetting('default_due_days', dueDays);
    if (body.default_receiver != null) setSetting('default_receiver', strval(body.default_receiver));
    if (body.default_address != null) setSetting('default_address', strval(body.default_address));
    logActivity(null, 'system', '系统设置更新', `排产起始 ${pad(startHour)}:00 · 效率系数 ${Math.round(effPct)}% · 默认交期 ${dueDays} 天`, admin.name);
    return sendJson(res, 200, { ok: true, settings: getSettingsObj() });
  }

  // ---------- 系统设置：清空初始数据（仅超级管理员，密码 + 文字双重确认） ----------
  if (method === 'POST' && pathname === '/api/system/clear-data') {
    const superAdmin = requireSuperAdmin(admin, res);
    if (!superAdmin) return;
    const adminRow = db.prepare('SELECT * FROM admins WHERE id = ?').get(superAdmin.id);
    if (!adminRow) return sendJson(res, 401, { error: '管理员账号不可用，请重新登录' });
    const body = await readJsonBody(req);
    const password = String(body.password || '');
    if (!verifyPassword(password, adminRow.password_hash)) {
      return sendJson(res, 403, { error: '当前管理员登录密码不正确，无法清空数据' });
    }
    if (strval(body.confirm_text) !== '清空数据') {
      return sendJson(res, 400, { error: '请输入“清空数据”以确认操作' });
    }
    const clearBase = body.clear_base_data === true;
    const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;
    const counts = {
      orders: count('orders'), processes: count('order_processes'), schedules: count('schedules'),
      reports: count('work_reports'), shipments: count('shipments'), incidents: count('incidents'),
      logs: count('activity_logs'), machines: count('machines'), employees: count('employees'),
    };
    const nowStr = fmtDateTime(new Date());
    try {
      db.exec('BEGIN IMMEDIATE');
      db.exec('DELETE FROM work_reports');
      db.exec('DELETE FROM shipments');
      db.exec('DELETE FROM incidents');
      db.exec('DELETE FROM schedules');
      db.exec('DELETE FROM order_processes');
      db.exec('DELETE FROM orders');
      db.exec('DELETE FROM activity_logs');
      const seqNames = ['orders', 'order_processes', 'schedules', 'work_reports', 'shipments', 'incidents', 'activity_logs'];
      if (clearBase) {
        db.exec('DELETE FROM employees');
        db.exec('DELETE FROM machines');
        seqNames.push('employees', 'machines');
      }
      db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${seqNames.map(() => '?').join(',')})`).run(...seqNames);
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (e) { /* ignore */ }
      return sendJson(res, 500, { error: '清空数据失败：' + err.message });
    }
    if (clearBase) {
      for (const [tk, sess] of sessions) {
        if (sess && sess.type === 'employee') sessions.delete(tk);
      }
    }
    const detail = `已清空初始数据：订单 ${counts.orders} 张、排程 ${counts.schedules} 条、报工 ${counts.reports} 条、发货 ${counts.shipments} 条、异常 ${counts.incidents} 条、日志 ${counts.logs} 条` + (clearBase ? `；同时清空设备 ${counts.machines} 台、员工 ${counts.employees} 人（含工牌二维码）` : '；设备与员工数据已保留');
    logActivity(null, 'system', '清空初始数据', detail, superAdmin.name, nowStr);
    return sendJson(res, 200, {
      ok: true, message: '初始数据已清空，现在可以从零建立自己的订单了',
      cleared: counts, kept: { admins: true, settings: true, machines: !clearBase, employees: !clearBase },
      cleared_at: nowStr, cleared_by: superAdmin.name,
    });
  }

  if (method === 'POST' && pathname === '/api/admins') {
    const superAdmin = requireSuperAdmin(admin, res);
    if (!superAdmin) return;
    const body = await readJsonBody(req);
    const name = strval(body.name);
    const username = strval(body.username);
    const role = ['超级管理员', '生产管理员', '生产主管', '计划员', '质检主管'].includes(body.role) ? body.role : '生产管理员';
    if (!name || !username) return sendJson(res, 400, { error: '请填写管理员姓名和登录账号' });
    if (username.length < 3) return sendJson(res, 400, { error: '登录账号至少 3 个字符' });
    if (db.prepare('SELECT id FROM admins WHERE username = ? COLLATE NOCASE').get(username)) return sendJson(res, 400, { error: `账号 ${username} 已存在` });
    if (db.prepare('SELECT id FROM employees WHERE username = ? COLLATE NOCASE').get(username)) return sendJson(res, 400, { error: `账号 ${username} 已被员工使用` });
    let password = strval(body.password);
    if (!password) password = genPassword('Adm');
    if (password.length < 6) return sendJson(res, 400, { error: '初始密码至少需要 6 位' });
    const nowStr = fmtDateTime(new Date());
    const info = db.prepare(`INSERT INTO admins (name, username, password_hash, initial_password, role, status, created_at) VALUES (?, ?, ?, ?, ?, '在职', ?)`)
      .run(name, username, hashPassword(password), password, role, nowStr);
    logActivity(null, 'system', '新增管理员', `${name}（${username} · ${role}）`, superAdmin.name, nowStr);
    return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid), password });
  }

  m = pathname.match(/^\/api\/admins\/(\d+)$/);
  if (m && method === 'DELETE') {
    const superAdmin = requireSuperAdmin(admin, res);
    if (!superAdmin) return;
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '管理员不存在' });
    if (id === superAdmin.id) {
      return sendJson(res, 400, { error: '不能删除当前登录的管理员账号；请先用新超级管理员账号登录，再删除原管理员账号' });
    }
    if (existing.role === '超级管理员') {
      const otherActiveSupers = db.prepare("SELECT COUNT(*) AS c FROM admins WHERE role = '超级管理员' AND status = '在职' AND id <> ?").get(id).c;
      if (otherActiveSupers === 0) return sendJson(res, 400, { error: '系统至少需要保留一名在职的超级管理员，请先新增一名超级管理员' });
    }
    db.prepare('DELETE FROM admins WHERE id = ?').run(id);
    revokeAdminSessions(id);
    logActivity(null, 'system', '删除管理员', `${existing.name}（${existing.username} · ${existing.role}）已被删除`, superAdmin.name);
    return sendJson(res, 200, { ok: true, deleted_id: id, deleted_username: existing.username });
  }

  if (m && method === 'PUT') {
    const superAdmin = requireSuperAdmin(admin, res);
    if (!superAdmin) return;
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '管理员不存在' });
    const body = await readJsonBody(req);
    const status = ['在职', '停用'].includes(body.status) ? body.status : existing.status;
    const role = ['超级管理员', '生产管理员', '生产主管', '计划员', '质检主管'].includes(body.role) ? body.role : existing.role;
    const name = body.name != null ? strval(body.name) : existing.name;
    if (id === superAdmin.id && status !== '在职') return sendJson(res, 400, { error: '不能停用当前登录的管理员账号' });
    const activeSupers = db.prepare("SELECT COUNT(*) AS c FROM admins WHERE role = '超级管理员' AND status = '在职' AND id <> ?").get(id).c;
    if (existing.role === '超级管理员' && (role !== '超级管理员' || status !== '在职') && activeSupers === 0) {
      return sendJson(res, 400, { error: '系统至少需要保留一名在职的超级管理员' });
    }
    db.prepare('UPDATE admins SET name = ?, role = ?, status = ? WHERE id = ?').run(name, role, status, id);
    if (status !== '在职') revokeAdminSessions(id);
    logActivity(null, 'system', '管理员信息更新', `${name}（${existing.username}）：${role} · ${status}`, superAdmin.name);
    return sendJson(res, 200, { ok: true });
  }

  m = pathname.match(/^\/api\/admins\/(\d+)\/reset-password$/);
  if (m && method === 'POST') {
    const superAdmin = requireSuperAdmin(admin, res);
    if (!superAdmin) return;
    const id = Number(m[1]);
    const existing = db.prepare('SELECT * FROM admins WHERE id = ?').get(id);
    if (!existing) return sendJson(res, 404, { error: '管理员不存在' });
    const password = genPassword('Adm');
    db.prepare('UPDATE admins SET password_hash = ?, initial_password = ? WHERE id = ?').run(hashPassword(password), password, id);
    if (id !== superAdmin.id) revokeAdminSessions(id);
    logActivity(null, 'system', '重置管理员密码', `${existing.name}（${existing.username}）密码已重置`, superAdmin.name);
    return sendJson(res, 200, { ok: true, password });
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

// ---------------------------------------------------------------------------
// 静态资源服务
// ---------------------------------------------------------------------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

function serveStatic(pathname, res) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch (e) { /* ignore */ }
  // 离线单文件版：前端资源已内嵌在 exe 中，直接从内存读取，无需外部 public 目录
  const embedded = globalThis.__AXIS_EMBEDDED_ASSETS__;
  if (embedded && typeof embedded === 'object') {
    let asset = embedded[rel];
    if (!asset) asset = embedded['/index.html']; // 单页应用回退
    if (!asset) { res.writeHead(404); res.end('Not Found'); return; }
    const buf = Buffer.from(asset.body, 'base64');
    const ext = path.extname(asset.path || rel).toLowerCase();
    res.writeHead(200, {
      'Content-Type': asset.mime || MIME[ext] || 'application/octet-stream',
      'Content-Length': buf.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buf);
    return;
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // 单页应用回退
      const index = path.join(PUBLIC_DIR, 'index.html');
      fs.readFile(index, (e2, buf) => {
        if (e2) { res.writeHead(404); res.end('Not Found'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(buf);
      });
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const sess = token ? sessions.get(token) : null;
  const mode = sess && sess.mode === 'demo' ? 'demo' : 'prod';
  demoContext.run({ mode }, async () => {
    try {
      const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      let pathname;
      try { pathname = decodeURIComponent(u.pathname); } catch (e) { pathname = u.pathname; }
      if (pathname.startsWith('/api/')) {
        await handleApi(req, res, pathname, u);
      } else {
        serveStatic(pathname, res);
      }
    } catch (err) {
      console.error('[ERROR]', req.method, req.url, err);
      if (!res.headersSent) sendJson(res, 500, { error: '服务器内部错误：' + (err && err.message ? err.message : '未知错误') });
      else { try { res.end(); } catch (e) { /* ignore */ } }
    }
  });
});

const AUTO_PORT = process.env.AXIS_AUTO_PORT === '1';
const OPEN_BROWSER = process.env.AXIS_OPEN_BROWSER === '1';
const SINGLE_INSTANCE = process.env.AXIS_SINGLE_INSTANCE === '1';

function logReady() {
  console.log('');
  console.log('  ╭──────────────────────────────────────────────────────╮');
  console.log('  │   泽云工作台 · CNC 智能生产管理系统 已启动            │');
  console.log('  ╰──────────────────────────────────────────────────────╯');
  console.log(`  本机访问：  http://localhost:${PORT}`);
  console.log(`  局域网访问：${getLanUrl()}  （手机扫码请与电脑连接同一 Wi-Fi）`);
  console.log(`  手机登录：  ${getLoginUrl()}  （扫码直达登录界面）`);
  console.log(`  正式管理员：admin / Admin@123（首次登录后请新建并交接超级管理员）`);
  console.log(`  正式员工：  CNC1001 / Cnc@1001（张伟）`);
  console.log(`  演示账号：  登录页「演示账号」独立入口（默认演示数据，不影响正式数据）`);
  console.log(`  数据目录：  ${process.env.AXIS_DATA_DIR || path.join(__dirname, 'data')}`);
  console.log('');
}

function probeExistingInstance(port, cb) {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/meta', timeout: 1200 }, res => {
    let raw = '';
    res.on('data', c => { raw += c; });
    res.on('end', () => {
      try { const j = JSON.parse(raw); cb(res.statusCode === 200 && j && j.app === 'axis-cnc-mes' && j.edition === 'demo-isolated' && j.demo_available === true); }
      catch (e) { cb(false); }
    });
  });
  req.on('timeout', () => { req.destroy(); cb(false); });
  req.on('error', () => cb(false));
}

let listenAttempts = 0;
function startListening(port) {
  const onError = err => {
    if (err && err.code === 'EADDRINUSE' && AUTO_PORT) {
      // 已安装版本重复双击启动：只有在同一端口探测到「本版」才复用；旧版第一版占用 3000 时继续寻找空闲端口
      if (SINGLE_INSTANCE && listenAttempts < 30) {
        probeExistingInstance(port, isOurs => {
          if (isOurs) {
            console.log(`检测到 泽云工作台（演示隔离版）已在 ${port} 端口运行，正在打开系统页面…`);
            if (OPEN_BROWSER) openBrowser(`http://localhost:${port}`);
            setTimeout(() => process.exit(0), 350);
          } else {
            listenAttempts++;
            startListening(port + 1);
          }
        });
      } else if (listenAttempts < 30) {
        listenAttempts++;
        startListening(port + 1);
      } else {
        console.error('[启动失败] 未找到可用端口，请关闭占用端口的程序后重试。');
        process.exit(1);
      }
    } else {
      console.error('[启动失败]', err && err.message ? err.message : err);
      process.exit(1);
    }
  };
  server.once('error', onError);
  server.listen(port, HOST, () => {
    server.removeListener('error', onError);
    PORT = port;
    logReady();
    if (OPEN_BROWSER) openBrowser(`http://localhost:${port}`);
  });
}

startListening(PORT);

module.exports = { server };