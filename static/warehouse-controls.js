(() => {
  const stage=document.querySelector(".warehouse-stage");
  if (!stage) return;
  const film=stage.querySelector("video"), motion=document.querySelector(".scene-toggle");
  const tour=document.querySelector(".tour-toggle"), status=document.querySelector(".scene-status");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)"), compact=matchMedia("(max-width:700px)");
  const exploreLabel=tour.textContent;
  let moving=!reduced.matches && !navigator.connection?.saveData;
  let visible=false, exploring=false, loading=false, movieFailed=false, resumeTime=0, viewer;

  function labels() {
    motion.hidden=exploring || movieFailed;
    motion.setAttribute("aria-pressed",String(moving));
    motion.textContent=moving ? motion.dataset.pause : motion.dataset.resume;
    motion.setAttribute("aria-label",motion.textContent);
    motion.title=motion.textContent;
    tour.setAttribute("aria-pressed",String(exploring));
    tour.textContent=exploring ? tour.dataset.return : exploreLabel;
  }
  function playback() {
    if (!visible || document.hidden || !moving || exploring || movieFailed) {
      film.pause();
      return;
    }
    const src=compact.matches ? film.dataset.mobile : film.dataset.desktop;
    if (film.getAttribute("src")!==src) {
      resumeTime=film.currentTime;
      film.classList.remove("playable");
      film.src=src;
    }
    film.play().catch(error=>{
      if (error.name==="NotAllowedError") {moving=false;labels();}
    });
  }
  film.addEventListener("loadedmetadata",()=>{
    if (resumeTime && Number.isFinite(film.duration)) film.currentTime=resumeTime%film.duration;
    resumeTime=0;
  });
  film.addEventListener("playing",()=>film.classList.add("playable"));
  film.addEventListener("error",()=>{
    movieFailed=true;film.classList.remove("playable");labels();
  });
  motion.addEventListener("click",()=>{moving=!moving;labels();playback();});
  reduced.addEventListener("change",()=>{
    if (reduced.matches) {moving=false;labels();playback();}
  });
  compact.addEventListener("change",playback);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;playback();});
  observer.observe(stage);
  document.addEventListener("visibilitychange",playback);

  function fallback() {
    exploring=false;
    stage.classList.remove("ready","interactive");
    stage.removeAttribute("tabindex");
    tour.hidden=true;
    status.textContent=movieFailed ? tour.dataset.still : "";
    labels();playback();
  }
  tour.addEventListener("click",async()=>{
    exploring=!exploring;
    labels();playback();
    if (!exploring) {
      viewer?.setActive(false);
      stage.classList.remove("ready");
      status.textContent="";
      return;
    }
    if (loading) return;
    let canvas,gl;
    try {
      if (!viewer) {
        loading=true;tour.setAttribute("aria-busy","true");
        canvas=document.createElement("canvas");
        gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"default"});
        if (!gl) {fallback();return;}
        const module=await import(new URL(stage.dataset.module,document.baseURI).href);
        stage.append(stage.querySelector("template").content.cloneNode(true));
        viewer=await module.buildWarehouse(stage,canvas,gl,fallback);
      }
      if (exploring) {
        const phase=film.duration ? 2*Math.PI*film.currentTime/film.duration : 0;
        viewer.setOrbit(.55*Math.sin(phase));viewer.setActive(true);
        status.textContent=tour.dataset.help;
        stage.focus({preventScroll:true});
      }
    } catch {
      canvas?.remove();gl?.getExtension("WEBGL_lose_context")?.loseContext();fallback();
    } finally {
      loading=false;tour.removeAttribute("aria-busy");
    }
  });
  tour.hidden=false;
  labels();
})();
