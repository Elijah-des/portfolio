// 404 page: the home page bracelet, slowly turning, drawn as a pencil sketch (js/sketch-pass.js).
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createSketchPass } from "./sketch-pass.js";

const stage = document.getElementById("notfound-art");
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if (stage) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 4);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  stage.appendChild(renderer.domElement);

  // Same lighting as the home page, so the sketch's shading (and so its hatching) matches.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  const key = new THREE.DirectionalLight(0xfff1d8, 2.2);
  key.position.set(3, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xd9b98a, 1.1);
  rim.position.set(-4, -1, -3);
  scene.add(rim);

  const sketch = createSketchPass(renderer, { samples: 4 });

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    sketch.resize();
  }
  resize();
  new ResizeObserver(resize).observe(stage);

  const draco = new DRACOLoader();
  draco.setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.6/");
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  loader.load(
    "/assets/homepage/bracelet-compressed.glb",
    (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      model.position.copy(box.getCenter(new THREE.Vector3())).negate();
      const bracelet = new THREE.Group();
      bracelet.add(model);
      bracelet.scale.setScalar(1.55 / (Math.max(size.x, size.y, size.z) || 1));
      bracelet.rotation.x = 0.55;
      scene.add(bracelet);

      let visible = true;
      new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(stage);
      const start = performance.now();
      function frame(now) {
        requestAnimationFrame(frame);
        if (!visible) return;
        if (!prefersReducedMotion) {
          const t = (now - start) / 1000;
          bracelet.rotation.y = t * 0.35;
          bracelet.rotation.z = Math.sin(t * 0.4) * 0.12;
        }
        sketch.render(scene, camera, 1);
      }
      requestAnimationFrame(frame);
      stage.classList.add("is-ready");
    },
    undefined,
    (err) => console.error("404 bracelet load error:", err)
  );
}
