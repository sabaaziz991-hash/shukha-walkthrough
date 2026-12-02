(() => {
  const stage=document.querySelector(".warehouse-stage");
  if (!stage) return;
  stage.tabIndex=0;
  stage.setAttribute("aria-keyshortcuts","ArrowLeft ArrowRight Home");
  stage.setAttribute("aria-description",stage.dataset.help);
  let viewer, loading=false, unavailable=false, grip=null, mouseX=null, angle=0;

  function fallback() {
    unavailable=true;
    stage.removeAttribute("tabindex");
    stage.removeAttribute("aria-keyshortcuts");
    stage.removeAttribute("aria-description");
    stage.classList.remove("ready","interactive");
  }
  async function aim(value) {
    if (unavailable) return;
    angle=Math.max(-1,Math.min(1,value));
    if (viewer) {viewer.aim(angle);return;}
    if (loading) return;
    loading=true;
    stage.setAttribute("aria-busy","true");
    const canvas=document.createElement("canvas");
    let gl;
    try {
      gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"default"});
      if (!gl) {fallback();return;}
      const module=await import(new URL(stage.dataset.module,document.baseURI).href);
      stage.append(stage.querySelector("template").content.cloneNode(true));
      viewer=await module.buildWarehouse(stage,canvas,gl,fallback);
      viewer.setActive(true);viewer.aim(angle);
    } catch {
      canvas.remove();gl?.getExtension("WEBGL_lose_context")?.loseContext();fallback();
    } finally {
      loading=false;stage.removeAttribute("aria-busy");
    }
  }
  stage.addEventListener("pointerdown",event=>{
    if (!event.isPrimary || event.button!==0 || unavailable) return;
    grip={id:event.pointerId,x:event.clientX,y:event.clientY,angle,drag:false};
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener("pointerenter",event=>{mouseX=event.clientX;});
  stage.addEventListener("pointermove",event=>{
    if (!event.isPrimary || unavailable) return;
    if (grip?.id===event.pointerId) {
      const dx=event.clientX-grip.x, dy=event.clientY-grip.y;
      if (!grip.drag) {
        if (Math.max(Math.abs(dx),Math.abs(dy))<6) return;
        if (Math.abs(dy)>Math.abs(dx)) {grip=null;return;}
        grip.drag=true;
      }
      aim(grip.angle-dx*2.4/stage.clientWidth);
    } else if (event.pointerType==="mouse" && !event.buttons) {
      const previous=mouseX ?? (stage.getBoundingClientRect().left+stage.clientWidth/2);
      aim(angle-(event.clientX-previous)*1.5/stage.clientWidth);
    }
    mouseX=event.clientX;
  },{passive:true});
  stage.addEventListener("pointerleave",()=>{mouseX=null;});
  stage.addEventListener("lostpointercapture",()=>{grip=null;});
  stage.addEventListener("keydown",event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || !["ArrowLeft","ArrowRight","Home"].includes(event.key)) return;
    event.preventDefault();aim(event.key==="Home" ? 0 : angle+(event.key==="ArrowLeft" ? -.2 : .2));
  });
})();
