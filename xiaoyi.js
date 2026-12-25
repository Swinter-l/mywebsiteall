/* ============================================================
   守墙猫「小忆」— 动态吉祥物 A 批
   核心：精灵图、双向慢跑、拖动、点击随机动作、新用户欢迎、触觉、减少动态、不挡操作
   素材：sprites/xiaoyi/*.webp（透明底），生产只用 WebP
   说明：iOS Safari 不支持 Vibration API，iPhone 不震是平台限制，不 hack 模拟。
   ============================================================ */
(function () {
  "use strict";
  if (window.__xiaoyiInit) return;
  window.__xiaoyiInit = true;

  var SPR = "sprites/xiaoyi/";
  // 圣诞限定皮肤：时间窗内切 christmas- 前缀素材，窗外切回日常版。起止为配置项（Asia/Shanghai）。
  var SKIN_CONFIG = { start: "2026-12-30T00:00:00+08:00", end: "2027-01-05T23:59:59+08:00" };
  var SPRITES = {
    daily: {
      sit: "sit.webp",
      runExtend: "run-extend.webp",
      runTuck: "run-tuck.webp",
      pawNote: "paw-note.webp",
      sleep: "sleep.webp",
      jump: "jump.webp"
    },
    christmas: {
      sit: "christmas-sit.webp",
      runExtend: "christmas-run-extend.webp",
      runTuck: "christmas-run-tuck.webp",
      pawNote: "paw-note.webp",
      sleep: "christmas-sleep.webp",
      jump: "jump.webp"
    }
  };
  function resolveSkin() {
    var q = new URLSearchParams(location.search);
    if (q.get("skin") === "christmas") return "christmas";
    if (q.get("skin") === "off") return "daily";
    var now = new Date();
    if (now >= new Date(SKIN_CONFIG.start) && now <= new Date(SKIN_CONFIG.end)) return "christmas";
    return "daily";
  }
  var SKIN = resolveSkin();
  var DAILY = SPRITES[SKIN];                 // 活跃皮肤素材映射（setSprite 用）
  var naturalRight = (SKIN === "christmas"); // 圣诞版脸朝右、日常版脸朝左

  var REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var VIB_KEY = "xiaoyi_haptics";
  var WELCOME_KEY = "xiaoyi_welcomed";
  var SEASON_KEY = "xiaoyi_christmas_2026";

  var root, cat, flip, img, bubble, bubbleText, bubbleActions, bubbleClose;
  var size = 72;
  var x = 0, y = 0;      // 脚底中心（视口坐标）
  var dir = 1;           // 日常版脸朝左=scaleX(1)；朝右=scaleX(-1)
  var mode = "sit";
  var running = false;
  var runRAF = null, frameTimer = null, idleTimer = null, bubbleTTL = null;
  var vibAt = 0;
  var lastTapAction = -1;
  var dragging = false;
  var dragData = null;
  var welcomeShown = false;

  var TARGETS = {
    board:   { sel: ".cloud-board", place: "corner" },
    feed:    { sel: ".feed-toolbar",   place: "below" },
    publish: { sel: ".publish-shell",  place: "right" },
    profile: { sel: ".profile-header", place: "right" },
    detail:  { sel: "#detailView",     place: "safe" }
  };

  function $(s) { return document.querySelector(s); }
  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[rnd(arr.length)]; }

  function hapticsOn() { return localStorage.getItem(VIB_KEY) !== "0"; }
  function vibrate(pattern) {
    if (!navigator.vibrate || !hapticsOn()) return;
    var now = Date.now();
    if (now - vibAt < 300) return;
    vibAt = now;
    try { navigator.vibrate(pattern); } catch (e) { /* 忽略 */ }
  }

  function setSize() {
    size = window.innerWidth <= 700 ? 56 : 72;
    root.style.setProperty("--size", size + "px");
  }

  function homePos() {
    var m = window.innerWidth <= 700 ? 92 : 28; // 移动端避开右下角 FAB
    return { x: window.innerWidth - m - size / 2, y: window.innerHeight - 20 };
  }

  function setSprite(s) { img.src = SPR + DAILY[s]; }

  // 计算跑动/转身朝向的 scaleX：原地(无横向位移)保持自然朝向(1)；否则按目标方向与皮肤自然朝向求翻转
  function runDir(tx) {
    if (tx === x) return 1;
    return ((tx > x) === naturalRight) ? 1 : -1;
  }

  function setMode(m) {
    mode = m;
    cat.classList.remove("sleeping", "dragging");
    img.classList.remove("bobbing");
    if (m === "run") img.classList.add("bobbing");
    if (m === "sleep") cat.classList.add("sleeping");
  }

  function place(px, py, flipDir) {
    x = px; y = py;
    if (flipDir !== undefined) dir = flipDir;
    root.style.setProperty("--dir", String(dir));
    cat.style.left = (x - size / 2) + "px";
    cat.style.top = (y - size) + "px";
  }

  function showBubble(text, opts) {
    opts = opts || {};
    bubbleText.textContent = text;
    bubbleActions.innerHTML = "";
    bubbleActions.hidden = true;
    if (opts.actions && opts.actions.length) {
      bubbleActions.hidden = false;
      opts.actions.forEach(function (a) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = a.primary ? "btn btn-primary" : "btn btn-soft";
        b.textContent = a.label;
        b.onclick = function () { hideBubble(); if (a.onClick) a.onClick(); };
        bubbleActions.appendChild(b);
      });
    }
    bubbleClose.style.display = opts.closeable === false ? "none" : "";
    bubble.hidden = false;
    positionBubble();
    clearTimeout(bubbleTTL);
    if (opts.ttl) bubbleTTL = setTimeout(hideBubble, opts.ttl);
  }

  function hideBubble() {
    bubble.hidden = true;
    clearTimeout(bubbleTTL);
  }

  function positionBubble() {
    var bw = bubble.offsetWidth || 200;
    var cx = x - size / 2;                 // 猫左缘
    var left = cx;                          // 气泡用 translate(-50%,-100%) 锚在猫顶
    var minLeft = bw / 2 + 8;
    var maxLeft = window.innerWidth - bw / 2 - 8;
    left = Math.max(minLeft, Math.min(maxLeft, cx + size / 2));
    bubble.style.left = left + "px";
    bubble.style.top = (y - size - 10) + "px";
    // 顶部越界则翻到猫下方
    if (y - size - 10 - bubble.offsetHeight < 8) {
      bubble.style.top = (y + 10) + "px";
    }
  }

  function resetIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      if (!running && !dragging && mode !== "sleep") {
        setMode("sleep");
        setSprite("sleep");
      }
    }, 30000);
  }

  /* ---------- 跑动 ---------- */
  function landingFor(key) {
    var t = TARGETS[key]; if (!t) return null;
    var el = document.querySelector(t.sel);
    if (!el) return null;
    var r = el.getBoundingClientRect();
    var place = t.place;
    if (!r.width && !r.height && key === "board") {
      el = $(".cloud-board");
      if (el) r = el.getBoundingClientRect();
      place = "corner";
    }
    if (!r.width && !r.height) return null;
    var s = size;
    var lx, ly;
    switch (place) {
      case "bed": lx = r.right - s * 0.75; ly = r.bottom - 12; break;
      case "corner": lx = r.right - s * 0.5; ly = r.bottom + s + 8; break;
      case "below":  lx = r.left + r.width * 0.75; ly = r.bottom + s + 8; break;
      case "right":  lx = r.right + s * 0.6; ly = r.bottom; break;
      case "safe": {
        var isMobile = window.innerWidth <= 700;
        var ox = isMobile ? 92 : 24;
        var oy = isMobile ? 96 : 20; // 手机避开底部操作栏+FAB
        return { x: window.innerWidth - ox - s / 2, y: window.innerHeight - oy };
      }
      default:       lx = r.right; ly = r.bottom;
    }
    lx = Math.max(s / 2 + 8, Math.min(window.innerWidth - s / 2 - 8, lx));
    ly = Math.min(window.innerHeight - 12, Math.max(s + 8, ly));
    return { x: lx, y: ly };
  }

  function goTo(key) {
    var landing = landingFor(key);
    if (!landing) return;
    var h = homePos();
    var tx = landing.x, ty = landing.y;
    // 取消进行中的奔跑
    cancelAnimationFrame(runRAF);
    clearInterval(frameTimer);
    var dist = Math.abs(tx - x);
    var flipDir = runDir(tx);

    if (REDUCED || dist < 80) {
      place(tx, ty, flipDir);
      arrive();
      return;
    }

    running = true;
    var startX = x, startY = y;
    var dur = Math.min(1700, Math.max(800, dist / window.innerWidth * 2000));
    setMode("run");
    place(startX, startY, flipDir);
    vibrate(10);

    var frame = 0;
    frameTimer = setInterval(function () {
      frame ^= 1;
      img.src = SPR + (frame ? DAILY.runTuck : DAILY.runExtend);
    }, 190);

    var t0 = performance.now();
    var groundY = h.y;
    function runStep(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      var cx = startX + (tx - startX) * e;
      var cy = startY + (groundY - startY) * e;
      place(cx, cy, flipDir);
      if (p < 1) { runRAF = requestAnimationFrame(runStep); }
      else {
        clearInterval(frameTimer);
        hopTo(tx, ty, flipDir);
      }
    }
    runRAF = requestAnimationFrame(runStep);
  }

  function hopTo(hx, hy, flipDir) {
    var groundY = homePos().y;
    var startY = groundY;
    setMode("jump");
    img.src = SPR + DAILY.jump;
    var rise = Math.abs(hy - startY);
    var dur = Math.min(320, 160 + rise * 0.6);
    var t0 = performance.now();
    function hopStep(now) {
      var p = Math.min(1, (now - t0) / dur);
      var cy = startY + (hy - startY) * p - Math.sin(p * Math.PI) * Math.min(18, rise * 0.25);
      place(hx, cy, flipDir);
      if (p < 1) { runRAF = requestAnimationFrame(hopStep); }
      else { arrive(); }
    }
    runRAF = requestAnimationFrame(hopStep);
  }

  function arrive() {
    running = false;
    setMode("sit");
    setSprite("sit");
    vibrate([15, 40, 15]);
    img.src = SPR + DAILY.pawNote;
    setTimeout(function () {
      if (!running && mode !== "sleep" && !dragging) setSprite("sit");
    }, 520);
    showBubble(pick(["到啦", "在这儿", "守着呢"]), { ttl: 1500 });
    resetIdle();
  }

  /* ---------- 摸猫：随机动作 ---------- */
  var TAP_ACTIONS = [
    { sprite: "jump",    cls: "",   line: "喵！吓我一跳",            vib: [20, 30, 20] },
    { sprite: "sit",     cls: "spin", line: "转个圈，守墙也要活动筋骨", vib: 25 },
    { sprite: "sit",     cls: "shake", line: "别摸了，守墙呢",        vib: [15, 20, 15] },
    { sprite: "pawNote", cls: "",   line: "这张便签我按住了，谁也别想揭", vib: [20, 30, 20, 30, 20] },
    { sprite: "sleep",   cls: "",   line: "就眯五分钟……",            vib: 15 },
    { sprite: "jump",    cls: "",   line: "贴个词吧，我帮你想",        vib: [20, 20] }
  ];

  function tapCat() {
    var i;
    do { i = rnd(TAP_ACTIONS.length); } while (i === lastTapAction && TAP_ACTIONS.length > 1);
    lastTapAction = i;
    var a = TAP_ACTIONS[i];
    setMode("sit");
    img.src = SPR + DAILY[a.sprite];
    cat.classList.remove("spin", "shake");
    if (a.cls === "spin") {
      cat.classList.add("spin");
      setTimeout(function () { cat.classList.remove("spin"); }, 900);
    } else if (a.cls === "shake") {
      cat.classList.add("shake");
      setTimeout(function () { cat.classList.remove("shake"); }, 600);
    }
    vibrate(a.vib);
    showBubble(a.line, { ttl: 2200 });
    var revertMs = a.sprite === "sleep" ? 2200 : (a.sprite === "sit" ? 900 : 700);
    setTimeout(function () {
      if (!running && !dragging && mode !== "sleep") {
        cat.classList.remove("spin", "shake");
        setSprite("sit");
      }
    }, revertMs);
    resetIdle();
  }

  /* ---------- 拖动 ---------- */
  function startDrag(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
    dragging = true;
    dragData = { startX: e.clientX, startY: e.clientY, baseX: x, baseY: y, moved: false };
    cat.setPointerCapture && cat.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  function moveDrag(e) {
    if (!dragging || !dragData) return;
    var dx = e.clientX - dragData.startX;
    var dy = e.clientY - dragData.startY;
    if (!dragData.moved && (Math.abs(dx) >= 8 || Math.abs(dy) >= 8)) {
      dragData.moved = true;
      cat.classList.add("dragging");
      setMode("jump");
      img.src = SPR + DAILY.jump;
      vibrate(10);
      showBubble("放我下来——", { closeable: false });
    }
    if (dragData.moved) place(dragData.baseX + dx, dragData.baseY + dy, dir);
  }

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    dragData = null;
    cat.classList.remove("dragging");
    hideBubble();
    var groundY = Math.min(window.innerHeight - 12, homePos().y);
    var startY = y;
    var t0 = performance.now();
    var dur = 450;
    setMode("jump");
    img.src = SPR + DAILY.jump;
    function fall(now) {
      var p = Math.min(1, (now - t0) / dur);
      var cy = startY + (groundY - startY) * p * p; // 加速下落
      place(x, cy, dir);
      if (p < 1) { runRAF = requestAnimationFrame(fall); }
      else {
        setMode("sit");
        setSprite("sit");
        vibrate([15, 40, 15]);
        showBubble("就蹲这儿了", { ttl: 1500 });
        resetIdle();
      }
    }
    runRAF = requestAnimationFrame(fall);
  }

  /* ---------- 新用户欢迎 ---------- */
  function seasonGreeting() {
    if (SKIN !== "christmas") return "欢迎来到词云，我是守墙的小忆。";
    var ny = new Date("2027-01-02T00:00:00+08:00");
    return (new Date() >= ny)
      ? "新年快乐，欢迎来到词云，我是守墙的小忆。"
      : "圣诞快乐，欢迎来到词云，我是守墙的小忆。";
  }

  function playWelcome() {
    if (localStorage.getItem(WELCOME_KEY)) { playSeasonGreeting(); return; }
    welcomeShown = true;
    localStorage.setItem(WELCOME_KEY, "1");
    var landing = landingFor("board");
    if (!landing) { resetIdle(); return; }
    // 从窝里小跳出来，跑到词云板下方中央偏右
    var target = {
      x: Math.min(landing.x, window.innerWidth - size - 20),
      y: Math.min(landing.y, window.innerHeight - 12)
    };
    var h = homePos();
    place(h.x, h.y, 1);
    setMode("jump");
    img.src = SPR + DAILY.jump;
    vibrate(15);

    var lines = [
      { t: seasonGreeting(), actions: null },
      { t: "墙上每个词，都是一段校园记忆。点一个看看。", actions: null },
      { t: "想起你的那段了？点「贴一个词」，我帮你想词。", actions: [
        { label: "贴一个词", primary: true, onClick: function () { document.getElementById("publishBtn").click(); } },
        { label: "先逛逛", onClick: function () { goHome(); } }
      ] }
    ];

    function showWelcome(i) {
      if (i >= lines.length) { hideBubble(); goHome(); return; }
      var L = lines[i];
      showBubble(L.t, { closeable: true, actions: L.actions });
      var t = setTimeout(function () { showWelcome(i + 1); }, 2800);
      bubbleClose.onclick = function () { clearTimeout(t); hideBubble(); goHome(); };
    }

    // 跑到位后开演
    goTo("board");
    setTimeout(function () { showWelcome(0); }, 700);
  }

  // 老用户圣诞/新年问候（时间窗内首次打开，只说一次，4 秒后回窝）
  function playSeasonGreeting() {
    if (SKIN !== "christmas") return;
    if (localStorage.getItem(SEASON_KEY)) return;
    localStorage.setItem(SEASON_KEY, "1");
    var ny = new Date("2027-01-02T00:00:00+08:00");
    var greeting = (new Date() >= ny)
      ? "新年快乐！今年的冬天有什么想贴上墙的？"
      : "圣诞快乐！今年的冬天有什么想贴上墙的？";
    goHome();
    showBubble(greeting, { ttl: 4000 });
  }

  function goHome() {
    var h = homePos();
    goToPos(h.x, h.y);
  }

  function goToPos(tx, ty) {
    cancelAnimationFrame(runRAF);
    clearInterval(frameTimer);
    var flipDir = runDir(tx);
    var dist = Math.abs(tx - x);
    if (REDUCED || dist < 80) { place(tx, ty, flipDir); setMode("sit"); setSprite("sit"); return; }
    running = true;
    var startX = x, startY = y;
    var dur = Math.min(1700, Math.max(800, dist / window.innerWidth * 2000));
    setMode("run");
    place(startX, startY, flipDir);
    var frame = 0;
    frameTimer = setInterval(function () {
      frame ^= 1; img.src = SPR + (frame ? DAILY.runTuck : DAILY.runExtend);
    }, 190);
    var t0 = performance.now();
    var groundY = homePos().y;
    function step(now) {
      var p = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      place(startX + (tx - startX) * e, startY + (groundY - startY) * e, flipDir);
      if (p < 1) { runRAF = requestAnimationFrame(step); }
      else {
        clearInterval(frameTimer);
        running = false;
        setMode("sit"); setSprite("sit");
        resetIdle();
      }
    }
    runRAF = requestAnimationFrame(step);
  }

  /* ---------- 入口委托 ---------- */
  function onDocClick(e) {
    var el = e.target.closest ? e.target.closest("[data-cat-target]") : null;
    if (!el) return;
    var key = el.getAttribute("data-cat-target");
    // 视图切换后再解析落点
    requestAnimationFrame(function () { goTo(key); });
  }

  function init() {
    root = document.getElementById("xiaoyi");
    if (!root) return;
    cat = document.getElementById("xiaoyiCat");
    flip = document.getElementById("xiaoyiFlip");
    img = document.getElementById("xiaoyiImg");
    bubble = document.getElementById("xiaoyiBubble");
    bubbleText = document.getElementById("xiaoyiBubbleText");
    bubbleActions = document.getElementById("xiaoyiBubbleActions");
    bubbleClose = document.getElementById("xiaoyiBubbleClose");

    // 预加载全部精灵图（含圣诞版）
    Object.keys(SPRITES).forEach(function (skin) {
      Object.keys(SPRITES[skin]).forEach(function (k) {
        var im = new Image();
        im.src = SPR + SPRITES[skin][k];
      });
    });

    setSize();
    var h = homePos();
    place(h.x, h.y, 1);
    setSprite("sit");
    setMode("sit");

    bubbleClose.addEventListener("click", hideBubble);

    // 摸猫（点击 vs 拖动：位移<8px）
    cat.addEventListener("pointerdown", startDrag);
    cat.addEventListener("pointermove", moveDrag);
    cat.addEventListener("pointerup", function (e) {
      if (!dragData) return;
      var isTap = !dragData.moved &&
        Math.abs(e.clientX - dragData.startX) < 8 &&
        Math.abs(e.clientY - dragData.startY) < 8;
      if (isTap) {
        dragging = false;
        dragData = null;
        cat.classList.remove("dragging");
        hideBubble();
        tapCat();
      } else {
        endDrag(e);
      }
    });
    cat.addEventListener("pointercancel", endDrag);

    document.addEventListener("click", onDocClick);
    window.addEventListener("resize", function () {
      setSize();
      var hh = homePos();
      if (!running && !dragging) { place(Math.min(x, hh.x), Math.min(y, hh.y), dir); }
    });

    resetIdle();
    setTimeout(playWelcome, 600);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // 对外接口（供发布成功等场景触发）
  window.Xiaoyi = {
    goTo: goTo,
    goHome: goHome,
    settleTo: function (view) {
      var VIEW_TARGET = { cloud: "board", feed: "feed", publish: "publish", profile: "profile", detail: "detail" };
      var key = VIEW_TARGET[view];
      if (key) goTo(key);
    },
    celebrate: function () {
      setMode("sit");
      img.src = SPR + DAILY.pawNote;
      vibrate(30);
      showBubble("贴好啦", { ttl: 1500 });
      setTimeout(function () { if (!running && mode !== "sleep") setSprite("sit"); }, 900);
      resetIdle();
    }
  };
})();
