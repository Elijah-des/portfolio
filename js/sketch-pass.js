// Pencil-sketch pass, shared by the home page bracelet, the 3D project viewers and the 404 page.
//
// The scene is drawn into an off-screen target, then a full-screen shader draws that frame to the
// canvas: as the normal colour render (amount 0), as a pencil sketch (amount 1: graphite outlines
// plus cross-hatching in the shadows, on transparent "paper" so the page shows through), or a blend
// of the two. The sketch is computed from the frame itself, so it works on any model and any
// movement. Tone mapping and sRGB output, which three.js only applies when drawing to the screen,
// are applied to the colour version by hand, so amount 0 looks exactly like a direct render; at
// amount 0 the pass is skipped altogether.
import * as THREE from "three";

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const fragmentShader = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 texel;
  uniform float pixelRatio;
  uniform float amount;
  uniform vec3 graphite;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  // Tone-mapped, display-ready colour of the scene at an offset (in drawing-buffer pixels).
  vec4 shade(vec2 off) {
    vec4 c = texture2D(tScene, vUv + off * texel);
    vec3 col = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
    #ifdef TONE_MAPPING
      col = toneMapping(col);
    #endif
    return vec4(linearToOutputTexel(vec4(col, 1.0)).rgb, c.a);
  }
  float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
  // A pencil stroke every "spacing" CSS pixels along v, about one pixel wide.
  float stroke(float v, float spacing) {
    float d = abs(fract(v / spacing) - 0.5) * spacing;
    return 1.0 - smoothstep(0.3, 1.0, d);
  }

  void main() {
    vec4 c = shade(vec2(0.0));

    // Outlines: Sobel on brightness (inner edges) and coverage (silhouette).
    float r = pixelRatio;
    vec4 s00 = shade(vec2(-r, -r)), s10 = shade(vec2(0.0, -r)), s20 = shade(vec2(r, -r));
    vec4 s01 = shade(vec2(-r, 0.0)),                            s21 = shade(vec2(r, 0.0));
    vec4 s02 = shade(vec2(-r, r)),  s12 = shade(vec2(0.0, r)),  s22 = shade(vec2(r, r));
    float l00 = luma(s00.rgb) * s00.a, l10 = luma(s10.rgb) * s10.a, l20 = luma(s20.rgb) * s20.a;
    float l01 = luma(s01.rgb) * s01.a, l21 = luma(s21.rgb) * s21.a;
    float l02 = luma(s02.rgb) * s02.a, l12 = luma(s12.rgb) * s12.a, l22 = luma(s22.rgb) * s22.a;
    float gx = (l20 + 2.0 * l21 + l22) - (l00 + 2.0 * l01 + l02);
    float gy = (l02 + 2.0 * l12 + l22) - (l00 + 2.0 * l10 + l20);
    float ax = (s20.a + 2.0 * s21.a + s22.a) - (s00.a + 2.0 * s01.a + s02.a);
    float ay = (s02.a + 2.0 * s12.a + s22.a) - (s00.a + 2.0 * s10.a + s20.a);
    float edge = max(smoothstep(0.12, 0.45, length(vec2(gx, gy))), smoothstep(0.2, 0.9, length(vec2(ax, ay))));

    // Cross-hatching in the darker tones, in screen space, with a slight hand wobble.
    vec2 fc = gl_FragCoord.xy / r;
    float wob = (noise(fc * 0.08) - 0.5) * 2.2;
    float tone = luma(c.rgb);
    float hatch1 = stroke(fc.x + fc.y + wob, 5.0) * (1.0 - smoothstep(0.42, 0.7, tone));
    float hatch2 = stroke(fc.x - fc.y - wob, 6.0) * (1.0 - smoothstep(0.18, 0.4, tone));
    float hatch = max(hatch1 * 0.6, hatch2 * 0.75) * c.a;

    // Graphite grain, so the lines are not perfectly solid.
    float grain = 0.72 + 0.28 * noise(fc * 0.9);
    float sketchA = clamp(max(edge, hatch), 0.0, 1.0) * grain;

    // Lines come in first, then the colour drains out underneath them.
    float lines = smoothstep(0.0, 0.6, amount);
    float colour = 1.0 - smoothstep(0.35, 1.0, amount);
    vec4 colourPremul = vec4(c.rgb * c.a, c.a) * colour;
    vec4 sketchPremul = vec4(graphite * sketchA, sketchA) * lines;
    gl_FragColor = sketchPremul + colourPremul * (1.0 - sketchPremul.a);
  }`;

export function createSketchPass(renderer, { samples = 4 } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType, // keeps highlights above 1.0 for the tone mapping in the shader
    samples,
  });
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: target.texture },
      texel: { value: new THREE.Vector2(1 / size.x, 1 / size.y) },
      pixelRatio: { value: renderer.getPixelRatio() },
      amount: { value: 0 },
      graphite: { value: new THREE.Vector3(0.24, 0.22, 0.2) }, // sRGB, a warm pencil grey
    },
    vertexShader,
    fragmentShader,
    blending: THREE.NoBlending, // output is already premultiplied for a transparent canvas
    depthTest: false,
    depthWrite: false,
  });
  const screenScene = new THREE.Scene();
  const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  screenScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));

  return {
    // Call after renderer.setSize() or setPixelRatio().
    resize() {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      material.uniforms.texel.value.set(1 / size.x, 1 / size.y);
      material.uniforms.pixelRatio.value = renderer.getPixelRatio();
    },
    // amount: 0 = colour render, 1 = pencil sketch.
    render(scene, camera, amount) {
      if (amount <= 0) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return;
      }
      material.uniforms.amount.value = Math.min(amount, 1);
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(screenScene, screenCamera);
    },
    dispose() {
      target.dispose();
      material.dispose();
    },
  };
}
