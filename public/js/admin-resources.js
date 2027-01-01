'use strict';

/* ==========================================================================
   D. 设备管理
   ========================================================================== */
async function loadMachines(content, token) {
  const data = await api('/api/machines');
  if (state.pageToken !== token) return;
  state.machinesData = data;
  renderMachinesPage();
}
async function refreshMachinesData() {
  state.machinesData = await api('/api/machines');
}
function machineCurrentProduct(task) {
  return task ? `${task.order_no} · ${task.process_name}` : '';
}
function renderMachinesPage() {
  const content = $('#page-content');
  const d = state.machinesData;
  if (!content || !d) return;
  const s = d.summary;
  const cards = d.machines.length ? d.machines.map(m => {
    const t = m.current_task, n = m.next_task;
    const taskHtml = t
      ? `<div class="mc-task has-task"><div class="mc-task-head"><span class="live-dot"></span> ${t.status === '暂停' ? '已暂停加工' : '正在加工'}</div><b>${esc(t.order_no)}</b><p>${esc(t.product_name)} · 第 ${t.seq}/${t.process_count} 道 ${esc(t.process_name)}</p><div class="mc-task-meta"><span>${esc(t.employee_name || '—')}</span><span>${t.actual_qty}/${t.planned_qty} 件</span></div><div class="progress sm ${t.status === '暂停' ? '' : 'green'}"><i style="width:${t.progress_pct}%"></i></div></div>`
      : n
        ? `<div class="mc-task"><div class="mc-task-head" style="color:var(--ink-3)">${icon('clock', 12)} 下一排程任务</div><b>${esc(n.order_no)} · ${esc(n.process_name)}</b><div class="mc-idle" style="text-align:left;margin-top:3px"><span>${fmtShortDT(n.planned_start)} 开始 · ${esc(n.employee_name || '待指派')} · ${n.planned_qty} 件</span></div></div>`
        : `<div class="mc-task"><div class="mc-idle">${icon('machines', 22)}<br>暂无排产任务<br><span>排产后会自动显示当前加工内容</span></div></div>`;
    const nextMaint = m.next_maintenance || '—';
    return `<section class="machine-card ${MACHINE_STATUS_CLASS[m.status] || 's-idle'}" data-machine="${m.id}">
      <div class="mc-top"><div class="mc-code"><span class="dot ${esc(m.status)}"></span><b>${esc(m.code)}</b>${statusBadge(m.status, MACHINE_STATUS_TONE)}</div><button type="button" class="icon-btn" title="编辑设备" onclick="App.openMachineModal(${m.id})">${icon('edit', 16)}</button></div>
      <h3>${esc(m.name)}</h3>
      <p class="mc-type">${esc(m.type)}${m.brand_model ? ' · ' + esc(m.brand_model) : ''}${m.location ? ' · ' + esc(m.location) : ''}</p>
      <div class="mc-specs"><div><span>每日工时</span><b>${m.capacity_hours} h</b></div><div><span>小时费率</span><b>¥${fmtNum(m.hourly_rate)}</b></div><div><span>7日负荷</span><b>${m.util_7d}%</b></div></div>
      <div class="progress ${m.util_7d > 100 ? 'red' : m.util_7d >= 85 ? 'green' : ''}"><i style="width:${Math.min(100, m.util_7d)}%"></i></div>
      ${taskHtml}
      <div class="mc-foot"><span title="下次保养日期">${icon('wrench', 13)} 下次保养 ${esc(nextMaint)}</span><button type="button" class="btn btn-xs btn-soft" onclick="App.go('schedule')">查看排程</button></div>
    </section>`;
  }).join('') : `<div style="grid-column:1/-1">${emptyState('machines', '还没有设备', '添加第一台 CNC 设备后，智能排产引擎才能开始分配产能。', `<button class="btn btn-primary btn-sm" onclick="App.openMachineModal()">${icon('plus', 15)} 新增设备</button>`)}</div>`;

  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">MACHINES · 设备管理</div><h2>设备管理</h2><p>维护设备产能、运行状态与保养计划。状态为「保养 / 维修」的设备会自动从排产可用产能中剔除。</p></div>
      <div class="page-head-actions"><button type="button" class="btn btn-primary" onclick="App.openMachineModal()">${icon('plus', 17)} 新增设备</button></div>
    </div>
    <div class="mini-stats">
      <div class="mini-stat blue"><div class="ms-ico">${icon('machines', 18)}</div><div><b>${s.total}</b><span>设备总数</span></div></div>
      <div class="mini-stat green"><div class="ms-ico">${icon('activity', 18)}</div><div><b>${s.running}</b><span>运行中</span></div></div>
      <div class="mini-stat orange"><div class="ms-ico">${icon('wrench', 18)}</div><div><b>${s.maintenance + s.repair}</b><span>保养 / 维修中</span></div></div>
      <div class="mini-stat purple"><div class="ms-ico">${icon('chart', 18)}</div><div><b>${s.avg_util}%</b><span>平均 7 日负荷</span></div></div>
    </div>
    <div class="machine-grid">${cards}</div>
  </div>`;
}

async function openMachineModal(id = null) {
  const m = id && state.machinesData ? state.machinesData.machines.find(x => x.id === id) : null;
  if (id && !m) { toast('设备不存在', 'error'); return; }
  const types = machineTypesWith(m ? [m.type] : (state.machinesData?.types || []));
  const d = m || { code: '', name: '', type: '立式加工中心', brand_model: '', capacity_hours: 8, hourly_rate: 150, status: '待机', location: '', last_maintenance: todayStr(), next_maintenance: addDaysStr(todayStr(), 30) };
  const body = `<form id="machine-form" class="modal-form" onsubmit="App.submitMachine(event, ${id || 'null'})">
    <div class="form-error" id="machine-form-error"></div>
    <div class="form-grid">
      <div class="field"><label>设备编号 <span class="req">*</span></label><input class="inp mono" name="code" value="${esc(d.code)}" placeholder="如 M09" required></div>
      <div class="field"><label>设备类型 <span class="req">*</span></label><select class="sel" name="type">${types.map(t => `<option ${t === d.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field span-2"><label>设备名称 <span class="req">*</span></label><input class="inp" name="name" value="${esc(d.name)}" placeholder="如：立式加工中心 VMC-850" required></div>
      <div class="field"><label>品牌 / 型号</label><input class="inp" name="brand_model" value="${esc(d.brand_model || '')}" placeholder="选填"></div>
      <div class="field"><label>所在工位</label><input class="inp" name="location" value="${esc(d.location || '')}" placeholder="如：A区-04"></div>
      <div class="field"><label>每日可用工时（小时） <span class="req">*</span></label><input class="inp" name="capacity_hours" type="number" min="1" max="24" step="0.5" value="${d.capacity_hours}" required></div>
      <div class="field"><label>小时费率（元 / 小时）</label><input class="inp" name="hourly_rate" type="number" min="0" step="10" value="${d.hourly_rate}"></div>
      <div class="field"><label>当前状态</label><select class="sel" name="status">${['运行', '待机', '保养', '维修'].map(s => `<option ${s === d.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>上次保养日期</label><input class="inp" name="last_maintenance" type="date" value="${esc(d.last_maintenance || '')}"></div>
      <div class="field"><label>下次保养日期</label><input class="inp" name="next_maintenance" type="date" value="${esc(d.next_maintenance || '')}"></div>
    </div>
    <p class="hint" style="font-size:11.5px;color:var(--muted);margin:0">提示：调整每日可用工时只影响之后的排产；如果设备处于保养/维修中，系统不会为它安排新任务。</p>
  </form>`;
  openModal({
    title: m ? '编辑设备' : '新增设备', subtitle: m ? `${m.code} · ${m.name}` : '录入设备产能与运行参数', size: 'md', eyebrow: m ? 'EDIT MACHINE' : 'NEW MACHINE', body,
    footer: `${m ? `<button type="button" class="btn btn-outline-danger btn-sm foot-left" onclick="App.deleteMachine(${m.id})">${icon('trash', 14)} 删除设备</button>` : ''}<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="machine-form" class="btn btn-primary">${m ? '保存修改' : '新增设备'}</button>`,
  });
}

async function submitMachine(e, id = null) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#machine-form-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const payload = {
    code: f.code.value.trim().toUpperCase(), name: f.name.value.trim(), type: f.type.value,
    brand_model: f.brand_model.value.trim(), location: f.location.value.trim(),
    capacity_hours: Number(f.capacity_hours.value), hourly_rate: Number(f.hourly_rate.value) || 0,
    status: f.status.value, last_maintenance: f.last_maintenance.value, next_maintenance: f.next_maintenance.value,
  };
  if (!payload.code || !payload.name) return showErr('请填写设备编号和设备名称');
  if (!(payload.capacity_hours > 0 && payload.capacity_hours <= 24)) return showErr('每日可用工时需在 0–24 小时之间');
  const btn = document.querySelector('button[form="machine-form"]');
  setBtnLoading(btn, true, '保存中…');
  try {
    if (id) await api(`/api/machines/${id}`, { method: 'PUT', body: payload });
    else await api('/api/machines', { method: 'POST', body: payload });
    closeTopOverlay();
    toast(id ? '设备信息已更新' : '设备已新增，已纳入排产资源池');
    await refreshMachinesData();
    renderMachinesPage();
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}

async function deleteMachine(id) {
  const ok = await confirmDialog({ title: '删除设备', message: '确定要删除该设备吗？删除后不可恢复；已有排产或异常记录的设备不能删除。', okText: '确认删除', cancelText: '取消', danger: true });
  if (!ok) return;
  try {
    await api(`/api/machines/${id}`, { method: 'DELETE' });
    closeAllOverlays();
    toast('设备已删除');
    await refreshMachinesData();
    renderMachinesPage();
  } catch (err) { toast(err.message, 'error'); }
}

/* ==========================================================================
   E. 员工与工牌
   ========================================================================== */
async function loadEmployees(content, token) {
  const data = await api('/api/employees');
  if (state.pageToken !== token) return;
  state.employeesData = data;
  renderEmployeesPage();
}
async function refreshEmployeesData() {
  state.employeesData = await api('/api/employees');
}

function employeeAvatarHtml(e, cls = 'lg') {
  if (e.photo_data) return `<div class="avatar ${cls} has-photo"><img src="${esc(e.photo_data)}" alt="${esc(e.name)}"></div>`;
  return avatarHtml(e.name, cls);
}
function employeePhotoPreviewHtml(photo, name) {
  return photo ? `<img src="${esc(photo)}" alt="员工照片预览">` : `<span>${esc(initials(name || '?'))}</span>`;
}
async function onEmployeePhotoChange(input) {
  const file = input && input.files && input.files[0];
  if (!file) return;
  if (!/^image\//i.test(file.type)) { toast('请选择图片文件（JPG / PNG / WebP）', 'warning'); input.value = ''; return; }
  if (file.size > 8 * 1024 * 1024) { toast('图片不能超过 8MB，请换一张小一点的照片', 'warning'); input.value = ''; return; }
  try {
    const dataUrl = await compressEmployeePhoto(file);
    const hidden = $('#emp-photo-data');
    if (hidden) hidden.value = dataUrl;
    const preview = $('#emp-photo-preview');
    if (preview) preview.innerHTML = `<img src="${dataUrl}" alt="员工照片预览">`;
    toast('照片已就绪，保存后写入工牌', 'success', 1800);
  } catch (err) { toast(err.message || '照片处理失败', 'error'); }
  finally { input.value = ''; }
}
function compressEmployeePhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取照片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法识别这张图片，请换一张 JPG / PNG 照片'));
      img.onload = () => {
        const S = 360;
        const c = document.createElement('canvas');
        c.width = S; c.height = S;
        const g = c.getContext('2d');
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S);
        const r = Math.max(S / img.width, S / img.height);
        const w = img.width * r, h = img.height * r;
        g.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function clearEmployeePhoto() {
  const hidden = $('#emp-photo-data');
  if (hidden) hidden.value = '';
  const preview = $('#emp-photo-preview');
  if (preview) preview.innerHTML = '<span>?</span>';
  const nameInput = $('#employee-form input[name="name"]');
  if (preview && nameInput) preview.innerHTML = `<span>${esc(initials(nameInput.value.trim() || '?'))}</span>`;
  toast('照片已移除', 'info', 1600);
}
function employeeCardsHtml() {
  const data = state.employeesData;
  if (!data) return '';
  const q = (state.employeeQuery || '').trim().toLowerCase();
  const list = data.employees.filter(e => {
    if (!q) return true;
    return [e.name, e.emp_no, e.username, e.position, ...(e.machine_names || []).map(m => m.code + ' ' + m.name)].some(v => String(v || '').toLowerCase().includes(q));
  });
  if (!list.length) return `<div style="grid-column:1/-1">${emptyState('employees', '没有找到匹配的员工', '换个关键词试试，或新增一位员工并自动生成专属工牌。', `<button class="btn btn-primary btn-sm" onclick="App.openEmployeeModal()">${icon('plus', 15)} 新增员工</button>`)}</div>`;
  return list.map(e => {
    const cur = e.current_task;
    const chips = e.machine_names?.length
      ? e.machine_names.map(m => `<span class="machine-chip"><i class="dot ${esc(m.status)}"></i>${esc(m.code)} ${esc(m.type)}</span>`).join('')
      : '<span class="muted" style="font-size:12px">暂未授权机台</span>';
    const currentHtml = cur
      ? `<div class="emp-current active"><span class="live-dot"></span><span>正在加工 <b>${esc(cur.order_no)}</b> · ${esc(cur.process_name)} · ${esc(cur.machine_code)}（${cur.progress_pct}%）</span></div>`
      : `<div class="emp-current"><span class="dot"></span><span>当前空闲${e.next_task ? ` · 下一任务 ${fmtShortDT(e.next_task.planned_start)} ${esc(e.next_task.machine_code)} ${esc(e.next_task.process_name)}` : ' · 暂无排产任务'}</span></div>`;
    return `<section class="emp-card ${e.status === '在职' ? '' : 'inactive'}" data-emp-card="${e.id}" data-search="${esc([e.name, e.emp_no, e.username, e.position, ...(e.machine_names || []).map(m => m.code + ' ' + m.name)].join(' ').toLowerCase())}">
      <div class="emp-card-top">
        ${employeeAvatarHtml(e, 'lg')}
        <div class="emp-title"><h3>${esc(e.name)}${statusBadge(e.status, { '在职': 'green', '离职': 'neutral' })}</h3><p>${esc(e.position)} · ${esc(e.emp_no)} · ${esc(e.shift)} · 入职 ${fmtDate(e.hire_date || e.created_at)}</p></div>
        <button type="button" class="icon-btn" title="编辑员工" onclick="App.openEmployeeModal(${e.id})">${icon('edit', 16)}</button>
      </div>
      <div class="emp-creds">
        <div><span>登录账号</span><b class="mono">${esc(e.username)}</b></div>
        <div><span>${e.initial_password ? '初始密码' : '登录密码'}</span><b class="mono">${e.initial_password ? esc(e.initial_password) : '已修改'}</b></div>
      </div>
      <div class="emp-section"><div class="label">${icon('machines', 13)} 被安排操作的机台</div><div class="chip-row">${chips}</div></div>
      ${currentHtml}
      <div class="emp-card-foot">
        <span>${icon('calendar', 12)} 今日 ${e.today_task_count} 项任务 · 待完成 ${e.active_task_count} 项</span>
        <div style="display:flex;gap:6px">
          <button type="button" class="btn btn-sm btn-soft" onclick="App.openEmployeeModal(${e.id})">编辑</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="App.openBadge(${e.id})">${icon('qr', 14)} 查看工牌</button>
        </div>
      </div>
    </section>`;
  }).join('');
}
function filterEmployees(val) {
  state.employeeQuery = val || '';
  const grid = $('#employee-grid');
  if (grid) grid.innerHTML = employeeCardsHtml();
  const cnt = $('#employee-count');
  if (cnt) {
    const q = state.employeeQuery.trim().toLowerCase();
    const n = q ? state.employeesData.employees.filter(e => [e.name, e.emp_no, e.username, e.position, ...(e.machine_names || []).map(m => m.code + ' ' + m.name)].join(' ').toLowerCase().includes(q)).length : state.employeesData.employees.length;
    cnt.textContent = `显示 ${n} 位员工`;
  }
}
function renderEmployeesPage() {
  const content = $('#page-content');
  const d = state.employeesData;
  if (!content || !d) return;
  const s = d.summary;
  const machineAssigned = d.employees.filter(e => e.status === '在职').reduce((sum, e) => sum + (e.machine_names?.length || 0), 0);
  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">TEAM & BADGES · 员工与工牌</div><h2>员工与工牌</h2><p>新增员工时系统会自动生成工号、登录账号、初始密码和专属二维码。打印工牌后，员工扫码即可免密进入自己的工作台。</p></div>
      <div class="page-head-actions"><button type="button" class="btn btn-primary" onclick="App.openEmployeeModal()">${icon('plus', 17)} 新增员工</button></div>
    </div>
    <div class="mini-stats">
      <div class="mini-stat blue"><div class="ms-ico">${icon('employees', 18)}</div><div><b>${s.on_task}<small style="font-size:12px;font-weight:500;color:var(--muted)"> / ${s.active}</small></b><span>当前在岗加工 / 在职</span></div></div>
      <div class="mini-stat orange"><div class="ms-ico">${icon('activity', 18)}</div><div><b>${s.today_tasks}</b><span>今日待执行任务</span></div></div>
      <div class="mini-stat green"><div class="ms-ico">${icon('machines', 18)}</div><div><b>${machineAssigned}</b><span>员工机台授权数</span></div></div>
      <div class="mini-stat purple"><div class="ms-ico">${icon('qr', 18)}</div><div><b>${d.employees.length}</b><span>已生成专属工牌</span></div></div>
    </div>
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap">
      <div class="search-box" style="margin-left:0;min-width:280px">${icon('search', 16)}<input id="employee-search" value="${esc(state.employeeQuery)}" oninput="App.filterEmployees(this.value)" placeholder="搜索姓名 / 工号 / 机台…"></div>
      <span class="muted" style="font-size:12px" id="employee-count">显示 ${d.employees.length} 位员工</span>
      <span class="muted" style="font-size:11.5px;margin-left:auto;display:inline-flex;align-items:center;gap:5px">${icon('info', 13)} 手机扫码需与电脑连接同一局域网</span>
    </div>
    <div class="emp-grid" id="employee-grid">${employeeCardsHtml()}</div>
  </div>`;
}

async function openEmployeeModal(id = null) {
  try {
    if (!state.machinesData) state.machinesData = await api('/api/machines');
    if (!state.employeesData) await refreshEmployeesData();
  } catch (err) { toast(err.message, 'error'); return; }
  const emp = id ? state.employeesData.employees.find(e => e.id === id) : null;
  if (id && !emp) { toast('员工不存在', 'error'); return; }
  const machines = state.machinesData.machines;
  const allTypes = [...new Set([...BASE_MACHINE_TYPES, ...machines.map(m => m.type), ...(emp?.skills || [])])];
  const selectedMachineIds = emp ? emp.machine_ids : [];
  const selectedSkills = emp ? emp.skills : [];
  const body = `<form id="employee-form" class="modal-form" onsubmit="App.submitEmployee(event, ${id || 'null'})">
    <div class="form-error" id="employee-form-error"></div>
    ${emp ? '' : `<div class="ok-box" style="margin-bottom:0">${icon('sparkles', 17)}<div><b>账号与工牌自动生成：</b>保存后系统会自动分配工号、登录账号、初始密码与专属二维码，无需手动填写。</div></div>`}
    <div class="form-grid">
      <div class="field"><label>姓名 <span class="req">*</span></label><input class="inp" name="name" value="${esc(emp?.name || '')}" placeholder="员工真实姓名" required></div>
      <div class="field"><label>岗位</label><input class="inp" name="position" value="${esc(emp?.position || '操作工')}" placeholder="如：加工中心操作工"></div>
      <div class="field"><label>班次</label><select class="sel" name="shift">${['白班', '夜班', '常白班', '两班倒'].map(s => `<option ${s === (emp?.shift || '白班') ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>联系电话</label><input class="inp" name="phone" value="${esc(emp?.phone || '')}" placeholder="选填"></div>
      ${emp ? `<div class="field"><label>在职状态</label><select class="sel" name="status">${['在职', '离职'].map(s => `<option ${s === emp.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>系统账号</label><input class="inp mono" value="${esc(emp.username)}" disabled></div>` : ''}
    </div>
    <div class="fieldset-title">工牌资料（正面展示）</div>
    <div class="emp-badge-form">
      <div class="field"><label>入职时间 <span class="req">*</span></label><input class="inp" type="date" name="hire_date" value="${esc(emp?.hire_date || todayStr())}" required><span class="hint">会印在工牌正面姓名下方</span></div>
      <div class="field">
        <label>员工照片</label>
        <div class="photo-upload-row">
          <div class="photo-preview" id="emp-photo-preview">${employeePhotoPreviewHtml(emp?.photo_data, emp?.name)}</div>
          <div class="photo-upload-actions">
            <input type="hidden" id="emp-photo-data" value="${esc(emp?.photo_data || '')}">
            <label class="btn btn-sm btn-soft photo-upload-btn">${icon('camera', 14)} 选择照片<input type="file" id="emp-photo-input" accept="image/*" onchange="App.onEmployeePhotoChange(this)" hidden></label>
            <button type="button" class="btn btn-sm btn-ghost" onclick="App.clearEmployeePhoto()">移除照片</button>
            <span class="hint">支持 JPG / PNG，自动裁剪为正方形并离线压缩保存到本机</span>
          </div>
        </div>
      </div>
    </div>
    <div class="fieldset-title">授权操作机台</div>
    <div class="field">
      <div class="checkbox-grid" id="emp-machine-checks">
        ${machines.map(m => `<label class="check-card"><input type="checkbox" value="${m.id}" ${selectedMachineIds.includes(m.id) ? 'checked' : ''}><div style="min-width:0"><b>${esc(m.code)}</b> <span>${esc(m.type)} · ${esc(m.status)}</span></div></label>`).join('') || '<span class="muted">暂无设备，请先在设备管理中添加</span>'}
      </div>
      <p class="hint">排产引擎优先把任务分配给已授权该机台的员工；未勾选任何机台但勾选了对应技能标签的员工，可作为机动人员参与排产。</p>
    </div>
    <div class="fieldset-title">技能标签</div>
    <div class="field">
      <div class="skill-grid" id="emp-skill-checks">
        ${allTypes.map(t => `<label class="skill-check"><input type="checkbox" value="${esc(t)}" ${selectedSkills.includes(t) ? 'checked' : ''}><span>${esc(t)}</span></label>`).join('')}
      </div>
      <p class="hint">若未手动勾选技能，系统会根据已授权机台自动推导技能标签。</p>
    </div>
  </form>`;
  openModal({
    title: emp ? '编辑员工' : '新增员工', subtitle: emp ? `${emp.name} · ${emp.emp_no} · ${emp.username}` : '保存后自动生成账号、密码与专属二维码工牌', size: 'lg', eyebrow: emp ? 'EDIT EMPLOYEE' : 'NEW EMPLOYEE', body,
    footer: `${emp ? `<button type="button" class="btn btn-outline-danger btn-sm foot-left" onclick="App.deleteEmployee(${emp.id})">${icon('trash', 14)} 删除员工</button>` : ''}<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="employee-form" class="btn btn-primary">${emp ? '保存修改' : '生成账号并创建工牌'}</button>`,
  });
}

async function submitEmployee(e, id = null) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#employee-form-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const name = f.name.value.trim();
  if (!name) return showErr('请填写员工姓名');
  const hireDate = (f.hire_date.value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hireDate)) return showErr('请选择员工入职时间');
  const photoData = ($('#emp-photo-data')?.value || '').trim();
  const machineIds = $$('#emp-machine-checks input:checked').map(x => Number(x.value));
  const skills = $$('#emp-skill-checks input:checked').map(x => x.value);
  const payload = {
    name, position: f.position.value.trim(), shift: f.shift.value, phone: f.phone.value.trim(),
    hire_date: hireDate, photo_data: photoData,
    machine_ids: machineIds, skills,
  };
  if (id) payload.status = f.status.value;
  const btn = document.querySelector('button[form="employee-form"]');
  setBtnLoading(btn, true, id ? '保存中…' : '正在生成账号…');
  try {
    if (id) {
      await api(`/api/employees/${id}`, { method: 'PUT', body: payload });
      closeTopOverlay();
      toast('员工信息已更新');
      await refreshEmployeesData();
      renderEmployeesPage();
    } else {
      const res = await api('/api/employees', { method: 'POST', body: payload });
      closeAllOverlays();
      await refreshEmployeesData();
      state.employeeQuery = '';
      renderEmployeesPage();
      toast(`已生成工号 ${res.employee.emp_no} · 账号 ${res.employee.username}`);
      openBadge(res.employee.id);
    }
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}

async function deleteEmployee(id) {
  const ok = await confirmDialog({ title: '删除员工', message: '确定要删除该员工吗？已有排产或报工记录的员工不能删除，建议在编辑中把状态设为「离职」。', okText: '确认删除', cancelText: '取消', danger: true });
  if (!ok) return;
  try {
    await api(`/api/employees/${id}`, { method: 'DELETE' });
    closeAllOverlays();
    toast('员工已删除');
    await refreshEmployeesData();
    renderEmployeesPage();
  } catch (err) { toast(err.message, 'error', 4200); }
}

function getEmployeeById(id) {
  return state.employeesData?.employees.find(e => e.id === id) || null;
}

/* ---------- 3D 立体工牌公共组件（员工 / 管理员 / 超级管理员） ---------- */
const BADGE_TIERS = {
  employee: { name: '员工通行证', eyebrow: 'EMPLOYEE BADGE', backKind: '员工通行证' },
  admin: { name: '管理员蓝徽工牌', eyebrow: 'ADMIN BADGE', backKind: '管理员蓝徽' },
  super: { name: '超级管理员金徽工牌', eyebrow: 'SUPER ADMIN GOLD BADGE', backKind: '超级管理员金徽' },
};
function adminBadgeQrUrl(username, role) {
  return `${lanBase()}/#/login?account=${encodeURIComponent(username)}&role=${role === '超级管理员' ? 'super' : 'admin'}`;
}
function badgePhotoHtml(photo, name, cls = '') {
  if (photo) return `<div class="b3d-photo ${cls}"><img src="${esc(photo)}" alt="${esc(name)} 照片"></div>`;
  return `<div class="b3d-photo b3d-photo-fallback ${cls}" style="background:${avatarColor(name)}"><span>${esc(initials(name))}</span></div>`;
}
function employeeBadgeFrontHtml(emp, qrHtml = '<canvas id="badge-qr"></canvas>') {
  const company = state.meta.company_name || '鼎峰精密制造有限公司';
  return `<div class="b3d-face b3d-front b3d-tier-employee">
    <div class="b3d-top">
      <div class="b3d-brand"><div class="brand-mark small"><span>泽</span></div><div>${systemBrandHtml()}</div></div>
      <span class="b3d-kind">员工通行证</span>
    </div>
    <div class="b3d-front-body">
      <div class="b3d-profile">
        ${badgePhotoHtml(emp.photo_data, emp.name)}
        <div class="b3d-profile-info">
          <h3>${esc(emp.name)}</h3>
          <p>${esc(emp.position || '操作工')} · ${esc(emp.shift || '白班')}</p>
          <div class="b3d-meta-row">${icon('calendar', 12)} 入职时间 <b>${esc(fmtDate(emp.hire_date || emp.created_at))}</b></div>
        </div>
      </div>
      <div class="b3d-qr-zone">
        <div class="b3d-qr-box">${qrHtml}</div>
        <div class="b3d-scan-hint">${icon('scan', 12)} 微信 / 相机扫码免密登录</div>
      </div>
      <div class="b3d-info">
        <div><span>工号</span><b class="mono">${esc(emp.emp_no)}</b></div>
        <div><span>登录账号</span><b class="mono">${esc(emp.username)}</b></div>
        <div class="span2"><span>初始密码</span><b class="mono">${emp.initial_password ? esc(emp.initial_password) : '已自行修改'}</b></div>
      </div>
    </div>
    <div class="b3d-card-bottom">${esc(company)} · 仅限本人使用</div>
  </div>`;
}
function adminBadgeFrontHtml(a, tier, qrHtml = '<canvas id="badge-qr"></canvas>') {
  const company = state.meta.company_name || '鼎峰精密制造有限公司';
  const isSuper = tier === 'super';
  const strip = isSuper
    ? `<div class="b3d-super-strip">${icon('sparkles', 13)} 超级管理员 · 金徽认证 · SUPER ADMIN</div>`
    : `<div class="b3d-admin-strip">${icon('quality', 13)} 管理员 · 蓝徽认证 · ADMINISTRATOR</div>`;
  return `<div class="b3d-face b3d-front b3d-tier-${tier}">
    <div class="b3d-top">
      <div class="b3d-brand"><div class="brand-mark small"><span>泽</span></div><div>${systemBrandHtml()}</div></div>
      <span class="b3d-kind">${isSuper ? '超级管理员 · 金徽' : '管理员 · 蓝徽'}</span>
    </div>
    ${strip}
    <div class="b3d-front-body">
      <div class="b3d-profile">
        <div class="b3d-photo b3d-photo-fallback b3d-admin-avatar"><span>${esc(initials(a.name))}</span></div>
        <div class="b3d-profile-info">
          <h3>${esc(a.name)}</h3>
          <p>${esc(a.role)} · ${isSuper ? '最高管理权限' : '生产管理权限'}</p>
          <div class="b3d-meta-row">${icon('calendar', 12)} 任职起始 <b>${esc(fmtDate(a.created_at))}</b></div>
        </div>
      </div>
      <div class="b3d-qr-zone">
        <div class="b3d-qr-box">${qrHtml}</div>
        <div class="b3d-scan-hint">${icon('scan', 12)} 扫码打开登录页并自动填入账号</div>
      </div>
      <div class="b3d-info">
        <div><span>登录账号</span><b class="mono">${esc(a.username)}</b></div>
        <div><span>工牌等级</span><b>${isSuper ? '金徽 · 超级管理员' : '蓝徽 · 管理员'}</b></div>
        <div class="span2"><span>初始密码</span><b class="mono">${a.initial_password ? esc(a.initial_password) : '已自行修改'}</b></div>
      </div>
    </div>
    <div class="b3d-card-bottom">${esc(company)} · 管理层专用 · 扫码后仍需输入密码</div>
  </div>`;
}
function badgeScheduleBackHtml(tier, shiftText = '') {
  const company = state.meta.company_name || '鼎峰精密制造有限公司';
  const kind = BADGE_TIERS[tier]?.backKind || '员工通行证';
  return `<div class="b3d-face b3d-back b3d-tier-${tier}">
    <div class="b3d-top">
      <div class="b3d-brand"><div class="brand-mark small"><span>泽</span></div><div>${systemBrandHtml()}</div></div>
      <span class="b3d-kind">${kind}</span>
    </div>
    <div class="b3d-back-body">
      <div class="b3d-back-title">${icon('clock', 20)}<div><b>公司上班时间</b><small>${esc(company)}</small></div></div>
      <div class="b3d-sched-block">
        <div class="b3d-sched-label"><i></i>正常上班时间</div>
        <div class="b3d-time-row"><span>上午</span><b>08:00 – 12:00</b></div>
        <div class="b3d-time-row"><span>下午</span><b>13:30 – 17:30</b></div>
      </div>
      <div class="b3d-sched-block">
        <div class="b3d-sched-label"><i></i>加班时间</div>
        <div class="b3d-time-row"><span>加班</span><b>18:00 – 21:00</b></div>
      </div>
      <div class="b3d-sched-block">
        <div class="b3d-sched-label"><i></i>两班倒班次</div>
        <div class="b3d-time-row"><span>白班</span><b>08:00 – 20:00</b></div>
        <div class="b3d-time-row"><span>晚班</span><b>20:00 – 08:00</b></div>
      </div>
      ${shiftText ? `<div class="b3d-shift-now">${icon('user', 12)} 当前班次：<b>${esc(shiftText)}</b></div>` : ''}
      <div class="b3d-sched-note">请按规定时间到岗；离岗前做好设备、工件与现场交接。</div>
    </div>
    <div class="b3d-card-bottom">${esc(company)} · 泽云工作台</div>
  </div>`;
}
function badge3dViewerHtml({ tier, frontHtml, backHtml, sideHtml }) {
  const meta = BADGE_TIERS[tier];
  return `<div class="b3d-wrap">
    <div class="b3d-stage-col">
      <div class="b3d-stage" id="b3d-stage" title="按住工牌拖动可 360° 旋转查看">
        <div class="b3d-glow"></div>
        <div class="b3d-shadow"></div>
        <div class="b3d-card" id="b3d-card">${frontHtml}${backHtml}</div>
      </div>
      <div class="b3d-controls">
        <button type="button" class="btn btn-sm btn-primary" onclick="App.badge3dFlip()">${icon('refresh', 13)} 翻转看背面</button>
        <button type="button" class="btn btn-sm btn-soft" id="b3d-spin-btn" onclick="App.badge3dToggleSpin(this)">${icon('play', 13)} 自动旋转</button>
        <button type="button" class="btn btn-sm btn-white" onclick="App.badge3dReset()">${icon('target', 13)} 回正</button>
      </div>
      <div class="b3d-drag-tip">${icon('scan', 12)} 按住工牌左右 / 上下拖动可 3D 旋转查看 · ${meta.name}</div>
    </div>
    <div class="badge-side">${sideHtml}</div>
  </div>`;
}
function initBadge3d(root) {
  const stage = $('#b3d-stage', root);
  const card = $('#b3d-card', root);
  if (!stage || !card) return;
  if (state.badge3d?.timer) { clearInterval(state.badge3d.timer); state.badge3d.timer = null; }
  const s = { rx: 4, ry: -18, auto: false, dragging: false, timer: null };
  state.badge3d = s;
  const apply = () => { card.style.transform = `rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg)`; };
  apply();
  let startX = 0, startY = 0, baseRy = 0, baseRx = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    s.dragging = true;
    startX = e.clientX; startY = e.clientY;
    baseRy = s.ry; baseRx = s.rx;
    stage.classList.add('grabbing');
    card.classList.remove('spinning');
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  stage.addEventListener('pointermove', e => {
    if (!s.dragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    s.ry = baseRy + dx * 0.55;
    s.rx = Math.max(-24, Math.min(24, baseRx - dy * 0.22));
    apply();
  });
  const endDrag = e => {
    if (!s.dragging) return;
    s.dragging = false;
    stage.classList.remove('grabbing');
    if (s.auto) card.classList.add('spinning');
    try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
  s.timer = setInterval(() => {
    if (!document.body.contains(stage)) { clearInterval(s.timer); s.timer = null; return; }
    if (s.auto && !s.dragging) { s.ry += 0.7; apply(); }
  }, 30);
}
function badge3dFlip() {
  const s = state.badge3d, card = $('#b3d-card');
  if (!s || !card) return;
  const norm = ((s.ry % 360) + 360) % 360;
  s.ry += (norm >= 60 && norm <= 300) ? -180 : 180;
  card.classList.remove('spinning');
  card.style.transform = `rotateX(${s.rx}deg) rotateY(${s.ry}deg)`;
}
function badge3dToggleSpin(btn) {
  const s = state.badge3d, card = $('#b3d-card');
  if (!s || !card) return;
  s.auto = !s.auto;
  card.classList.toggle('spinning', s.auto);
  if (btn) btn.innerHTML = s.auto ? `${icon('pause', 13)} 停止旋转` : `${icon('play', 13)} 自动旋转`;
}
function badge3dReset() {
  const s = state.badge3d, card = $('#b3d-card');
  if (!s || !card) return;
  s.auto = false;
  s.rx = 0; s.ry = 0;
  card.classList.remove('spinning');
  card.style.transform = 'rotateX(0deg) rotateY(0deg)';
  const btn = $('#b3d-spin-btn');
  if (btn) btn.innerHTML = `${icon('play', 13)} 自动旋转`;
}

/* ---------- 员工工牌 ---------- */
function openBadge(id) {
  const emp = getEmployeeById(id);
  if (!emp) { toast('员工信息不存在，请刷新页面后重试', 'error'); return; }
  const url = badgeLoginUrl(emp.qr_token);
  const company = state.meta.company_name || '鼎峰精密制造有限公司';
  const lanMissing = !state.meta.lan_url || /localhost|127\.0\.0\.1/.test(state.meta.lan_url);
  const side = `<div class="badge-note">
      <b>${icon('info', 14)} 3D 员工工牌 · 使用说明</b>
      <ul>
        <li>按住左侧工牌<b>左右或上下拖动</b>即可 3D 旋转；点击「翻转看背面」可查看公司上班时间与两班倒班次。</li>
        <li>员工用手机微信或系统相机扫描正面二维码，自动以 <b>${esc(emp.name)}（${esc(emp.emp_no)}）</b> 身份免密登录员工工作台。</li>
        <li>工牌正面已包含照片、入职时间、工号、登录账号、初始密码与专属二维码；照片与入职时间可在「编辑员工」中修改。</li>
        <li>二维码是登录凭证，请提醒员工妥善保管；如工牌丢失，可重置密码或编辑员工后重新生成工牌。</li>
        <li>${lanMissing ? '未检测到可用的局域网地址，手机扫码前请确认电脑已连接局域网，并在「管理员与设置」中核对访问地址。' : '手机需与当前电脑连接同一 Wi-Fi / 局域网，才能打开二维码中的地址。'}</li>
      </ul>
    </div>
    <div class="qr-link-box"><span>二维码内容（员工免密登录链接）</span><code>${esc(url)}</code></div>
    <div class="badge-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick="App.printBadge(${emp.id})">${icon('print', 15)} 打印双面工牌</button>
      <button type="button" class="btn btn-white btn-sm" onclick="App.downloadBadgeQR(${emp.id})">${icon('download', 15)} 下载二维码</button>
      <button type="button" class="btn btn-white btn-sm" onclick="App.copyBadgeLink(${emp.id})">${icon('copy', 15)} 复制链接</button>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn btn-ghost btn-sm" onclick="App.resetEmployeePassword(${emp.id})">${icon('refresh', 14)} 重置登录密码</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="App.openEmployeeModal(${emp.id})">${icon('edit', 14)} 编辑员工信息</button>
    </div>`;
  openModal({
    title: `员工工牌 · ${emp.name}`, subtitle: '3D 立体工牌 · 拖动旋转可查看正面信息与背面公司作息', size: 'xl', eyebrow: 'EMPLOYEE BADGE · 3D', cls: 'badge-modal',
    body: badge3dViewerHtml({
      tier: 'employee',
      frontHtml: employeeBadgeFrontHtml(emp),
      backHtml: badgeScheduleBackHtml('employee', emp.shift),
      sideHtml: side,
    }),
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>关闭</button>`,
    onMount(root) {
      const canvas = $('#badge-qr', root);
      if (canvas) drawQRToCanvas(canvas, url, 520);
      initBadge3d(root);
    },
  });
}

/* ---------- 管理员工牌（超级管理员金徽 / 管理员蓝徽） ---------- */
function getAdminById(id) {
  return state.settingsData?.admins.find(a => a.id === id) || null;
}
function openAdminBadge(id) {
  const a = getAdminById(id);
  if (!a) { toast('管理员信息不存在，请刷新页面后重试', 'error'); return; }
  const isSuper = a.role === '超级管理员';
  const tier = isSuper ? 'super' : 'admin';
  const url = adminBadgeQrUrl(a.username, a.role);
  const lanMissing = !state.meta.lan_url || /localhost|127\.0\.0\.1/.test(state.meta.lan_url);
  const side = `<div class="badge-note b3d-side-note b3d-side-${tier}">
      <b>${icon(isSuper ? 'sparkles' : 'quality', 14)} ${isSuper ? '超级管理员 · 金徽工牌说明' : '管理员 · 蓝徽工牌说明'}</b>
      <ul>
        <li>${isSuper ? '金徽工牌代表系统最高管理权限，可在「管理员与设置」中新增、停用、重置或删除管理员账号，并执行清空数据等敏感操作，请务必妥善保管。' : '蓝徽工牌是日常管理账号的专属工牌，可用于进入管理后台处理订单、排产、设备、员工与发货等业务；与员工通行证在配色和标识上明确区分。'}</li>
        <li>按住左侧工牌<b>左右或上下拖动</b>即可 3D 旋转，点击「翻转看背面」查看公司上班时间。</li>
        <li>用手机相机 / 微信扫描正面二维码，会打开本系统登录页并<b>自动填入登录账号 ${esc(a.username)}</b>，仍须输入登录密码后才可进入后台，避免工牌遗失造成越权登录。</li>
        <li>${lanMissing ? '未检测到可用的局域网地址，手机扫码前请确认电脑已连接局域网，并在「管理员与设置」中核对访问地址。' : '手机需与当前电脑连接同一 Wi-Fi / 局域网，才能打开二维码中的地址。'}</li>
      </ul>
    </div>
    <div class="qr-link-box"><span>二维码内容（管理员工牌登录链接 · 不包含密码）</span><code>${esc(url)}</code></div>
    <div class="badge-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick="App.printAdminBadge(${a.id})">${icon('print', 15)} 打印双面工牌</button>
      <button type="button" class="btn btn-white btn-sm" onclick="App.downloadAdminQR(${a.id})">${icon('download', 15)} 下载二维码</button>
      <button type="button" class="btn btn-white btn-sm" onclick="App.copyAdminLink(${a.id})">${icon('copy', 15)} 复制链接</button>
    </div>
    <div class="b3d-tier-key">
      <span class="b3d-key gold"><i></i>超级管理员 · 金徽工牌</span>
      <span class="b3d-key blue"><i></i>管理员 · 蓝徽工牌</span>
      <span class="b3d-key orange"><i></i>员工 · 橙色通行证</span>
    </div>`;
  openModal({
    title: `${isSuper ? '超级管理员工牌' : '管理员工牌'} · ${a.name}`, subtitle: isSuper ? '金徽 3D 工牌 · 最高管理层专属，与普通管理员工牌及员工工牌明显区分' : '蓝徽 3D 工牌 · 管理层专属，与员工通行证明显区分', size: 'xl', eyebrow: BADGE_TIERS[tier].eyebrow + ' · 3D', cls: `badge-modal badge-modal-${tier}`,
    body: badge3dViewerHtml({
      tier,
      frontHtml: adminBadgeFrontHtml(a, tier),
      backHtml: badgeScheduleBackHtml(tier, ''),
      sideHtml: side,
    }),
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>关闭</button>`,
    onMount(root) {
      const canvas = $('#badge-qr', root);
      if (canvas) drawQRToCanvas(canvas, url, 520);
      initBadge3d(root);
    },
  });
}
function downloadAdminQR(id) {
  const a = getAdminById(id);
  if (!a) return;
  const dataUrl = qrDataUrl(adminBadgeQrUrl(a.username, a.role), 720);
  const el = document.createElement('a');
  el.href = dataUrl;
  el.download = `管理员登录二维码_${a.username}_${a.name}.png`;
  document.body.appendChild(el); el.click(); el.remove();
  toast('管理员登录二维码已下载为 PNG 图片');
}
function copyAdminLink(id) {
  const a = getAdminById(id);
  if (!a) return;
  copyText(adminBadgeQrUrl(a.username, a.role), '管理员工牌登录链接已复制');
}

/* ---------- 工牌双面打印 ---------- */
function badgePrintCss() {
  return `
    *{box-sizing:border-box}
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:#eef1f6;color:#101828;display:flex;justify-content:center;padding:20px 12px}
    .sheet{display:flex;flex-direction:column;align-items:center;gap:8px}
    .print-label{font-size:10px;font-weight:700;letter-spacing:.18em;color:#667085}
    .b3d-card{width:330px;height:500px;border-radius:20px;overflow:hidden;position:relative;background:#fff;break-inside:avoid;box-shadow:0 12px 32px rgba(11,21,38,.14)}
    .b3d-face{position:relative;width:100%;height:100%;display:flex;flex-direction:column;transform:none;backface-visibility:visible;-webkit-backface-visibility:visible;background:#fff}
    .b3d-tier-employee{--b3d-accent:#f97316;--b3d-accent-2:#fb923c;--b3d-top:radial-gradient(300px 140px at 88% 0%,rgba(249,115,22,.55),transparent 70%),linear-gradient(135deg,#0c182b,#132946);--b3d-bottom:linear-gradient(90deg,#f97316,#fb923c)}
    .b3d-tier-admin{--b3d-accent:#38bdf8;--b3d-accent-2:#2563eb;--b3d-top:radial-gradient(300px 140px at 88% 0%,rgba(56,189,248,.55),transparent 70%),linear-gradient(135deg,#071a3d,#0f3b82);--b3d-bottom:linear-gradient(90deg,#1d4ed8,#38bdf8)}
    .b3d-tier-super{--b3d-accent:#f5c451;--b3d-accent-2:#d4a017;--b3d-top:radial-gradient(300px 140px at 88% 0%,rgba(245,196,81,.5),transparent 70%),linear-gradient(135deg,#0a0906,#3a2d12 55%,#6b4e15);--b3d-bottom:linear-gradient(90deg,#8a661c,#f1c75b,#a97a20)}
    .b3d-tier-super .b3d-face{border:1px solid rgba(245,196,81,.6)}
    .b3d-top{background:var(--b3d-top);color:#fff;padding:13px 16px;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:54px;position:relative}
    .b3d-brand{display:flex;align-items:center;gap:8px}.brand-mark.small{width:28px;height:28px;border-radius:8px;background:var(--b3d-accent);display:grid;place-items:center;font-weight:900;font-size:13px;color:#fff}
    .b3d-brand b{font-size:13px;letter-spacing:.05em}.b3d-brand em{font-style:normal;font-size:11px;color:var(--b3d-accent-2);margin-left:2px}
    .b3d-kind{font-size:9.5px;letter-spacing:.1em;color:rgba(255,255,255,.78);font-weight:700;white-space:nowrap}
    .b3d-super-strip,.b3d-admin-strip{font-size:9.5px;font-weight:800;letter-spacing:.1em;text-align:center;padding:4px 8px}
    .b3d-super-strip{background:linear-gradient(90deg,#5b4415,#f5d77a,#7a5a18);color:#231805}
    .b3d-admin-strip{background:linear-gradient(90deg,#1e3a8a,#38bdf8,#1d4ed8);color:#fff}
    .b3d-front-body{flex:1;padding:12px 16px 10px;display:flex;flex-direction:column;justify-content:space-between;gap:6px}
    .b3d-profile{display:flex;align-items:center;gap:11px}
    .b3d-photo{width:72px;height:84px;border-radius:12px;overflow:hidden;border:2px solid rgba(255,255,255,.9);box-shadow:0 5px 14px rgba(16,24,40,.16);flex-shrink:0;background:#f1f5f9;display:grid;place-items:center}
    .b3d-photo img{width:100%;height:100%;object-fit:cover;display:block}
    .b3d-photo-fallback{color:#fff;font-size:26px;font-weight:800}
    .b3d-tier-admin .b3d-admin-avatar{background:linear-gradient(135deg,#1d4ed8,#38bdf8)}
    .b3d-tier-super .b3d-admin-avatar{background:linear-gradient(135deg,#6b4e15,#f5c451);color:#241a06}
    .b3d-profile-info{min-width:0;flex:1}
    .b3d-profile-info h3{font-size:21px;font-weight:800;letter-spacing:-.02em;line-height:1.15;margin:0}
    .b3d-profile-info p{font-size:11px;color:#667085;margin:3px 0 0;line-height:1.4}
    .b3d-meta-row{display:flex;align-items:center;gap:4px;font-size:10.5px;color:#475467;margin-top:6px}
    .b3d-meta-row b{color:#1d2939;font-weight:700}
    .b3d-qr-zone{text-align:center}
    .b3d-qr-box{width:160px;height:160px;margin:0 auto;padding:5px;border-radius:14px;background:#fff;border:1px solid #e4e9f1;box-shadow:0 5px 14px rgba(16,24,40,.07);display:grid;place-items:center}
    .b3d-qr-box canvas,.b3d-qr-box .b3d-qr-img{width:150px;height:150px;display:block;border-radius:5px}
    .b3d-scan-hint{font-size:10px;color:#667085;margin-top:4px}
    .b3d-info{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:#eef1f6;border:1px solid #eef1f6;border-radius:11px;overflow:hidden;text-align:left}
    .b3d-info div{background:#fbfcfe;padding:6px 9px;min-width:0}.b3d-info div.span2{grid-column:span 2}
    .b3d-info span{display:block;font-size:9.5px;color:#667085}.b3d-info b{display:block;font-size:12px;font-weight:700;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .b3d-card-bottom{background:var(--b3d-bottom);color:#fff;font-size:9.5px;font-weight:700;text-align:center;padding:7px 10px;letter-spacing:.03em}
    .b3d-tier-super .b3d-card-bottom{color:#1f1503}
    .b3d-back-body{flex:1;padding:14px 18px 10px;display:flex;flex-direction:column;gap:9px;background:linear-gradient(180deg,#fff,#fbfcfe)}
    .b3d-back-title{display:flex;align-items:center;gap:9px;color:var(--b3d-accent);margin-bottom:2px}
    .b3d-back-title b{display:block;font-size:17px;font-weight:800;color:#101828;line-height:1.2}.b3d-back-title small{display:block;font-size:10px;color:#667085;margin-top:2px}
    .b3d-sched-block{border:1px solid #e8edf5;border-radius:11px;padding:8px 11px;background:#fff}
    .b3d-sched-label{font-size:11px;font-weight:800;color:#344054;display:flex;align-items:center;gap:6px;margin-bottom:4px}.b3d-sched-label i{width:7px;height:7px;border-radius:50%;background:var(--b3d-accent)}
    .b3d-time-row{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#667085;padding:3px 0;border-top:1px dashed #eef2f7}
    .b3d-time-row:first-of-type{border-top:0}.b3d-time-row b{font-size:12.5px;color:#101828;font-weight:800;letter-spacing:.01em}
    .b3d-shift-now{font-size:10.5px;color:#344054;text-align:center}.b3d-shift-now b{color:var(--b3d-accent)}
    .b3d-sched-note{font-size:9.5px;color:#98a2b3;text-align:center;line-height:1.5}
    .tip{width:330px;margin-top:10px;font-size:10.5px;color:#667085;text-align:center;line-height:1.65}
    @page{size:auto;margin:8mm}
    @media print{body{background:#fff;padding:0}.b3d-card{box-shadow:none}}
  `;
}
function openBadgePrintWindow(title, bodyHtml) {
  const w = window.open('', '_blank', 'width=560,height=900');
  if (!w) { toast('浏览器阻止了打印窗口，请允许本站弹出窗口后重试', 'error'); return; }
  w.document.write(`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${badgePrintCss()}</style></head><body><div class="sheet">${bodyHtml}<div class="tip">请沿工牌边缘裁剪后塑封或装入卡套。扫码登录需手机与本系统处于同一局域网 / Wi-Fi。</div></div><script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script></body></html>`);
  w.document.close();
}
function printBadge(id) {
  const emp = getEmployeeById(id);
  if (!emp) return;
  const url = badgeLoginUrl(emp.qr_token);
  const qrImg = `<img class="b3d-qr-img" src="${qrDataUrl(url, 620)}" alt="QR">`;
  const front = employeeBadgeFrontHtml(emp, qrImg);
  const back = badgeScheduleBackHtml('employee', emp.shift);
  openBadgePrintWindow(`工牌 - ${emp.name}`, `<div class="print-label">工牌正面</div><div class="b3d-card">${front}</div><div class="print-label" style="margin-top:8px">工牌背面 · 公司上班时间</div><div class="b3d-card">${back}</div>`);
}
function printAdminBadge(id) {
  const a = getAdminById(id);
  if (!a) return;
  const isSuper = a.role === '超级管理员';
  const tier = isSuper ? 'super' : 'admin';
  const url = adminBadgeQrUrl(a.username, a.role);
  const qrImg = `<img class="b3d-qr-img" src="${qrDataUrl(url, 620)}" alt="QR">`;
  const front = adminBadgeFrontHtml(a, tier, qrImg);
  const back = badgeScheduleBackHtml(tier, '');
  openBadgePrintWindow(`${isSuper ? '超级管理员' : '管理员'}工牌 - ${a.name}`, `<div class="print-label">工牌正面 · ${isSuper ? '超级管理员金徽' : '管理员蓝徽'}</div><div class="b3d-card">${front}</div><div class="print-label" style="margin-top:8px">工牌背面 · 公司上班时间</div><div class="b3d-card">${back}</div>`);
}
function downloadBadgeQR(id) {
  const emp = getEmployeeById(id);
  if (!emp) return;
  const dataUrl = qrDataUrl(badgeLoginUrl(emp.qr_token), 720);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `工牌二维码_${emp.emp_no}_${emp.name}.png`;
  document.body.appendChild(a); a.click(); a.remove();
  toast('二维码已下载为 PNG 图片');
}
function copyBadgeLink(id) {
  const emp = getEmployeeById(id);
  if (!emp) return;
  copyText(badgeLoginUrl(emp.qr_token), '工牌登录链接已复制');
}
async function resetEmployeePassword(id) {
  const emp = getEmployeeById(id);
  if (!emp) return;
  const ok = await confirmDialog({ title: '重置员工密码', message: `确定要重置 ${emp.name}（${emp.emp_no}）的登录密码吗？重置后原密码立即失效，二维码登录不受影响。`, okText: '重置密码', cancelText: '取消' });
  if (!ok) return;
  try {
    const res = await api(`/api/employees/${id}/reset-password`, { method: 'POST', body: {} });
    closeAllOverlays();
    await refreshEmployeesData();
    renderEmployeesPage();
    openBadge(id);
    toast(`新密码：${res.password}，请妥善告知员工`, 'success', 5200);
  } catch (err) { toast(err.message, 'error'); }
}

/* ==========================================================================
   F. 质量与异常
   ========================================================================== */
async function loadQuality(content, token) {
  const data = await api('/api/quality');
  if (state.pageToken !== token) return;
  state.qualityData = data;
  renderQualityPage();
}
function renderQualityPage() {
  const content = $('#page-content');
  const d = state.qualityData;
  if (!content || !d) return;
  const s = d.summary;
  const reasonsHtml = d.reasons.length ? `<div class="reason-list">${d.reasons.map(r => `<div class="reason-row"><div class="reason-top"><b>${esc(r.reason)}</b><span class="rshare">${r.share_pct}%</span><span class="rqty">${r.qty} 件</span></div><div class="reason-bar"><i style="width:${r.bar_pct}%"></i></div></div>`).join('')}</div>` : emptyState('circleCheck', '暂无不良记录', '当前所有报工均为合格品，质量状态良好。');
  const procHtml = d.process_yield.length ? `<div class="yield-list">${d.process_yield.map(p => `<div class="yield-row"><span class="yname" title="${esc(p.process_name)}">${esc(p.process_name)}</span><div class="progress ${p.yield_rate >= 98 ? 'green' : p.yield_rate >= 95 ? '' : 'red'}"><i style="width:${p.yield_rate}%"></i></div><b>${p.yield_rate}%</b></div>`).join('')}</div>` : emptyState('chart', '暂无工序数据', '完成报工后会自动统计各工序合格率。');
  const empQHtml = d.employee_quality.length ? `<div class="yield-list">${d.employee_quality.map(e => `<div class="yield-row"><span class="yname" title="${esc(e.employee_name)}">${esc(e.employee_name)} · ${e.qty}件</span><div class="progress ${e.yield_rate >= 98 ? 'green' : e.yield_rate >= 95 ? '' : 'red'}"><i style="width:${e.yield_rate}%"></i></div><b>${e.yield_rate}%</b></div>`).join('')}</div>` : emptyState('employees', '暂无员工质量数据', '报工后自动生成员工良率排行。');

  const incidentHtml = d.incidents.length ? `<div class="incident-list">${d.incidents.map(inc => {
    const sevCls = inc.severity === '高' ? 'high' : inc.severity === '中' ? 'medium' : '';
    const resolved = inc.status === '已解决';
    return `<div class="incident-item ${sevCls} ${resolved ? 'resolved' : ''}">
      <div class="incident-head"><span class="tag ${inc.severity === '高' ? 'red' : inc.severity === '中' ? 'orange' : ''}">${esc(inc.severity)}级</span><b>${esc(inc.type)}</b><span class="inc-no">${esc(inc.incident_no)}</span><span class="r">${statusBadge(inc.status, INCIDENT_STATUS_TONE)}</span></div>
      <div class="incident-desc">${esc(inc.description)}</div>
      <div class="incident-meta">${inc.order_no ? `<span>${icon('orders', 12)} ${esc(inc.order_no)}</span>` : ''}${inc.machine_code ? `<span>${icon('machines', 12)} ${esc(inc.machine_code)} ${esc(inc.machine_name || '')}</span>` : ''}<span>${icon('user', 12)} ${esc(inc.reported_by_name || '系统')}${inc.reported_by_type === 'employee' ? '（员工上报）' : ''}</span><span>${icon('clock', 12)} ${fmtShortDT(inc.created_at)}</span></div>
      ${inc.resolution ? `<div class="incident-res">${icon('circleCheck', 13)} 处理结果：${esc(inc.resolution)}${inc.resolved_by ? ` · ${esc(inc.resolved_by)} · ${fmtShortDT(inc.resolved_at)}` : ''}</div>` : ''}
      ${!resolved ? `<div class="incident-actions">${inc.status === '待处理' ? `<button type="button" class="btn btn-xs btn-soft" onclick="App.openIncidentHandle(${inc.id}, '处理中')">开始处理</button>` : ''}<button type="button" class="btn btn-xs btn-primary" onclick="App.openIncidentHandle(${inc.id}, '已解决')">处理并关闭</button></div>` : ''}
    </div>`;
  }).join('')}</div>` : emptyState('circleCheck', '暂无异常记录', '设备故障、质量异常等问题可在此登记并跟踪闭环。');

  const defectHtml = d.defect_reports.length ? `<div class="table-wrap"><table class="data-table">
    <thead><tr><th>报工时间</th><th>订单 / 产品</th><th>工序</th><th>设备 / 员工</th><th>合格 / 不良</th><th>不良原因 / 备注</th></tr></thead>
    <tbody>${d.defect_reports.slice(0, 15).map(r => `<tr>
      <td data-label="报工时间"><div class="cell-main"><b>${fmtShortDT(r.reported_at)}</b><span class="cell-sub">${esc(r.order_no)}</span></div></td>
      <td data-label="产品"><div class="cell-main"><b>${esc(r.product_name)}</b><span class="cell-sub">${esc(r.customer)}</span></div></td>
      <td data-label="工序"><b>${esc(r.process_name || '—')}</b></td>
      <td data-label="设备 / 员工"><div class="cell-main"><b>${esc(r.machine_code || '—')}</b><span class="cell-sub">${esc(r.employee_name || '—')}</span></div></td>
      <td data-label="合格 / 不良"><div class="cell-main"><b><span class="text-green">${r.good_qty}</span> / <span class="text-red">${r.defect_qty}</span></b><span class="cell-sub">共 ${r.qty} 件</span></div></td>
      <td data-label="不良原因 / 备注"><div class="cell-main"><b>${esc(r.defect_reason || '未填写原因')}</b><span class="cell-sub">${esc(r.note || '—')}</span></div></td>
    </tr>`).join('')}</tbody></table></div>` : emptyState('circleCheck', '暂无不良报工记录', '所有报工均未登记不良数量。');

  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">QUALITY & INCIDENTS · 质量与异常</div><h2>质量与异常</h2><p>不良原因、工序合格率、员工质量表现与现场异常闭环处理，一处掌握。</p></div>
      <div class="page-head-actions"><button type="button" class="btn btn-primary" onclick="App.openIncidentModal()">${icon('plus', 17)} 登记异常</button></div>
    </div>
    <div class="mini-stats">
      <div class="mini-stat green"><div class="ms-ico">${icon('quality', 18)}</div><div><b>${s.yield_rate}%</b><span>一次交检合格率</span></div></div>
      <div class="mini-stat blue"><div class="ms-ico">${icon('activity', 18)}</div><div><b>${fmtNum(s.total_qty)}</b><span>累计报工数量（件）</span></div></div>
      <div class="mini-stat red"><div class="ms-ico">${icon('warning', 18)}</div><div><b>${fmtNum(s.defect_qty)}</b><span>不良数量 · 估值 ${fmtMoney(s.defect_value)}</span></div></div>
      <div class="mini-stat orange"><div class="ms-ico">${icon('timer', 18)}</div><div><b>${s.open_incidents}</b><span>待关闭异常 / 共 ${s.total_incidents} 条</span></div></div>
    </div>
    <div class="q-grid">
      <section class="card card-pad"><div class="card-head"><div><h3>${icon('chart', 18)} 不良原因分布</h3><p>按不良数量排序，帮助定位首要质量问题</p></div>${s.defect_qty ? `<span class="tag red">${s.defect_qty} 件不良</span>` : ''}</div>${reasonsHtml}</section>
      <section class="card card-pad"><div class="card-head"><div><h3>${icon('layers', 18)} 工序一次合格率</h3><p>从低到高排列，红色为需重点关注的工序</p></div></div>${procHtml}</section>
    </div>
    <div class="q-grid wide">
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('warning', 18)} 异常登记与处理</h3><p>员工上报与管理员登记的异常统一在这里闭环跟踪</p></div><button type="button" class="btn btn-xs btn-soft" onclick="App.openIncidentModal()">${icon('plus', 13)} 登记异常</button></div>
        ${incidentHtml}
      </section>
      <section class="card card-pad"><div class="card-head"><div><h3>${icon('employees', 18)} 员工质量表现</h3><p>报工数量与一次合格率</p></div></div>${empQHtml}</section>
    </div>
    <section class="card">
      <div class="card-head" style="padding:18px 20px 8px;margin-bottom:0"><div><h3>${icon('orders', 18)} 不良报工明细</h3><p>来自员工扫码报工与质量备注，最多显示最近 15 条</p></div></div>
      ${defectHtml}
    </section>
  </div>`;
}

async function openIncidentModal() {
  let orders = [], machines = [];
  try {
    const [od, md] = await Promise.all([api('/api/orders'), state.machinesData ? Promise.resolve(state.machinesData) : api('/api/machines')]);
    orders = od.orders; machines = md.machines || [];
    if (!state.machinesData) state.machinesData = md;
  } catch (err) { toast(err.message, 'error'); return; }
  const body = `<form id="incident-form" class="modal-form" onsubmit="App.submitIncident(event)">
    <div class="form-error" id="incident-form-error"></div>
    <div class="form-grid">
      <div class="field"><label>异常类型 <span class="req">*</span></label><select class="sel" name="type">${['设备故障', '质量异常', '物料问题', '工艺问题', '人员安全', '其他'].map(t => `<option>${t}</option>`).join('')}</select></div>
      <div class="field"><label>严重程度</label><select class="sel" name="severity">${['高', '中', '低'].map(t => `<option ${t === '中' ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="field span-2"><label>关联订单（选填）</label><select class="sel" name="order_id"><option value="">不关联订单</option>${orders.map(o => `<option value="${o.id}">${esc(o.order_no)} · ${esc(o.customer)} · ${esc(o.product_name)}</option>`).join('')}</select></div>
      <div class="field span-2"><label>关联设备（选填）</label><select class="sel" name="machine_id"><option value="">不关联设备</option>${machines.map(m => `<option value="${m.id}">${esc(m.code)} · ${esc(m.name)}</option>`).join('')}</select></div>
      <div class="field span-2"><label>异常描述 <span class="req">*</span></label><textarea class="txa" name="description" placeholder="描述异常现象、发生时间、影响范围与已采取的临时措施…" required></textarea></div>
    </div>
  </form>`;
  openModal({
    title: '登记异常', subtitle: '记录现场异常并持续跟踪处理进度', size: 'md', eyebrow: 'NEW INCIDENT', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="incident-form" class="btn btn-primary">提交登记</button>`,
  });
}
async function submitIncident(e) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#incident-form-error');
  const payload = {
    type: f.type.value, severity: f.severity.value, order_id: f.order_id.value ? Number(f.order_id.value) : null,
    machine_id: f.machine_id.value ? Number(f.machine_id.value) : null, description: f.description.value.trim(),
  };
  if (!payload.description) { errEl.textContent = '请填写异常描述'; errEl.classList.add('show'); return; }
  const btn = document.querySelector('button[form="incident-form"]');
  setBtnLoading(btn, true, '提交中…');
  try {
    await api('/api/incidents', { method: 'POST', body: payload });
    closeTopOverlay();
    toast('异常已登记，已加入待处理列表');
    go('quality');
  } catch (err) { errEl.textContent = err.message; errEl.classList.add('show'); toast(err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
}
function openIncidentHandle(id, targetStatus) {
  const inc = state.qualityData?.incidents.find(x => x.id === id);
  if (!inc) return;
  const closing = targetStatus === '已解决';
  const body = `<div class="risk-box" style="margin-bottom:12px;${inc.severity === '高' ? '' : 'background:#fff8ed;border-color:#fedf89;color:#93370d'}">${icon('warning', 16)}<div><b>${esc(inc.type)} · ${esc(inc.incident_no)}</b><br>${esc(inc.description)}</div></div>
    <form id="incident-handle-form" class="modal-form" onsubmit="App.submitIncidentHandle(event, ${inc.id}, '${targetStatus}')">
      <div class="form-error" id="incident-handle-error"></div>
      <div class="field"><label>${closing ? '处理结果 <span class="req">*</span>' : '处理进展（选填）'}</label><textarea class="txa" name="resolution" placeholder="${closing ? '填写根本原因、已采取措施与验证结果…' : '填写当前处理进展与下一步计划…'}" ${closing ? 'required' : ''}></textarea></div>
      <p class="hint" style="font-size:11.5px;color:var(--muted)">${closing ? '标记为已解决后，异常将从待处理列表移出并记录关闭时间。' : '标记为处理中表示已有人跟进，异常仍会保留在待处理提醒中。'}</p>
    </form>`;
  openModal({
    title: closing ? '处理并关闭异常' : '开始处理异常', subtitle: `${inc.type} · ${inc.incident_no}`, size: 'md', eyebrow: 'INCIDENT HANDLE', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="incident-handle-form" class="btn btn-primary">${closing ? '确认关闭异常' : '标记为处理中'}</button>`,
  });
}
async function submitIncidentHandle(e, id, targetStatus) {
  e.preventDefault();
  const f = e.target;
  const resolution = f.resolution.value.trim();
  const errEl = $('#incident-handle-error');
  if (targetStatus === '已解决' && !resolution) { errEl.textContent = '请填写处理结果'; errEl.classList.add('show'); return; }
  const btn = document.querySelector('button[form="incident-handle-form"]');
  setBtnLoading(btn, true, '保存中…');
  try {
    await api(`/api/incidents/${id}`, { method: 'PUT', body: { status: targetStatus, resolution } });
    closeTopOverlay();
    toast(targetStatus === '已解决' ? '异常已关闭，处理结果已记录' : '异常已标记为处理中');
    go('quality');
  } catch (err) { errEl.textContent = err.message; errEl.classList.add('show'); toast(err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
}

/* ==========================================================================
   G. 发货管理
   ========================================================================== */
async function loadShipping(content, token) {
  const data = await api('/api/shipments');
  if (state.pageToken !== token) return;
  state.shipData = data;
  renderShippingPage();
}
function renderShippingPage() {
  const content = $('#page-content');
  const d = state.shipData;
  if (!content || !d) return;
  const s = d.summary;
  const pendingHtml = d.pending_orders.length ? d.pending_orders.map(o => `
    <div class="pending-item">
      <div class="pending-main">
        <div class="pending-title"><b>${esc(o.order_no)}</b><span class="cust">${esc(o.customer)}</span>${orderStatusBadge(o.status)}${o.risk ? `<span class="risk-chip">${icon('warning', 11)} 超期未发</span>` : ''}</div>
        <div class="pending-sub">${esc(o.product_name)} × ${o.qty} 件${o.drawing_no ? ` · 图号 ${esc(o.drawing_no)}` : ''}</div>
        <div class="pending-meta"><span>承诺交期 <b>${esc(o.due_date)}</b></span><span>完工时间 <b>${fmtShortDT(o.completed_at || o.planned_end)}</b></span><span>${o.completed_count}/${o.process_count} 道工序已完工</span></div>
      </div>
      <div class="pending-side"><span class="amt">${fmtMoneyFull(o.amount)}</span><button type="button" class="btn btn-sm btn-primary" onclick="App.openShipmentModal(${o.id}, ${o.qty})">${icon('shipping', 15)} 创建发货单</button></div>
    </div>`).join('') : emptyState('circleCheck', '暂无待发货订单', '所有已完工订单都已安排发货。订单全部工序完成后会自动进入这里。', `<button class="btn btn-primary btn-sm" onclick="App.go('orders')">查看订单</button>`);

  const shipRows = d.shipments.length ? d.shipments.slice(0, 40).map(sh => `<tr>
    <td data-label="发货单号"><div class="cell-main"><b class="mono">${esc(sh.shipment_no)}</b><span class="cell-sub">${fmtDT(sh.shipped_at)}</span></div></td>
    <td data-label="订单 / 客户"><div class="cell-main"><b class="mono">${esc(sh.order_no)}</b><span class="cell-sub">${esc(sh.customer)}</span></div></td>
    <td data-label="产品"><div class="cell-main"><b>${esc(sh.product_name)}</b><span class="cell-sub">${sh.qty} 件 · ${fmtMoneyFull(sh.qty * (sh.unit_price || 0))}</span></div></td>
    <td data-label="物流信息"><div class="cell-main"><b>${esc(sh.logistics_company || '—')}</b><span class="cell-sub mono">${esc(sh.tracking_no || '—')}</span></div></td>
    <td data-label="收货信息"><div class="cell-main"><b>${esc(sh.receiver || '—')}${sh.phone ? ' · ' + esc(sh.phone) : ''}</b><span class="cell-sub">${esc(sh.address || '—')}</span></div></td>
    <td data-label="状态">${orderStatusBadge(sh.order_status)}</td>
    <td data-label="操作人" class="td-actions"><span class="cell-sub">${esc(sh.created_by || '—')}</span></td>
  </tr>`).join('') : `<tr><td colspan="7">${emptyState('shipping', '暂无发货记录', '为待发货订单创建第一张发货单后，记录会显示在这里。')}</td></tr>`;

  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">SHIPPING · 发货管理</div><h2>发货管理</h2><p>订单全部工序完工后自动进入待发货池，登记物流与收货信息即可完成出库，让订单从接单到发货真正闭环。</p></div>
      <div class="page-head-actions"><button type="button" class="btn btn-white" onclick="App.refreshPage()">${icon('refresh', 16)} 刷新数据</button></div>
    </div>
    <div class="mini-stats">
      <div class="mini-stat orange"><div class="ms-ico">${icon('package', 18)}</div><div><b>${s.pending_count}</b><span>待发货订单</span></div></div>
      <div class="mini-stat blue"><div class="ms-ico">${icon('package', 18)}</div><div><b>${fmtMoney(s.pending_value)}</b><span>待发货订单金额</span></div></div>
      <div class="mini-stat green"><div class="ms-ico">${icon('shipping', 18)}</div><div><b>${s.month_shipments}</b><span>本月发货单</span></div></div>
      <div class="mini-stat purple"><div class="ms-ico">${icon('box', 18)}</div><div><b>${fmtNum(s.month_qty)}</b><span>本月发出数量（件）</span></div></div>
    </div>
    <div class="ship-grid">
      <section class="card card-pad">
        <div class="card-head"><div><h3>${icon('package', 18)} 待发货订单 <span class="tag amber">${d.pending_orders.length} 单</span></h3><p>全部工序已完成并入库的订单，按交期临近程度排序列出</p></div></div>
        <div class="pending-list">${pendingHtml}</div>
      </section>
      <div class="settings-stack">
        <section class="card card-pad ship-side-card">
          <div class="card-head"><div><h3>${icon('zap', 18)} 发货流程</h3><p>一张订单从完工到出厂只需三步</p></div></div>
          <div class="steps-mini">
            <div class="steps-mini-item"><span class="num">1</span><div><b>工序全部完工</b><span>员工报工完成最后一道工序后，订单状态自动变为「待发货」。</span></div></div>
            <div class="steps-mini-item"><span class="num">2</span><div><b>创建发货单</b><span>核对客户、产品与数量，填写物流公司、运单号与收货信息。</span></div></div>
            <div class="steps-mini-item"><span class="num">3</span><div><b>发货出库并归档</b><span>数量发齐后订单自动变为「已发货」，发货记录永久留存便于追溯。</span></div></div>
          </div>
        </section>
        <section class="card card-pad">
          <div class="card-head" style="margin-bottom:8px"><div><h3>${icon('info', 18)} 发货小贴士</h3></div></div>
          <p style="font-size:12px;color:var(--muted);line-height:1.7">支持分批发货：如果本次发货数量小于订单数量，订单会保留在「待发货」中，待剩余数量发齐后自动关闭。物流公司可从常用列表选择，也可直接输入。</p>
        </section>
      </div>
    </div>
    <section class="card">
      <div class="card-head" style="padding:18px 20px 8px;margin-bottom:0"><div><h3>${icon('shipping', 18)} 发货记录</h3><p>共 ${d.shipments.length} 条历史发货记录，按发货时间倒序排列</p></div></div>
      <div class="table-wrap"><table class="data-table">
        <thead><tr><th>发货单号</th><th>订单 / 客户</th><th>产品 / 数量</th><th>物流信息</th><th>收货信息</th><th>订单状态</th><th style="text-align:right">操作人</th></tr></thead>
        <tbody>${shipRows}</tbody>
      </table></div>
    </section>
  </div>`;
}

async function openShipmentModal(orderId, fallbackQty = null) {
  try {
    let data = state.shipData;
    if (!data || !data.pending_orders.some(o => o.id === orderId)) { data = await api('/api/shipments'); state.shipData = data; }
    const order = data.pending_orders.find(o => o.id === orderId);
    if (!order) { toast('该订单当前不在「待发货」状态，请刷新页面后查看', 'warning'); return; }
    const remain = order.qty;
    const body = `<form id="shipment-form" class="modal-form" onsubmit="App.submitShipment(event, ${order.id})">
      <div class="form-error" id="shipment-form-error"></div>
      <div class="route-card" style="background:#fbfcfe">
        <div class="route-head"><b class="mono">${esc(order.order_no)}</b>${orderStatusBadge(order.status)}${order.risk ? `<span class="risk-chip">${icon('warning', 11)} 已超交期</span>` : ''}<span class="route-type" style="margin-left:auto">${esc(order.customer)}</span></div>
        <div class="route-meta" style="margin-bottom:0"><span>${icon('box', 13)} ${esc(order.product_name)} × ${order.qty} 件</span><span>${icon('calendar', 13)} 承诺交期 ${esc(order.due_date)}</span><span>${icon('circleCheck', 13)} 已完工入库</span></div>
      </div>
      <div class="form-grid">
        <div class="field"><label>本次发货数量（件） <span class="req">*</span></label><input class="inp" name="qty" type="number" min="1" max="${remain}" step="1" value="${remain}" required><span class="hint">订单共 ${order.qty} 件，支持分批发货</span></div>
        <div class="field"><label>物流公司 <span class="req">*</span></label><input class="inp" name="logistics_company" list="logistics-list" placeholder="如：顺丰速运 / 德邦物流" required><datalist id="logistics-list"><option>顺丰速运</option><option>德邦物流</option><option>京东物流</option><option>安能物流</option><option>中通快运</option><option>跨越速运</option><option>自有车队配送</option></datalist></div>
        <div class="field span-2"><label>物流单号 <span class="req">*</span></label><input class="inp mono" name="tracking_no" placeholder="填写运单号或派车单号" required></div>
        <div class="field"><label>收货人</label><input class="inp" name="receiver" value="${esc(data.defaults.receiver || '')}" placeholder="收货联系人"></div>
        <div class="field"><label>联系电话</label><input class="inp" name="phone" placeholder="收货人电话"></div>
        <div class="field span-2"><label>收货地址</label><input class="inp" name="address" value="${esc(data.defaults.address || '')}" placeholder="详细收货地址"></div>
        <div class="field span-2"><label>发货备注</label><textarea class="txa" name="notes" placeholder="如：包装方式、随货文件、客户特殊要求等" style="min-height:66px"></textarea></div>
      </div>
    </form>`;
    openModal({
      title: '创建发货单', subtitle: `${order.order_no} · ${order.customer} · ${order.product_name}`, size: 'md', eyebrow: 'NEW SHIPMENT', body,
      footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="shipment-form" class="btn btn-primary">${icon('shipping', 16)} 确认发货出库</button>`,
    });
  } catch (err) { toast(err.message, 'error'); }
}
async function submitShipment(e, orderId) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#shipment-form-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const qty = Number(f.qty.value);
  const payload = { order_id: orderId, qty, logistics_company: f.logistics_company.value.trim(), tracking_no: f.tracking_no.value.trim(), receiver: f.receiver.value.trim(), phone: f.phone.value.trim(), address: f.address.value.trim(), notes: f.notes.value.trim() };
  if (!(qty > 0)) return showErr('发货数量必须大于 0');
  if (!payload.logistics_company) return showErr('请填写物流公司');
  if (!payload.tracking_no) return showErr('请填写物流单号');
  const btn = document.querySelector('button[form="shipment-form"]');
  setBtnLoading(btn, true, '正在出库…');
  try {
    const res = await api('/api/shipments', { method: 'POST', body: payload });
    closeAllOverlays();
    toast(res.order_status === '已发货' ? `发货成功，订单已出库（${res.shipment_no}）` : `已创建发货单 ${res.shipment_no}，剩余 ${res.remaining} 件待发货`, 'success', 4000);
    go('shipping');
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}

/* ==========================================================================
   H. 管理员与设置
   ========================================================================== */
async function loadSettings(content, token) {
  const data = await api('/api/settings');
  if (state.pageToken !== token) return;
  state.settingsData = data;
  if (data.meta) state.meta = { ...state.meta, ...data.meta };
  renderSettingsPage();
}
function renderSettingsPage() {
  const content = $('#page-content');
  const d = state.settingsData;
  if (!content || !d) return;
  const s = d.settings;
  const effPct = Math.round(Number(s.work_efficiency ?? 0.9) * 100);
  const isSuper = d.current_admin_role === '超级管理员' || state.user?.role === '超级管理员';
  const activeSupers = d.admins.filter(a => a.role === '超级管理员' && a.status === '在职');
  const adminRows = d.admins.map(a => {
    const isSelf = a.id === d.current_admin_id;
    const isInitial = a.username === 'admin';
    const otherActiveSupers = activeSupers.filter(x => x.id !== a.id).length;
    let delTitle = '';
    if (!isSuper) delTitle = '仅超级管理员可以删除管理员账号';
    else if (isSelf) delTitle = '不能删除当前登录账号，请先使用新超级管理员账号登录';
    else if (a.role === '超级管理员' && otherActiveSupers === 0) delTitle = '系统至少需要保留一名在职超级管理员，请先新增一名超级管理员';
    const manageTitle = isSuper ? '' : '仅超级管理员可以管理管理员账号';
    return `<div class="admin-row">
    ${avatarHtml(a.name, 'soft')}
    <div class="admin-info"><b>${esc(a.name)} <span class="tag ${a.role === '超级管理员' ? 'orange' : 'blue'}">${esc(a.role)}</span>${isInitial ? '<span class="tag blue">初始账号</span>' : ''}${isSelf ? '<span class="tag green">当前登录</span>' : ''}</b><span>${esc(a.username)}${a.initial_password ? ` · 初始密码 ${esc(a.initial_password)}` : ''}</span></div>
    <div class="admin-actions">
      ${statusBadge(a.status, { '在职': 'green', '停用': 'neutral' })}
      <button type="button" class="btn btn-xs btn-primary" onclick="App.openAdminBadge(${a.id})" title="查看 3D 工牌与登录二维码">${icon('qr', 12)} 工牌</button>
      <button type="button" class="btn btn-xs btn-soft" ${isSuper ? '' : `disabled title="${esc(manageTitle)}"`} onclick="App.openAdminResetPw(${a.id})" title="${isSuper ? '重置密码' : esc(manageTitle)}">重置密码</button>
      <button type="button" class="btn btn-xs ${a.status === '在职' ? 'btn-outline-danger' : 'btn-soft'}" ${(!isSuper || isSelf) ? `disabled title="${esc(isSelf ? '不能停用当前登录账号' : manageTitle)}"` : ''} onclick="App.toggleAdmin(${a.id})">${a.status === '在职' ? '停用' : '启用'}</button>
      <button type="button" class="btn btn-xs btn-outline-danger" ${delTitle ? `disabled title="${esc(delTitle)}"` : ''} onclick="App.deleteAdmin(${a.id})" title="${esc(delTitle || `删除管理员 ${a.name}`)}">${icon('trash', 12)} 删除</button>
    </div>
  </div>`;
  }).join('');

  const logRows = d.logs.length ? d.logs.slice(0, 35).map(l => `<div class="recent-item"><b>${esc(l.title)} <span style="font-weight:500;color:var(--muted)">· ${esc(l.actor || '系统')}</span></b><span>${esc(l.detail || '')}</span><div style="margin-top:2px">${fmtShortDT(l.created_at)}</div></div>`).join('') : '<p class="muted" style="font-size:12px">暂无操作日志</p>';

  const lanUrl = d.meta?.lan_url || getLanUrlSafe();
  const loginUrl = d.meta?.login_url || portalLoginUrl();
  const loginQr = qrDataUrl(loginUrl, 480);
  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">SETTINGS · 系统设置</div><h2>管理员与设置</h2><p>配置企业信息与排产参数，管理管理员账号，并查看系统操作日志。</p></div>
    </div>
    <div class="settings-grid">
      <div class="settings-stack">
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('settings', 18)} 企业基础与排产参数</h3><p>排产起始时间与效率系数会影响之后每次智能排产的时长与开工时间</p></div></div>
          <form id="settings-form" class="form-grid" onsubmit="App.saveSettings(event)">
            <div class="field"><label>公司名称</label><input class="inp" name="company_name" value="${esc(s.company_name || '')}" required></div>
            <div class="field"><label>系统名称</label><input class="inp" name="system_name" value="${esc(s.system_name || '泽云工作台')}"></div>
            <div class="field"><label>每日排产起始小时</label><select class="sel" name="work_start_hour">${Array.from({ length: 19 }, (_, i) => i + 6).map(h => `<option value="${h}" ${Number(s.work_start_hour ?? 8) === h ? 'selected' : ''}>${pad2(h)}:00 开始</option>`).join('')}</select><span class="hint">每台设备从该时刻起计算每日可用工时</span></div>
            <div class="field"><label>排产效率系数（%）</label><input class="inp" name="work_efficiency_pct" type="number" min="30" max="130" step="1" value="${effPct}"><span class="hint">实际耗时 = 标准工时 ÷ 效率系数；如 90% 表示预留 10% 宽放</span></div>
            <div class="field"><label>默认交期天数</label><input class="inp" name="default_due_days" type="number" min="1" max="120" value="${s.default_due_days || 7}"><span class="hint">新建订单时默认带出的交期天数</span></div>
            <div class="field"><label>默认收货人</label><input class="inp" name="default_receiver" value="${esc(s.default_receiver || '')}" placeholder="如：生产计划部"></div>
            <div class="field span-2"><label>默认收货地址</label><input class="inp" name="default_address" value="${esc(s.default_address || '')}" placeholder="新建发货单时默认带出的地址"></div>
            <div class="span-2" style="display:flex;justify-content:flex-end"><button type="submit" class="btn btn-primary">${icon('check', 16)} 保存设置</button></div>
          </form>
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('employees', 18)} 管理员账号</h3><p>${isSuper ? '仅超级管理员可新增、停用、重置密码或删除管理员账号' : '当前账号不是超级管理员，仅可查看管理员列表'}</p></div><button type="button" class="btn btn-sm btn-primary" ${isSuper ? '' : 'disabled title="仅超级管理员可以添加管理员账号"'} onclick="App.openAdminModal()">${icon('plus', 15)} 添加管理员</button></div>
          ${isSuper ? `<div class="admin-handover-tip">${icon('info', 16)}<div><b>超级管理员交接：</b>先点击「添加管理员」并把角色选为「超级管理员」；退出登录后，用新超级管理员账号登录，再回到这里删除原初始超级管理员（admin）即可。系统始终至少保留一名在职超级管理员，且不能删除当前登录账号。</div></div>
          <div class="admin-handover-tip" style="background:#f0f9ff;border-color:#bae6fd;color:#075985">${icon('sparkles', 16)}<div><b>演示账号已与新建账号分开：</b>新建超级管理员登录后，登录页「账号登录」只用于正式账号，「演示账号」是独立入口——永远带着默认演示数据，用于不熟悉系统的人学习操作，不会影响正式订单与员工数据（即使删除初始 admin 或清空正式数据，演示账号依然可用）。</div></div>` : ''}
          <div class="admin-list">${adminRows}</div>
        </section>
      </div>
      <div class="settings-stack">
        <section class="card card-pad portal-qr-card">
          <div class="card-head"><div><h3>${icon('qr', 18)} 手机扫码登录</h3><p>手机扫一扫，直达本系统登录界面，无需在手机安装任何 App</p></div></div>
          <div class="portal-qr-body">
            <div class="portal-qr-box"><img src="${loginQr}" alt="${esc(systemName())}手机登录二维码"></div>
            <div class="portal-qr-info">
              <b>手机扫码直达登录界面</b>
              <p>请让手机与这台电脑连接同一 Wi-Fi / 局域网。打开后可使用管理员或员工账号登录；每位管理员都有一张 3D 管理工牌（超级管理员为金徽、管理员为蓝徽），扫码后可打开登录页并自动填入账号（仍需输入密码）。</p>
              <code title="${esc(loginUrl)}">${esc(loginUrl)}</code>
              <div class="portal-qr-actions">
                <button type="button" class="btn btn-sm btn-primary" onclick="App.downloadLoginQR()">${icon('download', 14)} 下载二维码</button>
                <button type="button" class="btn btn-sm btn-soft" onclick="App.copyLoginUrl()">${icon('copy', 14)} 复制链接</button>
              </div>
            </div>
          </div>
        </section>
        <section class="access-box">
          <div class="ab-title">${icon('external', 15)} 系统访问地址</div>
          <div class="access-row"><span>本机访问</span><code>${esc(location.origin)}</code></div>
          <div class="access-row"><span>局域网访问</span><code>${esc(lanUrl)}</code></div>
          <div class="access-row"><span>手机登录页</span><code>${esc(loginUrl)}</code></div>
          <div class="access-tip">手机与电脑需在同一局域网（Wi-Fi）。系统登录二维码用于打开登录界面；员工工牌二维码用于免密直达员工工作台；管理员工牌二维码会打开登录页并填入账号，仍需输入密码。每位管理员可在上方账号列表点击「工牌」查看、旋转、打印自己的专属 3D 工牌。</div>
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('activity', 18)} 操作日志</h3><p>最近 ${Math.min(35, d.logs.length)} 条系统操作与生产事件</p></div></div>
          <div class="recent-sched" style="max-height:520px;overflow-y:auto;padding-right:4px">${logRows}</div>
        </section>
      </div>
    </div>
  </div>`;
}
function getLanUrlSafe() { return lanBase(); }

async function saveSettings(e) {
  e.preventDefault();
  const f = e.target;
  const payload = {
    company_name: f.company_name.value.trim(), system_name: f.system_name.value.trim(),
    work_start_hour: Number(f.work_start_hour.value), work_efficiency_pct: Number(f.work_efficiency_pct.value),
    default_due_days: Number(f.default_due_days.value), default_receiver: f.default_receiver.value.trim(),
    default_address: f.default_address.value.trim(),
  };
  const btn = f.querySelector('button[type="submit"]');
  setBtnLoading(btn, true, '保存中…');
  try {
    const res = await api('/api/settings', { method: 'PUT', body: payload });
    state.meta.company_name = res.settings.company_name;
    state.meta.system_name = res.settings.system_name;
    toast('系统设置已保存，新排产将按新参数执行');
    renderAdminShell();
    const token = ++state.pageToken;
    await loadSettings($('#page-content'), token);
  } catch (err) { toast(err.message, 'error'); }
  finally { setBtnLoading(btn, false); }
}

function openAdminModal() {
  const body = `<form id="admin-form" class="modal-form" onsubmit="App.submitAdmin(event)">
    <div class="form-error" id="admin-form-error"></div>
    <div class="ok-box" style="margin-bottom:0">${icon('info', 16)}<div>初始密码可以留空，系统会自动生成一个安全的随机密码并在创建后显示。</div></div>
    <div class="form-grid">
      <div class="field"><label>管理员姓名 <span class="req">*</span></label><input class="inp" name="name" placeholder="如：王主管" required></div>
      <div class="field"><label>登录账号 <span class="req">*</span></label><input class="inp mono" name="username" placeholder="至少 3 个字符，如：wang" minlength="3" required></div>
      <div class="field"><label>角色</label><select class="sel" name="role">${['超级管理员', '生产管理员', '生产主管', '计划员', '质检主管'].map(r => `<option ${r === '生产管理员' ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
      <div class="field"><label>初始密码（选填）</label><input class="inp" name="password" type="text" minlength="6" placeholder="留空则自动生成"><span class="hint">至少 6 位；留空系统会生成如 Adm@4821 的密码</span></div>
    </div>
  </form>`;
  openModal({
    title: '添加管理员', subtitle: '为生产管理团队创建新的后台账号', size: 'md', eyebrow: 'NEW ADMIN', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="admin-form" class="btn btn-primary">创建管理员</button>`,
  });
}
async function submitAdmin(e) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#admin-form-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const payload = { name: f.name.value.trim(), username: f.username.value.trim(), role: f.role.value, password: f.password.value };
  if (!payload.name || !payload.username) return showErr('请填写管理员姓名和登录账号');
  if (payload.username.length < 3) return showErr('登录账号至少 3 个字符');
  const btn = document.querySelector('button[form="admin-form"]');
  setBtnLoading(btn, true, '创建中…');
  try {
    const res = await api('/api/admins', { method: 'POST', body: payload });
    closeAllOverlays();
    toast('管理员账号已创建');
    await loadPage('settings');
    showCredentialModal({ title: '管理员账号已创建', subtitle: '请将账号与初始密码安全地告知新管理员', rows: [['登录账号', payload.username], ['初始密码', res.password], ['角色', payload.role]], note: '首次登录后可在右上角账号菜单中修改密码。' });
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}
async function openAdminResetPw(id) {
  const a = state.settingsData?.admins.find(x => x.id === id);
  if (!a) return;
  const ok = await confirmDialog({ title: '重置管理员密码', message: `确定要重置 ${a.name}（${a.username}）的登录密码吗？重置后原密码立即失效。`, okText: '重置密码', cancelText: '取消' });
  if (!ok) return;
  try {
    const res = await api(`/api/admins/${id}/reset-password`, { method: 'POST', body: {} });
    await loadPage('settings');
    showCredentialModal({ title: '密码已重置', subtitle: `${a.name} · ${a.username}`, rows: [['登录账号', a.username], ['新密码', res.password]], note: '请将新密码告知该管理员，并提醒其尽快修改。' });
  } catch (err) { toast(err.message, 'error'); }
}
async function toggleAdmin(id) {
  const a = state.settingsData?.admins.find(x => x.id === id);
  if (!a) return;
  const next = a.status === '在职' ? '停用' : '在职';
  const ok = await confirmDialog({ title: next === '停用' ? '停用管理员账号' : '启用管理员账号', message: `确定要${next === '停用' ? '停用' : '启用'} ${a.name}（${a.username}）吗？${next === '停用' ? '停用后该账号将无法登录后台。' : ''}`, okText: next === '停用' ? '确认停用' : '确认启用', cancelText: '取消', danger: next === '停用' });
  if (!ok) return;
  try {
    await api(`/api/admins/${id}`, { method: 'PUT', body: { status: next } });
    toast(`管理员已${next === '停用' ? '停用' : '启用'}`);
    await loadPage('settings');
  } catch (err) { toast(err.message, 'error'); }
}
async function deleteAdmin(id) {
  const d = state.settingsData;
  const a = d?.admins.find(x => x.id === id);
  if (!a) return;
  const isInitial = a.username === 'admin';
  const ok = await confirmDialog({
    title: '删除管理员账号',
    message: `确定要删除 ${a.name}（${a.username}${isInitial ? ' · 初始超级管理员' : ''}）吗？删除后该账号立即失效并无法登录，历史操作日志与业务数据仍会保留。${isInitial ? '请确认您已使用新的超级管理员账号登录，并牢记其密码。' : ''}`,
    okText: '确认删除', cancelText: '取消', danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/admins/${id}`, { method: 'DELETE' });
    toast(`${a.name}（${a.username}）已删除`);
    await loadPage('settings');
  } catch (err) { toast(err.message, 'error'); }
}

function showCredentialModal(opts) {
  const { title = '账号信息', subtitle = '', rows = [], note = '' } = opts;
  const body = `<div class="cred-box">${rows.map(r => `<div class="cred-row"><span>${esc(r[0])}</span><b>${esc(r[1])}</b></div>`).join('')}</div>
    ${note ? `<p class="hint" style="font-size:12px;color:var(--muted);margin-top:12px;line-height:1.65">${esc(note)}</p>` : ''}`;
  openModal({
    title, subtitle, size: 'sm', eyebrow: 'CREDENTIALS', body,
    footer: `<button type="button" class="btn btn-primary" data-overlay-close>我已记录</button>`,
  });
}

/* ==========================================================================
   I. 系统设置（操作说明 / 系统介绍 / 清空初始数据）
   ========================================================================== */
async function loadSystemSettings(content, token) {
  const data = await api('/api/settings');
  if (state.pageToken !== token) return;
  state.settingsData = data;
  renderSystemSettingsPage();
}

const SYSTEM_GUIDE_STEPS = [
  {
    icon: 'user', title: '登录方式：正式账号与演示账号分开使用', path: '登录页 → 账号登录 / 演示账号 / 扫码登录',
    images: [
      { src: '/tutorial/01-login-account.jpg', caption: '账号登录页：顶部有「账号登录 / 演示账号 / 扫码登录」三个入口，下方提示正式账号与演示账号的区别。' },
      { src: '/tutorial/02-login-demo.jpg', caption: '演示账号登录页：一键进入演示管理员端或演示员工端，使用独立默认演示数据。' },
    ],
    desc: '登录页顶部提供三个入口，正式账号与演示账号相互独立：<b>「账号登录」</b>供新建管理员、员工等正式账号使用；<b>「演示账号」</b>专为不熟悉系统的人学习体验使用，永远带着默认演示数据（11 张演示订单、13 台设备、6 名员工），每次进入都会自动还原默认演示数据。',
    tips: [
      '<b>正式账号登录：</b>输入新建管理员或员工账号、密码，登录后看到的是企业正式数据。',
      '<b>演示账号登录：</b>点击「演示账号」→ 进入演示管理员工作台（admin / Admin@123）或演示员工端（CNC1001 / Cnc@1001）。演示模式顶部会有橙色提示条，所有操作都不会影响正式数据。',
      '<b>扫码登录：</b>员工可扫个人工牌二维码免密进入员工工作台；「演示快速体验」按钮同样进入独立演示数据。',
      '<b>新建超级管理员以后：</b>正式登录请使用新建超级管理员账号；即使删除了初始 admin、清空了正式数据，演示账号仍可正常登录并始终带有默认演示数据。',
    ],
  },
  {
    icon: 'settings', title: '新建超级管理员并完成安全交接', path: '左侧「管理员与设置」→ 管理员账号 → 添加管理员',
    images: [{ src: '/tutorial/03-admin-settings.jpg', caption: '管理员与设置页：填写企业基础与排产参数，在管理员账号区点击「添加管理员」创建新的超级管理员。' }],
    desc: '首次使用初始账号 admin 登录后，先创建自己的超级管理员账号，再用新账号登录并删除初始 admin 账号，避免继续使用默认密码。',
    tips: [
      '点击「添加管理员」，填写姓名、登录账号，角色选择<b>「超级管理员」</b>，初始密码可留空由系统自动生成。',
      '创建后弹窗会显示登录账号与初始密码，请先记录；退出登录，用<b>新建超级管理员账号</b>重新登录。',
      '回到「管理员与设置」，在 admin 这一行点击「删除」并确认；系统始终至少保留一名在职超级管理员，且不能删除当前登录账号。',
      '管理员账号每一行都有「工牌」按钮：超级管理员是黑金<b>金徽工牌</b>，普通管理员是蓝色<b>蓝徽工牌</b>，与橙色员工通行证明确区分；均可 3D 旋转、打印，扫码后直达登录页并自动填入账号（仍需输入密码）。',
      '管理员交接完成后，左侧「系统设置」和最右侧「手机扫码登录」卡片仍可随时使用。',
    ],
  },
  {
    icon: 'machines', title: '配置设备与产能', path: '左侧「设备管理」→ 新增 / 编辑设备',
    images: [{ src: '/tutorial/04-machines.jpg', caption: '设备管理页：维护立式加工中心、卧式加工中心、龙门精雕、FSW搅拌摩擦焊、铝材下料锯床、打磨机、液压整形机等设备的产能工时、状态与位置。' }],
    desc: '先把车间里的机台录入系统。每台设备的类型、每日产能工时和状态会直接影响智能排产结果与 7 天产能预测。',
    tips: [
      '点击「新增设备」，填写设备编号、名称、设备类型、品牌型号、每日产能工时和所在位置。',
      '设备类型：立式加工中心、卧式加工中心、龙门精雕、FSW搅拌摩擦焊、铝材下料锯床、打磨机、液压整形机、数控车床、钻攻中心、磨床、质检。',
      '设备状态分为运行 / 待机 / 保养 / 维修，保养或维修中的设备不会被排产引擎安排任务。',
    ],
  },
  {
    icon: 'employees', title: '添加员工并生成专属 3D 工牌', path: '左侧「员工与工牌」→ 新增员工',
    images: [{ src: '/tutorial/05-employees.jpg', caption: '员工与工牌页：新增员工时填写入职时间、上传照片并勾选可操作的机台，系统自动生成工号、账号、初始密码和 3D 二维码工牌。' }],
    desc: '新增员工时填写入职时间、上传照片并勾选他可以操作的机台，系统会自动生成员工工号、登录账号、初始密码和专属 3D 二维码工牌，员工扫码或输入账号密码即可登录。',
    tips: [
      '填写姓名、岗位、班次、电话，选择<b>入职时间</b>并上传<b>员工照片</b>（自动裁剪压缩保存在本机），再勾选<b>可操作机台</b>，系统会自动推导技能标签。',
      '创建成功后可点击「查看工牌」进入 3D 工牌：按住拖动可左右 / 上下旋转，点击「翻转看背面」查看公司正常上班时间、加班时间与两班倒班次；鼠标旋转到正面后，员工用手机扫二维码即可免密直达自己的加工任务。',
      '工牌支持「打印双面工牌」、下载二维码、复制链接；员工忘记密码可在员工列表点击「重置密码」，员工登录后也可在右上角账号菜单修改密码。',
    ],
  },
  {
    icon: 'orders', title: '新建订单并配置工艺路线', path: '左侧「订单管理」→ 新建订单',
    images: [{ src: '/tutorial/06-orders.jpg', caption: '新建订单弹窗：填写客户、产品、数量、售价、交期与优先级，并为每道工序选择设备类型、填写单件工时与单次装夹时间。' }],
    desc: '接到客户订单后，在「订单管理」点击「新建订单」，填写订单基本信息并配置工艺路线（本订单需要经过哪几道工序、每道工序用哪类设备、做多久）。',
    tips: [
      '填入客户、产品名称、图号、数量、单价、交期和优先级；金额会根据数量 × 单价自动计算。',
      '在工艺路线区点击「套用模板」可快速带出立式加工、轴类车削、板件精雕、FSW 焊接等常用路线，也可以自己添加工序行。',
      '每道工序选择<b>设备类型</b>，填写单件工时（分钟/件）和单次装夹时间（分钟）；质检工序请选择「质检」类型。',
    ],
  },
  {
    icon: 'schedule', title: '智能排产与产能管理', path: '左侧「智能排产」→ 点击「一键智能排产」或「手动排产」按钮',
    images: [
      { src: '/tutorial/07-schedule.jpg', caption: '智能排产看板：查看待排订单、设备负荷、7 天产能预测；点击「一键智能排产」自动分配，或点击「手动排产」自定义指定设备、操作员、工序与时间。' },
      { src: '/tutorial/07b-manual-schedule.jpg', caption: '手动排产弹窗：自由选择订单/产品、工序、设备、操作员、计划数量与计划起止时间（结束时间可留空自动推算）。' },
    ],
    desc: '打开「智能排产」查看待排订单和产能预测：点击「一键智能排产」由系统综合交期、优先级、设备产能、员工资质自动生成排程；支持同一员工同时安排多台机、同型号多台设备并行分担同一道工序数量，每道工序首件完工后下道工序有空闲同类型设备即可立即流转开排。也可以点击「手动排产」，自己指定某位员工在哪台设备上做哪张订单的哪道工序，以及本批次数量、开始时间和结束时间。',
    tips: [
      '排产前可以在「管理员与设置」调整每日排产起始小时和效率系数；每道工序按「单次装夹时间 + 第 1 件工时」计算首件完工时间，参数会直接影响自动排产的流转时刻。',
      '同型号多机并行时，一道工序会拆分出多个并行批次，在甘特图和订单详情中能看到「同型号 N 机并行」「并行批次 1/N…N/N」以及各批次的设备、员工与进度。',
      '「手动排产」可自由选择订单/产品、工序、设备、操作员、本批次计划数量、计划开始和结束时间（结束时间留空由系统按单件工时和单次装夹时间自动推算）；每次保存新增一个并行批次、不会覆盖已有排程，只校验设备时间冲突，同一员工可同时操作多台设备；已排满的工序会提示不能继续新增，未开始的批次可在排程详情中移除后再补排。',
      '订单数量或工艺变化后，订单会回到「待排产」，重新点击排产即可；未排产订单会在看板左侧列出。',
    ],
  },
  {
    icon: 'play', title: '员工登录工作台与扫码报工', path: '员工扫码 / 账号登录 → 我的加工任务 → 开始加工 / 报工 / 异常上报',
    images: [{ src: '/tutorial/08-employee.jpg', caption: '员工工作台：按机台显示被安排的订单、产品、工序总数、当前第几道工序、计划数量、已加工与合格/不良数量，并可开始、暂停、报工或上报异常。' }],
    desc: '员工扫码或输入工号、密码登录后，直接看到系统安排给他的机台和任务：正在做哪张订单、哪个产品、共几道工序、当前正在加工第几道工序、数量是多少。',
    tips: [
      '在「按机台查看」页可看到每台机台当前任务；点击「开始加工」开始计时，需要换料或处理问题时点击「暂停 / 继续」。',
      '加工完成或部分完成时点击「报工 / 完工」，填写本次合格数、不良数及不良原因；累计达到计划数量后本工序自动完成，整张订单完工后自动进入「待发货」。',
      '遇到设备、质量、物料等问题，点击「异常上报」，提交后会立即出现在管理员的「质量与异常」列表。',
    ],
  },
  {
    icon: 'shipping', title: '质量异常处理与发货出库', path: '左侧「质量与异常」处理异常 → 左侧「发货管理」登记发货',
    images: [{ src: '/tutorial/09-shipping.jpg', caption: '发货管理页：订单全部工序完工后进入待发货列表，填写物流公司、运单号、收货人和地址即可发货，支持分批发货。' }],
    desc: '管理员在「质量与异常」处理员工上报的问题并查看不良原因分布；订单全部工序完成后自动进入「发货管理」，登记物流信息并分批发货，发齐后订单变为「已发货」，完成从接单到出车间的闭环。',
    tips: [
      '「质量与异常」中点击待处理异常，填写处理结果并关闭；页面同时统计良率、不良原因排行与不良报工明细。',
      '「发货管理」选择待发货订单，填写本次发货数量、物流公司、运单号、收货人、电话、地址。',
      '支持分批发货：还有剩余数量时订单保持「待发货」，最后一次发齐后自动变为「已发货」。',
    ],
  },
  {
    icon: 'dashboard', title: '查看数据驾驶舱', path: '左侧「数据驾驶舱」',
    images: [{ src: '/tutorial/10-dashboard.jpg', caption: '数据驾驶舱：集中展示订单、产值、今日产量、良率、交付风险、7 天产能预测、设备利用率与动态事件。' }],
    desc: '「数据驾驶舱」是管理员的经营与生产总览：实时展示订单数量、生产中订单、今日产量、良率、准交率、交付风险预警、未来 7 天产能负荷与设备利用率。',
    tips: [
      '点击预警列表可以快速跳到对应的订单或页面处理风险。',
      '通过「7 天产能预测」可以提前判断设备是否排满，合理接单和调整交期。',
    ],
  },
  {
    icon: 'trash', title: '系统设置：清空初始数据、重建自己的订单', path: '左侧「系统设置」→ 右侧「清空初始数据」；本页上方即图文操作教学',
    images: [{ src: '/tutorial/11-settings.jpg', caption: '系统设置页：左侧是系统介绍（作者：曾扬）与图文操作教学；右侧是清空初始数据、数据概览与快捷入口。' }],
    desc: '系统首次安装会带有演示数据（默认订单、设备、员工等）。确认不再需要默认数据时，在本页右侧「清空初始数据」中一键清空全部订单、工艺路线、排程、报工、发货、异常和操作日志；如需重新维护设备与员工，也可勾选同时清空设备与员工账号。',
    tips: [
      '清空需要输入「清空数据」、当前超级管理员登录密码，并在最终确认框中再次确认，清空后不可恢复。',
      '管理员账号、公司名称、系统名称和排产参数始终保留；默认不勾选时设备与员工也保留。',
      '<b>演示数据独立隔离：</b>清空正式数据不会影响演示账号；演示账号每次登录仍会还原完整默认演示数据，放心给新同事学习使用。',
    ],
  },
];

function openGuidePreview(stepIndex, imgIndex = 0) {
  const step = SYSTEM_GUIDE_STEPS[stepIndex];
  const img = step && step.images && step.images[imgIndex];
  if (!img) return;
  openModal({
    title: step.title, subtitle: '图文操作教学 · 点击图片可放大查看', size: 'xl', eyebrow: `TUTORIAL · STEP ${stepIndex + 1}`,
    body: `<img class="guide-preview-img" src="${img.src}" alt="${esc(img.caption)}"><div class="guide-preview-cap">${icon('info', 14)} ${esc(img.caption)}</div>`,
    footer: `<button type="button" class="btn btn-primary" data-overlay-close>关闭预览</button>`,
  });
}

function renderSystemSettingsPage() {
  const content = $('#page-content');
  const d = state.settingsData;
  if (!content || !d) return;
  const counts = d.data_counts || { orders: 0, schedules: 0, reports: 0, shipments: 0, incidents: 0, machines: 0, employees: 0, logs: 0 };
  const isSuper = d.current_admin_role === '超级管理员' || state.user?.role === '超级管理员';
  const stepsHtml = SYSTEM_GUIDE_STEPS.map((s, i) => {
    const media = (s.images || []).map((img, idx) => `<img src="${img.src}" alt="${esc(img.caption)}" onclick="App.openGuidePreview(${i}, ${idx})">`).join('');
    return `<div class="sys-guide-step">
      <div class="guide-step-head">
        <div class="sys-guide-num">${i + 1}</div>
        <div class="guide-step-title"><b>${icon(s.icon, 16)} ${esc(s.title)}</b>${s.path ? `<span class="guide-step-path">${icon('mapPin', 12)} ${esc(s.path)}</span>` : ''}</div>
      </div>
      <div class="guide-step-content">
        <div class="guide-step-media ${(s.images || []).length > 1 ? 'multi' : ''}">${media}</div>
        <div class="guide-step-copy"><p>${s.desc}</p>${s.tips && s.tips.length ? `<ul>${s.tips.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}</div>
      </div>
    </div>`;
  }).join('');
  content.innerHTML = `<div class="page-enter">
    <div class="page-head">
      <div><div class="eyebrow">SYSTEM · 系统设置</div><h2>系统设置</h2><p>查看泽云工作台操作说明与系统介绍，并管理本机业务数据。</p></div>
    </div>
    <div class="settings-grid">
      <div class="settings-stack">
        <section class="card card-pad sys-intro-card">
          <div class="card-head"><div><h3>${icon('info', 18)} 系统介绍</h3><p>系统介绍-作者：曾扬</p></div><span class="sys-version-tag">CNC MES · 离线版</span></div>
          <p class="sys-intro-text"><b>泽云工作台</b>是一套面向 CNC 机加工车间的智能生产管理系统，覆盖订单接收、工艺路线、设备与产能管理、智能排产、员工扫码报工、质量异常、发货出库和数据分析全流程。系统完全离线运行，数据保存在本机，帮助工厂把每一张订单、每一台设备、每一位员工都安排得清清楚楚。</p>
          <div class="sys-author-line">${icon('user', 15)} 作者：<b>曾扬</b></div>
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('book', 18)} 操作说明 · 图文操作教学</h3><p>从登录、配置设备员工、接单排产到员工报工、发货出库，跟着 10 个图文步骤操作即可；点击任意图片可放大查看</p></div></div>
          <div class="guide-tutorial-head"><span class="guide-tutorial-title">${icon('book', 15)} 图文操作教学（共 ${SYSTEM_GUIDE_STEPS.length} 步）</span><span>每个步骤含界面截图 + 操作路径 + 要点提示</span></div>
          <div class="sys-guide-list">${stepsHtml}</div>
        </section>
      </div>
      <div class="settings-stack">
        <section class="card card-pad sys-data-card">
          <div class="card-head"><div><h3>${icon('trash', 18)} 清空初始数据</h3><p>删除演示 / 初始数据，从零开始建立自己的订单</p></div></div>
          <div class="sys-data-counts">
            <div><b>${counts.orders}</b><span>订单</span></div>
            <div><b>${counts.schedules}</b><span>排程</span></div>
            <div><b>${counts.reports}</b><span>报工</span></div>
            <div><b>${counts.shipments}</b><span>发货</span></div>
            <div><b>${counts.incidents}</b><span>异常</span></div>
            <div><b>${counts.machines}</b><span>设备</span></div>
            <div><b>${counts.employees}</b><span>员工</span></div>
            <div><b>${counts.logs}</b><span>日志</span></div>
          </div>
          <div class="sys-danger-box">
            <b>${icon('warning', 16)} 清空说明</b>
            <ul>
              <li>默认清空：全部订单、工艺路线、排程、报工、发货、异常记录和操作日志。</li>
              <li>可选同时清空：全部设备、员工账号及工牌二维码（员工将无法再登录）。</li>
              <li>始终保留：管理员账号、公司名称、系统名称与排产参数。</li>
              <li>演示数据隔离：演示账号使用独立的默认演示数据，与正式数据互不影响。</li>
            </ul>
          </div>
          <button type="button" class="btn btn-danger-solid btn-block" ${isSuper ? '' : 'disabled title="仅超级管理员可以清空初始数据"'} onclick="App.openClearDataModal()">${icon('trash', 16)} 清空初始数据</button>
          <p class="hint" style="margin-top:10px;line-height:1.65">${isSuper ? '点击后需输入「清空数据」和当前管理员登录密码，并再次确认；清空后数据无法恢复。' : '当前账号不是超级管理员，仅超级管理员可以清空初始数据。'}</p>
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('activity', 18)} 数据概览</h3><p>清空后可以从「订单管理」新建第一张自己的订单</p></div></div>
          <div class="sys-quick-links">
            <button type="button" class="btn btn-soft btn-sm" onclick="App.go('orders')">${icon('orders', 14)} 去订单管理</button>
            <button type="button" class="btn btn-soft btn-sm" onclick="App.go('machines')">${icon('machines', 14)} 去设备管理</button>
            <button type="button" class="btn btn-soft btn-sm" onclick="App.go('employees')">${icon('employees', 14)} 去员工与工牌</button>
            <button type="button" class="btn btn-soft btn-sm" onclick="App.go('settings')">${icon('settings', 14)} 管理员与设置</button>
          </div>
        </section>
      </div>
    </div>
  </div>`;
}

async function openClearDataModal() {
  if (state.user?.role !== '超级管理员') { toast('仅超级管理员可以清空初始数据', 'error'); return; }
  let d = state.settingsData;
  if (!d) { try { d = await api('/api/settings'); state.settingsData = d; } catch (e) { toast(e.message, 'error'); return; } }
  const c = d.data_counts || { orders: 0, schedules: 0, reports: 0, shipments: 0, incidents: 0, machines: 0, employees: 0, logs: 0 };
  const body = `<form id="clear-data-form" class="modal-form" onsubmit="App.submitClearData(event)">
    <div class="form-error" id="clear-data-error"></div>
    <div class="sys-danger-alert">${icon('warning', 18)}<div><b>高危操作：初始数据清空后无法恢复</b><p>将永久删除当前全部 <b>${c.orders}</b> 张订单、<b>${c.schedules}</b> 条排程、<b>${c.reports}</b> 条报工、<b>${c.shipments}</b> 条发货记录、<b>${c.incidents}</b> 条异常记录以及 <b>${c.logs}</b> 条操作日志，清空后即可从零建立自己的订单。</p></div></div>
    <label class="sys-clear-check"><input type="checkbox" name="clear_base_data"> <span>同时清空全部设备（当前 ${c.machines} 台）与员工账号（当前 ${c.employees} 人，含工牌二维码）</span></label>
    <div class="field"><label>请输入「清空数据」以确认 <span class="req">*</span></label><input class="inp" name="confirm_text" placeholder="清空数据" autocomplete="off" required></div>
    <div class="field"><label>当前管理员登录密码 <span class="req">*</span></label><input class="inp" type="password" name="password" placeholder="输入当前超级管理员账号的密码" autocomplete="current-password" required></div>
    <p class="hint" style="line-height:1.65">管理员账号、公司名称、系统名称与排产参数会被保留。点击下方按钮后还会弹出最终确认框，需要再次确认才会执行清空。</p>
  </form>`;
  openModal({
    title: '清空初始数据', subtitle: '清空订单与生产记录，保留管理员账号和系统设置', size: 'md', eyebrow: 'CLEAR DATA', body,
    footer: `<button type="button" class="btn btn-soft" data-overlay-close>取消</button><button type="submit" form="clear-data-form" class="btn btn-danger-solid">${icon('trash', 15)} 确认清空初始数据</button>`,
    onMount(root) {
      const errEl = $('#clear-data-error', root);
      const form = $('#clear-data-form', root);
      if (form) form.addEventListener('input', () => { if (errEl) errEl.classList.remove('show'); });
    },
  });
}

async function submitClearData(e) {
  e.preventDefault();
  const f = e.target;
  const errEl = $('#clear-data-error');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.classList.add('show'); } toast(msg, 'error'); };
  const confirmText = (f.confirm_text.value || '').trim();
  const password = f.password.value || '';
  const clearBase = !!f.clear_base_data.checked;
  if (confirmText !== '清空数据') return showErr('请输入「清空数据」以确认操作');
  if (!password) return showErr('请输入当前管理员登录密码');
  const ok = await confirmDialog({
    title: '再次确认：清空初始数据',
    message: clearBase
      ? '确定要永久清空全部订单、工艺路线、排程、报工、发货、异常记录和操作日志，并同时删除全部设备与员工账号（含工牌二维码）吗？此操作不可恢复。'
      : '确定要永久清空全部订单、工艺路线、排程、报工、发货、异常记录和操作日志吗？管理员账号、公司名称与排产参数会保留，此操作不可恢复。',
    okText: '确定清空', cancelText: '再想想', danger: true,
  });
  if (!ok) return;
  const btn = document.querySelector('button[form="clear-data-form"]');
  setBtnLoading(btn, true, '正在清空…');
  try {
    const res = await api('/api/system/clear-data', { method: 'POST', body: { password, confirm_text: confirmText, clear_base_data: clearBase } });
    closeAllOverlays();
    state.settingsData = null; state.dashData = null; state.orders = []; state.orderDetail = null;
    state.scheduleData = null; state.machinesData = null; state.employeesData = null;
    state.qualityData = null; state.shipData = null; state.empWs = null;
    ['schedule', 'orders', 'shipping', 'machines', 'employees', 'quality'].forEach(k => updateNavBadge(k, 0));
    toast(res.message || '初始数据已清空，现在可以从零建立自己的订单了', 'success', 4200);
    go('orders');
  } catch (err) { showErr(err.message); }
  finally { setBtnLoading(btn, false); }
}

Object.assign(window.PAGE_RENDERERS, {
  dashboard: loadDashboard,
  orders: loadOrders,
  schedule: loadSchedule,
  machines: loadMachines,
  employees: loadEmployees,
  quality: loadQuality,
  shipping: loadShipping,
  system: loadSystemSettings,
  settings: loadSettings,
});