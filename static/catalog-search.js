function normalizeCatalogText(value) {
  return value.normalize('NFKD').replace(/\p{Mark}/gu, '').replace(/ـ/g, '').toLowerCase()
    .replace(/[٠-٩]/g, char => String(char.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, char => String(char.charCodeAt(0) - 1776));
}

function searchablePackage(row, label) {
  const barcode = row.dataset.barcode;
  const paddedBarcode = barcode ? barcode.padStart(14, '0') : '';
  return normalizeCatalogText([label, row.dataset.alternateName, paddedBarcode].join(' '));
}

(() => {
  const search = document.querySelector('[data-catalog-search]');
  if (!search) return;
  const groups = [...document.querySelectorAll('[data-catalog-section]')].map(section => ({
    section,
    items: [...section.querySelectorAll('[data-sku]')].map(row => ({
      row, words: searchablePackage(row, row.textContent)
    }))
  }));
  const message = document.querySelector('[data-catalog-results]');
  function filter() {
    const query = normalizeCatalogText(search.value).trim();
    const terms = query.split(/\s+/);
    let count = 0;
    for (const {section, items} of groups) {
      let matches = 0;
      for (const {row, words} of items) {
        row.hidden = !terms.every(term => words.includes(term));
        if (!row.hidden) matches++;
      }
      section.hidden = matches === 0;
      count += matches;
    }
    message.textContent = query ? (count ? message.dataset.matches + ' ' + count : message.dataset.empty) : '';
  }
  search.closest('[data-catalog-tools]').hidden = false;
  search.addEventListener('input', filter);
  window.addEventListener('pageshow', filter);
  filter();
})();
