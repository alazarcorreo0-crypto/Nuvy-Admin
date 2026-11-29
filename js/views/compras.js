import { formatDateLong, formatDateShort } from '../core/dates.js';
import {
  baseQuantity,
  cost,
  money,
  number,
  purchaseQuantity
} from '../core/format.js';
import {
  getBaseUnitLabel,
  getPurchaseUnitLabel,
  purchaseBaseFactor,
  purchaseToBase,
  purchaseUnitsForSupply
} from '../core/units.js';
import {
  emptyState,
  escapeHtml,
  pageHeader
} from '../ui/components.js';
import { icon } from '../ui/icons.js';
import {
  confirmDelete,
  deleteWithUndo,
  downloadCsv,
  exportCsvButton,
  groupByDate,
  handleSubmit,
  readForm,
  resetFormWithDate
} from './shared.js';
import {
  bindFilterBar,
  bindShowMore,
  filterRecords,
  getFilters,
  renderFilterBar,
  renderShowMore
} from './filters.js';

const VIEW_KEY = 'compras';

function supplyOptions(supplies, selected) {
  return supplies
    .map(
      (supply) =>
        `<option value="${supply.id}" ${supply.id === selected ? 'selected' : ''}>${escapeHtml(supply.name)} — ${escapeHtml(getPurchaseUnitLabel(supply.purchaseUnit, true))}</option>`
    )
    .join('');
}

function unitOptionsFor(supply, selected) {
  if (!supply) return '';
  return purchaseUnitsForSupply(supply)
    .map(
      (unit) =>
        `<option value="${unit}" ${unit === selected ? 'selected' : ''}>${escapeHtml(getPurchaseUnitLabel(unit, true))}</option>`
    )
    .join('');
}

function renderForm(ctx) {
  const supplies = ctx.snapshot.supplies;
  if (supplies.length === 0) {
    return emptyState({
      iconName: 'box',
      title: 'Primero da de alta un insumo',
      text: 'Para registrar una compra necesitas tener al menos un insumo en el catálogo.',
      action: '<button class="button button-primary" data-go="insumos">Ir a Insumos</button>'
    });
  }

  const editing = ctx.state.editingPurchaseId
    ? ctx.snapshot.purchases.find((purchase) => purchase.id === ctx.state.editingPurchaseId)
    : null;
  const editingSupply = editing ? ctx.store.getSupplyById(editing.supplyId) : null;
  // Al llegar desde "Compras sugeridas", dejamos el insumo (y la cantidad)
  // ya marcados en el formulario. Se consume una sola vez.
  const prefill = ctx.state.purchasePrefill;
  const prefillSupply = prefill && supplies.find((supply) => supply.id === prefill.supplyId);
  if (prefillSupply) delete ctx.state.purchasePrefill;
  const selectedSupplyId = editing?.supplyId ?? (prefillSupply?.id ?? '');
  const formSupply = editingSupply ?? prefillSupply ?? supplies[0] ?? null;
  const initialUnit = editing
    ? (editing.unit ?? editingSupply?.purchaseUnit ?? '')
    : (formSupply?.purchaseUnit ?? '');
  const initialQuantity = editing
    ? String(editing.quantity ?? '')
    : (prefillSupply ? String(prefill.quantity ?? '') : '');

  return `
    <section class="card form-card">
      <div class="card-header">
        <div>
          <h2>${editing ? 'Editar compra' : 'Registrar compra'}</h2>
          <p>${editing
            ? 'Corrige la fecha, el insumo, la cantidad o el total pagado.'
            : 'La compra aumenta el inventario del sistema. No se descuenta por ventas.'}</p>
        </div>
        ${editing ? '<button type="button" class="button button-small button-ghost" data-cancel-purchase-edit>Cancelar</button>' : ''}
      </div>

      <form id="purchase-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="purchase-date">Fecha</label>
            <input id="purchase-date" name="date" type="date" required value="${editing?.date ?? ctx.today}">
          </div>

          <div class="field">
            <label for="purchase-supply">Insumo</label>
            <select id="purchase-supply" name="supplyId" required>
              ${supplyOptions(supplies, selectedSupplyId)}
            </select>
          </div>

          <div class="field">
            <label for="purchase-unit">Unidad de compra</label>
            <select id="purchase-unit" name="unit" required>
              ${unitOptionsFor(formSupply, initialUnit)}
            </select>
            <span class="field-help">Puedes registrar esta compra por kg, gramo, litro, galón, bolsa o pieza, según el insumo.</span>
          </div>

          <div class="field">
            <label for="purchase-quantity">Cantidad comprada</label>
            <div class="input-suffix-wrap">
              <input id="purchase-quantity" name="quantity" type="number" inputmode="decimal"
                min="0.0001" step="any" required placeholder="Ej. 1"
                value="${escapeHtml(initialQuantity)}">
              <span class="input-suffix" data-purchase-unit>${escapeHtml(initialUnit ? getPurchaseUnitLabel(initialUnit) : 'unidad')}</span>
            </div>
            <span class="field-help" data-purchase-quantity-help>Escribe cuántas bolsas, kg, gramos, piezas o litros compraste.</span>
          </div>

          <div class="field">
            <label for="purchase-total">Total pagado</label>
            <div class="input-suffix-wrap">
              <input id="purchase-total" name="totalPaid" type="number" inputmode="decimal"
                min="0" step="0.01" required placeholder="0.00"
                value="${editing ? escapeHtml(String(editing.totalPaid)) : ''}">
              <span class="input-suffix">MXN</span>
            </div>
            <span class="field-help">Lo que pagaste en total por esta compra.</span>
          </div>

          <div class="field field-span-2">
            <div class="form-preview" data-purchase-preview></div>
          </div>
        </div>

        <div class="form-actions">
          <button class="button button-primary" type="submit">
            ${icon(editing ? 'check' : 'plus')} ${editing ? 'Guardar cambios' : 'Guardar compra'}
          </button>
        </div>
      </form>
    </section>
  `;
}

function renderPurchaseItem(purchase, ctx) {
  const supply = ctx.store.getSupplyById(purchase.supplyId);
  const baseUnit = purchase.baseUnit ?? (supply ? getBaseUnitLabel(supply) : 'g');
  const base = (Number(purchase.quantity) || 0) * (Number(purchase.contentPerUnit) || 0);
  const unit = purchase.unit ?? supply?.purchaseUnit ?? '';
  const costPerBase = base > 0 ? (Number(purchase.totalPaid) || 0) / base : 0;

  return `
    <div class="record-item">
      <div class="record-main">
        <div class="record-title">
          ${escapeHtml(purchase.supplyName ?? supply?.name ?? 'Insumo borrado')}
          <span class="badge badge-neutral">${escapeHtml(purchaseQuantity(purchase.quantity, unit))}</span>
        </div>
        <div class="record-meta">
          <span>${formatDateShort(purchase.date)}</span>
          <span>${baseQuantity(base, baseUnit)}</span>
          <span>${cost(costPerBase)} / ${baseUnit}</span>
        </div>
      </div>
      <div class="record-amount">${money(purchase.totalPaid)}</div>
      <div class="record-actions">
        <button class="record-edit" type="button" data-edit-purchase="${purchase.id}" aria-label="Editar compra">
          ${icon('edit')}
        </button>
        <button class="record-delete" type="button" data-delete-purchase="${purchase.id}" aria-label="Borrar compra">
          ${icon('trash')}
        </button>
      </div>
    </div>
  `;
}

export function render(ctx) {
  const purchases = ctx.snapshot.purchases;
  const filters = getFilters(ctx, VIEW_KEY);
  const filteredPurchases = filterRecords(purchases, filters);
  const shownPurchases = filteredPurchases.slice(0, filters.limit);
  const groups = groupByDate(shownPurchases);
  const form = renderForm(ctx);

  return `
    ${pageHeader({
      eyebrow: 'Inventario que entra',
      title: 'Compras',
      subtitle: 'Cada compra suma al inventario del sistema. El consumo se calcula con los conteos físicos.',
      actions: `${purchases.length ? exportCsvButton('purchases') : ''}
        <button class="button button-small button-soft" type="button" data-go="consumo-semanal">Ver consumo semanal</button>`
    })}

    ${form}

    <section class="section">
      <div class="section-heading">
        <div>
          <h2>Compras registradas</h2>
          <p>${purchases.length} compra${purchases.length === 1 ? '' : 's'} en total.</p>
        </div>
      </div>
      ${purchases.length > 0 ? renderFilterBar({
          viewKey: VIEW_KEY,
          filters,
          supplies: ctx.snapshot.supplies,
          showSupply: true,
          supplyLabel: 'Insumo comprado',
          count: filteredPurchases.length,
          total: purchases.length
        }) : ''}
      ${groups.length
        ? `<div class="record-list">
            ${groups
              .map(
                (group) => `
                  <div class="record-group">
                    <div class="record-group-head">
                      <strong>${formatDateLong(group.date)}</strong>
                      <span>${money(group.total)}</span>
                    </div>
                    ${group.items.map((purchase) => renderPurchaseItem(purchase, ctx)).join('')}
                  </div>
                `
              )
              .join('')}
          </div>`
        : emptyState({
            iconName: 'cart',
            title: purchases.length ? 'Ninguna compra coincide con el filtro' : 'Todavía no hay compras',
            text: purchases.length
              ? 'Prueba con otro rango de fechas u otro insumo.'
              : 'Registra la primera compra de base o toppings para que el inventario empiece a moverse.',
            action: purchases.length
              ? ''
              : '<button class="button button-soft" data-go="insumos">Revisar insumos</button>'
          })}

      ${renderShowMore(VIEW_KEY, filteredPurchases.length, shownPurchases.length)}
    </section>
  `;
}

function currentSupply(form, ctx) {
  return ctx.store.getSupplyById(form.elements.namedItem('supplyId').value);
}

function updatePurchaseForm(form, ctx, { resetUnit = false } = {}) {
  const supply = currentSupply(form, ctx);
  const unitLabel = form.querySelector('[data-purchase-unit]');
  const help = form.querySelector('[data-purchase-quantity-help]');
  const preview = form.querySelector('[data-purchase-preview]');
  const unitSelect = form.elements.namedItem('unit');
  if (!supply || !unitSelect) return;

  const allowed = purchaseUnitsForSupply(supply);
  const fallbackUnit = allowed.includes(supply.purchaseUnit) ? supply.purchaseUnit : allowed[0];
  const unit = resetUnit || !allowed.includes(unitSelect.value) ? fallbackUnit : unitSelect.value;
  unitSelect.innerHTML = unitOptionsFor(supply, unit);

  const unitName = getPurchaseUnitLabel(unit);
  const contentPerUnit =
    unit === supply.purchaseUnit
      ? Number(supply.contentPerUnit) || 0
      : purchaseBaseFactor(supply, unit);
  if (unitLabel) unitLabel.textContent = unitName;
  if (help) {
    help.textContent = `Se registrará en ${getPurchaseUnitLabel(unit, true)}. Contenido: ${number(contentPerUnit, 2)} ${getBaseUnitLabel(supply)} por ${unitName}.`;
  }

  const quantity = Number(form.elements.namedItem('quantity').value);
  const total = Number(form.elements.namedItem('totalPaid').value);
  if (preview) {
    if (quantity > 0) {
      const base = purchaseToBase(quantity, supply, unit);
      const costPerBase = total > 0 ? total / base : 0;
      preview.textContent = `Entran ${baseQuantity(base, getBaseUnitLabel(supply))} al inventario.${total > 0 ? ` Costo promedio de esta compra: ${cost(costPerBase)} por ${getBaseUnitLabel(supply)}.` : ''}`;
    } else {
      preview.textContent = '';
    }
  }
}

export function bind(root, ctx) {
  root.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', () => ctx.navigate(button.dataset.go));
  });

  root.querySelector('[data-export-csv="purchases"]')?.addEventListener('click', () => {
    const purchases = ctx.snapshot.purchases;
    downloadCsv(
      `nuvy-compras-${ctx.today}.csv`,
      ['Fecha', 'Insumo', 'Cantidad', 'Unidad', 'Contenido por unidad', 'Total pagado (MXN)'],
      purchases.map((purchase) => [
        purchase.date,
        purchase.supplyName,
        purchase.quantity,
        purchase.unit,
        purchase.contentPerUnit,
        purchase.totalPaid
      ])
    );
    ctx.toast('Compras descargadas en CSV.', 'success');
  });

  const form = root.querySelector('#purchase-form');
  if (!form) return;

  form.elements.namedItem('supplyId').addEventListener('change', () => updatePurchaseForm(form, ctx, { resetUnit: true }));
  form.querySelector('[name="unit"]')?.addEventListener('change', () => updatePurchaseForm(form, ctx));
  form.elements.namedItem('quantity').addEventListener('input', () => updatePurchaseForm(form, ctx));
  form.elements.namedItem('totalPaid').addEventListener('input', () => updatePurchaseForm(form, ctx));
  updatePurchaseForm(form, ctx);

  handleSubmit(form, async () => {
    const values = readForm(form);
    if (ctx.state.editingPurchaseId) {
      await ctx.store.updatePurchase(ctx.state.editingPurchaseId, values);
      ctx.state.editingPurchaseId = null;
      ctx.toast('Compra actualizada. Inventario recalculado.', 'success');
    } else {
      await ctx.store.addPurchase(values);
      ctx.toast('Compra registrada. Inventario actualizado.', 'success');
    }
    resetFormWithDate(form, ctx.today, ['supplyId']);
    updatePurchaseForm(form, ctx, { resetUnit: true });
    ctx.refresh();
  });

  root.querySelectorAll('[data-edit-purchase]').forEach((button) => {
    button.addEventListener('click', () => {
      ctx.state.editingPurchaseId = button.dataset.editPurchase;
      ctx.refresh();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  root.querySelector('[data-cancel-purchase-edit]')?.addEventListener('click', () => {
    ctx.state.editingPurchaseId = null;
    ctx.refresh();
  });

  root.querySelectorAll('[data-delete-purchase]').forEach((button) => {
    button.addEventListener('click', async () => {
      if (!confirmDelete('¿Borrar esta compra? El inventario estimado cambiará.')) return;
      const purchase = ctx.snapshot.purchases.find((item) => item.id === button.dataset.deletePurchase);
      if (!purchase) return;
      try {
        await deleteWithUndo(ctx, purchase, 'Compra borrada.');
      } catch (error) {
        ctx.toast(error.message, 'danger');
      }
    });
  });

  bindFilterBar(root, ctx, VIEW_KEY);
  bindShowMore(root, ctx, VIEW_KEY);
}
