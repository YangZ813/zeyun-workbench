'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { autoSchedule, calcDurationMinutes, fmtDateTime } = require('./scheduler');

const DATA_DIR = process.env.AXIS_DATA_DIR ? path.resolve(process.env.AXIS_DATA_DIR) : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'cnc.db');

function pad(n) { return String(n).padStart(2, '0'); }
function fmtDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function compactDate(d) { return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }

function hashPassword(password) {
  const salt = crypto.randomBytes(12).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  try {
    const test = crypto.scryptSync(String(password), salt, 32).toString('hex');
    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(test, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) { return false; }
}

function createSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      initial_password TEXT,
      role TEXT NOT NULL DEFAULT '生产管理员',
      status TEXT NOT NULL DEFAULT '在职',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      brand_model TEXT DEFAULT '',
      capacity_hours REAL NOT NULL DEFAULT 8,
      hourly_rate REAL NOT NULL DEFAULT 120,
      status TEXT NOT NULL DEFAULT '待机',
      location TEXT DEFAULT '',
      last_maintenance TEXT,
      next_maintenance TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emp_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      position TEXT DEFAULT '操作工',
      shift TEXT DEFAULT '白班',
      phone TEXT DEFAULT '',
      skills TEXT DEFAULT '[]',
      machine_ids TEXT DEFAULT '[]',
      status TEXT NOT NULL DEFAULT '在职',
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      initial_password TEXT,
      qr_token TEXT NOT NULL UNIQUE,
      must_change_password INTEGER NOT NULL DEFAULT 1,
      hire_date TEXT DEFAULT '',
      photo_data TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      customer TEXT NOT NULL,
      product_name TEXT NOT NULL,
      drawing_no TEXT DEFAULT '',
      qty INTEGER NOT NULL,
      unit_price REAL NOT NULL DEFAULT 0,
      amount REAL NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT '中',
      status TEXT NOT NULL DEFAULT '待排产',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      completed_at TEXT,
      shipped_at TEXT
    );

    CREATE TABLE IF NOT EXISTS order_processes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      seq INTEGER NOT NULL,
      name TEXT NOT NULL,
      machine_type TEXT NOT NULL,
      minutes_per_piece REAL NOT NULL DEFAULT 1,
      setup_minutes REAL NOT NULL DEFAULT 0,
      inspection INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      process_id INTEGER NOT NULL,
      machine_id INTEGER,
      employee_id INTEGER,
      seq INTEGER NOT NULL DEFAULT 1,
      planned_qty INTEGER NOT NULL DEFAULT 0,
      planned_start TEXT NOT NULL,
      planned_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '待开始',
      actual_qty INTEGER NOT NULL DEFAULT 0,
      good_qty INTEGER NOT NULL DEFAULT 0,
      defect_qty INTEGER NOT NULL DEFAULT 0,
      actual_start TEXT,
      actual_end TEXT,
      note TEXT DEFAULT '',
      created_by TEXT DEFAULT '智能排产引擎',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_schedules_order_process ON schedules(order_id, process_id);

    CREATE TABLE IF NOT EXISTS work_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      schedule_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      process_id INTEGER NOT NULL,
      employee_id INTEGER NOT NULL,
      machine_id INTEGER,
      qty INTEGER NOT NULL DEFAULT 0,
      good_qty INTEGER NOT NULL DEFAULT 0,
      defect_qty INTEGER NOT NULL DEFAULT 0,
      defect_reason TEXT DEFAULT '',
      note TEXT DEFAULT '',
      work_minutes REAL NOT NULL DEFAULT 0,
      reported_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shipment_no TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL,
      qty INTEGER NOT NULL,
      logistics_company TEXT DEFAULT '',
      tracking_no TEXT DEFAULT '',
      receiver TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      address TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      shipped_at TEXT NOT NULL,
      created_by TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_no TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT '中',
      order_id INTEGER,
      machine_id INTEGER,
      schedule_id INTEGER,
      reported_by_type TEXT DEFAULT 'admin',
      reported_by_name TEXT DEFAULT '',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '待处理',
      resolution TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by TEXT
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      detail TEXT DEFAULT '',
      actor TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_processes_order ON order_processes(order_id);
    CREATE INDEX IF NOT EXISTS idx_schedules_order ON schedules(order_id);
    CREATE INDEX IF NOT EXISTS idx_schedules_machine ON schedules(machine_id);
    CREATE INDEX IF NOT EXISTS idx_schedules_employee ON schedules(employee_id);
    CREATE INDEX IF NOT EXISTS idx_reports_schedule ON work_reports(schedule_id);
    CREATE INDEX IF NOT EXISTS idx_logs_order ON activity_logs(order_id);
  `);
}

function seedDatabase(db) {
  const now = new Date();
  const nowIso = fmtDateTime(now);
  const day = (offset) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return fmtDate(d);
  };
  const dt = (offset, h, m) => `${day(offset)} ${pad(h)}:${pad(m)}:00`;
  const endAt = (offset, h, m, mins) => {
    const total = h * 60 + m + mins;
    const extraDays = Math.floor(total / 1440);
    const rem = ((total % 1440) + 1440) % 1440;
    return `${day(offset + extraDays)} ${pad(Math.floor(rem / 60))}:${pad(rem % 60)}:00`;
  };

  const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
  const settings = {
    company_name: '鼎峰精密制造有限公司',
    system_name: '泽云工作台',
    work_start_hour: '8',
    work_efficiency: '0.9',
    default_due_days: '7',
    default_receiver: '生产计划部',
    default_address: '广东省肇庆市高新区智造产业园 A3 栋',
  };
  for (const [k, v] of Object.entries(settings)) insertSetting.run(k, v);

  // ---------- 管理员 ----------
  const insertAdmin = db.prepare(`INSERT INTO admins (name, username, password_hash, initial_password, role, status, created_at) VALUES (?, ?, ?, ?, ?, '在职', ?)`);
  insertAdmin.run('陈建国', 'admin', hashPassword('Admin@123'), 'Admin@123', '超级管理员', dt(-30, 9, 0));
  insertAdmin.run('李敏', 'prod', hashPassword('Prod@123'), 'Prod@123', '生产主管', dt(-20, 9, 0));

  // ---------- 设备 ----------
  const insertMachine = db.prepare(`
    INSERT INTO machines (code, name, type, brand_model, capacity_hours, hourly_rate, status, location, last_maintenance, next_maintenance, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const machinesSeed = [
    ['M01', '立式加工中心 VMC-850', '立式加工中心', '海天精工 VMC-850', 10, 180, '运行', 'A区-01', day(-12), day(18)],
    ['M02', '立式加工中心 VMC-1160', '立式加工中心', '海天精工 VMC-1160', 10, 200, '运行', 'A区-02', day(-8), day(22)],
    ['M03', '斜床身数控车床 CK-50', '数控车床', '沈阳机床 CK-50', 10, 150, '运行', 'B区-01', day(-15), day(15)],
    ['M04', '斜床身数控车床 CK-6150', '数控车床', '沈阳机床 CK-6150', 8, 140, '保养', 'B区-02', day(-20), day(2)],
    ['M05', '钻攻中心 T-500', '钻攻中心', '兄弟 TC-S2D', 8, 120, '运行', 'A区-03', day(-10), day(20)],
    ['M06', '精密外圆磨床 MG-1432', '磨床', '无锡机床 MG-1432', 8, 130, '待机', 'C区-01', day(-6), day(24)],
    ['M07', '卧式加工中心 HMC-630', '卧式加工中心', '海天精工 HMC-630', 10, 210, '运行', 'A区-04', day(-9), day(21)],
    ['M08', '三坐标质检台 CMM-564', '质检', '思瑞 CMM-564', 8, 80, '运行', 'D区-01', day(-5), day(25)],
    ['M09', '龙门精雕 GMC-3016', '龙门精雕', '纽威 GMC-3016', 10, 240, '运行', 'A区-05', day(-7), day(23)],
    ['M10', 'FSW 搅拌摩擦焊机 FSW-1200', 'FSW搅拌摩擦焊', '航天工程 FSW-1200', 10, 260, '运行', 'B区-03', day(-4), day(26)],
    ['M11', '铝材下料锯床 AL-600', '铝材下料锯床', '金方圆 AL-600', 8, 90, '运行', 'B区-04', day(-11), day(19)],
    ['M12', '砂带打磨机 MD-200', '打磨机', '锐奇 MD-200', 8, 70, '运行', 'C区-03', day(-8), day(22)],
    ['M13', '液压整形机 YZ-100', '液压整形机', '合锻 YZ-100', 8, 120, '待机', 'C区-04', day(-3), day(27)],
  ];
  for (const m of machinesSeed) insertMachine.run(...m, dt(-40, 8, 0));

  const machineRows = db.prepare('SELECT * FROM machines').all();
  const M = Object.fromEntries(machineRows.map(m => [m.code, m.id]));

  // ---------- 员工（系统自动生成账号 / 初始密码 / 二维码凭证） ----------
  // 生成一张离线可用的默认头像（SVG Data URL），避免依赖任何外部网络图片
  const seedPhoto = (name, c1, c2) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="360" height="360" rx="36" fill="url(#g)"/><circle cx="180" cy="136" r="62" fill="rgba(255,255,255,.92)"/><path d="M74 342c8-74 52-112 106-112s98 38 106 112z" fill="rgba(255,255,255,.92)"/><text x="180" y="252" font-family="Microsoft YaHei,PingFang SC,sans-serif" font-size="54" font-weight="700" text-anchor="middle" fill="${c1}">${name.slice(0, 1)}</text></svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  };
  const insertEmployee = db.prepare(`
    INSERT INTO employees (emp_no, name, position, shift, phone, skills, machine_ids, status, username, password_hash, initial_password, qr_token, must_change_password, hire_date, photo_data, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, '在职', ?, ?, ?, ?, 1, ?, ?, ?)
  `);
  const employeesSeed = [
    { emp_no: 'CNC1001', name: '张伟', position: '加工中心 / 搅拌摩擦焊高级技师', shift: '白班', phone: '13800001001', skills: ['立式加工中心', '卧式加工中心', 'FSW搅拌摩擦焊'], machine_ids: [M.M01, M.M02, M.M07, M.M10], username: 'CNC1001', password: 'Cnc@1001', hire_date: '2021-03-15', photo: seedPhoto('张伟', '#f97316', '#c2410c') },
    { emp_no: 'CNC1002', name: '李强', position: '数控车床 / 锯床操作工', shift: '白班', phone: '13800001002', skills: ['数控车床', '铝材下料锯床'], machine_ids: [M.M03, M.M11], username: 'CNC1002', password: 'Cnc@1002', hire_date: '2022-07-04', photo: seedPhoto('李强', '#2563eb', '#1d4ed8') },
    { emp_no: 'CNC1003', name: '王芳', position: '钻攻 / 龙门精雕 / 打磨操作工', shift: '白班', phone: '13800001003', skills: ['钻攻中心', '龙门精雕', '打磨机'], machine_ids: [M.M05, M.M09, M.M12], username: 'CNC1003', password: 'Cnc@1003', hire_date: '2020-11-09', photo: seedPhoto('王芳', '#0e9384', '#0f766e') },
    { emp_no: 'CNC1004', name: '赵磊', position: '磨床 / 质检 / 整形操作工', shift: '白班', phone: '13800001004', skills: ['磨床', '质检', '液压整形机'], machine_ids: [M.M06, M.M08, M.M13], username: 'CNC1004', password: 'Cnc@1004', hire_date: '2023-02-20', photo: seedPhoto('赵磊', '#7a5af8', '#5b21b6') },
    { emp_no: 'CNC1005', name: '周敏', position: '多能工（立式/卧式加工中心 / 车床）', shift: '夜班', phone: '13800001005', skills: ['立式加工中心', '卧式加工中心', '数控车床'], machine_ids: [M.M01, M.M02, M.M07, M.M03], username: 'CNC1005', password: 'Cnc@1005', hire_date: '2022-10-08', photo: seedPhoto('周敏', '#db2777', '#9d174d') },
    { emp_no: 'CNC1006', name: '陈晨', position: '数控车床 / 钻攻 / 液压整形操作工', shift: '白班', phone: '13800001006', skills: ['数控车床', '钻攻中心', '液压整形机'], machine_ids: [M.M04, M.M05, M.M13], username: 'CNC1006', password: 'Cnc@1006', hire_date: '2024-04-12', photo: seedPhoto('陈晨', '#d97706', '#92400e') },
  ];
  for (const e of employeesSeed) {
    insertEmployee.run(
      e.emp_no, e.name, e.position, e.shift, e.phone, JSON.stringify(e.skills), JSON.stringify(e.machine_ids),
      e.username, hashPassword(e.password), e.password, crypto.randomBytes(12).toString('hex'),
      e.hire_date, e.photo, dt(-25, 9, 0)
    );
  }
  const employeeRows = db.prepare('SELECT * FROM employees').all();
  const E = Object.fromEntries(employeeRows.map(e => [e.emp_no, e.id]));

  // ---------- 工艺路线模板 ----------
  const ROUTES = {
    cnc: [
      { name: '粗铣', machine_type: '立式加工中心', minutes_per_piece: 2.5, setup_minutes: 30 },
      { name: '精铣', machine_type: '立式加工中心', minutes_per_piece: 4, setup_minutes: 30 },
      { name: '钻孔攻丝', machine_type: '钻攻中心', minutes_per_piece: 1.5, setup_minutes: 15 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 1, setup_minutes: 10 },
    ],
    shaft: [
      { name: '粗车', machine_type: '数控车床', minutes_per_piece: 1.5, setup_minutes: 25 },
      { name: '精车', machine_type: '数控车床', minutes_per_piece: 2.5, setup_minutes: 25 },
      { name: '外圆磨削', machine_type: '磨床', minutes_per_piece: 1.5, setup_minutes: 20 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 1, setup_minutes: 10 },
    ],
    plate: [
      { name: '铝材下料', machine_type: '铝材下料锯床', minutes_per_piece: 1.5, setup_minutes: 15 },
      { name: '龙门精雕', machine_type: '龙门精雕', minutes_per_piece: 6, setup_minutes: 30 },
      { name: '打磨', machine_type: '打磨机', minutes_per_piece: 2, setup_minutes: 15 },
      { name: '液压整形', machine_type: '液压整形机', minutes_per_piece: 1.5, setup_minutes: 20 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 1, setup_minutes: 10 },
    ],
    weld: [
      { name: '铝材下料', machine_type: '铝材下料锯床', minutes_per_piece: 1.2, setup_minutes: 15 },
      { name: 'FSW搅拌摩擦焊', machine_type: 'FSW搅拌摩擦焊', minutes_per_piece: 3, setup_minutes: 25 },
      { name: '打磨', machine_type: '打磨机', minutes_per_piece: 1.5, setup_minutes: 10 },
      { name: '液压整形', machine_type: '液压整形机', minutes_per_piece: 1.2, setup_minutes: 15 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 1, setup_minutes: 10 },
    ],
    quick: [
      { name: 'CNC加工', machine_type: '立式加工中心', minutes_per_piece: 2, setup_minutes: 20 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 0.8, setup_minutes: 5 },
    ],
  };

  // ---------- 订单 ----------
  const insertOrder = db.prepare(`
    INSERT INTO orders (order_no, customer, product_name, drawing_no, qty, unit_price, amount, due_date, priority, status, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertProcess = db.prepare(`
    INSERT INTO order_processes (order_id, seq, name, machine_type, minutes_per_piece, setup_minutes, inspection)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const orderDefs = [
    { key: 'o1', createdOffset: -6, customer: '华航精密', product_name: '伺服电机法兰盘', drawing_no: 'HH-FL-2206', qty: 120, unit_price: 420, dueOffset: 2, priority: '高', route: 'cnc', notes: '关键尺寸 Φ86h7 需全检，表面不得有振纹', status: '待排产', createdAt: dt(-6, 9, 20) },
    { key: 'o2', createdOffset: -5, customer: '锐科自动化', product_name: '行星减速器输出轴', drawing_no: 'RK-SH-118', qty: 200, unit_price: 280, dueOffset: 3, priority: '高', route: 'shaft', notes: '同轴度 0.01mm，磨削后去毛刺', status: '待排产', createdAt: dt(-5, 10, 10) },
    { key: 'o3', createdOffset: -4, customer: '启明医疗', product_name: '内窥镜精密支架', drawing_no: 'QM-BR-075', qty: 80, unit_price: 560, dueOffset: 4, priority: '中', route: 'cnc', notes: '医疗级外观件，倒角去毛刺后超声清洗', status: '待排产', createdAt: dt(-4, 9, 40) },
    { key: 'o4', createdOffset: -3, customer: '鼎盛模具', product_name: '注塑模仁镶件', drawing_no: 'DS-MR-310', qty: 40, unit_price: 1280, dueOffset: 5, priority: '中', route: 'plate', notes: '锯床下料后龙门精雕、打磨并液压整形，确保配合间隙', status: '待排产', createdAt: dt(-3, 11, 5) },
    { key: 'o5', createdOffset: -2, customer: '拓普新能源', product_name: '电池托盘连接板', drawing_no: 'TP-CB-640', qty: 300, unit_price: 96, dueOffset: 6, priority: '高', route: 'cnc', notes: '批量订单，允许分批报工，按序流转', status: '待排产', createdAt: dt(-2, 9, 15) },
    { key: 'o6', createdOffset: -2, customer: '博远机电', product_name: '精密齿轮箱端盖', drawing_no: 'BY-GC-208', qty: 150, unit_price: 168, dueOffset: 7, priority: '中', route: 'cnc', notes: '轴承孔公差 ±0.01mm', status: '待排产', createdAt: dt(-2, 14, 30) },
    { key: 'o7', createdOffset: -1, customer: '瑞丰气动', product_name: '气缸活塞杆', drawing_no: 'RF-PR-042', qty: 260, unit_price: 72, dueOffset: 8, priority: '中', route: 'shaft', notes: '镀铬前精磨，表面粗糙度 Ra0.4', status: '待排产', createdAt: dt(-1, 9, 50) },
    { key: 'o8', createdOffset: -5, customer: '海川电子', product_name: '散热器安装板', drawing_no: 'HC-HS-330', qty: 100, unit_price: 135, dueOffset: 1, priority: '高', route: 'quick', notes: '已完成全部工序，等待装车发货', status: '待发货', createdAt: dt(-5, 14, 0) },
    { key: 'o9', createdOffset: -11, customer: '中兴装备', product_name: '机器人底座连接件', drawing_no: 'ZX-RB-900', qty: 60, unit_price: 860, dueOffset: -1, priority: '中', route: 'cnc', notes: '客户已签收，物流单号留存', status: '待排产', createdAt: dt(-11, 9, 0) },
    { key: 'o10', createdOffset: -1, customer: '明德光学', product_name: '镜筒定位环', drawing_no: 'MD-LR-122', qty: 300, unit_price: 38, dueOffset: 9, priority: '低', route: 'shaft', notes: '内孔精车后磨削，注意防划伤', status: '待排产', createdAt: dt(-1, 15, 20) },
    { key: 'o11', createdOffset: 0, customer: '华航精密', product_name: '法兰盘返修备件', drawing_no: 'HH-FL-2206-B', qty: 60, unit_price: 450, dueOffset: 1, priority: '高', route: 'quick', notes: '客户紧急补单，需优先排产', status: '待排产', createdAt: dt(0, 8, 35) },
  ];

  const orderIds = {};
  const procMap = {};
  const orderNoById = {};
  const dayCounters = {};
  for (const o of orderDefs) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + o.createdOffset);
    const compact = compactDate(d);
    dayCounters[compact] = (dayCounters[compact] || 0) + 1;
    const orderNo = `SO-${compact}-${String(dayCounters[compact]).padStart(3, '0')}`;
    const info = insertOrder.run(
      orderNo, o.customer, o.product_name, o.drawing_no, o.qty, o.unit_price, o.qty * o.unit_price,
      day(o.dueOffset), o.priority, o.status, o.notes, o.createdAt
    );
    const orderId = Number(info.lastInsertRowid);
    orderIds[o.key] = orderId;
    orderNoById[orderId] = orderNo;
    procMap[orderId] = {};
    ROUTES[o.route].forEach((p, idx) => {
      const pinfo = insertProcess.run(orderId, idx + 1, p.name, p.machine_type, p.minutes_per_piece, p.setup_minutes, p.machine_type === '质检' ? 1 : 0);
      procMap[orderId][idx + 1] = { id: Number(pinfo.lastInsertRowid), ...p, seq: idx + 1 };
    });
  }

  const insertLog = db.prepare('INSERT INTO activity_logs (order_id, type, title, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  // 每个订单的创建日志
  for (const o of orderDefs) {
    const id = orderIds[o.key];
    insertLog.run(id, 'order', '订单创建', `客户 ${o.customer} · ${o.product_name} × ${o.qty} 件 · 交期 ${day(o.dueOffset)}`, '陈建国', o.createdAt);
  }

  const insertSchedule = db.prepare(`
    INSERT INTO schedules (order_id, process_id, machine_id, employee_id, seq, planned_qty, planned_start, planned_end,
      status, actual_qty, good_qty, defect_qty, actual_start, actual_end, note, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertReport = db.prepare(`
    INSERT INTO work_reports (schedule_id, order_id, process_id, employee_id, machine_id, qty, good_qty, defect_qty, defect_reason, note, work_minutes, reported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertShipment = db.prepare(`
    INSERT INTO shipments (shipment_no, order_id, qty, logistics_company, tracking_no, receiver, phone, address, notes, shipped_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  function addSchedule(orderKey, seq, machineCode, empNo, start, end, status, actual, good, defect, actualStart, actualEnd, createdBy = '智能排产引擎') {
    const orderId = orderIds[orderKey];
    const proc = procMap[orderId][seq];
    const order = orderDefs.find(x => x.key === orderKey);
    const info = insertSchedule.run(
      orderId, proc.id, M[machineCode], E[empNo], seq, order.qty, start, end, status,
      actual, good, defect, actualStart, actualEnd, '', createdBy, order.createdAt, createdBy === '系统演示数据' ? nowIso : start
    );
    return Number(info.lastInsertRowid);
  }

  function addReport(scheduleId, orderKey, seq, empNo, machineCode, qty, good, defect, reason, note, minutes, reportedAt) {
    const orderId = orderIds[orderKey];
    return insertReport.run(scheduleId, orderId, procMap[orderId][seq].id, E[empNo], M[machineCode], qty, good, defect, reason, note, minutes, reportedAt);
  }

  // ---------- 订单 1：生产中（M01 张伟，精铣进行中）----------
  {
    const o = orderDefs.find(x => x.key === 'o1');
    const proc2 = procMap[orderIds.o1][2];
    const d2 = calcDurationMinutes(proc2, o.qty, 0.9); // 570 分钟
    const d3 = calcDurationMinutes(procMap[orderIds.o1][3], o.qty, 0.9);
    const d4 = calcDurationMinutes(procMap[orderIds.o1][4], o.qty, 0.9);

    const s1 = addSchedule('o1', 1, 'M01', 'CNC1001', dt(-1, 8, 0), dt(-1, 14, 0), '已完成', 120, 118, 2, dt(-1, 8, 0), dt(-1, 14, 0), '系统演示数据');
    addReport(s1, 'o1', 1, 'CNC1001', 'M01', 120, 118, 2, '尺寸超差', '2 件外圆尺寸偏大，已隔离返修', 360, dt(-1, 14, 5));
    insertLog.run(orderIds.o1, 'complete', '粗铣完成', '合格 118 件，不良 2 件（尺寸超差）', '张伟', dt(-1, 14, 5));

    // 精铣：今日进行中，计划 08:00 开始，实际已报工 55 件
    const startActual = fmtDateTime(new Date(now.getTime() - 110 * 60000));
    const reportAt = fmtDateTime(new Date(now.getTime() - 12 * 60000));
    const s2 = addSchedule('o1', 2, 'M01', 'CNC1001', dt(0, 8, 0), endAt(0, 8, 0, d2), '进行中', 55, 54, 1, startActual, null, '系统演示数据');
    addReport(s2, 'o1', 2, 'CNC1001', 'M01', 55, 54, 1, '表面振纹', '已降低进给速度并更换刀片，继续加工', 98, reportAt);
    insertLog.run(orderIds.o1, 'start', '开始精铣', 'M01 张伟开始加工第 2/4 道工序', '张伟', startActual);
    insertLog.run(orderIds.o1, 'report', '工序报工 · 精铣', '合格 +54 件，不良 +1 件（表面振纹）', '张伟', reportAt);

    addSchedule('o1', 3, 'M05', 'CNC1003', dt(1, 8, 0), endAt(1, 8, 0, d3), '待开始', 0, 0, 0, null, null);
    addSchedule('o1', 4, 'M08', 'CNC1004', dt(1, 14, 30), endAt(1, 14, 30, d4), '待开始', 0, 0, 0, null, null);
    db.prepare("UPDATE orders SET status = '生产中' WHERE id = ?").run(orderIds.o1);
    insertLog.run(orderIds.o1, 'schedule', '智能排产完成', '共 4 道工序，计划 ' + dt(0, 8, 0).slice(0, 16) + ' 开工，预计 ' + endAt(1, 14, 30, d4).slice(0, 16) + ' 完工', '陈建国', dt(-5, 16, 10));
  }

  // ---------- 订单 2：生产中（M03 李强，精车进行中）----------
  {
    const o = orderDefs.find(x => x.key === 'o2');
    const d2 = calcDurationMinutes(procMap[orderIds.o2][2], o.qty, 0.9);
    const d3 = calcDurationMinutes(procMap[orderIds.o2][3], o.qty, 0.9);
    const d4 = calcDurationMinutes(procMap[orderIds.o2][4], o.qty, 0.9);

    const s1 = addSchedule('o2', 1, 'M03', 'CNC1002', dt(-1, 8, 0), dt(-1, 14, 15), '已完成', 200, 199, 1, dt(-1, 8, 0), dt(-1, 14, 15), '系统演示数据');
    addReport(s1, 'o2', 1, 'CNC1002', 'M03', 200, 199, 1, '尺寸超差', '首件调试尺寸偏差 0.02mm，已补偿刀补', 370, dt(-1, 14, 20));
    insertLog.run(orderIds.o2, 'complete', '粗车完成', '合格 199 件，不良 1 件（尺寸超差）', '李强', dt(-1, 14, 20));

    const startActual = fmtDateTime(new Date(now.getTime() - 78 * 60000));
    const reportAt = fmtDateTime(new Date(now.getTime() - 6 * 60000));
    const s2 = addSchedule('o2', 2, 'M03', 'CNC1002', dt(0, 8, 0), endAt(0, 8, 0, d2), '进行中', 70, 70, 0, startActual, null, '系统演示数据');
    addReport(s2, 'o2', 2, 'CNC1002', 'M03', 70, 70, 0, '', '', 70, reportAt);
    insertLog.run(orderIds.o2, 'start', '开始精车', 'M03 李强开始加工第 2/4 道工序', '李强', startActual);
    insertLog.run(orderIds.o2, 'report', '工序报工 · 精车', '合格 +70 件', '李强', reportAt);

    addSchedule('o2', 3, 'M06', 'CNC1004', dt(1, 8, 0), endAt(1, 8, 0, d3), '待开始', 0, 0, 0, null, null);
    addSchedule('o2', 4, 'M08', 'CNC1004', dt(2, 8, 0), endAt(2, 8, 0, d4), '待开始', 0, 0, 0, null, null);
    db.prepare("UPDATE orders SET status = '生产中' WHERE id = ?").run(orderIds.o2);
    insertLog.run(orderIds.o2, 'schedule', '智能排产完成', '共 4 道工序，计划 ' + dt(0, 8, 0).slice(0, 16) + ' 开工，预计 ' + endAt(2, 8, 0, d4).slice(0, 16) + ' 完工', '陈建国', dt(-4, 15, 30));
  }

  // ---------- 订单 8：待发货（全部工序已完成）----------
  {
    const s1 = addSchedule('o8', 1, 'M01', 'CNC1001', dt(-2, 8, 0), dt(-2, 12, 15), '已完成', 100, 99, 1, dt(-2, 8, 0), dt(-2, 12, 15), '系统演示数据');
    addReport(s1, 'o8', 1, 'CNC1001', 'M01', 100, 99, 1, '表面振纹', '1 件轻微振纹，转返修后合格入库', 235, dt(-2, 12, 20));
    const s2 = addSchedule('o8', 2, 'M08', 'CNC1004', dt(-1, 9, 0), dt(-1, 10, 45), '已完成', 100, 100, 0, dt(-1, 9, 0), dt(-1, 10, 45), '系统演示数据');
    addReport(s2, 'o8', 2, 'CNC1004', 'M08', 100, 100, 0, '', '全尺寸检验合格', 105, dt(-1, 10, 50));
    db.prepare("UPDATE orders SET completed_at = ?, status = '待发货' WHERE id = ?").run(dt(-1, 15, 20), orderIds.o8);
    insertLog.run(orderIds.o8, 'complete', '全部工序完工', '2 道工序全部完成，100 件成品已入库，进入待发货', '系统', dt(-1, 15, 20));
    insertLog.run(orderIds.o8, 'quality', '成品检验合格', '抽检 12 件，关键尺寸全部合格', '赵磊', dt(-1, 15, 0));
  }

  // ---------- 订单 9：已发货 ----------
  {
    const s1 = addSchedule('o9', 1, 'M01', 'CNC1001', dt(-7, 8, 0), dt(-7, 11, 30), '已完成', 60, 60, 0, dt(-7, 8, 0), dt(-7, 11, 30), '系统演示数据');
    addReport(s1, 'o9', 1, 'CNC1001', 'M01', 60, 60, 0, '', '', 200, dt(-7, 11, 35));
    const s2 = addSchedule('o9', 2, 'M01', 'CNC1001', dt(-6, 8, 0), dt(-6, 13, 0), '已完成', 60, 60, 0, dt(-6, 8, 0), dt(-6, 13, 0), '系统演示数据');
    addReport(s2, 'o9', 2, 'CNC1001', 'M01', 60, 60, 0, '', '', 290, dt(-6, 13, 5));
    const s3 = addSchedule('o9', 3, 'M05', 'CNC1003', dt(-5, 8, 0), dt(-5, 10, 0), '已完成', 60, 60, 0, dt(-5, 8, 0), dt(-5, 10, 0), '系统演示数据');
    addReport(s3, 'o9', 3, 'CNC1003', 'M05', 60, 60, 0, '', '', 115, dt(-5, 10, 5));
    const s4 = addSchedule('o9', 4, 'M08', 'CNC1004', dt(-4, 9, 0), dt(-4, 10, 30), '已完成', 60, 60, 0, dt(-4, 9, 0), dt(-4, 10, 30), '系统演示数据');
    addReport(s4, 'o9', 4, 'CNC1004', 'M08', 60, 60, 0, '', '全检合格', 85, dt(-4, 10, 35));
    db.prepare("UPDATE orders SET completed_at = ?, shipped_at = ?, status = '已发货' WHERE id = ?").run(dt(-3, 16, 0), dt(-2, 10, 30), orderIds.o9);
    insertLog.run(orderIds.o9, 'complete', '全部工序完工', '4 道工序全部完成，60 件成品已入库', '系统', dt(-3, 16, 0));
    const shipmentNo = `SH-${compactDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2))}-001`;
    insertShipment.run(shipmentNo, orderIds.o9, 60, '德邦物流', 'DBK' + compactDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 2)) + '009', '刘工', '13800006621', '江苏省苏州市工业园区星湖街 88 号', '木箱包装，防潮标识已贴', dt(-2, 10, 30), '陈建国');
    insertLog.run(orderIds.o9, 'shipment', '订单发货出库', `发货单 ${shipmentNo} · 60 件 · 德邦物流`, '陈建国', dt(-2, 10, 30));
  }

  // ---------- 已排产订单 3、4：调用排产引擎生成真实排程 ----------
  autoSchedule(db, { orderIds: [orderIds.o3, orderIds.o4], now, actor: '陈建国' });
  // 把订单 9 保持为已发货（autoSchedule 未包含它）
  db.prepare("UPDATE orders SET status = '已发货', completed_at = ?, shipped_at = ? WHERE id = ?").run(dt(-3, 16, 0), dt(-2, 10, 30), orderIds.o9);
  // 订单 8 保持待发货
  db.prepare("UPDATE orders SET status = '待发货', completed_at = ? WHERE id = ?").run(dt(-1, 15, 20), orderIds.o8);

  // ---------- 异常记录 ----------
  const insertIncident = db.prepare(`
    INSERT INTO incidents (incident_no, type, severity, order_id, machine_id, schedule_id, reported_by_type, reported_by_name, description, status, resolution, created_at, resolved_at, resolved_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertIncident.run('EX-' + compactDate(now) + '-001', '设备故障', '高', null, M.M04, null, 'admin', '陈晨', 'M04 主轴运转有轻微异响，已停机转入保养检修，更换主轴轴承。', '处理中', '', dt(-1, 16, 40), null, null);
  insertIncident.run('EX-' + compactDate(now) + '-002', '质量异常', '中', orderIds.o1, M.M01, null, 'employee', '张伟', '精铣工序发现 1 件端面振纹，已隔离并降低进给速度、更换刀片。', '待处理', '', fmtDateTime(new Date(now.getTime() - 8 * 60000)), null, null);
  insertIncident.run('EX-' + compactDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)) + '-001', '物料问题', '中', orderIds.o9, null, null, 'admin', '李敏', '来料毛坯外圆余量偏大，导致粗车节拍增加。', '已解决', '已切换供应商批次并增加来料抽检。', dt(-6, 10, 15), dt(-5, 9, 30), '李敏');

  // ---------- 系统日志 ----------
  insertLog.run(null, 'system', '系统初始化完成', '演示数据已生成，智能排产引擎就绪', '系统', nowIso);
  insertLog.run(null, 'machine', '设备状态更新', 'M04 转入保养检修，预计 2 天内恢复', '陈晨', dt(-1, 16, 40));

  // 保存初始数据，便于排查
  return { orderIds };
}

// 旧数据库无损迁移：设备类型调整（移除 CNC加工中心 / 线切割，启用新设备类型）
function migrateLegacyMachineTypes(db) {
  const legacyMap = { 'CNC加工中心': '立式加工中心', '线切割': '铝材下料锯床' };
  try {
    for (const [oldType, newType] of Object.entries(legacyMap)) {
      db.prepare('UPDATE machines SET type = ? WHERE type = ?').run(newType, oldType);
      db.prepare('UPDATE order_processes SET machine_type = ? WHERE machine_type = ?').run(newType, oldType);
    }
    const emps = db.prepare('SELECT id, skills FROM employees').all();
    const updateSkills = db.prepare('UPDATE employees SET skills = ? WHERE id = ?');
    for (const emp of emps) {
      let skills = [];
      try { const v = JSON.parse(emp.skills || '[]'); skills = Array.isArray(v) ? v : []; } catch (e) { skills = []; }
      const mapped = [...new Set(skills.map(s => legacyMap[s] || s))];
      if (JSON.stringify(mapped) !== JSON.stringify(skills)) updateSkills.run(JSON.stringify(mapped), emp.id);
    }
  } catch (e) { /* 迁移失败不阻塞启动，旧数据仍可手工调整 */ }
}

// 旧数据库无损迁移：允许同一道工序拆分为多台同型号设备并行加工（移除 schedules 的唯一约束）
function migrateMultiLotSchedules(db) {
  try {
    const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'schedules'").get();
    if (!row || !/UNIQUE\s*\(\s*order_id\s*,\s*process_id\s*\)/i.test(String(row.sql || ''))) return;
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      db.exec('ALTER TABLE schedules RENAME TO schedules_legacy_unique');
      db.exec(`
        CREATE TABLE schedules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id INTEGER NOT NULL,
          process_id INTEGER NOT NULL,
          machine_id INTEGER,
          employee_id INTEGER,
          seq INTEGER NOT NULL DEFAULT 1,
          planned_qty INTEGER NOT NULL DEFAULT 0,
          planned_start TEXT NOT NULL,
          planned_end TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT '待开始',
          actual_qty INTEGER NOT NULL DEFAULT 0,
          good_qty INTEGER NOT NULL DEFAULT 0,
          defect_qty INTEGER NOT NULL DEFAULT 0,
          actual_start TEXT,
          actual_end TEXT,
          note TEXT DEFAULT '',
          created_by TEXT DEFAULT '智能排产引擎',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      db.exec(`INSERT INTO schedules (id, order_id, process_id, machine_id, employee_id, seq, planned_qty, planned_start, planned_end,
        status, actual_qty, good_qty, defect_qty, actual_start, actual_end, note, created_by, created_at, updated_at)
        SELECT id, order_id, process_id, machine_id, employee_id, seq, planned_qty, planned_start, planned_end,
        status, actual_qty, good_qty, defect_qty, actual_start, actual_end, note, created_by, created_at, updated_at
        FROM schedules_legacy_unique`);
      db.exec('DROP TABLE schedules_legacy_unique');
      db.exec('CREATE INDEX IF NOT EXISTS idx_schedules_order_process ON schedules(order_id, process_id)');
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (err) { /* ignore */ }
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  } catch (e) {
    // 迁移失败不阻塞启动，但保留原表；后续写入时会明确报错，避免静默丢失数据
    console.error('[db] 排程表迁移失败：' + e.message);
  }
}

function initDatabase(options = {}) {
  const dbFile = options.file || DB_FILE;
  const isMemory = dbFile === ':memory:';
  if (!isMemory) {
    const dir = path.dirname(dbFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  if (!isMemory && options.reset && fs.existsSync(dbFile)) {
    for (const f of [dbFile, dbFile + '-wal', dbFile + '-shm']) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }
  const db = new DatabaseSync(dbFile);
  createSchema(db);
  // 旧数据库无损迁移：允许同一工序多机并行批次（移除唯一约束，保留全部历史排程）
  migrateMultiLotSchedules(db);
  // 旧数据库无损迁移：设备类型调整（已有订单/排程/员工数据保留）
  migrateLegacyMachineTypes(db);
  // 旧数据库无损迁移：补充员工入职时间与照片字段（已有数据保留，入职时间用创建日期回填）
  const employeeCols = db.prepare('PRAGMA table_info(employees)').all().map(c => c.name);
  if (!employeeCols.includes('hire_date')) db.exec("ALTER TABLE employees ADD COLUMN hire_date TEXT DEFAULT ''");
  if (!employeeCols.includes('photo_data')) db.exec("ALTER TABLE employees ADD COLUMN photo_data TEXT DEFAULT ''");
  db.exec("UPDATE employees SET hire_date = substr(created_at, 1, 10) WHERE (hire_date IS NULL OR hire_date = '') AND created_at IS NOT NULL");
  const hasAdmin = db.prepare('SELECT COUNT(*) AS c FROM admins').get().c > 0;
  if (!hasAdmin) {
    seedDatabase(db);
  } else {
    // 品牌升级迁移：旧版默认系统名称自动改为「泽云工作台」，保留用户自定义名称
    const sys = db.prepare("SELECT value FROM settings WHERE key = 'system_name'").get();
    if (!sys || !String(sys.value || '').trim() || String(sys.value).trim() === 'AXIS 智造云') {
      db.prepare("INSERT INTO settings (key, value) VALUES ('system_name', '泽云工作台') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
    }
  }
  return db;
}

module.exports = { initDatabase, hashPassword, verifyPassword, DB_FILE };