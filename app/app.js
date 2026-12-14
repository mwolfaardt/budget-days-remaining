import {
  DEFAULT_SETTINGS,
  addDays,
  addMonths,
  buildCalendarCells,
  calculateBudgetSummary,
  dayDiff,
  formatMoney,
  parseDateStr,
  resolveNextPayday,
  todayDateStr,
} from './budget-core.js';

const STORAGE_KEY = 'daily_budget_pwa_v1';

let state = loadState();
let currentTodayStr = todayDateStr();
let viewMonth = (() => {
  const p = parseDateStr(currentTodayStr);
  return { year: p.year, month: p.month };
})();
let selectedDayStr = null;
let deferredInstallPrompt = null;
let toastTimer = null;

// --- Storage ---
function loadState() {
  const today = todayDateStr();
  const defaultCustom = addDays(today, 14);
  const fallback = {
    settings: { ...DEFAULT_SETTINGS, customDate: defaultCustom },
    expenses: {},
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        customDate: defaultCustom,
        ...(parsed.settings || {}),
      },
      expenses: parsed.expenses && typeof parsed.expenses === 'object' ? parsed.expenses : {},
    };
  } catch {
    return fallback;
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    showToast('Could not save data locally');
  }
}

// --- Formatting helpers ---
function formatHumanDate(dateStr, options = { weekday: 'short', month: 'short', day: 'numeric' }) {
  const p = parseDateStr(dateStr);
  if (!p) return '—';
  const dt = new Date(p.year, p.month - 1, p.day);
  return dt.toLocaleDateString(undefined, options);
}

function formatMonthYear(year, month) {
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}

function ordinal(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return String(n);
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  switch (num % 10) {
    case 1: return `${num}st`;
    case 2: return `${num}nd`;
    case 3: return `${num}rd`;
    default: return `${num}th`;
  }
}

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2600);
}

// --- Theme ---
function applyTheme() {
  const root = document.documentElement;
  if (state.settings.theme === 'light' || state.settings.theme === 'dark') {
    root.setAttribute('data-theme', state.settings.theme);
  } else {
    root.removeAttribute('data-theme');
  }
}

// --- Tabs ---
function switchTab(tabName) {
  const isCal = tabName === 'calendar';
  document.getElementById('view-calendar').hidden = !isCal;
  document.getElementById('view-settings').hidden = isCal;
  document.getElementById('view-calendar').classList.toggle('is-active', isCal);
  document.getElementById('view-settings').classList.toggle('is-active', !isCal);

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

// --- Payday dropdown setup ---
function populatePaydaySelect() {
  const select = document.getElementById('input-payday-day');
  select.replaceChildren();
  for (let d = 1; d <= 31; d++) {
    const opt = document.createElement('option');
    opt.value = String(d);
    opt.textContent = `${ordinal(d)} of each month`;
    select.appendChild(opt);
  }
  const lastOpt = document.createElement('option');
  lastOpt.value = 'last';
  lastOpt.textContent = 'Last day of each month';
  select.appendChild(lastOpt);
}

// --- Render Summary & Calendar ---
function renderAll() {
  currentTodayStr = todayDateStr();
  applyTheme();
  const summary = calculateBudgetSummary(state.settings, currentTodayStr, state.expenses);
  renderHero(summary);
  renderCalendar(summary);
  syncSettingsForm(summary);
}

function renderHero(summary) {
  const cur = state.settings.currency;
  const heroEyebrow = document.getElementById('hero-eyebrow');
  const heroAmount = document.getElementById('hero-daily-amount');
  const heroUnit = document.getElementById('hero-unit');

  heroEyebrow.textContent = summary.todayDeducted > 0
    ? 'Left to Spend Today'
    : 'Daily Spending Allowance';
  heroAmount.textContent = formatMoney(summary.todayAllowance, cur);
  heroAmount.classList.toggle('is-negative', summary.todayAllowance < 0);
  heroUnit.textContent = summary.todayDeducted > 0 ? 'today' : '/ day';

  const formulaEl = document.getElementById('hero-formula');
  if (summary.daysRemaining > 0) {
    const tomorrowHint = summary.tomorrowIfNoMoreToday !== null
      ? ` · Spend ${summary.todayDeducted > 0 ? 'no more' : `${cur}0`} today → ${formatMoney(summary.tomorrowIfNoMoreToday, cur)}/day tomorrow`
      : '';
    if (summary.todayDeducted > 0) {
      formulaEl.textContent = `Base pace: ${formatMoney(summary.startOfDayDaily, cur)}/day (spent ${formatMoney(summary.todayDeducted, cur)} today)${tomorrowHint}`;
    } else {
      formulaEl.textContent = `${formatMoney(summary.remainder, cur)} ÷ ${summary.daysRemaining} ${summary.daysRemaining === 1 ? 'day' : 'days'} = ${formatMoney(summary.todayAllowance, cur)}/day${tomorrowHint}`;
    }
  } else if (summary.status === 'target_today') {
    formulaEl.textContent = 'Target date reached today';
  } else {
    formulaEl.textContent = 'Target date has passed — set a new date in Settings';
  }

  const alertEl = document.getElementById('hero-alert');
  alertEl.classList.remove('is-danger');
  if (summary.status === 'target_passed') {
    alertEl.hidden = false;
    alertEl.classList.add('is-danger');
    alertEl.textContent = `Target date (${formatHumanDate(summary.targetDate, { month: 'short', day: 'numeric', year: 'numeric' })}) is in the past. Open Settings to pick a new target date.`;
  } else if (summary.status === 'target_today') {
    alertEl.hidden = false;
    alertEl.textContent = `Today is your target date! Full remaining balance (${formatMoney(summary.remainder, cur)}) is shown.`;
  } else if (summary.remainder < 0) {
    alertEl.hidden = false;
    alertEl.classList.add('is-danger');
    alertEl.textContent = `Your remainder is negative (${formatMoney(summary.remainder, cur)}). Adjust your remainder or target date.`;
  } else {
    alertEl.hidden = true;
  }

  document.getElementById('stat-remainder').textContent = formatMoney(summary.remainder, cur);

  const todayExpenses = Array.isArray(state.expenses[currentTodayStr])
    ? state.expenses[currentTodayStr]
    : [];
  const spentToday = todayExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  document.getElementById('stat-spent-today').textContent =
    spentToday > 0 ? `Spent today: ${formatMoney(spentToday, cur)}` : 'Tap to adjust';

  document.getElementById('stat-days').textContent =
    `${summary.daysRemaining} ${summary.daysRemaining === 1 ? 'day' : 'days'}`;

  document.getElementById('stat-range').textContent =
    summary.endDate
      ? `${formatHumanDate(currentTodayStr, { month: 'short', day: 'numeric' })} – ${formatHumanDate(summary.endDate, { month: 'short', day: 'numeric' })}`
      : '—';

  document.getElementById('stat-target').textContent = formatHumanDate(summary.targetDate, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const modeHint = state.settings.targetMode === 'payday'
    ? `Payday (${state.settings.paydayDay === 'last' ? 'Last day' : ordinal(state.settings.paydayDay)})`
    : 'Custom target date';
  document.getElementById('stat-target-mode').textContent = modeHint;
  document.getElementById('header-subtitle').textContent =
    summary.daysRemaining > 0
      ? `${summary.daysRemaining}d left until ${formatHumanDate(summary.targetDate, { month: 'short', day: 'numeric' })}`
      : 'Daily spend planner';
}

function renderCalendar(summary) {
  document.getElementById('calendar-month-label').textContent = formatMonthYear(
    viewMonth.year,
    viewMonth.month
  );

  const weekStart = Number(state.settings.weekStart) === 0 ? 0 : 1;
  const weekdayNames = weekStart === 1
    ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const weekdaysEl = document.getElementById('calendar-weekdays');
  weekdaysEl.replaceChildren();
  for (const name of weekdayNames) {
    const div = document.createElement('div');
    div.className = 'weekday-cell';
    div.textContent = name;
    weekdaysEl.appendChild(div);
  }

  const cells = buildCalendarCells(
    viewMonth.year,
    viewMonth.month,
    weekStart,
    summary,
    state,
    currentTodayStr
  );

  const gridEl = document.getElementById('calendar-grid');
  gridEl.replaceChildren();
  const cur = state.settings.currency;
  const isCompact = window.innerWidth < 560;

  for (const cell of cells) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'day-cell';
    if (!cell.isCurrentMonth) btn.classList.add('is-outside');
    if (cell.inWindow) btn.classList.add('is-in-window');
    if (cell.isToday) btn.classList.add('is-today');
    if (cell.isTarget || cell.isPaydayMarker) btn.classList.add('is-target');

    btn.setAttribute(
      'aria-label',
      `${formatHumanDate(cell.dateStr, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}${
        cell.inWindow ? `, daily allowance ${formatMoney(cell.dailyAllowance, cur)}` : ''
      }`
    );

    const top = document.createElement('div');
    top.className = 'day-top';

    const numSpan = document.createElement('span');
    numSpan.className = 'day-num';
    numSpan.textContent = String(cell.day);
    top.appendChild(numSpan);

    if (cell.isTarget) {
      const tag = document.createElement('span');
      tag.className = 'day-tag';
      tag.textContent = state.settings.targetMode === 'payday' ? 'Payday' : 'Target';
      top.appendChild(tag);
    } else if (cell.isPaydayMarker) {
      const tag = document.createElement('span');
      tag.className = 'day-tag';
      tag.textContent = 'Payday';
      top.appendChild(tag);
    } else if (cell.isToday) {
      const tag = document.createElement('span');
      tag.className = 'day-tag is-today-tag';
      tag.textContent = 'Today';
      top.appendChild(tag);
    }

    btn.appendChild(top);

    const metrics = document.createElement('div');
    metrics.className = 'day-metrics';

    if (cell.inWindow) {
      const allow = document.createElement('span');
      allow.className = 'day-allowance';
      if (cell.dailyAllowance < 0) allow.classList.add('is-negative');
      allow.textContent = formatMoney(cell.dailyAllowance, cur, isCompact);
      metrics.appendChild(allow);
    }

    if (cell.spentTotal > 0) {
      const spent = document.createElement('span');
      spent.className = 'day-spent';
      if (cell.inWindow && cell.spentTotal <= cell.dailyAllowance) {
        spent.classList.add('is-under');
      }
      spent.textContent = `-${formatMoney(cell.spentTotal, cur, isCompact)}`;
      metrics.appendChild(spent);
    }

    btn.appendChild(metrics);
    btn.addEventListener('click', () => openDayModal(cell.dateStr));
    gridEl.appendChild(btn);
  }
}

// --- Settings Synchronization ---
function syncSettingsForm(summary) {
  const s = state.settings;
  const remInput = document.getElementById('input-remainder');
  if (document.activeElement !== remInput) {
    remInput.value = String(s.remainder);
  }
  document.getElementById('currency-prefix').textContent = s.currency.trim();
  document.getElementById('input-currency').value = s.currency;
  document.getElementById('input-payday-day').value = String(s.paydayDay);
  document.getElementById('input-custom-date').value = s.customDate || summary.targetDate;
  document.getElementById('input-include-target').checked = Boolean(s.includeTargetDay);
  document.getElementById('input-auto-deduct').checked = Boolean(s.autoDeductExpense);
  document.getElementById('input-week-start').value = String(s.weekStart);
  const projMode = s.calendarProjection === 'steady' ? 'steady' : 'rollover';
  document.getElementById('input-projection').value = projMode;
  document.querySelectorAll('.proj-btn[data-projection]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.projection === projMode);
  });
  document.getElementById('input-theme').value = s.theme;

  const isPayday = s.targetMode === 'payday';
  document.getElementById('panel-payday').hidden = !isPayday;
  document.getElementById('panel-custom').hidden = isPayday;

  document.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
    const active = btn.dataset.mode === s.targetMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-checked', String(active));
  });

  const nextPayday = resolveNextPayday(currentTodayStr, s.paydayDay);
  const paydayDiff = dayDiff(currentTodayStr, nextPayday);
  document.getElementById('payday-preview').textContent =
    `Next payday: ${formatHumanDate(nextPayday, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} (${paydayDiff} days away)`;

  if (parseDateStr(s.customDate)) {
    const cDiff = dayDiff(currentTodayStr, s.customDate);
    const label = cDiff > 0 ? `${cDiff} days away` : cDiff === 0 ? 'Today' : `${Math.abs(cDiff)} days ago`;
    document.getElementById('custom-date-preview').textContent =
      `Target: ${formatHumanDate(s.customDate, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} (${label})`;
  } else {
    document.getElementById('custom-date-preview').textContent = 'Select a target date';
  }
}

// --- Modals ---
function openDayModal(dateStr) {
  selectedDayStr = dateStr;
  const summary = calculateBudgetSummary(state.settings, currentTodayStr, state.expenses);
  const cur = state.settings.currency;
  const diff = dayDiff(currentTodayStr, dateStr);
  const inWindow = summary.daysRemaining > 0 && diff >= 0 && diff < summary.daysRemaining;

  const badgeEl = document.getElementById('day-modal-badge');
  if (dateStr === summary.targetDate) {
    badgeEl.textContent = state.settings.targetMode === 'payday' ? 'Payday / Target' : 'Target Date';
  } else if (diff === 0) {
    badgeEl.textContent = 'Today';
  } else if (diff === 1) {
    badgeEl.textContent = 'Tomorrow';
  } else if (diff > 1) {
    badgeEl.textContent = `In ${diff} days`;
  } else {
    badgeEl.textContent = `${Math.abs(diff)} ${Math.abs(diff) === 1 ? 'day' : 'days'} ago`;
  }

  document.getElementById('day-modal-title').textContent = formatHumanDate(dateStr, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const summaryBox = document.getElementById('day-modal-summary');
  summaryBox.replaceChildren();

  const addLine = (label, value) => {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.justifyContent = 'space-between';
    row.style.gap = '12px';
    const l = document.createElement('span');
    l.style.color = 'var(--text-muted)';
    l.textContent = label;
    const v = document.createElement('strong');
    v.textContent = value;
    row.append(l, v);
    summaryBox.appendChild(row);
  };

  if (inWindow) {
    if (diff === 0) {
      addLine(
        summary.todayDeducted > 0 ? 'Left to Spend Today' : "Today's Allowance",
        formatMoney(summary.todayAllowance, cur)
      );
      if (summary.todayDeducted > 0) {
        addLine('Start-of-Day Pace', formatMoney(summary.startOfDayDaily, cur));
      }
      if (summary.tomorrowIfNoMoreToday !== null) {
        addLine('Tomorrow if no more spent today', `${formatMoney(summary.tomorrowIfNoMoreToday, cur)}/day`);
      }
    } else {
      const daysLeftThen = summary.daysRemaining - diff;
      const rolloverAmount = summary.remainder / daysLeftThen;
      addLine(`If ${cur}0 spent before then (${daysLeftThen}d left)`, `${formatMoney(rolloverAmount, cur)}/day`);
      addLine('Even Daily Pace', `${formatMoney(summary.futureSteadyDaily, cur)}/day`);
      const projectedAfter = Math.max(
        0,
        summary.remainder - Math.max(0, summary.todayAllowance) - summary.futureSteadyDaily * diff
      );
      addLine('Projected Remainder After Day (Even Pace)', formatMoney(projectedAfter, cur));
    }
  } else if (dateStr === summary.targetDate) {
    addLine('Target Status', state.settings.targetMode === 'payday' ? 'Payday' : 'Target reached');
    addLine('Current Remainder Left', formatMoney(summary.remainder, cur));
  } else {
    addLine('Budget Window', diff < 0 ? 'Past date' : 'After target date');
  }

  renderDayExpensesList(dateStr);

  document.getElementById('day-spend-amount').value = '';
  document.getElementById('day-spend-note').value = '';
  document.getElementById('set-target-this-day-btn').hidden = diff < 0;

  document.getElementById('day-modal').showModal();
}

function renderDayExpensesList(dateStr) {
  const listEl = document.getElementById('day-expenses-list');
  listEl.replaceChildren();
  const items = Array.isArray(state.expenses[dateStr]) ? state.expenses[dateStr] : [];
  const cur = state.settings.currency;

  if (items.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'field-help';
    empty.textContent = 'No spending logged on this day.';
    listEl.appendChild(empty);
    return;
  }

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'expense-item';

    const left = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = formatMoney(item.amount, cur);
    left.appendChild(title);

    if (item.note) {
      const note = document.createElement('span');
      note.style.color = 'var(--text-muted)';
      note.textContent = ` · ${item.note}`;
      left.appendChild(note);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'expense-del';
    del.textContent = 'Remove';
    del.addEventListener('click', () => removeExpense(dateStr, item.id));

    li.append(left, del);
    listEl.appendChild(li);
  }
}

function addExpense(dateStr, amount, note, deductFromRemainder) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0 || !parseDateStr(dateStr)) return;

  if (!Array.isArray(state.expenses[dateStr])) {
    state.expenses[dateStr] = [];
  }
  state.expenses[dateStr].push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    amount: Math.round(num * 100) / 100,
    note: String(note || '').trim(),
    deducted: Boolean(deductFromRemainder),
  });

  if (deductFromRemainder) {
    state.settings.remainder = Math.round((Number(state.settings.remainder) - num) * 100) / 100;
  }

  saveState();
  renderAll();
}

function removeExpense(dateStr, id) {
  const items = state.expenses[dateStr];
  if (!Array.isArray(items)) return;
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return;

  const [removed] = items.splice(idx, 1);
  if (items.length === 0) delete state.expenses[dateStr];

  if (removed.deducted) {
    state.settings.remainder =
      Math.round((Number(state.settings.remainder) + Number(removed.amount)) * 100) / 100;
  }

  saveState();
  renderAll();
  if (selectedDayStr === dateStr && document.getElementById('day-modal').open) {
    openDayModal(dateStr);
  }
  showToast('Spend removed');
}

// --- Event Wiring ---
function bindEvents() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('stat-target-btn').addEventListener('click', () => switchTab('settings'));

  document.getElementById('prev-month-btn').addEventListener('click', () => {
    viewMonth = addMonths(viewMonth.year, viewMonth.month, -1);
    renderAll();
  });

  document.getElementById('next-month-btn').addEventListener('click', () => {
    viewMonth = addMonths(viewMonth.year, viewMonth.month, 1);
    renderAll();
  });

  document.getElementById('today-btn').addEventListener('click', () => {
    const p = parseDateStr(todayDateStr());
    viewMonth = { year: p.year, month: p.month };
    renderAll();
  });

  document.querySelectorAll('.proj-btn[data-projection]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.calendarProjection = btn.dataset.projection;
      saveState();
      renderAll();
    });
  });

  // Quick balance modal
  const openBalanceModal = () => {
    document.getElementById('quick-balance-prefix').textContent = state.settings.currency.trim();
    document.getElementById('quick-balance-input').value = String(state.settings.remainder);
    document.getElementById('balance-modal').showModal();
  };
  document.getElementById('quick-balance-btn').addEventListener('click', openBalanceModal);
  document.getElementById('stat-remainder-btn').addEventListener('click', openBalanceModal);

  document.getElementById('balance-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const val = Number(document.getElementById('quick-balance-input').value);
    if (!Number.isFinite(val)) return;
    state.settings.remainder = Math.round(val * 100) / 100;
    saveState();
    renderAll();
    document.getElementById('balance-modal').close();
    showToast('Remainder updated');
  });

  // Quick spend modal
  document.getElementById('quick-spend-btn').addEventListener('click', () => {
    document.getElementById('quick-spend-prefix').textContent = state.settings.currency.trim();
    document.getElementById('quick-spend-amount').value = '';
    document.getElementById('quick-spend-date').value = todayDateStr();
    document.getElementById('quick-spend-note').value = '';
    document.getElementById('quick-spend-deduct').checked = Boolean(state.settings.autoDeductExpense);
    document.getElementById('spend-modal').showModal();
  });

  document.getElementById('quick-spend-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const amount = Number(document.getElementById('quick-spend-amount').value);
    const dateStr = document.getElementById('quick-spend-date').value;
    const note = document.getElementById('quick-spend-note').value;
    const deduct = document.getElementById('quick-spend-deduct').checked;
    if (!Number.isFinite(amount) || amount <= 0 || !parseDateStr(dateStr)) return;
    addExpense(dateStr, amount, note, deduct);
    document.getElementById('spend-modal').close();
    showToast('Spend logged');
  });

  // Day modal spend form
  document.getElementById('day-spend-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!selectedDayStr) return;
    const amount = Number(document.getElementById('day-spend-amount').value);
    const note = document.getElementById('day-spend-note').value;
    if (!Number.isFinite(amount) || amount <= 0) return;
    addExpense(selectedDayStr, amount, note, state.settings.autoDeductExpense);
    openDayModal(selectedDayStr);
    showToast('Spend logged');
  });

  document.getElementById('set-target-this-day-btn').addEventListener('click', () => {
    if (!selectedDayStr) return;
    state.settings.targetMode = 'custom';
    state.settings.customDate = selectedDayStr;
    saveState();
    renderAll();
    document.getElementById('day-modal').close();
    showToast(`Target date set to ${formatHumanDate(selectedDayStr)}`);
  });

  // Close modal buttons & backdrop clicks
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).close();
    });
  });

  document.querySelectorAll('dialog.modal').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

  // Settings form listeners
  document.getElementById('input-remainder').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (e.target.value !== '' && Number.isFinite(val)) {
      state.settings.remainder = Math.round(val * 100) / 100;
      saveState();
      renderAll();
    }
  });

  document.getElementById('input-currency').addEventListener('change', (e) => {
    state.settings.currency = e.target.value;
    saveState();
    renderAll();
  });

  document.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.targetMode = btn.dataset.mode;
      saveState();
      renderAll();
    });
  });

  document.getElementById('input-payday-day').addEventListener('change', (e) => {
    state.settings.paydayDay = e.target.value;
    saveState();
    renderAll();
  });

  document.getElementById('input-custom-date').addEventListener('change', (e) => {
    if (parseDateStr(e.target.value)) {
      state.settings.customDate = e.target.value;
      saveState();
      renderAll();
    }
  });

  document.getElementById('input-include-target').addEventListener('change', (e) => {
    state.settings.includeTargetDay = e.target.checked;
    saveState();
    renderAll();
  });

  document.getElementById('input-auto-deduct').addEventListener('change', (e) => {
    state.settings.autoDeductExpense = e.target.checked;
    saveState();
  });

  document.getElementById('input-week-start').addEventListener('change', (e) => {
    state.settings.weekStart = Number(e.target.value);
    saveState();
    renderAll();
  });

  document.getElementById('input-projection').addEventListener('change', (e) => {
    state.settings.calendarProjection = e.target.value;
    saveState();
    renderAll();
  });

  document.getElementById('input-theme').addEventListener('change', (e) => {
    state.settings.theme = e.target.value;
    saveState();
    renderAll();
  });

  // Export / Import / Reset
  document.getElementById('export-btn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daily-budget-backup-${todayDateStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  });

  document.getElementById('import-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.settings) {
        throw new Error('Invalid format');
      }
      state = {
        settings: { ...DEFAULT_SETTINGS, ...parsed.settings },
        expenses: parsed.expenses && typeof parsed.expenses === 'object' ? parsed.expenses : {},
      };
      saveState();
      renderAll();
      showToast('Backup imported');
    } catch {
      showToast('Invalid backup JSON file');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('reset-btn').addEventListener('click', () => {
    if (!window.confirm('Reset all budget settings and logged expenses?')) return;
    localStorage.removeItem(STORAGE_KEY);
    state = loadState();
    renderAll();
    showToast('Data reset');
  });

  // Responsive re-render for compact/full cell labels
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => renderAll(), 150);
  });

  // Refresh if date rolls over while app stays open
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && todayDateStr() !== currentTodayStr) {
      renderAll();
    }
  });
  setInterval(() => {
    if (todayDateStr() !== currentTodayStr) renderAll();
  }, 60_000);
}

// --- PWA Install & Service Worker ---
function setupPWA() {
  const installBtn = document.getElementById('install-btn');
  const statusEl = document.getElementById('pwa-status');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    showToast('App installed!');
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        statusEl.textContent = reg.active
          ? 'Offline mode active (Service Worker ready).'
          : 'Offline mode enabled.';
      })
      .catch(() => {
        statusEl.textContent = 'Running without Service Worker (requires HTTPS or localhost).';
      });
  } else {
    statusEl.textContent = 'Service Workers are not supported in this browser.';
  }
}

// --- Init ---
populatePaydaySelect();
bindEvents();
setupPWA();
renderAll();
