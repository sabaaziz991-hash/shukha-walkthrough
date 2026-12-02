import * as THREE from "./vendor/three-r183/three.module.min.js";
import { GLTFLoader } from "./vendor/three-r183/loaders/GLTFLoader.js";
import { Reflector } from "./vendor/three-r183/objects/Reflector.js";

const motion = matchMedia("(prefers-reduced-motion: reduce)");
function sceneAsset(filename) {
  const url = new URL(filename, import.meta.url);
  url.search = new URL(import.meta.url).search;
  return url.href;
}


// Each closed cross-section follows the photographed silhouette. The curved
// front retains the original printing while the sides take light as the camera moves.
function packageGeometry({width,rows}, bottle, sides = 36, stride = 1) {
  const positions = [], uvs = [], indices = [];
  const rings = Math.ceil((rows.length-1)/stride);
  for (let j = 0; j <= rings; j++) {
    const v = j/rings;
    const [lo, hi] = rows[Math.round(v*(rows.length-1))];
    const mid = (lo+hi)/(2*width);
    const rx = (hi-lo+1)/(2*width);
    const thickness = bottle ? .9 : .17 + .23 * Math.sin(v * Math.PI);
    for (let k = 0; k <= sides; k++) {
      const angle = 2 * Math.PI * k / sides;
      const u = mid + rx * Math.sin(angle);
      positions.push(u - .5, v, rx * thickness * Math.cos(angle));
      uvs.push(u, v);
      if (k < sides && j < rings) {
        const i = j * (sides+1) + k;
        indices.push(i,i+1,i+sides+1, i+1,i+sides+2,i+sides+1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // The last vertex closes the UV seam. Average its two normals so that the
  // shoulder of a bottle catches a continuous highlight on both sides.
  const normals = geo.getAttribute("normal");
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j=0; j<=rings; j++) {
    const first = j*(sides+1), last = first+sides;
    a.fromBufferAttribute(normals,first).add(b.fromBufferAttribute(normals,last)).normalize();
    normals.setXYZ(first,a.x,a.y,a.z);
    normals.setXYZ(last,a.x,a.y,a.z);
  }
  return geo;
}

// The main camera sees both finishes. Their reflection cameras see only layer 0,
// avoiding a recursive render of one reflective surface inside the other.
function reflectiveSurface({ width, length, y, z, steel, compact }) {
  const reflector = new Reflector(new THREE.PlaneGeometry(width,length), {
    textureWidth:compact ? 320 : 640, textureHeight:compact ? 208 : 352, multisample:0, clipBias:.002,
    shader: {
      name:steel ? "Brushed counter" : "Polished concrete",
      uniforms:{...Reflector.ReflectorShader.uniforms, steelFinish:{value:steel ? 1 : 0}},
      vertexShader:`
        uniform mat4 textureMatrix;
        varying vec4 mirrorUv;
        varying vec3 surface;
        void main(){
          surface = (modelMatrix * vec4(position,1.)).xyz;
          mirrorUv = textureMatrix * vec4(position,1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }`,
      fragmentShader:`
        uniform sampler2D tDiffuse;
        uniform float steelFinish;
        varying vec4 mirrorUv;
        varying vec3 surface;
        float hash(vec2 p) {
          vec3 n = fract(vec3(p.xyx)*.1031);
          n += dot(n,n.yzx+33.33);
          return fract((n.x+n.y)*n.z);
        }
        float noise(vec2 p) {
          vec2 i=floor(p), f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                     mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
        }
        void main(){
          vec2 p = surface.xz;
          vec3 look = normalize(cameraPosition-surface);
          float grazing = pow(1.-clamp(look.y,0.,1.),3.);
          float polish = noise(p*vec2(.64,.91))*.70 + noise(p*2.4)*.30;
          float brush = mix(.5,noise(p*vec2(3.,134.)),1.-smoothstep(.003,.014,fwidth(p.y)));
          float finish = mix(polish,brush,steelFinish);
          vec2 reflected = mirrorUv.xy/mirrorUv.w;
          // Fine brush marks directionally broaden highlights. Trowel variations
          // soften the dock reflections across the floor at a much larger scale.
          vec2 normalOffset = vec2(noise(p*4.3)-.5,finish-.5);
          reflected += normalOffset*mix(.0035,.0014,steelFinish);
          vec2 blur = mix(vec2(.001,.004),vec2(.005,.0008),steelFinish)*(1.3-.70*finish);
          // Filter before broadening the highlight: distant uprights and bottle
          // labels must not become several sharp copies in a rough reflection.
          float lod = mix(2.15,1.05,steelFinish) + .65*(1.-finish);
          vec3 light = .50*textureLod(tDiffuse,reflected,lod).rgb;
          light += .25*(textureLod(tDiffuse,reflected+blur,lod).rgb+
                        textureLod(tDiffuse,reflected-blur,lod).rgb);
          float strength=mix(.10+.36*grazing,.22+.33*grazing,steelFinish)*(.80+.23*finish);
          gl_FragColor=vec4(light,strength);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }
  });
  const reflectionMap = reflector.getRenderTarget().texture;
  reflectionMap.generateMipmaps = true;
  reflectionMap.minFilter = THREE.LinearMipmapLinearFilter;
  reflector.name = steel ? "Steel bench reflection" : "Aisle reflection";
  reflector.layers.set(1);
  reflector.rotation.x = -Math.PI/2;
  reflector.position.set(0,y,z);
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.renderOrder = 1;
  return reflector;
}

function contactMaterial() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(48,48,2,48,48,46);
  gradient.addColorStop(0,"rgba(12,21,26,.65)");
  gradient.addColorStop(.46,"rgba(12,21,26,.32)");
  gradient.addColorStop(1,"rgba(12,21,26,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,96,96);
  return new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas),transparent:true,depthWrite:false});
}

function warehouseMaterials(root) {
  // Box-filter the area of print within a screen pixel, including markings
  // narrower than one pixel. All coordinates move with the physical surface.
  const coverage = `
    float strip(float x, float lo, float hi) {
      float w = max(fwidth(x), .0001);
      return clamp((min(x+.5*w,hi)-max(x-.5*w,lo))/w,0.,1.);
    }
    float repeatArea(float x, float ink) { return floor(x)*ink + min(fract(x),ink); }
    float stripes(float x,float ink) {
      float w=max(fwidth(x),.0001);
      return clamp((repeatArea(x+.5*w,ink)-repeatArea(x-.5*w,ink))/w,0.,1.);
    }`;
  const stableShadow = THREE.ShaderChunk.shadowmap_pars_fragment.replaceAll(
    "interleavedGradientNoise( gl_FragCoord.xy ) * PI2","2.39996323");
  root.traverse(part => {
    if (!part.isMesh) return;
    const material = part.material;
    const roof = /roof|wall panels|glazing|diffusers/i.test(material.name);
    part.castShadow = !roof;
    part.receiveShadow = true;
    const floor = material.name === "Concrete floor";
    const carton = /kraft|shipping case/i.test(material.name);
    const timber = material.name === "Timber pallet";
    const brushed = material.name === "Brushed steel bench";
    const upright = material.name === "Powder coated uprights";
    material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <shadowmap_pars_fragment>",stableShadow);
      if (!(floor || carton || timber || brushed || upright)) return;
      const varyings = "varying vec3 surfacePoint;\n" + (carton || upright
        ? "varying vec3 boxPoint, boxNormal; varying float printRun;\n" : "");
      shader.vertexShader = varyings + shader.vertexShader.replace("#include <worldpos_vertex>",
        "#include <worldpos_vertex>\nsurfacePoint = (modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;" +
        (carton || upright ? "boxPoint=position+.5; boxNormal=normal; printRun=fract(dot(instanceMatrix[3].xz,vec2(.713,.381)));" : ""));
      const grain = upright ? `
        float slot = strip(boxPoint.x,.403,.597)*stripes((p.y-.397)/.19,.255);
        slot *= strip(p.y,.38,5.43)*max(boxNormal.z,0.);
        float flange = strip(boxPoint.x,.07,.21)+strip(boxPoint.x,.79,.93);
        diffuseColor.rgb *= (1.-.62*slot)*(1.+.09*flange*abs(boxNormal.z));` : floor ? `
        float skylight = smoothstep(.04,.28,fract((p.z + .8*p.x)/5.8)) *
                        (1.-smoothstep(.63,.90,fract((p.z + .8*p.x)/5.8)));
        float joint = (1.-smoothstep(.002,.016+pixelSpan*.3,min(abs(fract(p.z/4.+.5)-.5)*4.,abs(fract(p.x/4.+.5)-.5)*4.))) *
                      (1.-smoothstep(.02,.10,pixelSpan));
        diffuseColor.rgb *= (.90+.16*skylight-.18*joint+.028*n);` : timber ? `
        float across = sin(68.*p.z)*(1.-smoothstep(.8,3.14,68.*footprint.z));
        float endGrain = sin(p.y*94.)*(1.-smoothstep(.8,3.14,94.*footprint.y));
        diffuseColor.rgb *= .91+.065*sin(p.x*6.+across+endGrain)+.03*n;` : brushed ? `
        diffuseColor.rgb *= .97+.016*detail*sin(p.z*360.)+.014*n;` : `
        vec2 panel = vec2(mix(boxPoint.x,boxPoint.z,abs(boxNormal.x)),boxPoint.y);
        float wall = 1.-abs(boxNormal.y);
        float flap = strip(boxPoint.x,.478,.522)*(abs(boxNormal.y)+abs(boxNormal.z)*strip(panel.y,.69,1.));
        float seam = strip(boxPoint.x,.498,.502);
        float band = strip(panel.y,.19,.26)*wall;
        vec2 tag = vec2(panel.x - (.18+.42*printRun),panel.y-.49);
        float label = strip(tag.x,0.,.17)*strip(tag.y,0.,.23)*wall*step(.35,printRun);
        float barcode = stripes(tag.x*128.,.43)*strip(tag.x,.017,.151)*strip(tag.y,.04,.125);
        float typeLines = strip(tag.x,.017,.105)*(strip(tag.y,.16,.173)+strip(tag.y,.186,.20));
        float packingShade = .79+.21*smoothstep(.0,.22,panel.y);
        diffuseColor.rgb *= mix(1.,packingShade,wall)*(.97+.022*n);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.25,1.18,1.04)*(1.-.42*seam),flap);
        ${material.name === "Ivory shipping case" ? "diffuseColor.rgb *= mix(vec3(1.),vec3(.30,.50,.66),band);" : ""}
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.74,.72,.63)*(1.-.67*barcode-.58*typeLines),label);`;
      shader.fragmentShader = varyings + (carton || upright ? coverage+"\n" : "") + shader.fragmentShader.replace(
        "#include <color_fragment>", `#include <color_fragment>
        vec3 p = surfacePoint;
        vec3 footprint = fwidth(p);
        float pixelSpan = max(footprint.x,max(footprint.y,footprint.z));
        float detail = 1.-smoothstep(.003,.012,pixelSpan);
        float n = mix(.5,fract(sin(dot(floor(p*160.),vec3(24.31,17.19,37.52)))*24634.7),detail);
        ${grain}`);
      if (floor || brushed) {
        const relief = brushed
          ? "sin(93.*p.z + sin(p.x*2.4))*sin(p.z*12.6)"
          : "sin(p.x*3.3 + cos(p.z*4.2))*cos(p.z*4.8 + sin(p.x*1.9))";
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
            float tooling = (${relief}) * (1.-smoothstep(.01,.05,pixelSpan));
            roughnessFactor = clamp(roughnessFactor + tooling * .085,.18,.85);`)
          .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
            vec3 toolNormal = mat3(viewMatrix) * vec3(tooling*.009,0.,tooling*${brushed ? ".018" : ".011"});
            normal = normalize(normal + toolNormal);`);
      }
    };
    // Plain metal, wall panels and markings share shader code and differ by uniforms.
    const finish = floor || carton || timber || brushed || upright ? material.name : "Unprinted surface";
    material.customProgramCacheKey = () => finish;
  });
}

export async function buildWarehouse(stage, canvas, context, onFallback) {
  const images = [...stage.querySelectorAll(".pack")];
  const model = await new GLTFLoader().loadAsync(sceneAsset("./warehouse.glb"));
  const renderer = new THREE.WebGLRenderer({canvas, context, antialias:true});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeaf4f9);
  scene.fog = new THREE.FogExp2(0xdce6e9,.026);
  const originals = new Map();
  model.scene.traverse(part => {
    if (!part.isMesh) return;
    const original = part.material;
    originals.set(part,original);
    part.material = new THREE.MeshLambertMaterial({
      color:original.color, emissive:original.emissive, vertexColors:original.vertexColors
    });
  });
  scene.add(model.scene);
  scene.add(new THREE.HemisphereLight(0xe3efff,0x9e8779,1.03));
  const daylight = new THREE.DirectionalLight(0xffe6c4,2.94);
  daylight.position.set(-7,14,-4);
  daylight.target.position.set(1,0,-11);
  daylight.castShadow = true;
  daylight.shadow.mapSize.set(2048,2048);
  Object.assign(daylight.shadow.camera,{left:-13,right:13,top:15,bottom:-15,near:.3,far:42});
  daylight.shadow.normalBias = .021;
  daylight.shadow.bias = -.00012;
  daylight.shadow.intensity = .76;
  scene.add(daylight,daylight.target);
  const fill = new THREE.DirectionalLight(0xd2e7fa,.54);
  fill.position.set(2,3,5);
  scene.add(fill);
  let compact = stage.clientWidth < 720;
  // Nothing on the bench comes within 40 cm. Keeping the near plane here
  // preserves depth precision for tape, labels and shelf hardware down the aisle.
  const camera = new THREE.PerspectiveCamera(42,1,.4,75);
  camera.position.set(0,1.6,0);
  camera.layers.enable(1);
  canvas.setAttribute("aria-hidden","true");
  stage.append(canvas);

  let bufferWidth = 0, bufferHeight = 0, bufferRatio = 0;
  function frameSize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    compact = width < 720;
    const ratio = Math.min(devicePixelRatio,compact ? 2 : 1.75,2048/Math.max(width,1));
    if (!width || !height || (width===bufferWidth && height===bufferHeight && ratio===bufferRatio)) return false;
    bufferWidth = width;
    bufferHeight = height;
    bufferRatio = ratio;
    camera.aspect = width/height;
    const frustum = Math.min(2*Math.tan(THREE.MathUtils.degToRad(21)),1.93/camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(frustum/2));
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width,height,ratio);
    return true;
  }
  frameSize();

  // Keep the responsive poster visible until the packages and finished scene are ready.
  const [{warehouseAA}] = await Promise.all([
    import(sceneAsset("./warehouse-aa.js")), ...images.map(image => image.decode())
  ]);
  // Render the fixed room lighting into the cubemap using the diffuse materials.
  const probe = new THREE.PMREMGenerator(renderer);
  const environment = probe.fromScene(scene,0,.15,75,{position:new THREE.Vector3(0,1.8,-4.5),size:64});
  probe.dispose();
  for (const [part,original] of originals) {
    part.material.dispose();
    part.material = original;
  }
  warehouseMaterials(model.scene);
  renderer.shadowMap.enabled = true;
  scene.environment = environment.texture;
  scene.environmentIntensity = .62;
  const benchReflection = reflectiveSurface({width:8.19,length:2.025,y:1.041,z:-2.675,steel:true,compact});
  scene.add(benchReflection);
  // The floor initially uses the stationary environment map shared by its material.
  let floorReflection = null;

  const aa = warehouseAA(renderer,compact);
  const contact = contactMaterial();
  const stamp = new THREE.Object3D();
  const goods = images.map(image => {
    const map = new THREE.Texture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy());
    map.needsUpdate = true;
    const bottle = image.className.includes("oil");
    const material = new THREE.MeshStandardMaterial({
      map, emissiveMap:map, emissive:0xffffff, emissiveIntensity:bottle ? .12 : .16,
      roughness:bottle ? .31 : .69, metalness:.015, alphaTest:.32, alphaToCoverage:aa.samples>1, side:THREE.DoubleSide
    });
    const sku = image.src.split("/").pop().split(".")[0];
    const profile = model.scene.userData.packageProfiles[sku];
    const pack = new THREE.Mesh(packageGeometry(profile,bottle),material);
    const stock = model.scene.userData.shelfStock?.[sku];
    if (stock?.length) {
      const batch = new THREE.InstancedMesh(packageGeometry(profile,bottle,14,4),material,stock.length);
      stock.forEach(([x,y,z,angle,height],i) => {
        const width = height*image.naturalWidth/image.naturalHeight;
        stamp.position.set(x,y,z);
        stamp.rotation.y = angle;
        stamp.scale.set(width,height,width);
        stamp.updateMatrix();
        batch.setMatrixAt(i,stamp.matrix);
      });
      batch.castShadow = batch.receiveShadow = true;
      batch.computeBoundingSphere();
      scene.add(batch);
    }
    pack.castShadow = true;
    pack.name = sku;
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1,1),contact);
    shadow.rotation.x = -Math.PI/2;
    shadow.renderOrder = 2;
    scene.add(pack,shadow);
    return {image,pack,shadow,bottle};
  });

  function layout(force = false) {
    if (!frameSize() && !force) return;
    aa.resize(compact);
    benchReflection.getRenderTarget().setSize(compact ? 320 : 640,compact ? 208 : 352);
    if (compact) { fastFrames = 0; chooseFloor(false); }
    const frustum = 2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
    for (const {image,pack,shadow,bottle} of goods) {
      const style = getComputedStyle(image);
      const value = key => Number(style.getPropertyValue(key))/100;
      const bottom = value("--b");
      const distance = (1.6-1.044)/((.5-bottom)*frustum);
      const x = (value("--x")-.5)*frustum*camera.aspect*distance;
      const h = value("--h")*frustum*distance;
      const w = h*image.naturalWidth/image.naturalHeight;
      pack.position.set(x,1.044,-distance);
      pack.scale.set(w,h,w);
      // Face toward the neutral camera, so the printing reads across a wide display.
      pack.rotation.y = Math.atan2(-x,distance)*.85;
      shadow.position.set(x+.025,1.042,-distance-.022);
      shadow.scale.set(w*1.53,w*(bottle ? 1.2 : .76),1);
    }
    renderer.shadowMap.needsUpdate = true;
    aa.render(scene,camera);
  }

  let active = false, visible = true, lost = false, frame = 0, previousTime = 0;
  let grip = null, orbit = 0, fastFrames = 0, fullQuality = false;
  function chooseFloor(enable) {
    if (enable === fullQuality) return;
    fullQuality = enable;
    if (enable && !floorReflection) {
      floorReflection = reflectiveSurface({width:6.38,length:33.8,y:.0015,z:-20.2,steel:false,compact:false});
      scene.add(floorReflection);
    }
    if (floorReflection) floorReflection.visible = enable;
    aa.reset();
  }
  function draw(now) {
    frame = 0;
    if (!active || !visible || document.hidden || lost) return;
    const delta = previousTime ? now-previousTime : 0;
    const desired = orbit * .82 * Math.min(1, camera.aspect/2);
    if (delta > 0 && !compact) {
      fastFrames = delta <= 21 ? fastFrames+1 : 0;
      if (fullQuality && delta > 42) chooseFloor(false);
      else if (fastFrames >= 16) chooseFloor(true);
    }
    const remaining = desired-camera.position.x;
    const settle = motion.matches || Math.abs(remaining) < .001;
    camera.position.x = settle ? desired : camera.position.x + remaining*(1-Math.exp(-12*Math.min(delta || 16,90)/1000));
    camera.lookAt(0,1.60,-3.6);
    aa.render(scene,camera,!settle);
    if (settle) previousTime = 0;
    else { previousTime = now; frame = requestAnimationFrame(draw); }
  }
  function invalidate() {
    if (!frame && active && visible && !document.hidden && !lost) frame = requestAnimationFrame(draw);
  }
  function stopFrame() {
    cancelAnimationFrame(frame);
    frame = previousTime = 0;
    grip = null;
  }
  function setActive(value) {
    active = value && !lost;
    stopFrame();
    stage.classList.toggle("interactive",active);
    if (active) { stage.classList.add("ready"); stage.tabIndex = 0; }
    else stage.removeAttribute("tabindex");
    aa.reset();
    invalidate();
  }
  function aim(value) { orbit = THREE.MathUtils.clamp(value,-1,1); invalidate(); }
  function setOrbit(value) {
    orbit=THREE.MathUtils.clamp(value,-1,1);
    camera.position.x=orbit*.82*Math.min(1,camera.aspect/2);
    camera.lookAt(0,1.60,-3.6);
    aa.reset();
    aa.render(scene,camera);
  }
  layout(true);
  stage.setAttribute("aria-keyshortcuts","ArrowLeft ArrowRight Home");
  new ResizeObserver(() => { if (!lost) { layout(); invalidate(); } }).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible=entry.isIntersecting;
    if (visible) invalidate(); else stopFrame();
  }).observe(stage);
  stage.addEventListener("pointerdown",e => {
    if (!active || !e.isPrimary || e.button !== 0) return;
    orbit = camera.position.x/(.82*Math.min(1,camera.aspect/2));
    grip = {x:e.clientX,orbit};
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove",e => {
    if (active && e.isPrimary && grip) aim(grip.orbit-(e.clientX-grip.x)*2.4/stage.clientWidth);
  }, {passive:true});
  stage.addEventListener("lostpointercapture",()=>{grip=null;});
  stage.addEventListener("keydown",e => {
    if (!active || !["ArrowLeft","ArrowRight","Home"].includes(e.key)) return;
    e.preventDefault();
    const position = camera.position.x/(.82*Math.min(1,camera.aspect/2));
    aim(e.key==="Home" ? 0 : position+(e.key==="ArrowLeft" ? -.2 : .2));
  });
  document.addEventListener("visibilitychange",()=>{if (document.hidden) stopFrame(); else invalidate();});
  motion.addEventListener("change",invalidate);
  canvas.addEventListener("webglcontextlost",event=>{
    event.preventDefault();
    lost=true;
    setActive(false);
    onFallback();
  });
  return {setActive,setOrbit};
}
