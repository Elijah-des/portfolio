// Homepage hero: pinned Three.js bracelet canvas, rotation/position driven by scroll progress (GSAP ScrollTrigger),
// releasing into the page as the Featured Work grid appears.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

gsap.registerPlugin(ScrollTrigger);

const stageEl = document.getElementById("bracelet-stage");
// The continuous scroll-tied spin is a real vestibular-motion trigger; users who've asked the
// OS to reduce motion still get the roll-down + fade (it's just position and opacity), but not
// the spin itself.
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (stageEl) {
  const width = window.innerWidth;
  const height = window.innerHeight;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
  camera.position.set(0, 0, 4.2);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  stageEl.appendChild(renderer.domElement);

  // Environment map — a metallic material reflects its surroundings, so without this
  // the gold bracelet renders as a black silhouette. RoomEnvironment gives it something
  // to reflect and does most of the lighting work.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;

  // Direction lights add warm highlights on top of the environment reflection.
  const key = new THREE.DirectionalLight(0xfff1d8, 2.2);
  key.position.set(3, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xd9b98a, 1.1);
  rim.position.set(-4, -1, -3);
  scene.add(rim);

  // Real materials for the homepage hero — the documented exception to the site-wide clay rule.
  // bracelet-compressed.glb has baked PBR textures (base color, metallic-roughness, normal) painted
  // directly onto the UVs, so the gold band and blue stones are already differentiated per-pixel —
  // no per-part material assignment needed here, just load the model's own materials as authored.
  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.6/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(dracoLoader);

  let bracelet;
  let model; // the loaded glb, inside the `bracelet` pivot group
  let modelCenter = new THREE.Vector3(); // its bounding-box center in its own file coordinates
  let frameId;
  let unitScale = 1; // 1 / the model's largest dimension, so "scale" below reads in world units
  let aspectRatio = 0.5; // the tilted bracelet's on-screen height / width, measured at load

  // Rest pose. Desktop values are the long-standing hand-tuned ones; mobile is measured.
  let baseX = 0.75;
  let baseY = -0.14;
  let baseScale = 1.15;
  let driftX = 0.4;

  // Match the headline's own CSS breakpoint (720px), not aspect ratio. A squarish-but-wide
  // window (e.g. 886x944, aspect 0.94) still has the full desktop headline layout.
  const isMobile = () => window.innerWidth <= 720;

  // Size of the camera's view at the bracelet's depth (z = 0), in world units.
  function viewSize() {
    const h = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return { w: h * camera.aspect, h };
  }

  let baseZ = 0;
  function layoutBracelet() {
    if (!isMobile()) {
      // Desktop reproduces the original transform exactly: the file's own origin as the pivot,
      // pushed back by the bounding-box center's z. The headline alignment was hand-tuned
      // against this over several rounds, so it must not shift.
      model.position.set(0, 0, 0);
      baseX = 0.75;
      baseY = -0.14;
      baseZ = -modelCenter.z;
      baseScale = 1.15;
      driftX = 0.4;
    } else {
      // Mobile pivots around the bracelet's true center, so the measured gap is filled exactly.
      model.position.copy(modelCenter).negate();
      baseZ = 0;
      // On a phone the camera's horizontal view is narrow, so the desktop size ends up wider
      // than the screen, and the desktop spot sits right on the headline. Instead, measure the
      // gap between the end of the headline and the "Scroll" cue and fit the bracelet into it.
      // Positions are taken "at rest" (page scrolled to top): .hero-sticky is sticky, so its
      // live position shifts while the nav scrolls away. Offsets inside it don't, though.
      const hero = document.querySelector(".hero-home");
      const sticky = document.querySelector(".hero-sticky");
      const heading = document.querySelector(".hero-home .positioning");
      const cue = document.querySelector(".hero-home .scroll-cue");
      const stickyRect = sticky.getBoundingClientRect();
      const stickyTopAtRest = hero.getBoundingClientRect().top + window.scrollY;
      const gapTop = stickyTopAtRest + (heading.getBoundingClientRect().bottom - stickyRect.top) + 24;
      const gapBottom = cue
        ? stickyTopAtRest + (cue.getBoundingClientRect().top - stickyRect.top) - 24
        : window.innerHeight - 24;

      const { w, h } = viewSize();
      const worldPerPx = h / window.innerHeight;
      const gapH = Math.max(gapBottom - gapTop, 60) * worldPerPx;
      // Widest that fits both 78% of the screen width and the measured gap's height.
      baseScale = Math.min(w * 0.78, gapH / aspectRatio);
      baseX = 0;
      baseY = (0.5 - (gapTop + gapBottom) / 2 / window.innerHeight) * h;
      driftX = 0; // the desktop drift would push it off the edge of a narrow screen
    }
    bracelet.scale.setScalar(baseScale * unitScale);
    applyScroll(lastProgress);
  }

  // The sticky nav's real height (it wraps to two lines on phones), exposed as --nav-h so the
  // mobile hero can pin its headline just below the nav instead of sliding underneath it.
  function syncNavHeight() {
    const nav = document.querySelector(".site-nav");
    if (nav) document.documentElement.style.setProperty("--nav-h", nav.offsetHeight + "px");
  }
  syncNavHeight();
  document.addEventListener("partials:loaded", () => {
    syncNavHeight();
    if (bracelet) layoutBracelet(); // hero position depends on the nav, re-measure once it exists
  });

  // Scroll-driven pose. Kept separate so a resize (e.g. a phone's URL bar collapsing
  // mid-scroll) re-applies the current progress instead of snapping back to the rest pose.
  const cueEl = document.querySelector(".hero-home .scroll-cue");
  let lastProgress = 0;
  function applyScroll(p) {
    lastProgress = p;
    // On phones the bracelet rolls down through the "Scroll" cue, so fade the cue out as soon
    // as scrolling starts; by then it has done its job.
    if (cueEl) cueEl.style.opacity = isMobile() ? String(Math.max(0, 1 - p * 8)) : "";
    if (!prefersReducedMotion) {
      bracelet.rotation.y = p * Math.PI * 5;
      bracelet.rotation.z = p * Math.PI * 0.6;
    }
    bracelet.position.y = baseY - p * 1.7; // rolls down the page as you scroll (halved travel distance per site owner request)
    bracelet.position.x = baseX - p * driftX; // drifts gently toward center on the way down (desktop only)
    bracelet.position.z = baseZ;
    const fadeStart = 0.55;
    stageEl.style.opacity = p < fadeStart ? 1 : Math.max(0, Math.min(1, 1 - (p - fadeStart) / (1 - fadeStart)));
  }

  // Momentum. Scroll no longer sets the bracelet's pose directly: it only sets where the bracelet
  // is being pushed to (targetProgress). Each frame a lightly damped spring carries the shown
  // progress toward that target, so the bracelet picks up speed, glides on after the scroll
  // stops and settles with a small overshoot, like something sliding on ice.
  const SPRING = 26; // pull toward the scroll position (higher = follows more tightly)
  const FRICTION = 5.2; // how fast the glide dies out (lower = more slippery)
  let targetProgress = 0;
  let shownProgress = 0;
  let velocity = 0;
  let lastTime = 0;
  let heroLeft = false;

  // ===== Colour render to pencil sketch =====
  // The bracelet is drawn into an off-screen target, then a full-screen shader draws that frame to
  // the page: as a colour render at the top of the page, turning into a pencil sketch (graphite
  // outlines plus cross-hatching in the shadows, on transparent "paper" so the page shows
  // through) as you scroll. The sketch is computed from the same frame, so the bracelet's
  // movement and momentum are untouched. Tone mapping and sRGB output, which three.js only
  // applies when drawing to the screen, are applied here to the colour version by hand.
  const SKETCH_START = 0.06; // scroll progress where the sketch starts to come in
  const SKETCH_END = 0.4; // fully a sketch from here (the whole stage fades out from 0.55)
  const drawingSize = renderer.getDrawingBufferSize(new THREE.Vector2());
  const sceneTarget = new THREE.WebGLRenderTarget(drawingSize.x, drawingSize.y, {
    type: THREE.HalfFloatType, // keeps highlights above 1.0 for the tone mapping below
    samples: isMobile() ? 2 : 4,
  });
  const sketchMaterial = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: sceneTarget.texture },
      texel: { value: new THREE.Vector2(1 / drawingSize.x, 1 / drawingSize.y) },
      pixelRatio: { value: renderer.getPixelRatio() },
      amount: { value: 0 },
      graphite: { value: new THREE.Vector3(0.24, 0.22, 0.2) }, // sRGB, a warm pencil grey
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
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
      }`,
    blending: THREE.NoBlending, // output is already premultiplied for the transparent canvas
    depthTest: false,
    depthWrite: false,
  });
  const screenScene = new THREE.Scene();
  const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  screenScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sketchMaterial));

  function sizeSketchPass() {
    renderer.getDrawingBufferSize(drawingSize);
    sceneTarget.setSize(drawingSize.x, drawingSize.y);
    sketchMaterial.uniforms.texel.value.set(1 / drawingSize.x, 1 / drawingSize.y);
    sketchMaterial.uniforms.pixelRatio.value = renderer.getPixelRatio();
  }

  function renderFrame(p) {
    const a = THREE.MathUtils.smoothstep(p, SKETCH_START, SKETCH_END);
    sketchMaterial.uniforms.amount.value = a;
    renderer.setRenderTarget(sceneTarget);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(screenScene, screenCamera);
  }

  function animate(now) {
    frameId = requestAnimationFrame(animate);
    const t = now || performance.now();
    const dt = Math.min((t - (lastTime || t)) / 1000, 0.05);
    lastTime = t;
    if (prefersReducedMotion) {
      shownProgress = targetProgress;
      velocity = 0;
    } else {
      velocity += ((targetProgress - shownProgress) * SPRING - velocity * FRICTION) * dt;
      shownProgress += velocity * dt;
    }
    const settled = Math.abs(targetProgress - shownProgress) < 0.0005 && Math.abs(velocity) < 0.0005;
    if (settled) shownProgress = targetProgress;
    if (bracelet) applyScroll(shownProgress);
    renderFrame(shownProgress);
    // Once the hero is scrolled away and the glide has finished, stop rendering.
    if (heroLeft && settled) {
      cancelAnimationFrame(frameId);
      frameId = undefined;
      lastTime = 0;
    }
  }

  loader.load(
    "assets/homepage/bracelet-compressed.glb",
    (gltf) => {
      model = gltf.scene;
      model.traverse((node) => {
        if (node.isMesh) {
          if (node.geometry && !node.geometry.attributes.normal) node.geometry.computeVertexNormals();
          // Materials come straight from the glb's own baked textures — real gold/blue-gem
          // differentiation lives in the painted maps, not in code.
          if (node.material) node.material.envMapIntensity = 1.0;
        }
      });

      // Wrap the model in a pivot group; layoutBracelet() decides whether it pivots around the
      // file's origin (desktop, unchanged) or the bracelet's true center (mobile).
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      box.getCenter(modelCenter);
      model.position.copy(modelCenter).negate(); // centered, for the measurement below
      bracelet = new THREE.Group();
      bracelet.add(model);
      unitScale = 1 / (Math.max(size.x, size.y, size.z) || 1);
      bracelet.rotation.x = 0.35;

      // Measure how tall the tilted ring reads on screen relative to its width, for fitting it
      // into the mobile gap. Done at unit scale before it's placed.
      bracelet.scale.setScalar(unitScale);
      bracelet.updateMatrixWorld(true);
      const tilted = new THREE.Box3().setFromObject(bracelet, true).getSize(new THREE.Vector3());
      aspectRatio = tilted.y / (tilted.x || 1);

      layoutBracelet();
      scene.add(bracelet);
      animate();

      ScrollTrigger.create({
        trigger: ".hero-home",
        start: "top top",
        end: "bottom top",
        onUpdate: (self) => {
          targetProgress = self.progress;
        },
        onLeave: () => {
          heroLeft = true; // the render loop stops itself once the glide settles
        },
        // Restart rendering when scrolling back up into the hero. Without this the render loop
        // stayed stopped after onLeave, so the bracelet froze at its last scrolled-away frame.
        onEnterBack: () => {
          heroLeft = false;
          if (!frameId) animate();
        },
      });
    },
    undefined,
    (err) => console.error("Bracelet load error:", err)
  );

  window.addEventListener("resize", () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    sizeSketchPass();
    syncNavHeight();
    if (bracelet) layoutBracelet();
    if (bracelet && ScrollTrigger) ScrollTrigger.refresh();
  });
}

// Simple entrance fades for sections below the hero.
// Fail-safe by design: content is only ever hidden if the animation is set up AND
// reduced-motion is off, and a safety net guarantees nothing stays permanently invisible.
document.addEventListener("partials:loaded", () => {
  const reveals = gsap.utils.toArray("[data-reveal]");
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  if (prefersReduced) {
    // Never hide content for reduced-motion users.
    gsap.set(reveals, { opacity: 1, y: 0 });
  } else {
    reveals.forEach((el) => {
      gsap.fromTo(
        el,
        { opacity: 0, y: 28 },
        {
          opacity: 1,
          y: 0,
          duration: 0.8,
          ease: "power2.out",
          scrollTrigger: { trigger: el, start: "top 92%", once: true },
        }
      );
    });
  }

  // Images (and the hero's 220vh runway) load/resize after ScrollTrigger's first pass,
  // which can leave trigger positions stale — refresh once everything has settled.
  window.addEventListener("load", () => ScrollTrigger.refresh());
  setTimeout(() => ScrollTrigger.refresh(), 600);

  // Safety net: if anything ever leaves a reveal element invisible while it's actually
  // on screen (throttled ticker, missed trigger, etc.), force it visible. A hidden
  // portfolio section is never acceptable; the entrance animation is only polish.
  // Self-terminates once every reveal has been shown at least once.
  const shown = new Set();
  const safety = setInterval(() => {
    reveals.forEach((el) => {
      const r = el.getBoundingClientRect();
      const inView = r.top < window.innerHeight && r.bottom > 0;
      if (parseFloat(getComputedStyle(el).opacity) > 0.9) shown.add(el);
      else if (inView) gsap.set(el, { opacity: 1, y: 0 });
    });
    if (shown.size === reveals.length) clearInterval(safety);
  }, 1200);
});
