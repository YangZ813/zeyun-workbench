'use strict';

/* ==========================================================================
   应用入口：暴露全局 App 方法、初始化、扫码路由处理
   ========================================================================== */
window.App = {
  /* ---- 登录与会话（core.js） ---- */
  switchLoginTab,
  login,
  togglePw,
  forgotTip,
  quickLogin,
  demoQuickLogin,
  startCameraScan,
  scanLoginFromInput,
  demoEmployeeLogin,
  logout,
  closeMobileSidebar,
  openMobileSidebar,
  openAlerts,
  openAlertTarget,
  openProfileMenu,
  openChangePwModal,
  submitChangePw,
  go,
  refreshPage() {
    if (state.user && state.user.type === 'employee') { loadEmployeeWorkspace(true); return; }
    refreshPage();
  },
  loadPage,
  closeTopOverlay,
  closeAllOverlays,

  /* ---- 订单（admin-ops.js） ---- */
  setOrderFilter,
  filterOrders,
  openOrderDetail,
  deleteOrder,
  voidOrder,
  submitVoidOrder,
  openOrderModal,
  submitOrder,
  applyRouteTemplate,
  addProcRow,
  removeProcRow,
  updateOrderAmountHint,

  /* ---- 智能排产（admin-ops.js） ---- */
  autoScheduleAll,
  scheduleOrder,
  finishScheduleResult,
  openScheduleDetail,
  openOrderFromSchedule,
  openManualSchedule,
  onManualOrderChange,
  onManualProcessChange,
  onManualMachineChange,
  onManualQtyChange,
  submitManualSchedule,
  deleteSchedule,

  /* ---- 设备 / 员工（admin-resources.js） ---- */
  openMachineModal,
  submitMachine,
  deleteMachine,
  openEmployeeModal,
  submitEmployee,
  deleteEmployee,
  openBadge,
  printBadge,
  downloadBadgeQR,
  copyBadgeLink,
  resetEmployeePassword,
  filterEmployees,
  onEmployeePhotoChange,
  clearEmployeePhoto,
  badge3dFlip,
  badge3dToggleSpin,
  badge3dReset,
  openAdminBadge,
  printAdminBadge,
  downloadAdminQR,
  copyAdminLink,

  /* ---- 质量与异常 ---- */
  openIncidentModal,
  submitIncident,
  openIncidentHandle,
  submitIncidentHandle,

  /* ---- 发货 ---- */
  openShipmentModal,
  submitShipment,

  /* ---- 设置与管理员 ---- */
  saveSettings,
  openAdminModal,
  submitAdmin,
  openAdminResetPw,
  toggleAdmin,
  deleteAdmin,
  downloadLoginQR,
  copyLoginUrl,

  /* ---- 系统设置 ---- */
  openClearDataModal,
  submitClearData,
  openGuidePreview,

  /* ---- 员工端（employee.js） ---- */
  empRefresh,
  empSwitchTab,
  empTaskAction,
  openEmpReportModal,
  empReportCalc,
  submitEmpReport,
  openEmpIncidentModal,
  submitEmpIncident,
};

/* ---------------------------- 扫码链接处理 ---------------------------- */
function readBadgeTokenFromUrl() {
  const hash = location.hash || '';
  const search = location.search || '';
  const m = hash.match(/[?&]badge=([^&#]+)/) || search.match(/[?&]badge=([^&#]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
}

function clearBadgeFromUrl() {
  try {
    history.replaceState(null, '', location.pathname + (location.search || ''));
  } catch (e) {
    try { location.hash = ''; } catch (e2) { /* ignore */ }
  }
}

async function handleScanLink() {
  const token = readBadgeTokenFromUrl();
  if (!token) return false;
  clearBadgeFromUrl();
  if (state.user) closeAllOverlays();
  state.loginTab = 'qr';
  state.loginError = '';
  try {
    await scanLoginFromToken(token, true);
    toast('扫码登录成功，欢迎进入员工工作台', 'success', 2600);
  } catch (err) {
    state.loginTab = 'qr';
    state.loginError = '工牌验证失败：' + (err.message || '请重试');
    state.loginPrefill = null;
    showLogin();
    state.loginTab = 'qr';
    state.loginError = '工牌验证失败：' + (err.message || '请重试');
    renderLogin();
    const inp = document.querySelector('#qr-token-input');
    if (inp) inp.value = token;
    toast(state.loginError, 'error', 4200);
  }
  return true;
}

/* ---------------------------- 手机登录二维码入口 ---------------------------- */
function loginHashParams() {
  const m = (location.hash || '').match(/^#\/login(?:\?(.*))?$/i);
  if (!m) return null;
  return new URLSearchParams(m[1] || '');
}
function isLoginHash() {
  return !!loginHashParams();
}
function openLoginFromQr() {
  const params = loginHashParams() || new URLSearchParams();
  const account = (params.get('account') || '').trim();
  const role = params.get('role') || '';
  stopCamera();
  closeAllOverlays();
  clearSession();
  state.loginTab = 'account';
  state.loginError = '';
  state.loginPrefill = account ? { username: account } : null;
  try { history.replaceState(null, '', location.pathname + (location.search || '')); } catch (e) { /* ignore */ }
  showLogin();
  if (account) {
    const roleLabel = role === 'super' ? '超级管理员工牌' : role === 'admin' ? '管理员工牌' : '账号二维码';
    toast(`已识别${roleLabel}，已自动填入账号 ${account}，请输入登录密码`, 'info', 3600);
    setTimeout(() => { const pw = $('#login-password'); if (pw) pw.focus(); }, 80);
  } else {
    toast('已打开登录界面，请登录您的账号', 'info', 2400);
  }
}

/* ---------------------------- 启动 ---------------------------- */
let _booting = false;
async function bootApp() {
  if (_booting) return;
  _booting = true;

  // 1) 拉取系统配置（公司名称 / 局域网地址等）
  try {
    const meta = await api('/api/meta', { skipAuthRedirect: true });
    state.meta = { ...state.meta, ...meta };
    const sysName = meta.system_name || '泽云工作台';
    document.title = `${sysName} · CNC 智能生产管理系统`;
  } catch (err) {
    console.error('[boot] 获取系统信息失败', err);
  }

  // 2) 优先处理工牌扫码链接（#/scan?badge=...）
  const handled = await handleScanLink();
  if (handled) { _booting = false; return; }

  // 2.5) 手机扫描系统登录二维码（#/login）→ 直达登录界面
  if (isLoginHash()) {
    openLoginFromQr();
    _booting = false;
    return;
  }

  // 3) 如果本地保存了登录凭证，尝试免登录进入
  if (state.token) {
    try {
      const me = await api('/api/auth/me', { skipAuthRedirect: true });
      if (me && me.user) {
        saveSession(state.token, me.user);
        enterApp(me.user);
        _booting = false;
        return;
      }
    } catch (err) {
      // 凭证失效：清除后展示登录页
      clearSession();
    }
  }

  showLogin();
  _booting = false;
}

// 浏览器地址栏粘贴扫码链接、手机扫码后跳转等场景
window.addEventListener('hashchange', () => {
  if (readBadgeTokenFromUrl()) { handleScanLink(); return; }
  if (isLoginHash()) openLoginFromQr();
});
window.addEventListener('popstate', () => {
  if (readBadgeTokenFromUrl()) { handleScanLink(); return; }
  if (isLoginHash()) openLoginFromQr();
});

// 顶部会话保持：每分钟刷新一次顶栏日期与管理员提醒数字（轻量、不打扰输入）
setInterval(() => {
  if (!state.user) return;
  if (state.user.type === 'admin') setTopbarDate();
}, 60000);

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootApp);
} else {
  bootApp();
}