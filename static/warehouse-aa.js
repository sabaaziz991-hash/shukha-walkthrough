import * as THREE from "./vendor/three-r183/three.module.min.js";
import { FXAAShader } from "./vendor/three-r183/shaders/FXAAShader.js";

const fullscreenVertex = `varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

// The warehouse and the packages are stationary in world space. Depth gives us
// the previous screen position of each surface, even during a drag.
const temporalFragment = `
  varying vec2 vUv;
  uniform sampler2D currentColor, currentDepth, previousFrame;
  uniform mat4 previousFromCurrent;
  uniform vec2 pixel, clipRange;
  uniform float historyWeight;
  float encodeDepth(float distance) { return log2(1. + distance) / 8.; }
  void main() {
    vec3 color = texture2D(currentColor, vUv).rgb;
    float z = texture2D(currentDepth, vUv).r;
    float distance = clipRange.x * clipRange.y / mix(clipRange.y, clipRange.x, z);
    // Clip w is view-space distance for this perspective camera.
    vec4 prev = previousFromCurrent * (vec4(vUv * 2. - 1., z * 2. - 1., 1.) * distance);
    vec2 uv = prev.xy / max(prev.w, .0001) * .5 + .5;
    if (historyWeight > 0. && prev.w > 0. && all(greaterThanEqual(uv, .5*pixel))
        && all(lessThanEqual(uv, 1.-.5*pixel))) {
      vec4 old = texture2D(previousFrame, uv);
      vec3 left = texture2D(currentColor, vUv - vec2(pixel.x, 0.)).rgb;
      vec3 right = texture2D(currentColor, vUv + vec2(pixel.x, 0.)).rgb;
      vec3 up = texture2D(currentColor, vUv + vec2(0., pixel.y)).rgb;
      vec3 down = texture2D(currentColor, vUv - vec2(0., pixel.y)).rgb;
      vec3 low = min(color, min(min(left,right), min(up,down)));
      vec3 high = max(color, max(max(left,right), max(up,down)));
      float travel = length((uv - vUv) / pixel);
      // At a silhouette the bilinear sample can straddle two depths. Allow
      // subpixel coverage to accumulate, but reject the old side as it opens up.
      float depthError = abs(old.a - encodeDepth(prev.w));
      float mismatch = smoothstep(.004, .012, depthError);
      float confidence = 1. - mismatch * smoothstep(.1, 1., travel);
      float weight = historyWeight * confidence / (1. + .09 * travel);
      color = mix(color, clamp(old.rgb, low, high), weight);
    }
    gl_FragColor = vec4(color, encodeDepth(distance));
  }`;

export function warehouseAA(renderer, compact) {
  const gl = renderer.getContext();
  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  const format = hdr ? gl.RGBA16F : gl.RGBA8;
  const supported = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) || [];
  const depths = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) || [];
  // Mobile implementations often report only 4, even when 2 was requested.
  const levels = Array.from(supported).filter(n => n > 1 && n <= 4 && depths.includes(n));
  const sampleCount = small => levels.length ? (small ? Math.min(...levels) : Math.max(...levels)) : 0;
  let samples = sampleCount(compact);
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const target = new THREE.WebGLRenderTarget(1,1,{type, samples,
    depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType)});
  const history = Array.from({length:2}, () =>
    new THREE.WebGLRenderTarget(1,1,{type, depthBuffer:false}));
  const temporal = {
    currentColor:{value:target.texture}, currentDepth:{value:target.depthTexture},
    previousFrame:{value:null}, previousFromCurrent:{value:new THREE.Matrix4()},
    pixel:{value:new THREE.Vector2()}, clipRange:{value:new THREE.Vector2()}, historyWeight:{value:0}
  };
  const resolve = new THREE.ShaderMaterial({name:"Warehouse temporal resolve", uniforms:temporal,
    vertexShader:fullscreenVertex, fragmentShader:temporalFragment,
    depthTest:false, depthWrite:false, blending:THREE.NoBlending});
  const uniforms = THREE.UniformsUtils.clone(FXAAShader.uniforms);
  uniforms.tDiffuse.value = target.texture;
  const material = new THREE.ShaderMaterial({
    name:"Warehouse FXAA", uniforms, depthTest:false, depthWrite:false, blending:THREE.NoBlending,
    vertexShader:fullscreenVertex,
    fragmentShader:FXAAShader.fragmentShader
      .replace("float _SubpixelBlending = 1.0;", "float _SubpixelBlending = 0.55;")
      .replace("return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );",
        "float y = dot(Sample(tex2D,uv).rgb,vec3(.2126,.7152,.0722)); return sqrt(y/(1.+y));")
      .replace("gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );",
        "gl_FragColor = ApplyFXAA(tDiffuse,resolution.xy,vUv); gl_FragColor.a = 1.;\n#include <tonemapping_fragment>\n#include <colorspace_fragment>")
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
  const triangle = new THREE.Mesh(geometry,material);
  triangle.frustumCulled = false;
  const screenCamera = new THREE.Camera();
  const size = new THREE.Vector2();
  const currentVP = new THREE.Matrix4(), previousVP = new THREE.Matrix4();
  let frame = 0, write = 0;
  return {
    samples,
    reset() { frame = 0; },
    resize(small) {
      samples = sampleCount(small);
      target.samples = samples;
      renderer.getDrawingBufferSize(size);
      // A fixed spatial footprint also works on GPUs without multisample targets.
      const scale = samples ? 1 : Math.max(1, Math.min(1.5, 2/renderer.getPixelRatio(),
        Math.sqrt(2000000/(size.x*size.y)), renderer.capabilities.maxTextureSize/Math.max(size.x,size.y)));
      target.setSize(Math.round(size.x*scale),Math.round(size.y*scale));
      for (const buffer of history) buffer.setSize(size.x,size.y);
      uniforms.resolution.value.set(1/size.x,1/size.y);
      temporal.pixel.value.copy(uniforms.resolution.value);
      frame = 0;
    },
    render(scene,camera,moving = false) {
      camera.updateMatrixWorld();
      currentVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      // Keep the projection and reflection cameras on a fixed sampling grid.
      // The real camera motion alone supplies offsets for temporal reuse.
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      if (moving) {
        temporal.previousFromCurrent.value.copy(currentVP).invert().premultiply(previousVP);
        temporal.clipRange.value.set(camera.near,camera.far);
        const changedView = frame > 0 && !currentVP.equals(previousVP);
        temporal.historyWeight.value = changedView ? Math.min(.86,frame/(frame+1)) : 0;
        temporal.previousFrame.value = history[1-write].texture;
        triangle.material = resolve;
        renderer.setRenderTarget(history[write]);
        renderer.render(triangle,screenCamera);
        uniforms.tDiffuse.value = history[write].texture;
        write = 1-write;
        previousVP.copy(currentVP);
        frame++;
      } else {
        uniforms.tDiffuse.value = target.texture;
        frame = 0;
      }
      triangle.material = material;
      renderer.setRenderTarget(null);
      renderer.render(triangle,screenCamera);
    }
  };
}
