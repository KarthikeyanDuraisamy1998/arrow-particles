import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  color, screenUV, positionLocal, normalLocal,
  uniform, sin, time, mix, vec3, length, smoothstep
} from "three/tsl";

// ─── Renderer & Scene ───────────────────────────────────────────────
const w = window.innerWidth;
const h = window.innerHeight;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 100);
camera.position.set(0, 0, 6);

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(w, h);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
await renderer.init();
document.body.appendChild(renderer.domElement);

// ─── Dark Dramatic Background ────────────────────────────────────────
const bgTop    = color(0x000000);
const bgBottom = color(0x0a0010);
const bgGrad   = screenUV.y.mix(bgTop, bgBottom);
const vignette = screenUV.distance(0.5).remapClamp(0.0, 0.75).oneMinus();
const bgPulse  = uniform(0.0); // driven by hover
const accentCol = color(0x6600ff).mul(bgPulse.mul(0.6));
scene.backgroundNode = bgGrad.mul(vignette).add(accentCol);

// ─── Lights ──────────────────────────────────────────────────────────
const ambient = new THREE.AmbientLight(0xffffff, 0.3);
scene.add(ambient);

const rimLight = new THREE.DirectionalLight(0x8844ff, 3);
rimLight.position.set(-4, 2, -3);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0x0044ff, 1.5);
fillLight.position.set(4, -2, 2);
scene.add(fillLight);

const pointLight = new THREE.PointLight(0xffffff, 2, 20);
pointLight.position.set(0, 0, 4);
scene.add(pointLight);

// ─── State ───────────────────────────────────────────────────────────
const mouse      = new THREE.Vector2();   // normalized -1..1
const mouseLerp  = new THREE.Vector2();   // smoothed
let   isHovering = false;
let   isExploded = false;
let   explodeProgress = 0;
let   glowIntensity   = 0;
const clock = new THREE.Clock();

// ─── Arrow Group ─────────────────────────────────────────────────────
const arrowGroup = new THREE.Group();
scene.add(arrowGroup);

// ─── TSL Material ────────────────────────────────────────────────────
const glowU   = uniform(0.0);
const explodeU = uniform(0.0);

function makeMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0.8, roughness: 0.15 });

  // base color: purple-to-white shimmer driven by normal
  const nDot    = normalLocal.dot(vec3(0.577, 0.577, 0.577)).remapClamp(0, 1);
  const baseCol = mix(color(0x3300cc), color(0xddaaff), nDot);

  // glow pulse on hover
  const glowCol = mix(baseCol, color(0xffffff), glowU.mul(0.7));

  // explode tint to hot orange
  const finalCol = mix(glowCol, color(0xff6600), explodeU);

  mat.colorNode  = finalCol;
  mat.emissiveNode = mix(color(0x220044), color(0xff3300), explodeU).mul(glowU.add(explodeU).mul(0.5));
  return mat;
}

// ─── Particle System (for explode effect) ────────────────────────────
let particles = null;
let particleVelocities = [];

function createParticles(sourceGeometry) {
  const count = 200;
  const geo   = new THREE.BufferGeometry();
  const pos   = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    // random points roughly in arrow shape
    pos[i * 3 + 0] = (Math.random() - 0.5) * 2;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 2;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 0.5;
    particleVelocities.push(new THREE.Vector3(
      (Math.random() - 0.5) * 4,
      (Math.random() - 0.5) * 4,
      (Math.random() - 0.5) * 4
    ));
  }

  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xff6600, size: 0.04, transparent: true, opacity: 0
  });
  particles = new THREE.Points(geo, mat);
  scene.add(particles);
}

// ─── Load Arrow GLB ──────────────────────────────────────────────────
const loader = new GLTFLoader();

// Replace the URL below with your GitHub Pages GLB link:
// e.g. "https://yourusername.github.io/your-repo/arrow.glb"
const GLB_URL = "./arrow.glb";

loader.load(
  GLB_URL,
  (gltf) => {
    const model = gltf.scene;
    model.traverse((child) => {
      if (child.isMesh) {
        child.material = makeMaterial();
        child.castShadow = true;
      }
    });

    // Center & scale
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const size   = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    model.position.sub(center);
    model.scale.setScalar(3 / maxDim);

    arrowGroup.add(model);
    createParticles(null);

    document.getElementById("hint").style.opacity = "1";
    setTimeout(() => document.getElementById("hint").classList.add("hidden"), 4000);
  },
  undefined,
  (err) => {
    console.warn("GLB not found, using placeholder arrow shape.", err);
    usePlaceholder();
  }
);

// ─── Placeholder if GLB not found ────────────────────────────────────
function usePlaceholder() {
  // Build a simple arrow from primitives
  const mat = makeMaterial();

  const shaftGeo  = new THREE.BoxGeometry(0.3, 2.0, 0.3);
  const shaft     = new THREE.Mesh(shaftGeo, mat);
  shaft.position.y = -0.4;

  const headGeo   = new THREE.ConeGeometry(0.7, 1.2, 32);
  const head      = new THREE.Mesh(headGeo, mat);
  head.position.y = 0.9;

  arrowGroup.add(shaft, head);
  createParticles(null);

  document.getElementById("hint").style.opacity = "1";
  setTimeout(() => document.getElementById("hint").classList.add("hidden"), 4000);
}

// ─── Raycaster for hover ──────────────────────────────────────────────
const raycaster = new THREE.Raycaster();

// ─── Mouse Events ────────────────────────────────────────────────────
window.addEventListener("mousemove", (e) => {
  mouse.x = (e.clientX / window.innerWidth)  * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

  // ripple element follows cursor (subtle)
  // no ripple on mousemove, only on click
});

window.addEventListener("click", (e) => {
  // Click ripple UI
  const ripple = document.getElementById("click-ripple");
  ripple.style.left = e.clientX + "px";
  ripple.style.top  = e.clientY + "px";
  ripple.style.transition = "none";
  ripple.style.transform  = "translate(-50%, -50%) scale(0)";
  ripple.style.opacity    = "0.7";
  requestAnimationFrame(() => {
    ripple.style.transition = "transform 0.6s ease-out, opacity 0.6s ease-out";
    ripple.style.transform  = "translate(-50%, -50%) scale(4)";
    ripple.style.opacity    = "0";
  });

  // Toggle explode
  isExploded = !isExploded;
});

// ─── Animate ─────────────────────────────────────────────────────────
function animate() {
  const delta = clock.getDelta();
  const elapsed = clock.getElapsedTime();

  // Smooth mouse follow
  mouseLerp.lerp(mouse, 0.05);

  // Tilt arrow based on mouse position (all 4 interactions combined)
  arrowGroup.rotation.y = mouseLerp.x * 0.6;
  arrowGroup.rotation.x = -mouseLerp.y * 0.4;

  // Subtle float
  arrowGroup.position.y = Math.sin(elapsed * 0.8) * 0.08;

  // Raycaster hover check
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(arrowGroup.children, true);
  isHovering = hits.length > 0;

  // Hover glow
  glowIntensity += (isHovering ? 1 : 0 - glowIntensity) * delta * 4;
  glowIntensity  = Math.max(0, Math.min(1, glowIntensity));
  glowU.value    = glowIntensity;
  bgPulse.value  = glowIntensity;

  // Hover: pull toward camera slightly
  const targetZ = isHovering ? 0.4 : 0;
  arrowGroup.position.z += (targetZ - arrowGroup.position.z) * delta * 5;

  // Explode / reassemble
  if (isExploded) {
    explodeProgress = Math.min(1, explodeProgress + delta * 2);
  } else {
    explodeProgress = Math.max(0, explodeProgress - delta * 2);
  }
  explodeU.value = explodeProgress;

  // Animate particles
  if (particles) {
    const positions = particles.geometry.attributes.position.array;
    const count     = positions.length / 3;
    particles.material.opacity = explodeProgress * 0.9;

    for (let i = 0; i < count; i++) {
      if (isExploded) {
        positions[i * 3 + 0] += particleVelocities[i].x * delta * explodeProgress;
        positions[i * 3 + 1] += particleVelocities[i].y * delta * explodeProgress;
        positions[i * 3 + 2] += particleVelocities[i].z * delta * explodeProgress;
      } else {
        // Reassemble back to origin
        positions[i * 3 + 0] *= 0.92;
        positions[i * 3 + 1] *= 0.92;
        positions[i * 3 + 2] *= 0.92;
      }
    }
    particles.geometry.attributes.position.needsUpdate = true;
    particles.rotation.y = elapsed * 0.3;
  }

  // Arrow spin while exploded
  if (isExploded) {
    arrowGroup.rotation.y += delta * 1.5 * explodeProgress;
    arrowGroup.rotation.z += delta * 0.8 * explodeProgress;
  }

  // Point light follows mouse in world space
  pointLight.position.x = mouseLerp.x * 5;
  pointLight.position.y = mouseLerp.y * 3;

  renderer.render(scene, camera);
}

renderer.setAnimationLoop(animate);

// ─── Resize ───────────────────────────────────────────────────────────
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});