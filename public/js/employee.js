'use strict';

/* ==========================================================================
   员工工作台（扫码 / 账号登录后进入）
   ========================================================================== */
function empLoadingHtml() {
  return `<div class="page-loading" style="min-height:70vh"><div class="loader-ring"></div><span>正在加载您的工作任务…</span></div>`;
}

function showEmployeeApp() {
  hideAllViews();
  state.empWs = null;
  state.empTab = 'machines';
  state.empToken = (state.empToken || 0) + 1;
  const el = $('#employee-app');
  el.classList.remove('hidden');
  el.innerHTML = `<div id="emp-root">${empLoadingHtml()}</div>`;
  window.scrollTo({ top: 0 });
  loadEmployeeWorkspace(true);
}

async function loadEmployeeWorkspace(showLoading = false) {
  const token = ++state.empToken;
  const root = $('#emp-root');
  if (!root) return;
  if (showLoading || !state.empWs) root.innerHTML = empLoadingHtml();
  try {
    const ws = await api('/api/employee/workspace');
    if (token !== state.empToken) return;
    if (!state.user || state.user.type !== 'employee') return;
    state.empWs = ws;
    renderEmployeeApp(true);
  } catch (err) {
    if (token !== state.empToken) return;
    if (!state.user || state.user.type !== 'employee') return;
    root.innerHTML = `<div style="padding:36px 20px">${renderPageError(err.message)}</div>`;
  }
}

async function empRefresh() {
  const root = $('#emp-root');
  if (root) { root.style.opacity = '0.6'; }
  await loadEmployeeWorkspace(true);
  toast('任务已刷新', 'info', 1600);
}

function empSwitchTab(tab) {
  if (!['machines', 'tasks', 'reports'].includes(tab)) return;
  if (state.empTab === tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  state.empTab = tab;
  renderEmployeeApp(false);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const EMP_SCHED_WEIGHT = { '进行中': 0, '暂停': 1, '待开始': 2, '已完成': 3 };

function empTaskHtml(t, machine = null) {
  const live = t.status === '进行中', paused = t.status === '暂停', done = t.status === '已完成';
  const cls = live ? 'live' : paused ? 'paused' : done ? 'done' : '';
  const overdue = t.is_overdue && !done ? `<span class="overdue-tag">${icon('warning', 12)} 已超计划时间</span>` : '';
  let liveStrip = '';
  if (live) liveStrip = `<div class="em-live-strip"><span class="live-dot"></span> 正在加工第 ${t.seq}/${t.process_count} 道工序「${esc(t.process_name)}」${t.actual_start ? ` · 开始于 ${fmtShortDT(t.actual_start)}` : ''}</div>`;
  else if (paused) liveStrip = `<div class="em-live-strip" style="background:#fff7e6;color:#b45309">${icon('pause', 12)} 加工已暂停 · 已完成 ${t.actual_qty}/${t.planned_qty} 件，请继续加工或报工</div>`;

  let actions = '';
  if (done) {
    actions = `<div class="em-actions" style="border-top:0;padding-top:0"><span style="font-size:12px;color:#067647;display:inline-flex;align-items:center;gap:5px">${icon('circleCheck', 14)} 本工序已完成 · 实际完成 ${t.actual_qty}/${t.planned_qty} 件${t.actual_end ? ` · ${fmtShortDT(t.actual_end)}` : ''}</span></div>`;
  } else if (live) {
    actions = `<div class="em-actions">
      <button type="button" class="btn btn-primary btn-main" onclick="App.openEmpReportModal(${t.id})">${icon('flag', 16)} 报工 / 完工</button>
      <button type="button" class="btn btn-white" onclick="App.empTaskAction(${t.id}, 'pause', this)">${icon('pause', 15)} 暂停</button>
      <button type="button" class="link-btn" onclick="App.openEmpIncidentModal(${t.id})">${icon('warning', 14)} 异常上报</button>
    </div>`;
  } else if (paused) {
    actions = `<div class="em-actions">
      <button type="button" class="btn btn-primary btn-main" onclick="App.empTaskAction(${t.id}, 'resume', this)">${icon('play', 16)} 继续加工</button>
      <button type="button" class="btn btn-white" onclick="App.openEmpReportModal(${t.id})">${icon('flag', 15)} 直接报工</button>
      <button type="button" class="link-btn" onclick="App.openEmpIncidentModal(${t.id})">${icon('warning', 14)} 异常上报</button>
    </div>`;
  } else {
    actions = `<div class="em-actions">
      <button type="button" class="btn btn-primary btn-main" onclick="App.empTaskAction(${t.id}, 'start', this)">${icon('play', 16)} 开始加工</button>
      <button type="button" class="btn btn-white" onclick="App.openEmpReportModal(${t.id})">${icon('flag', 15)} 报工</button>
      <button type="button" class="link-btn" onclick="App.openEmpIncidentModal(${t.id})">${icon('warning', 14)} 异常上报</button>
    </div>`;
  }

  return `<article class="em-task ${cls}" data-task="${t.id}">
    <div class="em-task-top">
      <span class="seq-pill">第 ${t.seq}/${t.process_count} 道工序</span>
      ${scheduleStatusBadge(t.status)}
      ${overdue}
      <span style="margin-left:auto;font-size:11px;color:var(--muted)">优先级 ${esc(t.order_priority || '中')}</span>
    </div>
    <div class="em-task-order"><b>${esc(t.order_no)}</b><span>${esc(t.customer)} · 交期 ${dateCN(t.due_date)}</span></div>
    <div class="em-task-title">
      <h4>${esc(t.product_name)} <small>${live ? '正在加工：' : paused ? '已暂停：' : '工序：'}${esc(t.process_name)}</small></h4>
      <span class="machine-tag">${icon('machines', 13)} ${esc(machine ? machine.code : (t.machine_code || '—'))} ${esc(machine ? machine.name : (t.machine_name || ''))}</span>
    </div>
    ${liveStrip}
    <div class="em-nums">
      <div><span>计划数量</span><b>${t.planned_qty}</b></div>
      <div><span>已加工</span><b class="orange">${t.actual_qty}</b></div>
      <div><span>合格</span><b class="green">${t.good_qty}</b></div>
      <div><span>不良</span><b class="${t.defect_qty > 0 ? 'red' : ''}">${t.defect_qty}</b></div>
    </div>
    <div class="em-progress-row">
      <div class="progress ${done ? 'green' : live ? 'orange' : ''}"><i style="width:${t.progress_pct}%"></i></div>
      <b>${t.progress_pct}%</b>
      <span>剩余 ${t.remaining_qty} 件</span>
    </div>
    <div class="em-time">${icon('clock', 13)} 计划时间：<b>${fmtShortDT(t.planned_start)} → ${fmtShortDT(t.planned_end)}</b>${overdue}</div>
    ${actions}
  </article>`;
}

function empMachineCardHtml(m) {
  const tasks = [...(m.tasks || [])].sort((a, b) => (EMP_SCHED_WEIGHT[a.status] ?? 9) - (EMP_SCHED_WEIGHT[b.status] ?? 9) || String(a.planned_start).localeCompare(String(b.planned_start)));
  const doneToday = m.completed_today || [];
  const taskHtml = tasks.length
    ? tasks.map(t => empTaskHtml(t, m)).join('')
    : `<div class="em-empty-task">${icon('circleCheck', 24)}<div><b>这台机台暂无待完成的加工任务</b><span>${doneToday.length ? `今日已完成 ${doneToday.length} 项任务` : '管理员排产后，任务会自动出现在这里'}</span></div></div>`;
  const doneHtml = doneToday.length
    ? `<div class="em-done-row" style="flex-wrap:wrap">${doneToday.map(t => `<span style="display:inline-flex;align-items:center;gap:4px">${icon('circleCheck', 12)} ${esc(t.order_no)} · ${esc(t.process_name)} ${t.actual_qty}/${t.planned_qty} 件</span>`).join('')}</div>`
    : '';
  return `<section class="em-card" data-machine-card="${m.id}">
    <div class="em-head">
      <div class="em-info">
        <b>${esc(m.code)}</b>
        <span class="em-name">${esc(m.name)}</span>
        <span class="type-tag">${esc(m.type)}</span>
        <span class="em-status"><span class="dot ${esc(m.status)}"></span>${esc(m.status)}</span>
      </div>
      <span class="machine-tag">${icon('machines', 13)} ${tasks.length ? `待完成 ${tasks.length} 项` : '暂无任务'}${m.location ? ' · ' + esc(m.location) : ''}</span>
    </div>
    <div class="em-task-list">${taskHtml}${doneHtml ? `<div style="margin-top:2px">${doneHtml}</div>` : ''}</div>
  </section>`;
}

function empTabBodyHtml(ws) {
  const tab = state.empTab;
  if (tab === 'machines') {
    if (!ws.machines.length) {
      return `<div class="emp-empty">${icon('machines', 30)}<div style="margin-top:8px;font-weight:700;color:var(--ink-2)">还没有机台被安排给您</div><div style="margin-top:4px;font-size:12px">请联系管理员在「员工与工牌」中为您授权操作机台，排产后任务会自动显示。</div></div>`;
    }
    return `<div class="emp-section-head"><h3>${icon('machines', 18)} 我被安排的机台与加工任务</h3><span>共 ${ws.machines.length} 台机台 · ${ws.summary.active_task_count} 项待完成</span></div>
      ${ws.machines.map(empMachineCardHtml).join('')}`;
  }
  if (tab === 'tasks') {
    const active = ws.tasks.filter(t => t.status !== '已完成').sort((a, b) => (EMP_SCHED_WEIGHT[a.status] ?? 9) - (EMP_SCHED_WEIGHT[b.status] ?? 9) || String(a.planned_start).localeCompare(String(b.planned_start)));
    const done = ws.tasks.filter(t => t.status === '已完成');
    const listHtml = [...active, ...done];
    if (!listHtml.length) return `<div class="emp-empty">${icon('circleCheck', 30)}<div style="margin-top:8px;font-weight:700;color:var(--ink-2)">当前没有分配给您的加工任务</div><div style="margin-top:4px;font-size:12px">待管理员完成排产后，任务会第一时间出现在这里。</div></div>`;
    return `<div class="emp-section-head"><h3>${icon('layers', 18)} 我的全部任务</h3><span>待完成 ${active.length} 项 · 今日已完成 ${done.length} 项</span></div>
      ${listHtml.map(t => `<div class="em-card" style="padding:13px 14px 0;margin-bottom:13px">${empTaskHtml(t)}</div>`).join('')}`;
  }
  // reports
  const reports = ws.reports || [];
  const todayReports = reports.filter(r => String(r.reported_at || '').slice(0, 10) === ws.today);
  const todayGood = todayReports.reduce((s, r) => s + Number(r.good_qty || 0), 0);
  const todayDefect = todayReports.reduce((s, r) => s + Number(r.defect_qty || 0), 0);
  const todayQty = todayGood + todayDefect;
  const listHtml = reports.length ? `<div class="emp-report-list">${reports.map(r => `<div class="emp-report-item">
      <div class="emp-report-main">
        <b>${esc(r.order_no)} · ${esc(r.product_name)}</b>
        <span>${esc(r.process_name || '—')} · ${esc(r.machine_code || '—')}${r.defect_reason ? ` · 不良原因：${esc(r.defect_reason)}` : ''}${r.note ? ` · ${esc(r.note)}` : ''}</span>
      </div>
      <div class="emp-report-nums"><div>合格 <b>${r.good_qty}</b>${r.defect_qty > 0 ? ` / 不良 <em>${r.defect_qty}</em>` : ''}</div><div>共 ${r.qty} 件</div></div>
      <div class="emp-report-time">${fmtShortDT(r.reported_at)}</div>
    </div>`).join('')}</div>`
    : `<div class="emp-empty">${icon('activity', 30)}<div style="margin-top:8px;font-weight:700;color:var(--ink-2)">还没有报工记录</div><div style="margin-top:4px;font-size:12px">开始加工并提交报工后，记录会显示在这里。</div></div>`;
  return `<div class="emp-section-head"><h3>${icon('activity', 18)} 我的报工记录</h3><span>今日报工 ${todayQty} 件 · 合格 ${todayGood}${todayDefect > 0 ? ` · 不良 ${todayDefect}` : ''}</span></div>
    ${listHtml}`;
}

function renderEmployeeApp(preserveScroll = false) {
  const root = $('#emp-root');
  const ws = state.empWs;
  if (!root || !ws) return;
  const y = preserveScroll ? window.scrollY : 0;
  const emp = ws.emp, sum = ws.summary;
  const company = state.meta.company_name || '鼎峰精密制造有限公司';
  const tab = state.empTab;
  const tabBtn = (key, ic, label, count) => `<button type="button" class="${tab === key ? 'active' : ''}" onclick="App.empSwitchTab('${key}')">${icon(ic, 14)} ${label}${count != null ? `<em>${count}</em>` : ''}</button>`;
  const initialTip = emp.must_change_password && emp.initial_password
    ? `<span class="shift-pill" style="background:rgba(249,115,22,.24);color:#ffd2a8;border-color:transparent" title="建议登录后在账号菜单中修改密码">${icon('lock', 12)} 初始密码 ${esc(emp.initial_password)}</span>`
    : '';
  const activeCount = sum.active_task_count;
  root.innerHTML = `<div class="emp-app-bg">
    <header class="emp-header">
      <div class="emp-brand"><div class="brand-mark"><span>泽</span></div><div class="eb-text"><b>${esc(systemName())}</b><span>${esc(company)} · 员工工作台</span></div></div>
      <div class="emp-header-right">
        <div class="emp-date">${icon('calendar', 14)} ${fullDateCN()}</div>
        <button type="button" class="emp-user-chip" onclick="App.openProfileMenu()">${avatarHtml(emp.name)}<div><b>${esc(emp.name)}</b><span>${esc(emp.emp_no)} · ${esc(emp.position)}</span></div>${icon('chevronDown', 13)}</button>
      </div>
    </header>
    ${state.user?.demo_mode ? `<div class="demo-session-banner emp-demo-banner">${icon('sparkles', 16)}<div><b>演示模式 · 独立演示数据</b><span>当前用默认演示数据学习操作，排产、报工等操作都不会影响正式数据；退出后重新从「演示账号」登录即可恢复默认演示数据。</span></div></div>` : ''}
    <main class="emp-main">
      <section class="emp-hero">
        <div class="emp-hero-left">
          <div class="eyebrow">EMPLOYEE WORKSPACE · 我的加工任务</div>
          <h1>${greetingEmployee()}，${esc(emp.name)}</h1>
          <p>${activeCount > 0
            ? `系统已为您安排 <b>${sum.machine_count}</b> 台机台、<b>${activeCount}</b> 项待完成工序${sum.in_progress_count > 0 ? `，其中 <b>${sum.in_progress_count}</b> 项正在加工` : ''}${sum.paused_count > 0 ? `，<b>${sum.paused_count}</b> 项已暂停` : ''}。请按下方任务顺序开始作业。`
            : '今天暂时没有安排给您的待完成加工任务，可以稍后刷新查看，或联系班组长确认排产。'}</p>
          <div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:11px">
            <span class="shift-pill">${icon('clock', 12)} ${esc(emp.shift)}</span>
            <span class="shift-pill">${icon('user', 12)} ${esc(emp.emp_no)} · ${esc(emp.username)}</span>
            ${initialTip}
          </div>
        </div>
        <div class="emp-hero-side">
          <button type="button" class="btn btn-white btn-sm" onclick="App.empRefresh()">${icon('refresh', 15)} 刷新任务</button>
          <button type="button" class="btn btn-white btn-sm" onclick="App.openEmpIncidentModal()">${icon('warning', 15)} 异常上报</button>
          <div class="emp-mini-stats">
            <div><b>${sum.machine_count}</b><span>安排机台</span></div>
            <div><b>${sum.active_task_count}</b><span>待完成工序</span></div>
            <div><b>${sum.in_progress_count}</b><span>正在加工</span></div>
            <div><b>${sum.completed_today_count}</b><span>今日已完成</span></div>
          </div>
        </div>
      </section>
      <div class="emp-tabs" id="emp-tab-desktop">
        ${tabBtn('machines', 'machines', '按机台查看', ws.machines.length)}
        ${tabBtn('tasks', 'layers', '全部任务', activeCount)}
        ${tabBtn('reports', 'activity', '我的报工', (ws.reports || []).length)}
        <button type="button" onclick="App.openEmpIncidentModal()">${icon('warning', 14)} 异常上报</button>
      </div>
      <div id="emp-tab-body">${empTabBodyHtml(ws)}</div>
      ${ws.generated_at ? `<div style="text-align:center;font-size:11px;color:var(--muted-2);margin-top:22px">数据更新于 ${fmtShortDT(ws.generated_at)} · 扫码登录免密进入</div>` : ''}
    </main>
    <nav class="emp-bottom-nav" id="emp-bottom-nav">
      <button type="button" class="${tab === 'machines' ? 'active' : ''}" onclick="App.empSwitchTab('machines')">${icon('machines', 20)}<span>机台任务</span></button>
      <button type="button" class="${tab === 'tasks' ? 'active' : ''}" onclick="App.empSwitchTab('tasks')">${icon('layers', 20)}<span>全部任务${activeCount > 0 ? ` (${activeCount})` : ''}</span></button>
      <button type="button" class="${tab === 'reports' ? 'active' : ''}" onclick="App.empSwitchTab('reports')">${icon('activity', 20)}<span>我的报工</span></button>
      <button type="button" onclick="App.openEmpIncidentModal()">${icon('warning', 20)}<span>异常上报</span></button>
    </nav>
  </div>`;
  if (preserveScroll) window.scrollTo({ top: y });
  else window.scrollTo({ top: 0 });
}

/* ---------------------------- 开始 / 暂停 / 继续 ---------------------------- */
async function empTaskAction(scheduleId, action, btn) {
  const labels = { start: '开始加工…', pause: '暂停中…', resume: '继续中…' };
  const okMsgs = { start: '已开始加工，请按工艺要求作业', pause: '加工已暂停，可稍后继续', resume: '已继续加工' };
  setBtnLoading(btn, true, labels[action] || '处理中…');
  try {
    await api(`/api/employee/schedules/${scheduleId}/${action}`, { method: 'POST', body: {} });
    toast(okMsgs[action] || '操作成功');
    await loadEmployeeWorkspace(true);
  } catch (err) {
    toast(err.message, 'error', 4200);
    setBtnLoading(btn, false);
    await loadEmployeeWorkspace(true);
  }
}

/* ---------------------------- 报工弹窗 ---------------------------- */
function openEmpReportModal(scheduleId) {
  const ws = state.empWs;
  const t = ws?.tasks.find(x => x.id === scheduleId);
  if (!t) { toast('任务信息已更新，请刷新后重试', 'warning'); return; }
  if (t.status === '已完成') { toast('该工序已全部完成，无需重复报工', 'info'); return; }
  const remaining = Math.max(0, Number(t.remaining_qty ?? (t.planned_qty - t.actual_qty)));
  const alreadyGood = Number(t.actual_qty) > 0;
  const body = `<form id="emp-report-form" class="modal-form" onsubmit="App.submitEmpReport(event, ${t.id})">
    <div class="form-error" id="emp-report-error"></div>
    <div class="route-card" style="background:#fffbf7;border-color:#fed7aa">
      <div class="route-head"><b class="mono">${esc(t.order_no)}</b><span class="tag">第 ${t.seq}/${t.process_count} 道工序</span>${t.actual_qty > 0 ? '<span class="tag orange">已部分完成</span>' : ''}</div>
      <div class="route-meta" style="margin-bottom:0"><span>${icon('box', 13)} ${esc(t.product_name)} × ${t.planned_qty} 件</span><span>${icon('tool', 13)} ${esc(t.process_name)} · ${esc(t.machine_code || '')}</span></div>
    </div>
    <div class="em-nums" style="margin-bottom:0">
      <div><span>计划数量</span><b>${t.planned_qty}</b></div>
      <div><span>已加工</span><b class="orange">${t.actual_qty}</b></div>
      <div><span>待完成</span><b>${remaining}</b></div>
      <div><span>已合格</span><b class="green">${t.good_qty}</b></div>
    </div>
    <div class="form-grid">
      <div class="field"><label>本次合格数量（件） <span class="req">*</span></label><input class="inp" id="rep-good" name="good_qty" type="number" min="0" max="${remaining}" step="1" value="${remaining}" inputmode="numeric" oninput="App.empReportCalc(${remaining})" required><span class="hint">默认填入剩余全部数量，可改为本次实际完成的合格数（支持分批报工）</span></div>
      <div class="field"><label>本次不良数量（件）</label><input class="inp" id="rep-defect" name="defect_qty" type="number" min="0" max="${remaining}" step="1" value="0" inputmode="numeric" oninput="App.empReportCalc(${remaining})"><span class="hint">有不良品时请如实填写并选择原因</span></div>
      <div class="field span-2"><label>不良原因（有不良品时必选）</label><select class="sel" name="defect_reason" id="rep-reason" onchange="App.empReportCalc(${remaining})">
        <option value="">请选择不良原因…</option>
        <option>尺寸超差</option><option>表面振纹 / 粗糙度不达标</option><option>毛刺 / 倒角不良</option><option>孔位偏斜 / 攻丝不良</option><option>材料缺陷</option><option>装夹 / 刀具异常</option><option>其他原因</option>
      </select></div>
      <div class="field span-2"><label>报工备注（选填）</label><textarea class="txa" name="note" placeholder="如：本批首件检验结果、剩余件数原因、设备运行情况等" style="min-height:64px"></textarea></div>
    </div>
    <div id="rep-summary" class="rep-summary">本次合计报工 <b>${remaining}</b> 件，完成后本工序剩余 <b>0</b> 件${alreadyGood ? '，将累计完成' : '，将全部完成'}。</div>
    <p class="hint" style="font-size:11.5px;color:var(--muted);line-height:1.6;margin:0">${icon('info', 13)} 本次报工数量会使累计完成数量达到计划数量时，系统会自动完成本工序并流转到下一道工序；整张订单全部工序完成后自动进入「待发货」。</p>
  </form>`;
  openModal({
    title: '工序报工', subtitle: `${t.product_name} · ${t.process_name}`, size: 'md', eyebrow: 'WORK REPORT', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="emp-report-form" class="btn btn-primary btn-lg">${icon('check', 17)} 确认报工</button>`,
  });
}

function empReportCalc(remaining) {
  const gEl = $('#rep-good'), dEl = $('#rep-defect'), reasonEl = $('#rep-reason'), sumEl = $('#rep-summary');
  if (!gEl || !dEl || !sumEl) return;
  const good = Math.max(0, Number(gEl.value) || 0);
  const defect = Math.max(0, Number(dEl.value) || 0);
  const total = good + defect;
  const left = remaining - total;
  const task = state.empWs?.tasks.find(x => x.id === Number($('#emp-report-form')?.dataset.taskId || 0));
  if (defect > 0 && reasonEl) reasonEl.required = true;
  else if (reasonEl) { reasonEl.required = false; }
  if (total > remaining) {
    sumEl.className = 'rep-summary bad';
    sumEl.innerHTML = `本次合计 ${total} 件，已超出待完成数量 ${remaining} 件，请调整合格 / 不良数量。`;
  } else if (left === 0) {
    sumEl.className = 'rep-summary good';
    sumEl.innerHTML = `本次合计报工 <b>${total}</b> 件（合格 ${good}${defect ? ` / 不良 ${defect}` : ''}），提交后本工序将<b>全部完成</b>。`;
  } else {
    sumEl.className = 'rep-summary';
    sumEl.innerHTML = `本次合计报工 <b>${total}</b> 件，完成后本工序剩余 <b>${left}</b> 件，可继续加工后再报工。`;
  }
}

async function submitEmpReport(e, scheduleId) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#emp-report-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } toast(msg, 'error'); };
  if (errEl) errEl.classList.remove('show');
  const good = Number(f.good_qty.value) || 0;
  const defect = Number(f.defect_qty.value) || 0;
  const reason = f.defect_reason.value;
  const note = f.note.value.trim();
  if (!Number.isInteger(good) || !Number.isInteger(defect) || good < 0 || defect < 0) return showErr('合格数量与不良数量必须为非负整数');
  if (good + defect <= 0) return showErr('本次合格数与不良数之和必须大于 0');
  if (defect > 0 && !reason) return showErr('有不良品时请选择不良原因');
  const btn = document.querySelector('button[form="emp-report-form"]');
  setBtnLoading(btn, true, '提交报工中…');
  try {
    const res = await api(`/api/employee/schedules/${scheduleId}/report`, { method: 'POST', body: { good_qty: good, defect_qty: defect, defect_reason: defect > 0 ? reason : '', note } });
    closeTopOverlay();
    if (res.finished) toast(`报工成功，本工序已全部完成（合格 ${res.good_qty} 件${res.defect_qty ? `，不良 ${res.defect_qty} 件` : ''}）`, 'success', 3800);
    else toast(`报工成功：合格 +${good} 件${defect ? `，不良 +${defect} 件` : ''}，累计完成 ${res.actual_qty}/${res.planned_qty} 件`, 'success', 3400);
    await loadEmployeeWorkspace(true);
  } catch (err) {
    showErr(err.message);
    setBtnLoading(btn, false);
  }
}

/* ---------------------------- 员工异常上报 ---------------------------- */
function openEmpIncidentModal(scheduleId = null) {
  const ws = state.empWs;
  let task = null;
  if (scheduleId) task = ws?.tasks.find(x => x.id === scheduleId) || null;
  const active = (ws?.tasks || []).filter(t => t.status !== '已完成');
  const body = `<form id="emp-incident-form" class="modal-form" onsubmit="App.submitEmpIncident(event)">
    <div class="form-error" id="emp-incident-error"></div>
    ${task ? `<div class="route-card" style="background:#fffbf7;border-color:#fed7aa"><div class="route-head"><b class="mono">${esc(task.order_no)}</b><span class="tag">${esc(task.process_name)}</span></div><div class="route-meta" style="margin-bottom:0"><span>${icon('box', 13)} ${esc(task.product_name)} × ${task.planned_qty} 件</span><span>${icon('machines', 13)} ${esc(task.machine_code || '')}</span></div></div>` : ''}
    <div class="form-grid">
      <div class="field"><label>异常类型 <span class="req">*</span></label><select class="sel" name="type">${['设备故障', '质量异常', '物料问题', '工艺问题', '人员安全', '其他'].map(t => `<option>${t}</option>`).join('')}</select></div>
      <div class="field"><label>严重程度</label><select class="sel" name="severity">${['高', '中', '低'].map(t => `<option ${t === '中' ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      ${task ? '' : `<div class="field span-2"><label>关联任务（选填）</label><select class="sel" name="schedule_id"><option value="">不关联具体任务</option>${active.map(t => `<option value="${t.id}">${esc(t.order_no)} · ${esc(t.process_name)} · ${esc(t.machine_code || '')}</option>`).join('')}</select></div>`}
      <div class="field span-2"><label>异常描述 <span class="req">*</span></label><textarea class="txa" name="description" placeholder="请描述发生了什么、在哪个位置、是否影响继续加工…" required style="min-height:96px"></textarea></div>
    </div>
    <p class="hint" style="font-size:11.5px;color:var(--muted);line-height:1.6;margin:0">${icon('info', 13)} 提交后异常会立即出现在管理员的「质量与异常」列表中，并生成异常编号；紧急情况请同时通知班组长。</p>
  </form>`;
  openModal({
    title: '异常上报', subtitle: task ? `${task.order_no} · ${task.process_name} · ${task.machine_code || ''}` : '把现场问题第一时间反馈给生产管理', size: 'md', eyebrow: 'REPORT INCIDENT', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="emp-incident-form" class="btn btn-primary">${icon('send', 16)} 提交上报</button>`,
  });
}

async function submitEmpIncident(e) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#emp-incident-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const description = f.description.value.trim();
  if (!description) return showErr('请填写异常描述');
  const payload = { type: f.type.value, severity: f.severity.value, description };
  if (f.schedule_id && f.schedule_id.value) payload.schedule_id = Number(f.schedule_id.value);
  const btn = document.querySelector('button[form="emp-incident-form"]');
  setBtnLoading(btn, true, '上报中…');
  try {
    const res = await api('/api/employee/incidents', { method: 'POST', body: payload });
    closeTopOverlay();
    toast(`异常已上报（编号 ${res.incident_no}），管理员会尽快处理`, 'success', 3800);
  } catch (err) {
    showErr(err.message);
    setBtnLoading(btn, false);
  }
}
