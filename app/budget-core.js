/**
 * Pure date and daily-budget calculation helpers (no DOM dependencies).
 */

export const DEFAULT_SETTINGS = {
  remainder: 1000,
  currency: '$',
  targetMode: 'payday', // 'payday' | 'custom'
  paydayDay: '25', // '1'..'31' | 'last'
  customDate: '',
  includeTargetDay: false,
  autoDeductExpense: true,
  calendarProjection: 'rollover', // 'rollover' | 'steady'
  weekStart: 1, // 1 = Monday, 0 = Sunday
  theme: 'system', // 'system' | 'light' | 'dark'
};

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatDateStr(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function parseDateStr(str) {
  if (typeof str !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function todayDateStr(now = new Date()) {
  return formatDateStr(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function toUtcDayNumber(dateStr) {
  const p = parseDateStr(dateStr);
  if (!p) return NaN;
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86400000);
}

export function dayDiff(fromStr, toStr) {
  return toUtcDayNumber(toStr) - toUtcDayNumber(fromStr);
}

export function addDays(dateStr, delta) {
  const p = parseDateStr(dateStr);
  if (!p) return null;
  const dt = new Date(Date.UTC(p.year, p.month - 1, p.day + delta));
  return formatDateStr(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonths(year, month, delta) {
  const idx = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(idx / 12);
  const newMonth = ((idx % 12) + 12) % 12 + 1;
  return { year: newYear, month: newMonth };
}

export function resolvePaydayForMonth(year, month, paydayDay) {
  const maxDay = daysInMonth(year, month);
  const day = paydayDay === 'last'
    ? maxDay
    : Math.min(Math.max(1, Number(paydayDay) || 1), maxDay);
  return formatDateStr(year, month, day);
}

export function resolveNextPayday(todayStr, paydayDay) {
  const p = parseDateStr(todayStr);
  if (!p) return todayStr;
  const thisMonthPayday = resolvePaydayForMonth(p.year, p.month, paydayDay);
  if (dayDiff(todayStr, thisMonthPayday) > 0) {
    return thisMonthPayday;
  }
  const next = addMonths(p.year, p.month, 1);
  return resolvePaydayForMonth(next.year, next.month, paydayDay);
}

export function resolveTargetDate(settings, todayStr) {
  if (settings.targetMode === 'custom' && parseDateStr(settings.customDate)) {
    return settings.customDate;
  }
  return resolveNextPayday(todayStr, settings.paydayDay);
}

export function calculateBudgetSummary(settings, todayStr, expenses = {}) {
  const remainder = Number.isFinite(Number(settings.remainder)) ? Number(settings.remainder) : 0;
  const targetDate = resolveTargetDate(settings, todayStr);
  const diffToTarget = dayDiff(todayStr, targetDate);

  let daysRemaining = 0;
  let status = 'active';

  if (diffToTarget < 0) {
    daysRemaining = 0;
    status = 'target_passed';
  } else if (diffToTarget === 0) {
    if (settings.includeTargetDay) {
      daysRemaining = 1;
      status = 'active';
    } else {
      daysRemaining = 0;
      status = 'target_today';
    }
  } else {
    daysRemaining = settings.includeTargetDay ? diffToTarget + 1 : diffToTarget;
    status = 'active';
  }

  const endDate = daysRemaining > 0 ? addDays(todayStr, daysRemaining - 1) : null;

  const todayList = Array.isArray(expenses[todayStr]) ? expenses[todayStr] : [];
  const todayDeducted = todayList.reduce(
    (sum, item) => sum + (item.deducted ? Number(item.amount) || 0 : 0),
    0
  );

  const startOfDayRemainder = remainder + todayDeducted;
  const startOfDayDaily = daysRemaining > 0 ? startOfDayRemainder / daysRemaining : remainder;
  const todayAllowance = daysRemaining > 0 ? startOfDayDaily - todayDeducted : remainder;

  let futureSteadyDaily = 0;
  if (daysRemaining > 1) {
    futureSteadyDaily = todayAllowance >= 0
      ? startOfDayDaily
      : remainder / (daysRemaining - 1);
  }

  const tomorrowIfNoMoreToday = daysRemaining > 1 ? remainder / (daysRemaining - 1) : null;

  return {
    remainder,
    todayStr,
    targetDate,
    endDate,
    diffToTarget,
    daysRemaining,
    todayDeducted,
    startOfDayRemainder,
    startOfDayDaily,
    todayAllowance,
    dailyAllowance: todayAllowance,
    futureSteadyDaily,
    tomorrowIfNoMoreToday,
    status,
  };
}

export function formatMoney(amount, currency = '$', compact = false) {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (compact) {
    if (abs >= 10000) {
      return `${sign}${currency}${(abs / 1000).toFixed(1)}k`;
    }
    return `${sign}${currency}${Math.round(abs).toLocaleString()}`;
  }
  return `${sign}${currency}${abs.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildCalendarCells(year, month, weekStart, summary, state, todayStr) {
  const firstDayDate = new Date(year, month - 1, 1);
  const firstDow = firstDayDate.getDay(); // 0=Sun..6=Sat
  const leading = (firstDow - weekStart + 7) % 7;
  const totalDays = daysInMonth(year, month);
  const totalCells = Math.ceil((leading + totalDays) / 7) * 7;

  const gridStart = addDays(formatDateStr(year, month, 1), -leading);
  const projectionMode = state.settings.calendarProjection === 'steady' ? 'steady' : 'rollover';
  const cells = [];

  for (let i = 0; i < totalCells; i++) {
    const dateStr = addDays(gridStart, i);
    const parsed = parseDateStr(dateStr);
    const isCurrentMonth = parsed.year === year && parsed.month === month;
    const isToday = dateStr === todayStr;
    const isTarget = dateStr === summary.targetDate;
    const isPaydayMarker =
      state.settings.targetMode === 'payday' &&
      dateStr === resolvePaydayForMonth(parsed.year, parsed.month, state.settings.paydayDay);

    const offsetFromToday = dayDiff(todayStr, dateStr);
    const inWindow =
      summary.daysRemaining > 0 &&
      offsetFromToday >= 0 &&
      offsetFromToday < summary.daysRemaining;

    const dayExpenses = Array.isArray(state.expenses[dateStr]) ? state.expenses[dateStr] : [];
    const spentTotal = dayExpenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

    let steadyAllowance = null;
    let rolloverAllowance = null;
    let dailyAllowance = null;
    let projectedRemainingAfterDay = null;

    if (inWindow) {
      steadyAllowance = offsetFromToday === 0 ? summary.todayAllowance : summary.futureSteadyDaily;
      rolloverAllowance =
        offsetFromToday === 0
          ? summary.todayAllowance
          : summary.remainder / (summary.daysRemaining - offsetFromToday);
      dailyAllowance = projectionMode === 'steady' ? steadyAllowance : rolloverAllowance;

      projectedRemainingAfterDay =
        offsetFromToday === 0
          ? summary.remainder - Math.max(0, summary.todayAllowance)
          : Math.max(
              0,
              summary.remainder -
                Math.max(0, summary.todayAllowance) -
                summary.futureSteadyDaily * offsetFromToday
            );
    }

    cells.push({
      dateStr,
      day: parsed.day,
      month: parsed.month,
      year: parsed.year,
      isCurrentMonth,
      isToday,
      isTarget,
      isPaydayMarker,
      inWindow,
      offsetFromToday,
      steadyAllowance,
      rolloverAllowance,
      dailyAllowance,
      projectedRemainingAfterDay,
      expenses: dayExpenses,
      spentTotal,
    });
  }

  return cells;
}
