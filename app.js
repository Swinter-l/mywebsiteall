/* ===== 词云灵感 · 校园记忆墙 — front-end ===== */
(function () {
  "use strict";

  /* ---------- Small helpers ---------- */
  const $ = (s, p) => (p || document).querySelector(s);
  const $$ = (s, p) => [...(p || document).querySelectorAll(s)];
  const esc = (s) => {
    if (s == null) return "";
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };
  const icon = (name, cls) =>
    `<svg class="ico${cls ? " " + cls : ""}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

  function toast(msg, ms) {
    let c = $(".toast-container");
    if (!c) { c = document.createElement("div"); c.className = "toast-container"; document.body.appendChild(c); }
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = msg;
    c.appendChild(t);
    setTimeout(() => t.remove(), ms || 3000);
  }

  function formatDateTime(dateStr) {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function timeAgo(dateStr) {
    if (!dateStr) return "";
    const ts = new Date(dateStr).getTime();
    const diff = Date.now() - ts;
    if (diff < 60000) return "刚刚";
    if (diff < 3600000) return Math.floor(diff / 60000) + "分钟前";
    if (diff < 86400000) return Math.floor(diff / 3600000) + "小时前";
    if (diff < 2592000000) return Math.floor(diff / 86400000) + "天前";
    return formatDateTime(dateStr);
  }

  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = s.charCodeAt(i) + ((h << 5) - h);
    return Math.abs(h);
  }

  const CAT_COLORS = { "活动": "#9c3a2b", "学习": "#314f6e", "社团": "#2c5a46", "生活": "#8a6416", "心情": "#8b4b5e", "其他": "#6f7a72" };
  // Cloud words use the same fixed category palette as chips/tags (P2-8).
  // Light variants for small words to keep contrast on cork; dark for big words.
  const CAT_CLOUD_LIGHT = { "活动": "#f3d9c8", "学习": "#d4e0ec", "社团": "#d3e4da", "生活": "#ecdcb8", "心情": "#e8d3da", "其他": "#dde2dd" };

  /* ---------- API ---------- */
  const API_BASE = "/api";
  let authToken = localStorage.getItem("cb_token");
  let currentUser = null;

  async function api(path, options = {}) {
    const headers = {};
    if (options.body && !(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
    if (authToken) headers["Authorization"] = "Bearer " + authToken;
    let res;
    try {
      res = await fetch(API_BASE + path, { ...options, headers: { ...headers, ...(options.headers || {}) } });
    } catch (e) {
      throw new Error("网络连接失败，请稍后再试");
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    if (!res.ok) {
      const err = new Error(data.error || "请求失败");
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function checkAuth() {
    if (!authToken) return false;
    try {
      const data = await api("/auth/me");
      currentUser = data.user;
      return true;
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        authToken = null;
        currentUser = null;
        localStorage.removeItem("cb_token");
      }
      return false;
    }
  }

  /* ---------- Password toggle (eye icon) ---------- */
  $$(".toggle-pw").forEach((btn) => {
    btn.onclick = () => {
      const input = $("#" + btn.dataset.target);
      if (!input) return;
      const isPassword = input.type === "password";
      input.type = isPassword ? "text" : "password";
      const useEl = $("use", btn);
      if (useEl) useEl.setAttribute("href", isPassword ? "#i-eye-off" : "#i-eye");
      btn.setAttribute("aria-label", isPassword ? "隐藏密码" : "显示密码");
      input.focus();
    };
  });

  /* ---------- Password strength meter ---------- */
  function calcPwStrength(pw) {
    if (!pw) return null;
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^a-zA-Z0-9]/.test(pw)) score++;
    if (score <= 2) return "weak";
    if (score <= 3) return "medium";
    return "strong";
  }
  const PW_LABELS = { weak: "弱", medium: "中", strong: "强" };
  function updatePwStrength(inputId, strengthId) {
    const input = $("#" + inputId);
    const el = $("#" + strengthId);
    if (!input || !el) return;
    input.addEventListener("input", () => {
      const level = calcPwStrength(input.value);
      if (!level) { el.hidden = true; return; }
      el.hidden = false;
      el.dataset.level = level;
      $(".pw-label", el).textContent = PW_LABELS[level];
    });
  }
  updatePwStrength("regPass", "regPwStrength");
  updatePwStrength("editNewPass", "editPwStrength");

  /* ---------- Input validation helpers ---------- */
  function setFieldError(input, msg) {
    input.classList.add("is-invalid");
    input.classList.remove("is-valid");
    let errEl = input.closest(".field")?.querySelector(".field-error");
    if (!errEl) {
      errEl = document.createElement("div");
      errEl.className = "field-error";
      const wrap = input.closest(".input-wrap");
      (wrap || input).parentNode.appendChild(errEl);
    }
    errEl.textContent = msg;
  }
  function clearFieldError(input) {
    input.classList.remove("is-invalid");
    const errEl = input.closest(".field")?.querySelector(".field-error");
    if (errEl) errEl.textContent = "";
  }
  function setFieldValid(input) {
    input.classList.remove("is-invalid");
    input.classList.add("is-valid");
    clearFieldError(input);
  }

  // Real-time validation for register form
  const regUserInput = $("#regUser");
  const regNickInput = $("#regNick");
  const regPassInput = $("#regPass");
  const regPass2Input = $("#regPass2");
  let regUsernameTimer;

  if (regUserInput) {
    regUserInput.addEventListener("input", () => {
      const v = regUserInput.value.trim();
      if (!v) { clearFieldError(regUserInput); return; }
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(v)) {
        setFieldError(regUserInput, "3-20 位字母、数字或下划线");
        return;
      }
      clearFieldError(regUserInput);
      clearTimeout(regUsernameTimer);
      regUsernameTimer = setTimeout(async () => {
        try {
          await api("/auth/check-username?u=" + encodeURIComponent(v));
          setFieldValid(regUserInput);
        } catch { setFieldError(regUserInput, "用户名已被占用"); }
      }, 400);
    });
  }
  if (regNickInput) {
    regNickInput.addEventListener("input", () => {
      const v = regNickInput.value.trim();
      if (!v) { clearFieldError(regNickInput); return; }
      if (v.length > 12) { setFieldError(regNickInput, "昵称最多 12 字"); return; }
      setFieldValid(regNickInput);
    });
  }
  if (regPassInput) {
    regPassInput.addEventListener("input", () => {
      const v = regPassInput.value;
      if (!v) { clearFieldError(regPassInput); return; }
      if (v.length < 8) { setFieldError(regPassInput, "至少 8 位"); return; }
      setFieldValid(regPassInput);
      // Also recheck confirm
      if (regPass2Input && regPass2Input.value) {
        if (regPass2Input.value !== v) setFieldError(regPass2Input, "两次密码不一致");
        else setFieldValid(regPass2Input);
      }
    });
  }
  if (regPass2Input) {
    regPass2Input.addEventListener("input", () => {
      const v = regPass2Input.value;
      if (!v) { clearFieldError(regPass2Input); return; }
      if (v !== regPassInput.value) { setFieldError(regPass2Input, "两次密码不一致"); return; }
      setFieldValid(regPass2Input);
    });
  }

  /* ---------- Auth modal ---------- */
  const authPage = $("#authPage");
  const loginForm = $("#loginForm");
  const registerForm = $("#registerForm");
  const forgotForm = $("#forgotForm");
  const loginHint = $("#loginHint");
  const regHint = $("#regHint");
  const forgotHint = $("#forgotHint");
  const authTitle = $("#authTitle");
  const authSub = $("#authSub");
  let pendingIntent = null;

  const AUTH_COPY = {
    login: { title: "回到墙上", sub: "登录后，可以贴词条、留句话、收藏喜欢的记忆。" },
    register: { title: "写上你的名字", sub: "注册之后，就可以在这面墙上贴词、留言。" },
    forgot: { title: "找回密码", sub: "输入用户名，联系管理员获取重置码后设置新密码。" }
  };

  function setHint(el, msg) { el.textContent = msg || ""; el.hidden = !msg; }

  function authMode(mode) {
    const isLogin = mode === "login";
    const isReg = mode === "register";
    const isForgot = mode === "forgot";
    loginForm.hidden = !isLogin;
    registerForm.hidden = !isReg;
    forgotForm.hidden = !isForgot;
    authTitle.textContent = AUTH_COPY[mode].title;
    authSub.textContent = AUTH_COPY[mode].sub;
    setHint(loginHint, "");
    setHint(regHint, "");
    setHint(forgotHint, "");
  }

  function openAuth(intent, message) {
    if (intent) pendingIntent = intent;
    if (authPage.hidden) authMode("login");
    if (message) authSub.textContent = message;
    authPage.hidden = false;
    document.body.classList.add("auth-open");
    setTimeout(() => {
      const target = loginForm.hidden ? $("#regUser") : $("#loginUser");
      if (target) target.focus();
    }, 40);
  }

  function closeAuth() {
    authPage.hidden = true;
    document.body.classList.remove("auth-open");
    pendingIntent = null;
    setHint(loginHint, "");
    setHint(regHint, "");
  }

  $("#authCloseBtn").onclick = closeAuth;
  $("#authBrowseBtn").onclick = closeAuth;
  $$("[data-auth-close]").forEach((b) => b.addEventListener("click", closeAuth));

  $("#showRegisterBtn").onclick = () => authMode("register");
  $("#showLoginBtn").onclick = () => authMode("login");
  $("#showForgotBtn").onclick = () => authMode("forgot");
  $("#backToLoginBtn").onclick = () => authMode("login");

  // Forgot password flow
  let forgotPhase = "request"; // "request" → "reset"
  $("#forgotForm").onsubmit = async (e) => {
    e.preventDefault();
    if (forgotPhase === "request") {
      const user = $("#forgotUser").value.trim();
      if (!user) { setHint(forgotHint, "请输入用户名"); return; }
      setHint(forgotHint, "正在查询…");
      try {
        await api("/auth/forgot-password", { method: "POST", body: JSON.stringify({ username: user }) });
        setHint(forgotHint, "");
        toast("请联系管理员获取重置码");
        forgotPhase = "reset";
        $("#resetCodeField").hidden = false;
        $("#resetPassField").hidden = false;
        $("#resetSubmitBtn").hidden = false;
        $("#forgotSubmitBtn").hidden = true;
        $("#resetCode").focus();
      } catch (err) { setHint(forgotHint, err.message); }
    } else {
      const token = $("#resetCode").value.trim();
      const newPass = $("#resetNewPass").value;
      if (!token) { setHint(forgotHint, "请输入重置码"); return; }
      if (newPass.length < 8) { setHint(forgotHint, "新密码至少 8 位"); return; }
      setHint(forgotHint, "正在重置…");
      try {
        await api("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, newPassword: newPass }) });
        toast("密码已重置，请登录");
        forgotPhase = "request";
        $("#resetCodeField").hidden = true;
        $("#resetPassField").hidden = true;
        $("#resetSubmitBtn").hidden = true;
        $("#forgotSubmitBtn").hidden = false;
        $("#forgotForm").reset();
        authMode("login");
      } catch (err) { setHint(forgotHint, err.message); }
    }
  };

  function afterAuth() {
    const intent = pendingIntent;
    closeAuth();
    updateHeader();
    if (intent === "publish") { switchView("publish"); return; }
    refreshCurrentView();
  }

  loginForm.onsubmit = async (e) => {
    e.preventDefault();
    const user = $("#loginUser").value.trim();
    const pass = $("#loginPass").value;
    if (!user || !pass) { setHint(loginHint, "请输入用户名和密码"); return; }
    setHint(loginHint, "登录中…");
    try {
      const data = await api("/auth/login", { method: "POST", body: JSON.stringify({ username: user, password: pass }) });
      authToken = data.token;
      currentUser = data.user;
      localStorage.setItem("cb_token", authToken);
      loginForm.reset();
      afterAuth();
      toast("欢迎回来，" + currentUser.nickname);
    } catch (err) {
      setHint(loginHint, err.message);
    }
  };

  registerForm.onsubmit = async (e) => {
    e.preventDefault();
    const user = $("#regUser").value.trim();
    const nick = $("#regNick").value.trim();
    const pass = $("#regPass").value;
    const pass2 = $("#regPass2").value;
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(user)) { setHint(regHint, "用户名需 3-20 位字母、数字或下划线"); regUserInput?.focus(); return; }
    if (!nick || nick.length > 12) { setHint(regHint, "昵称 1-12 字"); regNickInput?.focus(); return; }
    if (pass.length < 8) { setHint(regHint, "密码至少 8 位"); regPassInput?.focus(); return; }
    if (pass !== pass2) { setHint(regHint, "两次输入的密码不一样"); regPass2Input?.focus(); return; }
    setHint(regHint, "注册中…");
    try {
      const data = await api("/auth/register", { method: "POST", body: JSON.stringify({ username: user, password: pass, nickname: nick }) });
      authToken = data.token;
      currentUser = data.user;
      localStorage.setItem("cb_token", authToken);
      registerForm.reset();
      afterAuth();
      toast("注册成功，欢迎 " + nick);
    } catch (err) {
      setHint(regHint, err.message);
    }
  };

  const loginBtn = $("#loginBtn");
  const avatarBtn = $("#avatarBtn");
  const logoutBtn = $("#logoutBtn");
  const adminBtn = $("#adminBtn");

  const notifBtn = $("#notifBtn");
  const notifBadge = $("#notifBadge");
  let notifPanelEl = null;

  async function refreshNotifCount() {
    if (!currentUser) { notifBtn.hidden = true; return; }
    notifBtn.hidden = false;
    try {
      const data = await api("/notifications/unread-count");
      const count = data.count || 0;
      notifBadge.textContent = count > 99 ? "99+" : String(count);
      notifBadge.hidden = count === 0;
    } catch (_) { /* silent */ }
  }

  function closeNotifPanel() {
    if (notifPanelEl) { notifPanelEl.remove(); notifPanelEl = null; }
  }

  async function openNotifPanel() {
    if (notifPanelEl) { closeNotifPanel(); return; }
    const panel = document.createElement("div");
    panel.className = "notif-panel";
    panel.innerHTML = '<div class="notif-panel-head"><h3>通知</h3><button class="notif-mark-read" type="button">全部已读</button></div><div class="notif-list"><p class="notif-empty">加载中…</p></div>';
    document.body.appendChild(panel);
    notifPanelEl = panel;

    // Mark all read
    panel.querySelector(".notif-mark-read").onclick = async () => {
      try { await api("/notifications/read-all", { method: "POST" }); refreshNotifCount(); renderNotifList(panel); } catch (err) { toast(err.message); }
    };

    // Click outside to close
    const outsideHandler = (e) => { if (!panel.contains(e.target) && e.target !== notifBtn) { closeNotifPanel(); document.removeEventListener("click", outsideHandler, true); } };
    setTimeout(() => document.addEventListener("click", outsideHandler, true), 0);

    renderNotifList(panel);
  }

  async function renderNotifList(panel) {
    const listEl = panel.querySelector(".notif-list");
    try {
      const data = await api("/notifications?limit=20");
      const notifs = data.notifications || [];
      if (!notifs.length) { listEl.innerHTML = '<p class="notif-empty">暂无通知</p>'; return; }
      listEl.innerHTML = notifs.map((n) => `<div class="notif-item ${n.is_read ? "" : "is-unread"}" data-nid="${n.id}" data-link="${esc(n.link || "")}">
        <div class="notif-item-text">${esc(n.content)}</div>
        <div class="notif-item-time">${timeAgo(n.created_at)}</div>
      </div>`).join("");
      $$(".notif-item", listEl).forEach((item) => {
        item.onclick = async () => {
          const nid = parseInt(item.dataset.nid, 10);
          const link = item.dataset.link;
          if (item.classList.contains("is-unread")) {
            try { await api(`/notifications/${nid}/read`, { method: "POST" }); } catch (_) {}
          }
          closeNotifPanel();
          refreshNotifCount();
          if (link) window.location.hash = link;
        };
      });
    } catch (err) { listEl.innerHTML = `<p class="notif-empty">${esc(err.message)}</p>`; }
  }

  notifBtn.onclick = (e) => { e.stopPropagation(); openNotifPanel(); };

  function updateHeader() {
    const logged = !!currentUser;
    loginBtn.style.visibility = logged ? "hidden" : "visible";
    loginBtn.hidden = false; // always in DOM for layout stability
    avatarBtn.hidden = !logged;
    $("#userMenuWrap").hidden = !logged;
    adminBtn.hidden = !logged || currentUser.role !== "admin";
    notifBtn.hidden = !logged;
    if (logged) {
      const hImg = $("#headerAvatarImg");
      const hCircle = $("#avatarCircle");
      if (currentUser.avatar_url) {
        hImg.src = currentUser.avatar_url;
        hImg.hidden = false;
        hCircle.hidden = true;
      } else {
        hImg.hidden = true;
        hCircle.hidden = false;
        hCircle.textContent = (currentUser.nickname || "U").charAt(0).toUpperCase();
      }
      refreshNotifCount();
    } else {
      closeNotifPanel();
      notifBadge.hidden = true;
      closeUserMenu();
    }
    // Update AI button visibility on login/logout
    if (typeof checkAiStatus === "function") checkAiStatus();
  }

  /* User dropdown menu (admin / logout) */
  const userMenuToggle = $("#userMenuToggle");
  const userMenu = $("#userMenu");
  function closeUserMenu() {
    userMenu.hidden = true;
    userMenuToggle.setAttribute("aria-expanded", "false");
  }
  userMenuToggle.onclick = (e) => {
    e.stopPropagation();
    const open = userMenu.hidden;
    userMenu.hidden = !open;
    userMenuToggle.setAttribute("aria-expanded", String(open));
  };
  document.addEventListener("click", (e) => {
    if (!userMenu.hidden && !e.target.closest("#userMenuWrap")) closeUserMenu();
  });

  loginBtn.onclick = () => openAuth();
  avatarBtn.onclick = () => { if (!currentUser) { openAuth(); return; } switchView("profile"); };
  logoutBtn.onclick = async () => {
    closeUserMenu();
    try { await api("/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
    currentUser = null;
    authToken = null;
    localStorage.removeItem("cb_token");
    updateHeader();
    toast("已退出登录");
    if (currentView === "profile" || currentView === "admin") switchView("cloud");
    else refreshCurrentView();
  };

  /* ---------- Navigation ---------- */
  let currentView = "cloud";
  let previousView = "cloud";
  let detailReturnView = "feed";

  function switchView(view) {
    if (view !== "detail" && location.hash.indexOf("#entry/") === 0) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    if (view !== "profile" && location.hash.indexOf("#user/") === 0) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    previousView = currentView;
    currentView = view;
    $$(".view-panel").forEach((p) => p.classList.remove("active"));
    const panel = $("#" + view + "View");
    if (panel) panel.classList.add("active");
    $$(".view-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === view));
    document.body.classList.toggle("detail-view-active", view === "detail");
    if (typeof updateDetailMobileChrome === "function") updateDetailMobileChrome();
    window.scrollTo(0, 0);
    // Reset page title when leaving detail/profile
    if (view !== "detail") document.title = "词云灵感 · 校园记忆墙";
    if (view === "cloud") renderCloud();
    if (view === "cloud") loadDailyPrompt();
    if (view === "feed") renderFeed();
    if (view === "profile") renderProfile();
    if (view === "admin") renderAdmin();
    if (window.Xiaoyi && window.Xiaoyi.settleTo) window.Xiaoyi.settleTo(view);
  }

  function refreshCurrentView() {
    if (currentView === "cloud") renderCloud();
    else if (currentView === "feed") renderFeed();
    else if (currentView === "detail") { if (currentEntryId) openDetail(currentEntryId, true); }
    else if (currentView === "profile") renderProfile();
    else if (currentView === "admin") renderAdmin();
  }

  $$(".view-tab").forEach((t) => t.onclick = () => switchView(t.dataset.view));
  const brandHome = $("#brandHome");
  brandHome.onclick = () => switchView("cloud");
  brandHome.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); switchView("cloud"); } };

  /* ---------- Cloud view ---------- */
  const CLOUD_PAGE_SIZE = 30;
  let cloudAllWords = [];
  let cloudPage = 0;

  function getCloudTotalPages() {
    return Math.max(1, Math.ceil(cloudAllWords.length / CLOUD_PAGE_SIZE));
  }

  function renderCloudPage() {
    const field = $("#cloudField");
    const pager = $("#cloudPager");
    const totalPages = getCloudTotalPages();
    const start = cloudPage * CLOUD_PAGE_SIZE;
    const pageWords = cloudAllWords.slice(start, start + CLOUD_PAGE_SIZE);
    const maxScore = Math.max(...cloudAllWords.map((w) => w.score), 1);

    // 先打散同热度词条，再由网格布局把热词均匀分到四个象限。
    const shuffled = pageWords.slice();
    shuffled.sort((a, b) => (hashStr(a.keyword) % 97) - (hashStr(b.keyword) % 97));
    const minSize = pageWords.length <= 16 ? 24 : 18;
    const maxSize = pageWords.length <= 16 ? 72 : 54;

    field.innerHTML = shuffled.map((w) => {
      const ratio = w.score / maxScore;
      const eased = Math.pow(ratio, 1.05);
      const size = (minSize + eased * (maxSize - minSize)).toFixed(1);
      const h = hashStr(w.keyword);
      const rot = (((h % 100) - 50) / 12).toFixed(2);
      const weight = ratio > 0.55 ? 700 : ratio > 0.25 ? 600 : 500;
      const cat = w.category || "其他";
      const color = CAT_COLORS[cat] || CAT_COLORS["其他"];
      return `<button class="cloud-word" type="button" data-kw="${esc(w.keyword)}" title="看看「${esc(w.keyword)}」" style="--rot:${rot}deg;font-size:${size}px;color:${color};opacity:1;font-weight:${weight}">${esc(w.keyword)}</button>`;
    }).join("");

    $$(".cloud-word", field).forEach((btn) => {
      const openWordDetail = async () => {
        const kw = btn.dataset.kw;
        try {
          const data = await api("/entries?search=" + encodeURIComponent(kw) + "&limit=1");
          if (data.entries && data.entries.length) {
            openDetail(data.entries[0].id);
          } else {
            $("#searchInput").value = kw;
            searchQuery = kw.toLowerCase();
            feedPage = 1;
            switchView("feed");
          }
        } catch {
          $("#searchInput").value = kw;
          searchQuery = kw.toLowerCase();
          feedPage = 1;
          switchView("feed");
        }
      };
      btn.onclick = openWordDetail;
      btn.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openWordDetail(); }
      };
    });

    requestAnimationFrame(() => layoutCloudWords());
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => layoutCloudWords());

    if (totalPages > 1) {
      pager.hidden = false;
      $("#cloudPagerInfo").textContent = `第 ${cloudPage + 1} / ${totalPages} 面墙`;
      $("#cloudPrevBtn").disabled = cloudPage <= 0;
      $("#cloudNextBtn").disabled = cloudPage >= totalPages - 1;
    } else {
      pager.hidden = true;
    }
  }

  // 分区网格 + 确定性抖动：热词轮流落入四个象限，空格只放不可点击纸签。
  function layoutCloudWords() {
    const field = $("#cloudField");
    if (!field) return;
    field.querySelectorAll(".cloud-paper-decoration").forEach((el) => el.remove());
    const btns = [...field.querySelectorAll(".cloud-word")];
    if (!btns.length) return;
    const W = field.clientWidth;
    const H = field.clientHeight;
    if (W < 40 || H < 40) return;

    const count = btns.length;
    const cols = count <= 4 ? 2 : count <= 9 ? 3 : count <= 16 ? 4 : 5;
    const rows = Math.ceil(count / cols);
    const cellW = W / cols;
    const cellH = H / rows;
    const cells = [];
    const buckets = [[], [], [], []];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const quadrant = (row >= rows / 2 ? 2 : 0) + (col >= cols / 2 ? 1 : 0);
        const cell = { row, col, quadrant };
        cells.push(cell);
        buckets[quadrant].push(cell);
      }
    }
    const slots = [];
    const quadrantOrder = [0, 1, 3, 2];
    while (slots.length < cells.length) {
      quadrantOrder.forEach((quadrant) => {
        if (buckets[quadrant].length) slots.push(buckets[quadrant].shift());
      });
    }

    const sized = btns
      .map((b) => ({ b, fs: parseFloat(getComputedStyle(b).fontSize) || 16 }))
      .sort((a, z) => z.fs - a.fs);
    const placed = [];
    const rnd = (seed) => {
      const s = (seed * 2654435761 + 1013904223) >>> 0;
      return (s & 0x7fffffff) / 0x7fffffff;
    };

    sized.forEach((item, index) => {
      const b = item.b;
      const slot = slots[index];
      const base = hashStr(b.dataset.kw || "");
      b.style.setProperty("--squeeze", "1");
      let rect = b.getBoundingClientRect();
      const maxWordWidth = cellW * .88;
      if (rect.width > maxWordWidth) {
        const fitRatio = maxWordWidth / rect.width;
        const squeeze = Math.max(.6, fitRatio);
        if (fitRatio < .6) {
          const floor = count <= 16 ? 20 : 14;
          const nextSize = Math.max(floor, item.fs * fitRatio / .6);
          b.style.fontSize = nextSize.toFixed(1) + "px";
        }
        b.style.setProperty("--squeeze", squeeze.toFixed(3));
        rect = b.getBoundingClientRect();
      }
      const w = rect.width + 8;
      const h = rect.height + 8;
      const hw = w / 2;
      const hh = h / 2;
      const centerX = (slot.col + .5) * cellW;
      const centerY = (slot.row + .5) * cellH;
      let bestX = centerX;
      let bestY = centerY;
      let bestOverlap = Infinity;

      for (let attempt = 0; attempt < 16; attempt++) {
        const seed = (base + attempt * 0x9e3779b9) >>> 0;
        const jitterX = (rnd(seed) - .5) * cellW * .22;
        const jitterY = (rnd(seed ^ 0x5f356495) - .5) * cellH * .2;
        const x = Math.max(hw + 6, Math.min(W - hw - 6, centerX + jitterX));
        const y = Math.max(hh + 6, Math.min(H - hh - 6, centerY + jitterY));
        let overlap = 0;
        placed.forEach((p) => {
          const dx = Math.abs(x - p.x);
          const dy = Math.abs(y - p.y);
          if (dx < hw + p.hw && dy < hh + p.hh) {
            overlap += (hw + p.hw - dx) * (hh + p.hh - dy);
          }
        });
        if (overlap < bestOverlap) {
          bestOverlap = overlap;
          bestX = x;
          bestY = y;
        }
        if (overlap === 0) break;
      }
      b.style.left = Math.round(bestX) + "px";
      b.style.top = Math.round(bestY) + "px";
      placed.push({ x: bestX, y: bestY, hw, hh });
    });

    slots.slice(sized.length).forEach((slot) => {
      const paper = document.createElement("span");
      paper.className = "cloud-paper-decoration";
      paper.setAttribute("aria-hidden", "true");
      paper.style.left = Math.round((slot.col + .5) * cellW) + "px";
      paper.style.top = Math.round((slot.row + .5) * cellH) + "px";
      paper.style.setProperty("--rot", `${(slot.quadrant - 1.5) * 2}deg`);
      field.appendChild(paper);
    });
  }

  async function renderCloud() {
    const field = $("#cloudField");
    const board = $(".cloud-board");
    const empty = $("#emptyCloud");
    const pager = $("#cloudPager");
    board.hidden = false;
    empty.hidden = true;
    pager.hidden = true;
    field.innerHTML = '<p class="cloud-loading">正在把墙上的词搬出来…</p>';
    loadLatestCloudNote();
    try {
      const data = await api("/cloud");
      if (!data.words || !data.words.length) {
        field.innerHTML = "";
        board.hidden = true;
        empty.hidden = false;
        return;
      }
      cloudAllWords = data.words;
      cloudPage = 0;
      renderCloudPage();
      if (window.Xiaoyi && window.Xiaoyi.settleTo) window.Xiaoyi.settleTo("cloud");
    } catch (err) {
      field.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
    }
  }

  $("#cloudPrevBtn").onclick = () => { if (cloudPage > 0) { cloudPage--; renderCloudPage(); } };
  $("#cloudNextBtn").onclick = () => { if (cloudPage < getCloudTotalPages() - 1) { cloudPage++; renderCloudPage(); } };
  window.addEventListener("resize", () => { if (currentView === "cloud") layoutCloudWords(); });

  /* ---------- Daily Prompt (二期：每日一词) ---------- */
  let currentDailyPrompt = null;

  async function loadDailyPrompt() {
    const strip = $("#dailyPromptStrip");
    try {
      const data = await api("/daily-prompt");
      currentDailyPrompt = data;
      $("#dailyChalkText").textContent = `今日一词「${data.word}」——${data.question} 贴这个词 →`;
      const countEl = $("#dailyPromptCount");
      if (data.response_count > 0) {
        countEl.textContent = `· 已有 ${data.response_count} 人贴`;
        countEl.hidden = false;
      } else {
        countEl.hidden = true;
      }
      strip.hidden = false;
    } catch (e) {
      strip.hidden = true;
    }
  }

  async function loadLatestCloudNote() {
    const note = $("#cloudLatestNote");
    try {
      const data = await api("/entries?limit=1&sort=latest");
      const latest = (data.entries || [])[0];
      if (!latest) { note.hidden = true; return; }
      $("#cloudLatestWord").textContent = latest.keyword;
      $("#cloudLatestMeta").textContent = `${latest.nickname || "匿名"} 贴上 · 去看看 →`;
      note.hidden = false;
      note.onclick = () => openDetail(latest.id);
    } catch (e) {
      note.hidden = true;
    }
  }

  $("#dailyPromptStrip").onclick = () => {
    if (!currentDailyPrompt) return;
    // Pre-fill keyword and switch to publish view
    $("#pubWord").value = currentDailyPrompt.word;
    switchView("publish");
    // Focus story textarea after view switch
    setTimeout(() => { $("#pubStory").focus(); }, 100);
  };

  /* ---------- Feed view ---------- */
  let feedFilter = "all";
  let feedSort = "latest";
  let searchQuery = "";
  let feedPage = 1;
  let feedLoading = false;
  let feedHasMore = false;

  $$(".filter-chip").forEach((c) => c.onclick = () => {
    $$(".filter-chip").forEach((x) => x.classList.remove("active"));
    c.classList.add("active");
    feedFilter = c.dataset.filter;
    feedPage = 1;
    renderFeed();
  });
  $$(".sort-btn").forEach((b) => b.onclick = () => {
    $$(".sort-btn").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    feedSort = b.dataset.sort;
    feedPage = 1;
    renderFeed();
  });
  let searchTimer;
  const onSearchInput = (val) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = val.trim().toLowerCase();
      feedPage = 1;
      // Sync both search inputs
      const topInput = $("#searchInput");
      const mobileInput = $("#feedSearchInputMobile");
      if (topInput && topInput.value !== val) topInput.value = val;
      if (mobileInput && mobileInput.value !== val) mobileInput.value = val;
      // Show/hide clear button
      const clearBtn = $("#feedSearchClearMobile");
      if (clearBtn) clearBtn.hidden = !val;
      if (currentView !== "feed") switchView("feed");
      else renderFeed();
    }, 260);
  };
  $("#searchInput").oninput = (e) => onSearchInput(e.target.value);

  // Mobile feed search
  const mobileSearchInput = $("#feedSearchInputMobile");
  const mobileSearchClear = $("#feedSearchClearMobile");
  if (mobileSearchInput) {
    mobileSearchInput.oninput = (e) => onSearchInput(e.target.value);
  }
  if (mobileSearchClear) {
    mobileSearchClear.onclick = () => {
      if (mobileSearchInput) mobileSearchInput.value = "";
      if ($("#searchInput")) $("#searchInput").value = "";
      mobileSearchClear.hidden = true;
      onSearchInput("");
    };
  }
  // Show mobile search only on small screens
  function updateMobileSearchVisibility() {
    const mobileBar = $("#feedSearchMobile");
    if (mobileBar) mobileBar.hidden = window.innerWidth > 760;
  }
  updateMobileSearchVisibility();
  window.addEventListener("resize", updateMobileSearchVisibility);

  function bindCard(card, fn) {
    card.onclick = fn;
    card.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); }
    };
  }

  function renderFeedFillers(grid) {
    const realCards = $$(".feed-card:not(.skeleton-card)", grid).length;
    const remainder = realCards % 3;
    if (!remainder) return;

    const invite = document.createElement("button");
    invite.className = "feed-slot-card feed-invite-card";
    invite.type = "button";
    invite.innerHTML = `
      <svg class="feed-paw-print" viewBox="0 0 64 64" aria-hidden="true">
        <ellipse cx="32" cy="40" rx="14" ry="11"></ellipse>
        <ellipse cx="14" cy="25" rx="6" ry="8" transform="rotate(-25 14 25)"></ellipse>
        <ellipse cx="27" cy="16" rx="6" ry="8" transform="rotate(-8 27 16)"></ellipse>
        <ellipse cx="42" cy="16" rx="6" ry="8" transform="rotate(8 42 16)"></ellipse>
        <ellipse cx="52" cy="27" rx="6" ry="8" transform="rotate(25 52 27)"></ellipse>
      </svg>
      <span class="feed-slot-eyebrow">留一张空便签</span>
      <strong>贴下一个词</strong>
      <span class="feed-slot-copy">把最近想起的一件小事，也贴到这面墙上。</span>
      <span class="feed-slot-link">去贴一个词 →</span>`;
    invite.onclick = () => {
      if (!currentUser) { openAuth("publish", "登录后就能把词贴到墙上。"); return; }
      switchView("publish");
    };
    grid.appendChild(invite);

    if (remainder === 1) {
      const daily = document.createElement("button");
      daily.className = "feed-slot-card feed-daily-card";
      daily.type = "button";
      const word = currentDailyPrompt && currentDailyPrompt.word;
      daily.innerHTML = `
        <span class="feed-slot-eyebrow">今日一词</span>
        <strong>${esc(word || "今天的新词")}</strong>
        <span class="feed-slot-copy">${esc((currentDailyPrompt && currentDailyPrompt.question) || "从最近想到的一件小事写起。")}</span>
        <span class="feed-slot-link">贴这个词 →</span>`;
      daily.onclick = () => {
        if (word) $("#dailyPromptStrip").click();
        else invite.click();
      };
      grid.appendChild(daily);
    }
  }

  async function renderFeed(append = false) {
    if (feedLoading) return;
    feedLoading = true;
    const grid = $("#feedGrid");
    const empty = $("#feedEmpty");
    const existingLoadMore = grid.querySelector(".load-more-wrap");
    if (existingLoadMore) existingLoadMore.remove();
    grid.querySelectorAll(".feed-slot-card").forEach((card) => card.remove());

    if (!append) {
      grid.innerHTML = Array.from({length: 6}, () => `<div class="feed-card skeleton-card" aria-hidden="true">
        <div class="skeleton-img"></div>
        <div class="feed-card-body">
          <div class="skeleton-line skeleton-cat"></div>
          <div class="skeleton-line skeleton-word"></div>
          <div class="skeleton-line skeleton-story"></div>
          <div class="skeleton-line skeleton-meta"></div>
        </div>
      </div>`).join("");
    }

    try {
      const params = new URLSearchParams({ page: feedPage, limit: 20, sort: feedSort });
      if (feedFilter !== "all") params.set("category", feedFilter);
      if (searchQuery) params.set("search", searchQuery);
      const data = await api("/entries?" + params.toString());

      if (!data.entries || !data.entries.length) {
        if (!append) {
          grid.innerHTML = "";
          const emptyText = $("#feedEmptyText");
          if (emptyText) {
            const hasFilter = !!searchQuery || feedFilter !== "all";
            if (hasFilter) {
              const parts = [];
              if (searchQuery) parts.push(`"${esc(searchQuery)}"`);
              if (feedFilter !== "all") parts.push(`分类「${esc(feedFilter)}」`);
              emptyText.innerHTML = `没有找到 ${parts.join(" + ")} 的相关记忆`;
            } else {
              emptyText.textContent = "这里还没有人贴词条。";
            }
          }
          const emptyBtn = $("#feedEmptyPublishBtn");
          const clearBtn = $("#feedClearSearchBtn");
          const hasFilter = !!searchQuery || feedFilter !== "all";
          if (emptyBtn) emptyBtn.hidden = hasFilter;
          if (clearBtn) {
            clearBtn.hidden = !hasFilter;
            clearBtn.onclick = () => {
              searchQuery = "";
              feedFilter = "all";
              feedPage = 1;
              $("#searchInput").value = "";
              $$(".filter-chip").forEach((c) => c.classList.remove("active"));
              const allChip = document.querySelector('.filter-chip[data-filter="all"]');
              if (allChip) allChip.classList.add("active");
              renderFeed();
            };
          }
          empty.hidden = false;
        }
        feedHasMore = false;
        feedLoading = false;
        return;
      }
      empty.hidden = true;

      // Show search result count
      const countEl = $("#searchResultCount");
      if (searchQuery || feedFilter !== "all") {
        countEl.hidden = false;
        const parts = [];
        if (searchQuery) parts.push(`"${esc(searchQuery)}"`);
        if (feedFilter !== "all") parts.push(`分类「${esc(feedFilter)}」`);
        countEl.textContent = `找到 ${data.total || 0} 条 ${parts.join(" + ")} 的相关记忆`;
      } else {
        countEl.hidden = true;
      }

      const cardsHtml = data.entries.map((e) => {
        const nick = e.nickname || "匿名";
        const avatarInitial = nick.charAt(0).toUpperCase();
        const avatarSmall = e.avatar_url
          ? `<img class="feed-avatar-sm" src="${esc(e.avatar_url)}" alt="">`
          : `<span class="feed-avatar-sm feed-avatar-letter">${avatarInitial}</span>`;
        const seedBadge = e.is_seed ? '<span class="seed-badge" title="示例内容">示例</span>' : "";
        const tapeRot = (((hashStr(String(e.id)) % 70) - 35) / 10).toFixed(1); // -3.5..3.5deg
        const tapeLeft = 38 + (hashStr(String(e.id) + "t") % 24); // 38..62%
        const imgHtml = e.image_url
          ? `<img class="feed-card-img" src="${esc(e.image_url)}" alt="${esc(e.keyword)}" loading="lazy">`
          : `<div class="feed-card-paper cat-${esc(e.category)}"><span class="feed-paper-word">${esc(e.keyword)}</span></div>`;
        return `<div class="feed-card" data-id="${e.id}" role="button" tabindex="0" aria-label="查看词条：${esc(e.keyword)}" style="--tape-rot:${tapeRot}deg;--tape-left:${tapeLeft}%">
          ${imgHtml}
          <div class="feed-card-body">
            <div class="feed-card-top-row">
              <span class="feed-card-cat cat-${esc(e.category)}">${esc(e.category)}</span>
              ${seedBadge}
            </div>
            ${e.image_url ? `<div class="feed-card-word">${esc(e.keyword)}</div>` : ""}
            <div class="feed-card-story">${esc(e.story || "")}</div>
            <div class="feed-card-meta">
              <button class="feed-author-link" type="button" data-user-id="${e.user_id || ''}">${avatarSmall}<span>${esc(nick)}</span></button>
              <span>${icon("heart")} ${e.likes || 0}</span>
              <span>${icon("message")} ${e.comment_count || 0}</span>
              <span>${timeAgo(e.created_at)}</span>
            </div>
          </div>
        </div>`;
      }).join("");

      if (append) grid.insertAdjacentHTML("beforeend", cardsHtml);
      else grid.innerHTML = cardsHtml;

      const totalLoaded = feedPage * 20;
      feedHasMore = totalLoaded < (data.total || 0);
      if (feedHasMore) {
        const wrap = document.createElement("div");
        wrap.className = "load-more-wrap";
        wrap.innerHTML = '<button class="btn btn-soft" id="loadMoreBtn" type="button">再翻一页</button>';
        grid.appendChild(wrap);
        $("#loadMoreBtn").onclick = () => { feedPage++; renderFeed(true); };
      } else {
        renderFeedFillers(grid);
      }

      $$(".feed-card", grid).forEach((c) => bindCard(c, () => openDetail(parseInt(c.dataset.id, 10))));
      $$(".feed-author-link[data-user-id]", grid).forEach((btn) => {
        const uid = parseInt(btn.dataset.userId, 10);
        if (uid) btn.onclick = (e) => { e.stopPropagation(); openUserProfile(uid); };
      });
    } catch (err) {
      if (!append) {
        grid.innerHTML = `<p class="cloud-loading" style="grid-column:1/-1">${esc(err.message)}</p>`;
      } else {
        toast("加载失败：" + err.message);
      }
    }
    feedLoading = false;
  }

  $("#emptyPublishBtn").onclick = () => {
    if (!currentUser) { openAuth("publish", "登录后就能贴第一个词。"); return; }
    switchView("publish");
  };
  $("#feedEmptyPublishBtn").onclick = () => {
    if (!currentUser) { openAuth("publish", "登录后就能贴第一个词。"); return; }
    switchView("publish");
  };

  /* ---------- Detail view ---------- */
  let currentEntryId = null;
  let currentEntryData = null;
  let openDetailSeq = 0;

  let detailActionState = { liked: false, fav: false };
  let detailCommentFocused = false;

  function actionButtonsHtml(entry, liked, fav) {
    return `
      <button class="action-btn act-like${liked ? " liked" : ""}" type="button">
        ${icon("heart", "ico-heart")}
        <span>${entry.likes || 0} 赞</span>
      </button>
      <button class="action-btn act-fav${fav ? " liked" : ""}" type="button">
        ${icon("bookmark")}
        <span>${fav ? "已收藏" : "收藏"}</span>
      </button>
      <button class="action-btn act-share" type="button">
        ${icon("share")}
        <span>分享</span>
      </button>`;
  }
  function updateDetailActionStates(entry, liked, fav) {
    detailActionState = { liked: !!liked, fav: !!fav };
    const html = actionButtonsHtml(entry, liked, fav);
    const desktop = $("#detailActions");
    const inline = $("#detailActionsInline");
    if (desktop) desktop.innerHTML = html;
    if (inline) inline.innerHTML = html;
    const mLike = $("#mobileLikeBtn");
    const mFav = $("#mobileFavBtn");
    if (mLike) {
      mLike.classList.toggle("liked", liked);
      mLike.querySelector("span").textContent = `${entry.likes || 0} 赞`;
    }
    if (mFav) {
      mFav.classList.toggle("liked", fav);
      mFav.querySelector("span").textContent = fav ? "已收藏" : "收藏";
    }
  }

  async function renderAuthorCard(entry, detailSeq) {
    const el = $("#detailAuthorCard");
    let profile = null;
    let authorEntries = [];
    if (entry.user_id) {
      try {
        const data = await api(`/users/${entry.user_id}`);
        profile = data.user;
        authorEntries = data.entries || [];
      } catch (e) { /* 作者补充信息失败时保留基础详情 */ }
    }
    if (detailSeq !== openDetailSeq) return;
    const count = profile ? profile.entry_count : "…";
    const storyLen = (entry.story || "").length;
    const readMin = Math.max(1, Math.round(storyLen / 400));
    el.innerHTML = `
      <div class="author-card-avatar">${entry.avatar_url
        ? `<img src="${esc(entry.avatar_url)}" alt="">`
        : esc((entry.nickname || "匿").slice(0, 1))}</div>
      <div class="author-card-body">
        <span class="author-card-name" role="button" tabindex="0" data-user-id="${entry.user_id || ''}">${esc(entry.nickname || "匿名")}</span>
        <span class="author-card-meta">贴过 ${esc(String(count))} 个词 · 约 ${readMin} 分钟读完</span>
      </div>`;
    renderAuthorEntries(entry, authorEntries);
    const nameBtn = $(".author-card-name", el);
    if (nameBtn && entry.user_id) {
      nameBtn.onclick = () => openUserProfile(entry.user_id);
      nameBtn.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openUserProfile(entry.user_id); } };
    }
  }

  function renderAuthorEntries(entry, entries) {
    const block = $("#detailAuthorEntries");
    const others = (entries || [])
      .filter((item) => Number(item.id) !== Number(entry.id))
      .filter((item) => !item.status || item.status === "published")
      .slice(0, 3);
    block.hidden = false;
    $("#detailAuthorEntriesTitle").textContent = others.length ? "这位作者还贴过" : "作者的墙上";
    $("#detailAuthorEntriesList").innerHTML = others.length
      ? others.map((item) => `
        <button class="detail-author-entry" type="button" data-author-entry-id="${item.id}">
          <span class="detail-author-entry-word">${esc(item.keyword)}</span>
          <span class="detail-author-entry-meta">${esc(item.category || "其他")}</span>
        </button>`).join("")
      : '<p class="detail-author-entry-empty">暂时没有更多公开便签。</p>';
    $$(".detail-author-entry", block).forEach((btn) => {
      btn.onclick = () => openDetail(parseInt(btn.dataset.authorEntryId, 10));
    });
  }

  function setNavWords(prev, next) {
    const prevBtn = $("#detailPrevWordBtn");
    const nextBtn = $("#detailNextWordBtn");
    prevBtn.hidden = false;
    nextBtn.hidden = false;
    if (prev) {
      prevBtn.disabled = false;
      $("#detailPrevWordName").textContent = prev.keyword;
      prevBtn.onclick = () => openDetail(prev.id);
    } else {
      prevBtn.disabled = true;
      $("#detailPrevWordName").textContent = "已经是第一个词";
      prevBtn.onclick = null;
    }
    if (next) {
      nextBtn.disabled = false;
      $("#detailNextWordName").textContent = next.keyword;
      nextBtn.onclick = () => openDetail(next.id);
    } else {
      nextBtn.disabled = true;
      $("#detailNextWordName").textContent = "已经是最后一个词";
      nextBtn.onclick = null;
    }
  }

  async function setupNavWords(id) {
    try {
      const data = await api(`/entries?limit=100&sort=latest`);
      const list = data.entries || [];
      const idx = list.findIndex((e) => e.id === id);
      setNavWords(idx > 0 ? list[idx - 1] : null, idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null);
    } catch (e) {
      setNavWords(null, null);
    }
  }

  function renderLatestCommentsBlock(comments) {
    const block = $("#detailLatestComments");
    const topLevel = (comments || []).filter((c) => !c.parent_id);
    const latest = topLevel.slice(-2).reverse();
    block.hidden = false;
    $("#detailCommentTotal").textContent = String(topLevel.length);
    $("#detailLatestList").innerHTML = latest.length
      ? latest.map((c) => `
        <div class="latest-comment-item">
          <div class="latest-comment-head">
            <span class="latest-comment-nick">${esc(c.nickname || "匿名")}</span>
            <span class="latest-comment-time">${timeAgo(c.created_at)}</span>
          </div>
          <span class="latest-comment-text">${esc(c.content)}</span>
          <button class="latest-comment-reply" type="button"
            data-latest-reply-id="${c.id}" data-latest-reply-nick="${esc(c.nickname || "匿名")}">回复</button>
        </div>`).join("")
      : '<p class="latest-comment-empty">还没人留言，你来贴第一句。</p>';

    $$(".latest-comment-reply", block).forEach((btn) => {
      btn.onclick = () => {
        replyingTo = {
          id: parseInt(btn.dataset.latestReplyId, 10),
          nickname: btn.dataset.latestReplyNick
        };
        updateReplyPlaceholder();
        $("#commentSection").scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => $("#commentInput").focus(), 350);
      };
    });
  }

  function updateDetailProgress() {
    const story = $("#entryStory");
    if (!story) return;
    const rect = story.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    const total = rect.height || 1;
    const passed = Math.min(Math.max(-rect.top + vh * 0.4, 0), total);
    const pct = Math.round((passed / total) * 100);
    $("#detailProgressBar").style.width = pct + "%";
    $("#detailProgressText").textContent = `已读 ${pct}%`;
    $("#detailProgressHint").textContent = pct >= 100 ? "这张便签看完了" : "继续慢慢看";
    $("#detailProgressDesktop").setAttribute("aria-valuenow", String(pct));
    const barMobile = $("#detailProgressBarMobile");
    if (barMobile) barMobile.style.width = pct + "%";
  }

  function initDetailExtras() {
    if (initDetailExtras._done) return;
    initDetailExtras._done = true;
    $("#detailMobileBackBtn").onclick = () => $("#detailBackBtn").click();
    $("#detailMobileShareBtn").onclick = () => shareEntry(currentEntryId);
    $("#mobileShareBtn").onclick = () => shareEntry(currentEntryId);
    $("#mobileLikeBtn").onclick = () => toggleLike(currentEntryId);
    $("#mobileFavBtn").onclick = () => toggleFavorite(currentEntryId);
    // 桌面/平板操作按钮（事件委托，两处容器共用）
    document.addEventListener("click", (e) => {
      const btn = e.target.closest(".act-like, .act-fav, .act-share");
      if (!btn) return;
      if (btn.classList.contains("act-like")) toggleLike(currentEntryId);
      else if (btn.classList.contains("act-fav")) toggleFavorite(currentEntryId);
      else shareEntry(currentEntryId);
    });
    $("#mobileCommentBtn").onclick = () => {
      const input = $("#commentInput");
      if (input) {
        $("#commentSection").scrollIntoView({ behavior: "smooth", block: "center" });
        setTimeout(() => input.focus(), 350);
      }
    };
    $("#detailJumpCommentBtn").onclick = () => $("#mobileCommentBtn").click();
    $("#detailViewAllCommentsBtn").onclick = () => {
      $("#commentSection").scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const lightbox = $("#detailLightbox");
    lightbox.onclick = () => { lightbox.hidden = true; };
    const input = $("#commentInput");
    input.addEventListener("focusin", () => { detailCommentFocused = true; $("#detailBottomBar").hidden = true; hideXiaoyi(); });
    input.addEventListener("focusout", () => { detailCommentFocused = false; updateDetailMobileChrome(); });
    document.addEventListener("focusin", (e) => {
      if (e.target && (e.target.closest(".avatar-modal") || e.target.closest(".auth-modal-wrap") || e.target.closest(".admin-modal-wrap"))) {
        $("#detailBottomBar").hidden = true;
        hideXiaoyi();
      }
    });
    // 墙边话展开/收起
    const expandBtn = $("#aiNoteExpandBtn");
    if (expandBtn) expandBtn.onclick = () => {
      const strip = $("#aiNoteStrip");
      const expanded = strip.classList.toggle("ai-note-expanded");
      expandBtn.textContent = expanded ? "收起" : "展开";
    };
    // 手机吸顶栏/底栏显隐
    window.addEventListener("resize", updateDetailMobileChrome);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { $("#detailLightbox").hidden = true; }
    });
    window.addEventListener("scroll", updateDetailProgress, { passive: true });
    window.addEventListener("resize", updateDetailProgress);
    updateDetailMobileChrome();
  }
  // 小忆（守墙猫）：本轮仅保留空落点，不渲染可见 UI / emoji / 代码画猫
  function hideXiaoyi() { /* no-op: 落点不可见，batch A 接入后再实现 */ }
  function showXiaoyi() { /* no-op */ }
  // 桌面/手机两套布局：把墙边话/相关词/上下词在右栏与中栏正文流之间迁移
  let detailLayoutMode = null;
  function applyDetailLayout() {
    const mobile = window.innerWidth < 1024;
    if (detailLayoutMode === mobile) return;
    detailLayoutMode = mobile;
    const sideRight = $("#detailSideRight");
    const main = $("#detailMain");
    if (!sideRight || !main) return;
    const aiNote = $("#aiNoteStrip");
    const related = $("#detailRelated");
    const navWords = $("#detailNavWords");
    const latest = $("#detailLatestComments");

    const comment = $("#commentSection");
    if (mobile) {
      if (aiNote && aiNote.parentElement !== main) main.insertBefore(aiNote, comment);
      if (related && related.parentElement !== main) main.insertBefore(related, comment);
      if (latest && latest.parentElement !== main) main.insertBefore(latest, comment);
      if (navWords && navWords.parentElement !== main) main.appendChild(navWords);
    } else {
      if (aiNote && aiNote.parentElement !== sideRight) sideRight.appendChild(aiNote);
      if (related && related.parentElement !== sideRight) sideRight.appendChild(related);
      if (latest && latest.parentElement !== sideRight) sideRight.appendChild(latest);
      if (navWords && navWords.parentElement !== sideRight) sideRight.appendChild(navWords);
    }
  }
  function updateDetailMobileChrome() {
    const mobile = window.innerWidth < 1024;
    applyDetailLayout();
    const topbar = $("#detailMobileTopbar");
    const bottomBar = $("#detailBottomBar");
    if (topbar) topbar.hidden = !mobile || currentView !== "detail";
    if (bottomBar) bottomBar.hidden = !(mobile && currentView === "detail" && !detailCommentFocused);
  }

  function storyContentHtml(storyText) {
    const text = (storyText || "").trim();
    if (!text) return '<p class="detail-story-empty">这个词还没有故事。</p>';
    return text.split(/\n\s*\n/).map((block) => {
      const trimmed = block.trim();
      const isQuote = trimmed.startsWith(">");
      const content = trimmed.replace(/^>\s?/, "");
      const html = esc(content).replace(/\n/g, "<br>");
      return isQuote ? `<blockquote>${html}</blockquote>` : `<p>${html}</p>`;
    }).join("");
  }

  async function openDetail(id, skipHash = false) {
    if (currentView !== "detail") {
      detailReturnView = ["profile", "cloud", "feed"].includes(currentView) ? currentView : "feed";
    }
    updateDetailBackLabel();
    currentEntryId = id;
    const detailSeq = ++openDetailSeq; // race guard
    if (!skipHash) history.replaceState(null, "", "#entry/" + id);
    // 立即清空旧内容，防止串话
    $("#entryHead").innerHTML = '<p class="cloud-loading">正在打开这张便签…</p>';
    $("#entryStory").innerHTML = "";
    $("#aiNoteStrip").hidden = true;
    $("#detailRelated").hidden = true;
    $("#detailLatestComments").hidden = true;
    $("#detailAuthorEntries").hidden = true;
    $("#detailAuthorEntriesList").innerHTML = "";
    $("#commentList").innerHTML = "";
    $("#commentInput").value = "";
    detailCommentFocused = false;
    setNavWords(null, null);
    switchView("detail");
    initDetailExtras();
    updateDetailProgress();

    try {
      const [entryRes, commentsRes] = await Promise.all([
        api(`/entries/${id}`),
        api(`/entries/${id}/comments`)
      ]);
      if (detailSeq !== openDetailSeq) return; // stale response, discard
      const entry = entryRes.entry;
      if (!entry) {
        $("#entryHead").innerHTML = `<div class="detail-not-found">
          <p class="detail-nf-icon">📭</p>
          <h2>这张便签不在了</h2>
          <p>可能已被删除或从未存在过。</p>
          <button class="btn btn-primary btn-sm" type="button" onclick="location.hash='';document.querySelector('[data-view=feed]')?.click()">回到留言板</button>
        </div>`;
        document.title = "页面未找到 · 词云灵感";
        return;
      }
      currentEntryData = entry;
      document.title = `${entry.keyword} · 词云灵感`;
      const mobileTitle = $("#detailMobileTitle");
      if (mobileTitle) mobileTitle.textContent = entry.keyword;

      let isLiked = false;
      let isFav = false;
      if (currentUser) {
        try {
          const [likeData, favData] = await Promise.all([
            api(`/entries/${id}/liked`),
            api(`/entries/${id}/favorited`)
          ]);
          if (detailSeq !== openDetailSeq) return; // stale after await
          isLiked = likeData.liked;
          isFav = favData.favorited;
        } catch (e) { /* ignore */ }
      }

      const imgHtml = entry.image_url
        ? `<img class="detail-image" src="${esc(entry.image_url)}" alt="${esc(entry.keyword)}配图" loading="lazy">`
        : ""; // no-image: skip cover entirely, title appears once below

      const storyText = entry.story || "";
      const readMin = Math.max(1, Math.round(storyText.length / 400));

      $("#entryHead").innerHTML = `
        ${imgHtml}
        <span class="feed-card-cat detail-cat cat-${esc(entry.category)}">${esc(entry.category)}</span>
        <h1 class="detail-word">${esc(entry.keyword)}</h1>
        <div class="detail-meta">
          <button class="detail-author-link" type="button" data-user-id="${entry.user_id || ''}">${esc(entry.nickname || "匿名")}</button>
          <span>${icon("clock")} ${formatDateTime(entry.created_at)}</span>
        </div>`;
      $("#entryStory").innerHTML = `
        <div class="detail-story">${storyContentHtml(storyText)}</div>
        <footer class="detail-endnote">贴于 ${formatDateTime(entry.created_at)} · 来自 ${esc(entry.nickname || "匿名")}</footer>
        <div class="detail-tags" aria-label="词条话题">
          <span class="detail-tag"># ${esc(entry.keyword)}</span>
          <span class="detail-tag"># ${esc(entry.category)}</span>
        </div>`;
      requestAnimationFrame(() => updateDetailProgress());
      // 图片点击看大图
      const imgEl = $(".detail-image");
      if (imgEl) imgEl.onclick = () => {
        $("#detailLightboxImg").src = imgEl.src;
        $("#detailLightbox").hidden = false;
      };

      renderAuthorCard(entry, detailSeq);
      $("#detailArchive").innerHTML = `
        <div class="archive-row"><span>分类</span><b>${esc(entry.category)}</b></div>
        <div class="archive-row"><span>贴于</span><b>${formatDateTime(entry.created_at)}</b></div>
        <div class="archive-row"><span>字数</span><b>${storyText.length} 字</b></div>
        <div class="archive-row"><span>预计阅读</span><b>约 ${readMin} 分钟</b></div>`;

      updateDetailActionStates(entry, isLiked, isFav);

      const authorLink = $(".detail-author-link");
      if (authorLink && entry.user_id) authorLink.onclick = () => openUserProfile(entry.user_id);

      renderCommentsList(commentsRes.comments || []);
      renderDetailRelated([]);
      loadAiNote(id, entry.keyword);
      setupNavWords(id);
    } catch (err) {
      if (detailSeq !== openDetailSeq) return;
      $("#entryHead").innerHTML = `<div class="detail-not-found">
        <p class="detail-nf-icon">📭</p>
        <h2>这张便签不在了</h2>
        <p>${esc(err.message || "可能已被删除或从未存在过。")}</p>
        <button class="btn btn-primary btn-sm" type="button" onclick="location.hash='';document.querySelector('[data-view=feed]')?.click()">回到留言板</button>
      </div>`;
      document.title = "页面未找到 · 词云灵感";
      renderCommentsList([]);
    }
  }

  /* ---------- AI Note (三期：墙边话) ---------- */
  let aiNoteSeq = 0;
  let aiNotePollTimer = null;
  async function loadAiNote(entryId, keyword) {
    const noteSeq = ++aiNoteSeq;
    if (aiNotePollTimer) { clearTimeout(aiNotePollTimer); aiNotePollTimer = null; }
    const strip = $("#aiNoteStrip");
    const summaryEl = $("#aiNoteSummary");
    const questionBtn = $("#aiNoteQuestionBtn");
    const relatedDiv = $("#aiNoteRelated");
    const placeholderEl = $("#aiNotePlaceholder");
    // Reset
    strip.hidden = true;
    summaryEl.hidden = true;
    questionBtn.hidden = true;
    relatedDiv.hidden = true;
    relatedDiv.innerHTML = "";
    placeholderEl.hidden = true;

    try {
      const data = await api(`/entries/${entryId}/ai-note`);
      if (noteSeq !== aiNoteSeq) return; // stale
      if (!data.note) {
        if (data.generating) {
          // Show placeholder while first generation runs; poll up to ~40s
          placeholderEl.hidden = false;
          strip.hidden = false;
          let attempts = 0;
          const poll = async () => {
            if (noteSeq !== aiNoteSeq) return;
            attempts++;
            try {
              const d2 = await api(`/entries/${entryId}/ai-note`);
              if (noteSeq !== aiNoteSeq) return;
              if (d2.note) { renderAiNote(d2.note, keyword, noteSeq); return; }
            } catch {}
            if (attempts < 8) aiNotePollTimer = setTimeout(poll, 5000);
            else { strip.hidden = true; placeholderEl.hidden = true; } // failed → hide entirely
          };
          aiNotePollTimer = setTimeout(poll, 5000);
        }
        return;
      }
      renderAiNote(data.note, keyword, noteSeq);
    } catch (e) {
      if (noteSeq !== aiNoteSeq) return;
      // AI unavailable or error → hide strip silently
      strip.hidden = true;
      placeholderEl.hidden = true;
    }
  }

  function renderAiNote(note, keyword, noteSeq) {
    if (noteSeq !== aiNoteSeq) return;
    const strip = $("#aiNoteStrip");
    const summaryEl = $("#aiNoteSummary");
    const questionBtn = $("#aiNoteQuestionBtn");
    const relatedDiv = $("#aiNoteRelated");
    const placeholderEl = $("#aiNotePlaceholder");
    placeholderEl.hidden = true;
    strip.classList.remove("ai-note-expanded");
    const expandBtnEl = $("#aiNoteExpandBtn");
    if (expandBtnEl) expandBtnEl.textContent = "展开";
    let hasContent = false;

    if (note.summary) {
      summaryEl.textContent = note.summary;
      summaryEl.hidden = false;
      hasContent = true;
    }
    if (note.question) {
      questionBtn.textContent = note.question + " →";
      questionBtn.hidden = false;
      hasContent = true;
      questionBtn.onclick = () => {
        // Pre-fill comment input with quote-style opening and focus
        const input = $("#commentInput");
        const prefix = `关于「${keyword}」，`;
        if (!input.value.startsWith(prefix)) {
          input.value = prefix;
        }
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        // Scroll to comment section
        $("#commentSection").scrollIntoView({ behavior: "smooth", block: "center" });
      };
    }
    // 相关词 → 右栏独立区块（无则兜底同分类/最新）
    renderDetailRelated(note.related || []);
    $("#aiNoteExpandBtn").hidden = !note.summary;
    strip.hidden = !hasContent;
    if (!hasContent) $("#detailRelated").hidden = true;
  }

  async function renderDetailRelated(related) {
    const block = $("#detailRelated");
    const listEl = $("#detailRelatedList");
    let items = (related || []).filter((r) => r.keyword);
    if (!items.length && currentEntryData) {
      // 兜底：同分类优先，否则最新词条
      try {
        const url = `/entries?category=${encodeURIComponent(currentEntryData.category || "all")}&limit=6`;
        const data = await api(url);
        items = (data.entries || []).filter((e) => e.id !== currentEntryId).slice(0, 6);
        if (!items.length) {
          const data2 = await api(`/entries?limit=6`);
          items = (data2.entries || []).filter((e) => e.id !== currentEntryId).slice(0, 6);
        }
      } catch (e) { items = []; }
    }
    if (!items.length) { block.hidden = true; return; }
    block.hidden = false;
    listEl.innerHTML = items.map((r) => `
      <button class="detail-related-item" type="button" data-eid="${r.id}">
        <span class="detail-related-word">${esc(r.keyword || "")}</span>
        ${r.reason ? `<span class="detail-related-reason">${esc(r.reason)}</span>` : ""}
      </button>`).join("");
    $$(".detail-related-item", listEl).forEach((btn) => {
      btn.onclick = () => openDetail(parseInt(btn.dataset.eid, 10));
    });
  }

  function shareEntry(id) {
    const shareUrl = location.origin + "/#entry/" + id;
    const done = () => toast("链接已复制");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(done).catch(() => fallbackCopy(shareUrl));
    } else {
      fallbackCopy(shareUrl);
    }
  }
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); toast("链接已复制"); }
    catch (e) { toast("复制失败了，请手动复制：" + text); }
    ta.remove();
  }

  async function toggleLike(entryId) {
    if (!currentUser) { openAuth("like", "登录后就能点赞、收藏和留言。"); return; }
    if (!currentEntryData) return;
    const wasLiked = detailActionState.liked;
    // Optimistic update (desktop + mobile)
    currentEntryData.likes = Math.max(0, (currentEntryData.likes || 0) + (wasLiked ? -1 : 1));
    updateDetailActionStates(currentEntryData, !wasLiked, detailActionState.fav);
    try {
      const data = await api(`/entries/${entryId}/like`, { method: "POST" });
      updateDetailActionStates(currentEntryData, !!data.liked, detailActionState.fav);
    } catch (err) {
      // Revert on error
      currentEntryData.likes = Math.max(0, (currentEntryData.likes || 0) + (wasLiked ? 1 : -1));
      updateDetailActionStates(currentEntryData, wasLiked, detailActionState.fav);
      if (err.status === 401) { openAuth("like", "登录已过期，请重新登录。"); return; }
      toast(err.message);
    }
  }

  async function toggleFavorite(entryId) {
    if (!currentUser) { openAuth("favorite", "登录后就能收藏词条。"); return; }
    if (!currentEntryData) return;
    const wasFav = detailActionState.fav;
    try {
      const action = wasFav ? "remove" : "add";
      await api(`/entries/${entryId}/favorite`, { method: "POST", body: JSON.stringify({ action }) });
      updateDetailActionStates(currentEntryData, detailActionState.liked, !wasFav);
      toast(wasFav ? "已取消收藏" : "已收藏");
    } catch (err) {
      if (err.status === 401) { openAuth("favorite", "登录已过期，请重新登录。"); return; }
      toast(err.message);
    }
  }

  let replyingTo = null; // { id, nickname } for threaded replies

  function renderCommentsList(comments) {
    const list = $("#commentList");
    const compose = $("#commentCompose");
    const loginHintEl = $("#commentLoginHint");
    compose.hidden = !currentUser;
    loginHintEl.hidden = !!currentUser;
    $("#commentRules").hidden = !currentUser;

    const colors = ["#a53a2a", "#2f4a66", "#2c5a46", "#8d6a25", "#8b4b5e"];
    // Separate top-level and replies
    const topLevel = comments.filter(c => !c.parent_id);
    const replies = comments.filter(c => c.parent_id);
    const replyMap = {};
    replies.forEach(r => { if (!replyMap[r.parent_id]) replyMap[r.parent_id] = []; replyMap[r.parent_id].push(r); });

    let floorNum = 0;
    const renderComment = (c, isReply) => {
      const nick = c.nickname || "匿名";
      const initial = nick.charAt(0).toUpperCase();
      const avatarHtml = c.avatar_url
        ? `<img class="comment-avatar-img" src="${esc(c.avatar_url)}" alt="">`
        : `<div class="comment-avatar" style="background:${colors[Math.abs(c.id) % colors.length]}">${initial}</div>`;
      const floorLabel = isReply ? "" : `<span class="comment-floor">#${++floorNum}</span>`;
      const canDelete = currentUser && (currentUser.id === c.user_id || currentUser.role === "admin");
      const actions = [];
      if (currentUser && !isReply) actions.push(`<button class="comment-action-btn" type="button" data-reply-id="${c.id}" data-reply-nick="${esc(nick)}">回复</button>`);
      if (currentUser) actions.push(`<button class="comment-action-btn" type="button" data-report-comment="${c.id}">举报</button>`);
      if (canDelete) actions.push(`<button class="comment-action-btn danger" type="button" data-delete-comment="${c.id}">删除</button>`);
      const actionsHtml = actions.length ? `<div class="comment-actions">${actions.join("")}</div>` : "";
      const repliesHtml = (!isReply && replyMap[c.id]) ? replyMap[c.id].map(r => renderComment(r, true)).join("") : "";
      return `<div class="comment-item${isReply ? " comment-reply" : ""}" id="comment-${c.id}">
        <div class="comment-header">
          <button class="comment-author-btn" type="button" data-user-id="${c.user_id || ''}">${avatarHtml}<span class="comment-nick">${esc(nick)}</span></button>
          ${floorLabel}
          <span class="comment-time">${timeAgo(c.created_at)}</span>
        </div>
        <div class="comment-body">${esc(c.content)}</div>
        ${actionsHtml}
        ${repliesHtml}
      </div>`;
    };

    list.innerHTML = topLevel.map(c => renderComment(c, false)).join("") || '<p class="detail-empty-comment">还没人留言，你来贴第一句。</p>';

    // Update reply placeholder
    updateReplyPlaceholder();
    renderLatestCommentsBlock(comments);

    // Bind events
    $$(".comment-author-btn[data-user-id]", list).forEach((btn) => {
      const uid = parseInt(btn.dataset.userId, 10);
      if (uid) btn.onclick = () => openUserProfile(uid);
    });
    $$("[data-reply-id]", list).forEach((btn) => {
      btn.onclick = () => {
        replyingTo = { id: parseInt(btn.dataset.replyId), nickname: btn.dataset.replyNick };
        updateReplyPlaceholder();
        $("#commentInput").focus();
      };
    });
    $$("[data-delete-comment]", list).forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("确定删除这条评论？")) return;
        try {
          await api(`/comments/${btn.dataset.deleteComment}`, { method: "DELETE" });
          toast("评论已删除");
          loadComments(currentEntryId);
        } catch (err) { toast(err.message); }
      };
    });
    $$("[data-report-comment]", list).forEach((btn) => {
      btn.onclick = async () => {
        const reason = prompt("举报原因：");
        if (!reason) return;
        try {
          await api("/reports", { method: "POST", body: JSON.stringify({ targetType: "comment", targetId: parseInt(btn.dataset.reportComment), reason }) });
          toast("举报已提交");
        } catch (err) { toast(err.message); }
      };
    });
  }

  function updateReplyPlaceholder() {
    const input = $("#commentInput");
    if (!input) return;
    if (replyingTo) {
      input.placeholder = `回复 @${replyingTo.nickname}…`;
      // Show cancel reply button
      let cancelBtn = $("#cancelReplyBtn");
      if (!cancelBtn) {
        cancelBtn = document.createElement("button");
        cancelBtn.id = "cancelReplyBtn";
        cancelBtn.type = "button";
        cancelBtn.className = "cancel-reply-btn";
        cancelBtn.textContent = "✕ 取消回复";
        cancelBtn.onclick = () => { replyingTo = null; updateReplyPlaceholder(); };
        input.parentElement.insertBefore(cancelBtn, input);
      }
    } else {
      input.placeholder = "写一句留言…（Ctrl+Enter 发送）";
      const cancelBtn = $("#cancelReplyBtn");
      if (cancelBtn) cancelBtn.remove();
    }
  }

  async function loadComments(entryId) {
    try {
      const data = await api(`/entries/${entryId}/comments`);
      renderCommentsList(data.comments || []);
    } catch (e) { /* ignore */ }
  }

  async function submitComment() {
    if (!currentUser) { openAuth("comment", "登录后就能留言。"); return; }
    const input = $("#commentInput");
    const content = input.value.trim();
    if (!content) { toast("留言不能为空"); return; }
    if (content.length > 500) { toast("留言最多 500 字"); return; }
    try {
      const body = { content };
      if (replyingTo) body.parentId = replyingTo.id;
      await api(`/entries/${currentEntryId}/comments`, { method: "POST", body: JSON.stringify(body) });
      input.value = "";
      replyingTo = null;
      updateReplyPlaceholder();
      toast("留言写好了");
      loadComments(currentEntryId);
    } catch (err) {
      if (err.status === 401) { openAuth("comment", "登录已过期，请重新登录。"); return; }
      toast(err.message);
    }
  }

  $("#commentSubmitBtn").onclick = submitComment;
  $("#commentInput").onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); submitComment(); }
  };
  $("#commentLoginLink").onclick = () => openAuth("comment", "登录后就能留言。");

  $("#detailBackBtn").onclick = () => {
    const target = ["profile", "cloud"].includes(detailReturnView) ? detailReturnView : "feed";
    $("#detailBackBtn").innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-arrow-left"></use></svg> ${target === "profile" ? "回到主页" : target === "cloud" ? "回到词云墙" : "回到留言板"}`;
    switchView(target);
  };
  // Update back button text when entering detail
  function updateDetailBackLabel() {
    const target = ["profile", "cloud"].includes(detailReturnView) ? detailReturnView : "feed";
    $("#detailBackBtn").innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-arrow-left"></use></svg> ${target === "profile" ? "回到主页" : target === "cloud" ? "回到词云墙" : "回到留言板"}`;
  }

  /* ---------- Publish view ---------- */
  $("#publishBtn").onclick = () => {
    if (!currentUser) { openAuth("publish", "登录后就能把词贴到墙上。"); return; }
    switchView("publish");
  };
  $("#publishBackBtn").onclick = () => switchView("feed");

  const pubImage = $("#pubImage");
  const uploadPreview = $("#uploadPreview");
  const uploadPlaceholder = $("#uploadPlaceholder");
  const uploadRemove = $("#uploadRemove");
  const imageUpload = $("#imageUpload");
  let uploadedImageUrl = null;
  let uploadingFile = null;

  function clearUpload() {
    uploadedImageUrl = null;
    uploadingFile = null;
    pubImage.value = "";
    uploadPreview.hidden = true;
    uploadPreview.removeAttribute("src");
    uploadPlaceholder.hidden = false;
    uploadRemove.hidden = true;
  }

  function setUploadFile(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) { toast("只支持 JPG / PNG / WebP / GIF 图片"); return; }
    if (file.size > 5 * 1024 * 1024) { toast("图片不能超过 5MB"); return; }
    uploadingFile = file;
    uploadedImageUrl = null;
    const reader = new FileReader();
    reader.onload = (ev) => {
      uploadPreview.src = ev.target.result;
      uploadPreview.hidden = false;
      uploadPlaceholder.hidden = true;
      uploadRemove.hidden = false;
    };
    reader.readAsDataURL(file);
  }

  imageUpload.addEventListener("click", (e) => {
    if (e.target.closest && e.target.closest("#uploadRemove")) return;
    pubImage.click();
  });
  pubImage.onchange = () => {
    const file = pubImage.files[0];
    if (!file) return;
    setUploadFile(file);
    pubImage.value = "";
  };
  uploadRemove.onclick = (e) => { e.stopPropagation(); clearUpload(); };
  ["dragenter", "dragover"].forEach((ev) => imageUpload.addEventListener(ev, (e) => {
    e.preventDefault(); imageUpload.classList.add("dragging");
  }));
  ["dragleave", "drop"].forEach((ev) => imageUpload.addEventListener(ev, (e) => {
    e.preventDefault(); imageUpload.classList.remove("dragging");
  }));
  imageUpload.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) setUploadFile(file);
  });

  async function uploadImage(file) {
    if (!file) return null;
    const formData = new FormData();
    formData.append("file", file);
    const headers = {};
    if (authToken) headers["Authorization"] = "Bearer " + authToken;
    let res;
    try {
      res = await fetch(API_BASE + "/upload", { method: "POST", body: formData, headers });
    } catch (e) { throw new Error("图片上传失败，请检查网络"); }
    let data = {};
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) {
      const err = new Error(data.error || "图片上传失败");
      err.status = res.status;
      throw err;
    }
    return data.url;
  }

  $("#pubStory").oninput = (e) => { $("#storyCount").textContent = e.target.value.length; };

  let dupCheckTimer;
  $("#pubWord").oninput = (e) => {
    clearTimeout(dupCheckTimer);
    const word = e.target.value.trim();
    if (!word) { $("#pubWordWarn").hidden = true; return; }
    dupCheckTimer = setTimeout(async () => {
      try {
        const data = await api("/entries?search=" + encodeURIComponent(word) + "&limit=5");
        const exists = data.entries && data.entries.some((en) => en.keyword === word);
        $("#pubWordWarn").hidden = !exists;
      } catch (e) { /* ignore */ }
    }, 500);
  };
  $("#pubWordLink").onclick = () => {
    const word = $("#pubWord").value.trim();
    if (word) {
      $("#searchInput").value = word;
      searchQuery = word.toLowerCase();
      feedPage = 1;
      switchView("feed");
    }
  };

  $("#publishForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!currentUser) { openAuth("publish", "登录后就能把词贴到墙上。"); return; }
    const word = $("#pubWord").value.trim();
    const story = $("#pubStory").value.trim();
    const category = $("#pubCategory").value;
    const agree = $("#pubAgree").checked;
    if (!word || !category) { toast("请填写关键词和分类"); return; }
    if (story.length > 20000) { toast("故事最多20000字"); return; }
    if (!agree) { toast("请先同意内容规则"); return; }

    const submitBtn = $("#publishForm button[type=submit]");
    const origText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "正在贴…";

    try {
      let imageUrl = null;
      if (uploadingFile) {
        submitBtn.textContent = "正在上传图片…";
        imageUrl = await uploadImage(uploadingFile);
      }
      submitBtn.textContent = "正在贴…";
      // Include prompt_id if posting from daily prompt and keyword matches
      const promptId = (currentDailyPrompt && currentDailyPrompt.id && word === currentDailyPrompt.word) ? currentDailyPrompt.id : null;
      const data = await api("/entries", {
        method: "POST",
        body: JSON.stringify({ keyword: word, story, category, image_url: imageUrl, prompt_id: promptId })
      });

      $("#publishForm").reset();
      clearUpload();
      $("#storyCount").textContent = "0";
      $("#pubWordWarn").hidden = true;
      origPublishReset();
      toast(data.message || "贴好了");

      if (data.status === "pending") {
        profileTab = "entries";
        $$(".profile-tab").forEach((t) => t.classList.toggle("active", t.dataset.ptab === "entries"));
        switchView("profile");
      } else {
        switchView("feed");
      }
    } catch (err) {
      if (err.status === 401) { openAuth("publish", "登录已过期，请重新登录后再贴。"); return; }
      toast(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = origText;
    }
  };

  $("#pubPreviewBtn").onclick = () => {
    const word = $("#pubWord").value.trim() || "关键词";
    const story = $("#pubStory").value.trim() || "故事内容预览…";
    const category = $("#pubCategory").value || "其他";
    toast(`预览·【${category}】${word} — ${story.slice(0, 30)}${story.length > 30 ? "…" : ""}`);
  };

  $("#rulesLink").onclick = (e) => {
    e.preventDefault();
    toast("内容规则：不发布违法违规、侵犯隐私、虚假不实的内容。违规内容会被删除，严重者封禁账号。");
  };

  /* ---------- Profile view (self + others) ---------- */
  let profileTab = "entries";
  let viewingUserId = null; // null = self, number = other user

  const BUILTIN_AVATARS = [
    { id: "stamp-yi", label: "忆", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">忆</text></svg>' },
    { id: "stamp-cloud", label: "云", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">云</text></svg>' },
    { id: "stamp-wall", label: "墙", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">墙</text></svg>' },
    { id: "stamp-star", label: "星", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">星</text></svg>' },
    { id: "stamp-book", label: "书", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">书</text></svg>' },
    { id: "stamp-pen", label: "笔", svg: '<svg viewBox="0 0 48 48"><rect x="4.5" y="4.5" width="39" height="39" rx="5" fill="none" stroke="currentColor" stroke-width="2.4"/><text x="24" y="33" text-anchor="middle" font-size="23" font-weight="700" fill="currentColor" font-family="KaiTi,serif">笔</text></svg>' },
  ];

  function isSelfProfile() { return !viewingUserId || (currentUser && currentUser.id === viewingUserId); }

  function openUserProfile(userId, pushHash = true) {
    viewingUserId = userId;
    profileTab = "entries";
    $$(".profile-tab").forEach((t) => t.classList.toggle("active", t.dataset.ptab === "entries"));
    if (pushHash) location.hash = `user/${userId}`;
    switchView("profile");
  }

  function setAvatarDisplay(avatarUrl, nickname) {
    const img = $("#profileAvatarImg");
    const fallback = $("#profileAvatar");
    if (avatarUrl) {
      img.src = avatarUrl;
      img.hidden = false;
      fallback.hidden = true;
    } else {
      img.hidden = true;
      fallback.hidden = false;
      fallback.textContent = (nickname || "U").charAt(0).toUpperCase();
    }
  }

  $("#profileBackBtn").onclick = () => { viewingUserId = null; location.hash = ""; switchView("feed"); };

  $$(".profile-tab").forEach((t) => t.onclick = () => {
    $$(".profile-tab").forEach((x) => x.classList.remove("active"));
    t.classList.add("active");
    profileTab = t.dataset.ptab;
    renderProfile();
  });

  /* Avatar picker */
  const avatarModal = $("#avatarModal");
  function openAvatarModal() {
    if (!currentUser) return;
    const grid = $("#avatarBuiltinGrid");
    grid.innerHTML = BUILTIN_AVATARS.map((a) =>
      `<button class="avatar-builtin-item${currentUser.avatar_url === '/avatars/' + a.id + '.svg' ? ' active' : ''}" type="button" data-avatar="${a.id}" title="${a.label}">${a.svg}</button>`
    ).join("");
    $$(".avatar-builtin-item", grid).forEach((btn) => {
      btn.onclick = async () => {
        try {
          const data = await api("/avatar/builtin", { method: "POST", body: JSON.stringify({ avatar: btn.dataset.avatar }) });
          currentUser.avatar_url = data.avatar_url;
          updateHeader();
          renderProfile();
          closeAvatarModal();
          toast("头像已更换");
        } catch (err) { toast(err.message); }
      };
    });
    avatarModal.hidden = false;
  }
  function closeAvatarModal() { avatarModal.hidden = true; }
  $("#avatarModalClose").onclick = closeAvatarModal;
  $("#avatarChangeBtn").onclick = openAvatarModal;
  $("#avatarUploadBtn").onclick = () => $("#avatarFileInput").click();
  $("#avatarFileInput").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast("图片最大 2MB"); return; }
    const fd = new FormData();
    fd.append("file", file);
    try {
      const headers = {};
      if (authToken) headers["Authorization"] = "Bearer " + authToken;
      let res;
      try { res = await fetch(API_BASE + "/avatar", { method: "POST", body: fd, headers }); }
      catch (e) { throw new Error("头像上传失败"); }
      let data = {};
      try { data = await res.json(); } catch {}
      if (!res.ok) throw new Error(data.error || "头像上传失败");
      currentUser.avatar_url = data.avatar_url;
      updateHeader();
      renderProfile();
      closeAvatarModal();
      toast("头像已上传");
    } catch (err) { toast(err.message); }
    e.target.value = "";
  };

  function emptyProfileHtml(text, action) {
    return `<div class="profile-empty"><p>${text}</p>${action ? `<button class="btn btn-primary btn-sm" type="button" data-profile-action="publish">${action}</button>` : ""}</div>`;
  }

  function bindProfileActions(content) {
    $$("[data-profile-action=publish]", content).forEach((b) => b.onclick = () => switchView("publish"));
    $$("[data-delete-entry]", content).forEach((btn) => btn.onclick = async (e) => {
      e.stopPropagation();
      const id = btn.dataset.deleteEntry;
      if (!confirm("确定删除这条词条？删除后留言和点赞也会一并消失。")) return;
      btn.disabled = true;
      try {
        await api(`/entries/${id}`, { method: "DELETE" });
        toast("词条已删除");
        renderProfile();
        renderCloud();
      } catch (err) {
        btn.disabled = false;
        toast(err.message);
      }
    });
  }

  function bindDetailCards(content, selector) {
    $$(selector, content).forEach((card) => bindCard(card, () => openDetail(parseInt(card.dataset.id, 10))));
  }

  async function renderProfile() {
    const self = isSelfProfile();
    const editBtn = $("#editProfileBtn");
    const avatarChangeBtn = $("#avatarChangeBtn");
    const metaEl = $("#profileMeta");
    const tabsNav = $("#profileTabs");

    // Show/hide self-only controls
    editBtn.hidden = !self;
    avatarChangeBtn.hidden = !self;

    if (!self && viewingUserId) {
      // Other user profile — clear previous state first to prevent flash
      $("#profileNick").textContent = "";
      $("#profileMeta").textContent = "";
      setAvatarDisplay(null, "");
      metaEl.hidden = false;
      $("#profileUser").hidden = true; // hide @username for privacy
      // Hide comments/favorites tabs for others
      $$(".profile-tab", tabsNav).forEach((t) => {
        t.hidden = t.dataset.ptab !== "entries";
      });
      const content = $("#profileContent");
      content.innerHTML = '<p class="cloud-loading">加载中…</p>';
      try {
        const data = await api(`/users/${viewingUserId}`);
        const u = data.user;
        $("#profileNick").textContent = u.nickname || "用户";
        setAvatarDisplay(u.avatar_url, u.nickname);
        metaEl.textContent = `加入于 ${new Date(u.created_at).toLocaleDateString("zh-CN")} · 收到 ${data.totalLikes || 0} 个赞`;
        const entries = data.entries || [];
        content.innerHTML = entries.length
          ? entries.map((e) => `<div class="review-card" data-id="${e.id}" tabindex="0" role="button">
              <div class="review-card-head">
                <span class="feed-card-cat cat-${esc(e.category)}">${esc(e.category)}</span>
                <span class="review-card-word">${esc(e.keyword)}</span>
                <span class="review-card-author">${timeAgo(e.created_at)}</span>
              </div>
              <div class="review-card-story">${esc(e.story || "")}</div>
              <div class="feed-card-meta"><span>${icon("heart")} ${e.likes || 0}</span><span>${icon("message")} ${e.comment_count || 0}</span></div>
            </div>`).join("")
          : emptyProfileHtml("这位同学还没有贴过词条。");
        bindDetailCards(content, ".review-card[data-id]");
      } catch (err) {
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
      return;
    }

    // Self profile
    if (!currentUser) { renderProfileGate(); return; }
    $("#profileUser").hidden = false;
    metaEl.hidden = true;
    $$(".profile-tab", tabsNav).forEach((t) => { t.hidden = false; });
    $("#profileNick").textContent = currentUser.nickname;
    $("#profileUser").textContent = "@" + currentUser.username;
    setAvatarDisplay(currentUser.avatar_url, currentUser.nickname);
    const content = $("#profileContent");

    if (profileTab === "entries") {
      content.innerHTML = '<p class="cloud-loading">正在找你的便签…</p>';
      try {
        const data = await api(`/users/${currentUser.id}`);
        const entries = data.entries || [];
        const statusPill = (s) => s === "pending"
          ? '<span class="status-pill status-pending">审核中</span>'
          : s === "published"
            ? '<span class="status-pill status-published">已发布</span>'
            : '<span class="status-pill status-rejected">未通过</span>';
        content.innerHTML = entries.length
          ? '<p class="list-note">审核中的词条只有你自己能看到。</p>' + entries.map((e) => {
            const clickable = e.status === "published";
            return `<div class="review-card${clickable ? "" : " is-static"}"${clickable ? ` data-id="${e.id}" tabindex="0" role="button"` : ""}>
                <div class="review-card-head">
                  <span class="feed-card-cat cat-${esc(e.category)}">${esc(e.category)}</span>
                  <span class="review-card-word">${esc(e.keyword)}</span>
                  ${statusPill(e.status)}
                  <span class="review-card-author">${timeAgo(e.created_at)}</span>
                </div>
                <div class="review-card-story">${esc(e.story || "")}</div>
                ${e.status === "rejected" && e.reject_reason ? `<p class="field-warn">原因：${esc(e.reject_reason)}</p>` : ""}
                ${e.status !== "pending" ? `<div class="feed-card-meta"><span>${icon("heart")} ${e.likes || 0}</span><span>${icon("message")} ${e.comment_count || 0}</span></div>` : ""}
                <div class="review-card-actions"><button class="link-btn danger" type="button" data-delete-entry="${e.id}">删除</button></div>
              </div>`;
          }).join("")
          : emptyProfileHtml("还没有贴过词条。", "去贴第一个词");
        bindDetailCards(content, ".review-card[data-id]");
        bindProfileActions(content);
      } catch (err) {
        if (err.status === 401) { currentUser = null; authToken = null; localStorage.removeItem("cb_token"); updateHeader(); renderProfileGate(); return; }
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
    } else if (profileTab === "comments") {
      content.innerHTML = '<p class="cloud-loading">正在翻你的留言…</p>';
      try {
        const data = await api("/users/me/comments");
        const comments = data.comments || [];
        content.innerHTML = comments.length
          ? comments.map((c) => `<div class="review-card" data-id="${c.entry_id}" tabindex="0" role="button">
              <div class="review-card-head">
                <span class="feed-card-cat cat-其他">留言</span>
                <span class="review-card-word">${esc(c.keyword || "词条")}</span>
                <span class="review-card-author">${timeAgo(c.created_at)}</span>
              </div>
              <div class="review-card-story">${esc(c.content)}</div>
            </div>`).join("")
          : emptyProfileHtml("还没有在别人的便签下留过言。");
        bindDetailCards(content, ".review-card[data-id]");
        bindProfileActions(content);
      } catch (err) {
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
    } else {
      content.innerHTML = '<p class="cloud-loading">正在看你的收藏…</p>';
      try {
        const data = await api("/favorites");
        const entries = data.entries || [];
        content.innerHTML = entries.length
          ? entries.map((e) => `<div class="review-card" data-id="${e.id}" tabindex="0" role="button">
              <div class="review-card-head">
                <span class="feed-card-cat cat-${esc(e.category)}">${esc(e.category)}</span>
                <span class="review-card-word">${esc(e.keyword)}</span>
                <span class="review-card-author">${esc(e.nickname || "匿名")}</span>
              </div>
              <div class="review-card-story">${esc(e.story || "")}</div>
              <div class="feed-card-meta"><span>${icon("heart")} ${e.likes || 0}</span><span>${icon("message")} ${e.comment_count || 0}</span></div>
            </div>`).join("")
          : emptyProfileHtml("还没有收藏词条。去留言板逛逛，点收藏就会收进来。");
        bindDetailCards(content, ".review-card[data-id]");
        bindProfileActions(content);
      } catch (err) {
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
    }
  }

  function renderProfileGate() {
    $("#profileNick").textContent = "还没有登录";
    $("#profileUser").textContent = "登录后可以在这里看到自己的词条、留言和收藏";
    $("#profileUser").hidden = false;
    $("#profileMeta").hidden = true;
    setAvatarDisplay(null, null);
    $("#profileContent").innerHTML = `<div class="profile-empty"><p>你还没有登录。</p><button class="btn btn-primary btn-sm" type="button" id="profileLoginBtn">登录</button></div>`;
    $("#profileLoginBtn").onclick = () => openAuth();
  }

  /* ---------- Edit profile modal ---------- */
  const profileModal = $("#profileModal");
  const profileHint = $("#profileHint");

  function openProfileModal() {
    if (!currentUser) { openAuth(); return; }
    $("#editNick").value = currentUser.nickname;
    $("#editCurPass").value = "";
    $("#editNewPass").value = "";
    $("#editNewPass2").value = "";
    setHint(profileHint, "");
    profileModal.hidden = false;
    setTimeout(() => $("#editNick").focus(), 40);
  }
  function closeProfileModal() {
    profileModal.hidden = true;
    setHint(profileHint, "");
  }
  $("#editProfileBtn").onclick = openProfileModal;
  $("#profileModalClose").onclick = closeProfileModal;
  $("#profileCancelBtn").onclick = closeProfileModal;
  $$("[data-profile-close]").forEach((b) => b.addEventListener("click", closeProfileModal));

  $("#profileForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!currentUser) { closeProfileModal(); openAuth(); return; }
    const nick = $("#editNick").value.trim();
    const cur = $("#editCurPass").value;
    const np = $("#editNewPass").value;
    const np2 = $("#editNewPass2").value;
    if (!nick) { setHint(profileHint, "昵称不能为空"); return; }
    if (np) {
      if (!cur) { setHint(profileHint, "修改密码需要先填当前密码"); return; }
      if (np.length < 8) { setHint(profileHint, "新密码至少 8 位"); return; }
      if (np !== np2) { setHint(profileHint, "两次输入的新密码不一样"); return; }
    }
    setHint(profileHint, "正在保存…");
    try {
      const data = await api("/auth/profile", {
        method: "PUT",
        body: JSON.stringify({ nickname: nick, currentPassword: cur || undefined, newPassword: np || undefined })
      });
      currentUser = { ...currentUser, ...data.user };
      updateHeader();
      closeProfileModal();
      if (currentView === "profile") renderProfile();
      toast("资料已更新");
    } catch (err) {
      setHint(profileHint, err.message);
    }
  };

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!authPage.hidden) closeAuth();
    if (!profileModal.hidden) closeProfileModal();
  });

  /* ---------- Admin view ---------- */
  let adminTab = "review";

  function checkAdmin() {
    if (!currentUser || currentUser.role !== "admin") {
      toast("需要管理员权限");
      switchView(currentUser ? "feed" : "cloud");
      return false;
    }
    return true;
  }

  $("#adminBtn").onclick = () => { closeUserMenu(); if (checkAdmin()) switchView("admin"); };
  $("#adminBackBtn").onclick = () => switchView("feed");

  $$(".admin-tab").forEach((t) => t.onclick = () => {
    $$(".admin-tab").forEach((x) => x.classList.remove("active"));
    t.classList.add("active");
    adminTab = t.dataset.atab;
    renderAdmin();
  });

  async function renderAdmin() {
    if (!checkAdmin()) return;
    const content = $("#adminContent");

    // Load stats bar
    try {
      const stats = await api("/stats");
      $("#adminStatsBar").innerHTML = `<span><strong>${stats.users}</strong>用户</span><span><strong>${stats.entries}</strong>词条</span><span><strong>${stats.comments}</strong>评论</span><span><strong>${stats.pending}</strong>待审核</span><span><strong>${stats.reports}</strong>待处理举报</span>`;
    } catch (e) { /* ignore */ }

    if (adminTab === "review") {
      content.innerHTML = '<p class="cloud-loading">正在看有哪些便签等着上墙…</p>';
      try {
        const data = await api("/admin/pending");
        const pending = data.entries || [];
        content.innerHTML = pending.length
          ? pending.map((e) => `<div class="review-card" data-id="${e.id}">
              <div class="review-card-head">
                <span class="feed-card-cat cat-${esc(e.category)}">${esc(e.category)}</span>
                <span class="review-card-word">${esc(e.keyword)}</span>
                <span class="review-card-author">${esc(e.nickname || "未知")}</span>
              </div>
              ${e.image_url ? `<img src="${esc(e.image_url)}" alt="${esc(e.keyword)}" style="width:100%;max-height:200px;object-fit:cover;border:1px solid var(--line-soft);margin-bottom:10px">` : ""}
              <div class="review-card-story">${esc(e.story || "")}</div>
              <div class="review-actions">
                <button class="btn btn-sm btn-approve" type="button" data-action="approve">通过</button>
                <button class="btn btn-sm btn-reject" type="button" data-action="reject">拒绝</button>
                <button class="btn btn-sm btn-soft" type="button" data-action="regen-note" title="重新整理墙边话">重新整理</button>
              </div>
            </div>`).join("")
          : '<p class="admin-empty">没有待审核的内容。</p>';
        $$(".review-card[data-id]", content).forEach((card) => {
          const id = parseInt(card.dataset.id, 10);
          $("[data-action=approve]", card).onclick = async () => {
            try {
              await api(`/admin/entries/${id}/review`, { method: "POST", body: JSON.stringify({ action: "approve" }) });
              toast("已通过，词条上墙了");
              renderAdmin();
            } catch (err) { toast(err.message); }
          };
          $("[data-action=reject]", card).onclick = async () => {
            const reason = prompt("写一个拒绝原因（可以不填）：");
            if (reason === null) return;
            try {
              await api(`/admin/entries/${id}/review`, { method: "POST", body: JSON.stringify({ action: "reject", reason }) });
              toast("已拒绝");
              renderAdmin();
            } catch (err) { toast(err.message); }
          };
          $("[data-action=regen-note]", card).onclick = async () => {
            const btn = $("[data-action=regen-note]", card);
            btn.disabled = true; btn.textContent = "整理中…";
            try {
              await api(`/admin/entries/${id}/ai-note/regenerate`, { method: "POST" });
              toast("墙边话已重新整理");
            } catch (err) { toast(err.message); }
            finally { btn.disabled = false; btn.textContent = "重新整理"; }
          };
        });
      } catch (err) {
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
    } else if (adminTab === "reports") {
      content.innerHTML = '<p class="cloud-loading">正在加载举报…</p>';
      try {
        const data = await api("/admin/reports");
        const reports = data.reports || [];
        content.innerHTML = reports.length
          ? reports.map((r) => `<div class="review-card report-card" data-rid="${r.id}">
              <div class="review-card-head">
                <span class="feed-card-cat cat-其他">${r.target_type}</span>
                <span class="review-card-word">#${r.target_id}</span>
                <span class="review-card-author">${esc(r.reporter_name || "匿名")} · ${timeAgo(r.created_at)}</span>
                ${r.status !== "pending" ? `<span class="status-pill ${r.status === "resolved" ? "status-published" : "status-rejected"}">${r.status === "resolved" ? "已处理" : "已忽略"}</span>` : ""}
              </div>
              <div class="review-card-story">${esc(r.reason)}</div>
              ${r.admin_note ? `<div class="admin-note">备注：${esc(r.admin_note)}</div>` : ""}
              ${r.status === "pending" ? `<div class="review-actions">
                <button class="btn btn-sm btn-approve" type="button" data-raction="resolve">标记已处理</button>
                <button class="btn btn-sm btn-reject" type="button" data-raction="dismiss">忽略</button>
              </div>` : ""}
            </div>`).join("")
          : '<p class="admin-empty">暂无举报。</p>';
        $$("[data-raction]", content).forEach((btn) => {
          btn.onclick = async () => {
            const card = btn.closest(".report-card");
            const rid = parseInt(card.dataset.rid, 10);
            const action = btn.dataset.raction;
            const note = action === "resolve" ? prompt("处理备注（可选）：") : "";
            if (note === null) return;
            try {
              await api(`/admin/reports/${rid}/resolve`, { method: "POST", body: JSON.stringify({ action, note }) });
              toast(action === "resolve" ? "已标记处理" : "已忽略");
              renderAdmin();
            } catch (err) { toast(err.message); }
          };
        });
      } catch (err) { content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`; }

    } else if (adminTab === "comments") {
      content.innerHTML = '<p class="cloud-loading">正在加载评论…</p>';
      try {
        const data = await api("/admin/comments");
        const comments = data.comments || [];
        content.innerHTML = comments.length
          ? comments.map((c) => `<div class="review-card comment-admin-card" data-cid="${c.id}">
              <div class="review-card-head">
                <span class="review-card-word">${esc(c.keyword || "")}</span>
                <span class="review-card-author">${esc(c.nickname)} · ${timeAgo(c.created_at)}</span>
              </div>
              <div class="review-card-story">${esc(c.content)}</div>
              <div class="review-actions">
                <button class="btn btn-sm btn-reject admin-del-comment" type="button">删除</button>
              </div>
            </div>`).join("")
          : '<p class="admin-empty">暂无评论。</p>';
        $$(".admin-del-comment", content).forEach((btn) => {
          btn.onclick = async () => {
            const card = btn.closest(".comment-admin-card");
            const cid = parseInt(card.dataset.cid, 10);
            if (!confirm("确定删除这条评论？")) return;
            try {
              await api(`/comments/${cid}`, { method: "DELETE" });
              toast("评论已删除");
              renderAdmin();
            } catch (err) { toast(err.message); }
          };
        });
      } catch (err) { content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`; }

    } else if (adminTab === "logs") {
      content.innerHTML = '<p class="cloud-loading">正在加载日志…</p>';
      try {
        const data = await api("/admin/logs");
        const logs = data.logs || [];
        content.innerHTML = logs.length
          ? `<table class="admin-log-table"><thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>目标</th><th>详情</th></tr></thead><tbody>${
              logs.map((l) => `<tr>
                <td>${formatDateTime(l.created_at)}</td>
                <td>${esc(l.admin_name)}</td>
                <td>${esc(l.action)}</td>
                <td>${l.target_type ? `${esc(l.target_type)} #${l.target_id || ""}` : "-"}</td>
                <td>${esc(l.detail || "")}</td>
              </tr>`).join("")
            }</tbody></table>`
          : '<p class="admin-empty">暂无操作日志。</p>';
      } catch (err) { content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`; }

    } else if (adminTab === "daily") {
      // Daily prompt management
      content.innerHTML = '<p class="cloud-loading">正在加载每日一词管理…</p>';
      try {
        const todayData = await api("/daily-prompt");
        const todayStr = new Date().toISOString().slice(0, 10);
        let html = '';

        // Current prompt info
        if (todayData.source !== "pool") {
          html += `<div class="daily-current-info">📌 今日话题：<strong>${esc(todayData.word)}</strong> — ${esc(todayData.question)}<br><small>来源：${todayData.source === 'ai' ? 'AI生成' : '手动填写'} · 今日响应 ${todayData.response_count} 人</small>
            <button class="btn btn-sm btn-reject" id="dailyDeleteBtn" type="button" style="margin-left:10px">删除今日话题</button></div>`;
        } else {
          html += `<div class="daily-current-info">📋 今日显示兜底话题：<strong>${esc(todayData.word)}</strong> — ${esc(todayData.question)}<br><small>尚未设置专属话题，可点击下方生成或手动填写。</small></div>`;
        }

        // AI generate section
        html += `<div class="daily-admin-section"><h3>✨ AI 生成候选话题</h3>
          <button class="btn btn-primary" id="dailyGenerateBtn" type="button">生成明日话题</button>
          <div id="dailyCandidates" style="margin-top:12px"></div></div>`;

        // Manual form
        html += `<div class="daily-admin-section"><h3>✏️ 手动填写话题</h3>
          <form class="daily-manual-form" id="dailyManualForm">
            <div class="field"><label for="dailyDate">日期</label><input class="input" id="dailyDate" type="date" value="${todayStr}" required></div>
            <div class="field"><label for="dailyWord">词条名（2-8字）</label><input class="input" id="dailyWord" type="text" maxlength="20" placeholder="如：最后一盏灯" required></div>
            <div class="field"><label for="dailyQuestion">问题（≤50字，具体、能引出记忆）</label><input class="input" id="dailyQuestion" type="text" maxlength="200" placeholder="如：你在学校熬过最晚的一夜，是因为什么？" required></div>
            <button class="btn btn-primary" type="submit">保存话题</button>
          </form></div>`;

        content.innerHTML = html;

        // Delete button
        const delBtn = $("#dailyDeleteBtn");
        if (delBtn) {
          delBtn.onclick = async () => {
            if (!confirm("确定删除今日话题？首页将显示兜底话题。")) return;
            try {
              await api(`/admin/daily-prompt/${todayStr}`, { method: "DELETE" });
              toast("已删除");
              renderAdmin();
            } catch (err) { toast(err.message); }
          };
        }

        // Generate button
        $("#dailyGenerateBtn").onclick = async () => {
          const btn = $("#dailyGenerateBtn");
          btn.disabled = true; btn.textContent = "小忆正在想…";
          try {
            const data = await api("/admin/daily-prompt/generate", { method: "POST" });
            const candidatesDiv = $("#dailyCandidates");
            candidatesDiv.innerHTML = data.candidates.map((c, i) => `
              <div class="daily-candidate-card" data-ci="${i}">
                <div class="daily-candidate-word">${esc(c.word)}</div>
                <div class="daily-candidate-question">${esc(c.question)}</div>
              </div>`).join("");
            $$(".daily-candidate-card", candidatesDiv).forEach((card) => {
              card.onclick = () => {
                $$(".daily-candidate-card", candidatesDiv).forEach(x => x.classList.remove("selected"));
                card.classList.add("selected");
                const idx = parseInt(card.dataset.ci, 10);
                const c = data.candidates[idx];
                $("#dailyWord").value = c.word;
                $("#dailyQuestion").value = c.question;
                // Set source to ai when saving from candidate
                $("#dailyManualForm").dataset.source = "ai";
              };
            });
          } catch (err) { toast(err.message); }
          finally { btn.disabled = false; btn.textContent = "生成明日话题"; }
        };

        // Manual save
        $("#dailyManualForm").onsubmit = async (e) => {
          e.preventDefault();
          const date = $("#dailyDate").value;
          const word = $("#dailyWord").value.trim();
          const question = $("#dailyQuestion").value.trim();
          const source = $("#dailyManualForm").dataset.source || "manual";
          if (!word || !question) { toast("请填写词条名和问题"); return; }
          try {
            await api("/admin/daily-prompt", { method: "POST", body: JSON.stringify({ date, word, question, source }) });
            toast("话题已保存");
            delete $("#dailyManualForm").dataset.source;
            renderAdmin();
          } catch (err) { toast(err.message); }
        };
      } catch (err) { content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`; }

    } else {
      // users tab
      content.innerHTML = '<p class="cloud-loading">正在加载用户…</p>';
      try {
        const data = await api("/admin/users");
        const users = data.users || [];
        content.innerHTML = users.length
          ? users.map((u) => `<div class="user-row" data-uid="${u.id}">
              <div class="comment-avatar" style="background:${u.role === "admin" ? "#a53a2a" : "#2f4a66"}">${esc((u.nickname || u.username || "?").charAt(0).toUpperCase())}</div>
              <span class="user-row-nick">${esc(u.nickname)} <small>@${esc(u.username)}</small></span>
              <span class="user-row-role">${u.role === "admin" ? "管理员" : "用户"}</span>
              ${u.status === "banned" ? '<span class="status-pill status-rejected">已封禁</span>' : ""}
              <span class="user-row-count">${u.entry_count || 0} 个词条</span>
              <span class="user-row-time">${new Date(u.created_at).toLocaleDateString("zh-CN")}</span>
              ${u.role !== "admin" ? `<button class="btn btn-sm ${u.status === "banned" ? "btn-approve" : "btn-reject"} ban-toggle-btn" type="button">${u.status === "banned" ? "解封" : "封禁"}</button>` : ""}
            </div>`).join("")
          : '<p class="admin-empty">还没有用户。</p>';
        $$(".ban-toggle-btn", content).forEach((btn) => {
          btn.onclick = async () => {
            const row = btn.closest(".user-row");
            const uid = parseInt(row.dataset.uid, 10);
            btn.disabled = true;
            try {
              const result = await api(`/admin/users/${uid}/ban`, { method: "POST" });
              toast(result.message);
              renderAdmin();
            } catch (err) { toast(err.message); btn.disabled = false; }
          };
        });
      } catch (err) {
        content.innerHTML = `<p class="cloud-loading">${esc(err.message)}</p>`;
      }
    }
  }

  /* ---------- Hash routing ---------- */
  function handleHashRoute() {
    const entryMatch = location.hash.match(/^#entry\/(\d+)$/);
    if (entryMatch) {
      openDetail(parseInt(entryMatch[1], 10), true);
      return true;
    }
    const userMatch = location.hash.match(/^#user\/(\d+)$/);
    if (userMatch) {
      openUserProfile(parseInt(userMatch[1], 10), false);
      return true;
    }
    return false;
  }

  window.addEventListener("hashchange", () => {
    if (!handleHashRoute()) {
      if (currentView === "detail") {
        switchView(["profile", "cloud"].includes(detailReturnView) ? detailReturnView : "feed");
      } else if (currentView === "profile" && viewingUserId) {
        viewingUserId = null;
        switchView("feed");
      }
    }
  });

  /* ===== AI 守墙人小忆 (一期) ===== */
  let aiAvailable = false;
  let polishOriginalStory = null; // for undo

  async function checkAiStatus() {
    try {
      const data = await api("/ai/status");
      aiAvailable = !!data.available;
    } catch (e) { aiAvailable = false; }
    // Show/hide AI buttons based on availability + login
    const show = aiAvailable && !!currentUser;
    $("#aiSuggestBtn").hidden = !show;
    $("#aiPolishBtn").hidden = !show;
  }

  // --- Suggest Word ---
  $("#aiSuggestBtn").onclick = async () => {
    const story = $("#pubStory").value.trim();
    if (story.length < 4) { toast("先随便写一句那天发生了什么"); return; }
    const btn = $("#aiSuggestBtn");
    const note = $("#aiSuggestNote");
    const body = $("#aiSuggestBody");
    btn.disabled = true;
    note.hidden = false;
    body.innerHTML = '<div class="ai-loading">小忆在想…</div>';
    try {
      const data = await api("/ai/suggest-word", { method: "POST", body: JSON.stringify({ story: story.slice(0, 500) }) });
      renderCandidates(data.candidates);
    } catch (err) {
      if (err.status === 429 || err.status === 503) {
        body.textContent = err.message;
      } else if (err.status === 401) {
        note.hidden = true; openAuth("publish", "登录后才能用小忆。");
      } else {
        body.textContent = err.message || "小忆这会儿没想出来，你先自己写，或者再点一次";
      }
    } finally { btn.disabled = false; }
  };

  function renderCandidates(candidates) {
    const body = $("#aiSuggestBody");
    body.innerHTML = "";
    candidates.forEach((c) => {
      const div = document.createElement("div");
      div.className = "ai-candidate";
      div.innerHTML = `<span class="ai-candidate-word">${esc(c.word)}</span><span class="ai-candidate-reason">${esc(c.reason)}</span>`;
      div.onclick = () => {
        $("#pubWord").value = c.word;
        $("#pubWord").dispatchEvent(new Event("input"));
        $("#aiSuggestNote").hidden = true;
        toast("已填入，还可以改");
      };
      body.appendChild(div);
    });
  }

  $("#aiSuggestRefresh").onclick = () => $("#aiSuggestBtn").click();
  $("#aiSuggestClose").onclick = () => { $("#aiSuggestNote").hidden = true; };

  // --- Polish Story ---
  $("#aiPolishBtn").onclick = async () => {
    const story = $("#pubStory").value.trim();
    if (story.length < 20) { toast("再多写两句，我才顺得动"); return; }
    if (story.length > 2000) { toast("太长了，小忆顺不动，可以分段贴"); return; }
    const btn = $("#aiPolishBtn");
    const note = $("#aiPolishNote");
    const body = $("#aiPolishBody");
    btn.disabled = true;
    note.hidden = false;
    body.textContent = "小忆在想…";
    body.classList.add("ai-loading");
    try {
      const data = await api("/ai/polish-story", { method: "POST", body: JSON.stringify({ story }) });
      body.classList.remove("ai-loading");
      body.textContent = data.polished;
      // Store for use/undo
      note.dataset.polished = data.polished;
    } catch (err) {
      body.classList.remove("ai-loading");
      if (err.status === 429 || err.status === 503) {
        body.textContent = err.message;
      } else if (err.status === 401) {
        note.hidden = true; openAuth("publish", "登录后才能用小忆。");
      } else {
        body.textContent = err.message || "小忆这会儿没想出来，你先自己写，或者再点一次";
      }
    } finally { btn.disabled = false; }
  };

  $("#aiPolishUse").onclick = () => {
    const polished = $("#aiPolishNote").dataset.polished;
    if (!polished) return;
    polishOriginalStory = $("#pubStory").value;
    $("#pubStory").value = polished;
    $("#storyCount").textContent = polished.length;
    $("#aiPolishNote").hidden = true;
    $("#aiPolishUndo").hidden = false;
    toast("已替换，可恢复原文");
  };

  $("#aiPolishKeep").onclick = () => { $("#aiPolishNote").hidden = true; };
  $("#aiPolishClose").onclick = () => { $("#aiPolishNote").hidden = true; };

  $("#aiPolishUndo").onclick = () => {
    if (polishOriginalStory !== null) {
      $("#pubStory").value = polishOriginalStory;
      $("#storyCount").textContent = polishOriginalStory.length;
      polishOriginalStory = null;
    }
    $("#aiPolishUndo").hidden = true;
    toast("已恢复原文");
  };

  // Hide undo when user manually edits after polish
  $("#pubStory").addEventListener("input", () => {
    if (polishOriginalStory !== null && $("#pubStory").value !== $("#aiPolishNote").dataset.polished) {
      polishOriginalStory = null;
      $("#aiPolishUndo").hidden = true;
    }
  });

  // Reset AI state on form reset/publish success
  const origPublishReset = () => {
    $("#aiSuggestNote").hidden = true;
    $("#aiPolishNote").hidden = true;
    $("#aiPolishUndo").hidden = true;
    polishOriginalStory = null;
  };

  /* ---------- Boot ---------- */
  async function boot() {
    await checkAuth();
    updateHeader();
    renderCloud();
    loadDailyPrompt();
    handleHashRoute();
    checkAiStatus();
  }

  boot();
})();
