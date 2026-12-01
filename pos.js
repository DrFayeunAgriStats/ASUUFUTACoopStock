'use strict';

const posSessionKey = 'asuu-pos-session';
let cart = new Map();
let cartProducts;
let syncing = false;
const queueKey = () => 'asuu-pending:' + window.coopConfig.url + ':' + coopSession.uid;
const pendingSales = () => coopSession?.role === 'staff'
  ? JSON.parse(localStorage.getItem(queueKey()) || '[]') : [];
const pendingStock = id => {
  const confirmed = new Set(state.ledger.map(row => row.checkout_id));
  return sum(pendingSales().filter(sale => !confirmed.has(sale.id))
    .flatMap(sale => sale.lines.filter(line => line.product === id).map(line => line.qty)));
};

function rememberWorkspace() {
  try { sessionStorage.setItem(posSessionKey, JSON.stringify({ session: coopSession, snapshot: state })); }
  catch { /* Checkout can continue in the current page. */ }
}

function resumeWorkspace() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(posSessionKey) || 'null');
    if (!saved?.session?.uid || !saved.snapshot) return false;
    coopSession = saved.session;
    state = saved.snapshot;
    displayCoopWorkspace();
    syncSales();
    return true;
  } catch { return false; }
}

function saleFromLedger(id) {
  const rows = state.ledger.filter(row => row.type === 'sale' && (row.checkout_id || row.id) === id);
  if (!rows.length) return null;
  return {
    id, at: rows[0].sold_at || rows[0].at, actor: rows[0].actor,
    lines: rows.map(row => ({ name: name(row.product), qty: -row.qty, price: row.price ?? row.amount / -row.qty }))
  };
}

function printSale(sale, pending, narrow = false) {
  const receipt = $('print-receipt');
  receipt.classList.toggle('narrow', narrow);
  receipt.innerHTML = '<h1>ASUU FUTA Cooperatives Ltd</h1><p>Sales receipt<br>' +
    esc(sale.id) + '<br>' + date(sale.at) + ' WAT' +
    (sale.actor ? '<br>Cashier: ' + esc(sale.actor) : '') + '</p>' +
    (pending ? '<p><strong>Recorded at checkout · pending cloud sync</strong></p>' : '') +
    (!workspaceMode ? '<p><strong>DEMO</strong></p>' : '') +
    '<table>' + sale.lines.map(line => '<tr><td>' + esc(line.name) + '<br>' + line.qty +
      ' × ' + money(line.price) + '</td><td>' + money(line.qty * line.price) + '</td></tr>').join('') +
    '</table><p><strong>Total ' + money(sum(sale.lines.map(line => line.qty * line.price))) + '</strong></p>';
  document.body.classList.add('printing-receipt');
  try { window.print(); }
  finally { document.body.classList.remove('printing-receipt'); }
}

function receiptButtons(id) {
  return '<button class="secondary" type="button" data-print-sale="' + esc(id) + '">Print receipt</button>';
}

function posStatus() {
  if (!workspaceMode || coopSession?.role !== 'staff') return '';
  const sales = pendingSales();
  return '<section class="panel" id="pos-status"><strong>' + (navigator.onLine ? 'Online' : 'Offline') +
    ' · ' + sales.length + ' awaiting sync</strong> ' +
    '<button class="secondary" type="button" data-sync-sales>Sync sales</button>' +
    (sales.length ? '<ul>' + sales.map(sale => '<li>' + esc(sale.id) + ' · ' + date(sale.at) +
      ' · ' + money(sum(sale.lines.map(line => line.qty * line.price))) +
      (sale.error ? ' · ' + esc(sale.error) : '') + ' ' + receiptButtons(sale.id) + '</li>').join('') + '</ul>' : '') +
    '</section>';
}

function openCheckout() {
  if (!navigator.locks || !crypto.randomUUID) {
    $('toast').textContent = 'Use an up-to-date browser over HTTPS or localhost for checkout.';
    return;
  }
  cart = new Map();
  cartProducts = state.products;
  const dialog = $('dialog');
  dialog.innerHTML = '<h2>Checkout</h2><form id="checkout">' +
    '<label>Scan barcode or enter SKU<input id="scan-code" autocomplete="off" maxlength="64"></label>' +
    '<button type="button" class="secondary" id="add-code">Add code</button>' +
    '<label>Find product<select id="checkout-product"><option value="">Choose product</option>' +
    state.products.map(product => '<option value="' + esc(product.id) + '">' + esc(product.name) + '</option>').join('') +
    '</select></label><button type="button" class="secondary" id="add-item">Add product</button>' +
    '<div id="cart-lines"></div><p id="cart-total" class="checkout-total"></p>' +
    '<label>Receipt paper<select id="receipt-width"><option value="80">80 mm</option><option value="58">58 mm</option></select></label>' +
    '<p id="checkout-error" class="error" role="alert"></p><div class="actions">' +
    '<button type="button" class="secondary" data-action="cancel">Cancel</button>' +
    '<button type="submit" class="primary">Save and print receipt</button></div></form>';
  dialog.showModal();
  $('scan-code').focus();
  const add = product => {
    const error = $('checkout-error');
    const quantity = (cart.get(product?.id) || 0) + 1;
    if (!product) { error.textContent = 'No product matches that code.'; return; }
    if (quantity > Math.min(stock(product.id), 1000000)) { error.textContent = 'Available stock has already been added.'; return; }
    if (cart.size >= 100 && !cart.has(product.id)) { error.textContent = 'Limit each receipt to 100 different products.'; return; }
    cart.set(product.id, quantity);
    error.textContent = '';
    $('scan-code').value = '';
    renderCart();
    $('scan-code').focus();
  };
  const scan = () => {
    const code = $('scan-code').value.trim().toUpperCase();
    if (!code) return;
    const product = state.products.find(item => item.barcode === code) ||
      state.products.find(item => item.sku.toUpperCase() === code);
    add(product);
    if (!product) $('scan-code').select();
  };
  $('scan-code').addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); scan(); }
  });
  $('add-code').onclick = scan;
  $('add-item').onclick = () => add(state.products.find(item => item.id === $('checkout-product').value));
  $('cart-lines').addEventListener('change', event => {
    const field = event.target;
    if (!field.dataset.qty) return;
    if (!field.checkValidity()) { field.reportValidity(); return; }
    cart.set(field.dataset.qty, Number(field.value));
    updateCartTotal();
  });
  $('cart-lines').addEventListener('click', event => {
    const id = event.target.closest('button')?.dataset.remove;
    if (id) { cart.delete(id); renderCart(); $('scan-code').focus(); }
  });
  $('checkout').addEventListener('submit', saveCheckout);
  renderCart();
}

function updateCartTotal() {
  $('cart-total').textContent = 'Total ' + money(sum([...cart].map(([id, qty]) =>
    qty * cartProducts.find(product => product.id === id).price)));
  $('checkout').querySelector('[type=submit]').disabled = !cart.size;
}

function renderCart() {
  $('cart-lines').innerHTML = table(['Item', 'Unit price', 'Quantity', ''], [...cart].map(([id, qty]) => [
    esc(name(id)), money(cartProducts.find(product => product.id === id).price),
    '<input type="number" aria-label="Quantity for ' + esc(name(id)) + '" required min="1" max="' +
      Math.min(stock(id), 1000000) + '" step="1" data-qty="' + esc(id) + '" value="' + qty + '">',
    '<button type="button" class="secondary" data-remove="' + esc(id) + '">Remove</button>'
  ]));
  updateCartTotal();
}

async function saveCheckout(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('[type=submit]');
  if (submit.disabled || !canAct('sale')) return;
  submit.disabled = true;
  const narrow = $('receipt-width').value === '58';
  const session = coopSession;
  const checkoutProducts = cartProducts;
  const lock = workspaceMode ? queueKey() : 'asuu-demo-checkout';
  try {
    const sale = await navigator.locks.request(lock, () => {
      if (workspaceMode && session !== coopSession) throw Error('Sign in again to save this sale.');
      if (!workspaceMode) state = withExpandedCatalogue(JSON.parse(localStorage.getItem(key) || 'null'));
      const lines = [...cart].map(([id, qty]) => {
        const product = state.products.find(item => item.id === id);
        if (!product || !Number.isInteger(qty) || qty < 1 || qty > Math.min(stock(id), 1000000)) {
          throw Error('Check available quantities before saving.');
        }
        if (product.price !== checkoutProducts.find(item => item.id === id)?.price) {
          throw Error('A selling price changed. Reopen checkout to confirm the new price.');
        }
        return { product: id, name: product.name, qty, price: product.price };
      });
      if (!lines.length) throw Error('Add an item to the receipt.');
      const checkout = { id: crypto.randomUUID(), at: new Date().toISOString(), lines, narrow };
      if (workspaceMode) {
        localStorage.setItem(lock, JSON.stringify([...pendingSales(), checkout]));
      } else {
        const ledger = [...state.ledger, ...lines.map(line => ({
          id: crypto.randomUUID(), checkout_id: checkout.id, type: 'sale', at: checkout.at, product: line.product,
          qty: -line.qty, price: line.price, amount: line.qty * line.price
        }))];
        localStorage.setItem(key, JSON.stringify({ ...state, ledger }));
        state = { ...state, ledger };
      }
      return checkout;
    });
    $('dialog').close();
    page = 'Sales';
    render();
    if (workspaceMode && navigator.onLine && pendingSales().length === 1) await syncSales();
    const confirmed = workspaceMode && saleFromLedger(sale.id);
    printSale(confirmed || sale, workspaceMode && !confirmed, narrow);
    if (workspaceMode && navigator.onLine && pendingSales().length > 1) syncSales();
  } catch (error) {
    const message = $('checkout-error') || $('toast');
    message.textContent = error.message;
  } finally { submit.disabled = false; }
}

async function syncSales() {
  if (syncing || !coopSession || !navigator.onLine) return;
  const session = coopSession;
  syncing = true;
  try {
    if (session.role !== 'staff' || !navigator.locks || !pendingSales().length) {
      await loadCoopWorkspace();
      return;
    }
    const lock = queueKey();
    await navigator.locks.request(lock, async () => {
      const sales = pendingSales();
      for (const sale of sales) {
        if (session !== coopSession) return;
        try {
          await coopRequest('/rest/v1/rpc/coop_checkout', { body: {
            p_id: sale.id, p_sold_at: sale.at,
            p_lines: sale.lines.map(({ product, qty, price }) => ({ product, qty, price }))
          } });
          delete sale.error;
        } catch (error) {
          if (session !== coopSession) return;
          if (!['22023', '23514', 'P0002', '23505', '42501'].includes(error.code)) throw error;
          sale.error = error.message + ' Contact EXCO to reconcile this receipt.';
        }
      }
      if (session !== coopSession) return;
      localStorage.setItem(lock, JSON.stringify(sales));
      await loadCoopWorkspace();
      if (session !== coopSession) return;
      const confirmed = new Set(state.ledger.map(row => row.checkout_id));
      localStorage.setItem(lock, JSON.stringify(sales.filter(sale => !confirmed.has(sale.id))));
    });
  } catch (error) {
    if (coopSession) $('toast').textContent = error.message;
  } finally {
    syncing = false;
    if (coopSession === session) render();
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (button?.matches('[data-sync-sales]')) syncSales();
  if (!button?.dataset.printSale) return;
  const id = button.dataset.printSale;
  const local = pendingSales().find(sale => sale.id === id);
  const confirmed = saleFromLedger(id);
  if (confirmed || local) printSale(confirmed || local, !confirmed, ($('paper-size') ? $('paper-size').value === '58' : local?.narrow));
});

if (workspaceMode) {
  window.setInterval(() => {
    if (pendingSales().some(sale => !sale.error)) syncSales();
  }, 30000);
}
window.addEventListener('online', () => { if (coopSession) syncSales(); });
window.addEventListener('offline', () => { if (coopSession) render(); });
window.addEventListener('storage', event => {
  if (coopSession?.role === 'staff' && event.key === queueKey()) render();
});

function openBarcodeEditor() {
  const dialog = $('dialog');
  dialog.innerHTML = '<h2>Edit barcode</h2><form id="barcode-editor">' +
    select('product', 'Product', [['', 'Choose product'], ...state.products.map(item => [item.id, item.name + ' · ' + item.sku])]) +
    '<label>Barcode<input name="barcode" autocomplete="off" maxlength="64" pattern="[A-Za-z0-9\\-]{1,64}"></label>' +
    '<p>Clear the field to remove the barcode.</p><p class="error" role="alert"></p>' +
    '<div class="actions"><button class="secondary" type="button" data-action="cancel">Cancel</button>' +
    '<button class="primary" type="submit">Save barcode</button></div></form>';
  const form = $('barcode-editor');
  const { product, barcode } = form.elements;
  product.onchange = () => {
    barcode.value = state.products.find(item => item.id === product.value)?.barcode || '';
    if (product.value) barcode.focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled || !canAct('barcode')) return;
    submit.disabled = true;
    try {
      await coopRequest('/rest/v1/rpc/coop_set_barcode', {
        body: { p_product: product.value, p_barcode: barcode.value.trim().toUpperCase() }
      });
      if (form.isConnected) dialog.close();
      $('toast').textContent = 'Barcode saved.';
      try { await loadCoopWorkspace(); }
      catch { if (coopSession) $('toast').textContent = 'Barcode saved. Refresh the product catalogue.'; }
    } catch (error) {
      form.querySelector('.error').textContent = error.code === '23505'
        ? 'Another product already uses this barcode.' : error.message;
    } finally { submit.disabled = false; }
  };
  dialog.showModal();
}
