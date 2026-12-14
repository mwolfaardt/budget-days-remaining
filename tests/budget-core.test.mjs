import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  addDays,
  buildCalendarCells,
  calculateBudgetSummary,
  dayDiff,
  resolveNextPayday,
  resolvePaydayForMonth,
} from '../app/budget-core.js';

test('dayDiff computes exact integer days across month/year/leap boundaries', () => {
  assert.equal(dayDiff('2026-12-14', '2026-12-25'), 11);
  assert.equal(dayDiff('2026-12-25', '2027-01-05'), 11);
  assert.equal(dayDiff('2024-02-28', '2024-03-01'), 2); // 2024 is leap year
  assert.equal(dayDiff('2025-02-28', '2025-03-01'), 1); // 2025 is non-leap
});

test('addDays handles month/year transitions cleanly', () => {
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
});

test('resolvePaydayForMonth clamps 31st and resolves last day', () => {
  assert.equal(resolvePaydayForMonth(2026, 2, '31'), '2026-02-28');
  assert.equal(resolvePaydayForMonth(2024, 2, '31'), '2024-02-29');
  assert.equal(resolvePaydayForMonth(2026, 11, 'last'), '2026-11-30');
});

test('resolveNextPayday picks current month when payday is ahead, next month when today is payday or past', () => {
  assert.equal(resolveNextPayday('2026-12-14', '25'), '2026-12-25');
  assert.equal(resolveNextPayday('2026-12-25', '25'), '2027-01-25');
  assert.equal(resolveNextPayday('2026-12-26', '25'), '2027-01-25');
});

test('calculateBudgetSummary divides remainder across days remaining before target date', () => {
  const summary = calculateBudgetSummary(
    { ...DEFAULT_SETTINGS, remainder: 1100, targetMode: 'payday', paydayDay: '25', includeTargetDay: false },
    '2026-12-14'
  );
  assert.equal(summary.targetDate, '2026-12-25');
  assert.equal(summary.daysRemaining, 11);
  assert.equal(summary.endDate, '2026-12-24');
  assert.equal(summary.dailyAllowance, 100);
  assert.equal(summary.status, 'active');
});

test('calculateBudgetSummary supports includeTargetDay and custom target date', () => {
  const summary = calculateBudgetSummary(
    {
      ...DEFAULT_SETTINGS,
      remainder: 1200,
      targetMode: 'custom',
      customDate: '2026-12-25',
      includeTargetDay: true,
    },
    '2026-12-14'
  );
  assert.equal(summary.daysRemaining, 12);
  assert.equal(summary.endDate, '2026-12-25');
  assert.equal(summary.dailyAllowance, 100);
});

test('calculateBudgetSummary handles target date today or passed', () => {
  const todayTarget = calculateBudgetSummary(
    { ...DEFAULT_SETTINGS, remainder: 250, targetMode: 'custom', customDate: '2026-12-14', includeTargetDay: false },
    '2026-12-14'
  );
  assert.equal(todayTarget.status, 'target_today');
  assert.equal(todayTarget.daysRemaining, 0);
  assert.equal(todayTarget.dailyAllowance, 250);

  const passedTarget = calculateBudgetSummary(
    { ...DEFAULT_SETTINGS, remainder: 250, targetMode: 'custom', customDate: '2026-12-10' },
    '2026-12-14'
  );
  assert.equal(passedTarget.status, 'target_passed');
  assert.equal(passedTarget.daysRemaining, 0);
});

test('buildCalendarCells marks today, budget window, target date, and rollover vs steady projections', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    remainder: 500,
    targetMode: 'custom',
    customDate: '2026-12-19',
    includeTargetDay: false,
    calendarProjection: 'rollover',
  };
  const state = {
    settings,
    expenses: {
      '2026-12-14': [{ id: '1', amount: 25, note: 'Lunch', deducted: true }],
    },
  };
  // Start-of-day remainder = 500 + 25 = 525 across 5 days -> 105/day pace; 105 - 25 = 80 left today
  const summary = calculateBudgetSummary(settings, '2026-12-14', state.expenses);
  assert.equal(summary.startOfDayDaily, 105);
  assert.equal(summary.todayAllowance, 80);
  assert.equal(summary.tomorrowIfNoMoreToday, 125); // 500 / 4

  const rolloverCells = buildCalendarCells(2026, 12, 1, summary, state, '2026-12-14');
  assert.equal(rolloverCells.length % 7, 0);

  const dec14 = rolloverCells.find((c) => c.dateStr === '2026-12-14');
  const dec15 = rolloverCells.find((c) => c.dateStr === '2026-12-15');
  const dec18 = rolloverCells.find((c) => c.dateStr === '2026-12-18');
  const dec19 = rolloverCells.find((c) => c.dateStr === '2026-12-19');

  assert.equal(dec14.isToday, true);
  assert.equal(dec14.inWindow, true);
  assert.equal(dec14.dailyAllowance, 80);
  assert.equal(dec14.spentTotal, 25);

  // If $0 more is spent, Dec 15 = 500 / 4 = 125, Dec 18 = 500 / 1 = 500
  assert.equal(dec15.dailyAllowance, 125);
  assert.equal(dec18.inWindow, true);
  assert.equal(dec18.dailyAllowance, 500);
  assert.equal(dec18.projectedRemainingAfterDay, 0);

  // Steady mode keeps equal daily pace (105/day) for future days
  const steadyState = { ...state, settings: { ...settings, calendarProjection: 'steady' } };
  const steadyCells = buildCalendarCells(2026, 12, 1, summary, steadyState, '2026-12-14');
  assert.equal(steadyCells.find((c) => c.dateStr === '2026-12-14').dailyAllowance, 80);
  assert.equal(steadyCells.find((c) => c.dateStr === '2026-12-15').dailyAllowance, 105);
  assert.equal(steadyCells.find((c) => c.dateStr === '2026-12-18').dailyAllowance, 105);

  assert.equal(dec19.isTarget, true);
  assert.equal(dec19.inWindow, false);
});

test('calculateBudgetSummary rebalances future steady pace when today overspends', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    remainder: 400, // started day with 600 (600 / 5 = 120/day), spent 200 today -> 400 left
    targetMode: 'custom',
    customDate: '2026-12-19',
    includeTargetDay: false,
  };
  const expenses = {
    '2026-12-14': [{ id: '1', amount: 200, note: 'Shoes', deducted: true }],
  };
  const summary = calculateBudgetSummary(settings, '2026-12-14', expenses);
  assert.equal(summary.todayAllowance, -80);
  assert.equal(summary.futureSteadyDaily, 100); // 400 / 4 remaining days
});
