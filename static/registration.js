function initRegistration(stepIndex) {
  const form = document.querySelector('[data-registration]');
  if (!form) return;
  const steps = [...form.querySelectorAll('[data-step]')];
  const progress = form.querySelector('[data-progress]');
  const back = form.querySelector('[data-back]');
  const next = form.querySelector('[data-next]');
  const submit = form.querySelector('[type=submit]');
  const destination = form.elements.destination;
  const terms = form.elements.terms;
  const creditInfo = form.querySelector('#credit-info');
  const alternate = form.querySelector('#alternate-address');
  const review = form.querySelector('[data-review]');
  let active = 0;

  function setDestination() {
    alternate.hidden = destination.value !== 'other';
    for (const input of alternate.querySelectorAll('input')) {
      input.required = !alternate.hidden;
      input.disabled = alternate.hidden;
    }
  }

  function setTerms() {
    creditInfo.hidden = terms.value !== 'credit';
    if (creditInfo.hidden) terms.removeAttribute('aria-describedby');
    else terms.setAttribute('aria-describedby','credit-info');
  }

  function updateReview() {
    for (const row of review.querySelectorAll('[data-answer]')) {
      const key = row.dataset.answer;
      const field = form.elements.namedItem(key);
      const value = field?.selectedOptions ? field.selectedOptions[0].textContent : field?.value.trim();
      row.hidden = !field?.value || field.disabled || (key === 'destination' && !alternate.hidden);
      row.querySelector('dd').textContent = value || '';
    }
  }

  function show(index, focus = true) {
    active = index;
    form.dataset.currentStep = String(index);
    steps.forEach((step, i) => {
      step.hidden = i !== index;
      if (i === index) progress.children[i].setAttribute('aria-current','step');
      else progress.children[i].removeAttribute('aria-current');
    });
    back.hidden = index === 0;
    next.hidden = index === steps.length - 1;
    submit.hidden = !next.hidden;
    if (next.hidden) updateReview();
    if (focus) steps[index].querySelector('h2').focus();
  }

  function validStep(index) {
    const invalid = steps[index].querySelector('input:invalid, select:invalid');
    if (!invalid) return true;
    show(index, false);
    invalid.reportValidity();
    return false;
  }

  form.noValidate = true;
  progress.hidden = review.hidden = false;
  setDestination();
  setTerms();
  destination.addEventListener('change',setDestination);
  terms.addEventListener('change',setTerms);
  back.addEventListener('click',() => show(active-1));
  next.addEventListener('click',() => { if (validStep(active)) show(active+1); });
  form.addEventListener('submit',event => {
    if (active < steps.length-1) {
      event.preventDefault();
      next.click();
    } else if (!steps.every((_, i) => validStep(i))) event.preventDefault();
  });
  const errors = form.querySelector('[data-form-errors]');
  function errorStep(field) { return steps.indexOf(field.closest('[data-step]')); }
  show(errors ? errorStep(form.querySelector(errors.querySelector('a').hash)) : Math.max(0,Math.min(steps.length-1, stepIndex || 0)), false);
  if (errors) {
    errors.focus();
    errors.addEventListener('click',event => {
      const link = event.target.closest('a');
      if (!link) return;
      event.preventDefault();
      const input = form.querySelector(link.hash);
      show(errorStep(input), false);
      input.focus();
    });
  }
}

initRegistration(0);
document.addEventListener('portal:form', event => initRegistration(event.detail.step));
