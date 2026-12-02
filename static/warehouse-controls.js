(() => {
  const stage=document.querySelector(".warehouse-stage");
  if (!stage) return;
  const film=stage.querySelector("video");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)"), compact=matchMedia("(max-width:700px)");
  let moving=!reduced.matches && !navigator.connection?.saveData;
  let visible=false, exploring=false, loading=false, movieFailed=false, resumeTime=0, viewer;
  let unavailable=false, grip=null, startAngle=0, targetAngle=0;
  stage.tabIndex=0;
  stage.setAttribute("aria-keyshortcuts","Space Enter ArrowLeft ArrowRight Home Escape");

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
      if (error.name==="NotAllowedError") moving=false;
    });
  }
  film.addEventListener("loadedmetadata",()=>{
    if (resumeTime && Number.isFinite(film.duration)) film.currentTime=resumeTime%film.duration;
    resumeTime=0;
  });
  film.addEventListener("playing",()=>film.classList.add("playable"));
  film.addEventListener("error",()=>{
    movieFailed=true;film.classList.remove("playable");
  });
  reduced.addEventListener("change",()=>{
    if (reduced.matches) {moving=false;playback();}
  });
  compact.addEventListener("change",playback);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;playback();});
  observer.observe(stage);
  document.addEventListener("visibilitychange",playback);

  function returnToFilm() {
    exploring=false;
    viewer?.setActive(false);
    playback();
  }
  function togglePlayback() {
    if (exploring) returnToFilm();
    else {moving=!moving;playback();}
  }
  function angle() {
    return exploring ? targetAngle : film.duration ? .55*Math.sin(2*Math.PI*film.currentTime/film.duration) : 0;
  }
  function fallback() {unavailable=true;returnToFilm();}
  async function explore(value) {
    if (unavailable) return;
    const entering=!exploring;
    if (entering) {startAngle=angle();exploring=true;film.pause();}
    targetAngle=Math.max(-1,Math.min(1,value));
    if (viewer) {
      if (entering) {viewer.setOrbit(startAngle);viewer.setActive(true);}
      viewer.aim(targetAngle);return;
    }
    if (loading) return;
    let canvas,gl;
    try {
      loading=true;stage.setAttribute("aria-busy","true");
      canvas=document.createElement("canvas");
      gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"default"});
      if (!gl) {fallback();return;}
      const module=await import(new URL(stage.dataset.module,document.baseURI).href);
      stage.append(stage.querySelector("template").content.cloneNode(true));
      viewer=await module.buildWarehouse(stage,canvas,gl,fallback);
      if (exploring) {
        viewer.setOrbit(startAngle);viewer.setActive(true);viewer.aim(targetAngle);
      }
    } catch {
      canvas?.remove();gl?.getExtension("WEBGL_lose_context")?.loseContext();fallback();
    } finally {
      loading=false;stage.removeAttribute("aria-busy");
    }
  }
  stage.addEventListener("pointerdown",event=>{
    if (!event.isPrimary || event.button!==0) return;
    grip={id:event.pointerId,x:event.clientX,y:event.clientY,angle:angle(),drag:false};
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointermove",event=>{
    if (grip?.id!==event.pointerId) return;
    const dx=event.clientX-grip.x, dy=event.clientY-grip.y;
    if (!grip.drag) {
      if (Math.max(Math.abs(dx),Math.abs(dy))<7) return;
      if (Math.abs(dy)>Math.abs(dx)) {grip=null;return;}
      grip.drag=true;
    }
    explore(grip.angle-dx*2.4/stage.clientWidth);
  },{passive:true});
  stage.addEventListener("pointerup",event=>{
    if (grip?.id!==event.pointerId) return;
    if (!grip.drag) togglePlayback();
    grip=null;
  });
  stage.addEventListener("lostpointercapture",()=>{grip=null;});
  stage.addEventListener("pointercancel",()=>{grip=null;});
  stage.addEventListener("keydown",event=>{
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if ([" ","Enter"].includes(event.key)) {event.preventDefault();if (!event.repeat) togglePlayback();}
    else if (event.key==="Escape" && exploring) {event.preventDefault();returnToFilm();}
    else if (["ArrowLeft","ArrowRight","Home"].includes(event.key)) {
      event.preventDefault();
      explore(event.key==="Home" ? 0 : angle()+(event.key==="ArrowLeft" ? -.2 : .2));
    }
  });
})();
