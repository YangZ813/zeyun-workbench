'use strict';
/**
 * AXIS 智造云 · 端到端接口冒烟测试
 * 用法：先启动 node server.js，再执行 node scripts/smoke-test.js
 * 说明：脚本会创建并流转一张「联调测试」订单、测试设备/员工/管理员，请在演示环境或测试库上运行；
 *       运行结束可执行 node scripts/reset-data.js && 重启服务 恢复演示数据。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let pass = 0, fail = 0;
const failures = [];
function check(cond, label, extra = '') {
  if (cond) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${label}`); }
  else { fail++; failures.push(label + (extra ? ' — ' + extra : '')); console.log(`  \x1b[31m✗ ${label}${extra ? ' — ' + extra : ''}\x1b[0m`); }
}
function section(t) { console.log(`\n\x1b[36m▶ ${t}\x1b[0m`); }
async function req(method, path, { token, body, raw = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  let data;
  if (raw) data = await res.text();
  else if (ct.includes('json')) data = await res.json().catch(() => ({}));
  else data = await res.text();
  return { status: res.status, data, ct };
}
function dateAfter(days) {
  const d = new Date(); d.setDate(d.getDate() + days);
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

(async () => {
  console.log(`\n泽云工作台 · 冒烟测试 @ ${BASE}`);

  /* ---------- 0. 静态资源 ---------- */
  section('静态页面与脚本');
  for (const p of ['/', '/styles.css', '/vendor/qrcode.js', '/vendor/jsQR.js', '/js/core.js', '/js/admin-ops.js', '/js/admin-resources.js', '/js/employee.js', '/js/main.js']) {
    const r = await req('GET', p, { raw: true });
    const okType = p === '/' ? /text\/html/.test(r.ct) : p.endsWith('.css') ? /text\/css/.test(r.ct) : /javascript/.test(r.ct);
    check(r.status === 200 && okType && !(p.endsWith('.js') && r.data.trim().startsWith('<!DOCTYPE')), `GET ${p} → 200 (${r.ct.split(';')[0]})`);
  }

  /* ---------- 1. 公共接口与管理员登录 ---------- */
  section('公共接口与登录');
  const meta = await req('GET', '/api/meta');
  check(meta.status === 200 && meta.data.company_name && meta.data.lan_url, 'GET /api/meta 返回企业信息与局域网地址');
  check(meta.data.system_name === '泽云工作台', 'GET /api/meta 返回系统名称「泽云工作台」');
  check(meta.data.login_url && /\/#\/login$/.test(meta.data.login_url) && meta.data.app === 'axis-cnc-mes', 'GET /api/meta 返回手机扫码直达登录页地址（/#/login）');
  check(meta.data.edition === 'demo-isolated' && meta.data.demo_available === true, 'GET /api/meta 带本版独立标识 edition=demo-isolated，方便与第一版区分并自动换端口');
  const login = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123' } });
  check(login.status === 200 && login.data.user?.type === 'admin' && login.data.token, '管理员 admin 登录成功');
  const token = login.data.token;
  const badLogin = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong-pass' } });
  check(badLogin.status === 401, '错误密码登录返回 401');
  const me = await req('GET', '/api/auth/me', { token });
  check(me.status === 200 && me.data.user?.username === 'admin', 'GET /api/auth/me 返回当前管理员');
  const noAuth = await req('GET', '/api/dashboard');
  check(noAuth.status === 401, '未携带凭证访问后台接口返回 401');

  /* ---------- 2. 管理员各页面数据接口 ---------- */
  section('管理员主要数据接口');
  const dash = await req('GET', '/api/dashboard', { token });
  check(dash.status === 200 && dash.data.kpis && Array.isArray(dash.data.forecast?.days) && dash.data.forecast.days.length === 7, 'GET /api/dashboard 返回 KPI 与 7 天产能预测');
  check(Array.isArray(dash.data.alerts) && Array.isArray(dash.data.events) && dash.data.machine_util?.length > 0, 'dashboard 含风险预警 / 动态事件 / 设备负荷');
  const orders = await req('GET', '/api/orders', { token });
  check(orders.status === 200 && orders.data.orders.length >= 9, `GET /api/orders 返回 ${orders.data.orders?.length || 0} 张订单`);
  const board = await req('GET', '/api/schedule/board?days=10', { token });
  check(board.status === 200 && board.data.machines?.length === 13 && board.data.days?.length === 10 && board.data.stats, 'GET /api/schedule/board 返回设备/日期/甘特排程/统计');
  check(Array.isArray(board.data.pending_orders) && board.data.pending_orders.length >= 1, `排产看板待排订单 ${board.data.pending_orders?.length} 张`);
  const machines = await req('GET', '/api/machines', { token });
  check(machines.status === 200 && machines.data.machines.length === 13 && machines.data.summary?.total === 13, 'GET /api/machines 返回 13 台设备列表与汇总');
  const employees = await req('GET', '/api/employees', { token });
  check(employees.status === 200 && employees.data.employees.length >= 6 && employees.data.employees.every(e => e.username && e.qr_token && Array.isArray(e.machine_names)), 'GET /api/employees 返回员工、账号、二维码凭证与授权机台');
  check(employees.data.employees.every(e => !('password_hash' in e)), 'GET /api/employees 不向前端泄露密码哈希');
  check(employees.data.employees.every(e => /^\d{4}-\d{2}-\d{2}$/.test(e.hire_date || '') && String(e.photo_data || '').startsWith('data:image/')), 'GET /api/employees 返回员工入职时间与离线照片（默认演示员工已带照片）');
  const quality = await req('GET', '/api/quality', { token });
  check(quality.status === 200 && quality.data.summary && Array.isArray(quality.data.reasons) && Array.isArray(quality.data.incidents), 'GET /api/quality 返回质量汇总/不良原因/异常');
  const shipData = await req('GET', '/api/shipments', { token });
  check(shipData.status === 200 && Array.isArray(shipData.data.pending_orders) && Array.isArray(shipData.data.shipments) && shipData.data.defaults, 'GET /api/shipments 返回待发货/发货记录/默认收货信息');
  const settings = await req('GET', '/api/settings', { token });
  check(settings.status === 200 && settings.data.settings && settings.data.admins?.length >= 2 && settings.data.meta?.lan_url, 'GET /api/settings 返回设置/管理员/操作日志');
  check(settings.data.meta?.login_url && /\/#\/login$/.test(settings.data.meta.login_url), 'GET /api/settings 返回手机登录二维码地址');
  const settingsPut = await req('PUT', '/api/settings', { token, body: {
    company_name: settings.data.settings.company_name, system_name: settings.data.settings.system_name,
    work_start_hour: Number(settings.data.settings.work_start_hour || 8),
    work_efficiency_pct: Math.round(Number(settings.data.settings.work_efficiency || 0.9) * 100),
    default_due_days: Number(settings.data.settings.default_due_days || 7),
    default_receiver: settings.data.settings.default_receiver || '', default_address: settings.data.settings.default_address || '',
  } });
  check(settingsPut.status === 200 && settingsPut.data.ok, 'PUT /api/settings 保存排产参数');

  /* ---------- 3. 订单创建 → 排产 → 修改重排 ---------- */
  section('订单与智能排产');
  const orderPayload = {
    customer: '联调测试客户', product_name: '联调测试精密件', drawing_no: 'TEST-001', qty: 12, unit_price: 88,
    due_date: dateAfter(6), priority: '中', notes: '冒烟测试订单，验证后请重置演示数据',
    processes: [
      { name: 'CNC加工', machine_type: '立式加工中心', minutes_per_piece: 2, setup_minutes: 20 },
      { name: '成品检验', machine_type: '质检', minutes_per_piece: 0.8, setup_minutes: 5 },
    ],
  };
  const created = await req('POST', '/api/orders', { token, body: orderPayload });
  check(created.status === 200 && created.data.order?.id && created.data.order.status === '待排产' && created.data.order.processes.length === 2, 'POST /api/orders 创建测试订单（2 道工序，待排产）');
  const testOrderId = created.data.order.id, testOrderNo = created.data.order.order_no;

  const autoOne = await req('POST', '/api/schedule/auto', { token, body: { orderId: testOrderId } });
  const autoRes = autoOne.data.result;
  check(autoOne.status === 200 && autoRes?.orders?.length === 1 && autoRes.orders[0].order_id === testOrderId, `智能排产生成 1 张订单排程（${autoRes?.orders?.[0]?.steps?.length || 0} 个批次）`);
  const autoSteps = autoRes.orders[0].steps || [];
  const firstSteps = autoSteps.filter(s => s.seq === 1), secondSteps = autoSteps.filter(s => s.seq === 2);
  const toMs = v => new Date(String(v).replace(' ', 'T')).getTime();
  const fpReady = Math.min(...firstSteps.map(s => toMs(s.first_piece_end || s.end)));
  check(firstSteps.length >= 1 && secondSteps.length >= 1 && firstSteps.reduce((sum, s) => sum + s.lot_qty, 0) === 12 && secondSteps.every(s => toMs(s.start) >= fpReady - 60000), '排程同型号多机并行且后道工序以上道首件完工时间即可开工流转');
  check(firstSteps.every(s => toMs(s.first_piece_end) <= toMs(s.end)), '每个并行批次均计算首件完工时间（早于或等于整批结束时间）');
  let detail = (await req('GET', `/api/orders/${testOrderId}`, { token })).data.order;
  check(detail.status === '已排产' && detail.schedules.length >= 2 && detail.schedules.every(s => s.machine_id && s.employee_id), '排产后订单状态为「已排产」，并行批次均已分配设备与员工');
  const proc1Scheds = detail.schedules.filter(s => s.seq === 1);
  check(proc1Scheds.length === firstSteps.length && proc1Scheds.reduce((sum, s) => sum + s.planned_qty, 0) === 12, '同一工序拆分为多个并行批次，计划数量合计等于订单数量');
  const sheet1 = detail.schedules.find(s => s.seq === 1);
  check(!!sheet1.employee_name && !!sheet1.machine_code && !!sheet1.process_name, `排程包含操作工(${sheet1.employee_name})、机台(${sheet1.machine_code})、工序(${sheet1.process_name})`);

  const putOrder = await req('PUT', `/api/orders/${testOrderId}`, { token, body: { ...orderPayload, qty: 10, notes: '修改数量后待重排' } });
  check(putOrder.status === 200 && putOrder.data.order.status === '待排产' && putOrder.data.order.schedules.length === 0, 'PUT 修改订单后回到「待排产」并清空旧排程');
  const resched = await req('POST', `/api/orders/${testOrderId}/reschedule`, { token, body: {} });
  check(resched.status === 200 && resched.data.ok && resched.data.result.orders.length === 1, 'POST /api/orders/:id/reschedule 单订单重新排产成功');
  detail = (await req('GET', `/api/orders/${testOrderId}`, { token })).data.order;
  const proc1After = detail.schedules.filter(s => s.seq === 1);
  check(detail.status === '已排产' && proc1After.length >= 2 && proc1After.reduce((sum, s) => sum + s.planned_qty, 0) === 10, '重排后订单恢复「已排产」，同型号多机并行分担同一工序数量');

  /* ---------- 3.2 确定性验证：同型号多机并行 + 首件完工即流转 ---------- */
  section('排产规则：同型号多机并行与首件完工即流转');
  const mA = await req('POST', '/api/machines', { token, body: { code: 'AUTO-T1', name: '并行验证机1', type: '龙门精雕', capacity_hours: 8, status: '待机' } });
  const mB = await req('POST', '/api/machines', { token, body: { code: 'AUTO-T2', name: '并行验证机2', type: '龙门精雕', capacity_hours: 8, status: '待机' } });
  const mC = await req('POST', '/api/machines', { token, body: { code: 'AUTO-T3', name: '流转验证机', type: 'FSW搅拌摩擦焊', capacity_hours: 8, status: '待机' } });
  check(mA.status === 200 && mB.status === 200 && mC.status === 200, '创建 3 台独立验证设备（2 台同型号并行 + 1 台下道工序设备）');
  const empFlow = await req('POST', '/api/employees', { token, body: { name: '并行流转验证员', position: '操作工', shift: '白班', machine_ids: [mA.data.id, mB.data.id, mC.data.id], hire_date: '2026-01-01' } });
  check(empFlow.status === 200 && empFlow.data.employee?.id, '创建授权三台验证设备的员工');
  const flowOrderRes = await req('POST', '/api/orders', { token, body: {
    customer: '并行流转验证客户', product_name: '并行流转验证件', qty: 50, unit_price: 10, due_date: dateAfter(10), priority: '高',
    processes: [
      { name: '龙门精雕', machine_type: '龙门精雕', minutes_per_piece: 1, setup_minutes: 10 },
      { name: '搅拌摩擦焊', machine_type: 'FSW搅拌摩擦焊', minutes_per_piece: 1, setup_minutes: 10 },
    ],
  } });
  const flowOrderId = flowOrderRes.data.order.id;
  const flowAuto = await req('POST', '/api/schedule/auto', { token, body: { orderId: flowOrderId } });
  const flowRes = flowAuto.data.result?.orders?.[0];
  const flowS1 = (flowRes?.steps || []).filter(s => s.seq === 1), flowS2 = (flowRes?.steps || []).filter(s => s.seq === 2);
  check(flowAuto.status === 200 && flowS1.length >= 2 && flowS1.slice(0, 2).every(s => toMs(s.start) === toMs(flowS1[0].start)) && flowS1.slice(0, 2).every(s => s.lot_qty < 50), `同型号多台空闲设备同时开工并并行分担同一道工序数量（${flowS1.length} 批：${flowS1.map(s => s.lot_qty).join('+')}）`);
  const flowEmpCounts = {};
  flowS1.forEach(s => { flowEmpCounts[s.employee] = (flowEmpCounts[s.employee] || 0) + 1; });
  const multiMachineEmp = Object.entries(flowEmpCounts).find(([, c]) => c >= 2);
  check(!!multiMachineEmp && new Set(flowS1.map(s => s.machine)).size === flowS1.length, `同一员工可同时在多台设备上执行并行批次（${multiMachineEmp ? multiMachineEmp[0] + ' 同时负责 ' + multiMachineEmp[1] + ' 台设备' : '未找到'}，不产生人员冲突）`);
  const flowFirstPieceReady = Math.min(...flowS1.map(s => toMs(s.first_piece_end)));
  const flowMaxEnd = Math.max(...flowS1.map(s => toMs(s.end)));
  check(flowS2.length >= 1 && toMs(flowS2[0].start) === flowFirstPieceReady && flowFirstPieceReady < flowMaxEnd, '首件完工即流转：下道工序在上道首件完工时立即开排，早于上道整批完工');
  const flowDetail = (await req('GET', `/api/orders/${flowOrderId}`, { token })).data.order;
  check(flowDetail.schedules.filter(s => s.seq === 1).reduce((sum, s) => sum + s.planned_qty, 0) === 50 && flowDetail.status === '已排产', '并行批次数量合计等于订单数量，订单状态正确');
  await req('DELETE', `/api/orders/${flowOrderId}`, { token });
  await req('DELETE', `/api/employees/${empFlow.data.employee.id}`, { token });
  await req('DELETE', `/api/machines/${mA.data.id}`, { token });
  await req('DELETE', `/api/machines/${mB.data.id}`, { token });
  await req('DELETE', `/api/machines/${mC.data.id}`, { token });

  /* ---------- 3.5 手动排产：指定员工 / 设备 / 工序 / 数量与计划时间 ---------- */
  section('手动排产：指定员工、设备、工序与时间');
  const manualOrderRes = await req('POST', '/api/orders', { token, body: {
    customer: '手动排产测试客户', product_name: '手动排产壳体', drawing_no: 'MANUAL-001', qty: 20, unit_price: 66,
    due_date: dateAfter(9), priority: '高', notes: '冒烟测试手动排产订单',
    processes: [
      { name: '立式铣削', machine_type: '立式加工中心', minutes_per_piece: 2, setup_minutes: 15 },
      { name: '打磨', machine_type: '打磨机', minutes_per_piece: 1, setup_minutes: 10 },
    ],
  } });
  const mo = manualOrderRes.data.order;
  const p1 = mo.processes.find(p => p.seq === 1), p2 = mo.processes.find(p => p.seq === 2);
  const allM = machines.data.machines;
  const mV = allM.find(m => m.type === '立式加工中心' && ['运行', '待机'].includes(m.status));
  const mV2 = allM.find(m => m.type === '立式加工中心' && m.id !== mV.id && ['运行', '待机'].includes(m.status));
  const mG = allM.find(m => m.type === '打磨机' && ['运行', '待机'].includes(m.status));
  const mMaint = allM.find(m => ['保养', '维修'].includes(m.status));
  const manualEmps = (await req('GET', '/api/employees', { token })).data.employees;
  const empV = manualEmps.find(e => e.emp_no === 'CNC1001');
  const empG = manualEmps.find(e => e.emp_no === 'CNC1003');
  const manualDay1 = dateAfter(15), manualDay2 = dateAfter(16);
  const m1Start = `${manualDay1}T08:00`;
  const m1 = await req('POST', '/api/schedule/manual', { token, body: {
    order_id: mo.id, process_id: p1.id, machine_id: mV.id, employee_id: empV.id,
    planned_qty: 10, planned_start: m1Start, note: '手动指定优先加工',
  } });
  check(m1.status === 200 && m1.data.mode === 'created' && m1.data.schedule?.machine_id === mV.id && m1.data.schedule?.employee_id === empV.id && String(m1.data.schedule?.created_by).includes('手动排产') && m1.data.schedule?.status === '待开始', '手动排产成功指定订单/产品、工序、设备与操作员');
  check(!!m1.data.schedule?.planned_end && m1.data.schedule.planned_end > m1.data.schedule.planned_start, '结束时间留空时按单件工时 + 单次装夹时间自动推算计划结束时间');
  check(m1.data.order?.status === '待排产' && m1.data.order?.schedules?.length === 1 && m1.data.remaining_qty === 10, '部分数量手动排产后订单仍保持待排产，并返回工序剩余可排数量');
  const m1b = await req('POST', '/api/schedule/manual', { token, body: {
    order_id: mo.id, process_id: p1.id, machine_id: mV2.id, employee_id: empV.id,
    planned_qty: 10, planned_start: m1Start, note: '同一员工同时操作第二台设备，并行加工',
  } });
  check(m1b.status === 200 && m1b.data.mode === 'created' && m1b.data.schedule?.machine_id === mV2.id && m1b.data.schedule?.employee_id === empV.id && m1b.data.schedule?.planned_start === m1.data.schedule?.planned_start && m1b.data.schedule?.planned_end > m1b.data.schedule?.planned_start, '同一工序可新增第二个并行批次：同一员工在重叠时段操作另一台同型号设备（不再限制人员冲突）');
  check(m1b.data.order?.status === '待排产' && m1b.data.order?.schedules?.length === 2 && m1b.data.remaining_qty === 0, '同一工序多机并行批次数量合计达到订单数量');
  const mOver = await req('POST', '/api/schedule/manual', { token, body: { order_id: mo.id, process_id: p1.id, machine_id: mV.id, employee_id: empV.id, planned_qty: 1, planned_start: `${manualDay1}T13:00` } });
  check(mOver.status === 400 && String(mOver.data.error).includes('已排满'), '工序已排满后拒绝继续新增批次（400）');
  if (mMaint) {
    const badM = await req('POST', '/api/schedule/manual', { token, body: { order_id: mo.id, process_id: p2.id, machine_id: mMaint.id, employee_id: empG.id, planned_qty: 20, planned_start: `${manualDay2}T08:00` } });
    check(badM.status === 400 && (String(badM.data.error).includes('保养') || String(badM.data.error || '').includes('维修')), '保养 / 维修中的设备禁止手动排产（400）');
  }
  const conflictM = await req('POST', '/api/schedule/manual', { token, body: { order_id: mo.id, process_id: p2.id, machine_id: mV.id, employee_id: empG.id, planned_qty: 20, planned_start: `${manualDay1}T08:30`, planned_end: `${manualDay1}T09:30` } });
  check(conflictM.status === 409 && String(conflictM.data.error).includes('设备'), '同设备时间重叠的手动排产被拒绝（409）');
  const m2 = await req('POST', '/api/schedule/manual', { token, body: { order_id: mo.id, process_id: p2.id, machine_id: mG.id, employee_id: empG.id, planned_qty: 20, planned_start: `${manualDay2}T08:00`, planned_end: `${manualDay2}T10:00`, note: '自定义结束时间' } });
  check(m2.status === 200 && m2.data.schedule?.machine_id === mG.id && m2.data.schedule?.employee_id === empG.id && m2.data.schedule?.planned_end === `${manualDay2} 10:00:00`, '手动排产支持自定义计划数量与计划结束时间');
  check(m2.data.order?.status === '已排产' && m2.data.order?.schedules?.length === 3, '全部工序按累计计划数量排满后订单自动变为「已排产」');
  const delSched = await req('DELETE', `/api/schedules/${m1b.data.schedule.id}`, { token });
  check(delSched.status === 200 && delSched.data.order?.schedules?.length === 2 && delSched.data.order?.status === '待排产', '移除一个并行批次后该工序未排满、订单回到待排产');
  const allOrdersNow = (await req('GET', '/api/orders', { token })).data.orders;
  const completedSched = allOrdersNow.flatMap(o => o.schedules || []).find(s => s.status === '已完成');
  if (completedSched) {
    const delBad = await req('DELETE', `/api/schedules/${completedSched.id}`, { token });
    check(delBad.status === 400, '已开始 / 已完成的排程禁止移除（400）');
  }
  const autoFill = await req('POST', '/api/schedule/auto', { token, body: { orderId: mo.id } });
  const fillSteps = autoFill.data.result?.orders?.[0]?.steps || [];
  const fillNewProc1 = fillSteps.filter(s => s.seq === 1 && !s.manual);
  check(autoFill.status === 200 && autoFill.data.result?.orders?.length === 1 && fillNewProc1.length >= 1 && fillNewProc1.reduce((sum, s) => sum + s.lot_qty, 0) === 10 && fillSteps.some(s => s.manual), '一键智能排产保留已有手动排程，并为同工序剩余数量补齐并行批次');
  const manualAfterAuto = (await req('GET', `/api/orders/${mo.id}`, { token })).data.order;
  const p1AfterAuto = manualAfterAuto.schedules.filter(s => s.process_id === p1.id);
  check(manualAfterAuto.status === '已排产' && p1AfterAuto.reduce((sum, s) => sum + s.planned_qty, 0) === 20 && manualAfterAuto.schedules.some(s => s.id === m1.data.schedule.id && String(s.created_by).includes('手动排产')), '自动补齐后订单已排产，原有手动批次保留且该工序计划数量补满');
  const delManualOrder = await req('DELETE', `/api/orders/${mo.id}`, { token });
  check(delManualOrder.status === 200, '清理手动排产测试订单成功');

  /* ---------- 4. 员工扫码登录 → 工作台 → 开始/暂停/继续/报工/异常 ---------- */
  section('员工扫码登录与加工流转');
  const empList = (await req('GET', '/api/employees', { token })).data.employees;
  const empMap = new Map(empList.map(e => [e.id, e]));
  const scheds = [...detail.schedules].sort((a, b) => a.seq - b.seq);
  let incidentNo = '';
  const empTokens = new Map();
  async function employeeToken(empId) {
    if (empTokens.has(empId)) return empTokens.get(empId);
    const emp = empMap.get(empId);
    const r = await req('POST', '/api/auth/scan-login', { body: { token: emp.qr_token } });
    if (r.status !== 200 || !r.data.token) throw new Error(`扫码登录失败：${emp?.name} ${JSON.stringify(r.data)}`);
    empTokens.set(empId, r.data.token);
    return r.data.token;
  }

  for (let i = 0; i < scheds.length; i++) {
    const s = scheds[i];
    const emp = empMap.get(s.employee_id);
    const eToken = await employeeToken(s.employee_id);
    if (i === 0) {
      check(!!eToken && emp?.username, `员工 ${emp?.name}（${emp?.emp_no}）通过工牌二维码免密登录成功`);
      const ws = await req('GET', '/api/employee/workspace', { token: eToken });
      const wsData = ws.data;
      const mt = wsData.machines?.find(m => m.id === s.machine_id);
      const wt = wsData.tasks?.find(t => t.id === s.id);
      check(ws.status === 200 && !!wt, `员工工作台包含被安排的任务 ${s.id}`);
      check(!!mt && mt.tasks?.some(t => t.id === s.id), `员工工作台按机台展示：${mt?.code} 下有该订单工序`);
      check(wt && wt.order_no === testOrderNo && wt.product_name === orderPayload.product_name && wt.process_name === 'CNC加工' && wt.seq === 1 && wt.process_count === 2 && wt.planned_qty === s.planned_qty && detail.schedules.filter(x => x.seq === 1).reduce((sum, x) => sum + x.planned_qty, 0) === 10, '任务信息完整：订单/产品/工序数/第几道/当前工序/本批次数量与同工序合计数量');
      check(wsData.summary?.active_task_count >= detail.schedules.filter(x => x.employee_id === s.employee_id).length, '同一员工可同时被安排多台设备任务，工作台汇总包含其全部并行任务');
      check(!!mt?.current_task && wsData.summary?.machine_count >= 1, '工作台返回机台当前任务与汇总统计');
    }
    if (i === 0) {
      const rStart = await req('POST', `/api/employee/schedules/${s.id}/start`, { token: eToken, body: {} });
      check(rStart.status === 200, '员工点击「开始加工」成功');
      const rPause = await req('POST', `/api/employee/schedules/${s.id}/pause`, { token: eToken, body: {} });
      check(rPause.status === 200, '员工点击「暂停」成功');
      const wsPaused = (await req('GET', '/api/employee/workspace', { token: eToken })).data;
      check(wsPaused.tasks.find(t => t.id === s.id)?.status === '暂停', '暂停后工作台状态同步为「暂停」');
      const rResume = await req('POST', `/api/employee/schedules/${s.id}/resume`, { token: eToken, body: {} });
      check(rResume.status === 200, '员工点击「继续加工」成功');
      const inc = await req('POST', '/api/employee/incidents', { token: eToken, body: { type: '设备故障', severity: '中', description: '冒烟测试：主轴异响，已停机检查', schedule_id: s.id } });
      incidentNo = inc.data.incident_no || '';
      check(inc.status === 200 && !!incidentNo, `员工扫码上报异常成功（${incidentNo}）`);
      // 报工时登记 1 件不良
      const rRep = await req('POST', `/api/employee/schedules/${s.id}/report`, { token: eToken, body: { good_qty: s.planned_qty - 1, defect_qty: 1, defect_reason: '尺寸超差', note: '冒烟测试：首件复检发现 1 件尺寸超差' } });
      check(rRep.status === 200 && rRep.data.finished === true && rRep.data.good_qty === s.planned_qty - 1 && rRep.data.defect_qty === 1, `员工报工（合格 ${s.planned_qty - 1} + 不良 1）后本工序自动完成`);
    } else {
      const rStart = await req('POST', `/api/employee/schedules/${s.id}/start`, { token: eToken, body: {} });
      const rRep = await req('POST', `/api/employee/schedules/${s.id}/report`, { token: eToken, body: { good_qty: s.planned_qty, defect_qty: 0, defect_reason: '', note: '检验合格' } });
      check(rStart.status === 200 && rRep.status === 200 && rRep.data.finished === true, `第二道工序由员工 ${emp?.name} 报工完成，全部合格`);
    }
  }
  const afterProd = (await req('GET', `/api/orders/${testOrderId}`, { token })).data.order;
  check(afterProd.status === '待发货' && afterProd.completed_count === 2, '全部工序完成后订单自动进入「待发货」');
  const wsAfter = (await req('POST', '/api/auth/scan-login', { body: { token: empMap.get(scheds[0].employee_id).qr_token } })).data;
  const wsAfterData = (await req('GET', '/api/employee/workspace', { token: wsAfter.token })).data;
  check(wsAfterData.summary?.completed_today_count >= 1 && !wsAfterData.tasks.some(t => t.id === scheds[0].id && t.status !== '已完成'), '员工工作台将已完成任务移出待办；若跨天则保留为今日已完统计');

  /* ---------- 5. 异常处理闭环 / 质量接口 ---------- */
  section('异常处理与质量数据');
  const q2 = (await req('GET', '/api/quality', { token })).data;
  const inc2 = q2.incidents.find(x => x.incident_no === incidentNo);
  check(!!inc2 && inc2.status === '待处理' && inc2.reported_by_type === 'employee', '员工上报的异常出现在管理员「质量与异常」待处理列表');
  const incResolve = await req('PUT', `/api/incidents/${inc2.id}`, { token, body: { status: '已解决', resolution: '更换主轴轴承并试切确认合格' } });
  check(incResolve.status === 200, '管理员填写处理结果并关闭异常成功');
  const q3 = (await req('GET', '/api/quality', { token })).data;
  check(q3.incidents.find(x => x.id === inc2.id)?.status === '已解决' && q3.summary.open_incidents === q2.summary.open_incidents - 1, '异常状态更新为「已解决」，待关闭数减少');
  check(q3.reasons.some(r => r.reason === '尺寸超差') && q3.defect_reports.some(r => r.order_no === testOrderNo), '不良原因分布与不良报工明细包含测试数据');

  /* ---------- 6. 发货：分批发货 → 全部发齐自动已发货 ---------- */
  section('分批发货与出库');
  const shipPending = (await req('GET', '/api/shipments', { token })).data;
  check(shipPending.pending_orders.some(o => o.id === testOrderId), '完工订单自动出现在待发货列表');
  const sh1 = await req('POST', '/api/shipments', { token, body: { order_id: testOrderId, qty: 4, logistics_company: '顺丰速运', tracking_no: 'SF-TEST-0001', receiver: '测试收货人', phone: '13800000000', address: '广东省肇庆市测试地址', notes: '首批' } });
  check(sh1.status === 200 && sh1.data.order_status === '待发货' && sh1.data.remaining === 6, '第一次部分发货 4 件成功，订单保持「待发货」，剩余 6 件');
  const sh2 = await req('POST', '/api/shipments', { token, body: { order_id: testOrderId, qty: 6, logistics_company: '顺丰速运', tracking_no: 'SF-TEST-0002', receiver: '测试收货人', phone: '13800000000', address: '广东省肇庆市测试地址', notes: '尾批' } });
  check(sh2.status === 200 && sh2.data.order_status === '已发货' && sh2.data.remaining === 0, '第二次发齐 6 件后订单自动变为「已发货」');
  const finalOrder = (await req('GET', `/api/orders/${testOrderId}`, { token })).data.order;
  check(finalOrder.status === '已发货' && finalOrder.shipments.length === 2 && !!finalOrder.shipped_at, '订单详情含 2 条发货记录与发货时间，完成接单→排产→生产→发货闭环');

  /* ---------- 7. 设备 CRUD ---------- */
  section('设备管理 CRUD');
  const mCreate = await req('POST', '/api/machines', { token, body: { code: 'MTEST', name: '联调测试设备', type: '立式加工中心', brand_model: 'TEST', location: '测试区', capacity_hours: 8, hourly_rate: 100, status: '待机' } });
  check(mCreate.status === 200 && mCreate.data.id, '新增测试设备成功');
  const mId = mCreate.data.id;
  const mDup = await req('POST', '/api/machines', { token, body: { code: 'MTEST', name: '重复编号', type: '立式加工中心', capacity_hours: 8 } });
  check(mDup.status === 400, '重复设备编号被拒绝');
  const mUpd = await req('PUT', `/api/machines/${mId}`, { token, body: { code: 'MTEST', name: '联调测试设备-改', type: '立式加工中心', capacity_hours: 10, hourly_rate: 120, status: '保养' } });
  check(mUpd.status === 200, '编辑测试设备成功');
  const mList = (await req('GET', '/api/machines', { token })).data.machines;
  check(mList.length === 14 && mList.find(m => m.id === mId)?.name === '联调测试设备-改', '设备列表同步新增并更新');
  const mDel = await req('DELETE', `/api/machines/${mId}`, { token });
  check(mDel.status === 200 && (await req('GET', '/api/machines', { token })).data.machines.length === 13, '删除测试设备成功');

  /* ---------- 8. 员工自动生成账号 / 重置密码 / 删除 ---------- */
  section('员工账号与二维码自动生成');
  const m01 = machines.data.machines[0];
  const eCreate = await req('POST', '/api/employees', { token, body: { name: '联调测试员', position: '操作工', shift: '白班', phone: '13900001111', hire_date: '2025-06-01', photo_data: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', machine_ids: [m01.id], skills: [] } });
  const newEmp = eCreate.data.employee;
  check(eCreate.status === 200 && !!newEmp?.emp_no && newEmp.username === newEmp.emp_no && newEmp.initial_password && newEmp.qr_token && newEmp.qr_token.length >= 16, `新增员工自动生成工号(${newEmp?.emp_no})、账号、初始密码(${newEmp?.initial_password})与二维码凭证`);
  check(newEmp?.hire_date === '2025-06-01' && String(newEmp?.photo_data || '').startsWith('data:image/jpeg;base64,'), '新增员工保存入职时间与工牌照片');
  const badEmpDate = await req('POST', '/api/employees', { token, body: { name: '错误日期测试', hire_date: '2025/06/01' } });
  const badEmpPhoto = await req('POST', '/api/employees', { token, body: { name: '错误照片测试', photo_data: 'data:text/html;base64,PHNjcmlwdD4=' } });
  check(badEmpDate.status === 400 && badEmpPhoto.status === 400, '新增员工校验入职时间格式（YYYY-MM-DD）与照片类型（仅本地图片）');
  check(Array.isArray(newEmp?.skills) && newEmp.skills.includes(m01.type) && newEmp.machine_ids.includes(m01.id), '未勾选技能时根据授权机台自动推导技能标签');
  const eScan = await req('POST', '/api/auth/scan-login', { body: { token: newEmp.qr_token } });
  check(eScan.status === 200 && eScan.data.user?.type === 'employee' && eScan.data.user?.emp_no === newEmp.emp_no, '新员工使用二维码凭证扫码登录成功');
  const eWs = await req('GET', '/api/employee/workspace', { token: eScan.data.token });
  check(eWs.status === 200 && eWs.data.emp?.name === '联调测试员' && eWs.data.machines.some(m => m.id === m01.id), '新员工工作台展示被授权的机台');
  const eLoginPw = await req('POST', '/api/auth/login', { body: { username: newEmp.username, password: newEmp.initial_password } });
  check(eLoginPw.status === 200 && eLoginPw.data.user?.type === 'employee', '新员工使用自动生成的账号密码登录成功');
  const eReset = await req('POST', `/api/employees/${newEmp.id}/reset-password`, { token, body: {} });
  check(eReset.status === 200 && eReset.data.password && eReset.data.password !== newEmp.initial_password, '管理员重置员工密码成功');
  const oldPwTry = await req('POST', '/api/auth/login', { body: { username: newEmp.username, password: newEmp.initial_password } });
  const newPwTry = await req('POST', '/api/auth/login', { body: { username: newEmp.username, password: eReset.data.password } });
  check(oldPwTry.status === 401 && newPwTry.status === 200, '重置后旧密码失效、新密码可登录');
  const eDel = await req('DELETE', `/api/employees/${newEmp.id}`, { token });
  check(eDel.status === 200, '删除无排产/报工记录的测试员工成功');
  const eDelBusy = await req('DELETE', `/api/employees/${empList.find(e => e.emp_no === 'CNC1001').id}`, { token });
  check(eDelBusy.status === 400, '有排产/报工记录的员工禁止删除（返回 400 提示）');

  /* ---------- 9. 管理员账号 CRUD ---------- */
  section('管理员账号管理');
  const aCreate = await req('POST', '/api/admins', { token, body: { name: '联调测试管理员', username: 'testadm', role: '计划员', password: '' } });
  check(aCreate.status === 200 && aCreate.data.id && aCreate.data.password && aCreate.data.password.length >= 6, `新增管理员成功并生成初始密码(${aCreate.data.password})`);
  const aLogin = await req('POST', '/api/auth/login', { body: { username: 'testadm', password: aCreate.data.password } });
  check(aLogin.status === 200 && aLogin.data.user?.role === '计划员', '新管理员使用初始密码登录成功');
  const planAdminToken = aLogin.data.token;
  const nonSuperCreate = await req('POST', '/api/admins', { token: planAdminToken, body: { name: '越权', username: 'hackadm', role: '超级管理员' } });
  const nonSuperDelete = await req('DELETE', `/api/admins/${settings.data.current_admin_id}`, { token: planAdminToken });
  check(nonSuperCreate.status === 403 && nonSuperDelete.status === 403, '非超级管理员不能新增或删除管理员账号（403）');
  const aDup = await req('POST', '/api/admins', { token, body: { name: '重复', username: 'testadm', role: '计划员' } });
  check(aDup.status === 400, '重复管理员账号被拒绝');
  const aReset = await req('POST', `/api/admins/${aCreate.data.id}/reset-password`, { token, body: {} });
  check(aReset.status === 200 && aReset.data.password, '重置管理员密码成功');
  const aDisable = await req('PUT', `/api/admins/${aCreate.data.id}`, { token, body: { status: '停用' } });
  const aLoginAfter = await req('POST', '/api/auth/login', { body: { username: 'testadm', password: aReset.data.password } });
  check(aDisable.status === 200 && aLoginAfter.status === 403, '停用管理员后无法登录（403）');
  const selfDisable = await req('PUT', `/api/admins/${settings.data.current_admin_id}`, { token, body: { status: '停用' } });
  check(selfDisable.status === 400, '当前登录管理员不能停用自己');

  /* ---------- 10. 权限隔离与退出 ---------- */
  section('权限隔离与退出');
  const empToken0 = await employeeToken(scheds[0].employee_id);
  const empToAdmin = await req('GET', '/api/dashboard', { token: empToken0 });
  check(empToAdmin.status === 403, '员工凭证访问管理员接口返回 403');
  const adminToEmp = await req('GET', '/api/employee/workspace', { token });
  check(adminToEmp.status === 403, '管理员凭证访问员工接口返回 403');
  const otherEmp = empList.find(e => e.id !== scheds[0].employee_id);
  const otherToken = await employeeToken(otherEmp.id);
  const cross = await req('POST', `/api/employee/schedules/${scheds[0].id}/start`, { token: otherToken, body: {} });
  check(cross.status === 403, '员工不能操作未指派给自己的任务（403）');
  const logout = await req('POST', '/api/auth/logout', { token: otherToken });
  const afterLogout = await req('GET', '/api/auth/me', { token: otherToken });
  check(logout.status === 200 && afterLogout.status === 401, '退出登录后原凭证失效');

  /* ---------- 10.5 订单作废 / 强制删除（管理员二次确认 + 写入日志） ---------- */
  section('订单作废 / 强制删除');
  const empTokenForVoid = await employeeToken(scheds[0].employee_id);
  const voidWrongPw = await req('POST', `/api/orders/${testOrderId}/void`, { token, body: { password: 'WrongPw@123', confirm_order_no: testOrderNo } });
  check(voidWrongPw.status === 403, '作废订单时管理员密码错误被拒绝（403）');
  const voidWrongNo = await req('POST', `/api/orders/${testOrderId}/void`, { token, body: { password: 'Admin@123', confirm_order_no: 'SO-WRONG-NO' } });
  check(voidWrongNo.status === 400, '作废订单时订单号确认不一致被拒绝（400）');
  const voidByEmp = await req('POST', `/api/orders/${testOrderId}/void`, { token: empTokenForVoid, body: { password: 'Admin@123', confirm_order_no: testOrderNo } });
  check(voidByEmp.status === 403, '员工凭证不能作废订单（403）');
  const voidOk = await req('POST', `/api/orders/${testOrderId}/void`, { token, body: { password: 'Admin@123', confirm_order_no: testOrderNo, reason: '冒烟测试：客户取消订单' } });
  check(voidOk.status === 200 && voidOk.data.ok && voidOk.data.voided?.order_no === testOrderNo && voidOk.data.voided?.reports === scheds.length && voidOk.data.voided?.shipments === 2, `管理员二次确认后成功作废已发货订单（清除报工 ${voidOk.data.voided?.reports} 条、发货 ${voidOk.data.voided?.shipments} 条）`);
  const voidDetail = await req('GET', `/api/orders/${testOrderId}`, { token });
  check(voidDetail.status === 404, '作废后订单已彻底删除（详情 404）');
  const ordersAfterVoid = (await req('GET', '/api/orders', { token })).data.orders;
  check(!ordersAfterVoid.some(o => o.id === testOrderId), '订单列表不再显示已作废订单');
  const qAfterVoid = (await req('GET', '/api/quality', { token })).data;
  check(!qAfterVoid.defect_reports.some(r => r.order_no === testOrderNo), '作废订单的报工记录已从质量统计清除');
  const shipAfterVoid = (await req('GET', '/api/shipments', { token })).data;
  check(!shipAfterVoid.shipments.some(s => s.order_id === testOrderId), '作废订单的发货记录已从发货统计清除');
  const wsAfterVoid = (await req('GET', '/api/employee/workspace', { token: empTokenForVoid })).data;
  check(!(wsAfterVoid.tasks || []).some(t => t.order_no === testOrderNo), '作废订单的员工任务已同步移除');
  const settingsAfterVoid = (await req('GET', '/api/settings', { token })).data;
  check(settingsAfterVoid.logs?.some(l => l.title === '订单作废并强制删除' && String(l.detail).includes(testOrderNo) && String(l.detail).includes('客户取消订单')), '订单作废操作已写入系统日志（含订单号、清除数量与作废原因）');

  /* ---------- 11. 超级管理员交接：新增超级管理员后可删除初始超级管理员 ---------- */
  section('超级管理员交接与删除初始超级管理员');
  const initialAdminId = settings.data.current_admin_id;
  const selfDel = await req('DELETE', `/api/admins/${initialAdminId}`, { token });
  check(selfDel.status === 400, '当前登录管理员不能删除自己（400）');
  const sCreate = await req('POST', '/api/admins', { token, body: { name: '接班超级管理员', username: 'super2', role: '超级管理员', password: '' } });
  check(sCreate.status === 200 && sCreate.data.id && sCreate.data.password, `新增第二名超级管理员成功并生成初始密码(${sCreate.data.password})`);
  const sLogin = await req('POST', '/api/auth/login', { body: { username: 'super2', password: sCreate.data.password } });
  check(sLogin.status === 200 && sLogin.data.user?.role === '超级管理员' && sLogin.data.token, '新超级管理员登录成功');
  const token2 = sLogin.data.token;
  const delLastBeforeNew = await req('DELETE', `/api/admins/${sCreate.data.id}`, { token: token2 });
  check(delLastBeforeNew.status === 400, '新超级管理员不能删除当前登录的自己（400）');
  const delInitial = await req('DELETE', `/api/admins/${initialAdminId}`, { token: token2 });
  check(delInitial.status === 200 && delInitial.data.deleted_username === 'admin', '新超级管理员成功删除初始超级管理员 admin');
  const oldAdminMe = await req('GET', '/api/auth/me', { token });
  const oldAdminLogin = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123' } });
  check(oldAdminMe.status === 401 && oldAdminLogin.status === 401, '初始超级管理员被删除后旧会话失效且无法再登录');
  const settings2 = await req('GET', '/api/settings', { token: token2 });
  const adminsAfter = settings2.data.admins || [];
  const activeSuperAfter = adminsAfter.filter(a => a.role === '超级管理员' && a.status === '在职');
  check(settings2.status === 200 && !adminsAfter.some(a => a.username === 'admin') && adminsAfter.some(a => a.username === 'super2') && settings2.data.current_admin_id === sCreate.data.id, '删除后管理员列表仅保留新超级管理员且可继续管理系统');
  check(activeSuperAfter.length === 1 && settings2.data.logs?.some(l => l.title === '删除管理员' && String(l.detail).includes('admin')), '至少保留一名在职超级管理员，且删除操作写入系统日志');

  /* ---------- 12. 系统设置：清空初始数据 ---------- */
  section('系统设置：清空初始数据');
  const clearWrongPw = await req('POST', '/api/system/clear-data', { token: token2, body: { password: 'WrongPw@123', confirm_text: '清空数据', clear_base_data: false } });
  check(clearWrongPw.status === 403, '清空初始数据时管理员密码错误被拒绝（403）');
  const clearWrongText = await req('POST', '/api/system/clear-data', { token: token2, body: { password: sCreate.data.password, confirm_text: '清空', clear_base_data: false } });
  check(clearWrongText.status === 400, '清空初始数据时确认文字不正确被拒绝（400）');
  const clearByEmp = await req('POST', '/api/system/clear-data', { token: empTokenForVoid, body: { password: 'any', confirm_text: '清空数据', clear_base_data: false } });
  check(clearByEmp.status === 403, '员工凭证不能清空初始数据（403）');
  const settingsBeforeClear = (await req('GET', '/api/settings', { token: token2 })).data;
  check(settingsBeforeClear.data_counts && settingsBeforeClear.data_counts.orders >= 9 && settingsBeforeClear.data_counts.machines === 13 && settingsBeforeClear.data_counts.employees === 6, `GET /api/settings 返回数据概览（${settingsBeforeClear.data_counts?.orders} 订单 / ${settingsBeforeClear.data_counts?.machines} 设备 / ${settingsBeforeClear.data_counts?.employees} 员工）`);
  const clearOk = await req('POST', '/api/system/clear-data', { token: token2, body: { password: sCreate.data.password, confirm_text: '清空数据', clear_base_data: false } });
  check(clearOk.status === 200 && clearOk.data.ok && clearOk.data.cleared.orders >= 9 && clearOk.data.cleared.reports > 0 && clearOk.data.cleared.shipments > 0 && clearOk.data.cleared.incidents > 0, `清空初始数据成功（清除订单 ${clearOk.data.cleared?.orders} 张、报工 ${clearOk.data.cleared?.reports} 条、发货 ${clearOk.data.cleared?.shipments} 条、异常 ${clearOk.data.cleared?.incidents} 条）`);
  const ordersAfterClear = (await req('GET', '/api/orders', { token: token2 })).data.orders;
  check(ordersAfterClear.length === 0, '清空后订单列表为 0 张');
  const boardAfterClear = await req('GET', '/api/schedule/board?days=10', { token: token2 });
  check(boardAfterClear.status === 200 && boardAfterClear.data.schedules.length === 0 && boardAfterClear.data.pending_orders.length === 0, '清空后排程看板无排程、无待排订单');
  const qualityAfterClear = (await req('GET', '/api/quality', { token: token2 })).data;
  check(qualityAfterClear.summary.total_reports === 0 && qualityAfterClear.incidents.length === 0, '清空后质量统计与异常记录清零');
  const shipAfterClear = (await req('GET', '/api/shipments', { token: token2 })).data;
  check(shipAfterClear.shipments.length === 0 && shipAfterClear.pending_orders.length === 0, '清空后发货记录与待发货列表清零');
  const dashAfterClear = await req('GET', '/api/dashboard', { token: token2 });
  check(dashAfterClear.status === 200 && dashAfterClear.data.kpis.active_orders === 0 && dashAfterClear.data.kpis.today_good === 0 && dashAfterClear.data.forecast.days.length === 7, '清空后数据驾驶舱正常返回（订单 0 / 今日产量 0）');
  const settingsAfterClear = (await req('GET', '/api/settings', { token: token2 })).data;
  check(settingsAfterClear.admins.some(a => a.username === 'super2') && settingsAfterClear.settings.system_name === '泽云工作台' && settingsAfterClear.logs.length === 1 && settingsAfterClear.logs[0].title === '清空初始数据', '清空后保留管理员账号与系统设置，并写入一条「清空初始数据」日志');
  const machinesAfterClear = (await req('GET', '/api/machines', { token: token2 })).data;
  const employeesAfterClear = (await req('GET', '/api/employees', { token: token2 })).data;
  check(machinesAfterClear.machines.length === 13 && employeesAfterClear.employees.length === 6, '默认清空保留设备（13 台）与员工（6 人）数据');
  const firstOwnOrder = await req('POST', '/api/orders', { token: token2, body: orderPayload });
  check(firstOwnOrder.status === 200 && firstOwnOrder.data.order?.status === '待排产', '清空后可以立即新建自己的订单');
  const clearBaseOk = await req('POST', '/api/system/clear-data', { token: token2, body: { password: sCreate.data.password, confirm_text: '清空数据', clear_base_data: true } });
  check(clearBaseOk.status === 200 && clearBaseOk.data.ok && clearBaseOk.data.cleared.orders === 1 && clearBaseOk.data.cleared.machines === 13 && clearBaseOk.data.cleared.employees === 6 && clearBaseOk.data.kept.machines === false, '勾选同时清空设备与员工时一并清除（设备 13 台、员工 6 人）');
  const machinesAfterBase = await req('GET', '/api/machines', { token: token2 });
  const employeesAfterBase = await req('GET', '/api/employees', { token: token2 });
  const ordersAfterBase = await req('GET', '/api/orders', { token: token2 });
  check(machinesAfterBase.data.machines.length === 0 && employeesAfterBase.data.employees.length === 0 && ordersAfterBase.data.orders.length === 0, '清空设备与员工后，订单 / 设备 / 员工列表均为空');
  const boardAfterBase = await req('GET', '/api/schedule/board?days=10', { token: token2 });
  const qualityAfterBase = await req('GET', '/api/quality', { token: token2 });
  const shipAfterBase = await req('GET', '/api/shipments', { token: token2 });
  const dashAfterBase = await req('GET', '/api/dashboard', { token: token2 });
  check(boardAfterBase.status === 200 && qualityAfterBase.status === 200 && shipAfterBase.status === 200 && dashAfterBase.status === 200, '空数据状态下驾驶舱 / 排产看板 / 质量 / 发货接口均正常返回 200');
  const empScanAfterClear = await req('POST', '/api/auth/scan-login', { body: { token: employees.data.employees[0].qr_token } });
  check(empScanAfterClear.status === 404, '员工数据清空后原工牌二维码立即失效（404）');
  const settingsFinal = (await req('GET', '/api/settings', { token: token2 })).data;
  check(settingsFinal.admins.length === adminsAfter.length && settingsFinal.admins.some(a => a.username === 'super2') && settingsFinal.data_counts.orders === 0 && settingsFinal.data_counts.machines === 0 && settingsFinal.logs.filter(l => l.title === '清空初始数据').length === 1, '清空后仍保留全部管理员账号与设置，日志仅保留最新一条清空记录');

  /* ---------- 13. 演示账号隔离：默认演示数据独立于正式数据 ---------- */
  section('演示账号隔离：正式数据变化不影响默认演示数据');
  const metaAfterCustom = (await req('GET', '/api/meta')).data;
  check(metaAfterCustom.has_custom_super_admin === true && metaAfterCustom.demo_available === true, '新建超级管理员后 /api/meta 标记 has_custom_super_admin=true 且提供独立演示入口');
  const demoAdminLogin = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123', mode: 'demo' } });
  check(demoAdminLogin.status === 200 && demoAdminLogin.data.user?.demo_mode === true && demoAdminLogin.data.user?.role === '超级管理员', '初始 admin 已删除且正式数据已清空后，演示管理员仍可用 admin / Admin@123 登录（演示模式）');
  const demoToken = demoAdminLogin.data.token;
  const demoMe = await req('GET', '/api/auth/me', { token: demoToken });
  check(demoMe.status === 200 && demoMe.data.user?.demo_mode === true && demoMe.data.user?.username === 'admin', '演示会话 /api/auth/me 返回 demo_mode=true');
  const demoOrders = (await req('GET', '/api/orders', { token: demoToken })).data.orders || [];
  const demoMachines = (await req('GET', '/api/machines', { token: demoToken })).data.machines || [];
  const demoEmployees = (await req('GET', '/api/employees', { token: demoToken })).data.employees || [];
  check(demoOrders.length >= 9 && demoMachines.length === 13 && demoEmployees.length === 6, `演示管理员永远带默认演示数据（${demoOrders.length} 订单 / ${demoMachines.length} 设备 / ${demoEmployees.length} 员工）`);
  const prodOrdersWhenDemo = (await req('GET', '/api/orders', { token: token2 })).data.orders || [];
  check(prodOrdersWhenDemo.length === 0, '此时正式订单仍为 0 张，未被演示数据污染');
  const demoCreate = await req('POST', '/api/orders', { token: demoToken, body: { ...orderPayload, customer: '演示学习客户' } });
  check(demoCreate.status === 200 && demoCreate.data.order?.id, '演示管理员可放心新建订单用于学习');
  const prodStillEmpty = (await req('GET', '/api/orders', { token: token2 })).data.orders || [];
  check(prodStillEmpty.length === 0, '演示模式新建订单不会写入正式数据库');
  const demoModify = await req('PUT', `/api/orders/${demoCreate.data.order.id}`, { token: demoToken, body: { ...orderPayload, customer: '演示改动客户' } });
  const demoEdited = await req('GET', `/api/orders/${demoCreate.data.order.id}`, { token: demoToken });
  const prodOrderCountAfterDemoEdit = (await req('GET', '/api/orders', { token: token2 })).data.orders || [];
  check(demoModify.status === 200 && demoEdited.data.order?.customer === '演示改动客户' && prodOrderCountAfterDemoEdit.length === 0, '演示模式修改演示订单不会影响正式数据');
  const demoEmpLogin = await req('POST', '/api/auth/login', { body: { username: 'CNC1001', password: 'Cnc@1001', mode: 'demo' } });
  check(demoEmpLogin.status === 200 && demoEmpLogin.data.user?.demo_mode === true && demoEmpLogin.data.user?.type === 'employee', '即使正式员工已清空，演示员工 CNC1001 / Cnc@1001 仍可登录演示工作台');
  const demoEmpWs = await req('GET', '/api/employee/workspace', { token: demoEmpLogin.data.token });
  check(demoEmpWs.status === 200 && (demoEmpWs.data.machines || []).length === 4 && (demoEmpWs.data.tasks || []).length >= 1, '演示员工工作台永远带默认机台（4 台）与默认加工任务');
  const prodEmpLoginAfterClear = await req('POST', '/api/auth/login', { body: { username: 'CNC1001', password: 'Cnc@1001' } });
  check(prodEmpLoginAfterClear.status === 401, '被清空的正式员工账号不能从正式入口登录（401），与演示入口明确区分');
  const demoBadLogin = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong', mode: 'demo' } });
  check(demoBadLogin.status === 401, '演示入口密码错误返回 401');
  const demoClear = await req('POST', '/api/system/clear-data', { token: demoToken, body: { password: 'Admin@123', confirm_text: '清空数据', clear_base_data: true } });
  check(demoClear.status === 200 && demoClear.data.cleared.orders >= 10 && demoClear.data.cleared.machines === 13, '演示模式下可以随意练习「清空初始数据」（仅清空内存演示库）');
  const prodAfterDemoClear = (await req('GET', '/api/orders', { token: token2 })).data.orders || [];
  const prodMachinesAfterDemoClear = (await req('GET', '/api/machines', { token: token2 })).data.machines || [];
  check(prodAfterDemoClear.length === 0 && prodMachinesAfterDemoClear.length === 0, '演示模式清空数据不会影响正式数据');
  const demoAgain = await req('POST', '/api/auth/login', { body: { username: 'admin', password: 'Admin@123', mode: 'demo' } });
  const resetOrders = (await req('GET', '/api/orders', { token: demoAgain.data.token })).data.orders || [];
  const resetMachines = (await req('GET', '/api/machines', { token: demoAgain.data.token })).data.machines || [];
  const resetEmployees = (await req('GET', '/api/employees', { token: demoAgain.data.token })).data.employees || [];
  check(demoAgain.status === 200 && resetOrders.length >= 9 && resetOrders.every(o => o.customer !== '演示学习客户') && resetMachines.length === 13 && resetEmployees.length === 6, `退出后重新进入演示账号自动还原默认演示数据（${resetOrders.length} 订单 / ${resetMachines.length} 设备 / ${resetEmployees.length} 员工）`);
  const demoTutorials = ['01-login-account.jpg', '02-login-demo.jpg', '03-admin-settings.jpg', '04-machines.jpg', '05-employees.jpg', '06-orders.jpg', '07-schedule.jpg', '07b-manual-schedule.jpg', '08-employee.jpg', '09-shipping.jpg', '10-dashboard.jpg', '11-settings.jpg'];
  let tutorialOk = true;
  for (const f of demoTutorials) {
    const r = await req('GET', '/tutorial/' + f, { raw: true });
    if (r.status !== 200 || !/image\/jpeg/.test(r.ct) || r.data.length < 20000) tutorialOk = false;
  }
  check(tutorialOk, `系统设置「图文操作教学」${demoTutorials.length} 张本地截图全部可访问且已打包（离线可用）`);
  const coreJs = await req('GET', '/js/core.js', { raw: true });
  const indexHtml = await req('GET', '/', { raw: true });
  check(indexHtml.data.includes('/vendor/jsQR.js') && coreJs.data.includes('window.jsQR') && coreJs.data.includes('BarcodeDetector'), '登录页内置 jsQR 离线识别引擎，Edge / Chrome 无 BarcodeDetector 时自动回退识别摄像头二维码');
  const guideJs = await req('GET', '/js/admin-resources.js', { raw: true });
  check(guideJs.status === 200 && guideJs.data.includes('图文操作教学') && guideJs.data.includes('演示账号已与新建账号分开') && guideJs.data.includes('openGuidePreview'), '前端包含图文操作教学、图片放大预览与演示账号分离说明');
  check(guideJs.data.includes('立式加工中心') && guideJs.data.includes('FSW搅拌摩擦焊') && guideJs.data.includes('液压整形机') && guideJs.data.includes('单次装夹时间') && !guideJs.data.includes('换型'), '前端设备类型已更新为新类型集合，工序参数统一为「单次装夹时间」');
  const opsJs = await req('GET', '/js/admin-ops.js', { raw: true });
  check(opsJs.data.includes('手动排产') && opsJs.data.includes('openManualSchedule') && opsJs.data.includes('submitManualSchedule') && opsJs.data.includes("machine_type: '立式加工中心'") && opsJs.data.includes('FSW搅拌摩擦焊') && !opsJs.data.includes("'CNC加工中心'") && !opsJs.data.includes("'线切割'") && !opsJs.data.includes('换型'), '前端已移除旧设备类型、切换为单次装夹时间，并内置手动排产入口与弹窗逻辑');
  check(guideJs.data.includes('b3d-tier-super') && guideJs.data.includes('b3d-tier-admin') && guideJs.data.includes('公司上班时间') && guideJs.data.includes('20:00 – 08:00') && guideJs.data.includes('openAdminBadge') && guideJs.data.includes('onEmployeePhotoChange'), '前端包含 3D 双面工牌、照片/入职时间上传、公司作息背面与管理员分级工牌');
  const badgeCss = await req('GET', '/styles.css', { raw: true });
  const mainJs = await req('GET', '/js/main.js', { raw: true });
  check(badgeCss.data.includes('transform-style: preserve-3d') && badgeCss.data.includes('perspective: 1300px') && mainJs.data.includes("params.get('account')") && mainJs.data.includes('超级管理员工牌'), '3D 工牌旋转样式与管理员工牌扫码预填账号路由已打包');
  /* ---------- 汇总 ---------- */
  console.log(`\n${'─'.repeat(52)}`);
  console.log(`测试完成：\x1b[32m通过 ${pass}\x1b[0m 项，\x1b[${fail ? '31' : '32'}m失败 ${fail}\x1b[0m 项`);
  if (fail) { console.log('失败项：'); failures.forEach(f => console.log('  - ' + f)); process.exitCode = 1; }
  console.log('提示：测试会写入数据，请执行 node scripts/reset-data.js 后重启服务恢复演示数据。\n');
})().catch(err => { console.error('\n测试脚本异常终止：', err); process.exitCode = 1; });