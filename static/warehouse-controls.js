(() => {
  const stage = document.querySelector(".warehouse-stage");
  const button = document.querySelector(".scene-toggle");
  if (!stage || !button) return;
  const status = document.querySelector(".scene-status");
  let viewer, active = false, loading = false;
  button.hidden = false;
  function showState(playing) {
    active = playing;
    button.setAttribute("aria-pressed", String(playing));
    button.textContent = playing ? button.dataset.pause : button.dataset.resume;
    status.textContent = playing ? button.dataset.help : "";
  }
  function fallback() {
    stage.classList.remove("ready", "first-frame", "interactive");
    stage.removeAttribute("tabindex");
    button.hidden = true;
    status.textContent = button.dataset.still;
  }
  button.addEventListener("click", async () => {
    if (loading) return;
    if (viewer) { viewer.setActive(!active); showState(!active); return; }
    loading = true;
    button.setAttribute("aria-busy","true");
    button.textContent = button.dataset.loading;
    const canvas = document.createElement("canvas");
    let gl;
    try {
      gl = canvas.getContext("webgl2", {alpha:false, antialias:true, powerPreference:"default"});
      if (!gl) { fallback(); return; }
      const module = await import(new URL(stage.dataset.module, document.baseURI).href);
      stage.append(stage.querySelector("template").content.cloneNode(true));
      viewer = await module.buildWarehouse(stage, canvas, gl, fallback);
      viewer.setActive(true);
      showState(true);
    } catch {
      canvas.remove();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      fallback();
    } finally {
      button.removeAttribute("aria-busy");
      loading = false;
    }
  });
})();
