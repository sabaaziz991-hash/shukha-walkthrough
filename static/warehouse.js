import * as THREE from "./vendor/three-r183/three.module.min.js";
import { GLTFLoader } from "./vendor/three-r183/loaders/GLTFLoader.js";
import { Reflector } from "./vendor/three-r183/objects/Reflector.js";

const stage = document.querySelector(".warehouse-stage");
const motion = matchMedia("(prefers-reduced-motion: reduce)");
if (stage) {
  buildWarehouse(stage).catch(() => stage.classList.remove("ready"));
}


// Each closed cross-section follows the photographed silhouette. The curved
// front retains the original printing while the sides take light as the camera moves.
function packageGeometry({width,rows}, bottle) {
  const positions = [], uvs = [], indices = [];
  const rings = rows.length-1, sides = 36;
  for (let j = 0; j <= rings; j++) {
    const v = j/rings;
    const [lo, hi] = rows[j];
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
          vec2 blur = mix(vec2(.004,.014),vec2(.012,.0025),steelFinish)*(1.36-.84*finish);
          vec3 light = .28*texture2D(tDiffuse,reflected).rgb;
          light += .16*(texture2D(tDiffuse,reflected+blur).rgb+texture2D(tDiffuse,reflected-blur).rgb);
          light += .12*(texture2D(tDiffuse,reflected+vec2(blur.x,-blur.y)).rgb+
                         texture2D(tDiffuse,reflected+vec2(-blur.x,blur.y)).rgb);
          light += .08*(texture2D(tDiffuse,reflected+2.*blur).rgb+texture2D(tDiffuse,reflected-2.*blur).rgb);
          float strength=mix(.115+.49*grazing,.20+.43*grazing,steelFinish)*(.73+.32*finish);
          gl_FragColor=vec4(light,strength);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }
  });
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
    if (!(floor || carton || timber || brushed)) return;
    material.onBeforeCompile = shader => {
      shader.vertexShader = "varying vec3 surfacePoint;\n" + shader.vertexShader.replace(
        "#include <worldpos_vertex>", "#include <worldpos_vertex>\nsurfacePoint = (modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;");
      const grain = floor ? `
        float skylight = smoothstep(.04,.28,fract((p.z + .8*p.x)/5.8)) *
                        (1.-smoothstep(.63,.90,fract((p.z + .8*p.x)/5.8)));
        float joint = (1.-smoothstep(.002,.016+pixelSpan*.3,min(abs(fract(p.z/4.+.5)-.5)*4.,abs(fract(p.x/4.+.5)-.5)*4.))) *
                      (1.-smoothstep(.02,.10,pixelSpan));
        diffuseColor.rgb *= (.90+.16*skylight-.18*joint+.028*n);` : timber ? `
        float across = sin(68.*p.z)*(1.-smoothstep(.8,3.14,68.*footprint.z));
        float endGrain = sin(p.y*94.)*(1.-smoothstep(.8,3.14,94.*footprint.y));
        diffuseColor.rgb *= .91+.065*sin(p.x*6.+across+endGrain)+.03*n;` : brushed ? `
        diffuseColor.rgb *= .97+.016*detail*sin(p.z*360.)+.014*n;` : `
        diffuseColor.rgb *= .97+.022*n+.007*detail*sin(118.*(p.x+p.z));`;
      shader.fragmentShader = "varying vec3 surfacePoint;\n"+shader.fragmentShader.replace(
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
    material.customProgramCacheKey = () => material.name;
  });
}

async function buildWarehouse(stage) {
  const images = [...stage.querySelectorAll(".pack")];
  const model = await new GLTFLoader().loadAsync(new URL("./warehouse.glb", import.meta.url).href);
  const renderer = new THREE.WebGLRenderer({antialias:true,powerPreference:"default"});
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeaf4f9);
  scene.fog = new THREE.FogExp2(0xd9e9f3,.016);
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
  scene.add(new THREE.HemisphereLight(0xe3f2ff,0xbdad97,1.18));
  const daylight = new THREE.DirectionalLight(0xffe8c4,2.72);
  daylight.position.set(-7,14,-4);
  daylight.target.position.set(1,0,-11);
  daylight.castShadow = true;
  daylight.shadow.mapSize.set(2048,2048);
  Object.assign(daylight.shadow.camera,{left:-13,right:13,top:15,bottom:-15,near:.3,far:42});
  daylight.shadow.normalBias = .021;
  daylight.shadow.bias = -.00012;
  daylight.shadow.intensity = .68;
  scene.add(daylight,daylight.target);
  const fill = new THREE.DirectionalLight(0xd2e7fa,.54);
  fill.position.set(2,3,5);
  scene.add(fill);
  const compact = stage.clientWidth < 720;
  // Nothing on the bench comes within 40 cm. Keeping the near plane here
  // preserves depth precision for tape, labels and shelf hardware down the aisle.
  const camera = new THREE.PerspectiveCamera(42,1,.4,75);
  camera.position.set(0,1.6,0);
  camera.layers.enable(1);
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden","true");
  stage.append(canvas);

  let bufferWidth = 0, bufferHeight = 0, bufferRatio = 0;
  function frameSize() {
    const width = stage.clientWidth, height = stage.clientHeight;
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
  renderer.render(scene,camera);
  stage.classList.add("first-frame");

  // Present the actual aisle, with the HTML packs over it, before starting
  // the environment convolution or compiling the more expensive materials.
  const nextPaint = new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const [{warehouseAA}] = await Promise.all([
    import("./warehouse-aa.js"), nextPaint, ...images.map(image => image.decode())
  ]);
  // The cubemap supplies broad, fixed room lighting. Reuse the warm diffuse
  // shaders for its six views. Fine reflections use the live floor/bench passes.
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
  scene.environmentIntensity = .53;
  scene.add(reflectiveSurface({width:8.19,length:2.025,y:1.041,z:-2.675,steel:true,compact}));
  scene.add(reflectiveSurface({width:6.38,length:33.8,y:.0015,z:-20.2,steel:false,compact}));

  const aa = warehouseAA(renderer,compact);
  const contact = contactMaterial();
  const goods = images.map(image => {
    const map = new THREE.Texture(image);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy());
    map.needsUpdate = true;
    const bottle = image.className.includes("oil");
    const material = new THREE.MeshStandardMaterial({
      map, emissiveMap:map, emissive:0xffffff, emissiveIntensity:.26,
      roughness:bottle ? .31 : .69, metalness:.015, alphaTest:.32, alphaToCoverage:aa.samples>1, side:THREE.DoubleSide
    });
    const sku = image.src.split("/").pop().split(".")[0];
    const pack = new THREE.Mesh(packageGeometry(model.scene.userData.packageProfiles[sku],bottle),material);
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
    aa.resize();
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

  layout(true);
  const observer = new ResizeObserver(() => layout());
  observer.observe(stage);
  const aim = new THREE.Vector2();
  let visible = false, lost = false, request = 0, lastFrame = 0, elapsed = 0;
  let grip = null, orbit = 0;
  function animate(now) {
    request = 0;
    if (!visible || document.hidden || motion.matches || lost) return;
    request = requestAnimationFrame(animate);
    const step = now - lastFrame;
    lastFrame = now;
    const dt = THREE.MathUtils.clamp(step/1000,0,.09);
    elapsed += dt;
    const follow = 1-Math.exp(-4*dt);
    const scroll = THREE.MathUtils.clamp(-stage.getBoundingClientRect().top/stage.clientHeight,-.5,1);
    const travel = Math.min(1,camera.aspect/2);
    const x = (.12*Math.sin(elapsed*.35) + aim.x*.21 + orbit*.82)*travel;
    camera.position.x += (x - camera.position.x)*follow;
    camera.position.y += (1.6 + aim.y*.028 + scroll*.045 - camera.position.y)*follow;
    camera.position.z += (-.032 + Math.cos(elapsed*.37)*.032 - scroll*.105 - camera.position.z)*follow;
    camera.lookAt(0,1.60,-3.6);
    aa.render(scene,camera,true);
  }
  function schedule() {
    aa.reset();
    stage.classList.toggle("first-frame", !lost);
    stage.classList.toggle("ready", !lost);
    if (!visible || document.hidden || motion.matches || lost) {
      cancelAnimationFrame(request);
      request = 0;
    }
    if (motion.matches && !lost) {
      camera.position.set(0,1.6,0);
      camera.rotation.set(0,0,0);
      aa.render(scene,camera);
    }
    if (!request && visible && !document.hidden && !motion.matches && !lost) {
      lastFrame = performance.now();
      request = requestAnimationFrame(animate);
    }
  }
  new IntersectionObserver(([entry]) => {visible=entry.isIntersecting; schedule();}).observe(stage);
  stage.addEventListener("pointerdown",e => {
    if (!e.isPrimary || e.button !== 0) return;
    grip = {x:e.clientX, orbit};
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener("pointermove",e => {
    const rect = stage.getBoundingClientRect();
    aim.set((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    if (grip) orbit = THREE.MathUtils.clamp(grip.orbit - (e.clientX-grip.x)*2.4/rect.width,-1,1);
  }, {passive:true});
  stage.addEventListener("lostpointercapture",() => {grip=null; aim.set(0,0);});
  stage.addEventListener("pointerleave",() => {if (!grip) aim.set(0,0);});
  document.addEventListener("visibilitychange",schedule);
  motion.addEventListener("change",schedule);
  canvas.addEventListener("webglcontextlost",event => {event.preventDefault(); lost=true; schedule();});
  canvas.addEventListener("webglcontextrestored",() => {lost=false; layout(true); schedule();});
  schedule();
}
