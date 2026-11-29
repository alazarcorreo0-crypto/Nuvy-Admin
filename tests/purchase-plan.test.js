import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPurchasePlan } from '../js/core/purchase-plan.js';
import { render } from '../js/views/consumo-semanal.js';

const BASE = {
  id: 'base',
  name: 'Base de nieve',
  type: 'base',
  purchaseUnit: 'bag',
  contentPerUnit: 5000,
  pricePerUnit: 200
};

const TOPPING = {
  id: 'topping',
  name: 'Chocolate',
  type: 'dry',
  purchaseUnit: 'bag',
  contentPerUnit: 1000,
  pricePerUnit: 120
};

const AS_OF = '2026-11-09';
const ANCHOR = '2026-11-09';

let sequence = 0;
function count(supplyId, date, quantity) {
  sequence += 1;
  return {
    id: `count-${sequence}`,
    kind: 'count',
    date,
    supplyId,
    supplyName: supplyId,
    quantity,
    baseUnit: 'g',
    createdAt: `2026-11-09T10:00:${String(sequence).padStart(2, '0')}.000Z`
  };
}

function purchase(supply, date, quantity, totalPaid) {
  sequence += 1;
  return {
    id: `purchase-${sequence}`,
    kind: 'purchase',
    date,
    supplyId: supply.id,
    supplyName: supply.name,
    quantity,
    unit: supply.purchaseUnit,
    contentPerUnit: supply.contentPerUnit,
    totalPaid,
    createdAt: `2026-11-09T11:00:${String(sequence).padStart(2, '0')}.000Z`
  };
}

function plan(overrides = {}) {
  return buildPurchasePlan({
    anchorDate: ANCHOR,
    asOfDate: AS_OF,
    supplies: [BASE],
    purchases: [],
    sales: [],
    expenses: [],
    counts: [],
    wastes: [],
    ...overrides
  });
}

function closeTo(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${message}: se esperaba ${expected} y salió ${actual}`
  );
}

test('el promedio semanal es el consumo de 4 semanas dividido entre 4', () => {
  const result = plan({
    purchases: [purchase(BASE, '2026-10-20', 2, 400)],
    counts: [count('base', '2026-10-13', 10000), count('base', AS_OF, 4400)]
  });
  const item = result.items[0];

  // 10,000 iniciales + 10,000 comprados − 4,400 finales = 15,600 g en 28 días.
  closeTo(item.daily, 15600 / 28, 'consumo diario');
  closeTo(item.weeklyAverageBase, (15600 / 28) * 7, 'promedio semanal');
  assert.equal(item.stockBase, 4400);
  assert.equal(item.recommendedQuantity, 0);
  assert.equal(item.status, 'enough');
});

test('con poco inventario recomienda comprar según el promedio semanal', () => {
  const result = plan({
    purchases: [purchase(BASE, '2026-10-20', 2, 400)],
    counts: [count('base', '2026-10-13', 10000), count('base', AS_OF, 0)]
  });
  const item = result.items[0];

  closeTo(item.weeklyAverageBase, 5000, 'promedio semanal');
  closeTo(item.targetBase, 5500, 'meta con colchón');
  assert.equal(item.recommendedQuantity, 2, '2 bolsas de 5 kg');
  assert.equal(item.status, 'urgent');
  closeTo(item.estimatedCost, 400, 'costo estimado');
  closeTo(result.budget, 400, 'presupuesto');
});

test('el ranking ordena por consumo semanal y calcula la tendencia', () => {
  const result = plan({
    supplies: [BASE, TOPPING],
    purchases: [
      purchase(BASE, '2026-10-20', 2, 400),
      purchase(TOPPING, '2026-10-20', 2, 240)
    ],
    counts: [
      count('base', '2026-09-15', 10000),
      count('base', '2026-10-12', 7200),
      count('base', '2026-10-13', 10000),
      count('base', AS_OF, 4400),
      count('topping', '2026-10-13', 5000),
      count('topping', AS_OF, 4400)
    ]
  });

  assert.equal(result.ranking[0].name, 'Base de nieve');
  assert.equal(result.ranking[1].name, 'Chocolate');
  closeTo(result.ranking[1].weeklyAverageBase, 650, 'promedio del topping');
  closeTo(result.ranking[0].changePct, (15600 / 28 - 100) / 100, 'tendencia');
});

test('sin conteos el insumo queda sin datos y no se inventa una compra', () => {
  const result = plan({ supplies: [BASE, TOPPING] });
  const base = result.items.find((item) => item.supplyId === 'base');

  assert.equal(base.status, 'unknown');
  assert.equal(base.weeklyAverageBase, null);
  assert.equal(base.recommendedQuantity, 0);
  assert.equal(base.stockBase, null);
  assert.equal(result.ranking.length, 0);
  assert.equal(result.budget, 0);
});

test('la vista muestra el promedio semanal y la recomendación de compra', () => {
  const result = plan({
    purchases: [purchase(BASE, '2026-10-20', 2, 400)],
    counts: [count('base', '2026-10-13', 10000), count('base', AS_OF, 0)]
  });
  const html = render({
    today: AS_OF,
    state: {},
    store: { getPurchasePlan: () => result }
  });

  assert.match(html, /Consumo promedio por semana/);
  assert.match(html, /Recomendación para la próxima semana/);
  assert.match(html, /2 bolsas/);
});
