/**
 * Consumo semanal promedio y compra sugerida.
 *
 * El número principal es el consumo de las últimas 4 semanas dividido entre 4.
 * Con ese promedio se calcula la recomendación de compra:
 *
 *   promedio semanal × (1 + colchón) − inventario estimado
 *
 * No modifica los cálculos del corte semanal ni guarda nada: es solo lectura.
 */
import { addDays, isDateInRange } from './dates.js';
import { sum } from './format.js';
import {
  averageDailyConsumption,
  daysOfSupplyRemaining,
  getEstimatedInventory,
  getWeightedAverageCost
} from './inventory.js';
import { getBaseUnitLabel, purchaseToBase } from './units.js';
import { buildWeeklyCut, suggestPurchaseQuantity } from './weekly-cut.js';
import { APP_CONFIG } from '../config.js';

/** Días de inventario por debajo de los cuales el insumo se marca urgente. */
export const URGENT_SUPPLY_DAYS = 3;

/** Ventana usada para el promedio: 4 semanas. */
const CONSUMPTION_WINDOW_DAYS = 28;

const STATUS_ORDER = { urgent: 0, replenish: 1, unknown: 2, enough: 3 };

/**
 * Construye el resumen de consumo de una semana.
 *
 * `anchorDate` elige la semana del corte (sábado a viernes), que se usa para
 * mostrar también el consumo de esa semana. `asOfDate` es la fecha hasta la
 * que se mira el inventario: hoy para la semana actual, o el viernes de la
 * semana elegida para semanas pasadas.
 */
export function buildPurchasePlan({
  anchorDate,
  asOfDate = anchorDate,
  supplies = [],
  purchases = [],
  sales = [],
  expenses = [],
  counts = [],
  wastes = [],
  urgentDays = URGENT_SUPPLY_DAYS,
  cushionPercent = APP_CONFIG.purchaseCushionPercent
}) {
  const cut = buildWeeklyCut({
    anchorDate,
    supplies,
    purchases,
    sales,
    expenses,
    counts,
    wastes
  });

  const rows = new Map(cut.allRows.map((row) => [row.supplyId, row]));
  const weekSuggestions = new Map(
    cut.suggestions.map((suggestion) => [suggestion.supplyId, suggestion])
  );
  const previousAsOfDate = addDays(asOfDate, -CONSUMPTION_WINDOW_DAYS);

  const items = supplies.map((supply) => {
    const estimate = getEstimatedInventory(supply, counts, purchases, asOfDate);
    const daily = averageDailyConsumption(
      counts,
      purchases,
      supply,
      asOfDate,
      CONSUMPTION_WINDOW_DAYS
    );
    const previousDaily = averageDailyConsumption(
      counts,
      purchases,
      supply,
      previousAsOfDate,
      CONSUMPTION_WINDOW_DAYS
    );
    const days = daysOfSupplyRemaining(supply, counts, purchases, asOfDate);
    const costInfo = getWeightedAverageCost(supply, purchases, asOfDate);
    const stockBase = estimate.quantity;
    const weeklyAverageBase = daily === null ? null : daily * 7;
    const lastWeekBase = rows.get(supply.id)?.consumptionBase ?? null;

    // Recomendación con promedio, en unidad base, restando lo que ya hay.
    const targetBase =
      weeklyAverageBase !== null && stockBase !== null
        ? Math.max(0, weeklyAverageBase) * (1 + Number(cushionPercent) / 100) - stockBase
        : null;
    const recommendedQuantity =
      targetBase === null ? 0 : suggestPurchaseQuantity(supply, targetBase);
    const recommendedBase = purchaseToBase(
      recommendedQuantity,
      supply,
      supply.purchaseUnit
    );
    const estimatedCost = recommendedBase * costInfo.costPerBase;

    const lowStock = days !== null && days <= Number(urgentDays);
    let status = 'unknown';
    if (lowStock) status = 'urgent';
    else if (recommendedQuantity > 0) status = 'replenish';
    else if (targetBase !== null) status = 'enough';

    return {
      supply,
      supplyId: supply.id,
      name: supply.name,
      baseUnit: getBaseUnitLabel(supply),
      status,
      missingFinal: Boolean(rows.get(supply.id)?.missingFinal),
      stockBase,
      days,
      daily,
      weeklyAverageBase,
      lastWeekBase,
      previousWeeklyAverageBase:
        previousDaily === null ? null : previousDaily * 7,
      changePct:
        daily !== null && previousDaily > 0
          ? (daily - previousDaily) / previousDaily
          : null,
      targetBase,
      recommendedQuantity,
      recommendedBase,
      weekSuggestion: weekSuggestions.get(supply.id) ?? null,
      estimatedCost,
      hasCost: costInfo.costPerBase > 0
    };
  });

  items.sort((a, b) => {
    const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDiff !== 0) return statusDiff;
    if (a.status === 'urgent') {
      const daysDiff = (a.days ?? Infinity) - (b.days ?? Infinity);
      if (daysDiff !== 0) return daysDiff;
    }
    return String(a.name).localeCompare(String(b.name), 'es');
  });

  const ranking = items
    .filter((item) => item.weeklyAverageBase !== null)
    .slice()
    .sort((a, b) => b.weeklyAverageBase - a.weeklyAverageBase)
    .map((item, index) => ({ ...item, rank: index + 1 }));

  const toBuy = items.filter((item) => item.recommendedQuantity > 0);
  const budget = sum(toBuy.map((item) => item.estimatedCost));

  const windowStart = addDays(asOfDate, -(CONSUMPTION_WINDOW_DAYS - 1));
  const recentSales = sales.filter((sale) =>
    isDateInRange(sale.date, windowStart, asOfDate)
  );
  const averageWeeklySales =
    recentSales.length > 0 ? sum(recentSales.map((sale) => sale.amount)) / 4 : null;

  return {
    start: cut.start,
    end: cut.end,
    asOfDate,
    items,
    ranking,
    toBuy,
    budget,
    averageWeeklySales,
    urgentCount: items.filter((item) => item.status === 'urgent').length,
    enoughCount: items.filter((item) => item.status === 'enough').length,
    unknownCount: items.filter((item) => item.status === 'unknown').length,
    missingCounts: cut.missingCounts,
    complete: cut.complete,
    cushionPercent,
    weekSales: cut.totalSales
  };
}
