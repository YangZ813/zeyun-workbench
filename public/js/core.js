'use strict';

/* ==========================================================================
   1. 图标库（内联 SVG，无外部依赖）
   ========================================================================== */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  orders: '<path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>',
  schedule: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18M8 14h3M13 14h3M8 18h3"/>',
  shipping: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="1.8"/><circle cx="17.5" cy="18" r="1.8"/>',
  machines: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  employees: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  quality: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  settings: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8M8 11h6"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  warning: '<path d="M10.3 3.7 2.2 17.2A2 2 0 0 0 3.9 20h16.2a2 2 0 0 0 1.7-2.8L13.7 3.7a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5"/>',
  print: '<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20v.01M17 20h4v-3"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 8.5A7 7 0 0 1 19 10M5 14a7 7 0 0 0 12.9 1.5"/>',
  package: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9M8 5.2l8 4.5"/>',
  activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a18.6 18.6 0 0 1-3 4M6.3 6.4A18.5 18.5 0 0 0 2 12s3.6 7 10 7c1.7 0 3.2-.4 4.5-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9z"/>',
  zap: '<path d="M13 2 3 14h8l-1 8 10-12h-8z"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5zM3 12l9 5 9-5M3 17l9 5 9-5"/>',
  tool: '<path d="M14.7 6.3a4 4 0 0 0-5.2 5.2L3 18l3 3 6.5-6.5a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-2.4z"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z"/>',
  mapPin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  scan: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M4 12h16"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  circleCheck: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.3 2.3L15.5 9.5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  external: '<path d="M14 3h7v7M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6"/>',
  camera: '<path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/>',
  power: '<path d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
};

function icon(name, size = 18, cls = '') {
  const p = ICONS[name] || ICONS.dot;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/* ==========================================================================
   2. 工具函数
   ========================================================================== */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function pad2(n) { return String(n).padStart(2, '0'); }
function parseLocalDT(str) {
  if (!str) return new Date(NaN);
  const m = String(str).replace('T', ' ').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return new Date(str);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
}
function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function addDaysStr(base, n) {
  const d = typeof base === 'string' ? parseLocalDT(base + ' 00:00:00') : new Date(base.getTime());
  d.setDate(d.getDate() + n);
  return todayStr(d);
}
function fmtDT(s) { return s ? String(s).slice(0, 16) : '—'; }
function fmtDate(s) { return s ? String(s).slice(0, 10) : '—'; }
function fmtShortDT(s) { return s ? String(s).slice(5, 16) : '—'; }
function fmtTime(s) { return s ? String(s).slice(11, 16) : '—'; }
function dateCN(s) {
  if (!s) return '—';
  const p = String(s).slice(0, 10).split('-');
  if (p.length < 3) return String(s);
  return `${Number(p[1])}月${Number(p[2])}日`;
}
function fullDateCN(d = new Date()) {
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
}
function timeAgo(s) {
  const t = parseLocalDT(s).getTime();
  if (!Number.isFinite(t)) return '';
  const diff = Date.now() - t;
  if (diff < 0) {
    const m = Math.ceil(-diff / 60000);
    if (m < 60) return `${m} 分钟后`;
    if (m < 1440) return `${Math.floor(m / 60)} 小时后`;
    return `${Math.floor(m / 1440)} 天后`;
  }
  if (diff < 60000) return '刚刚';
  const m = Math.floor(diff / 60000);
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return fmtShortDT(s);
}
function fmtMoney(n) {
  n = Number(n) || 0;
  const abs = Math.abs(n);
  if (abs >= 100000000) return '¥' + (n / 100000000).toFixed(2).replace(/\.?0+$/, '') + '亿';
  if (abs >= 10000) return '¥' + (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return '¥' + Math.round(n).toLocaleString('zh-CN');
}
function fmtMoneyFull(n) { return '¥' + (Number(n) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }); }
function fmtNum(n) { return (Number(n) || 0).toLocaleString('zh-CN'); }
function initials(name) { return name ? String(name).trim().slice(0, 1) : '?'; }
function avatarColor(name) {
  const palette = ['#F97316', '#2563EB', '#7A5AF8', '#0E9384', '#DB2777', '#D97706', '#4F46E5', '#0284C7', '#059669', '#DC2626'];
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return palette[h % palette.length];
}
function avatarHtml(name, cls = '') {
  return `<div class="avatar ${cls}" style="background:${avatarColor(name)}">${esc(initials(name))}</div>`;
}
function greetingText() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
function greetingEmployee() {
  const h = new Date().getHours();
  if (h < 6) return '辛苦了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

const ORDER_STATUS_TONE = { '待排产': 'amber', '已排产': 'purple', '生产中': 'blue', '待发货': 'cyan', '已发货': 'green', '已完成': 'green', '已取消': 'neutral' };
const SCHEDULE_STATUS_TONE = { '待开始': 'neutral', '进行中': 'orange', '暂停': 'amber', '已完成': 'green' };
const MACHINE_STATUS_TONE = { '运行': 'green', '待机': 'neutral', '保养': 'amber', '维修': 'red' };
const INCIDENT_STATUS_TONE = { '待处理': 'red', '处理中': 'amber', '已解决': 'green' };
const PRIORITY_TONE = { '高': 'red', '中': 'amber', '低': 'neutral' };
const MACHINE_STATUS_CLASS = { '运行': 's-running', '待机': 's-idle', '保养': 's-maint', '维修': 's-repair' };

function statusBadge(status, toneMap = null, extra = '') {
  let tone = toneMap ? (toneMap[status] || 'neutral') : 'neutral';
  return `<span class="status-badge ${tone} ${extra}">${esc(status)}</span>`;
}
function orderStatusBadge(s) { return statusBadge(s, ORDER_STATUS_TONE); }
function scheduleStatusBadge(s) { return statusBadge(s, SCHEDULE_STATUS_TONE); }
function prioHtml(p) { return `<span class="prio ${esc(p)}">${esc(p)}优先级</span>`; }
function emptyState(iconName, title, desc, btnHtml = '') {
  return `<div class="empty-state"><div class="empty-ico">${icon(iconName, 26)}</div><b>${esc(title)}</b><span>${esc(desc)}</span>${btnHtml}</div>`;
}

const ORDER_PALETTE = [
  { bg: '#FFF1E6', border: '#F97316', text: '#9A3412' },
  { bg: '#EAF2FF', border: '#2563EB', text: '#1D4ED8' },
  { bg: '#F0EDFF', border: '#7A5AF8', text: '#5B3FD6' },
  { bg: '#E8F8F0', border: '#12B76A', text: '#067647' },
  { bg: '#E6F7FB', border: '#06AED4', text: '#0E7090' },
  { bg: '#FDECF3', border: '#DB2777', text: '#9D174D' },
  { bg: '#FEF7E0', border: '#D99A00', text: '#8A5A00' },
  { bg: '#EEF2F6', border: '#475467', text: '#344054' },
];
function orderColor(orderId) { return ORDER_PALETTE[Math.abs(Number(orderId) || 0) % ORDER_PALETTE.length]; }

const CHART_TYPE_COLORS = {
  '立式加工中心': '#F97316', '卧式加工中心': '#EA580C', '龙门精雕': '#DB2777', 'FSW搅拌摩擦焊': '#7A5AF8',
  '铝材下料锯床': '#06AED4', '打磨机': '#0E9384', '液压整形机': '#D97706',
  '数控车床': '#2563EB', '钻攻中心': '#4F46E5', '磨床': '#12B76A', '质检': '#94A3B8',
};
function typeColor(type) {
  if (CHART_TYPE_COLORS[type]) return CHART_TYPE_COLORS[type];
  const extra = ['#DB2777', '#D97706', '#0E9384', '#4F46E5'];
  let h = 0; for (const c of String(type || '')) h = (h * 31 + c.charCodeAt(0)) % 997;
  return extra[h % extra.length];
}

/* ==========================================================================
   3. 全局状态与 API
   ========================================================================== */
const state = {
  token: localStorage.getItem('cnc_token') || '',
  user: null,
  meta: { company_name: '鼎峰精密制造有限公司', system_name: '泽云工作台', lan_url: '', has_custom_super_admin: false, demo_available: true },
  page: 'dashboard',
  loginTab: 'account',
  loginError: '',
  loginPrefill: null,
  dashData: null,
  orders: [],
  orderFilter: '全部',
  orderQuery: '',
  orderDetail: null,
  scheduleDays: 10,
  scheduleData: null,
  machinesData: null,
  employeesData: null,
  employeeQuery: '',
  qualityData: null,
  shipData: null,
  settingsData: null,
  empWs: null,
  empTab: 'machines',
  cameraActive: false,
  cameraStream: null,
  orderFormProcesses: [],
  pageToken: 0,
};
window.PAGE_RENDERERS = {};

function systemName() {
  return (state.meta && state.meta.system_name) || '泽云工作台';
}
function systemBrandHtml() {
  const name = systemName();
  if (name === '泽云工作台') return '<b>泽云</b> <em>工作台</em>';
  if (name === 'AXIS 智造云') return '<b>AXIS</b> <em>智造云</em>';
  return `<b>${esc(name)}</b>`;
}

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  let res;
  try {
    res = await fetch(path, {
      method: opts.method || 'GET', headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch (e) {
    throw new Error('无法连接服务器，请确认系统服务已启动');
  }
  let data = {};
  try { data = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok) {
    if (res.status === 401 && !opts.skipAuthRedirect && state.token) {
      forceLogout('登录已失效，请重新登录');
    }
    const err = new Error(data.error || `请求失败（${res.status}）`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/* ==========================================================================
   4. Toast / Modal / Drawer / Confirm
   ========================================================================== */
function toast(message, type = 'success', timeout = 3200) {
  const root = $('#toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = type === 'error' ? 'warning' : type === 'info' ? 'info' : type === 'warning' ? 'warning' : 'circleCheck';
  el.innerHTML = `${icon(ic, 18)}<span>${esc(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, timeout);
}

const overlayStack = [];

function openModal(opts = {}) {
  const { title = '', subtitle = '', eyebrow = '', body = '', footer = '', size = '', onMount = null, onClose = null, dismissible = true, cls = '' } = opts;
  const backdrop = document.createElement('div');
  backdrop.className = 'overlay-backdrop';
  backdrop.innerHTML = `<div class="modal ${size} ${cls}" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div class="mh-text">${eyebrow ? `<div class="eyebrow" style="margin-bottom:4px">${esc(eyebrow)}</div>` : ''}<h3>${esc(title)}</h3>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
      ${dismissible ? `<button type="button" class="icon-btn" data-overlay-close title="关闭">${icon('x', 19)}</button>` : ''}
    </div>
    <div class="modal-body">${body}</div>
    ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
  </div>`;
  const entry = { el: backdrop, onClose: onClose || null, dismissible };
  function close(silent = false) {
    const i = overlayStack.indexOf(entry);
    if (i >= 0) overlayStack.splice(i, 1);
    backdrop.remove();
    if (!silent && typeof entry.onClose === 'function') { try { entry.onClose(); } catch (e) { console.error(e); } }
  }
  entry.close = close;
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop && entry.dismissible) close();
    const closer = e.target.closest('[data-overlay-close]');
    if (closer) close();
  });
  $('#overlay-root').appendChild(backdrop);
  overlayStack.push(entry);
  if (typeof onMount === 'function') { try { onMount(backdrop, entry); } catch (e) { console.error(e); } }
  return entry;
}

function openDrawer(opts = {}) {
  const { eyebrow = '', title = '', subtitle = '', body = '', footer = '', onMount = null, onClose = null } = opts;
  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop';
  backdrop.innerHTML = `<div class="drawer" role="dialog" aria-modal="true">
    <div class="drawer-head">
      <div class="mh-text">${eyebrow ? `<div class="eyebrow">${esc(eyebrow)}</div>` : ''}<h3>${title}</h3>${subtitle ? `<div class="drawer-badges">${subtitle}</div>` : ''}</div>
      <button type="button" class="icon-btn" data-overlay-close title="关闭">${icon('x', 20)}</button>
    </div>
    <div class="drawer-body">${body}</div>
    ${footer ? `<div class="drawer-foot">${footer}</div>` : ''}
  </div>`;
  const entry = { el: backdrop, onClose: onClose || null, dismissible: true };
  function close(silent = false) {
    const i = overlayStack.indexOf(entry);
    if (i >= 0) overlayStack.splice(i, 1);
    backdrop.remove();
    if (!silent && typeof entry.onClose === 'function') { try { entry.onClose(); } catch (e) { console.error(e); } }
  }
  entry.close = close;
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close();
    if (e.target.closest('[data-overlay-close]')) close();
  });
  $('#overlay-root').appendChild(backdrop);
  overlayStack.push(entry);
  if (typeof onMount === 'function') { try { onMount(backdrop, entry); } catch (e) { console.error(e); } }
  return entry;
}

function closeTopOverlay() {
  stopCamera();
  const top = overlayStack[overlayStack.length - 1];
  if (top) top.close();
}
function closeAllOverlays() {
  stopCamera();
  while (overlayStack.length) {
    const top = overlayStack[overlayStack.length - 1];
    top.close(true);
  }
}
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && overlayStack.length) closeTopOverlay();
});

function confirmDialog(opts = {}) {
  const { title = '请确认操作', message = '', okText = '确认', cancelText = '取消', danger = false, eyebrow = 'CONFIRM' } = opts;
  return new Promise(resolve => {
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      resolve(val);
      entry.close(true);
      const i = overlayStack.indexOf(entry);
      if (i >= 0) overlayStack.splice(i, 1);
    };
    let entry;
    entry = openModal({
      eyebrow, title, size: 'sm', dismissible: true,
      body: `<div class="confirm-body" style="padding:4px 0 2px"><div class="confirm-msg">${esc(message)}</div></div>`,
      footer: `<button type="button" class="btn btn-soft" id="confirm-cancel-btn">${esc(cancelText)}</button><button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${esc(okText)}</button>`,
      onMount(root) {
        $('#confirm-cancel-btn', root).onclick = () => finish(false);
        $('#confirm-ok-btn', root).onclick = () => finish(true);
      },
      onClose() { if (!settled) { settled = true; resolve(false); } },
    });
  });
}

/* ==========================================================================
   5. 二维码绘制
   ========================================================================== */
function drawQRToCanvas(canvas, text, pixelSize = 440) {
  // 使用 qrcode-generator（纠错等级 M，自动版本）绘制到 Canvas
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  const total = count + quiet * 2;
  const cell = Math.max(2, Math.floor(pixelSize / total));
  const size = cell * total;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#0B1526';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * cell, (r + quiet) * cell, cell, cell);
    }
  }
  return canvas.toDataURL('image/png');
}
function qrDataUrl(text, pixelSize = 520) {
  const c = document.createElement('canvas');
  return drawQRToCanvas(c, text, pixelSize);
}
function lanBase() {
  return (state.meta && state.meta.lan_url) ? state.meta.lan_url : location.origin;
}
function badgeLoginUrl(qrToken) {
  return `${lanBase()}/#/scan?badge=${encodeURIComponent(qrToken)}`;
}
// 系统登录页二维码：手机扫码后打开本系统登录界面（不会自动登录任何账号）
function portalLoginUrl() {
  if (state.meta && state.meta.login_url) return state.meta.login_url;
  return `${lanBase()}/#/login`;
}
function downloadLoginQR() {
  const url = portalLoginUrl();
  const a = document.createElement('a');
  a.href = qrDataUrl(url, 960);
  a.download = `${systemName()}_手机登录二维码.png`;
  document.body.appendChild(a); a.click(); a.remove();
  toast('登录二维码已下载为 PNG 图片');
}
async function copyLoginUrl() {
  await copyText(portalLoginUrl(), '登录链接已复制，可发给同事在手机浏览器打开');
}

/* ==========================================================================
   6. 登录与身份切换
   ========================================================================== */
function showBootDone() {
  const b = $('#boot-screen');
  if (!b) return;
  b.classList.add('is-done');
  // 直接隐藏，不依赖 CSS 过渡动画（避免低性能工控机/后台窗口动画暂停导致启动屏遮挡）
  b.style.display = 'none';
}
function hideAllViews() {
  ['login-view', 'admin-app', 'employee-app'].forEach(id => { const el = document.getElementById(id); if (el) el.classList.add('hidden'); });
}
function showLogin() {
  stopCamera();
  closeAllOverlays();
  hideAllViews();
  state.user = null;
  state.page = 'dashboard';
  state.loginError = '';
  const el = $('#login-view');
  el.classList.remove('hidden');
  renderLogin();
  showBootDone();
}
function saveSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem('cnc_token', token);
}
function clearSession() {
  state.token = '';
  state.user = null;
  localStorage.removeItem('cnc_token');
}

function renderLogin() {
  const el = $('#login-view');
  const tab = ['account', 'demo', 'qr'].includes(state.loginTab) ? state.loginTab : 'account';
  state.loginTab = tab;
  const prefillUser = state.loginPrefill?.username || '';
  const prefillPw = state.loginPrefill?.password || '';
  const companyName = state.meta?.company_name || '鼎峰精密制造有限公司';
  const loginUrl = portalLoginUrl();
  const loginQr = qrDataUrl(loginUrl, 320);
  const hasCustomSuper = !!state.meta?.has_custom_super_admin;
  el.innerHTML = `<div class="login-page">
    <section class="login-hero">
      <div class="login-grid"></div><div class="glow g1"></div><div class="glow g2"></div>
      <div class="login-brand">
        <div class="brand-mark"><span>泽</span></div>
        <div class="brand-name">${systemBrandHtml()}</div>
        <span class="env-pill">CNC MES</span>
      </div>
      <div class="hero-content">
        <div class="hero-eyebrow"><span></span>CNC INTELLIGENT MANUFACTURING</div>
        <h1>让每一台设备<br>都在<span>正确的节拍</span>上。</h1>
        <p class="hero-sub">从订单接入、智能排产、扫码报工到发货出库，把工厂里每一台设备、每一位师傅、每一道工序，都放进同一条清晰的节拍里。</p>
        <div class="hero-live-card">
          <div class="live-head"><span class="live-dot"></span> 排产引擎实时运行中 <span class="mono">LIVE</span></div>
          <div class="live-flow">
            <div class="flow-node"><small>待排订单</small><b>5</b></div><span class="flow-arrow">→</span>
            <div class="flow-node accent"><small>智能排产</small><b>AI</b></div><span class="flow-arrow">→</span>
            <div class="flow-node"><small>设备机台</small><b>8</b></div><span class="flow-arrow">→</span>
            <div class="flow-node"><small>员工工位</small><b>6</b></div>
          </div>
          <div class="live-bars">${[34, 58, 44, 72, 88, 64, 78, 52, 90, 68, 82, 56].map(h => `<i style="height:${h}%"></i>`).join('')}</div>
        </div>
      </div>
      <div class="hero-stats">
        <div>${icon('layers', 15)} 订单到发货全流程追溯</div>
        <div>${icon('zap', 15)} 有限产能 · 人机联动排产</div>
        <div>${icon('qr', 15)} 员工扫码免密登录</div>
      </div>
      <div class="hero-foot">© ${new Date().getFullYear()} ${esc(companyName)} · ${esc(systemName())}</div>
    </section>
    <section class="login-right">
      <div class="login-card">
        <div class="login-card-head">
          <h2>欢迎回来</h2>
          <p>${tab === 'demo' ? '演示账号登录 · 独立默认演示数据' : tab === 'qr' ? '员工工牌扫码免密登录' : '登录您的智造工作台，开启高效的一天'}</p>
        </div>
        <div class="login-tabs three-tabs">
          <button type="button" class="${tab === 'account' ? 'active' : ''}" onclick="App.switchLoginTab('account')">${icon('user', 15)} 账号登录</button>
          <button type="button" class="${tab === 'demo' ? 'active' : ''}" onclick="App.switchLoginTab('demo')">${icon('sparkles', 15)} 演示账号</button>
          <button type="button" class="${tab === 'qr' ? 'active' : ''}" onclick="App.switchLoginTab('qr')">${icon('qr', 15)} 扫码登录</button>
        </div>
        ${state.loginError ? `<div class="login-error" style="margin-bottom:14px">${icon('warning', 16)}<span>${esc(state.loginError)}</span></div>` : ''}
        <div id="login-tab-body">
        ${tab === 'account' ? `
          <form class="login-form" onsubmit="App.login(event)" autocomplete="on">
            <div class="field">
              <label for="login-username">登录账号</label>
              <div class="input-wrap">${icon('user', 17)}<input class="inp" id="login-username" name="username" value="${esc(prefillUser)}" placeholder="管理员 / 员工账号" autocomplete="username" autofocus></div>
            </div>
            <div class="field">
              <label for="login-password">登录密码</label>
              <div class="input-wrap">${icon('lock', 17)}<input class="inp" id="login-password" name="password" type="password" value="${esc(prefillPw)}" placeholder="请输入登录密码" autocomplete="current-password"><button type="button" class="input-eye" onclick="App.togglePw('login-password',this)" title="显示/隐藏密码">${icon('eye', 17)}</button></div>
            </div>
            <div class="login-row">
              <label class="checkbox-line"><input type="checkbox" checked> 记住账号</label>
              <span class="link-muted" onclick="App.forgotTip()">忘记密码？</span>
            </div>
            <button class="btn btn-primary btn-block btn-lg login-submit" type="submit"><span class="btn-label">进入工作台</span> ${icon('arrowRight', 17)}</button>
          </form>
          <div class="login-mode-note">
            <b>${icon('lock', 14)} 正式账号登录入口</b>
            <p>${hasCustomSuper
              ? '已启用新建超级管理员：请使用新建管理员或员工账号登录，操作的是企业正式数据。演示账号已与正式账号分离，请切换到「演示账号」体验。'
              : '请使用管理员或员工账号登录。想先熟悉系统，可切换到「演示账号」，用默认演示数据放心练习，不影响正式数据。'}</p>
            <button type="button" class="login-demo-link" onclick="App.switchLoginTab('demo')">${icon('sparkles', 14)} 进入演示账号登录（默认演示数据）${icon('arrowRight', 14)}</button>
          </div>
        ` : tab === 'demo' ? `
          <div class="demo-login-panel">
            <div class="demo-hero">
              <div class="demo-hero-ico">${icon('sparkles', 22)}</div>
              <div><b>演示账号登录 · 独立演示数据</b><p>专为不熟悉系统的人学习使用：每次进入都会自动还原为默认演示数据，可放心操作新建订单、智能排产、报工、发货、清空等所有功能，<b>不会影响正式订单和员工数据</b>。</p></div>
            </div>
            <div class="demo-box demo-box-standalone">
              <div class="demo-title">${icon('settings', 14)} 演示管理员端 · 默认演示数据</div>
              <button type="button" class="demo-btn demo-btn-wide" onclick="App.demoQuickLogin('admin','Admin@123',this)"><span class="demo-ico">${icon('settings', 15)}</span><span><b>进入演示管理员工作台</b><span>admin / Admin@123 · 查看数据驾驶舱、智能排产、全部演示订单</span></span></button>
              <div class="demo-title" style="margin-top:14px">${icon('user', 14)} 演示员工端 · 默认演示数据</div>
              <div class="qr-demo-btns">
                <button type="button" onclick="App.demoQuickLogin('CNC1001','Cnc@1001',this)"><b>张伟</b><small>CNC1001</small></button>
                <button type="button" onclick="App.demoQuickLogin('CNC1002','Cnc@1002',this)"><b>李强</b><small>CNC1002</small></button>
                <button type="button" onclick="App.demoQuickLogin('CNC1003','Cnc@1003',this)"><b>王芳</b><small>CNC1003</small></button>
                <button type="button" onclick="App.demoQuickLogin('CNC1004','Cnc@1004',this)"><b>赵磊</b><small>CNC1004</small></button>
              </div>
            </div>
            <div class="demo-isolation-note">${icon('info', 14)} 演示账号：管理员 admin / Admin@123；员工 CNC1001~CNC1004，密码 Cnc@1001~Cnc@1004。退出后重新点击演示账号登录，数据自动恢复为默认演示数据。</div>
          </div>
        ` : `
          <div class="qr-login-box">
            <div class="qr-scan-visual">
              <div class="scan-frame">${icon('qr', 64)}</div>
              <p>将员工工牌上的二维码对准摄像头<br>识别成功后自动免密登录</p>
              <p class="qr-scan-note">桌面 Edge / Chrome 已内置离线识别引擎，无需安装插件</p>
            </div>
            <video id="qr-video" class="hidden" playsinline muted></video>
            <button type="button" class="btn btn-dark btn-block" id="camera-btn" onclick="App.startCameraScan()">${icon('camera', 17)} 开启摄像头扫码</button>
            <div class="or-line"><span>或粘贴工牌登录链接 / 凭证</span></div>
            <textarea class="txa" id="qr-token-input" placeholder="粘贴二维码内容，例如：http://192.168.x.x:3000/#/scan?badge=..."></textarea>
            <button type="button" class="btn btn-primary btn-block" onclick="App.scanLoginFromInput(this)"><span class="btn-label">验证并登录</span> ${icon('arrowRight', 17)}</button>
            <div class="qr-demo">
              <span>演示快速体验（模拟扫码登录，独立演示数据）</span>
              <div class="qr-demo-btns">
                <button type="button" onclick="App.demoEmployeeLogin('CNC1001','Cnc@1001')"><b>张伟</b><small>CNC1001</small></button>
                <button type="button" onclick="App.demoEmployeeLogin('CNC1002','Cnc@1002')"><b>李强</b><small>CNC1002</small></button>
                <button type="button" onclick="App.demoEmployeeLogin('CNC1003','Cnc@1003')"><b>王芳</b><small>CNC1003</small></button>
                <button type="button" onclick="App.demoEmployeeLogin('CNC1004','Cnc@1004')"><b>赵磊</b><small>CNC1004</small></button>
              </div>
            </div>
          </div>
        `}
        </div>
      </div>
      <p class="login-tip">${icon('lock', 13)} 本地离线部署 · 数据存储于本机 SQLite 数据库</p>
      <div class="login-mobile-qr">
        <img class="lmqr-img" src="${loginQr}" alt="手机扫码登录二维码">
        <div class="lmqr-info">
          <b>${icon('qr', 15)} 手机扫码直达登录界面</b>
          <p>手机与这台电脑连接同一 Wi-Fi / 局域网，扫描二维码即可在手机上打开本系统登录页。</p>
          <code title="${esc(loginUrl)}">${esc(loginUrl)}</code>
          <div class="lmqr-actions">
            <button type="button" onclick="App.downloadLoginQR()">${icon('download', 13)} 下载二维码</button>
            <button type="button" onclick="App.copyLoginUrl()">${icon('copy', 13)} 复制链接</button>
          </div>
        </div>
      </div>
    </section>
  </div>`;
}

function renderLoginTabBody() {
  // 切换 Tab 时仅更新表单区域，避免整页闪烁
  renderLogin();
  if (state.loginTab === 'account') {
    const u = $('#login-username'); if (u) u.focus();
  }
}
function switchLoginTab(tab) {
  if (!['account', 'demo', 'qr'].includes(tab)) tab = 'account';
  if (state.loginTab === tab) return;
  stopCamera();
  state.loginTab = tab;
  state.loginError = '';
  renderLogin();
}
function togglePw(inputId, btn) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.innerHTML = icon(show ? 'eyeOff' : 'eye', 17);
}
function forgotTip() { toast('请联系系统管理员重置登录密码；员工也可由管理员在「员工与工牌」中重置。', 'info', 4200); }

function setLoginError(msg) {
  state.loginError = msg;
  renderLogin();
}

async function doLogin(username, password, btn = null, mode = 'prod') {
  if (btn) setBtnLoading(btn, true, mode === 'demo' ? '进入演示…' : '登录中…');
  try {
    const body = { username, password };
    if (mode === 'demo') body.mode = 'demo';
    const data = await api('/api/auth/login', { method: 'POST', body, skipAuthRedirect: true });
    state.loginError = '';
    saveSession(data.token, data.user);
    toast(mode === 'demo' ? `已进入演示模式，欢迎 ${data.user.name}（仅使用默认演示数据）` : `欢迎回来，${data.user.name}`);
    enterApp(data.user);
  } catch (err) {
    state.loginError = err.message || '登录失败';
    renderLogin();
    toast(state.loginError, 'error');
  } finally {
    if (btn) setBtnLoading(btn, false);
  }
}

function login(e) {
  e.preventDefault();
  const form = e.target;
  const username = ($('#login-username', form)?.value || '').trim();
  const password = $('#login-password', form)?.value || '';
  if (!username || !password) { setLoginError('请输入账号和密码'); return; }
  const btn = form.querySelector('button[type="submit"]');
  doLogin(username, password, btn);
}
function quickLogin(username, password) {
  demoQuickLogin(username, password, null);
}
function demoQuickLogin(username, password, btn = null) {
  state.loginPrefill = { username, password };
  state.loginError = '';
  doLogin(username, password, btn, 'demo');
}
function demoEmployeeLogin(username, password) {
  state.loginPrefill = { username, password };
  state.loginError = '';
  doLogin(username, password, null, 'demo');
}

async function scanLoginFromToken(token, silent = false) {
  if (!token) throw new Error('未识别到工牌凭证');
  const data = await api('/api/auth/scan-login', { method: 'POST', body: { token }, skipAuthRedirect: true });
  saveSession(data.token, data.user);
  if (!silent) toast(`扫码成功，欢迎 ${data.user.name}`);
  enterApp(data.user);
  return data;
}
async function scanLoginFromInput(btn) {
  const val = ($('#qr-token-input')?.value || '').trim();
  if (!val) { toast('请先粘贴工牌二维码链接或凭证', 'warning'); return; }
  if (btn) setBtnLoading(btn, true, '验证中…');
  try {
    await scanLoginFromToken(val);
  } catch (err) {
    state.loginError = err.message || '工牌验证失败';
    renderLogin();
    toast(state.loginError, 'error');
  } finally { if (btn) setBtnLoading(btn, false); }
}

async function startCameraScan() {
  const video = $('#qr-video');
  const btn = $('#camera-btn');
  if (!video) return;
  if (state.cameraActive) { stopCamera(); return; }
  const hasNative = typeof window.BarcodeDetector === 'function';
  const hasJsQR = typeof window.jsQR === 'function';
  if (!hasNative && !hasJsQR) {
    toast('当前浏览器不支持识别二维码，请更新 Edge / Chrome 后重试，或直接粘贴工牌二维码链接。', 'info', 4500);
    return;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    const msg = window.isSecureContext === false
      ? '当前页面是普通 HTTP 地址，手机浏览器不允许网页调用摄像头；请直接用手机相机 / 微信扫工牌二维码，或在电脑 Edge 浏览器用 localhost 打开。'
      : '当前浏览器无法调用摄像头，请使用新版 Edge / Chrome，或直接粘贴工牌二维码链接。';
    toast(msg, 'info', 5200);
    return;
  }
  if (btn) { btn.disabled = true; btn.innerHTML = `${icon('camera', 17)} 正在打开摄像头…`; }
  try {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (err1) {
      if (err1 && ['OverconstrainedError', 'NotFoundError', 'TypeError'].includes(err1.name)) {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } else { throw err1; }
    }
    state.cameraStream = stream;
    state.cameraActive = true;
    video.srcObject = stream;
    video.classList.remove('hidden');
    if (btn) { btn.disabled = false; btn.innerHTML = `${icon('x', 17)} 关闭摄像头`; }
    await video.play();
    let nativeDetector = null;
    if (hasNative) { try { nativeDetector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (e) { nativeDetector = null; } }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let busy = false;
    const tick = async () => {
      if (!state.cameraActive) return;
      if (!busy && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        busy = true;
        let raw = '';
        try {
          if (nativeDetector) {
            try {
              const codes = await nativeDetector.detect(video);
              if (codes && codes.length && codes[0].rawValue != null) raw = String(codes[0].rawValue);
            } catch (e) { nativeDetector = null; }
          }
          if (!raw && typeof window.jsQR === 'function') {
            // Windows 桌面 Edge/Chrome 通常没有 BarcodeDetector，这里用内置 jsQR 在本地逐帧解码（完全离线）
            const maxSide = 900;
            const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
            const w = Math.max(1, Math.round(video.videoWidth * scale));
            const h = Math.max(1, Math.round(video.videoHeight * scale));
            if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
            ctx.drawImage(video, 0, 0, w, h);
            const img = ctx.getImageData(0, 0, w, h);
            const result = window.jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
            if (result && result.data) raw = result.data;
          }
        } catch (e) { /* 某些帧识别失败时继续 */ }
        if (raw && state.cameraActive) {
          stopCamera();
          try { await scanLoginFromToken(String(raw).trim()); } catch (err) { state.loginError = err.message || '工牌验证失败'; renderLogin(); toast(state.loginError, 'error'); }
          return;
        }
        busy = false;
      }
      if (state.cameraActive) state.cameraTimer = setTimeout(tick, nativeDetector ? 140 : 180);
    };
    tick();
  } catch (err) {
    stopCamera();
    const name = err && err.name;
    let msg = '无法访问摄像头：' + (err && err.message ? err.message : '权限被拒绝');
    if (name === 'NotAllowedError' || name === 'SecurityError') msg = '摄像头权限被拒绝：请点击 Edge 地址栏左侧的权限图标，允许摄像头后重试（也可以用下方粘贴工牌链接登录）。';
    else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') msg = '未检测到摄像头设备，请连接摄像头后重试，或直接粘贴工牌链接登录。';
    else if (name === 'NotReadableError' || name === 'TrackStartError') msg = '摄像头正被其他程序占用，请关闭占用摄像头的程序后重试。';
    toast(msg, 'error', 5200);
  }
}
function stopCamera() {
  state.cameraActive = false;
  if (state.cameraTimer) { clearTimeout(state.cameraTimer); state.cameraTimer = null; }
  if (state.cameraStream) {
    try { state.cameraStream.getTracks().forEach(t => t.stop()); } catch (e) { /* ignore */ }
    state.cameraStream = null;
  }
  const v = document.getElementById('qr-video');
  if (v) { try { v.pause(); } catch (e) { /* ignore */ } v.srcObject = null; v.classList.add('hidden'); }
  const btn = document.getElementById('camera-btn');
  if (btn) { btn.disabled = false; btn.innerHTML = `${icon('camera', 17)} 开启摄像头扫码`; }
}
async function logout() {
  const ok = await confirmDialog({ title: '退出登录', message: '确定要退出当前账号吗？', okText: '退出登录', cancelText: '继续使用' });
  if (!ok) return;
  await doLogout();
}
async function doLogout() {
  try { if (state.token) await api('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }); } catch (e) { /* ignore */ }
  stopCamera();
  closeAllOverlays();
  const wasLoginTab = state.loginTab;
  clearSession();
  state.loginPrefill = null;
  state.loginTab = wasLoginTab || 'account';
  try {
    const meta = await api('/api/meta', { skipAuthRedirect: true });
    state.meta = { ...state.meta, ...meta };
  } catch (e) { /* ignore */ }
  showLogin();
}
function forceLogout(msg) {
  clearSession();
  closeAllOverlays();
  state.loginError = msg || '';
  state.loginPrefill = null;
  showLogin();
  if (msg) toast(msg, 'warning');
}

function enterApp(user) {
  stopCamera();
  showBootDone();
  state.user = user;
  hideAllViews();
  if (user.type === 'admin') {
    state.page = 'dashboard';
    showAdminApp();
  } else {
    showEmployeeApp();
  }
}

/* ==========================================================================
   7. 管理员外壳与导航
   ========================================================================== */
const NAV_CONFIG = [
  { group: '总览', items: [{ key: 'dashboard', label: '数据驾驶舱', icon: 'dashboard' }] },
  { group: '生产执行', items: [
    { key: 'schedule', label: '智能排产', icon: 'schedule' },
    { key: 'orders', label: '订单管理', icon: 'orders' },
    { key: 'shipping', label: '发货管理', icon: 'shipping' },
  ]},
  { group: '资源管理', items: [
    { key: 'machines', label: '设备管理', icon: 'machines' },
    { key: 'employees', label: '员工与工牌', icon: 'employees' },
    { key: 'quality', label: '质量与异常', icon: 'quality' },
  ]},
  { group: '系统', items: [
    { key: 'system', label: '系统设置', icon: 'book' },
    { key: 'settings', label: '管理员与设置', icon: 'settings' },
  ] },
];
const PAGE_META = {
  dashboard: { title: '数据驾驶舱', crumb: '数据驾驶舱' },
  schedule: { title: '智能排产', crumb: '智能排产' },
  orders: { title: '订单管理', crumb: '订单管理' },
  shipping: { title: '发货管理', crumb: '发货管理' },
  machines: { title: '设备管理', crumb: '设备管理' },
  employees: { title: '员工与工牌', crumb: '员工与工牌' },
  quality: { title: '质量与异常', crumb: '质量与异常' },
  system: { title: '系统设置', crumb: '系统设置' },
  settings: { title: '管理员与设置', crumb: '管理员与设置' },
};

function showAdminApp() {
  const el = $('#admin-app');
  el.classList.remove('hidden');
  renderAdminShell();
  go(state.page || 'dashboard');
}

function renderAdminShell() {
  const el = $('#admin-app');
  if (!el || el.classList.contains('hidden')) return;
  const u = state.user;
  el.innerHTML = `<div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-brand">
        <div class="brand-mark"><span>泽</span></div>
        <div><div class="sb-name">${systemBrandHtml()}</div><div class="sb-sub">CNC MES · 智能生产管理</div></div>
      </div>
      <nav class="sidebar-nav" id="sidebar-nav">
        ${NAV_CONFIG.map(g => `<div class="nav-group"><div class="nav-group-label">${esc(g.group)}</div>${g.items.map(it => `<button type="button" class="nav-item" data-nav="${it.key}" onclick="App.go('${it.key}')">${icon(it.icon, 18)}<span>${esc(it.label)}</span><span class="nav-badge hidden" data-nav-badge="${it.key}"></span></button>`).join('')}</div>`).join('')}
      </nav>
      <div class="sidebar-foot">
        <div class="engine-card">
          <div class="engine-head"><span class="pulse-dot"></span> 排产引擎在线</div>
          <p>综合交期、优先级、设备产能与员工资质，自动生成可执行排程。</p>
          <div class="engine-meta"><span>本地服务</span><b>运行正常</b></div>
        </div>
      </div>
    </aside>
    <div class="sidebar-overlay" id="sidebar-overlay" onclick="App.closeMobileSidebar()"></div>
    <div class="main-wrap">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-btn mobile-menu-btn" onclick="App.openMobileSidebar()" title="菜单">${icon('menu', 21)}</button>
          <div class="topbar-title" id="topbar-title">数据驾驶舱</div>
          <div class="topbar-crumb"><span>${esc(systemName())}</span>${icon('chevronRight', 12)}<b id="topbar-crumb">数据驾驶舱</b></div>
        </div>
        <div class="topbar-right">
          <div class="topbar-date">${icon('calendar', 15)} <span id="topbar-date-text">${fullDateCN()}</span></div>
          <button type="button" class="icon-btn bell-btn" id="topbar-bell" onclick="App.openAlerts()" title="风险与提醒">${icon('bell', 18)}<span class="bell-badge hidden" id="bell-badge">0</span></button>
          <div class="user-chip" onclick="App.openProfileMenu()" title="账号菜单">
            ${avatarHtml(u?.name || '管')}
            <div class="u-meta"><b>${esc(u?.name || '管理员')}</b><span>${esc(u?.role || '管理员')}</span></div>
            ${icon('chevronDown', 14)}
          </div>
        </div>
      </header>
      ${u?.demo_mode ? `<div class="demo-session-banner admin-demo-banner">${icon('sparkles', 16)}<div><b>演示模式 · 独立演示数据</b><span>当前正在使用默认演示数据学习操作，所有新建、排产、报工、清空等操作都不会影响正式数据。退出后重新从「演示账号」登录即可恢复默认演示数据。</span></div></div>` : ''}
      <main class="page-content" id="page-content"></main>
    </div>
  </div>`;
  updateNavActive();
}

function updateNavActive() {
  $$('[data-nav]').forEach(b => b.classList.toggle('active', b.dataset.nav === state.page));
  const meta = PAGE_META[state.page] || { title: '', crumb: '' };
  const t = $('#topbar-title'); if (t) t.textContent = meta.title;
  const c = $('#topbar-crumb'); if (c) c.textContent = meta.crumb;
  document.title = `${meta.title} · ${systemName()}`;
}
function updateNavBadge(key, value) {
  const el = document.querySelector(`[data-nav-badge="${key}"]`);
  if (!el) return;
  if (value > 0) { el.textContent = value; el.classList.remove('hidden'); }
  else el.classList.add('hidden');
}
function updateBell(count) {
  const b = $('#bell-badge');
  if (!b) return;
  if (count > 0) { b.textContent = count > 99 ? '99+' : count; b.classList.remove('hidden'); }
  else b.classList.add('hidden');
}
function setTopbarDate() {
  const d = $('#topbar-date-text');
  if (d) d.textContent = fullDateCN();
}
function openMobileSidebar() {
  const s = $('#sidebar'); const o = $('#sidebar-overlay');
  if (s) s.classList.add('open'); if (o) o.classList.add('show');
}
function closeMobileSidebar() {
  const s = $('#sidebar'); const o = $('#sidebar-overlay');
  if (s) s.classList.remove('open'); if (o) o.classList.remove('show');
}

function openProfileMenu() {
  const u = state.user || {};
  openModal({
    title: '账号信息', size: 'sm', eyebrow: 'ACCOUNT',
    body: `<div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">${avatarHtml(u.name || '管', 'lg')}<div><b style="font-size:16px">${esc(u.name || '')}</b><div class="muted" style="font-size:12.5px;margin-top:2px">${esc(u.username || '')} · ${esc(u.role || '')}</div></div></div>
      <div class="cred-box"><div class="cred-row"><span>当前身份</span><b>${esc(u.type === 'admin' ? '管理员' : '员工')}</b></div><div class="cred-row"><span>当前模式</span><b>${u.demo_mode ? '演示模式（独立默认演示数据）' : '正式模式（企业正式数据）'}</b></div><div class="cred-row"><span>所属企业</span><b>${esc(state.meta.company_name || '—')}</b></div></div>
      <p class="hint" style="font-size:11.5px;color:var(--muted);margin-top:12px;line-height:1.6">如需修改密码，请点击下方「修改密码」。修改后初始密码将不再展示。</p>`,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>关闭</button><button type="button" class="btn btn-soft" onclick="App.openChangePwModal()">修改密码</button><button type="button" class="btn btn-danger" onclick="App.logout()">${icon('logout', 16)} 退出登录</button>`,
  });
}

function openChangePwModal() {
  openModal({
    title: '修改登录密码', subtitle: '为了账号安全，新密码至少 6 位', size: 'sm', eyebrow: 'SECURITY',
    body: `<form id="change-pw-form" class="modal-form" onsubmit="App.submitChangePw(event)">
      <div class="field"><label>原密码</label><input class="inp" type="password" name="old_password" required autocomplete="current-password"></div>
      <div class="field"><label>新密码</label><input class="inp" type="password" name="new_password" minlength="6" required autocomplete="new-password" placeholder="至少 6 位"></div>
      <div class="field"><label>确认新密码</label><input class="inp" type="password" name="confirm_password" minlength="6" required autocomplete="new-password"></div>
      <div class="form-error" id="change-pw-error"></div>
    </form>`,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="change-pw-form" class="btn btn-primary">保存新密码</button>`,
  });
}
async function submitChangePw(e) {
  e.preventDefault();
  const f = e.target;
  const oldPw = f.old_password.value, newPw = f.new_password.value, confirmPw = f.confirm_password.value;
  const errEl = $('#change-pw-error');
  const showErr = msg => { errEl.textContent = msg; errEl.classList.add('show'); };
  if (newPw.length < 6) return showErr('新密码至少需要 6 位');
  if (newPw !== confirmPw) return showErr('两次输入的新密码不一致');
  const btn = document.querySelector('button[form="change-pw-form"]');
  setBtnLoading(btn, true, '保存中…');
  try {
    await api('/api/auth/change-password', { method: 'POST', body: { old_password: oldPw, new_password: newPw } });
    toast('密码修改成功，请牢记新密码');
    closeAllOverlays();
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}

async function openAlerts() {
  let d = state.dashData;
  if (!d) { try { d = await api('/api/dashboard'); state.dashData = d; } catch (e) { toast(e.message, 'error'); return; } }
  const alerts = d.alerts || [];
  openModal({
    title: '风险与提醒', subtitle: alerts.length ? `当前有 ${alerts.length} 条需要关注的事项` : '当前没有需要处理的预警', size: 'md', eyebrow: 'ALERTS',
    body: alerts.length ? `<div class="alert-list">${alerts.map(a => `<button type="button" class="alert-item ${a.level}" onclick="App.openAlertTarget('${a.page || ''}', ${a.order_id || 'null'})"><span class="ai-mark"></span><span class="ai-body"><b>${esc(a.title)}</b><span>${esc(a.detail)}</span></span>${icon('chevronRight', 16)}</button>`).join('')}</div>` : emptyState('circleCheck', '一切正常', '目前没有交付风险、待处理异常或停机设备。'),
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>关闭</button>`,
  });
}
function openAlertTarget(page, orderId) {
  closeAllOverlays();
  if (orderId) { state.page = 'orders'; updateNavActive(); loadPage('orders').then(() => openOrderDetail(orderId)); return; }
  if (page) go(page);
}

function renderPageLoading() {
  return `<div class="page-loading"><div class="loader-ring"></div><span>正在加载数据…</span><div class="skeleton-grid" style="max-width:900px;margin-top:8px"><div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div></div></div>`;
}
function renderPageError(message) {
  return `<div class="error-state"><div class="empty-ico">${icon('warning', 26)}</div><b>页面加载失败</b><span>${esc(message || '请稍后重试')}</span><button class="btn btn-primary" style="margin-top:6px" onclick="App.refreshPage()">${icon('refresh', 16)} 重新加载</button></div>`;
}

async function loadPage(page) {
  const token = ++state.pageToken;
  state.page = page;
  updateNavActive();
  closeMobileSidebar();
  const content = $('#page-content');
  if (!content) return;
  content.innerHTML = renderPageLoading();
  try {
    const renderer = window.PAGE_RENDERERS[page];
    if (!renderer) throw new Error('页面不存在');
    await renderer(content, token);
  } catch (err) {
    if (state.pageToken !== token) return;
    console.error(err);
    content.innerHTML = renderPageError(err.message);
  }
}
function go(page) {
  if (!state.user) return;
  closeAllOverlays();
  closeMobileSidebar();
  if (state.page === page && $('#page-content') && !$('#page-content').querySelector('.error-state')) {
    // 同一页面也刷新数据
  }
  loadPage(page);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function refreshPage() { loadPage(state.page); }

/* ==========================================================================
   8. 通用按钮 Loading
   ========================================================================== */
function setBtnLoading(btn, loading, text) {
  if (!btn) return;
  if (loading) {
    if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    btn.classList.add('is-loading');
    btn.disabled = true;
    const label = btn.querySelector('.btn-label');
    if (label) label.textContent = text || '处理中…';
    else btn.innerHTML = `<span class="spin"></span><span>${esc(text || '处理中…')}</span>`;
  } else {
    btn.classList.remove('is-loading');
    btn.disabled = false;
    if (btn.dataset.origHtml) { btn.innerHTML = btn.dataset.origHtml; delete btn.dataset.origHtml; }
  }
}
async function copyText(text, okMsg = '已复制到剪贴板') {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    toast(okMsg);
  } catch (e) { toast('复制失败，请手动选择文本复制', 'error'); }
}