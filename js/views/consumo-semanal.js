import { addDays, formatWeekRange, getWeekRange, isValidDateString } from '../core/dates.js';
import { baseQuantity, money, number, purchaseQuantity, sum } from '../core/format.js';
import { badge, emptyState, escapeHtml, notice, pageHeader, statCard } from '../ui/components.js';
import { icon } from '../ui/icons.js';

function anchorDate(ctx) {
  return isValidDateString(ctx.state.planDate) ? ctx.state.planDate : ctx.today;
}

function percent(value, decimals = 1) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `${number(Number(value) * 100, decimals)}%`;
}

function daysLabel(days) {
  if (days === null || days === undefined) return '—';
  return `${number(days, 0)} día${days === 1 ? '' : 's'}`;
}

function daysTone(days) {
  if (days === null) return 'neutral';
  if (days <= 3) return 'danger';
  if (days <= 7) return 'warning';
  return 'success';
}

function trendBadge(changePct) {
  if (changePct === null) return badge('Sin comparación', 'neutral');
  const value = changePct * 100;
  if (Math.abs(value) < 5) return badge('Estable', 'neutral');
  if (value > 0) return badge(`Subió ${percent(changePct)}`, 'warning');
  return badge(`Bajó ${percent(Math.abs(changePct))}`, 'success');
}

function renderStats(plan) {
  const withData = plan.items.filter((item) => item.weeklyAverageBase !== null);
  const baseItems = withData.filter((item) => item.supply.type === 'base');
  const mainItems = baseItems.length > 0 ? baseItems : withData;
  const mainLabel = baseItems.length > 0 ? 'Base de nieve por semana' : 'Producto por semana';
  const mainUnit = mainItems[0]?.baseUnit ?? 'g';
  const mainAverage = mainItems.length
    ? sum(mainItems.map((item) => item.weeklyAverageBase))
    : null;
  const lastWeekItems = mainItems.filter((item) => item.lastWeekBase !== null);
  const mainLastWeek = lastWeekItems.length
    ? sum(lastWeekItems.map((item) => item.lastWeekBase))
    : null;
  const mainDays = plan.items
    .filter((item) => item.supply.type === 'base' && item.days !== null)
    .map((item) => item.days);
  const minDays = mainDays.length > 0 ? Math.min(...mainDays) : null;

  return `
    <div class="stats-grid">
      ${statCard({
        label: mainLabel,
        value: mainAverage === null ? '—' : baseQuantity(mainAverage, mainUnit),
        detail: mainAverage === null ? 'Hacen falta conteos' : 'Promedio de las últimas 4 semanas',
        tone: 'default',
        iconName: 'snowflake'
      })}
      ${statCard({
        label: 'Consumo de la semana elegida',
        value: mainLastWeek === null ? '—' : baseQuantity(mainLastWeek, mainUnit),
        detail: mainLastWeek === null
          ? 'Sin conteos en esta semana'
          : (plan.complete ? 'Según tus conteos' : 'Conteos incompletos'),
        tone: 'default',
        iconName: 'calendar'
      })}
      ${statCard({
        label: 'Días que alcanza',
        value: minDays === null ? '—' : daysLabel(minDays),
        detail: 'De la base con menos inventario',
        tone: daysTone(minDays),
        iconName: 'clipboard'
      })}
      ${statCard({
        label: 'Compra recomendada',
        value: plan.toBuy.length === 0 ? 'Ninguna' : money(plan.budget),
        detail: `${plan.toBuy.length} insumo${plan.toBuy.length === 1 ? '' : 's'} · colchón del ${plan.cushionPercent}%`,
        tone: plan.toBuy.length > 0 ? 'warning' : 'success',
        iconName: 'cart'
      })}
    </div>
  `;
}

function renderTable(plan) {
  const withData = plan.ranking;
  if (withData.length === 0) {
    return emptyState({
      iconName: 'clipboard',
      title: 'Todavía no se puede medir tu consumo',
      text: 'Necesitas al menos dos conteos físicos separados por unos días. Con el tiempo, aquí verás cuánto consumes por semana sin depender de las ventas.',
      action: '<button class="button button-primary" data-go="inventario">Hacer un conteo</button>'
    });
  }

  const max = withData[0].weeklyAverageBase || 1;

  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Insumo</th>
            <th class="num">Promedio por semana</th>
            <th class="num">Semana elegida</th>
            <th>Tendencia</th>
            <th class="num">Alcanza</th>
            <th class="num">Comprar</th>
          </tr>
        </thead>
        <tbody>
          ${withData
            .map(
              (item) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(item.name)}</strong>
                    <div class="rank-track"><span style="width:${Math.max(4, Math.round((item.weeklyAverageBase / max) * 100))}%"></span></div>
                  </td>
                  <td class="num strong">${baseQuantity(item.weeklyAverageBase, item.baseUnit)}</td>
                  <td class="num">${item.lastWeekBase === null ? '—' : baseQuantity(item.lastWeekBase, item.baseUnit)}</td>
                  <td>${trendBadge(item.changePct)}</td>
                  <td class="num">${badge(daysLabel(item.days), daysTone(item.days))}</td>
                  <td class="num">
                    ${item.recommendedQuantity > 0
                      ? `<strong>${purchaseQuantity(item.recommendedQuantity, item.supply.purchaseUnit)}</strong>
                         <button class="button button-small button-soft" type="button"
                           data-buy-supply="${escapeHtml(item.supplyId)}"
                           data-buy-quantity="${escapeHtml(String(item.recommendedQuantity))}">Registrar</button>`
                      : '<span class="muted">No hace falta</span>'}
                  </td>
                </tr>
              `
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <p class="sim-note">
      <strong>Promedio por semana:</strong> consumo de las últimas 4 semanas ÷ 4, calculado con tus conteos
      (las ventas nunca descuentan inventario). <strong>Comprar:</strong> promedio × (1 + ${plan.cushionPercent}%)
      − inventario estimado, redondeado a tu unidad de compra.
    </p>
  `;
}

function renderNoData(plan) {
  const items = plan.items.filter((item) => item.weeklyAverageBase === null);
  if (items.length === 0) return '';

  return `
    <section class="section">
      <div class="section-heading">
        <div>
          <h2>Sin historial suficiente</h2>
          <p>Estos insumos todavía no tienen conteos que abarquen varias semanas.</p>
        </div>
      </div>
      <div class="shopping-list">
        ${items
          .map(
            (item) => `
              <div class="shopping-item">
                <div>
                  <strong>${escapeHtml(item.name)}</strong>
                  <span>Inventario estimado: ${item.stockBase === null ? 'sin conteo' : baseQuantity(item.stockBase, item.baseUnit)}</span>
                </div>
                <button class="button button-small button-ghost" type="button" data-go="inventario">Hacer conteo</button>
              </div>
            `
          )
          .join('')}
      </div>
    </section>
  `;
}

function renderRecommendation(plan) {
  if (plan.items.length === 0) return '';

  if (plan.toBuy.length === 0) {
    return notice({
      tone: 'success',
      iconName: 'check',
      title: 'Con lo que tienes no hace falta comprar',
      text: 'Tu inventario estimado cubre el promedio semanal más el colchón. Sigue haciendo conteos para que la recomendación se mantenga al día.',
      action: '<button class="button button-small button-soft" data-go="inventario">Actualizar conteos</button>'
    });
  }

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2>Recomendación para la próxima semana</h2>
          <p>Con tu consumo promedio y el colchón del ${plan.cushionPercent}%, esto es lo que conviene surtir.</p>
        </div>
      </div>
      <div class="shopping-list">
        ${plan.toBuy
          .map(
            (item) => `
              <div class="shopping-item">
                <div>
                  <strong>${escapeHtml(item.name)}</strong>
                  <span>Consumo ${baseQuantity(item.weeklyAverageBase, item.baseUnit)} por semana · meta ${baseQuantity(item.targetBase + item.stockBase, item.baseUnit)} · stock ${baseQuantity(item.stockBase, item.baseUnit)}</span>
                </div>
                <div class="shopping-qty">
                  ${purchaseQuantity(item.recommendedQuantity, item.supply.purchaseUnit)}
                  ${item.hasCost ? `<span>${money(item.estimatedCost)}</span>` : ''}
                </div>
              </div>
            `
          )
          .join('')}
      </div>
      <p class="sim-note">
        Costo estimado total: <strong>${money(plan.budget)}</strong>.
        ${plan.averageWeeklySales !== null
          ? `Es aproximadamente el <strong>${percent(plan.budget / plan.averageWeeklySales)}</strong> de tus ventas semanales promedio.`
          : 'Registra ventas para comparar este gasto contra tus ingresos semanales.'}
      </p>
    </div>
  `;
}

export function render(ctx) {
  const anchor = anchorDate(ctx);
  const week = getWeekRange(anchor);
  const asOfDate = week.end >= ctx.today ? ctx.today : week.end;
  const plan = ctx.store.getPurchasePlan(anchor, asOfDate);

  const incompleteNotice = plan.complete
    ? ''
    : notice({
        tone: 'warning',
        iconName: 'alert',
        title: 'Hay conteos pendientes en esta semana',
        text: `Faltan conteos finales para: ${plan.missingCounts.join(', ')}. El consumo de la semana elegida está incompleto; el promedio de 4 semanas y la recomendación se calculan con lo que haya registrado.`,
        action: '<button class="button button-small button-soft" data-go="inventario">Hacer conteos</button>'
      });

  return `
    ${pageHeader({
      eyebrow: 'Inventario por semana',
      title: 'Consumo semanal',
      subtitle: 'Cuánto consumes en promedio por semana y qué conviene comprar con base en eso',
      actions: '<button class="button button-small no-print" type="button" data-go="compras">Registrar compra</button>'
    })}

    <div class="week-toolbar no-print">
      <div class="field">
        <label for="plan-date">Semana que quieres comparar</label>
        <input id="plan-date" name="planDate" type="date" value="${week.start}">
      </div>
      <div class="week-nav">
        <button class="button button-small" type="button" data-plan-prev>${icon('arrowLeft')} Anterior</button>
        <button class="button button-small" type="button" data-plan-current>Semana actual</button>
        <button class="button button-small" type="button" data-plan-next>Siguiente ${icon('arrowRight')}</button>
      </div>
    </div>

    ${incompleteNotice}
    ${renderStats(plan)}

    <section class="section">
      <div class="section-heading">
        <div>
          <h2>Consumo promedio por semana</h2>
          <p>${formatWeekRange(week.start, week.end)} · promedio de 4 semanas hasta ${plan.asOfDate}</p>
        </div>
      </div>
      ${renderTable(plan)}
    </section>

    ${renderRecommendation(plan)}
    ${renderNoData(plan)}
  `;
}

export function bind(root, ctx) {
  const anchor = anchorDate(ctx);
  const dateInput = root.querySelector('#plan-date');

  dateInput?.addEventListener('change', () => {
    if (!isValidDateString(dateInput.value)) return;
    ctx.state.planDate = dateInput.value;
    ctx.refresh();
  });

  root.querySelector('[data-plan-prev]')?.addEventListener('click', () => {
    ctx.state.planDate = addDays(anchor, -7);
    ctx.refresh();
  });

  root.querySelector('[data-plan-next]')?.addEventListener('click', () => {
    ctx.state.planDate = addDays(anchor, 7);
    ctx.refresh();
  });

  root.querySelector('[data-plan-current]')?.addEventListener('click', () => {
    ctx.state.planDate = ctx.today;
    ctx.refresh();
  });

  root.querySelectorAll('[data-go]').forEach((button) => {
    button.addEventListener('click', () => ctx.navigate(button.dataset.go));
  });

  root.querySelectorAll('[data-buy-supply]').forEach((button) => {
    button.addEventListener('click', () => {
      ctx.navigate('compras', {
        supplyId: button.dataset.buySupply,
        quantity: button.dataset.buyQuantity || ''
      });
    });
  });
}
