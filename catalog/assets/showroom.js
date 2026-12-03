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
  const featured=pilot.map(s=>bySku.get(s)).filter(Boolean);
  const ordered=[...featured,...items.filter(item=>!pilot.includes(item.sku))];
  const viewport=el("viewport"), language=el("language");
  let canvas=el("scene");
  const opening=el("shelf-opening");
  let openingWidth=0, openingHeight=0;
  const languagePath=language.getAttribute("href");
  let state, shown=[], currentPage=[], chosen=null, revision=0, timer=0;
  let engine=null, enginePromise=null, unavailable=false, initialModels=null, pendingFocus=null;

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
    const cat=p.get("cat") || "all";
    return {cat:cat==="featured" || cat==="all" || Object.hasOwn(categories,cat) ? cat : "featured",
      q:(p.get("q") || "").slice(0,160), page:Math.max(0,Math.min(items.length,parseInt(p.get("p"),10)||0)),
      view:p.get("v")==="list" ? "list" : "shelf", sku:bySku.has(p.get("sku")) ? p.get("sku") : "",
      at:bySku.has(p.get("at")) ? p.get("at") : ""};
  }
  function serial(value) {
    const p=new URLSearchParams();
    if (value.cat!=="all") p.set("cat",value.cat);
    if (value.q) p.set("q",value.q);
    if (value.page) p.set("p",value.page);
    if (value.view==="list") p.set("v","list");
    if (value.at && !value.sku) p.set("at",value.at);
    if (value.sku) p.set("sku",value.sku);
    return p.size ? "#"+p.toString() : "";
  }
  function filtered(value) {
    const terms=normalizeCatalogText(value.q).trim().split(/\s+/).filter(Boolean);
    const group=value.cat==="featured" && !terms.length ? featured :
      value.cat==="all" || value.cat==="featured" ? ordered : items.filter(p=>p.category===value.cat);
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
    state=next; render(matches,typing);
  }
  function openSku(sku) {
    if (!bySku.has(sku)) return;
    const origin=state.view;
    const page=Math.max(0,Math.floor(shown.findIndex(item=>item.sku===sku)/limit));
    const shelfUrl=location.pathname+location.search+serial({...state,page,at:sku});
    history.replaceState({focusSku:sku,scrollY:window.scrollY},"",shelfUrl);
    update({sku,at:sku},"push",{detailOrigin:lang});
    viewport.focus({preventScroll:true});
    if (origin==="list" || viewport.getBoundingClientRect().top<0) viewport.scrollIntoView({block:"nearest"});
    el("announcer").textContent=t.detail+" · "+bySku.get(sku).name[ix];
  }
  function focusItem(sku,y) {
    const id=revision;
    const focus=()=>{
      if (id!==revision) return;
      const target=[...document.querySelectorAll('#labels [data-pick], #photo-shelf [data-pick], #shelf-stream [data-pick], #rows [data-pick]')]
        .find(button=>button.dataset.pick===sku && !button.closest("[hidden]") && button.getClientRects().length);
      if (!target && viewport.getAttribute("aria-busy")==="true") {pendingFocus=focus;return;}
      pendingFocus=null;
      (target || el("find")).focus({preventScroll:true});
      if (typeof y==="number") window.scrollTo(0,y);
      else target?.scrollIntoView({block:"nearest"});
    };
    requestAnimationFrame(focus);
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
  function shelfTile(item) {
    const button=buttonFor(item,"shot"), holder=node("span","shot-img");
    if (item.photo) {
      const image=node("img"); image.alt=""; image.decoding="async";
      image.dataset.src=assets+"thumbs/"+item.sku+".webp";
      holder.append(image);
    } else holder.append(node("span","data-unit",item.pack[ix]));
    const caption=node("span","shelf-copy");
    caption.append(node("span","shot-name",item.name[ix]),node("small","",item.pack[ix]));
    button.append(holder,caption);
    return button;
  }
  function drawFallbackShelf() {
    const shots=[], targets=[];
    for (const item of currentPage) {
      const shot=shelfTile(item);
      shots.push(shot);
      const label=buttonFor(item,"shelf-label");
      label.append(shot.lastElementChild.cloneNode(true));
      targets.push(label);
    }
    el("photo-shelf").replaceChildren(...shots);
    el("labels").replaceChildren(...targets);
  }
  function measureGrid(grid) {
    const bounds=grid.getBoundingClientRect();
    const width=bounds.width-2*parseFloat(getComputedStyle(grid).paddingLeft);
    const slots=[...grid.children].map(shot=>{
      const image=shot.firstElementChild.getBoundingClientRect();
      const copy=shot.lastElementChild.getBoundingClientRect();
      return {x:copy.left-bounds.left+copy.width/2,top:copy.top-bounds.top,
        width:copy.width,captionHeight:copy.height,imageHeight:image.height};
    });
    return {slots,width};
  }
  function shelfLayout() {
    const layout=measureGrid(el("photo-shelf"));
    const labels=el("labels").children;
    layout.slots.forEach((slot,i)=>{
      Object.assign(labels[i].style,{left:slot.x+"px",top:slot.top+"px",width:slot.width+"px",height:slot.captionHeight+"px"});
      labels[i].style.setProperty("--hit-height",slot.imageHeight+"px");
    });
    return layout;
  }
  // Scrolling uses normal document flow. A second renderer draws the stationary
  // shelves near the visitor once, leaving the main canvas free for inspection.
  const stream=el("shelf-stream");
  let paintCanvas=node("canvas","shelf-brush");
  paintCanvas.setAttribute("aria-hidden","true");
  const shelves=new Map(), nearby=new Set(), retained=new Set();
  let streamItems=[], painting=false, brush=null, drawing=null, brushFailed=false, streamTimer=0;
  const nearShelf=new IntersectionObserver(entries=>{
    for (const entry of entries) {
      if (!shelves.has(entry.target)) continue;
      if (entry.isIntersecting) {
        nearby.add(entry.target);
        if (retained.delete(entry.target)) retained.add(entry.target);
      }
      else {
        nearby.delete(entry.target);
        if (drawing===entry.target) brush?.suspend(false);
      }
    }
    paintNearby();
  },{rootMargin:"220px 0px"});
  const shelfResize=new ResizeObserver(entries=>{
    for (const entry of entries) {
      const data=shelves.get(entry.target);
      if (data && entry.contentRect.width && data.width!==entry.target.clientWidth) data.dirty=true;
    }
    paintNearby();
  });
  function photoShelf(section) {
    for (const image of section.querySelectorAll("img[data-src]")) {
      image.src=image.dataset.src; delete image.dataset.src;
    }
    section.classList.add("flat");
  }
  function dropFrame(section) {
    const data=shelves.get(section);
    if (data?.image) {
      data.image.width=0; data.image.height=0; data.image.remove(); data.image=null;
      data.dirty=true; section.classList.remove("painted");
    }
    retained.delete(section);
  }
  async function paintLiveShelf(section,data,image) {
    if (brushFailed || unavailable || !await loadEngine()) return false;
    if (!shelves.has(section) || !nearby.has(section) || stream.hidden) return false;
    section.append(paintCanvas);
    if (!brush) {
      const gl=paintCanvas.getContext("webgl2",{antialias:true,alpha:false,powerPreference:"low-power"});
      if (!gl) {brushFailed=true;return false;}
      brush=window.ShukhaScene.mount(paintCanvas,gl,assets,{
        preview:true, shelfLayout:()=>measureGrid(shelves.get(drawing).grid),
        cardText:item=>({heading:t.textOnly,pack:item.pack[ix]}),
        lost:()=>{brushFailed=true;}, restored:()=>{brushFailed=false;refreshShelves();}
      });
      paintCanvas=brush.canvas;
    }
    drawing=section;
    if (!await brush.shelf(data.items)) return false;
    image.width=paintCanvas.width; image.height=paintCanvas.height;
    const bitmap=window.createImageBitmap && image.getContext("bitmaprenderer");
    if (bitmap) {
      const frame=await createImageBitmap(paintCanvas);
      if (!shelves.has(section)) {frame.close();return false;}
      bitmap.transferFromImageBitmap(frame);
    } else image.getContext("2d").drawImage(paintCanvas,0,0);
    return true;
  }
  async function paintNearby() {
    if (painting || stream.hidden || document.hidden) return;
    painting=true;
    try {
      for (;;) {
        const section=[...nearby].find(s=>shelves.get(s)?.dirty && s.clientWidth);
        if (!section || stream.hidden || document.hidden) break;
        const data=shelves.get(section), width=section.clientWidth;
        data.dirty=false; data.width=width;
        try {
          if (!data.items.some(item=>item.photo)) {photoShelf(section);continue;}
          const image=node("canvas","shelf-frame");
          image.setAttribute("aria-hidden","true");
          const capture=captureFor(data.items,data.grid);
          if (capture) {
            const source=frameImage(capture.url);
            await source.decode();
            if (!shelves.has(section) || !nearby.has(section) || stream.hidden || width!==section.clientWidth) {
              data.dirty=true;continue;
            }
            if (!paintFrame(image,source,capture.cuts,measureGrid(data.grid).slots,width,section.clientHeight)) {
              photoShelf(section);continue;
            }
          } else if (!await paintLiveShelf(section,data,image)) {
            if (!nearby.has(section) || stream.hidden) data.dirty=true;
            else if (shelves.has(section)) photoShelf(section);
            continue;
          }
          dropFrame(section);
          data.grid.after(image);data.image=image;data.dirty=section.clientWidth!==width;
          section.classList.add("painted");retained.add(section);
          for (const old of retained) {
            if (retained.size<=4) break;
            if (!nearby.has(old)) dropFrame(old);
          }
        } catch {
          if (shelves.has(section)) photoShelf(section);
        } finally {
          drawing=null; brush?.suspend(false); paintCanvas.remove();
        }
      }
    } finally { painting=false; }
  }
  function refreshShelves() {
    for (const data of shelves.values()) data.dirty=true;
    paintNearby();
  }
  function hideShelves() {
    stream.hidden=true;
    if (drawing) brush?.suspend(false);
  }
  function setShelves(products) {
    stream.hidden=!products.length;
    if (products.length===streamItems.length && products.every((item,i)=>item===streamItems[i])) {
      paintNearby();return;
    }
    nearShelf.disconnect(); shelfResize.disconnect(); nearby.clear();
    for (const section of retained) dropFrame(section);
    shelves.clear();
    if (drawing) brush.suspend(false);
    stream.replaceChildren(); streamItems=products;
    const fragment=document.createDocumentFragment();
    for (let i=0;i<products.length;i+=limit) {
      const section=node("section","stream-shelf"), grid=node("div","photo-shelf");
      const batch=products.slice(i,i+limit);
      section.setAttribute("aria-label",t.page+" "+number.format(2+i/limit));
      grid.append(...batch.map(shelfTile)); section.append(grid); fragment.append(section);
      shelves.set(section,{items:batch,grid,page:1+i/limit,dirty:true,width:0});
    }
    stream.append(fragment);
    for (const section of shelves.keys()) {nearShelf.observe(section);shelfResize.observe(section);}
  }
  document.addEventListener("visibilitychange",paintNearby);
  let scrollFrame=0;
  window.addEventListener("scroll",()=>{
    if (scrollFrame || stream.hidden || state.sku || state.view!=="shelf") return;
    scrollFrame=requestAnimationFrame(()=>{
      scrollFrame=0;
      if (stream.hidden || state.sku || state.view!=="shelf") return;
      if (state.at) {
        const selected=el("shop").querySelector(`.shot[data-pick="${CSS.escape(state.at)}"]`);
        const bounds=selected?.getBoundingClientRect();
        if (bounds && bounds.bottom>0 && bounds.top<innerHeight) return;
      }
      const y=innerHeight*.45;
      const section=[...nearby].find(s=>{
        const box=s.getBoundingClientRect();
        return box.top<=y && box.bottom>=y;
      });
      const shelf=shelves.get(section);
      const page=shelf?.page || 0;
      if (page===state.page || (!shelf && viewport.getBoundingClientRect().bottom<y)) return;
      state.page=page; state.at="";
      chosen=shelf?.items[0] || currentPage[0];
      fillInfo(chosen);
      const hash=serial(state);
      language.href=languagePath+hash;
      history.replaceState(null,"",location.pathname+location.search+hash);
    });
  },{passive:true});
  function captureFor(products,grid) {
    const columns=getComputedStyle(grid).gridTemplateColumns.split(" ").length;
    const key=products.map(item=>item.sku).join(",");
    const featuredShelf=key===pilot.join(",");
    const frame=(featuredShelf ? config.opening : config.shelfFrames?.[key])?.[columns];
    if (!frame) return null;
    const path=featuredShelf ? "featured-"+columns+".webp?v="+frame.digest.slice(0,12) : "shelves/"+frame.digest+".webp";
    return {cuts:frame.cuts,url:new URL(assets+path,document.baseURI).href};
  }
  function frameImage(url) {
    const hint=el("opening-image")?.preview;
    if (hint?.src===url) return hint;
    const image=new Image();image.decoding="async";image.src=url;
    return image;
  }
  function paintFrame(target,image,cuts,slots,width,height) {
    const rows=slots.filter((slot,i)=>i===0 || Math.abs(slot.top-slots[i-1].top)>1);
    if (!width || !height || cuts.length!==2*rows.length+2) return false;
    const ratio=Math.min(devicePixelRatio || 1,1.65,image.naturalWidth/width);
    target.width=Math.round(width*ratio);target.height=Math.round(height*ratio);
    const context=target.getContext("2d");
    if (!context) return false;
    // Align the rendered rails with the measured, translated captions.
    const stops=[0,...rows.flatMap(row=>[row.top,row.top+row.captionHeight]),height].map(y=>Math.round(y*ratio));
    for (let i=1;i<stops.length;i++) {
      const top=cuts[i-1]*image.naturalHeight, bottom=cuts[i]*image.naturalHeight;
      if (stops[i]>stops[i-1] && bottom>top) context.drawImage(image,0,top,image.naturalWidth,bottom-top,
        0,stops[i-1],target.width,stops[i]-stops[i-1]);
    }
    return true;
  }
  function showOpeningShelf(id) {
    const capture=captureFor(currentPage,el("photo-shelf"));
    if (!capture) return false;
    const image=frameImage(capture.url),width=canvas.clientWidth,height=canvas.clientHeight;
    function paint() {
      if (id!==revision) return;
      if (width!==canvas.clientWidth || height!==canvas.clientHeight) {showOpeningShelf(id);return;}
      if (!paintFrame(opening,image,capture.cuts,shelfLayout().slots,width,height)) {displayScene(id);return;}
      openingWidth=width;openingHeight=height;opening.hidden=false;
      el("labels").hidden=false;el("render-status").textContent=t.model;
      viewport.setAttribute("aria-busy","false");pendingFocus?.();
    }
    if (image.complete && image.naturalWidth) paint();
    else image.decode().then(paint,()=>{if (id===revision) displayScene(id);});
    return true;
  }
  function drawFallbackDetail(item) {
    const panel=el("photo-detail");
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
    if (state.sku && item.photo) {
      const original=node("a","original-photo");
      original.href=assets+"photos/"+item.sku+".webp";
      original.setAttribute("aria-label",t.photo+" · "+item.name[ix]);
      original.title=t.photo;
      original.append(picture(item,"thumbs"));
      ref.replaceChildren(original);
    } else ref.replaceChildren(item.photo ? picture(item,"thumbs") : node("span","ref-unit",item.pack[ix]));
    el("item-category").textContent=categories[item.category];
    el("item-name").textContent=state.sku ? t.detail : item.name[ix];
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
    const showOpening=!detail && !opening.hidden;
    viewport.classList.remove("rendered");
    viewport.setAttribute("aria-busy","false");
    el("labels").hidden=!showOpening;
    if (detail) drawFallbackDetail(chosen);
    else if (!showOpening) for (const image of el("photo-shelf").querySelectorAll("img[data-src]")) {
      image.src=image.dataset.src; delete image.dataset.src;
    }
    el("photo-detail").hidden=!detail; el("photo-shelf").hidden=detail || showOpening;
    el("render-status").textContent=detail && !chosen.photo ? t.textOnly : t.flat;
    if (detail) el("viewer-note").textContent=chosen.photo ? t.photo : t.textOnly;
    pendingFocus?.();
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
      const script=node("script");script.fetchPriority="high";script.src=assets+"engine.js"+(config.revision ? "?v="+config.revision : "");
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
          canvas=engine.canvas;
          resolve(engine);
        } catch(error) { stopInitialModels(); unavailable=true;reject(error); }
      };
      script.onerror=()=>{stopInitialModels();unavailable=true;reject(new Error("Renderer unavailable"));};
      document.head.append(script);
      startInitialModels();
    });
    return enginePromise;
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
      viewport.setAttribute("aria-busy","false");
      el("photo-detail").hidden=true; el("photo-shelf").hidden=true;
      el("labels").hidden=detail;
      el("render-status").textContent=t.model;
      if(focused) [...el("labels").children].find(link=>link.dataset.pick===focused)?.focus({preventScroll:true});
      pendingFocus?.();
    } catch(error) {
      if (id!==revision || error.name==="AbortError") return;
      engine?.suspend(); showFlat(detail);
      if (detail && !unavailable) {
        const retry=node("a","",t.retryModel);
        retry.href=location.href;
        retry.addEventListener("click",event=>{event.preventDefault();render();viewport.focus({preventScroll:true});});
        el("viewer-note").append(" · ",retry);
      }
    }
  }
  function render(matches=normalize(state),typing=false) {
    const id=++revision;
    clearTimeout(timer);
    const lastPage=currentPage;
    shown=matches;
    currentPage=shown.slice(0,limit);
    const detail=Boolean(state.sku), list=state.view==="list" && !detail;
    const keepShelf=typing && !detail && !list && viewport.dataset.mode==="shelf" &&
      (viewport.classList.contains("rendered") || !opening.hidden) && lastPage.length===currentPage.length &&
      currentPage.every((item,i)=>item===lastPage[i]);
    if (!keepShelf) {
      stopInitialModels(); engine?.suspend(); pendingFocus=null;
      viewport.classList.remove("rendered"); opening.hidden=true;
      viewport.setAttribute("aria-busy","false");
    }
    chosen=detail ? bySku.get(state.sku) : shown.find(p=>p.sku===state.at) ||
      (currentPage[0]===featured[0] ? currentPage.find(p=>p.sku==="7290002954040") : null) || currentPage[0];
    el("catalog-title").textContent=detail ? chosen.name[ix] : t.title;
    el("views").hidden=el("browse-tools").hidden=el("intro-note").hidden=detail;
    el("bay-heading").classList.toggle("sr",detail);
    el("back").hidden=!detail;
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
    clearTimeout(streamTimer);
    if (detail || list) hideShelves();
    else if (typing) {
      hideShelves();
      streamTimer=setTimeout(()=>setShelves(shown.slice(limit)),180);
    } else setShelves(shown.slice(limit));
    if (list || !chosen) return;
    viewport.dataset.mode=detail ? "detail":"shelf";
    viewport.tabIndex=detail ? 0 : -1;
    viewport.setAttribute("aria-label",detail ? chosen.name[ix] : t.shelfPhoto);
    if (detail) viewport.setAttribute("aria-describedby","viewer-note");
    else viewport.removeAttribute("aria-describedby");
    el("bay-name").textContent=detail ? chosen.name[ix] : (categories[state.cat] || t[state.cat==="featured" ? "pilot" : "all"]);
    if (detail) el("back").href=location.pathname+location.search+serial({...state,sku:"",at:state.sku});
    el("back").lastElementChild.textContent=state.view==="list" ? t.returnList : t.return;
    el("viewer-note").hidden=!detail;
    fillInfo(chosen);
    if (keepShelf) return;
    if (!detail) drawFallbackShelf();
    if (detail ? unavailable || chosen.coverage==="none" : !currentPage.some(item=>item.photo)) {
      showFlat(detail);
      return;
    }
    viewport.setAttribute("aria-busy","true");
    el("photo-shelf").hidden=true; el("photo-detail").hidden=true;
    el("labels").hidden=true;
    if (detail) el("viewer-note").replaceChildren(t.gesture,
      node("span","sr"," "+t[chosen.coverage==="all" ? "full" : "front"]+" "+t.keyboard));
    el("render-status").textContent=t.loading;
    if (!detail && showOpeningShelf(id)) return;
    if (unavailable) {showFlat(detail);return;}
    // The results and product details update as the buyer types. Build the settled shelf once.
    if (typing) timer=setTimeout(()=>displayScene(id),180);
    else if (engine) displayScene(id);
    else timer=setTimeout(()=>displayScene(id),0);
  }

  document.addEventListener("click",event=>{
    const button=event.target.closest("[data-pick]");
    if (button) openSku(button.dataset.pick);
  });
  viewport.addEventListener("keydown",event=>{
    if (!state.sku || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key==="Escape") {event.preventDefault();closeProduct();return;}
    if (!viewport.classList.contains("rendered")) return;
    const action={ArrowLeft:"left",ArrowRight:"right","+":"zoomIn","=":"zoomIn","-":"zoomOut",Home:"reset"}[event.key];
    if (action) {event.preventDefault();engine?.control(action);}
  });
  el("back").addEventListener("click",event=>{
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault(); closeProduct();
  });
  el("find").addEventListener("input",event=>update({q:event.target.value,page:0,sku:"",at:""},"replace",{},true));
  el("category").addEventListener("change",event=>update({cat:event.target.value,q:"",page:0,sku:"",at:""}));
  el("clear").addEventListener("click",()=>{update({cat:"all",q:"",page:0,sku:"",at:""});el("find").focus();});
  el("view-shelf").addEventListener("click",()=>update({view:"shelf",sku:""}));
  el("view-list").addEventListener("click",()=>update({view:"list",sku:""}));
  function restore() {
    state=readState();render();
    if (!state.sku && history.state?.focusSku) focusItem(history.state.focusSku,history.state.scrollY);
    else if (!state.sku && state.view==="shelf" && state.page) {
      el("shelf-stream").children[state.page-1]?.scrollIntoView({block:"start"});
    } else if (!state.sku) window.scrollTo(0,0);
  }
  window.addEventListener("popstate",restore);
  const openingResize=new ResizeObserver(()=>{
    if (!opening.hidden && (canvas.clientWidth!==openingWidth || canvas.clientHeight!==openingHeight)) showOpeningShelf(revision);
  });
  openingResize.observe(viewport);
  window.addEventListener("pagehide",event=>{
    clearTimeout(timer);clearTimeout(streamTimer);stopInitialModels();revision++;
    if (drawing) brush?.suspend(false);
    if (event.persisted) engine?.suspend();
    else { nearShelf.disconnect();shelfResize.disconnect();brush?.dispose();openingResize.disconnect();engine?.dispose(); }
  });
  window.addEventListener("pageshow",event=>{if(event.persisted) restore();});
  document.documentElement.classList.add("ready");
  restore();
})();
