// Translate an open form in place. Unsaved values stay in this document's memory.
(() => {
  let pending = false;
  const formSelector = "[data-registration], [data-order]";
  document.addEventListener("click", async event => {
    const link = event.target.closest("a.lang");
    const form = document.querySelector(formSelector);
    if (!link || !form || event.defaultPrevented || event.button !== 0 || event.metaKey ||
        event.ctrlKey || event.altKey || event.shiftKey || link.origin !== location.origin) return;
    event.preventDefault();
    if (pending) return;
    pending = true;
    link.setAttribute("aria-busy","true");
    try {
      const response = await fetch(link.href, {mode:"same-origin", credentials:"same-origin", redirect:"error", cache:"no-store"});
      if (!response.ok) throw new Error("Translation unavailable");
      const translated = new DOMParser().parseFromString(await response.text(),"text/html");
      const next = translated.querySelector(form.hasAttribute("data-order") ? "[data-order]" : "[data-registration]");
      if (!next || !form.isConnected) throw new Error("Form has changed");
      const activeStep = Number(form.dataset.currentStep || 0);
      const reviewOpen = document.querySelector("[data-review-order]:not([hidden])");
      const finished = document.querySelector("[data-registration-done]:not([hidden]), [data-order-done]:not([hidden])");
      // Keep the latest edits, including any made while the localized page was loading.
      for (const input of form.querySelectorAll("input,select,textarea")) {
        if (input.type === "hidden" && !["intent","revision"].includes(input.name)) continue;
        const peer = input.name ? next.elements.namedItem(input.name) : translated.getElementById(input.id);
        if (!peer || !next.contains(peer) || input.tagName !== peer.tagName || input.type !== peer.type) continue;
        if (input.type === "password") { peer.replaceWith(input); continue; }
        if (["radio","checkbox"].includes(input.type)) peer.checked = input.checked;
        else peer.value = input.value;
      }
      const main = translated.querySelector("main");
      main.querySelectorAll("script").forEach(script => script.remove());
      document.documentElement.lang = translated.documentElement.lang;
      document.title = translated.title;
      document.querySelector("meta[name=description]").content = translated.querySelector("meta[name=description]").content;
      const currentAuth = document.querySelector("#portal-auth-status");
      if (currentAuth) currentAuth.dataset.unavailable = translated.querySelector("#portal-auth-status").dataset.unavailable;
      for (const selector of ["header","main","footer","a.skip"]) {
        document.querySelector(selector).replaceWith(translated.querySelector(selector));
      }
      history.replaceState(null,"",link.href);
      document.dispatchEvent(new CustomEvent("portal:form",{detail:{step:activeStep}}));
      if (finished) {
        next.hidden = true;
        const done = document.querySelector(next.hasAttribute("data-order") ? "[data-order-done]" : "[data-registration-done]");
        if (done) { done.hidden = false; done.focus(); }
      } else if (reviewOpen) next.requestSubmit();
      else document.querySelector("a.lang")?.focus({preventScroll:true});
    } catch {
      const message = form.querySelector("[data-language-error]") || document.createElement("p");
      message.dataset.languageError = "";
      message.setAttribute("role","alert");
      message.textContent = document.documentElement.lang === "ar" ?
        "تعذّر تبديل اللغة. بقيت التفاصيل في النموذج. حاولوا مجددًا." : "החלפת השפה נכשלה. הפרטים נשמרו בטופס. נסו שוב.";
      form.prepend(message);
    } finally {
      pending = false;
      link.removeAttribute("aria-busy");
    }
  });
})();
