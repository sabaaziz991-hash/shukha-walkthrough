// Published Pages forms operate in the current document only.
function initWalkthrough() {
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
  const reviewHeading = review.querySelector('[data-quote-heading]');
  const orderHeading = reviewHeading.textContent;
  const language = document.documentElement.lang;
  const money = new Intl.NumberFormat(language+'-IL',{style:'currency',currency:'ILS'});
  const choices = [...order.querySelectorAll('[data-price]')];
  order.addEventListener('submit',event => {
    event.preventDefault();
    const lines = document.createDocumentFragment();
    let total = 0;
    let requiresQuote = false;
    for (const row of choices) {
      const digits = row.querySelector('.qty-control input').value
        .replace(/[٠-٩]/g,d => d.charCodeAt(0)-1632).replace(/[۰-۹]/g,d => d.charCodeAt(0)-1776);
      const qty = Number(digits);
      if (!qty) continue;
      const price = row.dataset.price;
      const line = document.createElement('div');
      line.className = 'record';
      const subtotal = document.createElement('bdi');
      if (price === '') {
        requiresQuote = true;
        subtotal.textContent = qty + ' × ' + row.querySelector('.unit-price').textContent.trim();
      } else {
        const amount = qty * Number(price);
        total += amount;
        subtotal.textContent = qty+' × '+money.format(Number(price)/100)+' = '+money.format(amount/100);
      }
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
    reviewHeading.textContent = requiresQuote ? reviewHeading.dataset.quoteHeading : orderHeading;
    review.querySelector('[data-review-total]').textContent = requiresQuote
      ? order.querySelector('[data-total]').dataset.quote : money.format(total/100);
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
}
initWalkthrough();
document.addEventListener('portal:form',initWalkthrough);
