// Published Pages forms operate in the current document only.
(() => {
  function reveal(panel) {
    panel.hidden = false;
    panel.focus();
    panel.scrollIntoView({block:'start'});
  }

  const registration = document.querySelector('[data-registration]');
  if (registration) {
    registration.addEventListener('submit',event => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      registration.hidden = true;
      reveal(document.querySelector('[data-registration-done]'));
    });
    return;
  }

  const order = document.querySelector('[data-order]');
  if (!order) return;
  const review = document.querySelector('[data-review-order]');
  const language = document.documentElement.lang;
  const money = new Intl.NumberFormat(language+'-IL',{style:'currency',currency:'ILS'});
  const choices = [...order.querySelectorAll('[data-price]')];
  order.addEventListener('submit',event => {
    event.preventDefault();
    const lines = document.createDocumentFragment();
    let total = 0;
    for (const row of choices) {
      const digits = row.querySelector('.qty-control input').value
        .replace(/[٠-٩]/g,d => d.charCodeAt(0)-1632).replace(/[۰-۹]/g,d => d.charCodeAt(0)-1776);
      const qty = Number(digits);
      if (!qty) continue;
      const amount = qty * Number(row.dataset.price);
      total += amount;
      const line = document.createElement('div');
      line.className = 'record';
      const subtotal = document.createElement('bdi');
      subtotal.textContent = qty+' × '+money.format(Number(row.dataset.price)/100)+' = '+money.format(amount/100);
      line.append(row.querySelector('.purchase-product strong').cloneNode(true),
        row.querySelector('.purchase-product small').cloneNode(true), subtotal);
      lines.append(line);
    }
    if (!lines.childElementCount) {
      const empty = order.querySelector('#items');
      let error = order.querySelector('[data-quantity-error]');
      if (!error) {
        error = document.createElement('p');
        error.dataset.quantityError = '';
        error.className = 'form-errors';
        error.setAttribute('role','alert');
        error.textContent = language==='ar' ? 'اختاروا عبوة واحدة على الأقل.' : 'בחרו לפחות אריזה אחת.';
        empty.after(error);
      }
      empty.focus();
      return;
    }
    order.querySelector('[data-quantity-error]')?.remove();
    review.querySelector('[data-review-lines]').replaceChildren(lines);
    review.querySelector('[data-review-total]').textContent = money.format(total/100);
    for (const detail of review.querySelectorAll('[data-detail]')) {
      const value = order.elements[detail.dataset.detail].value.trim();
      detail.hidden = !value;
      detail.querySelector('bdi').textContent = value;
    }
    order.hidden = true;
    reveal(review);
  });
  review.querySelector('[data-edit]').addEventListener('click',() => {
    review.hidden = true;
    order.hidden = false;
    order.querySelector('#items').focus();
  });
  review.querySelector('[data-finish]').addEventListener('click',() => {
    review.hidden = true;
    reveal(document.querySelector('[data-order-done]'));
  });
})();
