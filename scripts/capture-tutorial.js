'use strict';
/**
 * 生成「系统设置 → 操作说明 → 图文操作教学」的真实界面截图（需要本机安装 Microsoft Edge / Chrome）。
 * 用法：先启动一个测试服务（建议使用全新测试数据目录），再执行：
 *   node scripts/capture-tutorial.js --base http://127.0.0.1:3006 --out public/tutorial
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

function arg(name, fallback = '') {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const BASE = arg('base', 'http://127.0.0.1:3006').replace(/\/$/, '');
const OUT = path.resolve(arg('out', path.join(__dirname, '..', 'public', 'tutorial')));
const EDGE = arg('edge', [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find(p => fs.existsSync(p)) || '');
if (!EDGE) { console.error('未找到 Edge / Chrome，可通过 --edge 指定浏览器路径'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, p, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const c = new CDP(ws);
    ws.onmessage = ev => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (msg.id && c.pending.has(msg.id)) {
        const { resolve, reject } = c.pending.get(msg.id); c.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error))); else resolve(msg.result);
      } else if (msg.method) c.events.push(msg.method);
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('CDP timeout: ' + method)); } }, 20000);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'eval failed');
    return r.result?.value;
  }
}

async function main() {
  // 1) 准备账号：创建/登录新的超级管理员，获取员工凭证
  let adminLogin = await api('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123' } });
  let adminToken = adminLogin.data.token;
  let superToken = '';
  let superPw = 'Boss@123';
  if (adminToken) {
    const created = await api('POST', '/api/admins', { token: adminToken, body: { name: '企业超级管理员', username: 'boss', role: '超级管理员', password: superPw } });
    const login = await api('POST', '/api/auth/login', { body: { username: 'boss', password: superPw } });
    if (login.status === 200) superToken = login.data.token;
    if (!superToken) console.log('创建新超级管理员结果：', created.status, JSON.stringify(created.data));
  }
  if (!superToken) {
    const login = await api('POST', '/api/auth/login', { body: { username: 'boss', password: superPw } });
    if (login.status !== 200) throw new Error('无法登录新超级管理员 boss，请使用全新测试数据目录启动服务后重试');
    superToken = login.data.token;
  }
  const employees = await api('GET', '/api/employees', { token: superToken });
  const emp = (employees.data.employees || []).find(e => e.emp_no === 'CNC1001') || employees.data.employees?.[0];
  if (!emp) throw new Error('没有可用于截图的员工数据，请使用全新测试数据目录');
  const empLogin = await api('POST', '/api/auth/scan-login', { body: { token: emp.qr_token } });
  const empToken = empLogin.data.token;
  if (!empToken) throw new Error('员工扫码登录失败');

  // 2) 启动无头浏览器
  const port = 9300 + Math.floor(Math.random() * 300);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'zeyun-tutorial-'));
  const proc = spawn(EDGE, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  let cdp;
  try {
    let target;
    for (let i = 0; i < 60; i++) {
      await sleep(250);
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
        if (target) break;
      } catch (e) { /* wait */ }
    }
    if (!target) throw new Error('无头浏览器启动失败');
    cdp = await CDP.connect(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

    const waitFor = async (expr, timeout = 9000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { if (await cdp.eval(expr)) return true; } catch (e) { /* retry */ }
        await sleep(160);
      }
      return false;
    };
    const goto = async url => { await cdp.send('Page.navigate', { url }); await sleep(450); await waitFor('document.readyState === "complete"', 8000); await sleep(900); };
    const shot = async name => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 84, fromSurface: true, captureBeyondViewport: false });
      const file = path.join(OUT, name);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      console.log('  saved', name, (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
    };
    const setToken = async token => {
      await cdp.eval(`localStorage.setItem('cnc_token', ${JSON.stringify(token)});`);
      await goto(BASE + '/');
    };
    const goPage = async (page, titleText, wait = 900) => {
      await cdp.eval(`App.go(${JSON.stringify(page)}); true`);
      await waitFor(`(() => { const h = document.querySelector('#page-content h2'); return h && h.textContent.includes(${JSON.stringify(titleText)}); })()`, 9000);
      await sleep(wait);
    };

    // 3) 登录页（正式账号 / 演示账号）
    await goto(BASE + '/#/login');
    await cdp.eval(`localStorage.removeItem('cnc_token'); location.hash = '#/login'; location.reload(); true`);
    await sleep(1600);
    await waitFor('!!document.querySelector(".login-tabs")', 8000);
    await sleep(500);
    await shot('01-login-account.jpg');
    await cdp.eval(`App.switchLoginTab('demo'); true`);
    await sleep(500);
    await shot('02-login-demo.jpg');

    // 4) 管理员端各页面
    await setToken(superToken);
    await waitFor('!!document.querySelector("#admin-app:not(.hidden)")', 9000);
    await sleep(500);

    await goPage('settings', '管理员与设置');
    await cdp.eval(`(() => { const el = document.querySelector('.admin-handover-tip'); if (el) el.scrollIntoView({ block: 'start' }); return true; })()`);
    await sleep(500);
    await shot('03-admin-settings.jpg');
    await cdp.eval('window.scrollTo(0, 0); true');

    await goPage('machines', '设备管理');
    await shot('04-machines.jpg');

    await goPage('employees', '员工与工牌');
    await shot('05-employees.jpg');

    await goPage('orders', '订单管理');
    await cdp.eval(`App.openOrderModal(); true`);
    await sleep(700);
    await shot('06-orders.jpg');

    await goPage('schedule', '智能排产', 1300);
    await shot('07-schedule.jpg');
    await cdp.eval(`App.openManualSchedule(); true`);
    await waitFor(`!!document.querySelector('#manual-sched-form') && document.querySelector('#ms-process')?.options.length > 0`, 9000);
    await sleep(700);
    await shot('07b-manual-schedule.jpg');
    await cdp.eval(`App.closeAllOverlays(); true`);
    await sleep(250);

    await goPage('shipping', '发货管理');
    await shot('09-shipping.jpg');

    await goPage('dashboard', '数据驾驶舱', 1200);
    await shot('10-dashboard.jpg');

    await goPage('system', '系统设置', 1000);
    await shot('11-settings.jpg');

    // 5) 员工工作台
    await cdp.eval(`localStorage.removeItem('cnc_token'); true`);
    await setToken(empToken);
    await waitFor('!!document.querySelector("#employee-app:not(.hidden) .emp-hero")', 9000);
    await sleep(700);
    await shot('08-employee.jpg');

    console.log('图文教学截图生成完成：' + OUT);
  } finally {
    try { if (cdp) cdp.ws.close(); } catch (e) { /* ignore */ }
    try { proc.kill(); } catch (e) { /* ignore */ }
    await sleep(500);
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}
main().catch(err => { console.error(err); process.exit(1); });