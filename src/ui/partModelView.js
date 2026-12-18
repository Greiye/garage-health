import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildPartModel, modelKeyFor, MODEL_LABEL } from '../scene/partModels.js';
import { LEVELS } from '../data/health.js';

// Detailed part model on the part page. Like the location view, one renderer
// is kept and moved between pages (one extra WebGL context at most). It only
// renders while its canvas is on screen.
let pv = null;

function ensure() {
  if (pv) return pv;
  const el = document.createElement('div');
  el.className = 'pm-view';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  el.appendChild(renderer.domElement);
  const cap = document.createElement('div');
  cap.className = 'pm-cap';
  el.appendChild(cap);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x223344, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(1, 2, 1.5);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 1.6;
  controls.enablePan = false;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  let visible = false;
  new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(el);
  const loop = () => {
    requestAnimationFrame(loop);
    if (!visible || !el.isConnected || !pv.obj) return;
    const w = el.clientWidth, h = el.clientHeight;
    if (renderer.domElement.width !== Math.round(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
    controls.update();
    renderer.render(scene, camera);
  };
  pv = { el, renderer, scene, camera, controls, cap, obj: null, name: null };
  loop();
  return pv;
}

function dispose(obj) {
  obj.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose()); } });
}

export const partModelSection = (p) => (modelKeyFor(p.key) ? `<section class="pmodel"><div class="sec-head"><h3>Part model</h3><span class="muted small">${MODEL_LABEL[modelKeyFor(p.key)]}</span></div><div data-pm-host></div><p class="muted small">Original detailed model, colored by this part's health. Drag to turn.</p></section>` : '');

export function mountPartModel(host, p, level) {
  if (!host) return;
  const name = modelKeyFor(p.key);
  if (!name) return;
  const v = ensure();
  const color = LEVELS[level]?.color || '#64748b';
  if (v.obj) { v.scene.remove(v.obj); dispose(v.obj); }
  const accent = new THREE.MeshStandardMaterial({ color, metalness: 0.35, roughness: 0.45 });
  const obj = buildPartModel(name, accent);
  const box = new THREE.Box3().setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
  obj.position.sub(c);
  v.scene.add(obj);
  v.obj = obj;
  v.name = name;
  v.camera.position.set(size * 0.9, size * 0.55, size * 1.25);
  v.camera.near = size / 100; v.camera.far = size * 20; v.camera.updateProjectionMatrix();
  v.controls.target.set(0, 0, 0);
  v.controls.minDistance = size * 0.6; v.controls.maxDistance = size * 4;
  v.controls.autoRotate = true;
  v.controls.update();
  v.cap.textContent = LEVELS[level]?.label || '';
  host.replaceChildren(v.el);
}
