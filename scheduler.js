'use strict';

/**
 * 智能排产引擎
 * - 有限产能：每台设备按每日可用工时工作，同一台设备不重叠占用
 * - 工艺流转：每道工序首件完工即流转，下道工序以上道所有并行批次中最早的首件完工时间作为可开工时间
 * - 人员约束：仅安排给已授权该机台（或未指定机台但具备该技能）的在职员工；同一员工可同时操作多台设备
 * - 同型号多机并行：同一道工序的待排数量自动拆分到多台同型号可用设备并行加工
 * - 交期优先：按「交期 - 优先级加成」排序，高优先级订单最多提前 2 天参与排产
 */

const PRIORITY_WEIGHT = { '高': 0, '中': 1, '低': 2 };
const PRIORITY_BOOST_DAYS = { '高': 2, '中': 1, '低': 0 };
const ACTIVE_SCHEDULE_STATUSES = ['待开始', '进行中', '暂停', '已完成'];
const AVAILABLE_MACHINE_STATUSES = ['运行', '待机'];

function pad(n) { return String(n).padStart(2, '0'); }

function fmtDateTime(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function addMinutes(d, m) { return new Date(d.getTime() + m * 60000); }

function dayStart(d, startHour) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), startHour, 0, 0, 0);
}

function nextDayStart(d, startHour) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, startHour, 0, 0, 0);
}

function parseLocalDT(str) {
  if (str instanceof Date) return new Date(str.getTime());
  const s = String(str || '').replace('T', ' ');
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ ]?(\d{2})?:?(\d{2})?:?(\d{2})?/);
  if (!m) return new Date(str);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
}

function parseDateOnly(str) {
  const m = String(str || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return new Date(str);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

/** 排产从下一个完整班次开始：早于上班时间从当天开始，否则从次日 08:00 开始 */
function nextPlanningStart(now, startHour) {
  const todayStart = dayStart(now, startHour);
  if (now.getTime() < todayStart.getTime()) return todayStart;
  return nextDayStart(now, startHour);
}

/** 对齐到设备班次内的下一个 15 分钟刻度 */
function alignToWindow(dt, capMin, startHour) {
  let d = new Date(dt.getTime());
  d.setSeconds(0, 0);
  const step = 15 * 60000;
  d = new Date(Math.ceil(d.getTime() / step) * step);
  let ds = dayStart(d, startHour);
  let de = addMinutes(ds, capMin);
  if (d.getTime() < ds.getTime()) return ds;
  if (d.getTime() >= de.getTime()) return nextDayStart(d, startHour);
  return d;
}

/** 从某个班次内时刻开始消耗 duration 分钟工时，跨天时自动顺延到次日班次 */
function advanceWork(start, duration, capMin, startHour) {
  let cur = alignToWindow(start, capMin, startHour);
  let rem = duration;
  let guard = 0;
  while (rem > 0 && guard++ < 1000) {
    const ds = dayStart(cur, startHour);
    const de = addMinutes(ds, capMin);
    if (cur.getTime() >= de.getTime()) {
      cur = nextDayStart(cur, startHour);
      continue;
    }
    const avail = (de.getTime() - cur.getTime()) / 60000;
    const take = Math.min(rem, avail);
    cur = addMinutes(cur, take);
    rem -= take;
    if (rem > 0) cur = nextDayStart(cur, startHour);
  }
  return cur;
}

/**
 * 在设备的已有占用区间中，寻找最早可容纳 duration 分钟的连续班次时段
 * intervals: [{start: ms, end: ms}]
 */
function findSlot(ready, duration, capMin, startHour, intervals) {
  let cand = alignToWindow(ready, capMin, startHour);
  for (let i = 0; i < 400; i++) {
    cand = alignToWindow(cand, capMin, startHour);
    const end = advanceWork(cand, duration, capMin, startHour);
    const s = cand.getTime();
    const e = end.getTime();
    let maxConflictEnd = 0;
    for (const iv of intervals) {
      if (iv.start < e && iv.end > s) {
        if (iv.end > maxConflictEnd) maxConflictEnd = iv.end;
      }
    }
    if (!maxConflictEnd) return { start: cand, end };
    const nextStart = Math.max(maxConflictEnd, s + 15 * 60000);
    cand = alignToWindow(new Date(nextStart), capMin, startHour);
  }
  return null;
}

function loadSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) obj[r.key] = r.value;
  return obj;
}

function parseArray(text) {
  try {
    const v = JSON.parse(text || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) { return []; }
}

function calcDurationMinutes(process, qty, efficiency) {
  const eff = Math.max(0.1, Math.min(1.5, Number(efficiency) || 1));
  const raw = (Number(process.setup_minutes || 0) + Number(process.minutes_per_piece || 0) * qty) / eff;
  return Math.max(15, Math.ceil(raw / 15) * 15);
}

/** 首件工时：单次装夹 + 第 1 件加工时间（含效率系数），按 15 分钟取整 */
function calcFirstPieceMinutes(process, efficiency) {
  const eff = Math.max(0.1, Math.min(1.5, Number(efficiency) || 1));
  const raw = (Number(process.setup_minutes || 0) + Number(process.minutes_per_piece || 0) * 1) / eff;
  return Math.max(15, Math.ceil(raw / 15) * 15);
}

function effectiveDueTime(order) {
  const base = parseDateOnly(order.due_date);
  const boost = PRIORITY_BOOST_DAYS[order.priority] ?? 0;
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() - boost, 23, 59, 59).getTime();
}

function dueEndTime(order) {
  const d = parseDateOnly(order.due_date);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).getTime();
}

/**
 * 执行自动排产
 * @param {DatabaseSync} db
 * @param {{orderIds?: number[], now?: Date, actor?: string}} options
 */
function autoSchedule(db, options = {}) {
  const now = options.now || new Date();
  const actor = options.actor || '智能排产引擎';
  const settings = loadSettings(db);
  const startHour = Number(settings.work_start_hour ?? 8);
  const efficiency = Number(settings.work_efficiency ?? 0.9);
  const planStart = nextPlanningStart(now, startHour);

  const allMachines = db.prepare('SELECT * FROM machines ORDER BY code').all();
  const allEmployees = db.prepare('SELECT * FROM employees ORDER BY emp_no').all()
    .map(e => ({ ...e, machine_ids: parseArray(e.machine_ids), skills: parseArray(e.skills) }));
  const activeEmployees = allEmployees.filter(e => e.status === '在职');

  // 设备占用区间：同一台设备不允许时间重叠；员工可同时操作多台机，因此不再记录员工冲突区间
  const busyMachine = new Map();
  const machineLoad = new Map();
  const employeeLoad = new Map();
  const addInterval = (map, id, start, end) => {
    if (!map.has(id)) map.set(id, []);
    map.get(id).push({ start: start.getTime(), end: end.getTime() });
  };

  const existing = db.prepare('SELECT * FROM schedules ORDER BY planned_start').all();
  for (const s of existing) {
    const st = parseLocalDT(s.planned_start);
    const en = parseLocalDT(s.planned_end);
    addInterval(busyMachine, s.machine_id, st, en);
    const mins = Math.max(0, (en.getTime() - st.getTime()) / 60000);
    machineLoad.set(s.machine_id, (machineLoad.get(s.machine_id) || 0) + mins);
    if (s.employee_id) employeeLoad.set(s.employee_id, (employeeLoad.get(s.employee_id) || 0) + mins);
  }

  let orderSql = `SELECT * FROM orders WHERE status = '待排产'`;
  const params = [];
  if (Array.isArray(options.orderIds) && options.orderIds.length) {
    orderSql = `SELECT * FROM orders WHERE id IN (${options.orderIds.map(() => '?').join(',')})`;
    params.push(...options.orderIds);
  } else if (options.orderIds && options.orderIds.length === 0) {
    orderSql = `SELECT * FROM orders WHERE 1 = 0`;
  }
  const orders = db.prepare(orderSql).all(...params)
    .sort((a, b) => {
      const da = effectiveDueTime(a), dbb = effectiveDueTime(b);
      if (da !== dbb) return da - dbb;
      const wa = PRIORITY_WEIGHT[a.priority] ?? 1, wb = PRIORITY_WEIGHT[b.priority] ?? 1;
      if (wa !== wb) return wa - wb;
      return a.id - b.id;
    });

  const insertSchedule = db.prepare(`
    INSERT INTO schedules (order_id, process_id, machine_id, employee_id, seq, planned_qty, planned_start, planned_end,
      status, actual_qty, good_qty, defect_qty, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '待开始', 0, 0, 0, ?, ?, ?)
  `);
  const insertLog = db.prepare(`INSERT INTO activity_logs (order_id, type, title, detail, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)`);

  const result = { orders: [], unscheduled: [], total_operations: 0, total_batches: 0, delayed_count: 0, unscheduled_count: 0 };

  for (const order of orders) {
    const processes = db.prepare('SELECT * FROM order_processes WHERE order_id = ? ORDER BY seq').all(order.id);
    if (!processes.length) {
      result.unscheduled.push({ order_id: order.id, order_no: order.order_no, reason: '订单未配置工艺路线' });
      continue;
    }
    const qty = Number(order.qty) || 0;
    // 已存在的手动排程批次视为固定占用：保留原批次，只补排该工序剩余未排数量
    const existingForOrder = db.prepare('SELECT * FROM schedules WHERE order_id = ? ORDER BY planned_start, id').all(order.id);
    const existingByProc = new Map();
    for (const s of existingForOrder) {
      if (!existingByProc.has(s.process_id)) existingByProc.set(s.process_id, []);
      existingByProc.get(s.process_id).push(s);
    }
    let keptManual = 0;
    const localM = new Map();
    const localMLoad = new Map();
    const localELoad = new Map();
    let ready = new Date(planStart.getTime());
    const planned = [];
    let failReason = null;

    for (let procIdx = 0; procIdx < processes.length; procIdx++) {
      const proc = processes[procIdx];
      const existingRows = (existingByProc.get(proc.id) || []).slice()
        .sort((a, b) => String(a.planned_start).localeCompare(String(b.planned_start)) || a.id - b.id);
      const firstPieceMinutes = calcFirstPieceMinutes(proc, efficiency);
      let firstPieceEarly = Infinity;
      let existingQty = 0;

      for (const ex of existingRows) {
        const exStart = parseLocalDT(ex.planned_start);
        const exEnd = parseLocalDT(ex.planned_end);
        if (Number.isNaN(exStart.getTime()) || Number.isNaN(exEnd.getTime()) || exEnd.getTime() <= exStart.getTime()) {
          failReason = `「${proc.name}」已有手动排程时间无效，请先移除或调整该排程`;
          break;
        }
        if (procIdx > 0 && exStart.getTime() < ready.getTime() - 60000) {
          failReason = `「${proc.name}」已有手动排程早于上道工序首件完工时间（${fmtDateTime(ready).slice(5, 16)}），请调整手动排程或重排订单`;
          break;
        }
        const exMachine = allMachines.find(m => m.id === ex.machine_id);
        const capMin = Math.max(60, Math.round(Number(exMachine?.capacity_hours || 8) * 60));
        const exQty = Math.max(0, Number(ex.planned_qty) || 0);
        let fpEnd;
        if (Number(ex.actual_qty) >= 1 || ex.status === '已完成') {
          // 已产出首件的排程：首件已完工，按实际开工（或计划开工）时间计
          const aStart = ex.actual_start ? parseLocalDT(ex.actual_start) : null;
          fpEnd = aStart && !Number.isNaN(aStart.getTime()) ? aStart : exStart;
        } else if (exQty <= 1) {
          fpEnd = exEnd;
        } else {
          fpEnd = advanceWork(exStart, Math.min(firstPieceMinutes, Math.max(15, Math.round((exEnd.getTime() - exStart.getTime()) / 60000))), capMin, startHour);
          if (fpEnd.getTime() > exEnd.getTime()) fpEnd = exEnd;
        }
        firstPieceEarly = Math.min(firstPieceEarly, fpEnd.getTime());
        existingQty += exQty;
        keptManual++;
        planned.push({
          proc, existing: ex, lot_qty: exQty,
          duration: Math.max(0, Math.round((exEnd.getTime() - exStart.getTime()) / 60000)),
          slot: { start: exStart, end: exEnd },
          firstPieceEnd: fpEnd,
        });
      }
      if (failReason) break;

      const remainingQty = Math.max(0, qty - existingQty);
      if (remainingQty > 0) {
        const machines = allMachines.filter(m => m.type === proc.machine_type && AVAILABLE_MACHINE_STATUSES.includes(m.status));
        if (!machines.length) {
          failReason = `「${proc.name}」缺少可用的 ${proc.machine_type}（设备均在保养/维修中或未配置）`;
          break;
        }
        const pool = [];
        for (const m of machines) {
          const emps = activeEmployees.filter(e =>
            e.machine_ids.includes(m.id) || (e.machine_ids.length === 0 && e.skills.includes(m.type))
          );
          if (!emps.length) continue;
          const capMin = Math.max(60, Math.round(Number(m.capacity_hours) * 60));
          const mIntervals = [...(busyMachine.get(m.id) || []), ...(localM.get(m.id) || [])];
          const probe = findSlot(ready, calcDurationMinutes(proc, 1, efficiency), capMin, startHour, mIntervals);
          if (!probe) continue;
          pool.push({
            machine: m, capMin, probeStart: probe.start.getTime(),
            load: (machineLoad.get(m.id) || 0) + (localMLoad.get(m.id) || 0),
          });
        }
        if (!pool.length) {
          const machineHint = machines.map(m => m.code).join('/');
          failReason = `「${proc.name}」在 ${machineHint} 上找不到具备资质的空闲操作员或可用时段`;
          break;
        }
        // 按最早可开工时间、当前负荷排序；测试不同机台数量前缀，选择整道工序最晚完工时间最早的并行分配方案
        pool.sort((a, b) => a.probeStart - b.probeStart || a.load - b.load || a.machine.code.localeCompare(b.machine.code));
        let best = null;
        for (let k = 1; k <= pool.length; k++) {
          const subset = pool.slice(0, k);
          const base = Math.floor(remainingQty / k);
          const extra = remainingQty % k;
          const lots = [];
          let valid = true;
          let maxEnd = 0;
          for (let i = 0; i < k; i++) {
            const item = subset[i];
            const lotQty = base + (i < extra ? 1 : 0);
            if (lotQty <= 0) continue;
            const m = item.machine;
            const duration = calcDurationMinutes(proc, lotQty, efficiency);
            const mIntervals = [...(busyMachine.get(m.id) || []), ...(localM.get(m.id) || [])];
            const slot = findSlot(ready, duration, item.capMin, startHour, mIntervals);
            if (!slot) { valid = false; break; }
            const fpEnd = lotQty <= 1
              ? slot.end
              : advanceWork(slot.start, firstPieceMinutes, item.capMin, startHour);
            lots.push({ machine: m, capMin: item.capMin, lot_qty: lotQty, duration, slot, firstPieceEnd: fpEnd });
            maxEnd = Math.max(maxEnd, slot.end.getTime());
          }
          if (!valid || !lots.length) continue;
          if (!best || maxEnd < best.maxEnd || (maxEnd === best.maxEnd && lots.length > best.lots.length)) {
            best = { lots, maxEnd };
          }
        }
        if (!best) {
          failReason = `「${proc.name}」在 ${proc.machine_type} 可用机台上找不到足够排程时段`;
          break;
        }
        // 为每个并行批次选择具备资质的操作员；同一员工可同时负责多台设备，只做负荷均衡，不做人员时段互斥
        for (const lot of best.lots) {
          const m = lot.machine;
          const emps = activeEmployees.filter(e =>
            e.machine_ids.includes(m.id) || (e.machine_ids.length === 0 && e.skills.includes(m.type))
          );
          if (!emps.length) {
            failReason = `「${proc.name}」在 ${m.code} 上找不到具备资质的操作员`;
            break;
          }
          emps.sort((a, b) => {
            const la = (employeeLoad.get(a.id) || 0) + (localELoad.get(a.id) || 0);
            const lb = (employeeLoad.get(b.id) || 0) + (localELoad.get(b.id) || 0);
            if (la !== lb) return la - lb;
            return String(a.emp_no).localeCompare(String(b.emp_no));
          });
          const emp = emps[0];
          if (!localM.has(m.id)) localM.set(m.id, []);
          localM.get(m.id).push({ start: lot.slot.start.getTime(), end: lot.slot.end.getTime() });
          localMLoad.set(m.id, (localMLoad.get(m.id) || 0) + lot.duration);
          localELoad.set(emp.id, (localELoad.get(emp.id) || 0) + lot.duration);
          firstPieceEarly = Math.min(firstPieceEarly, lot.firstPieceEnd.getTime());
          planned.push({ proc, ...lot, employee: emp, existing: null });
        }
        if (failReason) break;
      }

      if (!Number.isFinite(firstPieceEarly)) {
        failReason = `「${proc.name}」无法确定首件完工时间`;
        break;
      }
      // 首件完工即流转：下道工序以上道所有并行批次中最早的首件完工时间作为可开工时间
      ready = new Date(firstPieceEarly);
    }

    if (failReason) {
      result.unscheduled.push({ order_id: order.id, order_no: order.order_no, reason: failReason });
      continue;
    }

    planned.sort((a, b) => a.proc.seq - b.proc.seq || a.slot.start.getTime() - b.slot.start.getTime() || String(a.machine?.code || '').localeCompare(String(b.machine?.code || '')));
    const nowStr = fmtDateTime(now);
    let plannedStart = planned[0].slot.start;
    let plannedEnd = planned[0].slot.end;
    for (const p of planned) {
      if (p.slot.start.getTime() < plannedStart.getTime()) plannedStart = p.slot.start;
      if (p.slot.end.getTime() > plannedEnd.getTime()) plannedEnd = p.slot.end;
    }
    const newLots = planned.filter(p => !p.existing);

    // 整单原子写入：要么所有工序全部排入，要么不占用任何产能
    db.exec('BEGIN');
    try {
      for (const p of newLots) {
        insertSchedule.run(
          order.id, p.proc.id, p.machine.id, p.employee.id, p.proc.seq, p.lot_qty,
          fmtDateTime(p.slot.start), fmtDateTime(p.slot.end), actor, nowStr, nowStr
        );
        addInterval(busyMachine, p.machine.id, p.slot.start, p.slot.end);
        machineLoad.set(p.machine.id, (machineLoad.get(p.machine.id) || 0) + p.duration);
        employeeLoad.set(p.employee.id, (employeeLoad.get(p.employee.id) || 0) + p.duration);
      }
      db.prepare("UPDATE orders SET status = '已排产' WHERE id = ?").run(order.id);
      const dueEnd = dueEndTime(order);
      const delayed = plannedEnd.getTime() > dueEnd;
      const delayDays = delayed ? Math.max(1, Math.ceil((plannedEnd.getTime() - dueEnd) / 86400000)) : 0;
      const procCount = new Set(planned.map(p => p.proc.id)).size;
      insertLog.run(
        order.id, 'schedule', '智能排产完成',
        `共 ${procCount} 道工序、${planned.length} 个并行批次${keptManual ? `（沿用已有排程 ${keptManual} 批）` : ''}，按「首件完工即流转」排产，计划 ${fmtDateTime(plannedStart).slice(0, 16)} 开工，预计 ${fmtDateTime(plannedEnd).slice(0, 16)} 完工${delayed ? `（超出交期 ${delayDays} 天）` : ''}`,
        actor, nowStr
      );
      db.exec('COMMIT');
      const seqCounts = new Map();
      for (const p of planned) seqCounts.set(p.proc.seq, (seqCounts.get(p.proc.seq) || 0) + 1);
      const seqIndex = new Map();
      result.orders.push({
        order_id: order.id, order_no: order.order_no, customer: order.customer, product_name: order.product_name,
        qty: order.qty, due_date: order.due_date, priority: order.priority,
        operations: procCount, batches: planned.length, new_batches: newLots.length,
        planned_start: fmtDateTime(plannedStart), planned_end: fmtDateTime(plannedEnd),
        delayed, delay_days: delayDays,
        steps: planned.map(p => {
          const idx = (seqIndex.get(p.proc.seq) || 0) + 1;
          seqIndex.set(p.proc.seq, idx);
          if (p.existing) {
            const em = allMachines.find(x => x.id === p.existing.machine_id);
            const ee = allEmployees.find(x => x.id === p.existing.employee_id);
            return {
              seq: p.proc.seq, process: p.proc.name, machine: em ? em.code : '—', employee: ee ? ee.name : '待指派',
              start: fmtDateTime(parseLocalDT(p.existing.planned_start)), end: fmtDateTime(parseLocalDT(p.existing.planned_end)),
              duration: p.duration, lot_qty: p.lot_qty, manual: true,
              parallel_index: idx, parallel_count: seqCounts.get(p.proc.seq) || 1,
              first_piece_end: fmtDateTime(p.firstPieceEnd),
            };
          }
          return {
            seq: p.proc.seq, process: p.proc.name, machine: p.machine.code, employee: p.employee.name,
            start: fmtDateTime(p.slot.start), end: fmtDateTime(p.slot.end), duration: p.duration,
            lot_qty: p.lot_qty, manual: false,
            parallel_index: idx, parallel_count: seqCounts.get(p.proc.seq) || 1,
            first_piece_end: fmtDateTime(p.firstPieceEnd),
          };
        }),
      });
      result.total_operations += procCount;
      result.total_batches += planned.length;
      if (delayed) result.delayed_count++;
    } catch (err) {
      db.exec('ROLLBACK');
      result.unscheduled.push({ order_id: order.id, order_no: order.order_no, reason: '写入排产结果失败：' + err.message });
    }
  }

  result.unscheduled_count = result.unscheduled.length;
  // 重新读取订单状态，避免调用方持有旧状态
  const latest = db.prepare("SELECT * FROM orders WHERE status = '待排产'").all();
  result.pending_left = latest.length;
  return result;
}

module.exports = {
  autoSchedule,
  nextPlanningStart,
  calcDurationMinutes,
  calcFirstPieceMinutes,
  fmtDateTime,
  parseLocalDT,
  parseDateOnly,
  dueEndTime,
  loadSettings,
  alignToWindow,
  advanceWork,
};