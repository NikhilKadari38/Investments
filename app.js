// ─── NK Trade Tracker — Main App ─────────────────────────────────────────────

import { db, needsSetup, TRADES_COLLECTION, AUTH_COLLECTION } from "./firebase-config.js";
import {
  collection, addDoc, getDocs, doc, updateDoc, deleteDoc,
  query, orderBy, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { fetchLivePrice } from "./prices.js";
import { initResearch } from "./research.js";
import { initIntraday } from "./intraday.js";
import { initParttime } from "./parttime.js";
import { initNetworth } from "./networth.js";

// ─── State ────────────────────────────────────────────────────────────────────
let trades          = [];
let currentFilter   = "all";
let _tradeSort      = "newest"; // "newest" | "oldest"
let activeSellId    = null;
let priceInterval   = null;
let currentFund     = localStorage.getItem("portfolioFund")  || "zerodha";
let intradayFund    = localStorage.getItem("intradayFund")   || "groww";

const FUND_CONFIG = {
  zerodha: { name: "Zerodha", deposited: 0, color: "#F97316" },
  groww:   { name: "Groww",   deposited: 0, color: "#5367FF" },
  dhan:    { name: "Dhan",    deposited: 0, color: "#10B981" },
};

// ─── DOM Helper ───────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);

// ─── Theme ───────────────────────────────────────────────────────────────────
const savedTheme = localStorage.getItem("nktt_theme") || "dark";
document.documentElement.setAttribute("data-theme", savedTheme);
document.addEventListener("DOMContentLoaded", () => {
  const btn = $("themeToggle");
  if (btn) btn.textContent = savedTheme === "dark" ? "🌙" : "☀️";
});

document.addEventListener("click", (e) => {
  if (e.target.id !== "themeToggle") return;
  const html    = document.documentElement;
  const current = html.getAttribute("data-theme");
  const next    = current === "dark" ? "light" : "dark";
  html.setAttribute("data-theme", next);
  localStorage.setItem("nktt_theme", next);
  e.target.textContent = next === "dark" ? "🌙" : "☀️";
  const savedAcc = localStorage.getItem("st_accentColor");
  if (savedAcc && typeof _applyAccentColor !== "undefined") _applyAccentColor(savedAcc);
});

// ─── Auth ─────────────────────────────────────────────────────────────────────
async function _handleLogin() {
  const pw  = $("loginPassword").value.trim();
  const btn = $("loginBtn");
  const err = $("loginError");
  if (!pw) { err.textContent = "Please enter your password."; return; }

  btn.textContent = "Checking...";
  btn.disabled    = true;
  err.textContent = "";

  try {
    const snap = await getDocs(collection(db, AUTH_COLLECTION));
    let ok = false;
    snap.forEach((d) => {
      const data = d.data();
      if (data.password === pw) ok = true;
    });
    if (ok) {
      sessionStorage.setItem("nktt_ok", "1");
      _showApp();
    } else {
      err.textContent  = "Incorrect password.";
      btn.textContent  = "Access";
      btn.disabled     = false;
    }
  } catch (e) {
    console.error("Login error:", e);
    err.textContent  = "Connection error: " + (e.message || "check Firebase config");
    btn.textContent  = "Access";
    btn.disabled     = false;
  }
}

async function _showApp() {
  $("loginOverlay").classList.add("hidden");
  $("app").classList.remove("hidden");
  _initBgCanvas();
  _initMobile();
  _initRouter();
  await _initApp();
  _applyFund();
  initResearch(trades, currentFund);
  _initAIMonitor();
  _initSettings();
  _applyUrlPage();
}

// ─── SPA Router (hash-based) ─────────────────────────────────────────────────
function _getCurrentPage() {
  const hash = location.hash.replace("#", "").toLowerCase();
  if (hash === "research")  return "research";
  if (hash === "intraday")  return "intraday";
  if (hash === "parttime")  return "parttime";
  if (hash === "networth")  return "networth";
  return "portfolio";
}

function _navigateTo(page) {
  if (page === "research")  { location.hash = "Research";  return; }
  if (page === "intraday")  { location.hash = "Intraday";  return; }
  if (page === "parttime")  { location.hash = "Parttime";  return; }
  if (page === "networth")  { location.hash = "Networth";  return; }
  location.hash = "Swing";
}

function _showPage(page) {
  const portfolio = $("page-portfolio");
  const intraday  = $("page-intraday");
  const research  = $("page-research");
  const parttime  = $("page-parttime");
  const networth  = $("page-networth");
  const fab       = $("fabAdd");
  if (portfolio) portfolio.classList.toggle("hidden", page !== "portfolio");
  if (intraday)  intraday.classList.toggle("hidden",  page !== "intraday");
  if (research)  research.classList.toggle("hidden",  page !== "research");
  if (parttime)  parttime.classList.toggle("hidden",  page !== "parttime");
  if (networth)  networth.classList.toggle("hidden",  page !== "networth");
  // Animate FAB state on mobile
  const fabTaraEl = $("fabTara");
  const isMobNow  = window.innerWidth <= 768;
  const isAddPage = page === "portfolio" || page === "intraday";
  if (isMobNow && fab) {
    if (isAddPage) {
      fab.classList.remove("hidden");
      requestAnimationFrame(() => fab.classList.remove("fab-fading"));
      fabTaraEl?.classList.remove("fab-docked");
    } else {
      fab.classList.add("fab-fading");
      fabTaraEl?.classList.add("fab-docked");
      setTimeout(() => fab.classList.add("hidden"), 280);
    }
  } else if (!isMobNow && fab) {
    fab.classList.toggle("hidden", !isAddPage);
    fab.classList.remove("fab-fading");
    fabTaraEl?.classList.remove("fab-docked");
  }
  document.querySelectorAll(".nav-link").forEach((l) => {
    l.classList.toggle("active", l.dataset.page === page);
  });
  if (page === "intraday") initIntraday(intradayFund);
  if (page === "parttime") initParttime();
  if (page === "networth") initNetworth();
}

function _initRouter() {
  document.querySelectorAll(".nav-link[data-page]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      if (link.dataset.page === "research") {
        const container = document.querySelector(".research-container");
        if (container && container.classList.contains("has-results")) {
          container.classList.remove("has-results");
          const results = $("researchResults");
          const input = $("researchSymbol");
          if (input) input.value = "";
          if (results) {
            results.innerHTML = "";
            if (typeof initResearch === "function") {
              // Re-import won't work, so trigger suggestions manually
              const evt = new Event("research-reset");
              document.dispatchEvent(evt);
            }
          }
        }
      }
      _navigateTo(link.dataset.page);
    });
  });

  // Platform picker
  const platBtn  = $("platformBtn");
  const platMenu = $("platformMenu");
  const platPicker = $("platformPicker");
  if (platBtn && platMenu) {
    platBtn.addEventListener("click", () => {
      platMenu.classList.toggle("hidden");
      platPicker.classList.toggle("open");
      platMenu.querySelectorAll(".platform-item").forEach(i => i.classList.toggle("active", i.dataset.fund === currentFund));
    });
    platMenu.querySelectorAll(".platform-item").forEach(item => {
      item.addEventListener("click", () => {
        currentFund = item.dataset.fund;
        localStorage.setItem("portfolioFund", currentFund);
        platMenu.classList.add("hidden");
        platPicker.classList.remove("open");
        _applyFund();
      });
    });
    document.addEventListener("click", (e) => {
      if (!platPicker.contains(e.target)) { platMenu.classList.add("hidden"); platPicker.classList.remove("open"); }
    });
  }

  window.addEventListener("hashchange", () => _showPage(_getCurrentPage()));
  // If no hash set, honour startup page preference
  if (!location.hash || location.hash === "#" || location.hash === "#Swing") {
    const startPage = localStorage.getItem("st_startupPage") || "portfolio";
    _navigateTo(startPage);
  }
  _showPage(_getCurrentPage());

  // Intraday platform picker — only updates intraday fund, never touches portfolio
  document.addEventListener("nktt-fund-change", (e) => {
    intradayFund = e.detail.fund;
    localStorage.setItem("intradayFund", intradayFund);
    initIntraday(intradayFund);
  });
}


// ─── Swing Capital (Deposit / Withdrawal Log) ────────────────────────────────
const _swingDepKey  = () => "swingDeposits_" + currentFund;

const _getSwingDeps = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(_swingDepKey()) || "[]");
    if (stored.length > 0) return stored;
    // Migrate old single-value capital key
    const oldCap = parseInt(localStorage.getItem("depositedCapital_" + currentFund) || "0");
    if (oldCap > 0) {
      const migrated = [{ id: "init", date: "Initial", amount: oldCap, note: "Initial capital" }];
      localStorage.setItem(_swingDepKey(), JSON.stringify(migrated));
      localStorage.removeItem("depositedCapital_" + currentFund);
      return migrated;
    }
    return [];
  } catch { return []; }
};

const _swingCapital = () => _getSwingDeps().reduce((s, d) => s + d.amount, 0);

// ─── Fund Switcher ───────────────────────────────────────────────────────────
function _applyFund() {
  const config = FUND_CONFIG[currentFund];

  // Sync capital from deposit log
  config.deposited = _swingCapital();

  // Update hero display
  const heroEl   = $("sumDepositedVal");
  const chipsEl  = $("swingCapChips");
  const addBtn   = $("swingAddCapBtn");

  if (heroEl) {
    heroEl.textContent = config.deposited > 0
      ? "₹" + Number(config.deposited).toLocaleString("en-IN")
      : "Tap + to add capital";
    heroEl.onclick = () => _openSwingLogModal();
  }

  if (chipsEl) {
    const deps = _getSwingDeps();
    if (deps.length > 0) {
      const totalDep = deps.filter(d => d.amount > 0).reduce((s, d) => s + d.amount, 0);
      const totalWd  = deps.filter(d => d.amount < 0).reduce((s, d) => s + Math.abs(d.amount), 0);
      let chips = `<span>Dep · ₹${Number(totalDep).toLocaleString("en-IN")}</span>`;
      if (totalWd > 0) chips += ` · <span style="color:#ff6b6b">Wd · ₹${Number(totalWd).toLocaleString("en-IN")}</span>`;
      chipsEl.innerHTML = chips;
    } else {
      chipsEl.innerHTML = "";
    }
  }

  if (addBtn) addBtn.onclick = (e) => { e.stopPropagation(); _openSwingAddModal(); };

  const freeLabel = document.querySelector(".sum-free-sub");
  if (freeLabel) freeLabel.textContent = "In " + config.name + " funds";

  // Sync picker display
  const pName = $("platformName");
  if (pName) pName.textContent = config.name;

  _renderTable();
  _updateSummary();
  _renderCurrentGraph();

  // Re-init research with new fund context
  initResearch(trades, currentFund);
  const resResults = $("researchResults");
  const resContainer = document.querySelector(".research-container");
  if (resContainer && resContainer.classList.contains("has-results")) {
    resContainer.classList.remove("has-results");
    if (resResults) resResults.innerHTML = "";
    document.dispatchEvent(new Event("research-reset"));
  }
}

// ─── Swing Capital Modals ─────────────────────────────────────────────────────
let _swingEntryType = "deposit";

function _openSwingAddModal() {
  const modal = $("swingCapModal");
  if (!modal) return;
  _swingEntryType = "deposit";
  modal.querySelectorAll(".cap-type-btn").forEach(b => b.classList.toggle("active", b.dataset.type === "deposit"));
  $("swingCapModalTitle").textContent = "Add Deposit";
  $("swingCapAmountInput").value = "";
  $("swingCapDateInput").value   = _todayDMY();
  $("swingCapNoteInput").value   = "";
  modal.classList.remove("hidden");
  $("swingCapAmountInput").focus();
}

function _closeSwingAddModal() {
  $("swingCapModal")?.classList.add("hidden");
}

function _confirmSwingEntry() {
  const amt  = parseFloat($("swingCapAmountInput")?.value);
  const note = $("swingCapNoteInput")?.value.trim() || "";
  const dateRaw = $("swingCapDateInput")?.value.trim();
  if (!amt || amt <= 0) { _toast("Enter a valid amount.", "error"); return; }
  const finalAmt = _swingEntryType === "withdrawal" ? -amt : amt;
  const dateLabel = dateRaw || _todayDMY();
  const deps = _getSwingDeps();
  deps.push({ id: Date.now().toString(), date: dateLabel, amount: finalAmt, note });
  localStorage.setItem(_swingDepKey(), JSON.stringify(deps));
  _closeSwingAddModal();
  _applyFund();
  _toast((_swingEntryType === "deposit" ? "Deposit" : "Withdrawal") + " saved.", "success");
}

function _openSwingLogModal() {
  const modal = $("swingCapLogModal");
  const body  = $("swingCapLogBody");
  if (!modal || !body) return;
  const deps  = _getSwingDeps();
  if (!deps.length) {
    body.innerHTML = `<p class="wl-empty" style="padding:16px">No entries yet.</p>`;
  } else {
    const net = deps.reduce((s, d) => s + d.amount, 0);
    body.innerHTML = deps.map(d => {
      const isWd  = d.amount < 0;
      const label = isWd ? "Withdrawal" : "Deposit";
      const color = isWd ? "#EF4444" : "var(--profit)";
      const sign  = isWd ? "−" : "+";
      return `
      <div class="wl-item">
        <div class="wl-item-left">
          <span class="wl-item-date">${d.date}</span>
          <span class="wl-item-note">${d.note || label}</span>
        </div>
        <div class="wl-item-right">
          <span class="wl-item-amt" style="color:${color}">${sign}₹${Number(Math.abs(d.amount)).toLocaleString("en-IN")}</span>
          ${d.id !== "init" ? `<button class="wl-item-del" data-id="${d.id}">✕</button>` : ""}
        </div>
      </div>`;
    }).join("") +
    `<div class="wl-total-row" style="display:flex;justify-content:space-between;padding:12px 16px;border-top:1px solid var(--card-border);font-weight:600">
      <span>Net Capital</span>
      <span>₹${Number(net).toLocaleString("en-IN")}</span>
    </div>`;

    body.querySelectorAll(".wl-item-del").forEach(btn =>
      btn.addEventListener("click", () => {
        const updated = _getSwingDeps().filter(d => d.id !== btn.dataset.id);
        localStorage.setItem(_swingDepKey(), JSON.stringify(updated));
        _openSwingLogModal();
        _applyFund();
      })
    );
  }
  modal.classList.remove("hidden");
}

function _closeSwingLogModal() {
  $("swingCapLogModal")?.classList.add("hidden");
}

function _tradesForFund() {
  return trades.filter((t) => (t.fund || "zerodha") === currentFund);
}

// ─── Animated Background Canvas ──────────────────────────────────────────────
function _initBgCanvas() {
  const canvas = document.getElementById('bgCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', () => { resize(); });

  function isDark() {
    return document.documentElement.getAttribute('data-theme') !== 'light';
  }

  // shared: slow floating dots
  let dots = [];
  function initDots() {
    dots = Array.from({ length: 55 }, () => ({
      x:     Math.random() * canvas.width,
      y:     Math.random() * canvas.height,
      r:     1.5 + Math.random() * 3,
      vx:    (Math.random() - 0.5) * 0.35,
      vy:    (Math.random() - 0.5) * 0.35,
      phase: Math.random() * Math.PI * 2,
    }));
  }
  initDots();
  window.addEventListener('resize', initDots);

  let t = 0;

  function draw() {
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    t += 0.012;

    const dark = isDark();
    const dotColor  = dark ? '249,115,22' : '234,107,0';
    const lineColor = dark ? '249,115,22' : '234,107,0';

    // update + draw dots
    dots.forEach((d, i) => {
      d.x += d.vx; d.y += d.vy; d.phase += 0.018;
      if (d.x < 0) d.x = W; if (d.x > W) d.x = 0;
      if (d.y < 0) d.y = H; if (d.y > H) d.y = 0;

      const alpha = dark
        ? 0.15 + Math.sin(d.phase) * 0.10
        : 0.20 + Math.sin(d.phase) * 0.12;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(' + dotColor + ',' + alpha + ')';
      ctx.fill();
    });

    // draw connecting lines between nearby dots
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const dx = dots[i].x - dots[j].x;
        const dy = dots[i].y - dots[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          const alpha = dark
            ? (1 - dist / 120) * 0.12
            : (1 - dist / 120) * 0.14;
          ctx.beginPath();
          ctx.moveTo(dots[i].x, dots[i].y);
          ctx.lineTo(dots[j].x, dots[j].y);
          ctx.strokeStyle = 'rgba(' + lineColor + ',' + alpha + ')';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }
    }

    requestAnimationFrame(draw);
  }

  draw();
}

// ─── Mobile Init ─────────────────────────────────────────────────────────────
function _initLeftDrawer() {
  const drawer   = $("leftDrawer");
  const backdrop = $("leftDrawerBackdrop");
  if (!drawer) return;

  // Track where the current summary came from so we can put it back
  let _srParent = null, _srNext = null;

  const moveSummaryIn = () => {
    const pageMain = document.getElementById("page-" + _getCurrentPage());
    if (!pageMain) return;
    const sr   = pageMain.querySelector(".section-right");
    const body = $("leftDrawerBody");
    if (!sr || !body || body.contains(sr)) return;
    _srParent = sr.parentNode;
    _srNext   = sr.nextSibling;
    body.innerHTML = "";
    body.appendChild(sr);
  };

  const moveSummaryOut = () => {
    const body = $("leftDrawerBody");
    if (!body || !_srParent) return;
    const sr = body.querySelector(".section-right");
    if (sr) _srParent.insertBefore(sr, _srNext || null);
    _srParent = null; _srNext = null;
  };

  const openDrawer = () => {
    moveSummaryIn();
    drawer.classList.add("open");
    backdrop.classList.remove("hidden");
    requestAnimationFrame(() => backdrop.classList.add("open"));
    document.body.style.overflow = "hidden";
  };
  const closeDrawer = () => {
    drawer.classList.remove("open");
    backdrop.classList.remove("open");
    setTimeout(() => { backdrop.classList.add("hidden"); moveSummaryOut(); }, 260);
    document.body.style.overflow = "";
  };

  $("mobHamburger")?.addEventListener("click", () => {
    drawer.classList.contains("open") ? closeDrawer() : openDrawer();
  });
  backdrop.addEventListener("click", closeDrawer);

  // Close drawer on any bottom-nav link tap (page switch)
  document.querySelectorAll(".mob-nav-link").forEach(a => a.addEventListener("click", () => {
    if (drawer.classList.contains("open")) closeDrawer();
  }));

  // Wire drawer Settings + Logout buttons
  $("ldSettingsBtn")?.addEventListener("click", () => { closeDrawer(); setTimeout(_openSettings, 280); });
  $("ldLogoutBtn")?.addEventListener("click",   () => { closeDrawer(); setTimeout(() => $("logoutBtn")?.click(), 280); });
}

function _initMobile() {
  const fab     = $("fabAdd");
  const fabTara = $("fabTara");
  if (!fab) return;

  function checkMobile() {
    const isMob    = window.innerWidth <= 768;
    const page     = _getCurrentPage();
    const isAddPg  = page === "portfolio" || page === "intraday";
    fab.classList.toggle("hidden", !isMob || !isAddPg);
    fab.classList.remove("fab-fading");
    if (fabTara) {
      fabTara.classList.toggle("hidden", !isMob);
      fabTara.classList.toggle("fab-docked", isMob && !isAddPg);
    }
  }
  checkMobile();
  window.addEventListener("resize", checkMobile);

  fab.addEventListener("click", () => {
    const page = _getCurrentPage();
    if (page === "intraday") {
      $("intradayAddBtn")?.click();
    } else {
      $("addTradeModal").classList.remove("hidden");
      $("inputBuyDate").value = _todayDMY();
      $("inputSymbol").focus();
    }
  });

  // Tara FAB — trigger existing AI toggle
  fabTara?.addEventListener("click", () => $("aiToggle")?.click());

  _initLeftDrawer();
}

// ─── Init ─────────────────────────────────────────────────────────────────────
async function _initApp() {
  _fetchNSEHolidays(); // non-blocking — merges live holidays into NSE_HOLIDAYS set
  _updateMarketStatus();
  setInterval(_updateMarketStatus, 60000);
  await _loadTrades();
  _renderTable();
  _updateSummary();
  _startPriceRefresh();
  try { _initTicker(); }      catch(e) { console.error("Ticker init error:", e); }
  try { _initGraphToggle(); } catch(e) { console.error("Graph init error:", e); }
  // Position filter thumb on the initially active tab
  requestAnimationFrame(() => {
    const active = document.querySelector(".filter-tab.active");
    if (active) _moveFilterThumb(active);
  });
}

// ─── Load Trades ──────────────────────────────────────────────────────────────
async function _loadTrades() {
  try {
    const q    = query(collection(db, TRADES_COLLECTION), orderBy("createdAt", "asc"));
    const snap = await getDocs(q);
    trades     = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.error("Load error:", e);
    trades = [];
  }
}

// ─── Filter Tabs ──────────────────────────────────────────────────────────────
document.querySelectorAll(".filter-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".filter-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    currentFilter = tab.dataset.filter;
    _moveFilterThumb(tab);
    _renderTable();
  });
});

document.addEventListener("click", (e) => {
  if (e.target.id === "sortToggleBtn") {
    _tradeSort = _tradeSort === "newest" ? "oldest" : "newest";
    _renderTable();
  }
});

function _moveFilterThumb(activeTab) {
  const thumb     = document.querySelector(".filter-thumb");
  const container = document.querySelector(".filter-tabs");
  if (!thumb || !container) return;
  const cRect = container.getBoundingClientRect();
  const tRect = activeTab.getBoundingClientRect();
  thumb.style.width     = tRect.width + "px";
  thumb.style.transform = "translateX(" + (tRect.left - cRect.left) + "px)";
}

// ─── Render Table ─────────────────────────────────────────────────────────────
function _renderTable() {
  const fundTrades = _tradesForFund();
  const filtered = fundTrades.filter((t) => {
    if (currentFilter === "open")   return t.status === "open";
    if (currentFilter === "closed") return t.status === "closed";
    return true;
  });

  const tbody = $("tradeTableBody");
  tbody.innerHTML = "";
  $("emptyState").style.display = filtered.length === 0 ? "flex" : "none";

  // Update sort button icon
  const sortBtn = $("sortToggleBtn");
  if (sortBtn) sortBtn.textContent = _tradeSort === "newest" ? "▼" : "▲";

  if (filtered.length === 0) return;

  // Assign serial numbers in original order
  const serialMap = {};
  filtered.forEach((t, i) => { serialMap[t.id] = i + 1; });

  // Reverse display order if toggled
  if (_tradeSort === "oldest") filtered.reverse();

  filtered.forEach((trade, i) => {
    const tr       = document.createElement("tr");
    tr.dataset.id  = trade.id;
    const isClosed = trade.status === "closed";
    if (isClosed) {
      const pl = trade.returns ?? 0;
      tr.classList.add(pl >= 0 ? "row-closed-profit" : "row-closed-loss");
    } else if (trade.livePrice) {
      tr.classList.add(trade.livePrice >= trade.buyPrice ? "row-open-up" : "row-open-down");
    }

    // Unrealized P/L for open trades
    let unrealPl  = null;
    let unrealPct = null;
    let currVal   = null;
    if (!isClosed && trade.livePrice) {
      currVal   = trade.livePrice * trade.shares;
      unrealPl  = currVal - trade.investedAmount;
      unrealPct = (unrealPl / trade.investedAmount) * 100;
    }

    const plVal   = isClosed ? trade.returns    : unrealPl;
    const plPct   = isClosed ? trade.plPercent  : unrealPct;
    const plClass = plVal > 0 ? "profit" : plVal < 0 ? "loss" : "";

    // Loss alert highlight
    const lossThreshold = parseFloat(localStorage.getItem("st_lossAlert") || "0");
    if (!isClosed && lossThreshold > 0 && plPct !== null && plPct < -lossThreshold) {
      tr.classList.add("row-loss-alert");
    }

    const liveCell = trade.livePrice
      ? '<span class="live-val">' + _fmt(trade.livePrice) + '</span>'
      : '<span class="dash-val">–</span>';

    const dayPct     = trade.dayChangePct;
    const dayClass   = dayPct > 0 ? "profit" : dayPct < 0 ? "loss" : "";
    const dayCell    = (trade.status === "open" && dayPct !== null && dayPct !== undefined)
      ? '<span class="' + dayClass + '">' + (dayPct >= 0 ? "+" : "") + dayPct + "%</span>"
      : '<span class="dash-val">–</span>';

    const sellCell = isClosed
      ? '<span class="td-mono">' + _fmt(trade.sellPrice) + '</span>'
      : '<button class="btn-sell-row" data-id="' + trade.id + '">Sell</button>';

    const currValCell = currVal !== null
      ? '<span class="td-mono ' + (unrealPl >= 0 ? "profit" : "loss") + '">' + _fmt(currVal) + '</span>'
      : '<span class="dash-val">–</span>';

    tr.innerHTML =
      '<td class="td-num">'    + serialMap[trade.id] + '</td>' +
      '<td class="td-symbol">' +
        '<span class="sym-left">' +
          '<span class="sym-badge">' + trade.symbol + '</span>' +
          (trade.exchange ? '<span class="exch-tag">' + trade.exchange + '</span>' : '') +
        '</span>' +
        (trade.mtf ? '<span class="mtf-badge">MTF ' + trade.leverage + 'x</span>' : '') +
      '</td>' +
      '<td class="td-mono">'   + trade.shares + '</td>' +
      '<td class="td-mono">'   + _fmt(trade.buyPrice) + '</td>' +
      '<td class="td-date">'   + _fmtDate(trade.buyDate) + '</td>' +
      '<td class="td-mono">'   + _fmt(trade.investedAmount) + '</td>' +
      '<td class="td-live">'   + liveCell + '</td>' +
      '<td class="td-mono">'   + dayCell + '</td>' +
      '<td>'                   + currValCell + '</td>' +
      '<td class="td-sell">'   + sellCell + '</td>' +
      '<td class="td-date">'   + (trade.sellDate ? _fmtDate(trade.sellDate) : '<span class="dash-val">–</span>') + '</td>' +
      '<td class="td-mono '    + plClass + '">' + (plVal !== null ? _fmt(plVal) : '<span class="dash-val">–</span>') + '</td>' +
      '<td class="td-mono '    + plClass + '">' + (plPct !== null ? _fmtPct(plPct) : '<span class="dash-val">–</span>') + '</td>' +
      '<td><span class="status-badge ' + trade.status + '">' + (trade.status === "open" ? "Open" : "Closed") + '</span></td>' +
      '<td>' + _daysHeldCell(trade) + '</td>';

    tbody.appendChild(tr);
  });

  tbody.querySelectorAll(".btn-sell-row").forEach((btn) =>
    btn.addEventListener("click", () => _openSellModal(btn.dataset.id))
  );
  tbody.querySelectorAll(".btn-del").forEach((btn) =>
    btn.addEventListener("click", () => _confirmDelete(btn.dataset.id))
  );

  // ── Totals footer ──────────────────────────────────────────────────────────
  const table = $("tradeTable");
  const oldFoot = table.querySelector("tfoot");
  if (oldFoot) oldFoot.remove();

  if (filtered.length > 1 && currentFilter !== "all") {
    const totalInvested = filtered.reduce((s, t) => s + t.investedAmount, 0);
    let returnsVal = 0, plPct = 0, currValCell = "";

    if (currentFilter === "open") {
      const currVal = filtered.reduce((s, t) =>
        s + (t.livePrice ? t.livePrice * t.shares : t.investedAmount), 0);
      returnsVal = currVal - totalInvested;
      plPct      = totalInvested > 0 ? (returnsVal / totalInvested) * 100 : 0;
      const cls  = returnsVal >= 0 ? "profit" : "loss";
      currValCell = '<td class="td-mono ' + cls + '">' + _fmt(currVal) + '</td>';

    } else { // closed
      returnsVal  = filtered.reduce((s, t) => s + (t.returns ?? 0), 0);
      plPct       = totalInvested > 0 ? (returnsVal / totalInvested) * 100 : 0;
      currValCell = '<td><span class="dash-val">–</span></td>';
    }

    const plClass = returnsVal >= 0 ? "profit" : "loss";
    const dash    = '<td><span class="dash-val">–</span></td>';
    const tfoot   = document.createElement("tfoot");
    tfoot.innerHTML =
      '<tr>' +
        '<td class="totals-label">TOTALS</td>' +
        '<td></td>' +                                                             // Symbol
        '<td></td>' + '<td></td>' + '<td></td>' +                                 // Shares / Buy Price / Buy Date
        '<td class="td-mono">'               + _fmt(totalInvested) + '</td>' +    // Invested
        dash + dash +                                                              // Live Price / Day %
        currValCell +                                                              // Curr. Value
        dash + '<td></td>' +                                                       // Sell Price / Sell Date
        '<td class="td-mono ' + plClass + '">' + _fmt(returnsVal)  + '</td>' +    // Returns
        '<td class="td-mono ' + plClass + '">' + _fmtPct(plPct)    + '</td>' +    // P/L %
        '<td></td><td></td>' +                                                     // Status / Delete
      '</tr>';
    table.appendChild(tfoot);
  }

  _renderCards(filtered);
}

// ─── Mobile Card Render ───────────────────────────────────────────────────────
function _renderCards(filtered) {
  const container = $("tradeCards");
  if (!container) return;
  container.innerHTML = "";

  if (filtered.length === 0) {
    container.innerHTML = '<p style="color:var(--text-3);text-align:center;padding:40px 0;font-size:13px;">No trades yet — tap <strong style="color:var(--accent)">+ Add Trade</strong> below</p>';
    return;
  }

  filtered.forEach((trade) => {
    const isClosed = trade.status === "closed";
    const card     = document.createElement("div");
    card.className = "trade-card";
    card.dataset.id = trade.id;

    // card color class
    if (isClosed) {
      card.classList.add((trade.returns ?? 0) >= 0 ? "card-closed-profit" : "card-closed-loss");
    } else if (trade.livePrice) {
      card.classList.add(trade.livePrice >= trade.buyPrice ? "card-open-up" : "card-open-down");
    }

    // P/L values
    let plVal = null, plPct = null, currVal = null;
    if (isClosed) {
      plVal = trade.returns; plPct = trade.plPercent;
    } else if (trade.livePrice) {
      currVal = trade.livePrice * trade.shares;
      plVal   = currVal - trade.investedAmount;
      plPct   = (plVal / trade.investedAmount) * 100;
    }
    const plClass = plVal > 0 ? "profit" : plVal < 0 ? "loss" : "";

    // Loss alert highlight
    const _lossThresh = parseFloat(localStorage.getItem("st_lossAlert") || "0");
    if (!isClosed && _lossThresh > 0 && plPct !== null && plPct < -_lossThresh) {
      card.classList.add("card-loss-alert");
    }

    const sellBtn = isClosed
      ? ""
      : '<button class="tc-sell-btn" data-id="' + trade.id + '">Sell</button>';

    card.innerHTML =
      '<div class="tc-top">' +
        '<div class="tc-symbol">' +
          '<span class="sym-badge">' + trade.symbol + '</span>' +
          (trade.exchange ? '<span class="exch-tag">' + trade.exchange + '</span>' : '') +
          (trade.mtf ? '<span class="mtf-badge">MTF ' + trade.leverage + 'x</span>' : '') +
          '<span class="status-badge ' + trade.status + '">' + (isClosed ? "Closed" : "Open") + '</span>' +
        '</div>' +
        '<div class="tc-actions">' +
          (isClosed ? '<span class="days-held">' + _daysHeldLabel(trade) + '</span>' : '<button class="btn-del" data-id="' + trade.id + '">✕</button>') +
        '</div>' +
      '</div>' +
      '<div class="tc-grid">' +
        '<div class="tc-field"><span class="tc-label">Shares</span><span class="tc-val">' + trade.shares + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">Buy Price</span><span class="tc-val">' + _fmt(trade.buyPrice) + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">Invested</span><span class="tc-val">' + _fmt(trade.investedAmount) + '</span></div>' +
        (trade.mtf && trade.leverage > 1 ? '<div class="tc-field"><span class="tc-label">Own Capital</span><span class="tc-val" style="color:#7C3AED">' + _fmt(trade.investedAmount / trade.leverage) + '</span></div>' : '') +
        '<div class="tc-field"><span class="tc-label">Live Price</span><span class="tc-val live">' + (trade.livePrice ? _fmt(trade.livePrice) : "–") + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">Day Change</span><span class="tc-val ' + (trade.status === "open" && trade.dayChangePct !== null && trade.dayChangePct !== undefined ? (trade.dayChangePct >= 0 ? "profit" : "loss") : "") + '">' + (trade.status === "open" && trade.dayChangePct !== null && trade.dayChangePct !== undefined ? (trade.dayChangePct >= 0 ? "+" : "") + trade.dayChangePct + "%" : "–") + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">Returns</span><span class="tc-val ' + plClass + '">' + (plVal !== null ? _fmt(plVal) : "–") + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">P/L %</span><span class="tc-val ' + plClass + '">' + (plPct !== null ? _fmtPct(plPct) : "–") + '</span></div>' +
      '</div>' +
      sellBtn;

    card.querySelector(".btn-del")?.addEventListener("click", () => _confirmDelete(trade.id));
    card.querySelector(".tc-sell-btn")?.addEventListener("click", () => _openSellModal(trade.id));
    container.appendChild(card);
  });

  // ── Mobile totals card ────────────────────────────────────────────────────
  if (filtered.length > 1 && currentFilter !== "all") {
    const totalInvested = filtered.reduce((s, t) => s + t.investedAmount, 0);
    let returnsVal = 0, plPct = 0, secondLabel = "Curr. Value", secondVal = "–";

    if (currentFilter === "open") {
      const currVal = filtered.reduce((s, t) =>
        s + (t.livePrice ? t.livePrice * t.shares : t.investedAmount), 0);
      returnsVal  = currVal - totalInvested;
      plPct       = totalInvested > 0 ? (returnsVal / totalInvested) * 100 : 0;
      secondLabel = "Curr. Value";
      secondVal   = _fmt(currVal);

    } else { // closed
      returnsVal  = filtered.reduce((s, t) => s + (t.returns ?? 0), 0);
      plPct       = totalInvested > 0 ? (returnsVal / totalInvested) * 100 : 0;
      secondLabel = "Returns";
      secondVal   = _fmt(returnsVal);
    }

    const plClass = returnsVal >= 0 ? "profit" : "loss";
    const totalsCard = document.createElement("div");
    totalsCard.className = "totals-card";
    totalsCard.innerHTML =
      '<div class="tc-totals-title">Totals</div>' +
      '<div class="tc-totals-grid">' +
        '<div class="tc-field"><span class="tc-label">Invested</span><span class="tc-val">'       + _fmt(totalInvested) + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">' + secondLabel + '</span><span class="tc-val ' + plClass + '">' + secondVal + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">P/L</span><span class="tc-val '             + plClass + '">' + _fmt(returnsVal) + '</span></div>' +
        '<div class="tc-field"><span class="tc-label">P/L %</span><span class="tc-val '           + plClass + '">' + _fmtPct(plPct)    + '</span></div>' +
      '</div>';
    container.appendChild(totalsCard);
  }
}

// ─── Date input auto-slash (DD/MM/YYYY) ──────────────────────────────────────
_autoSlashDate($("inputBuyDate"));
_autoSlashDate($("sellDateInput"));

// ─── Add Trade Modal ──────────────────────────────────────────────────────────
// ─── MTF State ───────────────────────────────────────────────────────────────
function _getMTFLeverage() {
  return parseFloat($("inputLeverage")?.value) || 1;
}

function _updateMTFOwnCap() {
  const s   = parseFloat($("inputShares").value) || 0;
  const p   = parseFloat($("inputBuyPrice").value) || 0;
  const lev = _getMTFLeverage();
  const full = s * p;
  $("mtfOwnCapDisplay").value = (full > 0 && $("inputMTF").checked && lev > 1)
    ? _fmt(full / lev) : "";
}

// ─── Swing Capital Modal Bindings ────────────────────────────────────────────
$("swingCapModal")?.querySelectorAll(".cap-type-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    $("swingCapModal").querySelectorAll(".cap-type-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    _swingEntryType = btn.dataset.type;
    $("swingCapModalTitle").textContent = _swingEntryType === "deposit" ? "Add Deposit" : "Add Withdrawal";
  });
});
$("swingCapCloseBtn")?.addEventListener("click",  _closeSwingAddModal);
$("swingCapCancelBtn")?.addEventListener("click", _closeSwingAddModal);
$("swingCapConfirmBtn")?.addEventListener("click", _confirmSwingEntry);
$("swingCapModal")?.addEventListener("click", (e) => { if (e.target === $("swingCapModal")) _closeSwingAddModal(); });
_autoSlashDate($("swingCapDateInput"));

$("swingCapLogCloseBtn")?.addEventListener("click", _closeSwingLogModal);
$("swingCapLogDoneBtn")?.addEventListener("click",  _closeSwingLogModal);
$("swingCapLogModal")?.addEventListener("click", (e) => { if (e.target === $("swingCapLogModal")) _closeSwingLogModal(); });

$("addTradeBtn").addEventListener("click", () => {
  $("addTradeModal").classList.remove("hidden");
  $("inputBuyDate").value = _todayDMY();
  $("inputSymbol").focus();
});

function _closeAddModal() {
  $("addTradeModal").classList.add("hidden");
  ["inputSymbol","inputShares","inputBuyPrice","inputInvested","mtfOwnCapDisplay","inputLeverage"].forEach((id) => { $(id).value = ""; });
  $("inputExchange").value = "auto";
  $("inputBuyDate").value  = _todayDMY();
  $("inputMTF").checked    = false;
  $("mtfFields").classList.add("hidden");
}

$("closeAddModal").addEventListener("click",  _closeAddModal);
$("cancelAddTrade").addEventListener("click", _closeAddModal);
$("addTradeModal").addEventListener("click",  (e) => { if (e.target === $("addTradeModal")) _closeAddModal(); });

["inputShares", "inputBuyPrice"].forEach((id) => {
  $(id).addEventListener("input", () => {
    const s = parseFloat($("inputShares").value) || 0;
    const p = parseFloat($("inputBuyPrice").value) || 0;
    $("inputInvested").value = (s > 0 && p > 0) ? _fmt(s * p) : "";
    _updateMTFOwnCap();
  });
});

// MTF toggle
$("inputMTF").addEventListener("change", () => {
  const on = $("inputMTF").checked;
  $("mtfFields").classList.toggle("hidden", !on);
  _updateMTFOwnCap();
});

// MTF leverage input
$("inputLeverage")?.addEventListener("input", _updateMTFOwnCap);

$("confirmAddTrade").addEventListener("click", async () => {
  const symbol   = $("inputSymbol").value.trim().toUpperCase();
  const exchSel  = $("inputExchange").value;
  const shares   = parseInt($("inputShares").value);
  const buyPrice = parseFloat($("inputBuyPrice").value);
  const buyDate  = _dmyToYMD($("inputBuyDate").value);

  if (!symbol || !shares || !buyPrice || !buyDate) { _toast("Please fill all fields.", "error"); return; }
  if (shares < 1)                                   { _toast("Shares must be at least 1.", "error"); return; }

  const exchange       = exchSel === "auto" ? null : exchSel;
  const investedAmount = shares * buyPrice;
  const isMTF    = $("inputMTF").checked;
  const leverage = isMTF ? _getMTFLeverage() : null;

  const btn = $("confirmAddTrade");
  btn.textContent = "Adding...";
  btn.disabled    = true;

  try {
    const data = {
      symbol, exchange, shares, buyPrice, buyDate, investedAmount, fund: currentFund,
      mtf: isMTF, leverage,
      sellShares: null, sellPrice: null, sellDate: null,
      sellAmount: null, returns: null, plPercent: null, livePrice: null,
      status: "open", createdAt: serverTimestamp()
    };
    const ref = await addDoc(collection(db, TRADES_COLLECTION), data);
    trades.push({ id: ref.id, ...data, createdAt: new Date() });
    _closeAddModal();
    _renderTable();
    _updateSummary();
    _toast("Trade added!", "success");
    _fetchAndSavePrice(ref.id, symbol, exchange);
  } catch (e) {
    _toast("Error: " + e.message, "error");
  } finally {
    btn.textContent = "Add Trade";
    btn.disabled    = false;
  }
});

// ─── Sell Modal ───────────────────────────────────────────────────────────────
function _openSellModal(tradeId) {
  const trade = trades.find((t) => t.id === tradeId);
  if (!trade) return;
  activeSellId = tradeId;

  $("sellInfo").innerHTML =
    '<div class="sell-chip"><span class="sym-badge">' + trade.symbol + '</span>' +
    '<span class="sell-chip-detail">' + trade.shares + ' shares @ ' + _fmt(trade.buyPrice) + '</span></div>';

  $("sellSharesInput").value      = trade.shares;
  $("sellSharesInput").max        = trade.shares;
  $("sellPriceInput").value       = "";
  $("sellDateInput").value = _todayDMY();
  $("sellAmountInput").value      = "";
  $("sellPreview").innerHTML      = "";

  $("sellModal").classList.remove("hidden");
  $("sellPriceInput").focus();
}

function _closeSellModal() {
  $("sellModal").classList.add("hidden");
  activeSellId = null;
}

$("closeSellModal").addEventListener("click",  _closeSellModal);
$("cancelSell").addEventListener("click",      _closeSellModal);
$("sellModal").addEventListener("click", (e) => { if (e.target === $("sellModal")) _closeSellModal(); });

["sellSharesInput", "sellPriceInput"].forEach((id) => {
  $(id).addEventListener("input", () => {
    const trade = trades.find((t) => t.id === activeSellId);
    if (!trade) return;
    const ss  = parseInt($("sellSharesInput").value) || 0;
    const sp  = parseFloat($("sellPriceInput").value) || 0;
    const amt = ss * sp;
    $("sellAmountInput").value = (amt > 0) ? _fmt(amt) : "";
    if (ss > 0 && sp > 0) {
      const invested  = ss * trade.buyPrice;
      const brokeragePct = parseFloat(localStorage.getItem("st_brokerage") || "0");
      const brokerage = brokeragePct > 0 ? (amt + invested) * (brokeragePct / 100) : 0;
      const returns   = amt - invested - brokerage;
      const pct       = (returns / invested) * 100;
      const cls       = returns >= 0 ? "profit" : "loss";
      const brokerageHtml = brokerage > 0
        ? '<div class="preview-note">Brokerage: –' + _fmt(brokerage) + ' (' + brokeragePct + '%)</div>'
        : "";
      const partial   = ss < trade.shares
        ? '<div class="preview-note">' + (trade.shares - ss) + ' shares will remain open</div>'
        : "";
      $("sellPreview").innerHTML =
        '<div class="preview-box ' + cls + '">Returns: ' + _fmt(returns) + '&nbsp;&nbsp;(' + _fmtPct(pct) + ')' + brokerageHtml + partial + '</div>';
    } else {
      $("sellPreview").innerHTML = "";
    }
  });
});

$("confirmSell").addEventListener("click", async () => {
  const trade = trades.find((t) => t.id === activeSellId);
  if (!trade) return;

  const ss    = parseInt($("sellSharesInput").value);
  const sp    = parseFloat($("sellPriceInput").value);
  const sDate = _dmyToYMD($("sellDateInput").value);

  if (!ss || !sp || !sDate)  { _toast("Fill all fields.", "error"); return; }
  if (ss > trade.shares)     { _toast("Exceeds available shares.", "error"); return; }
  if (ss < 1)                { _toast("At least 1 share required.", "error"); return; }

  const sellAmt   = ss * sp;
  const invested  = ss * trade.buyPrice;
  const returns   = sellAmt - invested;
  const plPercent = (returns / invested) * 100;

  const btn = $("confirmSell");
  btn.textContent = "Processing...";
  btn.disabled    = true;

  try {
    if (ss === trade.shares) {
      // ── Full sell ──
      const upd = { sellShares: ss, sellPrice: sp, sellDate: sDate, sellAmount: sellAmt, returns, plPercent, status: "closed" };
      await updateDoc(doc(db, TRADES_COLLECTION, trade.id), upd);
      const idx = trades.findIndex((t) => t.id === trade.id);
      trades[idx] = { ...trades[idx], ...upd };

    } else {
      // ── Partial sell ──
      const remaining = trade.shares - ss;

      // Update existing row → sell the sold portion
      const upd = {
        shares: ss, investedAmount: ss * trade.buyPrice,
        sellShares: ss, sellPrice: sp, sellDate: sDate,
        sellAmount: sellAmt, returns, plPercent, status: "closed"
      };
      await updateDoc(doc(db, TRADES_COLLECTION, trade.id), upd);
      const idx = trades.findIndex((t) => t.id === trade.id);
      trades[idx] = { ...trades[idx], ...upd };

      // New row for remaining shares (same buy price)
      const newData = {
        symbol: trade.symbol, exchange: trade.exchange, fund: trade.fund,
        shares: remaining, buyPrice: trade.buyPrice, buyDate: trade.buyDate,
        investedAmount: remaining * trade.buyPrice,
        mtf: trade.mtf || false, leverage: trade.leverage || null,
        sellShares: null, sellPrice: null, sellDate: null,
        sellAmount: null, returns: null, plPercent: null,
        livePrice: trade.livePrice ?? null,
        status: "open", createdAt: serverTimestamp()
      };
      const ref = await addDoc(collection(db, TRADES_COLLECTION), newData);
      trades.push({ id: ref.id, ...newData, createdAt: new Date() });
    }

    _closeSellModal();
    _renderTable();
    _updateSummary();
    _toast(ss === trade.shares ? "Trade closed!" : "Partial sell done — remaining row added!", "success");
  } catch (e) {
    _toast("Error: " + e.message, "error");
  } finally {
    btn.textContent = "Confirm Sell";
    btn.disabled    = false;
  }
});

// ─── Delete ───────────────────────────────────────────────────────────────────
async function _confirmDelete(tradeId) {
  if (!confirm("Delete this trade? This cannot be undone.")) return;
  try {
    await deleteDoc(doc(db, TRADES_COLLECTION, tradeId));
    trades = trades.filter((t) => t.id !== tradeId);
    _renderTable();
    _updateSummary();
    _toast("Deleted.", "info");
  } catch (e) {
    _toast("Error: " + e.message, "error");
  }
}

// ─── Summary Panel ───────────────────────────────────────────────────────────
function _updateSummary() {
  const fundTrades = _tradesForFund();
  const open   = fundTrades.filter((t) => t.status === "open");
  const closed = fundTrades.filter((t) => t.status === "closed");

  const activeInvested = open.reduce((s, t) => s + t.investedAmount, 0);
  // Own capital only — strips out MTF borrowed portion for the summary display
  const ownInvested    = open.reduce((s, t) =>
    s + (t.mtf && t.leverage > 1 ? t.investedAmount / t.leverage : t.investedAmount), 0);
  const currentValue   = open.reduce((s, t) =>
    s + (t.livePrice ? t.livePrice * t.shares : t.investedAmount), 0);
  const unrealized     = currentValue - activeInvested;
  const unrealPct      = activeInvested > 0 ? (unrealized / activeInvested) * 100 : 0;
  const realized       = closed.reduce((s, t) => s + (t.returns ?? 0), 0);

  // Stat cards
  const invEl = $("sumActiveInvested");
  const curEl = $("sumCurrentValue");
  const DEPOSITED    = FUND_CONFIG[currentFund].deposited;
  const vsDeposited  = ((currentValue  - DEPOSITED) / DEPOSITED) * 100;
  const vsInvested   = ((ownInvested   - DEPOSITED) / DEPOSITED) * 100;
  const vsDepClass   = currentValue  >= DEPOSITED ? "profit" : "loss";
  const vsInvClass   = ownInvested   >= DEPOSITED ? "profit" : "loss";

  if (invEl) {
    invEl.innerHTML = _fmt(ownInvested) +
      '<span class="cur-val-pct ' + vsInvClass + '">' + (vsInvested >= 0 ? "+" : "") + vsInvested.toFixed(2) + "%</span>";
    invEl.className = "sum-stat-val accent";
  }
  const ownCurrentValue = ownInvested + unrealized;
  const vsOwn    = ownInvested > 0 ? (unrealized / ownInvested) * 100 : 0;
  const vsOwnCls = ownCurrentValue >= ownInvested ? "profit" : "loss";
  if (curEl) {
    curEl.innerHTML = _fmt(ownCurrentValue) +
      '<span class="cur-val-pct ' + vsOwnCls + '">' + (vsOwn >= 0 ? "+" : "") + vsOwn.toFixed(2) + "%</span>";
    curEl.className = "sum-stat-val " + vsOwnCls;
  }

  // Unrealized P/L oval
  const plOval = $("sumUnrealizedOval");
  const plVal  = $("sumUnrealized");
  const plPct  = $("sumUnrealizedPct");
  if (plVal)  plVal.textContent  = _fmt(unrealized);
  if (plPct)  plPct.textContent  = _fmtPct(unrealPct);
  if (plOval) plOval.className   = "sum-pl-oval " + (unrealized >= 0 ? "is-profit" : "is-loss");

  // Day P/L oval
  const todayIST = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const dayPL = open.reduce((s, t) => {
    if (!t.livePrice) return s;
    if (t.buyDate === todayIST) {
      return s + (t.livePrice - t.buyPrice) * t.shares;
    }
    if (t.dayChangePct === null || t.dayChangePct === undefined) return s;
    const prevClose = t.livePrice * 100 / (100 + t.dayChangePct);
    return s + (t.livePrice - prevClose) * t.shares;
  }, 0);
  const dayPct = activeInvested > 0 ? (dayPL / activeInvested) * 100 : 0;
  const dayOval = $("sumDayPLOval");
  const dayValEl = $("sumDayPL");
  const dayPctEl = $("sumDayPLPct");
  if (dayValEl) dayValEl.textContent = _fmt(dayPL);
  if (dayPctEl) dayPctEl.textContent = _fmtPct(dayPct);
  if (dayOval)  dayOval.className    = "sum-pl-oval " + (dayPL >= 0 ? "is-profit" : "is-loss");

  // Realized Returns oval
  const closedInvested = closed.reduce((s, t) => s + t.investedAmount, 0);
  const realizedPct    = closedInvested > 0 ? (realized / closedInvested) * 100 : 0;
  const realOval = $("sumRealizedOval");
  const rEl      = $("sumRealized");
  const rPctEl   = $("sumRealizedPct");
  if (rEl)      rEl.textContent      = _fmt(realized);
  if (rPctEl)   rPctEl.textContent   = _fmtPct(realizedPct);
  if (realOval) realOval.className   = "sum-pl-oval " + (realized >= 0 ? "is-profit" : "is-loss");

  // Available Funds — MTF trades deduct only own capital contribution
  const ownCapUsed = open.reduce((s, t) => {
    return s + (t.mtf && t.leverage > 1 ? t.investedAmount / t.leverage : t.investedAmount);
  }, 0);
  const freeFunds  = DEPOSITED + realized - ownCapUsed;
  const freeEl     = $("sumFreeFunds");
  if (freeEl) freeEl.textContent = _fmt(freeFunds);

  // MTF exposure line
  const mtfOpen    = open.filter(t => t.mtf && t.leverage > 1);
  const mtfExposure = mtfOpen.reduce((s, t) => s + t.investedAmount, 0);
  const mtfBorrowed = mtfOpen.reduce((s, t) => s + (t.investedAmount - t.investedAmount / t.leverage), 0);
  const mtfEl = $("sumMTFExposure");
  if (mtfEl) {
    if (mtfExposure > 0) {
      mtfEl.innerHTML = `<span class="mtf-badge" style="font-size:10px">MTF</span> ₹${Number(mtfExposure).toLocaleString("en-IN")} exposure · ₹${Number(mtfBorrowed).toLocaleString("en-IN")} borrowed`;
      mtfEl.style.display = "";
    } else {
      mtfEl.style.display = "none";
    }
  }


  // Update ticker
  _updateTicker();

  // Re-render graph with current data
  _renderCurrentGraph();
}

// ─── Graph Toggle ─────────────────────────────────────────────────────────────
let _activeGraph = "overview";

function _initGraphToggle() {
  document.querySelectorAll(".sum-tgl-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".sum-tgl-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      _activeGraph = btn.dataset.graph;
      $("sumGraphTitle").textContent = _activeGraph === "overview" ? "Overview" : "Trade Breakdown";
      _renderCurrentGraph();
    });
  });
}

function _renderCurrentGraph() {
  if (_activeGraph === "overview") _renderOverviewGraph();
  else _renderTradesGraph();
}

function _renderOverviewGraph() {
  const container = $("sumGraph");
  if (!container) return;
  container.className = "sum-graph-area sum-graph-overview";
  const DEPOSITED = FUND_CONFIG[currentFund].deposited;
  const fundTrades = _tradesForFund();
  const open      = fundTrades.filter((t) => t.status === "open");
  const closed    = fundTrades.filter((t) => t.status === "closed");
  const invested     = open.reduce((s, t) =>
    s + (t.mtf && t.leverage > 1 ? t.investedAmount / t.leverage : t.investedAmount), 0);
  const fullInvested = open.reduce((s, t) => s + t.investedAmount, 0);
  const fullCurrent  = open.reduce((s, t) =>
    s + (t.livePrice ? t.livePrice * t.shares : t.investedAmount), 0);
  const current   = invested + (fullCurrent - fullInvested); // own capital + P/L
  const realized  = closed.reduce((s, t) => s + (t.returns ?? 0), 0);
  const available = DEPOSITED + realized - invested;

  const max  = Math.max(DEPOSITED, invested, current, available, 1);
  const maxH = 90;

  const bars = [
    { label: "Deposited", val: DEPOSITED, cls: "dep" },
    { label: "Invested",  val: invested,  cls: "inv" },
    { label: "Current",   val: current,   cls: "cur" },
    { label: "Available", val: available,  cls: "avl" },
  ];

  // Render bars at height:0 first, then animate to target after a frame
  container.innerHTML = bars.map((b) => {
    const h   = Math.max(14, Math.round((b.val / max) * maxH));
    const lbl = "₹" + (b.val / 100000).toFixed(1) + "L";
    return '<div class="pop-col" data-h="' + h + '">' +
      '<div class="pop-top-val" style="opacity:0">' + lbl + '</div>' +
      '<div class="pop-stick-wrap">' +
        '<div class="pop-stick ' + b.cls + '" style="height:0;transition:none;"></div>' +
      '</div>' +
      '<div class="pop-lbl">' + b.label + '</div>' +
    '</div>';
  }).join("");

  // Staggered grow animation — slow and satisfying
  requestAnimationFrame(() => requestAnimationFrame(() => {
    container.querySelectorAll(".pop-col").forEach((col, i) => {
      const stick = col.querySelector(".pop-stick");
      const label = col.querySelector(".pop-top-val");
      const h = col.dataset.h;
      setTimeout(() => {
        stick.style.transition = "height 1.4s cubic-bezier(.22,1,.36,1)";
        stick.style.height = h + "px";
        label.style.transition = "opacity 0.8s ease 0.5s";
        label.style.opacity = "1";
      }, i * 180);
    });
  }));
}

function _renderTradesGraph() {
  const container = $("sumGraph");
  if (!container) return;
  container.className = "sum-graph-area sum-graph-trades";

  const open = trades.filter((t) => t.status === "open");
  if (!open.length) {
    container.innerHTML = '<span style="color:var(--text-3);font-size:12px;text-align:center;width:100%;">No open trades</span>';
    return;
  }

  // Build rows with bars starting at width:0, store targets in data attributes
  container.innerHTML = open.map((t) => {
    const curr     = t.livePrice ? t.livePrice * t.shares : t.investedAmount;
    const pl       = curr - t.investedAmount;
    const isProfit = pl >= 0;
    const plPct    = t.investedAmount > 0 ? (pl / t.investedAmount) * 100 : 0;
    const sign     = isProfit ? "+" : "";
    const sym      = t.symbol.length > 9 ? t.symbol.slice(0, 9) + "…" : t.symbol;

    let barHtml;
    if (isProfit) {
      const darkW  = curr > 0 ? Math.round((t.investedAmount / curr) * 100) : 100;
      const lightW = 100 - darkW;
      barHtml =
        '<div class="hbar-track hbar-profit">' +
          '<div class="hbar-seg profit-dark"  style="width:0" data-w="' + darkW  + '"></div>' +
          '<div class="hbar-seg profit-light" style="width:0" data-w="' + lightW + '"></div>' +
        '</div>';
    } else {
      const darkW = t.investedAmount > 0
        ? Math.min(100, Math.round((curr / t.investedAmount) * 100))
        : 0;
      barHtml =
        '<div class="hbar-track hbar-loss">' +
          '<div class="hbar-seg loss-dark" style="width:0" data-w="' + darkW + '"></div>' +
        '</div>';
    }

    return '<div class="hbar-row" style="opacity:0">' +
      '<span class="hbar-sym">' + sym + '</span>' +
      barHtml +
      '<span class="hbar-pct ' + (isProfit ? "profit" : "loss") + '">' + sign + plPct.toFixed(2) + '%</span>' +
    '</div>';
  }).join("");

  // Staggered slide-in + bar grow — slow and satisfying
  requestAnimationFrame(() => requestAnimationFrame(() => {
    container.querySelectorAll(".hbar-row").forEach((row, i) => {
      setTimeout(() => {
        row.style.transition = "opacity 0.4s ease";
        row.style.opacity = "1";
        row.querySelectorAll(".hbar-seg[data-w]").forEach((seg, j) => {
          const targetW = seg.dataset.w;
          // Slight delay between segments in the same bar (dark then light)
          setTimeout(() => {
            seg.style.transition = "width 1.3s cubic-bezier(.22,1,.36,1)";
            seg.style.width = targetW + "%";
          }, j * 120);
        });
      }, i * 160);
    });
  }));
}

// ─── Ticker Tape ─────────────────────────────────────────────────────────────
let _tickerInterval = null;
let _tickerIsA      = true;

function _initTicker() {
  clearInterval(_tickerInterval);
  _updateTicker();
  _tickerInterval = setInterval(_rotateTicker, 4000);
}

function _updateTicker() {
  const fundTrades = _tradesForFund();
  const open = fundTrades.filter((t) => t.status === "open");

  // No trades — show scrolling message
  if (open.length === 0) {
    const label = $("tickerLabel");
    const elA = $("tickerA");
    const elB = $("tickerB");
    if (label) label.textContent = "";
    if (elA) elA.innerHTML = '<span class="ticker-empty-msg">Add stocks to start tracking your ' + FUND_CONFIG[currentFund].name + ' portfolio</span>';
    if (elB) elB.innerHTML = '';
    window._tickerGroups = [];
    return;
  }

  // Group 1 — top 4 biggest day movers (by absolute dayChangePct)
  const movers = [...open]
    .filter((t) => t.dayChangePct !== null && t.dayChangePct !== undefined)
    .sort((a, b) => Math.abs(b.dayChangePct) - Math.abs(a.dayChangePct))
    .slice(0, 3);

  // Group 2 — top 4 portfolio gainers (by unrealized P/L %)
  const gainers = [...open]
    .filter((t) => t.livePrice)
    .map((t) => {
      const pl = (t.livePrice * t.shares - t.investedAmount) / t.investedAmount * 100;
      return { ...t, portfolioPct: parseFloat(pl.toFixed(2)) };
    })
    .sort((a, b) => b.portfolioPct - a.portfolioPct)
    .slice(0, 3);

  window._tickerGroups = [
    { label: "Day Movers",   data: movers,  key: "dayChangePct" },
    { label: "Top Gainers",  data: gainers, key: "portfolioPct" },
  ];

  // Render initial group A
  _fillTickerRow("tickerA", window._tickerGroups[0]);
  if (!$("tickerB").innerHTML) _fillTickerRow("tickerB", window._tickerGroups[1]);
}

function _fillTickerRow(id, group) {
  const el = $(id);
  if (!el) return;
  if (!group.data.length) {
    el.innerHTML = '<span style="color:var(--text-3);font-family:var(--ff-mono);font-size:11px;">–</span>';
    return;
  }
  el.innerHTML = group.data.map((t) => {
    const pct    = group.key === "dayChangePct" ? t.dayChangePct : t.portfolioPct;
    const isUp   = pct >= 0;
    const cls    = isUp ? "up" : "down";
    const arrow  = isUp ? "▲" : "▼";
    const sign   = isUp ? "+" : "";
    return '<div class="tick-chip ' + cls + '">' +
      '<span class="tick-sym">' + t.symbol + '</span>' +
      '<span class="tick-pct ' + cls + '">' + arrow + ' ' + sign + parseFloat(pct).toFixed(2) + '%</span>' +
    '</div>';
  }).join("");
}

function _rotateTicker() {
  const groups = window._tickerGroups || [];
  if (!groups.length) return;

  const a = $("tickerA"), b = $("tickerB"), lbl = $("tickerLabel");
  if (!a || !b) return;

  const nextIdx    = _tickerIsA ? 1 : 0;
  const entering   = _tickerIsA ? b : a;
  const leaving    = _tickerIsA ? a : b;

  _fillTickerRow(entering.id, groups[nextIdx]);
  entering.style.transition = "none";
  entering.style.transform  = "translateY(100%)";
  entering.style.opacity    = "0";

  requestAnimationFrame(() => requestAnimationFrame(() => {
    leaving.style.transition  = "transform 0.45s ease, opacity 0.45s ease";
    leaving.style.transform   = "translateY(-100%)";
    leaving.style.opacity     = "0";
    entering.style.transition = "transform 0.45s ease, opacity 0.45s ease";
    entering.style.transform  = "translateY(0)";
    entering.style.opacity    = "1";
    if (lbl) lbl.textContent  = groups[nextIdx].label;
    _tickerIsA = !_tickerIsA;
  }));
}

// ─── Live Prices ──────────────────────────────────────────────────────────────
async function _fetchAndSavePrice(tradeId, symbol, exchange) {
  const { price, dayChangePct, exchange: detected } = await fetchLivePrice(symbol, exchange);
  const idx = trades.findIndex((t) => t.id === tradeId);
  if (idx === -1) return;

  trades[idx].livePrice    = price;
  trades[idx].dayChangePct = dayChangePct;
  const upd = { livePrice: price, dayChangePct: dayChangePct ?? null };
  if (detected && !trades[idx].exchange) {
    trades[idx].exchange = detected;
    upd.exchange = detected;
  }

  try { await updateDoc(doc(db, TRADES_COLLECTION, tradeId), upd); } catch {}
  _renderTable();
  _updateSummary();
}

// ─── NSE Trading Holidays ─────────────────────────────────────────────────────
const NSE_HOLIDAYS = new Set([
  // 2025
  "2025-02-26", // Mahashivratri
  "2025-03-14", // Holi
  "2025-04-14", // Dr. Ambedkar Jayanti
  "2025-04-18", // Good Friday
  "2025-05-01", // Maharashtra Day
  "2025-08-15", // Independence Day
  "2025-08-27", // Ganesh Chaturthi
  "2025-10-02", // Gandhi Jayanti / Dussehra
  "2025-10-21", // Diwali – Laxmi Pujan
  "2025-10-22", // Diwali – Balipratipada
  "2025-11-05", // Guru Nanak Jayanti
  "2025-12-25", // Christmas
  // 2026
  "2026-01-26", // Republic Day
  "2026-03-17", // Holi
  "2026-04-03", // Good Friday
  "2026-04-14", // Dr. Ambedkar Jayanti
  "2026-05-01", // Maharashtra Day
  "2026-08-15", // Independence Day
  "2026-09-14", // Ganesh Chaturthi / Vinayaka Chavithi
  "2026-10-02", // Gandhi Jayanti
  "2026-10-26", // Diwali – Laxmi Pujan (approx)
  "2026-10-27", // Diwali – Balipratipada (approx)
  "2026-11-24", // Guru Nanak Jayanti (approx)
  "2026-12-25", // Christmas
]);

function _isNSEHoliday(istDate) {
  const y = istDate.getFullYear();
  const m = String(istDate.getMonth() + 1).padStart(2, "0");
  const d = String(istDate.getDate()).padStart(2, "0");
  return NSE_HOLIDAYS.has(`${y}-${m}-${d}`);
}

async function _fetchNSEHolidays() {
  const CACHE_KEY = "nseHolidaysCache";
  const CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 1 week
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (cached && Date.now() - cached.ts < CACHE_TTL) {
      cached.dates.forEach(d => NSE_HOLIDAYS.add(d));
      return;
    }
    const res  = await fetch(AI_WORKER() + "?type=holidays");
    const data = await res.json();
    if (data.holidays?.length) {
      data.holidays.forEach(d => NSE_HOLIDAYS.add(d));
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), dates: data.holidays }));
    }
  } catch { /* silent — hardcoded list still works */ }
}

// ─── Market Hours Check ───────────────────────────────────────────────────────
function _isMarketHours() {
  const ist = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const day = ist.getDay();
  const min = ist.getHours() * 60 + ist.getMinutes();
  // Mon–Fri, 9:15 AM to 3:30 PM IST, excluding NSE holidays
  return day >= 1 && day <= 5 && min >= 555 && min <= 930 && !_isNSEHoliday(ist);
}

// ─── Refresh All Prices ───────────────────────────────────────────────────────
// Fetches all open trades in parallel — Cloudflare Worker handles the load fine
async function _refreshAllPrices() {
  const open = trades.filter((t) => t.status === "open");
  if (open.length === 0) return;
  await Promise.all(open.map((t) => _fetchAndSavePrice(t.id, t.symbol, t.exchange)));
}

// ─── Refresh Closed Trade Prices (display only) ───────────────────────────────
// Fetches current price for closed trades purely for visual context.
// In-memory only — no Firestore write, no summary/ticker impact.
async function _refreshClosedPrices() {
  const closed = trades.filter((t) => t.status === "closed");
  if (!closed.length) return;

  // One API call per unique symbol
  const symbolMap = {};
  closed.forEach((t) => { if (!symbolMap[t.symbol]) symbolMap[t.symbol] = t.exchange; });

  const results = await Promise.all(
    Object.entries(symbolMap).map(async ([symbol, exchange]) => {
      const { price } = await fetchLivePrice(symbol, exchange);
      return { symbol, price };
    })
  );

  const priceMap = {};
  results.forEach(({ symbol, price }) => { if (price !== null) priceMap[symbol] = price; });

  let changed = false;
  trades.forEach((t, idx) => {
    if (t.status !== "closed" || priceMap[t.symbol] === undefined) return;
    trades[idx].livePrice = priceMap[t.symbol];
    changed = true;
  });

  if (changed) _renderTable();
}

// ─── Start / Restart Price Refresh ───────────────────────────────────────────
// Always fetches once on load. Then auto-refreshes every 5s during market hours.
function _startPriceRefresh() {
  _refreshAllPrices();    // immediate fetch on load regardless of time
  _refreshClosedPrices();
  clearInterval(priceInterval);
  const liveOn = localStorage.getItem("st_livePrices") !== "0";
  if (!liveOn) return;
  const ms = parseInt(localStorage.getItem("st_refreshMs") || "5000");
  priceInterval = setInterval(() => {
    if (_isMarketHours()) {
      _refreshAllPrices();
      _refreshClosedPrices();
    }
  }, ms);
}

// ─── Tara Chat ───────────────────────────────────────────────────────────────
const AI_WORKER = () => localStorage.getItem("nktt_worker_url") || "";
let _aiInterval  = null;
let _aiLastRun   = 0;
let _chatHistory = [];

function _initAIMonitor() {
  const closeBtn  = $("aiClose");
  const toggleBtn = $("aiToggle");
  const sendBtn   = $("aiChatSend");
  const chatInput = $("aiChatInput");

  if (closeBtn) closeBtn.addEventListener("click", () => {
    const d = $("aiDialogue");
    d.classList.add("closing");
    d.addEventListener("animationend", function handler() {
      d.classList.add("hidden");
      d.classList.remove("closing");
      d.removeEventListener("animationend", handler);
    }, { once: true });
  });

  if (toggleBtn) toggleBtn.addEventListener("click", () => {
    const d = $("aiDialogue");
    const rect = toggleBtn.getBoundingClientRect();
    d.style.right = (window.innerWidth - rect.left) + "px";
    if (d.classList.contains("hidden")) {
      d.classList.remove("hidden");
      d.classList.remove("closing");
      d.style.animation = "none";
      d.offsetHeight;
      d.style.animation = "";
      if (_chatHistory.length === 0) _autoGreet();
      if (chatInput) chatInput.focus();
    } else {
      d.classList.add("closing");
      d.addEventListener("animationend", function handler() {
        d.classList.add("hidden");
        d.classList.remove("closing");
        d.removeEventListener("animationend", handler);
      }, { once: true });
    }
  });

  if (sendBtn && chatInput) {
    sendBtn.addEventListener("click", () => _sendChat());
    chatInput.addEventListener("keydown", (e) => { if (e.key === "Enter") _sendChat(); });
  }

  // Auto-run during market hours
  setTimeout(() => {
    if (_isMarketHours()) {
      const hasLive = _tradesForFund().some((t) => t.status === "open" && t.livePrice);
      if (hasLive) _autoPortfolioCheck();
    }
  }, 45000);
  _aiInterval = setInterval(() => {
    if (_isMarketHours() && Date.now() - _aiLastRun > 1700000) _autoPortfolioCheck();
  }, 1800000);
}

function _autoGreet() {
  const fundTrades = _tradesForFund();
  const open = fundTrades.filter((t) => t.status === "open");
  if (open.length === 0) {
    _addChatMsg("tara", "Hey! No stocks in " + FUND_CONFIG[currentFund].name + " yet. Add some trades and I'll keep an eye on them for you.");
  } else {
    _addChatMsg("tara", "Hey! I'm watching your " + FUND_CONFIG[currentFund].name + " portfolio (" + open.length + " stocks). Ask me anything — or I'll check in automatically during market hours.");
  }
}

function _autoPortfolioCheck() {
  const fundTrades = _tradesForFund();
  const open = fundTrades.filter((t) => t.status === "open" && t.livePrice);
  if (open.length === 0) return;
  _aiLastRun = Date.now();
  _sendToTara(_buildPortfolioContext() + "\nGive a quick portfolio check. Per-stock verdict, alerts, and cash advice. Under 200 words. Do NOT mention next check time, scheduling, or when you will run again.");
}

function _sendChat() {
  const input = $("aiChatInput");
  if (!input) return;
  const msg = input.value.trim();
  if (!msg) return;
  input.value = "";
  _addChatMsg("user", msg);
  const context = _buildPortfolioContext();
  _sendToTara(context + "\n\nUser asks: " + msg);
}

function _buildPortfolioContext() {
  const fundTrades = _tradesForFund();
  const open = fundTrades.filter((t) => t.status === "open");
  const closed = fundTrades.filter((t) => t.status === "closed");
  const DEPOSITED = FUND_CONFIG[currentFund].deposited;
  const realized = closed.reduce((s, t) => s + (t.returns ?? 0), 0);
  const invested = open.reduce((s, t) => s + t.investedAmount, 0);
  const current = open.reduce((s, t) => s + (t.livePrice ? t.livePrice * t.shares : t.investedAmount), 0);
  const freeCash = DEPOSITED + realized - invested;
  const todayIST = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  let ctx = "PORTFOLIO (" + FUND_CONFIG[currentFund].name + "):\n" +
    "Deposited: ₹" + DEPOSITED + " | Invested: ₹" + invested.toFixed(0) +
    " | Current: ₹" + current.toFixed(0) + " | Free: ₹" + freeCash.toFixed(0) +
    " | Realized: ₹" + realized.toFixed(0) + "\n";

  if (open.length > 0) {
    ctx += "\nOPEN:\n";
    open.forEach((t) => {
      const pl = (t.livePrice ? t.livePrice * t.shares : t.investedAmount) - t.investedAmount;
      const plPct = (pl / t.investedAmount * 100).toFixed(1);
      const dayStr = t.dayChangePct != null ? (t.dayChangePct >= 0 ? "+" : "") + t.dayChangePct + "%" : "?";
      const daysHeld = t.buyDate ? Math.floor((new Date(todayIST) - new Date(t.buyDate)) / 86400000) : "?";
      ctx += t.symbol + ": " + t.shares + "sh @₹" + t.buyPrice + " →₹" + (t.livePrice || "?") +
        " (" + (pl >= 0 ? "+" : "") + plPct + "%, Day:" + dayStr + ", " + daysHeld + "d held)\n";
    });
  }
  return ctx;
}

async function _sendToTara(prompt) {
  const msgs = $("aiChatMessages");
  if (!msgs) return;

  // Show typing indicator
  const typing = document.createElement("div");
  typing.className = "ai-chat-typing";
  typing.innerHTML = '<div class="res-spinner" style="width:14px;height:14px"></div> Tara is thinking...';
  msgs.appendChild(typing);
  msgs.scrollTop = msgs.scrollHeight;

  // Build messages array with history for context
  const apiMessages = [];
  _chatHistory.forEach((m) => {
    apiMessages.push({ role: m.role === "tara" ? "assistant" : "user", content: m.text });
  });
  apiMessages.push({ role: "user", content: prompt });

  try {
    const res = await fetch(AI_WORKER() + "?type=ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: apiMessages.map(m => m.role + ": " + m.content).join("\n") }),
    });
    const data = await res.json();
    typing.remove();

    if (data.analysis) {
      _addChatMsg("tara", data.analysis);
      _aiLastRun = Date.now();
      const timeEl = $("aiTime");
      if (timeEl) timeEl.textContent = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

      // Toast for urgent alerts
      if (data.analysis.includes("EXIT") || data.analysis.includes("⚠️")) {
        const line = data.analysis.split("\n").find(l => l.includes("EXIT") || l.includes("⚠️"));
        if (line) _toast(line.replace(/[🔴⚠️]/g, "").trim(), "error");
      }
    } else {
      typing.remove();
      _addChatMsg("tara", "I couldn't process that. Try asking differently.");
    }
  } catch {
    typing.remove();
    _addChatMsg("tara", "Connection issue. Try again in a moment.");
  }
}

function _addChatMsg(role, text) {
  const msgs = $("aiChatMessages");
  if (!msgs) return;
  _chatHistory.push({ role, text });
  const div = document.createElement("div");
  div.className = "ai-chat-msg " + role;
  div.innerHTML = text
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/^(OVERALL|ALERTS|CASH):?\s*/gm, '<span class="ai-section-label">$1</span> ')
    .replace(/(🔴\s*EXIT)/g, '<span class="ai-tag-exit">$1</span>')
    .replace(/(⭐\s*BOOK PROFIT)/g, '<span class="ai-tag-book">$1</span>')
    .replace(/(🟡\s*WATCH)/g, '<span class="ai-tag-watch">$1</span>')
    .replace(/(🟢\s*HOLD)/g, '<span class="ai-tag-hold">$1</span>')
    .replace(/\n/g, '<br>');
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
}

// ─── Market Status ────────────────────────────────────────────────────────────
function _updateMarketStatus() {
  const ist  = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
  const h    = ist.getHours();
  const m    = ist.getMinutes();
  const day  = ist.getDay();
  const open =
    day >= 1 && day <= 5 &&
    !_isNSEHoliday(ist) &&
    (h > 9 || (h === 9 && m >= 15)) &&
    (h < 15 || (h === 15 && m <= 30));

  const dot  = $("marketStatusDot");
  const txt  = $("marketStatusText");
  if (dot) dot.className     = "status-dot " + (open ? "open" : "closed");
  if (txt) txt.textContent   = open ? "Market Open" : "Market Closed";
}

// ─── Toast ────────────────────────────────────────────────────────────────────
function _toast(msg, type = "info") {
  let wrap = document.querySelector(".toast-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "toast-wrap";
    document.body.appendChild(wrap);
  }
  const t = document.createElement("div");
  t.className   = "toast " + type;
  t.textContent = msg;
  wrap.appendChild(t);
  requestAnimationFrame(() => { requestAnimationFrame(() => t.classList.add("visible")); });
  setTimeout(() => {
    t.classList.remove("visible");
    setTimeout(() => t.remove(), 280);
  }, 2600);
}

// ─── Settings ────────────────────────────────────────────────────────────────
const SETTINGS_DEFAULTS = {
  nickname:      "NK's Investments",
  startupPage:   "portfolio",
  livePrices:    true,
  refreshMs:     5000,
  swingFund:     "zerodha",
  intradayFund:  "groww",
};

function _loadSettingsFromStorage() {
  return {
    nickname:     localStorage.getItem("st_nickname")     ?? SETTINGS_DEFAULTS.nickname,
    startupPage:  localStorage.getItem("st_startupPage")  ?? SETTINGS_DEFAULTS.startupPage,
    livePrices:   localStorage.getItem("st_livePrices")   !== "0",
    refreshMs:    parseInt(localStorage.getItem("st_refreshMs") || SETTINGS_DEFAULTS.refreshMs),
    swingFund:    localStorage.getItem("portfolioFund")   ?? SETTINGS_DEFAULTS.swingFund,
    intradayFund: localStorage.getItem("intradayFund")    ?? SETTINGS_DEFAULTS.intradayFund,
  };
}

// ─── Accent Colors ───────────────────────────────────────────────────────────
const ACCENT_COLORS = {
  orange:  { dark:'#F97316', ddim:'rgba(249,115,22,.12)', dglow:'rgba(249,115,22,.28)', light:'#EA6B00', ldim:'rgba(234,107,0,.10)', lglow:'rgba(234,107,0,.22)' },
  blue:    { dark:'#3B82F6', ddim:'rgba(59,130,246,.12)',  dglow:'rgba(59,130,246,.28)',  light:'#2563EB', ldim:'rgba(37,99,235,.10)',  lglow:'rgba(37,99,235,.22)' },
  purple:  { dark:'#8B5CF6', ddim:'rgba(139,92,246,.12)', dglow:'rgba(139,92,246,.28)', light:'#7C3AED', ldim:'rgba(124,58,237,.10)', lglow:'rgba(124,58,237,.22)' },
  teal:    { dark:'#14B8A6', ddim:'rgba(20,184,166,.12)',  dglow:'rgba(20,184,166,.28)',  light:'#0D9488', ldim:'rgba(13,148,136,.10)', lglow:'rgba(13,148,136,.22)' },
  rose:    { dark:'#F43F5E', ddim:'rgba(244,63,94,.12)',   dglow:'rgba(244,63,94,.28)',   light:'#E11D48', ldim:'rgba(225,29,72,.10)',  lglow:'rgba(225,29,72,.22)' },
  emerald: { dark:'#10B981', ddim:'rgba(16,185,129,.12)',  dglow:'rgba(16,185,129,.28)',  light:'#059669', ldim:'rgba(5,150,105,.10)',  lglow:'rgba(5,150,105,.22)' },
};

function _applyAccentColor(key) {
  const c = ACCENT_COLORS[key];
  if (!c) return;
  localStorage.setItem('st_accentColor', key);
  const root = document.documentElement;
  const dark = root.getAttribute('data-theme') !== 'light';
  root.style.setProperty('--accent',      dark ? c.dark  : c.light);
  root.style.setProperty('--accent-dim',  dark ? c.ddim  : c.ldim);
  root.style.setProperty('--accent-glow', dark ? c.dglow : c.lglow);
  root.style.setProperty('--live',        dark ? c.dark  : c.light);
  root.style.setProperty('--live-dim',    dark ? c.ddim  : c.ldim);
  document.querySelectorAll('.st-swatch').forEach(s =>
    s.classList.toggle('active', s.dataset.color === key)
  );
}

// ─── Auto-logout ─────────────────────────────────────────────────────────────
let _lastActive = Date.now();
let _idleCheckInterval = null;

function _initAutoLogout() {
  ['mousemove','keydown','touchstart','click'].forEach(evt =>
    document.addEventListener(evt, () => { _lastActive = Date.now(); }, { passive: true })
  );
  clearInterval(_idleCheckInterval);
  const ms = parseInt(localStorage.getItem('st_idleMs') || '0');
  if (!ms) return;
  _idleCheckInterval = setInterval(() => {
    if (Date.now() - _lastActive > ms) {
      sessionStorage.removeItem('nktt_ok');
      clearInterval(priceInterval);
      clearInterval(_idleCheckInterval);
      location.reload();
    }
  }, 60000);
}

function _openSettings() {
  const s = _loadSettingsFromStorage();

  $("stNickname").value     = s.nickname === SETTINGS_DEFAULTS.nickname ? "" : s.nickname;
  $("stStartupPage").value  = s.startupPage;
  $("stLivePrices").checked = s.livePrices;

  // Refresh chips
  $("stRefreshChips")?.querySelectorAll(".st-chip").forEach(c =>
    c.classList.toggle("active", parseInt(c.dataset.ms) === s.refreshMs)
  );
  $("stRefreshRow")?.classList.toggle("st-disabled", !s.livePrices);

  // Accent swatches
  const savedColor = localStorage.getItem("st_accentColor") || "orange";
  document.querySelectorAll(".st-swatch").forEach(s =>
    s.classList.toggle("active", s.dataset.color === savedColor)
  );

  // Density chips
  const savedDensity = localStorage.getItem("st_density") || "default";
  $("stDensityChips")?.querySelectorAll(".st-chip").forEach(c =>
    c.classList.toggle("active", c.dataset.density === savedDensity)
  );

  // Brokerage & loss alert
  const br = localStorage.getItem("st_brokerage") || "";
  $("stBrokerage").value = br;
  const la = localStorage.getItem("st_lossAlert") || "";
  $("stLossAlert").value = la;

  // Idle chips
  const savedIdle = localStorage.getItem("st_idleMs") || "0";
  $("stIdleChips")?.querySelectorAll(".st-chip").forEach(c =>
    c.classList.toggle("active", c.dataset.idle === savedIdle)
  );

  $("stSwingFund").value    = s.swingFund;
  $("stIntradayFund").value = s.intradayFund;

  const displayName = s.nickname !== SETTINGS_DEFAULTS.nickname ? s.nickname.split("'")[0] : "NK";
  $("stAboutName").textContent = displayName;

  // Hide pw form
  $("stChangePwForm")?.classList.add("hidden");
  $("stNewPw").value = "";
  $("stConfirmPw").value = "";

  // Configuration
  $("stWorkerUrl").value = localStorage.getItem("nktt_worker_url") || "";
  $("stConfigJson")?.classList.add("hidden");

  $("settingsDrawer")?.classList.remove("hidden");
  $("settingsBackdrop")?.classList.remove("hidden");
}

function _closeSettings() {
  $("settingsDrawer")?.classList.add("hidden");
  $("settingsBackdrop")?.classList.add("hidden");
}

function _applyNickname(val) {
  const name = val.trim() || SETTINGS_DEFAULTS.nickname;
  localStorage.setItem("st_nickname", name);
  const sub = document.querySelector(".logo-sub");
  if (sub) sub.textContent = name;
}

function _applyLivePrices(enabled) {
  localStorage.setItem("st_livePrices", enabled ? "1" : "0");
  if (enabled) { _startPriceRefresh(); } else { clearInterval(priceInterval); }
  $("stRefreshRow")?.classList.toggle("st-disabled", !enabled);
}

function _applyRefreshMs(ms) {
  localStorage.setItem("st_refreshMs", ms);
  _startPriceRefresh();
}

function _applyTableDensity(mode) {
  localStorage.setItem("st_density", mode);
  document.querySelector(".main-content")?.classList.toggle("st-compact", mode === "compact");
}

function _exportTradesCSV() {
  const cols = ["Symbol","Exchange","Fund","Shares","Buy Price","Buy Date","Invested (₹)","Status","Sell Price","Sell Date","Sell Amount (₹)","Returns (₹)","P/L %","MTF","Leverage"];
  const rows = trades.map(t => [
    t.symbol, t.exchange||"", t.fund||"", t.shares, t.buyPrice,
    t.buyDate||"", t.investedAmount?.toFixed(2)||"", t.status,
    t.sellPrice||"", t.sellDate||"", t.sellAmount?.toFixed(2)||"",
    t.returns?.toFixed(2)||"", t.plPercent?.toFixed(2)||"",
    t.mtf ? "Yes" : "No", t.leverage||"",
  ]);
  const csv = [cols,...rows].map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(new Blob([csv],{type:"text/csv"})),
    download: `swing_${currentFund}_${new Date().toISOString().slice(0,10)}.csv`
  });
  a.click(); URL.revokeObjectURL(a.href);
  _toast("Swing trades exported!", "success");
}

async function _exportIntradayCSV() {
  _toast("Fetching intraday data…", "success");
  try {
    const { collection: col, getDocs: gd, query: q, orderBy: ob } = await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");
    const snap = await gd(q(col(db, "nktt_intraday"), ob("createdAt","asc")));
    const cols = ["Symbol","Fund","Type","Shares","Buy Price","Sell Price","Date","Returns (₹)","P/L %","Notes"];
    const rows = snap.docs.map(d => {
      const t = d.data();
      return [t.symbol||"", t.fund||"", t.type||"", t.shares||"", t.buyPrice||"",
              t.sellPrice||"", t.date||"", t.returns?.toFixed(2)||"",
              t.plPercent?.toFixed(2)||"", t.notes||""];
    });
    const csv = [cols,...rows].map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([csv],{type:"text/csv"})),
      download: `intraday_${new Date().toISOString().slice(0,10)}.csv`
    });
    a.click(); URL.revokeObjectURL(a.href);
    _toast("Intraday exported!", "success");
  } catch(e) { _toast("Export failed: " + e.message, "error"); }
}

async function _changePassword() {
  const newPw  = $("stNewPw")?.value.trim();
  const confPw = $("stConfirmPw")?.value.trim();
  if (!newPw)             { _toast("Enter a new password.", "error"); return; }
  if (newPw !== confPw)   { _toast("Passwords don't match.", "error"); return; }
  if (newPw.length < 4)   { _toast("Password too short (min 4 chars).", "error"); return; }
  const btn = $("stPwSaveBtn");
  btn.textContent = "Saving…"; btn.disabled = true;
  try {
    const snap = await getDocs(collection(db, AUTH_COLLECTION));
    let docId = null;
    snap.forEach(d => { if (d.data().user === "nikhil") docId = d.id; });
    if (!docId) throw new Error("Auth record not found");
    await updateDoc(doc(db, AUTH_COLLECTION, docId), { password: newPw });
    $("stChangePwForm")?.classList.add("hidden");
    $("stNewPw").value = ""; $("stConfirmPw").value = "";
    _toast("Password updated!", "success");
  } catch(e) { _toast("Error: " + e.message, "error"); }
  finally { btn.textContent = "Save password"; btn.disabled = false; }
}

function _initSettings() {
  $("settingsBtn")?.addEventListener("click", _openSettings);
  $("settingsCloseBtn")?.addEventListener("click", _closeSettings);
  $("settingsBackdrop")?.addEventListener("click", _closeSettings);

  // App
  $("stNickname")?.addEventListener("blur", (e) => _applyNickname(e.target.value));
  $("stNickname")?.addEventListener("keydown", (e) => { if (e.key === "Enter") _applyNickname(e.target.value); });
  $("stStartupPage")?.addEventListener("change", (e) => {
    localStorage.setItem("st_startupPage", e.target.value);
    _toast("Startup tab saved.", "success");
  });

  // Prices
  $("stLivePrices")?.addEventListener("change", (e) => _applyLivePrices(e.target.checked));
  $("stRefreshChips")?.querySelectorAll(".st-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      $("stRefreshChips").querySelectorAll(".st-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      _applyRefreshMs(parseInt(chip.dataset.ms));
    });
  });

  // Appearance — accent color
  document.querySelectorAll(".st-swatch").forEach(sw => {
    sw.addEventListener("click", () => _applyAccentColor(sw.dataset.color));
  });
  // Appearance — density
  $("stDensityChips")?.querySelectorAll(".st-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      $("stDensityChips").querySelectorAll(".st-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      _applyTableDensity(chip.dataset.density);
    });
  });

  // Trading — brokerage
  $("stBrokerage")?.addEventListener("change", (e) => {
    localStorage.setItem("st_brokerage", e.target.value);
    _toast("Brokerage fee saved.", "success");
  });
  // Trading — loss alert
  $("stLossAlert")?.addEventListener("change", (e) => {
    localStorage.setItem("st_lossAlert", e.target.value);
    _renderTable();
    _toast("Loss alert threshold saved.", "success");
  });

  // Security — auto-logout
  $("stIdleChips")?.querySelectorAll(".st-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      $("stIdleChips").querySelectorAll(".st-chip").forEach(c => c.classList.remove("active"));
      chip.classList.add("active");
      localStorage.setItem("st_idleMs", chip.dataset.idle);
      _initAutoLogout();
      _toast(chip.dataset.idle === "0" ? "Auto-logout off." : "Auto-logout set.", "success");
    });
  });
  // Security — change password
  $("stChangePwBtn")?.addEventListener("click", () => {
    $("stChangePwForm")?.classList.toggle("hidden");
    $("stNewPw")?.focus();
  });
  $("stPwCancelBtn")?.addEventListener("click", () => {
    $("stChangePwForm")?.classList.add("hidden");
    $("stNewPw").value = ""; $("stConfirmPw").value = "";
  });
  $("stPwSaveBtn")?.addEventListener("click", _changePassword);

  // Defaults
  $("stSwingFund")?.addEventListener("change", (e) => {
    currentFund = e.target.value;
    localStorage.setItem("portfolioFund", currentFund);
    _applyFund();
    _toast("Swing default updated.", "success");
  });
  $("stIntradayFund")?.addEventListener("change", (e) => {
    intradayFund = e.target.value;
    localStorage.setItem("intradayFund", intradayFund);
    _toast("Intraday default updated.", "success");
  });

  // Data — exports
  $("stExportSwing")?.addEventListener("click", _exportTradesCSV);
  $("stExportIntraday")?.addEventListener("click", _exportIntradayCSV);

  // Configuration
  $("stWorkerUrl")?.addEventListener("change", (e) => {
    const v = e.target.value.trim();
    if (v) localStorage.setItem("nktt_worker_url", v);
    else   localStorage.removeItem("nktt_worker_url");
    _toast("Worker URL saved.", "success");
  });
  $("stShowFirebase")?.addEventListener("click", () => {
    const area    = $("stConfigJson");
    const saveBtn = $("stSaveFirebase");
    const isHidden = area.classList.toggle("hidden");
    saveBtn?.classList.toggle("hidden", isHidden);
    $("stShowFirebase").textContent = isHidden ? "Edit" : "Hide";
    if (!isHidden) {
      try {
        const saved = localStorage.getItem("nktt_firebase_config") || "{}";
        area.value = JSON.stringify(JSON.parse(saved), null, 2);
      } catch { area.value = "{}"; }
    }
  });
  $("stSaveFirebase")?.addEventListener("click", () => {
    const raw = $("stConfigJson")?.value.trim();
    let cfg;
    try { cfg = JSON.parse(raw); } catch { _toast("Invalid JSON.", "error"); return; }
    const required = ["apiKey","authDomain","projectId","storageBucket","messagingSenderId","appId"];
    const missing  = required.filter(k => !cfg[k]);
    if (missing.length) { _toast("Missing: " + missing.join(", "), "error"); return; }
    localStorage.setItem("nktt_firebase_config", JSON.stringify(cfg));
    _toast("Saved — reloading…", "success");
    setTimeout(() => location.reload(), 1200);
  });
  $("stResetConfig")?.addEventListener("click", () => {
    if (!confirm("This will clear Firebase config and Worker URL. You'll need to re-enter them on the setup screen. Continue?")) return;
    localStorage.removeItem("nktt_firebase_config");
    localStorage.removeItem("nktt_worker_url");
    sessionStorage.removeItem("nktt_ok");
    location.reload();
  });

  // Apply saved settings on load
  const savedNick = localStorage.getItem("st_nickname");
  if (savedNick) { const sub = document.querySelector(".logo-sub"); if (sub) sub.textContent = savedNick; }
  const savedColor = localStorage.getItem("st_accentColor");
  if (savedColor && savedColor !== "orange") _applyAccentColor(savedColor);
  const savedDensity = localStorage.getItem("st_density");
  if (savedDensity === "compact") _applyTableDensity("compact");
  _initAutoLogout();
}

// ─── First-Run Setup ─────────────────────────────────────────────────────────
function _showSetup() {
  document.getElementById("loginOverlay")?.classList.add("hidden");
  document.getElementById("setupOverlay")?.classList.remove("hidden");
  document.getElementById("setupError")?.textContent && (document.getElementById("setupError").textContent = "");
}

function _saveSetup() {
  const raw = document.getElementById("setupConfigJson")?.value.trim();
  const url = document.getElementById("setupWorkerUrl")?.value.trim();
  const err = document.getElementById("setupError");

  // Extract the {...} block from any surrounding JS (const firebaseConfig = {...}; etc.)
  let jsonStr = raw.replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, "$1");
  // Convert JS object literal keys (unquoted) to JSON keys (quoted)
  jsonStr = jsonStr.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":');
  // Remove trailing commas before } or ] (not valid JSON)
  jsonStr = jsonStr.replace(/,\s*([}\]])/g, "$1");

  let cfg;
  try { cfg = JSON.parse(jsonStr); } catch {
    err.textContent = "Invalid format — paste the Firebase config object from Project Settings → Your apps → Config.";
    return;
  }
  const required = ["apiKey","authDomain","projectId","storageBucket","messagingSenderId","appId"];
  const missing  = required.filter(k => !cfg[k]);
  if (missing.length) { err.textContent = "Missing fields: " + missing.join(", "); return; }

  localStorage.setItem("nktt_firebase_config", JSON.stringify(cfg));
  if (url) localStorage.setItem("nktt_worker_url", url);
  location.reload();
}

// ─── Startup ─────────────────────────────────────────────────────────────────
if (needsSetup) {
  // Show setup screen — no Firebase available yet
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", _showSetup);
  else _showSetup();
  document.getElementById("setupSaveBtn")?.addEventListener("click", _saveSetup);
  document.getElementById("setupConfigJson")?.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.ctrlKey) _saveSetup(); });
} else {
  // Normal login flow
  (function attachLoginListeners() {
    try {
      const loginBtn  = document.getElementById("loginBtn");
      const loginPw   = document.getElementById("loginPassword");
      const logoutBtn = document.getElementById("logoutBtn");
      if (loginBtn)  loginBtn.addEventListener("click", _handleLogin);
      if (loginPw)   loginPw.addEventListener("keydown", (e) => { if (e.key === "Enter") _handleLogin(); });
      if (logoutBtn) logoutBtn.addEventListener("click", () => {
        sessionStorage.removeItem("nktt_ok");
        clearInterval(priceInterval);
        location.reload();
      });
    } catch(e) { console.error("Login listener error:", e); }
  })();

  // Auto-login if session exists
  try {
    if (sessionStorage.getItem("nktt_ok")) _showApp();
  } catch(e) { console.error("Session check error:", e); }
}

// ─── Formatters ───────────────────────────────────────────────────────────────
function _fmt(val) {
  if (val === null || val === undefined || isNaN(val)) return "–";
  return "₹" + parseFloat(val).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function _fmtPct(val) {
  if (val === null || val === undefined || isNaN(val)) return "–";
  return (val >= 0 ? "+" : "") + parseFloat(val).toFixed(2) + "%";
}

function _fmtDate(str) {
  if (!str) return "–";
  const [y, m, d] = str.split("-");
  return d + "/" + m + "/" + y.slice(2);
}

// DD/MM/YYYY ↔ YYYY-MM-DD helpers for text date inputs
function _todayDMY() {
  const n = new Date();
  return String(n.getDate()).padStart(2,"0") + "/" +
         String(n.getMonth()+1).padStart(2,"0") + "/" + n.getFullYear();
}
function _dmyToYMD(str) {
  if (!str || str.length < 8) return "";
  const [d, m, y] = str.split("/");
  if (!d || !m || !y || y.length < 4) return "";
  return y + "-" + m.padStart(2,"0") + "-" + d.padStart(2,"0");
}
function _ymdToDMY(str) {
  if (!str) return "";
  const [y, m, d] = str.split("-");
  return d + "/" + m + "/" + y;
}
function _autoSlashDate(input) {
  input.addEventListener("input", () => {
    let v = input.value.replace(/\D/g, "").slice(0, 8);
    if (v.length > 4) v = v.slice(0,2) + "/" + v.slice(2,4) + "/" + v.slice(4);
    else if (v.length > 2) v = v.slice(0,2) + "/" + v.slice(2);
    input.value = v;
  });
}

function _daysHeldLabel(trade) {
  if (!trade.buyDate) return "–";
  const end = trade.status === "closed" && trade.sellDate ? trade.sellDate : new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return Math.floor((new Date(end) - new Date(trade.buyDate)) / 86400000) + "d";
}

function _daysHeldCell(trade) {
  if (!trade.buyDate) return '<span class="dash-val">–</span>';
  const todayIST = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const endDate = trade.status === "closed" && trade.sellDate ? trade.sellDate : todayIST;
  const days = Math.floor((new Date(endDate) - new Date(trade.buyDate)) / 86400000);
  const label = days + "d";
  if (trade.status === "closed") {
    return '<span class="days-held">' + label + '</span>';
  }
  const cls = days > 14 ? "days-warn" : days > 10 ? "days-caution" : "days-ok";
  return '<span class="days-held ' + cls + '">' + label + '</span>' +
    '<button class="btn-del" data-id="' + trade.id + '" title="Delete">✕</button>';
}

// ─── PWA Install Prompt ───────────────────────────────────────────────────────
let _pwaPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  _pwaPrompt = e;
  // Don't show if user dismissed before
  if (sessionStorage.getItem("pwaDismissed")) return;
  // Show banner after 2s so it doesn't interrupt login
  setTimeout(() => {
    $("pwaInstallBanner")?.classList.remove("hidden");
  }, 2000);
});

$("pwaInstallBtn")?.addEventListener("click", async () => {
  if (!_pwaPrompt) return;
  $("pwaInstallBanner")?.classList.add("hidden");
  _pwaPrompt.prompt();
  const { outcome } = await _pwaPrompt.userChoice;
  if (outcome === "accepted") {
    _toast("App installed! Launch from your home screen.", "success");
  }
  _pwaPrompt = null;
});

$("pwaDismissBtn")?.addEventListener("click", () => {
  $("pwaInstallBanner")?.classList.add("hidden");
  sessionStorage.setItem("pwaDismissed", "1");
});

// ─── PWA Shortcut URL — ?page=<name> ─────────────────────────────────────────
// Runs after login to honour shortcut URLs like ?page=intraday
function _applyUrlPage() {
  const params = new URLSearchParams(location.search);
  const page   = params.get("page");
  if (page) _navigateTo(page);
}
