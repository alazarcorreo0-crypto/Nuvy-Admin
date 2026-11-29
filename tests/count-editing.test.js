import test from 'node:test';
import assert from 'node:assert/strict';

import { DataStore } from '../js/services/store.js';
import { ValidationError } from '../js/core/validation.js';

// Node 20 (el que usa GitHub Actions) no expone navigator. DataStore lo lee
// al construirse, así que lo simulamos para poder probar el store sin DOM.
if (typeof globalThis.navigator === 'undefined') {
  globalThis.navigator = { onLine: true };
}

const SUPPLY = {
  id: 'base',
  kind: 'supply',
  name: 'Base de nieve',
  type: 'base',
  purchaseUnit: 'bag',
  contentPerUnit: 5000,
  pricePerUnit: 200,
  createdAt: '2026-01-01T00:00:00.000Z'
};

function makeStore(records = [SUPPLY]) {
  const writes = [];
  const adapter = {
    mode: 'local',
    subscribe() {},
    async put(record) {
      writes.push({ ...record });
    },
    async remove() {}
  };
  const store = new DataStore({ adapter, familyCode: 'TEST' });
  store.records = records.map((record) => ({ ...record }));
  return { store, writes };
}

function makeCount() {
  return {
    id: 'count-1',
    kind: 'count',
    date: '2026-11-10',
    supplyId: 'base',
    supplyName: 'Base de nieve',
    quantity: 3000,
    enteredQuantity: 3,
    enteredUnit: 'kg',
    contentPerUnit: 5000,
    baseUnit: 'g',
    createdAt: '2026-11-10T10:00:00.000Z',
    updatedAt: '2026-11-10T10:00:00.000Z',
    schemaVersion: 1
  };
}

test('updateCount corrige fecha y cantidad conservando el mismo registro', async () => {
  const count = makeCount();
  const { store, writes } = makeStore([SUPPLY, count]);

  const updated = await store.updateCount(count.id, {
    date: '2026-11-12',
    supplyId: 'base',
    quantity: '1',
    unit: 'bag'
  });

  assert.equal(updated.id, count.id);
  assert.equal(updated.createdAt, count.createdAt);
  assert.equal(updated.date, '2026-11-12');
  assert.equal(updated.enteredQuantity, 1);
  assert.equal(updated.enteredUnit, 'bag');
  assert.equal(updated.quantity, 5000);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, count.id);
  assert.equal(writes[0].quantity, 5000);
});

test('updateCount recalcula la cantidad base al cambiar de unidad', async () => {
  const count = makeCount();
  const { store } = makeStore([SUPPLY, count]);

  const updated = await store.updateCount(count.id, {
    date: count.date,
    supplyId: 'base',
    quantity: '2500',
    unit: 'g'
  });

  assert.equal(updated.quantity, 2500);
  assert.equal(updated.enteredQuantity, 2500);
  assert.equal(updated.enteredUnit, 'g');
});

test('updateCount rechaza un conteo inexistente o datos inválidos', async () => {
  const count = makeCount();
  const { store } = makeStore([SUPPLY, count]);
  const input = { date: '2026-11-12', supplyId: 'base', quantity: 1, unit: 'g' };

  await assert.rejects(() => store.updateCount('no-existe', input), ValidationError);
  await assert.rejects(
    () => store.updateCount(count.id, { ...input, supplyId: 'otro' }),
    ValidationError
  );
  await assert.rejects(
    () => store.updateCount(count.id, { ...input, unit: 'liter' }),
    ValidationError
  );
  await assert.rejects(
    () => store.updateCount(count.id, { ...input, quantity: -1 }),
    ValidationError
  );
});
