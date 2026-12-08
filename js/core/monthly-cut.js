import {
  addDays,
  daysBetweenDates,
  isDateInRange,
  isValidDateString
} from './dates.js';
import { sum } from './format.js';
import { buildSupplyRows, proratedExpenseAmount } from './weekly-cut.js';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isValidMonthString(value) {
  return typeof value === 'string' && MONTH_RE.test(value);
}

/**
 * '2026-11' → { start: '2026-11-01', end: '2026-11-30' }
 */
export function monthRange(monthString) {
  if (!isValidMonthString(monthString)) {
    throw new Error(`Mes inválido: ${monthString}`);
  }
  const [year, month] = monthString.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const pad = (value) => String(value).padStart(2, '0');
  return {
    start: `${year}-${pad(month)}-01`,
    end: `${year}-${pad(month)}-${pad(lastDay)}`
  };
}

/**
 * '2026-11' con delta −1 → '2026-10'. Sirve para comparar contra el mes
 * anterior.
 */
export function shiftMonth(monthString, delta) {
  if (!isValidMonthString(monthString)) {
    throw new Error(`Mes inválido: ${monthString}`);
  }
  const [year, month] = monthString.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  const pad = (value) => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}`;
}

/**
 * Valida que un rango de corte tenga fechas de calendario válidas y en
 * orden. Los mensajes son los que verá el usuario en la vista.
 */
export function assertValidCutRange(start, end) {
  if (!isValidDateString(start) || !isValidDateString(end)) {
    throw new Error(`Rango de corte inválido: ${start} → ${end}`);
  }
  if (start > end) {
    throw new Error(
      `El inicio del corte (${start}) no puede ser posterior al fin (${end}).`
    );
  }
}

/**
 * Periodo anterior de la misma duración, pegado al actual:
 * si el corte va del 8 de diciembre al 7 de enero, el anterior es
 * del 8 de noviembre al 7 de diciembre. Sirve para comparar cortes
 * con fecha libre.
 */
export function previousRange(start, end) {
  assertValidCutRange(start, end);
  const lengthDays = daysBetweenDates(start, end) + 1;
  const previousEnd = addDays(start, -1);
  const previousStart = addDays(previousEnd, -(lengthDays - 1));
  return { start: previousStart, end: previousEnd };
}

/**
 * ¿El rango es exactamente un mes de calendario? Sirve para decidir si la
 * comparación va contra el mes de calendario anterior (comportamiento de
 * siempre) o contra el periodo previo de la misma duración.
 */
export function isCalendarMonthRange(start, end) {
  if (!isValidDateString(start) || !isValidDateString(end)) return false;
  const month = start.slice(0, 7);
  try {
    const range = monthRange(month);
    return range.start === start && range.end === end;
  } catch {
    return false;
  }
}

/**
 * Corte por rango de fechas libre: la misma lógica del corte mensual pero
 * con cualquier inicio y fin. Así el negocio puede partir el conteo en la
 * fecha en que hizo el corte físico (por ejemplo del 8 de diciembre al 7
 * de enero) sin estar amarrado al mes de calendario.
 *
 * `month` es opcional: se usa para buscar la meta del periodo; si no viene
 * se toma el mes de la fecha inicial.
 */
export function buildRangeCut({
  start,
  end,
  month,
  supplies,
  purchases,
  sales,
  expenses,
  counts,
  wastes = []
}) {
  assertValidCutRange(start, end);
  const effectiveMonth = isValidMonthString(month)
    ? month
    : start.slice(0, 7);

  const rangeSales = sales.filter((sale) => isDateInRange(sale.date, start, end));
  const rangePurchases = purchases.filter((purchase) =>
    isDateInRange(purchase.date, start, end)
  );
  const rangeRegisteredExpenses = expenses.filter((expense) =>
    isDateInRange(expense.date, start, end)
  );

  const rangeExpenses = expenses
    .map((expense) => ({
      ...expense,
      proratedAmount: proratedExpenseAmount(expense, start, end)
    }))
    .filter((expense) => expense.proratedAmount > 0);
  const operatingExpenses = rangeExpenses.filter(
    (expense) => expense.category !== 'owner'
  );
  const rangeFixedExpenses = operatingExpenses.filter(
    (expense) => expense.category === 'fixed'
  );
  const rangeVariableExpenses = operatingExpenses.filter(
    (expense) => expense.category !== 'fixed'
  );
  const ownerWithdrawalRecords = rangeExpenses.filter(
    (expense) => expense.category === 'owner'
  );

  const rows = buildSupplyRows({
    supplies,
    purchases,
    counts,
    wastes,
    rangeStart: start,
    rangeEnd: end,
    // En un corte largo es normal que el conteo inicial tenga hasta ~5 semanas.
    staleInitialDays: 35
  });

  const visibleRows = rows.filter((row) => row.hasActivity || row.missingFinal);
  const complete = visibleRows.every((row) => !row.missingFinal);
  const missingCounts = visibleRows
    .filter((row) => row.missingFinal)
    .map((row) => row.supplyName);

  const measuredRows = visibleRows.filter((row) => row.consumptionBase !== null);
  const productRows = measuredRows.filter((row) => row.isProductSupply);
  const supportRows = measuredRows.filter((row) => !row.isProductSupply);

  const productSoldCost = sum(productRows.map((row) => row.soldCost));
  const productWasteCost = sum(productRows.map((row) => row.wasteCost));
  // Gramos de mezcla (base + toppings) y gramos que el cliente paga (base).
  const productMixBase = sum(productRows.map((row) => row.soldBase));
  const baseSoldBase = sum(
    productRows
      .filter((row) => row.supply?.type === 'base')
      .map((row) => row.soldBase)
  );
  const productSoldBase = baseSoldBase > 0 ? baseSoldBase : productMixBase;
  const supportSoldCost = sum(supportRows.map((row) => row.soldCost));
  const supportWasteCost = sum(supportRows.map((row) => row.wasteCost));
  const totalWasteCost = productWasteCost + supportWasteCost;

  const totalSales = sum(rangeSales.map((sale) => sale.amount));
  const totalFixedExpenses = sum(
    rangeFixedExpenses.map((expense) => expense.proratedAmount)
  );
  const totalVariableExpenses = sum(
    rangeVariableExpenses.map((expense) => expense.proratedAmount)
  );
  const ownerWithdrawals = sum(
    ownerWithdrawalRecords.map((expense) => expense.proratedAmount)
  );
  const totalPurchases = sum(
    rangePurchases.map((purchase) => purchase.totalPaid)
  );

  const grossProfit = totalSales - productSoldCost - productWasteCost;
  const operatingProfit =
    grossProfit -
    totalFixedExpenses -
    totalVariableExpenses -
    supportSoldCost -
    supportWasteCost;
  const netProfit = operatingProfit - ownerWithdrawals;

  const totalConsumptionCost = sum(
    visibleRows
      .map((row) => row.consumptionCost)
      .filter((value) => value !== null)
  );
  const totalFinalValue = sum(
    visibleRows.map((row) => row.finalValue).filter((value) => value !== null)
  );

  const warnings = [];
  if (!complete) {
    warnings.push(
      `Faltan conteos para: ${missingCounts.join(', ')}. El corte está incompleto y el consumo es parcial.`
    );
  }

  const ticketSales = rangeSales.filter(
    (sale) => Number.isInteger(Number(sale.tickets)) && Number(sale.tickets) > 0
  );
  const totalTickets = sum(ticketSales.map((sale) => sale.tickets));
  const averageTicket =
    totalTickets > 0
      ? sum(ticketSales.map((sale) => sale.amount)) / totalTickets
      : null;

  return {
    month: effectiveMonth,
    start,
    end,
    monthSales: rangeSales,
    monthPurchases: rangePurchases,
    monthRegisteredExpenses: rangeRegisteredExpenses,
    monthExpenses: rangeExpenses,
    monthFixedExpenses: rangeFixedExpenses,
    monthVariableExpenses: rangeVariableExpenses,
    rows: visibleRows,
    allRows: rows,
    complete,
    missingCounts,
    warnings,
    totalSales,
    totalPurchases,
    totalConsumptionCost,
    totalFinalValue,
    productSoldCost,
    productWasteCost,
    productSoldBase,
    productMixBase,
    supportSoldCost,
    supportWasteCost,
    totalWasteCost,
    totalFixedExpenses,
    totalVariableExpenses,
    totalExpenses: totalFixedExpenses + totalVariableExpenses,
    grossProfit,
    operatingProfit,
    ownerWithdrawals,
    netProfit,
    tickets: {
      totalTickets,
      averageTicket,
      hasTicketData: totalTickets > 0
    }
  };
}

/**
 * Corte mensual: la misma lógica del corte semanal pero para el mes de
 * calendario completo.
 *
 * La tabla que produce:
 *   ventas
 *   − costo del producto vendido − merma        = utilidad bruta
 *   − gastos fijos − gastos variables            = utilidad de operación
 *   − retiros del dueño                          = utilidad neta
 *
 * Los gastos recurrentes se prorratean al mes igual que en el corte
 * semanal. Los retiros del dueño no son un gasto: van por separado.
 */
export function buildMonthlyCut({
  month,
  supplies,
  purchases,
  sales,
  expenses,
  counts,
  wastes = []
}) {
  const { start, end } = monthRange(month);
  return buildRangeCut({
    start,
    end,
    month,
    supplies,
    purchases,
    sales,
    expenses,
    counts,
    wastes
  });
}

/**
 * ¿El mes tuvo movimiento? Se usa para decidir si se muestra la
 * comparación contra el mes anterior.
 */
export function hasMonthActivity(cut) {
  if (!cut) return false;
  return (
    (cut.monthSales?.length ?? 0) > 0 ||
    (cut.monthRegisteredExpenses?.length ?? 0) > 0 ||
    (cut.monthPurchases?.length ?? 0) > 0 ||
    (cut.rows?.length ?? 0) > 0
  );
}

/**
 * Compara el mes actual contra el anterior, con las mismas ideas que la
 * comparación semanal.
 */
export function buildMonthComparison(current, previous) {
  const hasPrevious = hasMonthActivity(previous);
  const prev = previous ?? null;

  const entries = [
    {
      key: 'sales',
      label: 'Ventas',
      current: current.totalSales,
      previous: prev?.totalSales ?? 0,
      isMoney: true,
      invert: false
    },
    {
      key: 'expenses',
      label: 'Gastos fijos + variables',
      current: current.totalExpenses,
      previous: prev?.totalExpenses ?? 0,
      isMoney: true,
      invert: true
    },
    {
      key: 'productCost',
      label: 'Costo del producto vendido',
      current: current.productSoldCost,
      previous: prev?.productSoldCost ?? 0,
      isMoney: true,
      invert: true
    },
    {
      key: 'netProfit',
      label: 'Utilidad neta',
      current: current.netProfit,
      previous: prev?.netProfit ?? 0,
      isMoney: true,
      invert: false
    }
  ];

  const rows = entries.map((entry) => {
    const diff = entry.current - entry.previous;
    let pct = null;
    let tone = 'neutral';
    let changeType = 'flat';

    if (hasPrevious) {
      if (entry.previous === 0) {
        changeType = entry.current > 0 ? 'new' : 'flat';
        tone = entry.current > 0 ? (entry.invert ? 'bad' : 'good') : 'neutral';
      } else {
        pct = diff / Math.abs(entry.previous);
        if (Math.abs(diff) < 0.005) {
          changeType = 'flat';
          tone = 'neutral';
        } else {
          changeType = 'changed';
          const wentUp = diff > 0;
          tone = wentUp === entry.invert ? 'bad' : 'good';
        }
      }
    }

    return { ...entry, diff, pct, tone, changeType, hasPrevious };
  });

  return { hasPrevious, rows };
}
