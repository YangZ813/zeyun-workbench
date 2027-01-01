'use strict';

/* ==========================================================================
   A. 数据驾驶舱
   ========================================================================== */
const FEED_ICON = {
  order: 'orders', schedule: 'schedule', start: 'play', report: 'activity', complete: 'circleCheck',
  shipment: 'shipping', incident: 'warning', quality: 'quality', machine: 'machines', employee: 'employees',
  pause: 'pause', system: 'settings',
};

async function loadDashboard(content, token) {
  const d = await api('/api/dashboard');
  if (state.pageToken !== token) return;
  state.dashData = d;
  updateBell((d.alerts || []).length);
  updateNavBadge('schedule', d.kpis.pending_count);
  ['orders', 'shipping', 'machines', 'employees', 'quality'].forEach(k => updateNavBadge(k, 0));

  const k = d.kpis, f = d.forecast;
  const maxRaw = Math.max(...f.days.map(x => Math.max(x.capacity_hours, x.scheduled_hours)), 1);
  const niceMax = Math.max(20, Math.ceil(maxRaw / 20) * 20);

  const capCols = f.days.map(day => {
    const schedPct = Math.min(100, (day.scheduled_hours / niceMax) * 100);
    const capPct = Math.min(100, (day.capacity_hours / niceMax) * 100);
    const segs = f.types.filter(t => (day.by_type[t] || 0) > 0).map(t =>
      `<span class="cap-seg" style="height:${day.scheduled_hours > 0 ? (day.by_type[t] / day.scheduled_hours) * 100 : 0}%;background:${typeColor(t)}"></span>`
    ).join('');
    const tip = `${day.label} ${day.weekday}｜计划占用 ${day.scheduled_hours}h / 可用产能 ${day.capacity_hours}h｜负荷 ${day.load_pct}%`;
    return `<div class="cap-col" title="${esc(tip)}">
      <div class="cap-num">${day.scheduled_hours > 0 ? day.scheduled_hours + 'h' : '—'}</div>
      <div class="cap-bar-area">
        <div class="cap-cap-line" style="bottom:${capPct}%"></div>
        <div class="cap-bar ${day.scheduled_hours <= 0 ? 'is-zero' : ''}" style="height:${day.scheduled_hours > 0 ? Math.max(5, schedPct) : 0}%">${segs}</div>
      </div>
      <div class="cap-date ${day.is_today ? 'is-today' : ''}">${day.label}<span>${day.weekday}</span></div>
    </div>`;
  }).join('');
  const legend = f.types.map(t => `<span><i style="background:${typeColor(t)}"></i>${esc(t)}</span>`).join('');

  const statusDefs = [['运行', '#12B76A'], ['待机', '#94A3B8'], ['保养', '#F59E0B'], ['维修', '#F04438']];
  const totalM = statusDefs.reduce((s, [n]) => s + (d.machine_counts[n] || 0), 0);
  let acc = 0;
  const stops = statusDefs.map(([n, c]) => {
    const v = d.machine_counts[n] || 0;
    const start = totalM ? (acc / totalM) * 100 : 0;
    acc += v;
    const end = totalM ? (acc / totalM) * 100 : 0;
    return `${c} ${start}% ${end}%`;
  }).join(', ');
  const donutBg = totalM ? `conic-gradient(${stops})` : '#e5e7eb';
  const donutLegend = statusDefs.map(([n, c]) => {
    const v = d.machine_counts[n] || 0;
    return `<div class="donut-legend-row"><i style="background:${c}"></i><span class="dl-name">${n}</span><b>${v}</b><small>${totalM ? Math.round((v / totalM) * 100) : 0}%</small></div>`;
  }).join('');
  const maintMachines = (state.machinesData?.machines || []).filter(m => ['保养', '维修'].includes(m.status));
  const maintNote = statusDefs.filter(([n]) => ['保养', '维修'].includes(n) && (d.machine_counts[n] || 0) > 0)
    .map(([n]) => `${n} ${d.machine_counts[n]} 台`).join(' · ');

  const activeRows = d.active_orders.length ? d.active_orders.map(o => `
    <div class="op-row" onclick="App.openOrderDetail(${o.id})">
      <div class="op-main">
        <div class="op-title"><span class="prio ${esc(o.priority)}"></span><b>${esc(o.order_no)}</b>${orderStatusBadge(o.status)}${o.risk ? `<span class="risk-chip">${icon('warning', 11)} 有风险</span>` : ''}</div>
        <div class="op-sub">${esc(o.customer)} · ${esc(o.product_name)} × ${o.qty} 件${o.current_process ? ` · ${esc(o.current_process.process_name)}` : ''}</div>
      </div>
      <div class="op-progress"><div class="progress"><i style="width:${o.progress_pct}%"></i></div><span>${o.completed_count}/${o.process_count} 道工序 · ${o.progress_pct}%</span></div>
      <div class="op-due"><b>${dateCN(o.due_date)}</b><span class="${o.risk ? 'risk' : ''}">${o.risk ? '有风险' : '交期正常'}</span></div>
    </div>`).join('') : emptyState('orders', '暂无在制订单', '新建订单并完成排产后，会显示在这里。', `<button class="btn btn-primary btn-sm" onclick="App.openOrderModal()">${icon('plus', 15)} 新建订单</button>`);

  const feedRows = d.events.length ? d.events.map(ev => `
    <div class="feed-item">
      <div class="feed-icon ${esc(ev.type)}">${icon(FEED_ICON[ev.type] || 'activity', 16)}</div>
      <div class="feed-body">
        <div class="feed-top"><b>${esc(ev.title)}</b><span class="feed-time">${esc(timeAgo(ev.created_at))}</span></div>
        <p>${esc(ev.detail || '')}</p>
        ${ev.actor ? `<span class="feed-actor">${esc(ev.actor)}</span>` : ''}
      </div>
    </div>`).join('') : emptyState('activity', '暂无动态', '生产过程中的关键操作会记录在这里。');

  const utilRows = d.machine_util.length ? d.machine_util.map(u => `
    <div class="util-row">
      <div class="util-name"><span class="dot ${u.status}"></span><b>${esc(u.code)}</b><span>${esc(u.name)}</span></div>
      <div class="util-bar"><div class="progress ${u.pct >= 85 ? 'green' : ''}"><i style="width:${Math.min(100, u.pct)}%"></i></div></div>
      <div class="util-val">${u.pct}%<small>${u.hours}/${u.capacity}h</small></div>
    </div>`).join('') : '';

  const alertRows = d.alerts.length ? d.alerts.map(a => `
    <button type="button" class="alert-item ${esc(a.level)}" onclick="App.openAlertTarget('${esc(a.page || '')}', ${a.order_id ? Number(a.order_id) : 'null'})">
      <span class="ai-mark"></span>
      <span class="ai-body"><b>${esc(a.title)}</b><span>${esc(a.detail)}</span></span>
      ${icon('chevronRight', 15)}
    </button>`).join('') : emptyState('circleCheck', '暂无风险预警', '交付、设备与质量状态良好。');

  const firstRisk = d.active_orders.find(o => o.risk);
  const alertBanner = k.risk_count > 0 ? `<div class="alert-banner">
    <div class="alert-ico">${icon('warning', 18)}</div>
    <div class="ab-text"><b>${k.risk_count} 个订单存在交付风险，建议优先处理</b><span>${esc(firstRisk ? `${firstRisk.order_no} · ${firstRisk.risk_reason}` : '请前往订单管理查看风险订单')}</span></div>
    <button type="button" class="btn btn-sm btn-white" onclick="App.go('schedule')">进入智能排产 ${icon('arrowRight', 14)}</button>
  </div>` : '';

  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div>
        <div class="eyebrow">OVERVIEW · 生产总览</div>
        <h2>${greetingText()}，${esc(state.user?.name || '管理员')}</h2>
        <p>${esc(d.company_name)} 的实时生产态势。以下是当前订单、设备与交付的关键指标。</p>
      </div>
      <div class="page-head-actions">
        <span class="head-date-chip">${icon('calendar', 15)} ${fullDateCN()}</span>
        <button type="button" class="btn btn-primary" onclick="App.go('schedule')">${icon('sparkles', 17)} 智能排产${k.pending_count > 0 ? ` · ${k.pending_count} 单待排` : ''}</button>
      </div>
    </div>
    ${alertBanner}
    <div class="kpi-grid">
      <div class="kpi-card blue"><div class="kpi-top"><div class="kpi-icon">${icon('orders', 19)}</div><span class="kpi-tag">生产中 ${k.active_production} 单</span></div><div class="kpi-label">在制订单</div><div class="kpi-value">${k.active_orders}<small>单</small></div><div class="kpi-sub">已排产/生产中金额 <b>${fmtMoney(k.active_value)}</b> · 待排产 <b>${k.pending_count}</b> 单</div></div>
      <div class="kpi-card green"><div class="kpi-top"><div class="kpi-icon">${icon('machines', 19)}</div><span class="kpi-tag">实时</span></div><div class="kpi-label">设备实时稼动率</div><div class="kpi-value">${k.running_rate}<small>%</small></div><div class="kpi-sub">运行 <b>${k.running_machines}/${k.total_machines}</b> 台 · 未来7天平均负荷 <b>${k.avg_load}%</b></div></div>
      <div class="kpi-card orange"><div class="kpi-top"><div class="kpi-icon">${icon('activity', 19)}</div><span class="kpi-tag">今日</span></div><div class="kpi-label">今日报工合格数</div><div class="kpi-value">${fmtNum(k.today_good)}<small>件</small></div><div class="kpi-sub">今日不良 <b>${fmtNum(k.today_defect)}</b> 件 · 今日合格率 <b>${k.today_yield}%</b></div></div>
      <div class="kpi-card purple"><div class="kpi-top"><div class="kpi-icon">${icon('target', 19)}</div><span class="kpi-tag ${k.risk_count > 0 ? 'hot' : 'good'}">${k.risk_count > 0 ? k.risk_count + ' 项风险' : '交付正常'}</span></div><div class="kpi-label">交付健康度</div><div class="kpi-value">${k.on_time_rate}<small>%</small></div><div class="kpi-sub">评估 <b>${k.evaluated_orders}</b> 单 · 存在风险 <b>${k.risk_count}</b> 单</div></div>
      <div class="kpi-card cyan"><div class="kpi-top"><div class="kpi-icon">${icon('quality', 19)}</div><span class="kpi-tag good">全周期</span></div><div class="kpi-label">一次交检合格率</div><div class="kpi-value">${k.overall_yield}<small>%</small></div><div class="kpi-sub">累计报工 <b>${fmtNum(k.total_qty)}</b> 件 · 不良 <b>${fmtNum(k.total_defect)}</b> 件</div></div>
    </div>
    <div class="dash-grid">
      <section class="card card-pad">
        <div class="card-head">
          <div><h3>${icon('chart', 18)} 产能负荷预测 <span class="tag blue">未来 7 天</span></h3><p>柱高为每日计划占用工时（按设备类型堆叠），虚线为当日可用产能上限</p></div>
          <div class="cap-head-right"><b>${f.avg_load}%</b><span>平均产能负荷</span></div>
        </div>
        <div class="cap-legend">${legend}</div>
        <div class="cap-chart">
          <div class="cap-axis"><span>${niceMax}h</span><span>${Math.round(niceMax / 2)}h</span><span>0</span></div>
          <div class="cap-cols">${capCols}</div>
        </div>
        <div class="cap-foot"><span>计划占用 <b>${f.total_scheduled}h</b> / 可用产能 <b>${f.total_capacity}h</b></span><span>${icon('info', 13)} 排产时已自动排除保养 / 维修设备</span></div>
      </section>
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('machines', 18)} 设备实时状态</h3><p>全部 ${totalM} 台设备的当前运行状态</p></div><span class="link" onclick="App.go('machines')">设备管理 ${icon('chevronRight', 13)}</span></div>
        <div class="donut-wrap">
          <div class="donut" style="background:${donutBg}"><div class="donut-hole"><b>${totalM}</b><span>台设备</span></div></div>
          <div class="donut-legend">${donutLegend}</div>
        </div>
        ${maintNote ? `<div class="machine-mini-note">${icon('wrench', 14)} <span>当前 <b>${maintNote}</b>，暂不参与自动排产</span></div>` : ''}
      </section>
    </div>
    <div class="dash-grid wide-left">
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('orders', 18)} 订单交付进度</h3><p>按风险与交期排序的在制订单</p></div><span class="link" onclick="App.go('orders')">全部订单 ${icon('chevronRight', 13)}</span></div>
        <div class="order-progress-list">${activeRows}</div>
      </section>
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('activity', 18)} 实时生产动态</h3><p>最近发生的报工、排产与发货事件</p></div></div>
        <div class="feed-list">${feedRows}</div>
      </section>
    </div>
    <div class="dash-grid wide-left">
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('chart', 18)} 设备负荷排行</h3><p>未来 7 天各设备的计划工时占可用产能比例</p></div><span class="card-sub">计划工时 / 可用工时</span></div>
        <div class="util-list">${utilRows || emptyState('machines', '暂无设备', '请先在设备管理中添加设备。')}</div>
      </section>
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('warning', 18)} 风险与异常</h3><p>需要管理员优先关注的事项</p></div>${d.alerts.length ? `<span class="tag red">${d.alerts.length} 条</span>` : ''}</div>
        <div class="alert-list">${alertRows}</div>
      </section>
    </div>
  </div>`;
}

/* ==========================================================================
   B. 订单管理
   ========================================================================== */
const ROUTE_TEMPLATES = {
  standard: [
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
const BASE_MACHINE_TYPES = ['立式加工中心', '卧式加工中心', '龙门精雕', 'FSW搅拌摩擦焊', '铝材下料锯床', '打磨机', '液压整形机', '数控车床', '钻攻中心', '磨床', '质检'];
function machineTypesWith(extra = []) {
  return [...new Set([...BASE_MACHINE_TYPES, ...extra].filter(Boolean))];
}

async function loadOrders(content, token) {
  const data = await api('/api/orders');
  if (state.pageToken !== token) return;
  state.orders = data.orders;
  renderOrdersPage();
}

function ordersFiltered() {
  const q = (state.orderQuery || '').trim().toLowerCase();
  return state.orders.filter(o => {
    if (state.orderFilter !== '全部' && o.status !== state.orderFilter) return false;
    if (!q) return true;
    return [o.order_no, o.customer, o.product_name, o.drawing_no].some(v => String(v || '').toLowerCase().includes(q));
  });
}

function ordersRowsHtml() {
  const rows = ordersFiltered();
  if (!rows.length) return `<tr><td colspan="7">${emptyState('orders', '没有符合条件的订单', '换个筛选条件或搜索关键词试试，也可以新建一张订单。', `<button class="btn btn-primary btn-sm" onclick="App.openOrderModal()">${icon('plus', 15)} 新建订单</button>`)}</td></tr>`;
  return rows.map(o => {
    const canSchedule = ['待排产', '已排产'].includes(o.status);
    const primaryBtn = o.status === '待排产'
      ? `<button type="button" class="btn btn-xs btn-primary" onclick="App.scheduleOrder(${o.id}, this)">${icon('sparkles', 13)} 排产</button>`
      : o.status === '已排产'
        ? `<button type="button" class="btn btn-xs btn-soft" onclick="App.scheduleOrder(${o.id}, this)">重排</button>`
        : o.status === '待发货'
          ? `<button type="button" class="btn btn-xs btn-primary" onclick="App.openShipmentModal(${o.id}, ${o.qty})">发货</button>`
          : '';
    const manualBtn = ['待排产', '已排产', '生产中'].includes(o.status)
      ? `<button type="button" class="btn btn-xs btn-soft" title="指定设备、操作员与计划时间" onclick="App.openManualSchedule(${o.id})">手动排产</button>`
      : '';
    return `<tr>
      <td data-label="订单号"><div class="cell-main"><b class="mono">${esc(o.order_no)}</b><span class="cell-sub">${dateCN(o.created_at)} 创建</span></div></td>
      <td data-label="客户 / 产品"><div class="cell-main"><b>${esc(o.customer)}</b><span class="cell-sub">${esc(o.product_name)}${o.drawing_no ? ' · ' + esc(o.drawing_no) : ''}</span></div></td>
      <td data-label="数量 / 金额"><div class="cell-main"><b>${o.qty} 件</b><span class="cell-sub">${fmtMoneyFull(o.amount)}</span></div></td>
      <td data-label="交期 / 优先级"><div class="cell-main"><b>${esc(o.due_date)}</b><span class="cell-sub"><span class="prio ${esc(o.priority)}">${esc(o.priority)}优先级</span></span></div></td>
      <td data-label="生产进度"><div class="progress-cell"><div class="pc-top"><div class="progress ${o.progress_pct >= 100 ? 'green' : ''}"><i style="width:${o.progress_pct}%"></i></div><span>${o.progress_pct}%</span></div><span>${o.completed_count}/${o.process_count} 道工序${o.current_process ? ` · ${esc(o.current_process.name)}` : o.status === '待排产' ? ' · 尚未排产' : ''}</span></div></td>
      <td data-label="状态">${orderStatusBadge(o.status)}${o.risk ? `<span class="risk-chip" style="margin-left:5px" title="${esc(o.risk_reason)}">${icon('warning', 11)} 有风险</span>` : ''}</td>
      <td data-label="操作" class="td-actions">
        <button type="button" class="icon-btn" title="查看详情" onclick="App.openOrderDetail(${o.id})">${icon('eye', 17)}</button>
        ${primaryBtn}${manualBtn}
      </td>
    </tr>`;
  }).join('');
}

function updateOrdersRows() {
  const tbody = $('#orders-tbody');
  if (tbody) tbody.innerHTML = ordersRowsHtml();
  const count = $('#orders-count');
  if (count) count.textContent = `共 ${ordersFiltered().length} 张订单`;
}
function setOrderFilter(filter) {
  state.orderFilter = filter;
  $$('#order-filter-tabs .filter-tab').forEach(b => b.classList.toggle('active', b.dataset.filter === filter));
  updateOrdersRows();
}
function filterOrders(val) {
  state.orderQuery = val || '';
  updateOrdersRows();
}

function renderOrdersPage() {
  const content = $('#page-content');
  if (!content) return;
  const all = state.orders;
  const counts = { '全部': all.length };
  ['待排产', '已排产', '生产中', '待发货', '已发货'].forEach(s => { counts[s] = all.filter(o => o.status === s).length; });
  const riskCount = all.filter(o => o.risk && o.status !== '已取消').length;
  const sumQty = all.filter(o => !['已发货', '已取消'].includes(o.status)).reduce((s, o) => s + (Number(o.pending_unshipped || 0) || (o.status === '待发货' ? o.qty : 0)), 0);
  const producing = counts['生产中'];
  const tabs = ['全部', '待排产', '已排产', '生产中', '待发货', '已发货'];
  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">ORDERS · 订单管理</div><h2>订单管理</h2><p>从接单、工艺路线配置到生产进度跟踪，所有订单在这里统一管理。</p></div>
      <div class="page-head-actions"><button type="button" class="btn btn-primary" onclick="App.openOrderModal()">${icon('plus', 17)} 新建订单</button></div>
    </div>
    <div class="mini-stats">
      <div class="mini-stat blue"><div class="ms-ico">${icon('orders', 18)}</div><div><b>${all.length}</b><span>全部订单</span></div></div>
      <div class="mini-stat orange"><div class="ms-ico">${icon('sparkles', 18)}</div><div><b>${counts['待排产']}</b><span>待排产订单</span></div></div>
      <div class="mini-stat green"><div class="ms-ico">${icon('activity', 18)}</div><div><b>${producing}</b><span>生产中订单</span></div></div>
      <div class="mini-stat red"><div class="ms-ico">${icon('warning', 18)}</div><div><b>${riskCount}</b><span>存在交付风险</span></div></div>
    </div>
    <section class="card">
      <div class="table-card-head">
        <div class="filter-tabs" id="order-filter-tabs">
          ${tabs.map(t => `<button type="button" class="filter-tab ${state.orderFilter === t ? 'active' : ''}" data-filter="${t}" onclick="App.setOrderFilter('${t}')">${t}<em>${counts[t] || 0}</em></button>`).join('')}
        </div>
        <div class="search-box">${icon('search', 16)}<input id="orders-search" value="${esc(state.orderQuery)}" oninput="App.filterOrders(this.value)" placeholder="搜索订单号 / 客户 / 产品…"></div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>订单号</th><th>客户 / 产品</th><th>数量 / 金额</th><th>交期 / 优先级</th><th>生产进度</th><th>状态</th><th style="text-align:right">操作</th></tr></thead>
          <tbody id="orders-tbody">${ordersRowsHtml()}</tbody>
        </table>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 16px;border-top:1px solid var(--line-2);font-size:12px;color:var(--muted);flex-wrap:wrap">
        <span id="orders-count">共 ${ordersFiltered().length} 张订单</span>
        <span>${icon('info', 13)} 待排产 / 已排产订单可在此直接触发智能排产</span>
      </div>
    </section>
  </div>`;
}

/* ---------------------------- 订单详情抽屉 ---------------------------- */
async function openOrderDetail(id) {
  try {
    const data = await api(`/api/orders/${id}`);
    const o = data.order;
    state.orderDetail = o;
    const riskHtml = o.risk ? `<div class="risk-box">${icon('warning', 17)}<div><b>交付风险：</b>${esc(o.risk_reason)}</div></div>` : '';
    const procHtml = o.processes.map(p => {
      const scs = o.schedules.filter(s => s.process_id === p.id).sort((a, b) => String(a.planned_start).localeCompare(String(b.planned_start)));
      const plannedQty = scs.reduce((sum, s) => sum + (Number(s.planned_qty) || 0), 0);
      const actualQty = scs.reduce((sum, s) => sum + (Number(s.actual_qty) || 0), 0);
      const done = scs.length > 0 && scs.every(s => s.status === '已完成') && plannedQty >= Number(o.qty || 0);
      const curr = scs.find(s => ['进行中', '暂停'].includes(s.status));
      const anyStarted = scs.some(s => s.status !== '待开始' || Number(s.actual_qty) > 0);
      const pct = plannedQty > 0 ? Math.min(100, Math.round((actualQty / plannedQty) * 100)) : 0;
      let badge = '<span class="status-badge neutral">未排产</span>';
      if (scs.length) {
        if (done) badge = scheduleStatusBadge('已完成');
        else if (curr) badge = scheduleStatusBadge(curr.status);
        else if (anyStarted) badge = scheduleStatusBadge('进行中');
        else if (plannedQty < Number(o.qty || 0)) badge = `<span class="tag orange">部分排产 ${plannedQty}/${o.qty}</span>`;
        else badge = scheduleStatusBadge('待开始');
      }
      const lotsHtml = scs.map((sc, idx) => {
        const lotDone = sc.status === '已完成';
        return `<div style="border:1px solid var(--line);background:#f8fafc;border-radius:10px;padding:9px 11px;margin-top:8px">
          <div class="route-meta" style="margin:0 0 6px;flex-wrap:wrap;gap:6px 12px">
            <span><b style="color:var(--ink)">${scs.length > 1 ? `并行批次 ${idx + 1}/${scs.length}` : '排产批次'}</b> · ${sc.planned_qty} 件</span>
            <span>${icon('machines', 13)} ${esc(sc.machine_code || '—')} ${esc(sc.machine_name || '')}</span>
            <span>${icon('user', 13)} ${esc(sc.employee_name || '待指派')}</span>
            <span>${icon('clock', 13)} ${fmtDT(sc.planned_start)} → ${fmtDT(sc.planned_end)}</span>
            ${scheduleStatusBadge(sc.status)}
          </div>
          <div class="route-progress" style="margin:0"><div class="progress ${lotDone ? 'green' : ''}"><i style="width:${sc.progress_pct}%"></i></div><span>完成 <b>${sc.actual_qty}</b>/${sc.planned_qty} 件 · 合格 ${sc.good_qty} · 不良 ${sc.defect_qty}</span></div>
        </div>`;
      }).join('');
      return `<div class="route-item">
        <div class="route-seq ${done ? 'done' : curr ? 'curr' : ''}">${done ? icon('check', 13) : p.seq}</div>
        <div class="route-card">
          <div class="route-head"><b>${esc(p.name)}</b>${p.inspection ? '<span class="tag">质检</span>' : ''}<span class="route-type">${esc(p.machine_type)} · ${p.minutes_per_piece} 分/件 + 单次装夹 ${p.setup_minutes} 分</span>${badge}</div>
          ${scs.length ? `<div class="route-meta" style="margin-bottom:0;flex-wrap:wrap;gap:6px 12px"><span>${scs.length > 1 ? `${icon('layers', 13)} 同型号 ${scs.length} 机并行` : `${icon('layers', 13)} 1 个批次`}</span><span>已排 <b>${plannedQty}</b>/${o.qty} 件</span><span>累计完成 <b>${actualQty}</b> 件</span>${actualQty > 0 ? `<span class="tag green">首件已完工 · 可流转下道</span>` : ''}</div>${lotsHtml}` : `<div class="route-meta" style="margin-bottom:0"><span>尚未安排设备与操作员，可点击「立即智能排产」或「手动排产」</span></div>`}
        </div>
      </div>`;
    }).join('');

    const logsHtml = o.logs.length ? `<div class="timeline">${o.logs.map(l => `<div class="tl-item"><div class="tl-dot ${esc(l.type)}"></div><div class="tl-body"><div class="tl-title"><b>${esc(l.title)}</b><span class="tl-time">${fmtShortDT(l.created_at)}</span></div><p>${esc(l.detail || '')}${l.actor ? ` · ${esc(l.actor)}` : ''}</p></div></div>`).join('')}</div>` : '<p class="muted" style="font-size:12.5px">暂无动态记录</p>';

    const shipHtml = o.shipments.length ? `<div class="drawer-section"><div class="drawer-section-title">发货记录 <span>${o.shipments.length} 条</span></div>${o.shipments.map(sh => `<div class="route-card" style="margin-bottom:8px"><div class="route-head"><b class="mono">${esc(sh.shipment_no)}</b><span class="tag green">已出库</span><span class="route-type">${fmtDT(sh.shipped_at)}</span></div><div class="route-meta" style="margin-bottom:0"><span>${icon('shipping', 13)} ${esc(sh.logistics_company)} ${esc(sh.tracking_no)}</span><span>${icon('user', 13)} ${esc(sh.receiver || '—')} ${esc(sh.phone || '')}</span><span>${sh.qty} 件</span></div></div>`).join('')}</div>` : '';

    const hasWork = o.schedules.some(s => Number(s.actual_qty) > 0 || s.status !== '待开始') || o.shipments.length > 0 || ['已发货', '待发货', '已完成'].includes(o.status);
    let footer = `<button type="button" class="btn btn-soft" data-overlay-close>关闭</button>`;
    if (!hasWork) {
      footer += `<button type="button" class="btn btn-white" onclick="App.openOrderModal(${o.id})">${icon('edit', 15)} 编辑订单</button>`;
    }
    if (['待排产', '已排产', '生产中'].includes(o.status)) footer += `<button type="button" class="btn btn-white" onclick="App.openManualSchedule(${o.id})">${icon('edit', 15)} 手动排产</button>`;
    if (o.status === '待排产') footer += `<button type="button" class="btn btn-primary" onclick="App.scheduleOrder(${o.id}, this)">${icon('sparkles', 16)} 立即智能排产</button>`;
    if (o.status === '已排产') footer += `<button type="button" class="btn btn-soft" onclick="App.scheduleOrder(${o.id}, this)">${icon('refresh', 15)} 重新排产</button>`;
    if (o.status === '待发货') footer += `<button type="button" class="btn btn-primary" onclick="App.openShipmentModal(${o.id}, ${o.qty})">${icon('shipping', 16)} 创建发货单</button>`;
    if (!hasWork && o.status === '待排产') {
      footer += `<button type="button" class="btn btn-danger" style="margin-left:auto" title="删除待排产订单" onclick="App.deleteOrder(${o.id})">${icon('trash', 15)} 删除订单</button>`;
    } else {
      footer += `<button type="button" class="btn btn-danger-solid" style="margin-left:auto" title="作废 / 强制删除订单（需管理员二次确认并写入日志）" onclick="App.voidOrder(${o.id})">${icon('trash', 15)} 作废 / 强制删除</button>`;
    }

    openDrawer({
      eyebrow: `ORDER DETAIL · ${esc(o.customer)}`,
      title: `<span class="mono">${esc(o.order_no)}</span>`,
      subtitle: `${orderStatusBadge(o.status)}<span class="prio ${esc(o.priority)}">${esc(o.priority)}优先级</span>${o.risk ? `<span class="risk-chip">${icon('warning', 11)} 有风险</span>` : ''}`,
      body: `${riskHtml}
        <div class="info-grid">
          <div class="info-cell"><span>客户</span><b>${esc(o.customer)}</b></div>
          <div class="info-cell"><span>产品 / 图号</span><b>${esc(o.product_name)}${o.drawing_no ? ` · ${esc(o.drawing_no)}` : ''}</b></div>
          <div class="info-cell"><span>订单数量</span><b>${o.qty} 件</b></div>
          <div class="info-cell"><span>订单金额</span><b>${fmtMoneyFull(o.amount)}</b></div>
          <div class="info-cell"><span>承诺交期</span><b>${esc(o.due_date)}</b></div>
          <div class="info-cell"><span>排程完工</span><b>${o.planned_end ? fmtDT(o.planned_end) : '待排产'}</b></div>
          <div class="info-cell"><span>创建时间</span><b>${fmtDT(o.created_at)}</b></div>
          <div class="info-cell"><span>当前进度</span><b>${o.completed_count}/${o.process_count} 道 · ${o.progress_pct}%</b></div>
        </div>
        ${o.notes ? `<div class="drawer-section"><div class="drawer-section-title">订单备注</div><div class="route-card" style="font-size:12.5px;color:var(--ink-2);line-height:1.65">${esc(o.notes)}</div></div>` : ''}
        <div class="drawer-section"><div class="drawer-section-title">工艺路线与排产进度 <span>${o.process_count} 道工序</span></div><div class="route-list">${procHtml}</div></div>
        ${shipHtml}
        <div class="drawer-section"><div class="drawer-section-title">订单动态 <span>共 ${o.logs.length} 条</span></div>${logsHtml}</div>`,
      footer,
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteOrder(id) {
  const ok = await confirmDialog({ title: '删除订单', message: '删除后订单及其工艺路线、排程都会被移除，且无法恢复。确定删除吗？', okText: '确认删除', cancelText: '保留订单', danger: true });
  if (!ok) return;
  try {
    await api(`/api/orders/${id}`, { method: 'DELETE' });
    toast('订单已删除');
    closeAllOverlays();
    go(state.page === 'orders' ? 'orders' : state.page);
  } catch (err) { toast(err.message, 'error'); }
}

/* ---------------------------- 订单作废 / 强制删除（管理员二次确认 + 写入日志） ---------------------------- */
function voidOrder(id) {
  const o = (state.orderDetail && state.orderDetail.id === id) ? state.orderDetail : null;
  if (!o) { toast('请先打开订单详情再操作', 'error'); return; }
  const repCount = Number(o.report_count ?? 0);
  const shipCount = Number(o.shipment_count ?? (o.shipments || []).length);
  const body = `<div class="risk-box" style="margin-bottom:14px;background:#fef3f2;border-color:#fecdca;color:#b42318">${icon('warning', 17)}<div><b>高危操作：订单作废后将永久删除，无法恢复</b><br>系统会先校验管理员身份，再清除该订单及其工艺路线、排程、报工记录和发货记录；员工工作台也会同步移除相关任务。操作摘要将写入系统操作日志。</div></div>
    <div class="info-grid" style="margin-bottom:14px">
      <div class="info-cell"><span>订单号</span><b class="mono">${esc(o.order_no)}</b></div>
      <div class="info-cell"><span>当前状态</span><b>${esc(o.status)}</b></div>
      <div class="info-cell"><span>客户 / 产品</span><b>${esc(o.customer)} · ${esc(o.product_name)}</b></div>
      <div class="info-cell"><span>订单数量</span><b>${o.qty} 件</b></div>
      <div class="info-cell"><span>报工记录</span><b>${repCount} 条</b></div>
      <div class="info-cell"><span>发货记录</span><b>${shipCount} 条</b></div>
    </div>
    <form id="void-order-form" class="modal-form" onsubmit="App.submitVoidOrder(event, ${o.id})">
      <div class="form-error" id="void-order-error"></div>
      <div class="field"><label>作废原因（选填）</label><input class="inp" name="reason" maxlength="200" placeholder="例如：客户取消订单 / 重复建单 / 录错数据"></div>
      <div class="field"><label>请输入完整订单号以确认 <span class="req">*</span></label><input class="inp mono" name="confirm_order_no" autocomplete="off" placeholder="${esc(o.order_no)}"></div>
      <div class="field"><label>当前管理员登录密码 <span class="req">*</span></label><input class="inp" name="password" type="password" autocomplete="current-password" placeholder="输入当前登录管理员账号的密码"></div>
      <p class="hint" style="font-size:11.5px;color:var(--muted)">点击下方按钮后还会弹出最终确认框，需要再次确认才会执行作废。</p>
    </form>`;
  openModal({
    title: '作废 / 强制删除订单', subtitle: `${o.order_no} · ${o.customer} · ${o.product_name}`,
    size: 'md', eyebrow: 'VOID ORDER / FORCE DELETE', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="void-order-form" class="btn btn-danger-solid" id="void-order-submit">${icon('trash', 15)} 确认作废并强制删除</button>`,
  });
}

async function submitVoidOrder(e, id) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#void-order-error');
  const o = state.orderDetail && state.orderDetail.id === id ? state.orderDetail : null;
  const orderNo = f.confirm_order_no.value.trim();
  const password = f.password.value;
  const reason = f.reason.value.trim();
  const showErr = msg => { errEl.textContent = msg; errEl.classList.add('show'); };
  if (!o) return showErr('订单信息已失效，请关闭后重新打开订单详情');
  if (!orderNo) return showErr('请输入订单号以确认作废');
  if (orderNo !== o.order_no) return showErr('订单号输入不一致，请核对后重新输入');
  if (!password) return showErr('请输入当前管理员登录密码');
  // 二次确认：在密码与订单号校验通过后，再弹出最终确认框
  const ok = await confirmDialog({
    title: '再次确认：作废并强制删除订单',
    message: `确定将订单 ${o.order_no} 永久作废并强制删除吗？此操作不可恢复，订单的排程、报工记录和发货记录会一并清除。`,
    okText: '确定作废并删除', cancelText: '再想想', danger: true, eyebrow: 'FINAL CONFIRM',
  });
  if (!ok) return;
  const btn = document.querySelector('#void-order-submit');
  setBtnLoading(btn, true, '正在作废…');
  try {
    await api(`/api/orders/${id}/void`, { method: 'POST', body: { password, confirm_order_no: orderNo, reason } });
    toast('订单已作废并强制删除，操作已写入系统日志');
    closeAllOverlays();
    go(state.page || 'orders');
  } catch (err) {
    showErr(err.message);
    toast(err.message, 'error');
  } finally {
    setBtnLoading(btn, false);
  }
}

/* ---------------------------- 新建 / 编辑订单 ---------------------------- */
function procRowsHtml() {
  const types = machineTypesWith(state.orderFormProcesses.map(p => p.machine_type));
  return state.orderFormProcesses.map((p, i) => `<div class="proc-row" data-proc>
    <span class="proc-index">${i + 1}</span>
    <input class="inp proc-name" value="${esc(p.name)}" placeholder="工序名称">
    <select class="inp sel proc-type">${types.map(t => `<option value="${esc(t)}" ${t === p.machine_type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
    <input class="inp proc-min" type="number" step="0.1" min="0" value="${p.minutes_per_piece}">
    <input class="inp proc-setup" type="number" step="1" min="0" value="${p.setup_minutes}">
    <button type="button" class="icon-btn danger" onclick="App.removeProcRow(${i})" title="删除工序">${icon('x', 15)}</button>
  </div>`).join('');
}
function renderProcEditor() {
  const box = $('#proc-rows');
  if (box) box.innerHTML = procRowsHtml();
  const cnt = $('#proc-count');
  if (cnt) cnt.textContent = `共 ${state.orderFormProcesses.length} 道工序`;
}
function syncProcEditorState() {
  const rows = $$('#proc-rows [data-proc]');
  if (!rows.length) return;
  state.orderFormProcesses = rows.map(r => ({
    name: r.querySelector('.proc-name').value.trim(),
    machine_type: r.querySelector('.proc-type').value,
    minutes_per_piece: Number(r.querySelector('.proc-min').value) || 0,
    setup_minutes: Number(r.querySelector('.proc-setup').value) || 0,
  }));
}
function applyRouteTemplate(sel) {
  const key = sel.value;
  if (!key || !ROUTE_TEMPLATES[key]) return;
  state.orderFormProcesses = ROUTE_TEMPLATES[key].map(p => ({ ...p }));
  renderProcEditor();
  toast('已套用工艺模板，可继续微调每道工序', 'info', 2200);
}
function addProcRow() {
  syncProcEditorState();
  state.orderFormProcesses.push({ name: '', machine_type: '立式加工中心', minutes_per_piece: 2, setup_minutes: 15 });
  renderProcEditor();
}
function removeProcRow(idx) {
  syncProcEditorState();
  if (state.orderFormProcesses.length <= 1) { toast('至少需要保留一道工序', 'warning'); return; }
  state.orderFormProcesses.splice(idx, 1);
  renderProcEditor();
}

async function openOrderModal(orderId = null) {
  let order = null;
  if (orderId) {
    try {
      const data = await api(`/api/orders/${orderId}`);
      order = data.order;
    } catch (err) { toast(err.message, 'error'); return; }
  }
  const defaultDue = addDaysStr(todayStr(), 7);
  const initial = order
    ? { customer: order.customer, product_name: order.product_name, drawing_no: order.drawing_no || '', qty: order.qty, unit_price: order.unit_price, due_date: order.due_date, priority: order.priority, notes: order.notes || '', processes: order.processes.map(p => ({ name: p.name, machine_type: p.machine_type, minutes_per_piece: p.minutes_per_piece, setup_minutes: p.setup_minutes })) }
    : { customer: '', product_name: '', drawing_no: '', qty: 100, unit_price: 0, due_date: defaultDue, priority: '中', notes: '', processes: ROUTE_TEMPLATES.standard.map(p => ({ ...p })) };
  state.orderFormProcesses = initial.processes.map(p => ({ ...p }));
  const types = machineTypesWith();
  const body = `<form id="order-form" class="modal-form" onsubmit="App.submitOrder(event, ${orderId || 'null'})">
    <div class="form-error" id="order-form-error"></div>
    <div class="form-grid cols-3">
      <div class="field"><label>客户名称 <span class="req">*</span></label><input class="inp" name="customer" value="${esc(initial.customer)}" placeholder="如：华航精密" required></div>
      <div class="field" style="grid-column:span 2"><label>产品名称 <span class="req">*</span></label><input class="inp" name="product_name" value="${esc(initial.product_name)}" placeholder="如：伺服电机法兰盘" required></div>
      <div class="field"><label>图号 / 料号</label><input class="inp" name="drawing_no" value="${esc(initial.drawing_no)}" placeholder="选填"></div>
      <div class="field"><label>订单数量（件） <span class="req">*</span></label><input class="inp" name="qty" type="number" min="1" step="1" value="${initial.qty}" required oninput="App.updateOrderAmountHint()"></div>
      <div class="field"><label>销售单价（元 / 件）</label><input class="inp" name="unit_price" type="number" min="0" step="0.01" value="${initial.unit_price}" oninput="App.updateOrderAmountHint()"></div>
      <div class="field"><label>承诺交期 <span class="req">*</span></label><input class="inp" name="due_date" type="date" value="${esc(initial.due_date)}" required></div>
      <div class="field span-2"><label>订单优先级</label>
        <div class="prio-options">
          ${['高', '中', '低'].map(p => `<label class="prio-option"><input type="radio" name="priority" value="${p}" ${initial.priority === p ? 'checked' : ''}><span><span class="prio ${p}" style="gap:5px">${p}优先级</span></span></label>`).join('')}
        </div>
      </div>
      <div class="field span-3"><label>订单备注 / 工艺要求</label><textarea class="txa" name="notes" placeholder="如：关键尺寸公差、表面处理、包装要求等">${esc(initial.notes)}</textarea></div>
    </div>
    <div class="fieldset-title">工艺路线</div>
    <div class="field">
      <div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">
        <label style="font-size:12.5px;color:var(--muted)">快速套用模板</label>
        <select class="sel sel-sm" style="width:auto;min-width:190px" id="order-route-template" onchange="App.applyRouteTemplate(this)">
          <option value="">${order ? '自定义路线（不套用模板）' : '选择工艺模板…'}</option>
          <option value="standard">立式加工标准路线（4 道）</option>
          <option value="shaft">轴类车削路线（4 道）</option>
          <option value="plate">板件精雕路线（5 道）</option>
          <option value="weld">铝型材 FSW 焊接路线（5 道）</option>
          <option value="quick">快速加工路线（2 道）</option>
        </select>
        <span class="hint" style="font-size:11.5px;color:var(--muted)">套用模板会覆盖下方已填写的工序</span>
      </div>
    </div>
    <div class="proc-editor">
      <div class="proc-editor-head"><span>#</span><span>工序名称</span><span>设备类型</span><span>单件(分)</span><span>单次装夹(分)</span><span></span></div>
      <div id="proc-rows">${procRowsHtml()}</div>
      <div class="proc-editor-foot">
        <span class="hint"><b id="proc-count">共 ${state.orderFormProcesses.length} 道工序</b> · 单件工时按每件计算，单次装夹时间为该工序开工前一次性装夹、找正与首件调试时间</span>
        <button type="button" class="btn btn-xs btn-soft" onclick="App.addProcRow()">${icon('plus', 13)} 添加工序</button>
      </div>
    </div>
    <div class="hint" style="font-size:11.5px;color:var(--muted);display:flex;align-items:center;gap:6px">${icon('info', 14)} 订单保存后状态为「待排产」，可在订单列表、详情或智能排产页使用「一键智能排产」或「手动排产」。${order ? ' 保存修改会清空已有排程（仅未报工的订单可修改）。' : ''}</div>
  </form>`;
  openModal({
    title: order ? '编辑订单' : '新建订单', subtitle: order ? `修改 ${order.order_no} 的订单信息与工艺路线` : '录入客户需求与工艺路线，保存后即可智能排产',
    size: 'lg', eyebrow: order ? 'EDIT ORDER' : 'NEW ORDER', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="order-form" class="btn btn-primary">${order ? '保存修改' : '创建订单'}</button>`,
    onMount(root) {
      if (order) {
        const sel = $('#order-route-template', root);
        if (sel) sel.options[0].textContent = '自定义路线（选择模板可覆盖）';
      }
      updateOrderAmountHint();
    },
  });
}
function collectProcessesFromForm() {
  const rows = $$('#proc-rows [data-proc]');
  return rows.map(r => ({
    name: r.querySelector('.proc-name').value.trim(),
    machine_type: r.querySelector('.proc-type').value,
    minutes_per_piece: Number(r.querySelector('.proc-min').value) || 0,
    setup_minutes: Number(r.querySelector('.proc-setup').value) || 0,
  }));
}
function updateOrderAmountHint() {
  // 金额提示由后端按数量×单价自动计算，这里无需额外 DOM
}
async function submitOrder(e, orderId = null) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#order-form-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } toast(msg, 'error'); };
  if (errEl) errEl.classList.remove('show');
  const processes = collectProcessesFromForm();
  if (!processes.length) return showErr('请至少配置一道工序');
  for (let i = 0; i < processes.length; i++) {
    if (!processes[i].name || !processes[i].machine_type) return showErr(`第 ${i + 1} 道工序缺少名称或设备类型`);
    if (processes[i].minutes_per_piece < 0 || processes[i].setup_minutes < 0) return showErr(`第 ${i + 1} 道工序的工时不能为负数`);
  }
  const payload = {
    customer: f.customer.value.trim(), product_name: f.product_name.value.trim(), drawing_no: f.drawing_no.value.trim(),
    qty: Number(f.qty.value), unit_price: Number(f.unit_price.value) || 0, due_date: f.due_date.value,
    priority: f.querySelector('input[name="priority"]:checked')?.value || '中', notes: f.notes.value.trim(), processes,
  };
  if (!payload.customer || !payload.product_name) return showErr('请填写客户名称和产品名称');
  if (!(payload.qty > 0)) return showErr('订单数量必须大于 0');
  if (!payload.due_date) return showErr('请选择承诺交期');
  const btn = document.querySelector(`button[form="order-form"]`);
  setBtnLoading(btn, true, orderId ? '保存中…' : '创建中…');
  try {
    if (orderId) await api(`/api/orders/${orderId}`, { method: 'PUT', body: payload });
    else await api('/api/orders', { method: 'POST', body: payload });
    closeAllOverlays();
    toast(orderId ? '订单已更新，需重新排产' : '订单已创建，等待智能排产');
    go('orders');
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.classList.add('show'); }
    toast(err.message, 'error');
  } finally { setBtnLoading(btn, false); }
}

/* ==========================================================================
   C. 智能排产
   ========================================================================== */
async function loadSchedule(content, token) {
  const data = await api(`/api/schedule/board?days=${state.scheduleDays || 10}`);
  if (state.pageToken !== token) return;
  state.scheduleData = data;
  updateNavBadge('schedule', data.stats.pending_count);
  renderSchedulePage();
}

function ganttHtml(board) {
  const rs = parseLocalDT(board.range.start).getTime();
  const re = parseLocalDT(board.range.end).getTime();
  const span = re - rs;
  const days = board.days;
  const pctOf = (t) => ((t - rs) / span) * 100;
  const now = Date.now();
  const nowLine = (now > rs && now < re) ? `<div class="gantt-now" style="left:${pctOf(now).toFixed(3)}%"></div>` : '';
  const todayIdx = days.findIndex(d => d.is_today);
  const todayOverlay = todayIdx >= 0 ? `<div class="gantt-today" style="left:${(todayIdx / days.length) * 100}%;width:${100 / days.length}%"></div>` : '';

  const rows = board.machines.map(m => {
    const items = board.schedules.filter(s => s.machine_id === m.id);
    const blocks = items.map(s => {
      const st = parseLocalDT(s.planned_start).getTime(), en = parseLocalDT(s.planned_end).getTime();
      if (!Number.isFinite(st) || !Number.isFinite(en) || en <= rs || st >= re) return '';
      const left = pctOf(Math.max(st, rs)), right = pctOf(Math.min(en, re));
      const wpct = right - left;
      const width = Math.max(1.2, wpct);
      const c = orderColor(s.order_id);
      const tip = `${s.order_no} · ${s.customer}\n${s.product_name} × ${s.planned_qty} 件\n第 ${s.seq}/${s.process_count} 道：${s.process_name}\n设备 ${s.machine_code} · 操作员 ${s.employee_name || '待指派'}\n计划 ${fmtDT(s.planned_start)} → ${fmtDT(s.planned_end)}\n状态：${s.status} · 完成 ${s.actual_qty}/${s.planned_qty}`;
      // 短任务块在 10 天时间轴里只有十几像素宽，放不下文字时只显示色块，悬停/点击看详情
      const showFull = wpct >= 7.2;
      const showShort = !showFull && wpct >= 3.4;
      const inner = showFull
        ? `<strong>${esc(s.order_no.slice(-6))} · ${esc(s.process_name)}</strong><em>${esc(s.employee_name || '待指派')} · ${s.actual_qty}/${s.planned_qty}</em>`
        : showShort ? `<strong>${esc(s.process_name)}</strong>` : '';
      return `<button type="button" class="gantt-block ${showFull ? '' : showShort ? 'is-compact' : 'is-mini'} ${s.status === '进行中' ? 'is-live' : ''} ${s.status === '已完成' ? 'is-done' : ''}" style="left:${left.toFixed(3)}%;width:${width.toFixed(3)}%;--gb-bg:${c.bg};--gb-border:${c.border};--gb-text:${c.text}" title="${esc(tip)}" aria-label="${esc(tip)}" onclick="App.openScheduleDetail(${s.id})">${inner}</button>`;
    }).join('');
    return `<div class="gantt-row">
      <div class="gantt-machine"><span class="dot ${esc(m.status)}"></span><div class="gm-text"><b>${esc(m.code)}</b><span class="gm-name">${esc(m.name)}</span><em>${esc(m.type)} · ${m.capacity_hours}h/天 · ${esc(m.status)}</em></div></div>
      <div class="gantt-track" style="background-size:${100 / days.length}% 100%">${todayOverlay}${nowLine}${blocks}</div>
    </div>`;
  }).join('');

  const legend = [];
  const seen = new Set();
  for (const s of board.schedules) {
    if (seen.has(s.order_id)) continue;
    seen.add(s.order_id);
    const c = orderColor(s.order_id);
    legend.push(`<button type="button" class="legend-chip" onclick="App.openOrderDetail(${s.order_id})"><i style="background:${c.border}"></i>${esc(s.order_no)} · ${esc(s.customer)}</button>`);
  }
  return `<div class="gantt-scroll"><div class="gantt">
    <div class="gantt-head">
      <div class="gantt-corner">设备 / 日期</div>
      <div class="gantt-days" style="grid-template-columns:repeat(${days.length},1fr)">
        ${days.map(d => `<div class="gantt-day ${d.is_today ? 'is-today' : ''}"><b>${d.month}/${d.day}</b><span>周${d.weekday}${d.is_today ? ' · 今天' : ''}</span></div>`).join('')}
      </div>
    </div>
    <div class="gantt-body">${rows}</div>
  </div></div>
  ${board.schedules.length === 0 ? `<div class="gantt-empty">${icon('calendar', 20)} 排产窗口内还没有排程。点击上方「一键智能排产」由系统自动分配，或点击「手动排产」指定设备、操作员与时间。</div>` : `<div class="gantt-legend">${legend.join('')}<span class="legend-chip" style="cursor:default"><i style="background:#f97316;border-radius:50%"></i>斜纹 = 正在加工</span></div>`}`;
}

function renderSchedulePage() {
  const content = $('#page-content');
  const b = state.scheduleData;
  if (!content || !b) return;
  const st = b.stats;
  const pendingHtml = b.pending_orders.length ? b.pending_orders.map(o => `
    <div class="queue-item ${o.risk ? 'risk' : ''}" data-queue-order="${o.id}">
      <div class="queue-top"><b>${esc(o.order_no)}</b><span class="prio ${esc(o.priority)}">${esc(o.priority)}</span></div>
      <div class="queue-name">${esc(o.customer)} · ${esc(o.product_name)} × ${o.qty}</div>
      <div class="queue-meta"><span>${icon('calendar', 12)} 交期 ${dateCN(o.due_date)}</span><span>${icon('layers', 12)} ${o.process_count} 道工序</span>${o.risk ? `<span class="text-red">${icon('warning', 12)} 交期临近</span>` : ''}</div>
      <div class="queue-foot"><span class="q-hours">预计占用 <b>${o.estimated_hours}h</b></span><div style="display:flex;gap:6px"><button type="button" class="btn btn-xs btn-soft" onclick="App.openManualSchedule(${o.id})">${icon('edit', 12)} 手动排产</button><button type="button" class="btn btn-xs btn-primary" onclick="App.scheduleOrder(${o.id}, this)">${icon('sparkles', 12)} 排产</button></div></div>
    </div>`).join('') : emptyState('circleCheck', '全部订单已排产', '当前没有待排产的订单，新订单创建后会自动进入此队列。');

  const recentHtml = b.recent_logs.length ? b.recent_logs.map(l => `<div class="recent-item"><b>${esc(l.title)} · ${esc(l.actor || '系统')}</b><span>${esc(l.detail)}</span><div style="margin-top:2px">${fmtDT(l.created_at)}</div></div>`).join('') : '<p class="muted" style="font-size:12px">暂无排产记录</p>';

  content.innerHTML = `<div class="page-enter">
    <div class="sched-hero">
      <div class="sched-hero-left">
        <div class="eyebrow">${icon('sparkles', 14)} INTELLIGENT SCHEDULING</div>
        <h2>智能排产引擎</h2>
        <p>基于有限产能自动排程：综合订单交期与优先级，按工艺路线分配设备与具备资质的操作员；支持同型号多机并行，每道工序首件完工即流转下道，并自动避开保养 / 维修设备与设备时段冲突。</p>
        <div class="sched-hero-stats">
          <div class="sh-stat hot"><small>待排产订单</small><b>${st.pending_count}<small>单</small></b></div>
          <div class="sh-stat"><small>可用设备</small><b>${st.available_machines}<small>/ ${st.total_machines} 台</small></b></div>
          <div class="sh-stat"><small>未来 7 天负荷</small><b>${st.load_pct}<small>%</small></b></div>
          <div class="sh-stat"><small>待排预计工时</small><b>${st.pending_hours}<small>h</small></b></div>
        </div>
      </div>
      <div class="sched-hero-right">
        <div class="sched-hero-actions">
          <button type="button" class="btn btn-primary" onclick="App.autoScheduleAll(this)" ${st.pending_count === 0 ? 'disabled' : ''}>${icon('sparkles', 19)} ${st.pending_count === 0 ? '暂无待排订单' : `一键智能排产 (${st.pending_count} 单)`}</button>
          <button type="button" class="btn btn-white sched-manual-btn" onclick="App.openManualSchedule()">${icon('edit', 17)} 手动排产</button>
        </div>
        <div class="hero-tip">${icon('clock', 13)} 新排程将从 ${fmtShortDT(st.next_start)} 开始 · 效率系数 ${st.efficiency}%</div>
      </div>
    </div>
    <div class="sched-grid">
      <div>
        <section class="card gantt-card">
          <div class="card-head">
            <div><h3>${icon('schedule', 18)} 设备排程甘特图 <span class="tag orange">未来 ${b.range.days} 天</span></h3><p>点击任意排程块查看订单、工序、操作员与计划时间；红色虚线为当前时间</p></div>
            <button type="button" class="btn btn-xs btn-soft" onclick="App.refreshPage()">${icon('refresh', 13)} 刷新</button>
          </div>
          ${ganttHtml(b)}
        </section>
        <section class="card card-pad" style="margin-top:16px">
          <div class="card-head">
            <div><h3>${icon('orders', 18)} 待排产订单队列</h3><p>队列按交期与优先级排序，系统会按此顺序依次占用产能</p></div>
            <span class="tag amber">${b.pending_orders.length} 单待排</span>
          </div>
          <div class="queue-list" style="max-height:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px">${pendingHtml}</div>
        </section>
      </div>
      <div class="side-stack" style="display:flex">
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('zap', 18)} 排产引擎规则</h3><p>每一次一键排产都会遵循以下约束</p></div></div>
          <div class="rule-list">
            <div class="rule-item"><div class="rule-num">1</div><div class="rule-body"><b>交期 + 优先级排序</b><span>按「承诺交期 - 优先级加成」先后排入；高优先级订单最多提前 2 天参与排产。</span></div></div>
            <div class="rule-item"><div class="rule-num">2</div><div class="rule-body"><b>有限产能与首件流转</b><span>每台设备按每日可用工时工作；每道工序完成首件后，下道工序即可在空闲的同类型设备上立即开排，无需等待上道整批完工，支持跨天连续加工。</span></div></div>
            <div class="rule-item"><div class="rule-num">3</div><div class="rule-body"><b>人机资质与一人多机</b><span>仅安排给已授权该机台的在职员工；同一员工可同时负责多台设备，不再限制人员时段冲突。</span></div></div>
            <div class="rule-item"><div class="rule-num">4</div><div class="rule-body"><b>同型号多机并行与整单原子性</b><span>同一道工序数量会自动拆分到多台同型号可用设备并行加工；一张订单的所有工序要么全部排入，要么不占用任何产能。</span></div></div>
          </div>
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('clock', 18)} 最近排产记录</h3></div></div>
          <div class="recent-sched">${recentHtml}</div>
        </section>
      </div>
    </div>
  </div>`;
}

async function autoScheduleAll(btn) {
  setBtnLoading(btn, true, '正在智能排产…');
  try {
    const data = await api('/api/schedule/auto', { method: 'POST', body: {} });
    setBtnLoading(btn, false);
    showScheduleResultModal(data.result);
  } catch (err) {
    setBtnLoading(btn, false);
    toast(err.message, 'error');
  }
}

async function scheduleOrder(id, btn) {
  setBtnLoading(btn, true, '排产中…');
  try {
    const data = await api(`/api/orders/${id}/reschedule`, { method: 'POST', body: {} });
    setBtnLoading(btn, false);
    showScheduleResultModal(data.result);
  } catch (err) {
    setBtnLoading(btn, false);
    toast(err.message, 'error', 4200);
  }
}

/* ---------------------------- 手动排产 ---------------------------- */
let manualCtx = null;
function dtLocalValue(value) {
  if (!value) return '';
  if (value instanceof Date) {
    const p = n => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${p(value.getMonth() + 1)}-${p(value.getDate())}T${p(value.getHours())}:${p(value.getMinutes())}`;
  }
  const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : '';
}
function manualStore() {
  const orders = state.orders || [];
  const machines = (state.machinesData && state.machinesData.machines) || [];
  const employees = (state.employeesData && state.employeesData.employees) || [];
  return { orders, machines, employees };
}
function manualDurationInfo(proc, qty) {
  const stats = state.scheduleData?.stats || {};
  const effPct = Number(stats.efficiency) > 0 ? Number(stats.efficiency) : 90;
  const eff = Math.max(0.1, Math.min(1.5, effPct / 100));
  const raw = (Number(proc.setup_minutes) || 0) + (Number(proc.minutes_per_piece) || 0) * qty;
  const minutes = Math.max(15, Math.ceil((raw / eff) / 15) * 15);
  return { effPct, minutes, rawMinutes: raw };
}
function fmtMinutesText(min) {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60), r = m % 60;
  return `${h} 小时${r ? ` ${r} 分钟` : ''}`;
}
function manualOrderOptionsHtml(orders, selectedId) {
  return orders.map(o => `<option value="${o.id}" ${Number(o.id) === Number(selectedId) ? 'selected' : ''}>${esc(o.order_no)} · ${esc(o.product_name)}（${esc(o.customer)} · ${o.qty} 件 · ${esc(o.status)}）</option>`).join('');
}
function manualProcessOptionsHtml(order, selectedId) {
  return order.processes.map(p => {
    const rows = (order.schedules || []).filter(s => s.process_id === p.id);
    const planned = rows.reduce((sum, s) => sum + (Number(s.planned_qty) || 0), 0);
    const qty = Number(order.qty) || 0;
    let tail = ' · 未排产';
    if (rows.length) {
      const left = Math.max(0, qty - planned);
      tail = left > 0 ? ` · 已排 ${planned}/${qty} 件（剩 ${left} 件，${rows.length} 批）` : ` · 已排满 ${planned}/${qty} 件（${rows.length} 批）`;
    }
    return `<option value="${p.id}" ${Number(p.id) === Number(selectedId) ? 'selected' : ''}>${p.seq}. ${esc(p.name)} · ${esc(p.machine_type)}${tail}</option>`;
  }).join('');
}
function manualMachineOptionsHtml(machines, selectedId, preferredType) {
  return machines.map(m => {
    const disabled = ['保养', '维修'].includes(m.status) ? 'disabled' : '';
    const mark = preferredType && m.type === preferredType ? ' ★匹配工序类型' : '';
    return `<option value="${m.id}" ${Number(m.id) === Number(selectedId) ? 'selected' : ''} ${disabled}>${esc(m.code)} ${esc(m.name)} · ${esc(m.type)} · ${esc(m.status)}${disabled ? '（暂不可排）' : ''}${mark}</option>`;
  }).join('');
}
function manualEmployeeOptionsHtml(employees, selectedId, machine, procType) {
  return employees.map(e => {
    const authorized = machine && ((e.machine_ids || []).includes(machine.id) || (e.skills || []).includes(machine.type) || (procType && (e.skills || []).includes(procType)));
    return `<option value="${e.id}" ${Number(e.id) === Number(selectedId) ? 'selected' : ''}>${esc(e.name)}（${esc(e.emp_no)} · ${esc(e.position || '操作工')} · ${esc(e.shift || '')}）${authorized ? ' ★已授权该机台' : ''}</option>`;
  }).join('');
}
function findManualOrder(id) { return (state.orders || []).find(o => o.id === Number(id)); }
function findManualProcess(order, id) { return order ? order.processes.find(p => p.id === Number(id)) : null; }
function findManualSchedules(order, processId) {
  if (!order) return [];
  return (order.schedules || []).filter(s => s.process_id === Number(processId))
    .sort((a, b) => String(a.planned_start).localeCompare(String(b.planned_start)) || a.id - b.id);
}
function manualProcessRemaining(order, processId) {
  if (!order) return 0;
  const planned = findManualSchedules(order, processId).reduce((sum, s) => sum + (Number(s.planned_qty) || 0), 0);
  return Math.max(0, (Number(order.qty) || 0) - planned);
}
function setManualInfo(proc, machine, order, scs) {
  const qtyEl = $('#ms-qty');
  const startEl = $('#ms-start');
  const endEl = $('#ms-end');
  const info = $('#ms-process-info');
  const warn = $('#ms-existing-warn');
  const submit = document.querySelector('button[form="manual-sched-form"]');
  if (info && proc) {
    const qty = Math.max(1, Number(qtyEl?.value) || 1);
    const dur = manualDurationInfo(proc, qty);
    info.innerHTML = `${icon('info', 14)} 第 ${proc.seq} 道「${esc(proc.name)}」要求设备类型：<b>${esc(proc.machine_type)}</b> · 单件 ${proc.minutes_per_piece} 分/件 · 单次装夹 ${proc.setup_minutes} 分<br>本批次计划 ${qty} 件，按效率系数 ${dur.effPct}% 估算加工时长约 <b>${fmtMinutesText(dur.minutes)}</b>${endEl && !endEl.value ? '；结束时间留空时保存将由系统按设备每日可用工时自动推算' : ''}`;
  }
  let blocked = false;
  const rows = Array.isArray(scs) ? scs : [];
  if (warn) {
    if (order && proc && rows.length) {
      const planned = rows.reduce((sum, s) => sum + (Number(s.planned_qty) || 0), 0);
      const remaining = Math.max(0, (Number(order.qty) || 0) - planned);
      warn.style.display = '';
      if (remaining <= 0) {
        blocked = true;
        warn.className = 'risk-box';
        warn.innerHTML = `${icon('warning', 15)}<div>该工序已排满计划数量（已排 ${planned}/${order.qty} 件，共 ${rows.length} 个批次），不能继续新增；如需调整请先在订单详情或甘特图移除未开始的排程批次。</div>`;
      } else {
        warn.className = 'ok-box';
        warn.style.background = '#f6f8fb';
        warn.style.borderColor = 'var(--line)';
        warn.style.color = 'var(--ink-3)';
        warn.innerHTML = `${icon('info', 15)}<div>该工序已有 ${rows.length} 个并行批次，累计已排 <b>${planned}/${order.qty}</b> 件，还可排 <b>${remaining}</b> 件。保存后将作为第 <b>${rows.length + 1}</b> 个并行批次新增，不会覆盖已有排程；可换一台同型号空闲设备实现多机并行。</div>`;
      }
    } else {
      warn.style.display = 'none';
    }
  }
  if (submit) submit.disabled = blocked;
  if (machine && order) {
    const mh = $('#ms-machine-info');
    if (mh) mh.textContent = `${machine.code} ${machine.name} · ${machine.type} · 每日可用 ${machine.capacity_hours} 小时 · 当前 ${machine.status}`;
  }
}
function renderManualForProcess(processId) {
  const orderEl = $('#ms-order'), procEl = $('#ms-process');
  const order = findManualOrder(orderEl?.value);
  if (!order || !procEl) return;
  const proc = findManualProcess(order, processId) || order.processes[0];
  if (!proc) return;
  procEl.innerHTML = manualProcessOptionsHtml(order, proc.id);
  procEl.value = String(proc.id);
  const rows = findManualSchedules(order, proc.id);
  const remaining = manualProcessRemaining(order, proc.id);
  const usedMachineIds = new Set(rows.map(r => Number(r.machine_id)));
  const machineEl = $('#ms-machine');
  const machines = state.machinesData?.machines || [];
  const currentMachineId = machineEl?.value ? Number(machineEl.value) : null;
  const isUsable = m => m && !['保养', '维修'].includes(m.status);
  let machineId = null;
  if (isUsable(machines.find(m => m.id === currentMachineId)) && !usedMachineIds.has(currentMachineId)) machineId = currentMachineId;
  if (!machineId) {
    const preferred = machines.find(m => isUsable(m) && m.type === proc.machine_type && !usedMachineIds.has(m.id))
      || machines.find(m => isUsable(m) && m.type === proc.machine_type)
      || machines.find(m => isUsable(m) && !usedMachineIds.has(m.id))
      || machines.find(isUsable) || machines[0];
    machineId = preferred?.id;
  }
  if (machineEl) { machineEl.innerHTML = manualMachineOptionsHtml(machines, machineId, proc.machine_type); machineEl.value = String(machineId || ''); }
  const machine = machines.find(m => m.id === Number(machineId)) || null;
  const empEl = $('#ms-employee');
  const employees = state.employeesData?.employees || [];
  let empId = empEl ? Number(empEl.value) || null : null;
  if (!empId || !employees.some(e => e.id === Number(empId))) {
    const auth = employees.find(e => machine && ((e.machine_ids || []).includes(machine.id) || (e.skills || []).includes(machine.type)));
    empId = (auth || employees[0])?.id;
  }
  if (empEl) { empEl.innerHTML = manualEmployeeOptionsHtml(employees, empId, machine, proc.machine_type); empEl.value = String(empId || ''); }
  const qtyEl = $('#ms-qty');
  if (qtyEl) qtyEl.value = remaining > 0 ? remaining : 0;
  const startEl = $('#ms-start');
  const endEl = $('#ms-end');
  if (startEl) startEl.value = startEl.value || dtLocalValue(state.scheduleData?.stats?.next_start) || dtLocalValue(new Date());
  if (endEl) endEl.value = '';
  const noteEl = $('#ms-note');
  if (noteEl) noteEl.value = '';
  setManualInfo(proc, machine, order, rows);
}
function nextManualProcess(order) {
  if (!order) return null;
  return order.processes.find(p => manualProcessRemaining(order, p.id) > 0) || order.processes[0];
}
function onManualOrderChange(sel) {
  const order = findManualOrder(sel.value);
  const procEl = $('#ms-process');
  if (!order || !procEl) return;
  const pick = nextManualProcess(order);
  procEl.innerHTML = manualProcessOptionsHtml(order, pick?.id);
  renderManualForProcess(pick?.id);
}
function onManualProcessChange(sel) { renderManualForProcess(Number(sel.value)); }
function onManualMachineChange(sel) {
  const order = findManualOrder($('#ms-order')?.value);
  const proc = findManualProcess(order, $('#ms-process')?.value);
  if (!order || !proc) return;
  const machines = state.machinesData?.machines || [];
  const employees = state.employeesData?.employees || [];
  const machine = machines.find(m => m.id === Number(sel.value)) || null;
  const empEl = $('#ms-employee');
  const currentEmp = empEl ? Number(empEl.value) : null;
  let empId = currentEmp;
  if (!empId || !employees.some(e => e.id === Number(empId))) {
    const auth = employees.find(e => machine && ((e.machine_ids || []).includes(machine.id) || (e.skills || []).includes(machine.type)));
    empId = (auth || employees[0])?.id;
  }
  if (empEl) { empEl.innerHTML = manualEmployeeOptionsHtml(employees, empId, machine, proc.machine_type); empEl.value = String(empId || ''); }
  setManualInfo(proc, machine, order, findManualSchedules(order, proc.id));
}
function onManualQtyChange() {
  const order = findManualOrder($('#ms-order')?.value);
  const proc = findManualProcess(order, $('#ms-process')?.value);
  if (!order || !proc) return;
  const qtyEl = $('#ms-qty');
  const max = manualProcessRemaining(order, proc.id);
  if (qtyEl && max > 0 && Number(qtyEl.value) > max) qtyEl.value = max;
  const machine = (state.machinesData?.machines || []).find(m => m.id === Number($('#ms-machine')?.value)) || null;
  setManualInfo(proc, machine, order, findManualSchedules(order, proc.id));
}
async function openManualSchedule(orderId = null) {
  try {
    const [ordersData, machinesData, employeesData, board] = await Promise.all([
      api('/api/orders'),
      api('/api/machines'),
      api('/api/employees'),
      api(`/api/schedule/board?days=${state.scheduleDays || 10}`),
    ]);
    state.orders = ordersData.orders;
    state.machinesData = machinesData;
    state.employeesData = { ...employeesData, employees: (employeesData.employees || []).filter(e => e.status === '在职') };
    state.scheduleData = board;
  } catch (err) { toast(err.message, 'error'); return; }
  const orders = state.orders.filter(o => ['待排产', '已排产', '生产中'].includes(o.status) && o.processes && o.processes.length);
  if (!orders.length) { toast('当前没有可手动排产的订单（待排产 / 已排产 / 生产中）', 'info'); return; }
  const initialOrderId = orderId && orders.some(o => o.id === Number(orderId)) ? Number(orderId) : orders[0].id;
  const nextStartVal = dtLocalValue(state.scheduleData.stats.next_start || new Date().toISOString());
  const body = `<form id="manual-sched-form" class="modal-form" onsubmit="App.submitManualSchedule(event)">
    <div class="form-error" id="manual-sched-error"></div>
    <div class="ok-box" style="margin-bottom:0;background:#fff8f1;border-color:#fed7aa;color:#9a3412">${icon('info', 17)}<div><b>手动排产（支持多机并行）：</b>可自由指定某位员工在哪台设备上做哪张订单（产品）的哪道工序。同一道工序可分多次保存，拆成多个并行批次到同型号多台设备同时加工；同一员工可同时安排多台机。每次保存只新增批次，不会覆盖已有排程。</div></div>
    <div class="form-grid" style="margin-top:14px">
      <div class="field span-2"><label>订单 / 产品 <span class="req">*</span></label>
        <select class="sel" id="ms-order" name="order_id" onchange="App.onManualOrderChange(this)">${manualOrderOptionsHtml(orders, initialOrderId)}</select>
      </div>
      <div class="field span-2"><label>加工工序 <span class="req">*</span></label>
        <select class="sel" id="ms-process" name="process_id" onchange="App.onManualProcessChange(this)"></select>
      </div>
      <div class="field"><label>操作设备 <span class="req">*</span></label>
        <select class="sel" id="ms-machine" name="machine_id" onchange="App.onManualMachineChange(this)"></select>
        <span class="hint" id="ms-machine-info" style="font-size:11.5px;color:var(--muted)"></span>
      </div>
      <div class="field"><label>操作员 <span class="req">*</span></label>
        <select class="sel" id="ms-employee" name="employee_id"></select>
        <span class="hint" style="font-size:11.5px;color:var(--muted)">★ 已授权此机台或具备对应技能；同一员工可同时操作多台设备</span>
      </div>
      <div class="field"><label>本批次计划数量（件） <span class="req">*</span></label><input class="inp" id="ms-qty" name="planned_qty" type="number" min="1" step="1" value="1" oninput="App.onManualQtyChange()" required></div>
      <div class="field"><label>计划开始时间 <span class="req">*</span></label><input class="inp" id="ms-start" name="planned_start" type="datetime-local" value="${esc(nextStartVal)}" onchange="App.onManualQtyChange()" required></div>
      <div class="field"><label>计划结束时间（选填）</label><input class="inp" id="ms-end" name="planned_end" type="datetime-local" onchange="App.onManualQtyChange()"><span class="hint" style="font-size:11.5px;color:var(--muted)">留空则由系统按单件工时 + 单次装夹时间自动推算（跨班次自动顺延）</span></div>
      <div class="field"><label>排产备注（选填）</label><input class="inp" id="ms-note" name="note" maxlength="200" placeholder="如：加急、首件确认、需使用专用夹具等"></div>
    </div>
    <div id="ms-process-info" class="hint" style="font-size:12px;line-height:1.75;color:var(--ink-3);margin:10px 0 4px;background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:9px 11px"></div>
    <div id="ms-existing-warn" style="display:none;margin-top:8px"></div>
    <p class="hint" style="font-size:11.5px;color:var(--muted);margin:10px 0 0">${icon('info', 13)} 仅校验设备时间冲突，不限制同一员工同时操作多台机；保养 / 维修中的设备暂不可排产。每道工序完成首件后，下道工序即可在空闲的同类型设备上流转加工。手动保存后会立即同步到员工端任务与排程甘特图。</p>
  </form>`;
  openModal({
    title: '手动排产', subtitle: '指定订单 / 产品、工序、设备、操作员、数量与计划时间', size: 'lg', eyebrow: 'MANUAL SCHEDULING', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="manual-sched-form" class="btn btn-primary">${icon('circleCheck', 16)} 保存手动排产</button>`,
    onMount() {
      const procEl = $('#ms-process');
      const order = findManualOrder(initialOrderId);
      if (procEl && order) {
        const pick = nextManualProcess(order);
        const pid = pick?.id;
        procEl.innerHTML = manualProcessOptionsHtml(order, pid);
        if (pid) renderManualForProcess(pid);
      }
    },
  });
}
async function submitManualSchedule(e) {
  e.preventDefault();
  const errEl = $('#manual-sched-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); errEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } toast(msg, 'error'); };
  if (errEl) errEl.classList.remove('show');
  const orderId = Number($('#ms-order')?.value), processId = Number($('#ms-process')?.value);
  const machineId = Number($('#ms-machine')?.value), employeeId = Number($('#ms-employee')?.value);
  const qty = Number($('#ms-qty')?.value);
  const start = $('#ms-start')?.value || '';
  const end = $('#ms-end')?.value || '';
  const note = $('#ms-note')?.value.trim() || '';
  if (!orderId || !processId) return showErr('请选择订单/产品和工序');
  if (!machineId) return showErr('请选择操作设备');
  if (!employeeId) return showErr('请选择操作员');
  if (!(qty > 0)) return showErr('计划数量必须大于 0');
  const order = findManualOrder(orderId);
  if (!order) return showErr('订单不存在或列表已刷新，请关闭后重新打开手动排产');
  const remaining = manualProcessRemaining(order, processId);
  if (remaining <= 0) return showErr('该工序已排满计划数量；如需调整请先在订单详情或甘特图移除未开始的排程批次');
  if (qty > remaining) return showErr(`本工序还可排 ${remaining} 件，本批次计划数量不能超过剩余数量`);
  if (!start) return showErr('请选择计划开始时间');
  if (end && new Date(end).getTime() <= new Date(start).getTime()) return showErr('计划结束时间必须晚于开始时间');
  const btn = document.querySelector('button[form="manual-sched-form"]');
  setBtnLoading(btn, true, '保存中…');
  try {
    const data = await api('/api/schedule/manual', { method: 'POST', body: {
      order_id: orderId, process_id: processId, machine_id: machineId, employee_id: employeeId,
      planned_qty: qty, planned_start: start, planned_end: end, note,
    } });
    toast(`${data.message || '手动排程已保存'}：${data.schedule?.machine_code || ''} · ${data.schedule?.employee_name || ''} · ${data.schedule?.process_name || ''}`, 'success', 3000);
    manualCtx = null;
    closeAllOverlays();
    go(state.page || 'schedule');
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}
async function deleteSchedule(schedId) {
  const ok = await confirmDialog({
    title: '移除排程批次', message: '确定移除该排程批次吗？移除后该批次占用的设备与操作员任务将释放；若该工序仍未排满，订单会回到「待排产」，可继续补排。',
    okText: '确认移除', cancelText: '保留排程', danger: true, eyebrow: 'REMOVE SCHEDULE LOT',
  });
  if (!ok) return;
  try {
    const data = await api(`/api/schedules/${schedId}`, { method: 'DELETE' });
    toast(data.message || '排程已移除', 'success');
    closeAllOverlays();
    go(state.page || 'schedule');
  } catch (err) { toast(err.message, 'error', 4200); }
}

function showScheduleResultModal(result) {
  if (!result) return;
  const orders = result.orders || [], unscheduled = result.unscheduled || [];
  if (!orders.length && !unscheduled.length) { toast('当前没有待排产订单，无需排产', 'info'); return; }
  const ok = orders.length > 0;
  const orderHtml = orders.map(o => `<div class="result-order">
    <div class="result-order-head"><b>${esc(o.order_no)}</b><span class="tag">${esc(o.product_name)} × ${o.qty}</span><span class="tag orange">${o.operations || 0} 道 · ${o.batches || (o.steps || []).length} 批</span>${o.delayed ? `<span class="risk-chip">${icon('warning', 11)} 超出交期 ${o.delay_days} 天</span>` : '<span class="tag green">交期可控</span>'}<span class="r-right">交期 ${esc(o.due_date)}</span></div>
    <div class="result-steps">${(o.steps || []).map(s => `<span class="result-step" title="首件完工：${esc(s.first_piece_end || '—')}">第${s.seq}道 <b>${esc(s.process)}</b>${s.parallel_count > 1 ? ` · 并行${s.parallel_index}/${s.parallel_count}` : ''} · ${s.lot_qty || o.qty}件 ${esc(s.machine)} · ${esc(s.employee)} · ${fmtShortDT(s.start)}→${fmtShortDT(s.end)}${s.manual ? ' · 手动保留' : ''}</span>`).join('')}</div>
  </div>`).join('');
  const unHtml = unscheduled.length ? `<div class="result-unsched"><b>${icon('warning', 14)} 以下 ${unscheduled.length} 张订单未能排入：</b><ul>${unscheduled.map(u => `<li>${esc(u.order_no)}：${esc(u.reason)}</li>`).join('')}</ul></div>` : '';
  openModal({
    title: '排产结果', eyebrow: 'SCHEDULING RESULT', size: 'lg', dismissible: false,
    body: `<div class="result-hero">
        <div class="result-icon ${ok ? '' : 'warn'}">${icon(ok ? 'circleCheck' : 'warning', 30)}</div>
        <h3>${ok ? '智能排产完成' : '本次未能完成排产'}</h3>
        <p>${ok ? `已为 ${orders.length} 张订单生成可执行排程${result.delayed_count ? `，其中 ${result.delayed_count} 张存在延期风险，建议关注` : '，全部满足交期'}。每道工序均按「首件完工即流转」衔接，同型号多机自动并行。` : '请检查设备状态、员工机台授权与手动排程衔接后重试。'}</p>
      </div>
      <div class="result-stats">
        <div class="result-stat"><b>${orders.length}</b><span>已排订单</span></div>
        <div class="result-stat"><b>${result.total_operations || 0}</b><span>排入工序</span></div>
        <div class="result-stat ${result.delayed_count ? 'warn' : ''}"><b>${result.delayed_count || 0}</b><span>延期风险订单</span></div>
        <div class="result-stat ${unscheduled.length ? 'red' : ''}"><b>${unscheduled.length}</b><span>未能排产</span></div>
      </div>
      <div class="hint" style="text-align:center;margin:-4px 0 12px;color:var(--muted)">共生成 ${result.total_batches || orders.reduce((sum, o) => sum + (o.batches || 0), 0)} 个排产批次（含并行批次）</div>
      <div class="result-list">${orderHtml}</div>
      ${unHtml}`,
    footer: `<button type="button" class="btn btn-primary" onclick="App.finishScheduleResult()">查看最新排程 ${icon('arrowRight', 15)}</button>`,
    onClose() {
      if (_scheduleResultGuard) return;
      // 通过 Esc 等方式关闭时，同步关闭可能存在的旧详情抽屉并刷新当前页面数据
      closeAllOverlays();
      if (state.user && state.user.type === 'admin') loadPage(state.page);
    },
  });
}
let _scheduleResultGuard = false;
function finishScheduleResult() {
  _scheduleResultGuard = true;
  closeAllOverlays();
  _scheduleResultGuard = false;
  go(state.page);
}

function openScheduleDetail(schedId) {
  const b = state.scheduleData;
  if (!b) return;
  const s = b.schedules.find(x => x.id === schedId);
  if (!s) return;
  const h = Math.max(0, Math.round((parseLocalDT(s.planned_end) - parseLocalDT(s.planned_start)) / 3600000 * 10) / 10);
  openModal({
    title: `${s.order_no} · 第 ${s.seq}/${s.process_count} 道`,
    subtitle: `${s.customer} · ${s.product_name} × ${s.planned_qty} 件（本批次）`, eyebrow: 'SCHEDULE DETAIL', size: 'md',
    body: `<div class="info-grid" style="margin-bottom:14px">
        <div class="info-cell"><span>工序</span><b>${esc(s.process_name)}</b></div>
        <div class="info-cell"><span>状态</span><b>${scheduleStatusBadge(s.status)}</b></div>
        <div class="info-cell"><span>设备</span><b>${esc(s.machine_code || '—')} · ${esc(s.machine_name || '')}</b></div>
        <div class="info-cell"><span>操作员</span><b>${esc(s.employee_name || '待指派')}${s.employee_no ? `（${esc(s.employee_no)}）` : ''}</b></div>
        <div class="info-cell"><span>计划开始</span><b>${fmtDT(s.planned_start)}</b></div>
        <div class="info-cell"><span>计划完成</span><b>${fmtDT(s.planned_end)}</b></div>
        <div class="info-cell"><span>计划占用</span><b>${h} 小时（跨天按设备班次顺延）</b></div>
        <div class="info-cell"><span>优先级 / 交期</span><b>${esc(s.order_priority)}优先级 · ${esc(s.due_date)}</b></div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;margin-bottom:7px;font-size:12px;color:var(--muted)"><span>加工进度</span><b style="margin-left:auto;color:var(--ink)">${s.actual_qty}/${s.planned_qty} 件 · 合格 ${s.good_qty} · 不良 ${s.defect_qty}</b></div>
      <div class="progress lg ${s.status === '已完成' ? 'green' : ''}"><i style="width:${s.progress_pct}%"></i></div>
      ${s.is_overdue ? `<div class="risk-box" style="margin-top:14px">${icon('warning', 16)}<div>该工序已超过计划完成时间，当前完成 ${s.actual_qty}/${s.planned_qty} 件，请关注进度。</div></div>` : ''}
      ${s.status === '待开始' ? `<div class="ok-box" style="margin-top:14px;background:#f6f8fb;border-color:var(--line);color:var(--ink-3)">${icon('info', 16)}<div>操作员可在员工工作台点击「开始加工」，开始后订单会自动进入「生产中」状态。同一工序可能存在多个并行批次，本批次仅代表其中一台设备的加工任务；首件完工后下道工序即可流转。</div></div>` : ''}`,
    footer: `${(s.status === '待开始' && Number(s.actual_qty) === 0) ? `<button type="button" class="btn btn-outline-danger foot-left" onclick="App.deleteSchedule(${s.id})">${icon('trash', 14)} 移除排程</button>` : ''}<button type="button" class="btn btn-soft" data-overlay-close>关闭</button><button type="button" class="btn btn-primary" onclick="App.openOrderFromSchedule(${s.order_id})">查看订单详情 ${icon('arrowRight', 14)}</button>`,
  });
}
function openOrderFromSchedule(orderId) {
  closeAllOverlays();
  loadPage('orders').then(() => openOrderDetail(orderId));
}