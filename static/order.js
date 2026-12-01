const form = document.querySelector('[data-order]');
if (form) {
  const search = form.querySelector('#product-search');
  const categories = form.querySelector('#product-category');
  const groups = [...form.querySelectorAll('[data-category]')];
  const rows = [...form.querySelectorAll('[data-price]')];
  const total = form.querySelector('[data-total]');
  const count = form.querySelector('[data-packages]');
  const mobileCount = form.querySelector('[data-mobile-count]');
  const empty = form.querySelector('[data-empty]');
  const currency = new Intl.NumberFormat(document.documentElement.lang + '-IL', {style:'currency',currency:'ILS'});

  function normalize(value) {
    return value.normalize('NFKD').replace(/\p{Mark}/gu,'').replace(/ـ/g,'').toLowerCase()
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0)-1632))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0)-1776));
  }
  const catalog = rows.map(row => ({
    row, input:row.querySelector('input'), price:Number(row.dataset.price),
    words:normalize(row.querySelector('.purchase-product').textContent),
  }));
  function filter() {
    const words = normalize(search.value).trim().split(/\s+/);
    for (const item of catalog) item.row.hidden = !words.every(word => item.words.includes(word));
    for (const group of groups) {
      group.hidden = Boolean(categories.value && categories.value !== group.dataset.category)
        || !group.querySelector('[data-price]:not([hidden])');
    }
    empty.hidden = groups.some(group => !group.hidden);
  }
  function update() {
    let packages = 0, amount = 0;
    for (const {input, price, row} of catalog) {
      const value = normalize(input.value);
      const qty = /^\d{1,2}$/.test(value) ? Number(value) : 0;
      packages += qty;
      amount += price * qty;
      row.classList.toggle('chosen', qty > 0);
      row.querySelector('[data-delta="-1"]').disabled = qty <= 0;
      row.querySelector('[data-delta="1"]').disabled = qty >= 99;
    }
    count.textContent = packages;
    total.textContent = currency.format(amount / 100);
    mobileCount.textContent = packages ? '(' + packages + ')' : '';
  }
  form.querySelector('[data-tools]').hidden = false;
  form.querySelector('[data-live]').hidden = false;
  for (const button of form.querySelectorAll('[data-delta]')) button.hidden = false;
  search.addEventListener('input',filter);
  search.addEventListener('keydown',event => { if (event.key === 'Enter') event.preventDefault(); });
  categories.addEventListener('change',filter);
  form.addEventListener('input',event => {
    if (event.target.closest('.qty-control')) update();
  });
  form.addEventListener('click',event => {
    const button = event.target.closest('[data-delta]');
    if (!button) return;
    const input = button.parentElement.querySelector('input');
    const current = Number(normalize(input.value)) || 0;
    input.value = Math.max(0,Math.min(99,Math.trunc(current)+Number(button.dataset.delta)));
    update();
  });
  // A filtered row can still contain an invalid edit; reveal it before native
  // validation moves focus, and keep the other selected quantities intact.
  form.addEventListener('invalid',event => {
    if (!event.target.closest('[data-category]')) return;
    search.value = categories.value = '';
    filter();
  },true);
  window.addEventListener('pageshow',() => { filter(); update(); });
  update();
}
