(() => {
  "use strict";
  const config=JSON.parse(document.getElementById("showroom-data").textContent);
  const {items,pilot,categories,t,ix,lang,assets}=config;
  const bySku=new Map(items.map(item=>[item.sku,item]));
  const index=new Map(items.map(item=>[item.sku,normalizeCatalogText(
    [...item.name,...item.pack,item.code,item.barcode,item.barcode ? item.barcode.padStart(14,"0") : ""].join(" "))]));
  const el=id=>document.getElementById(id);
  const number=new Intl.NumberFormat(lang==="ar" ? "ar" : "he-IL");
  const limit=6;
  const canvas=el("scene"), viewport=el("viewport"), language=el("language");
  const languagePath=language.getAttribute("href");
  let state, shown=[], currentPage=[], chosen=null, photoMode=false, revision=0, timer=0;
  let engine=null, enginePromise=null, unavailable=false, initialModels=null;

  function node(tag, className, text) {
    const element=document.createElement(tag);
    if (className) element.className=className;
    if (text!==undefined) element.textContent=text;
    return element;
  }
  function picture(item,folder,full=false,lazy=false) {
    const image=node("img");
    if (lazy) image.loading="lazy";
    image.alt=full ? item.name[ix] : "";
    image.decoding="async";
    image.src=assets+folder+"/"+item.sku+".webp";
    return image;
  }
  function readState() {
    const p=new URLSearchParams(location.hash.slice(1));
    const cat=p.get("cat") || "featured";
    return {cat:cat==="featured" || cat==="all" || Object.hasOwn(categories,cat) ? cat : "featured",
      q:(p.get("q") || "").slice(0,160), page:Math.max(0,Math.min(items.length,parseInt(p.get("p"),10)||0)),
      view:p.get("v")==="list" ? "list" : "shelf", sku:bySku.has(p.get("sku")) ? p.get("sku") : "",
      at:bySku.has(p.get("at")) ? p.get("at") : ""};
  }
  function serial(value) {
    const p=new URLSearchParams();
    if (value.cat!=="featured") p.set("cat",value.cat);
    if (value.q) p.set("q",value.q);
    if (value.page) p.set("p",value.page);
    if (value.view==="list") p.set("v","list");
    if (value.at && !value.sku) p.set("at",value.at);
    if (value.sku) p.set("sku",value.sku);
    return p.size ? "#"+p.toString() : "";
  }
  function filtered(value) {
    const terms=normalizeCatalogText(value.q).trim().split(/\s+/).filter(Boolean);
    const group=value.cat==="featured" && !terms.length ? pilot.map(s=>bySku.get(s)).filter(Boolean) :
      value.cat==="all" || value.cat==="featured" ? items : items.filter(p=>p.category===value.cat);
    return terms.length ? group.filter(item=>terms.every(word=>index.get(item.sku).includes(word))) : group;
  }
  function normalize(value) {
    if (value.q && value.cat==="featured") value.cat="all";
    let matches=filtered(value);
    if (value.sku) {
      let pos=matches.findIndex(item=>item.sku===value.sku);
      if (pos<0) {
        value.cat=bySku.get(value.sku).category; value.q="";
        matches=filtered(value); pos=matches.findIndex(item=>item.sku===value.sku);
      }
      value.page=Math.floor(pos/limit);
    }
    value.page=Math.max(0, Math.min(value.page,Math.ceil(matches.length/limit)-1));
    return matches;
  }
  function update(next, method="push", record={}, typing=false) {
    next={...state,...next};
    const matches=normalize(next);
    const hash=serial(next);
    const url=location.pathname+location.search+hash;
    if (hash===location.hash) history.replaceState(record,"",url);
    else if (method==="replace") history.replaceState(record,"",url);
    else history.pushState(record,"",url);
    state=next; photoMode=false; render(matches,typing);
  }
  function openSku(sku) {
    if (!bySku.has(sku)) return;
    const origin=state.view;
    const shelfUrl=location.pathname+location.search+serial({...state,at:sku});
    history.replaceState({focusSku:sku,scrollY:window.scrollY},"",shelfUrl);
    update({sku,at:sku},"push",{detailOrigin:lang});
    viewport.focus({preventScroll:true});
    if (origin==="list" || viewport.getBoundingClientRect().top<0) viewport.scrollIntoView({block:"nearest"});
    el("announcer").textContent=t.detail+" · "+bySku.get(sku).name[ix];
  }
  function focusItem(sku,y) {
    requestAnimationFrame(()=>{
      const target=[...document.querySelectorAll('[data-pick]')].find(button=>button.dataset.pick===sku && !button.closest("[hidden]") && button.getClientRects().length);
      (target || el("find")).focus({preventScroll:true});
      if (typeof y==="number") window.scrollTo(0,y);
    });
  }
  function closeProduct() {
    if (history.state?.detailOrigin===lang) { history.back(); return; }
    const sku=state.sku;
    update({sku:"",at:sku},"replace");
    focusItem(sku);
  }
  function buttonFor(item,cls) {
    const button=node("button",cls);
    button.type="button"; button.dataset.pick=item.sku;
    button.setAttribute("aria-label",item.name[ix]+" · "+item.pack[ix]+(item.code ? " · "+item.code : ""));
    return button;
  }
  function drawFallbackShelf() {
    const shots=[], targets=[];
    for (const item of currentPage) {
      const button=buttonFor(item,"shot"), holder=node("span","shot-img");
      holder.append(item.photo ? picture(item,"thumbs") : node("span","data-unit",item.pack[ix]));
      const caption=node("span","shelf-copy");
      caption.append(node("span","shot-name",item.name[ix]),node("small","",item.pack[ix]));
      button.append(holder,caption);
      shots.push(button);
      const label=buttonFor(item,"shelf-label");
      label.append(caption.cloneNode(true));
      targets.push(label);
    }
    el("photo-shelf").replaceChildren(...shots);
    el("labels").replaceChildren(...targets);
  }
  function shelfLayout() {
    const grid=el("photo-shelf"), bounds=grid.getBoundingClientRect();
    const width=bounds.width-2*parseFloat(getComputedStyle(grid).paddingLeft);
    const slots=[...grid.children].map(shot=>{
      const image=shot.firstElementChild.getBoundingClientRect();
      const copy=shot.lastElementChild.getBoundingClientRect();
      return {x:copy.left-bounds.left+copy.width/2,top:copy.top-bounds.top,
        width:copy.width,captionHeight:copy.height,imageHeight:image.height};
    });
    const labels=el("labels").children;
    slots.forEach((slot,i)=>Object.assign(labels[i].style,{left:slot.x+"px",top:slot.top+"px",
      width:slot.width+"px",height:slot.captionHeight+"px"}));
    return {slots,width};
  }
  function drawFallbackDetail(item) {
    const panel=el("photo-detail");
    panel.classList.toggle("has-photo",item.photo);
    if (item.photo) panel.replaceChildren(picture(item,"photos",true));
    else {
      const card=node("div","text-spec");
      card.append(node("small","",t.textOnly),node("strong","",item.pack[ix]));
      panel.replaceChildren(card);
    }
  }
  function fillInfo(item) {
    const ref=el("reference");
    ref.classList.toggle("text-ref",!item.photo);
    ref.replaceChildren(item.photo ? picture(item,"thumbs") : node("span","ref-unit",item.pack[ix]));
    el("item-category").textContent=categories[item.category];
    el("item-name").textContent=item.name[ix];
    const values=[[t.unit,item.pack[ix]],[t.case,item.carton],[t.code,item.code],[t.barcode,item.barcode]];
    if (item.dimensionsMm) values.push([t.sizes,item.dimensionsMm.join(" × ")]);
    const facts=values.filter(([,value])=>value).map(([key,value])=>{
      const pair=node("div"), dd=node("dd");
      dd.append(node("bdi","",value)); pair.append(node("dt","",key),dd);
      return pair;
    });
    el("facts").replaceChildren(...facts);
    el("inspect").hidden=Boolean(state.sku);
    el("inspect").dataset.pick=item.sku;
  }
  function drawList() {
    const fragment=document.createDocumentFragment();
    for (const item of shown) {
      const li=node("li"), button=buttonFor(item,"row-button"), identity=node("span");
      const thumb=node("span");
      if (item.photo) thumb.append(picture(item,"thumbs",false,true));
      identity.append(node("strong","",item.name[ix]));
      const ids=node("small");
      if (item.code) ids.append(t.code+" ",node("bdi","",item.code));
      if (item.barcode) ids.append(item.code ? " · " : "",t.barcode+" ",node("bdi","",item.barcode));
      identity.append(ids);
      const arrow=node("span","arrow","←"); arrow.setAttribute("aria-hidden","true");
      button.append(thumb,identity,node("span","layout-unit",item.pack[ix]),arrow);
      li.append(button);fragment.append(li);
    }
    el("rows").replaceChildren(fragment);
  }
  function showFlat(detail) {
    viewport.classList.remove("rendered");
    el("labels").hidden=true;
    el("viewer-controls").hidden=true;
    el("photo-detail").hidden=!detail; el("photo-shelf").hidden=detail;
    el("photo-toggle").hidden=true;
    el("render-status").textContent=detail && !chosen.photo ? t.textOnly : t.flat;
    if (detail) el("viewer-note").textContent=chosen.photo ? t.photo : t.textOnly;
  }
  function startInitialModels() {
    if (location.protocol!=="http:" && location.protocol!=="https:") return;
    const paths=state.sku ? ["detail/"+state.sku] : currentPage.filter(item=>item.photo).map(item=>"shelf/"+item.sku);
    const controller=new AbortController();
    const pending=new Map(paths.map(path=>[path,fetch(assets+path+".glb",{signal:controller.signal,priority:"low"})]));
    // Navigation can cancel the whole batch before the renderer has consumed it.
    Promise.allSettled(pending.values());
    initialModels={controller,pending};
  }
  function stopInitialModels() {
    initialModels?.controller.abort();
    initialModels=null;
  }
  function takeInitialModel(path) {
    const started=initialModels?.pending.get(path);
    initialModels?.pending.delete(path);
    return started;
  }
  function loadEngine() {
    if (enginePromise) return enginePromise;
    enginePromise=new Promise((resolve,reject)=>{
      let context;
      try { context=canvas.getContext("webgl2",{antialias:true,alpha:false,powerPreference:"low-power"}); } catch {}
      if (!context) {unavailable=true;resolve(null);return;}
      const script=node("script");script.fetchPriority="high";script.src=assets+"engine.js";
      script.onload=()=>{
        try {
          engine=window.ShukhaScene.mount(canvas,context,assets,{
            pick:openSku,
            cardText:item=>({heading:t.textOnly,pack:item.pack[ix]}),
            shelfLayout, takeInitialModel,
            lost:()=>{ stopInitialModels(); unavailable=true; revision++; showFlat(Boolean(state.sku)); },
            restored:()=>{ unavailable=false; render(); },
            layout:()=>{if (!state.sku && state.view==="shelf") render();}
          });
          resolve(engine);
        } catch(error) { stopInitialModels(); unavailable=true;reject(error); }
      };
      script.onerror=()=>{stopInitialModels();unavailable=true;reject(new Error("Renderer unavailable"));};
      document.head.append(script);
      startInitialModels();
    });
    return enginePromise;
  }
  function offerPhoto() {
    el("photo-toggle").hidden=!state.sku || !chosen.photo || !chosen.coverage || chosen.coverage==="none" || unavailable;
    el("photo-toggle").textContent=photoMode ? t.model : t.photo;
  }
  async function displayScene(id) {
    const detail=Boolean(state.sku);
    try {
      const world=await loadEngine();
      if (id!==revision) return;
      if (!world) { showFlat(detail); return; }
      const ready=detail ? await world.product(chosen) : await world.shelf(currentPage);
      if (id!==revision || !ready) return;
      // Transfer keyboard focus when progressive enhancement replaces a focused photo tile.
      const focused=document.activeElement?.closest("#photo-shelf [data-pick]")?.dataset.pick;
      viewport.classList.add("rendered");
      el("photo-detail").hidden=true; el("photo-shelf").hidden=true;
      el("labels").hidden=detail; el("viewer-controls").hidden=!detail;
      el("render-status").textContent=t.model;
      if (detail) { el("viewer-note").textContent=t[chosen.coverage==="all" ? "full" : "front"]+" "+t.keyboard; offerPhoto(); }
      if(focused) [...el("labels").children].find(link=>link.dataset.pick===focused)?.focus({preventScroll:true});
    } catch(error) {
      if (id!==revision || error.name==="AbortError") return;
      engine?.suspend(); showFlat(detail);
      if (detail && !unavailable) {photoMode=true;offerPhoto();}
    }
  }
  function render(matches=normalize(state),typing=false) {
    const id=++revision;
    clearTimeout(timer);
    const lastPage=currentPage;
    shown=matches;
    currentPage=shown.slice(state.page*limit,(state.page+1)*limit);
    const detail=Boolean(state.sku), list=state.view==="list" && !detail;
    const keepShelf=typing && !detail && !list && viewport.dataset.mode==="shelf" &&
      viewport.classList.contains("rendered") && lastPage.length===currentPage.length &&
      currentPage.every((item,i)=>item===lastPage[i]);
    if (!keepShelf) { stopInitialModels(); engine?.suspend(); }
    chosen=detail ? bySku.get(state.sku) : currentPage.find(p=>p.sku===state.at) ||
      (state.cat==="featured" ? currentPage.find(p=>p.sku==="7290002954040") : null) || currentPage[0];
    language.href=languagePath+serial(state);
    if (el("find").value!==state.q) el("find").value=state.q;
    el("category").value=state.cat;
    el("results").textContent=shown.length===items.length ? number.format(items.length)+" "+t.found :
      t.countOf.replace("{n}",number.format(shown.length)).replace("{total}",number.format(items.length));
    el("view-list").setAttribute("aria-pressed",String(state.view==="list"));
    el("view-shelf").setAttribute("aria-pressed",String(state.view==="shelf"));
    el("empty").hidden=shown.length>0;
    el("listing").hidden=!list || !shown.length;
    el("shop").hidden=list || !shown.length;
    if (list) drawList(); else el("rows").replaceChildren();
    if (list || !chosen) return;
    viewport.dataset.mode=detail ? "detail":"shelf";
    viewport.tabIndex=detail ? 0 : -1;
    viewport.setAttribute("aria-label",detail ? chosen.name[ix] : t.shelfPhoto);
    if (detail) viewport.setAttribute("aria-describedby","viewer-note");
    else viewport.removeAttribute("aria-describedby");
    el("bay-name").textContent=detail ? chosen.name[ix] : (categories[state.cat] || t[state.cat==="featured" ? "pilot" : "all"]);
    el("back").hidden=!detail;
    el("back").lastElementChild.textContent=state.view==="list" ? t.returnList : t.return;
    el("pager").hidden=detail;
    el("viewer-note").hidden=!detail;
    el("position").textContent=t.page+" "+number.format(state.page+1)+" / "+number.format(Math.ceil(shown.length/limit));
    const endOfPilot=state.cat==="featured" && (state.page+1)*limit>=shown.length;
    el("prev").disabled=state.page===0;
    el("next").disabled=!endOfPilot && (state.page+1)*limit>=shown.length;
    el("next-name").textContent=endOfPilot ? t.all : t.next;
    fillInfo(chosen);
    if (keepShelf) return;
    if (detail) drawFallbackDetail(chosen); else drawFallbackShelf();
    showFlat(detail);
    if (photoMode) {offerPhoto();return;}
    if (unavailable || (detail ? chosen.coverage==="none" : !currentPage.some(item=>item.photo))) return;
    el("render-status").textContent=t.loading;
    // Text and photos update on every keypress. Only build models for the settled query.
    if (typing) timer=setTimeout(()=>displayScene(id),180);
    else if (engine) displayScene(id);
    else timer=setTimeout(()=>displayScene(id),0);
  }

  document.addEventListener("click",event=>{
    const button=event.target.closest("[data-pick]");
    if (button) {openSku(button.dataset.pick);return;}
    const action=event.target.closest("[data-control]");
    if (action) engine?.control(action.dataset.control);
  });
  viewport.addEventListener("keydown",event=>{
    if (!state.sku || !viewport.classList.contains("rendered")) return;
    const action={ArrowLeft:"left",ArrowRight:"right","+":"zoomIn","=":"zoomIn","-":"zoomOut",Home:"reset"}[event.key];
    if (action) {event.preventDefault();engine?.control(action);}
    if (event.key==="Escape") {event.preventDefault();closeProduct();}
  });
  el("back").addEventListener("click",closeProduct);
  el("photo-toggle").addEventListener("click",()=>{photoMode=!photoMode;render(); viewport.focus({preventScroll:true});});
  el("find").addEventListener("input",event=>update({q:event.target.value,page:0,sku:"",at:""},"replace",{},true));
  el("category").addEventListener("change",event=>update({cat:event.target.value,q:"",page:0,sku:"",at:""}));
  el("clear").addEventListener("click",()=>{update({cat:"all",q:"",page:0,sku:"",at:""});el("find").focus();});
  el("view-shelf").addEventListener("click",()=>update({view:"shelf",sku:""}));
  el("view-list").addEventListener("click",()=>update({view:"list",sku:""}));
  el("prev").addEventListener("click",()=>update({page:state.page-1,at:""}));
  el("next").addEventListener("click",()=>update(state.cat==="featured" && (state.page+1)*limit>=shown.length ?
    {cat:"all",page:0,at:""} : {page:state.page+1,at:""}));
  function restore() {
    state=readState();photoMode=false;render();
    if (!state.sku && history.state?.focusSku) focusItem(history.state.focusSku,history.state.scrollY);
  }
  window.addEventListener("popstate",restore);
  window.addEventListener("pagehide",event=>{
    clearTimeout(timer);stopInitialModels();revision++;
    if (event.persisted) engine?.suspend(); else engine?.dispose();
  });
  window.addEventListener("pageshow",event=>{if(event.persisted) restore();});
  document.documentElement.classList.add("ready");
  restore();
})();
