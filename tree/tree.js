/* =========================================================================
   手势圣诞树 · Gesture Christmas Tree
   挂在树上的照片来自 assets/photos/1.jpg … 20.jpg
   手势：👌 放大最近的一张 / 再 👌 换下一张；🖐️ 散成星空；✊ 聚回圣诞树
   ========================================================================= */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GestureTracker } from './gesture.js';

const PHOTO_NUMBERS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24
];
const photoPath = (n) => `assets/photos/${n}.jpg`;

const GOLD = 0xf0d8a4;
const TMP_DIR = new THREE.Vector3();
const TREE_H = 9;
const TREE_R = 3.55;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------------------------- 工具：拍立得贴图 ---------------------------- */
function polaroidTexture(image, index, total) {
  const W = 512;
  const pad = 26;
  const innerW = W - pad * 2;

  // 照片区高宽比跟着原图走，极端比例夹到合理范围；夹紧的差额用纸色留白补上（contain），
  // 照片本身既不裁切也不拉伸
  const rawAR = image.height / Math.max(1, image.width);
  const photoAR = Math.min(1.95, Math.max(0.45, rawAR));
  const photoH = Math.round(innerW * photoAR);
  const footer = 96;
  const H = pad * 2 + photoH + footer;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 纸感底
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#fdfaf0');
  bg.addColorStop(1, '#f2ead6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 照片区域：原图整体等比放进框里
  const sw = image.width;
  const sh = image.height;
  const scale = Math.min(innerW / sw, photoH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  ctx.fillStyle = '#f8f3e4';
  ctx.fillRect(pad, pad, innerW, photoH);
  ctx.drawImage(image, pad + (innerW - dw) / 2, pad + (photoH - dh) / 2, dw, dh);

  // 照片描边
  ctx.strokeStyle = 'rgba(44, 66, 52, 0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, innerW, photoH);

  // 底部标签
  const baseY = pad + photoH;

  ctx.strokeStyle = 'rgba(196, 158, 96, 0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(pad + 4, baseY + 16);
  ctx.lineTo(W - pad - 130, baseY + 16);
  ctx.stroke();

  ctx.fillStyle = '#2c4234';
  ctx.font = '600 34px "Cormorant Garamond", "Noto Serif SC", serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`No.${String(index).padStart(2, '0')}`, pad + 4, baseY + 44);

  ctx.fillStyle = '#7e8f6c';
  ctx.font = '400 22px "Noto Sans SC", "PingFang SC", sans-serif';
  ctx.fillText(`刘天勤 · 22 岁 · ${index} / ${total}`, pad + 4, baseY + 80);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return { texture: tex, aspect: H / W };
}

function softSprite(inner = 'rgba(255, 232, 178, 0.9)', outer = 'rgba(255, 214, 130, 0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.45, 'rgba(255, 226, 160, 0.35)');
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* -------------------------------- 主场景 -------------------------------- */
class ChristmasTree {
  constructor(stage) {
    this.stage = stage;
    this.canvas = stage.querySelector('#treeCanvas');
    this.toastEl = stage.querySelector('#treeToast');
    this.modeChip = stage.querySelector('#treeModeChip');
    this.countEl = stage.querySelector('#treePhotoCount');
    this.gestureChip = stage.querySelector('#treeGestureChip');
    this.camBox = stage.querySelector('#treeCam');
    this.video = stage.querySelector('#treeVideo');
    this.handCanvas = stage.querySelector('#treeHandCanvas');
    this.hintEl = stage.querySelector('#treeHint');

    this.photos = [];
    this.mode = 'formed';
    this.modeMix = 0; // 0 = 树，1 = 星空
    this.focusIndex = -1;
    this.focusTarget = 0;
    this.autoOrbit = true;
    this.handSpin = 0;
    this.clock = new THREE.Clock();
    this.pointer = new THREE.Vector2();
    this.raycaster = new THREE.Raycaster();
    this.visible = true;

    this.initRenderer();
    this.initScene();
    this.initLights();
    this.buildSky();
    this.buildGround();
    this.buildBase();
    this.buildTreeMass();
    this.buildNeedles();
    this.buildGarland();
    this.buildLights();
    this.buildOrnaments();
    this.buildStar();
    this.buildSnow();
    this.buildFocus();
    this.bindUI();
    this.loadPhotos().then(() => {
      this.countEl.textContent = String(this.photos.length);
    const totalEl = document.getElementById('treePhotoTotal');
    if (totalEl) totalEl.textContent = String(this.photos.length);
      this.setHint(this.photos.length ? '' : '没有找到照片，往 assets/photos/ 里放几张就会亮起来。');
    });

    this.resize();
    window.addEventListener('resize', () => this.resize());
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(stage);
    }

    this.animate();
    this.observeVisibility();
  }

  /* -------------------------------- 基础设施 -------------------------------- */
  initRenderer() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setClearColor(0x000000, 0);
  }

  initScene() {
    const { clientWidth: w, clientHeight: h } = this.stage;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, Math.max(w, 1) / Math.max(h, 1), 0.1, 200);
    this.camera.position.set(0, 5.4, 20.5);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.set(0, 4.35, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 9;
    this.controls.maxDistance = 30;
    this.controls.minPolarAngle = 0.42;
    this.controls.maxPolarAngle = 1.5;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.45;
    this.controls.update();

    this.treeGroup = new THREE.Group();
    this.scene.add(this.treeGroup);
  }

  initLights() {
    this.scene.add(new THREE.HemisphereLight(0xa8e0c2, 0x06130d, 0.75));
    const key = new THREE.DirectionalLight(0xfff0d0, 1.6);
    key.position.set(7, 13, 9);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fe0a8, 1.1);
    rim.position.set(-8, 6, -7);
    this.scene.add(rim);
    const core = new THREE.PointLight(0x9df0b8, 26, 16, 2);
    core.position.set(0, 4.2, 0);
    this.scene.add(core);
    const gold = new THREE.PointLight(0xffd08a, 18, 12, 2);
    gold.position.set(0, 9.2, 1.4);
    this.scene.add(gold);
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(60, 32, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x123a26) },
        uBottom: { value: new THREE.Color(0x030b07) },
        uGlow: { value: new THREE.Color(0x2b7a4f) }
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uBottom;
        uniform vec3 uGlow;
        varying vec3 vPos;
        void main() {
          float h = clamp(vPos.y / 60.0 * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uBottom, uTop, pow(h, 1.25));
          float halo = exp(-pow(length(vPos.xz) / 22.0, 2.0)) * (1.0 - h) * 0.55;
          col += uGlow * halo;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(geo, mat));

    // 远处星点
    const count = 520;
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const r = 32 + Math.random() * 22;
      const phi = Math.acos(THREE.MathUtils.randFloatSpread(2));
      const theta = Math.random() * Math.PI * 2;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.85 - 2;
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      phase[i] = Math.random() * Math.PI * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: this.renderer.getPixelRatio() } },
      vertexShader: `
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vTwinkle;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vTwinkle = 0.55 + 0.45 * sin(uTime * 1.6 + aPhase);
          gl_PointSize = (1.4 + vTwinkle * 1.8) * uPixelRatio * (60.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d) * vTwinkle;
          gl_FragColor = vec4(vec3(1.0, 0.96, 0.86), a * 0.85);
        }
      `
    });
    this.stars = new THREE.Points(g, m);
    this.scene.add(this.stars);
  }

  buildGround() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(126, 214, 160, 0.55)');
    g.addColorStop(0.42, 'rgba(64, 150, 106, 0.22)');
    g.addColorStop(1, 'rgba(10, 30, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -0.02;
    this.scene.add(mesh);

    // 树干
    this.trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.46, 1.1, 16),
      new THREE.MeshStandardMaterial({ color: 0x5b3d29, roughness: 0.85, metalness: 0.05, transparent: true })
    );
    this.trunk.position.y = 0.36;
    this.treeGroup.add(this.trunk);
  }

  buildBase() {
    // 雪地光圈
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(238, 250, 240, 0.85)');
    g.addColorStop(0.5, 'rgba(206, 236, 214, 0.36)');
    g.addColorStop(1, 'rgba(190, 226, 200, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const snowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(3.9, 64),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
    );
    snowDisc.rotation.x = -Math.PI / 2;
    snowDisc.position.y = 0.01;
    this.treeGroup.add(snowDisc);

    // 树下的礼物盒
    const wrapColors = [0x1d4b32, 0x2f6f4a, 0x8a3f34, 0xcfd9b4];
    const ribbon = new THREE.MeshStandardMaterial({ color: 0xe8cb92, metalness: 0.65, roughness: 0.35 });
    const boxes = [
      [3.15, 1.05, 0.95, 0.66, 0.3],
      [-3.05, 1.35, 0.78, 0.52, -0.5],
      [1.75, 3.35, 0.7, 0.44, 0.9],
      [-1.15, 3.5, 0.55, 0.36, 0.25]
    ];
    boxes.forEach(([x, z, size1, h, rot], i) => {
      const box = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(size1, h, size1 * 0.92),
        new THREE.MeshStandardMaterial({ color: wrapColors[i % wrapColors.length], roughness: 0.7, metalness: 0.1 })
      );
      body.position.y = h / 2;
      box.add(body);
      const strapA = new THREE.Mesh(new THREE.BoxGeometry(size1 * 0.16, h * 1.02, size1 * 0.94), ribbon);
      strapA.position.y = h / 2;
      box.add(strapA);
      const strapB = new THREE.Mesh(new THREE.BoxGeometry(size1 * 1.02, h * 1.02, size1 * 0.16), ribbon);
      strapB.position.y = h / 2;
      box.add(strapB);
      box.position.set(x, 0, z);
      box.rotation.y = rot;
      this.treeGroup.add(box);
    });
  }

  buildTreeMass() {
    const h = TREE_H - 1.1;
    const geo = new THREE.ConeGeometry(TREE_R * 0.84, h, 72, 26, false);
    const pos = geo.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i);
      const wobble = 1 + (Math.sin(v.y * 5.1) + Math.cos(v.x * 1.7 + v.z * 1.3)) * 0.022;
      const localY = v.y + h / 2;
      const rootFold = 0.42 + 0.58 * THREE.MathUtils.smoothstep(localY, 0.0, 1.5);
      v.x *= wobble * rootFold;
      v.z *= wobble * rootFold;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0a2a19,
      roughness: 0.95,
      metalness: 0.05,
      flatShading: true,
      side: THREE.DoubleSide
    });
    this.treeMass = new THREE.Mesh(geo, mat);
    this.treeMass.position.y = 0.06 + h / 2;
    this.treeGroup.add(this.treeMass);
  }

  needleTexture() {
    if (this._needleTex) return this._needleTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 2, 0, 62);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.34, 'rgba(255,255,255,0.98)');
    grad.addColorStop(0.76, 'rgba(255,255,255,0.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(32, 32, 7.5, 28, 0, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this._needleTex = tex;
    return tex;
  }

  buildNeedles() {
    const isMobile = window.innerWidth < 760;
    const count = isMobile ? 14000 : 30000;
    const pos = new Float32Array(count * 3);
    const chaos = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    const cDeep = new THREE.Color(0x0c3320);
    const cMid = new THREE.Color(0x2c8450);
    const cTip = new THREE.Color(0x86d99a);
    const cGold = new THREE.Color(0xffd79c);
    const cSnow = new THREE.Color(0xe6f5ec);
    const tmp = new THREE.Color();

    const LAYERS = 8;
    const baseY = 0.42;
    const topY = TREE_H - 0.2;
    const span = topY - baseY;

    for (let i = 0; i < count; i += 1) {
      // 圆锥面上均匀取点：越靠下越密，轮廓自然
      const u = Math.random();
      const t = Math.pow(u, 0.82);
      const tierPhase = (t * LAYERS) % 1;

      const trunkR = TREE_R * Math.pow(1 - t, 1.18);
      // 树根处收拢，避免像一把伞悬在半空
      const rootTaper = 0.5 + 0.5 * THREE.MathUtils.smoothstep(t, 0.0, 0.12);
      // 每层枝条末端向下张开一点，做出冷杉的层叠轮廓
      const flare = 1 + 0.075 * (1 - tierPhase) - 0.035;
      const inside = Math.random() < 0.18 ? 0.55 + Math.random() * 0.28 : 0.9 + Math.random() * 0.18;
      const radius = trunkR * flare * inside * rootTaper;

      const droop = (1 - t) * 0.34 * tierPhase * (0.4 + Math.random() * 0.6);
      const jitterY = (Math.random() - 0.5) * 0.09;
      const ang = Math.random() * Math.PI * 2;

      pos[i * 3] = Math.cos(ang) * radius;
      pos[i * 3 + 1] = baseY + t * span - droop + jitterY;
      pos[i * 3 + 2] = Math.sin(ang) * radius;

      const rChaos = 12 + Math.random() * 11;
      const phi = Math.acos(THREE.MathUtils.randFloatSpread(2));
      const theta = Math.random() * Math.PI * 2;
      chaos[i * 3] = rChaos * Math.sin(phi) * Math.cos(theta) * 1.2;
      chaos[i * 3 + 1] = 4.8 + rChaos * Math.cos(phi) * 0.78;
      chaos[i * 3 + 2] = Math.max(-16, rChaos * Math.sin(phi) * Math.sin(theta) * 0.85 - 3);

      const roll = Math.random();
      if (roll < 0.03) {
        tmp.copy(cGold);
        sizes[i] = 2.0;
      } else if (roll < 0.055) {
        tmp.copy(cSnow);
        sizes[i] = 1.7;
      } else {
        const tipLight = 1 - tierPhase;
        tmp.copy(cDeep).lerp(cMid, 0.2 + Math.random() * 0.55 + tipLight * 0.18);
        if (Math.random() < 0.3) tmp.lerp(cTip, 0.25 + tipLight * 0.45);
        sizes[i] = 0.8 + Math.random() * 1.35;
      }
      if (isMobile) sizes[i] *= 0.8;

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aChaos', new THREE.BufferAttribute(chaos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.needleUniforms = {
      uTime: { value: 0 },
      uMode: { value: 0 },
      uMap: { value: this.needleTexture() },
      uPixelRatio: { value: this.renderer.getPixelRatio() }
    };

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      uniforms: this.needleUniforms,
      vertexShader: `
        attribute vec3 aChaos;
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uMode;
        uniform sampler2D uMap;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec3 p = mix(position, aChaos, uMode);
          float wob = sin(uTime * 0.7 + aPhase + p.y * 0.35) * (0.015 + uMode * 0.12);
          p.x += wob;
          p.z += cos(uTime * 0.62 + aPhase + p.y * 0.3) * (0.015 + uMode * 0.12);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = min(aSize * uPixelRatio * (300.0 / max(0.001, -mv.z)) * mix(1.0, 0.34, uMode), 16.0 * uPixelRatio);
          gl_Position = projectionMatrix * mv;
          vColor = aColor;
          vAlpha = (0.78 + 0.22 * sin(uTime * 1.8 + aPhase * 3.0)) * mix(1.0, 0.66, uMode);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.06) discard;
          gl_FragColor = vec4(vColor * (1.0 + 0.18 * vAlpha), tex.a * 0.98);
        }
      `
    });

    this.needles = new THREE.Points(geo, mat);
    this.treeGroup.add(this.needles);
  }

  // 螺旋灯带上的一个点（0 = 树底，1 = 树顶）
  garlandPoint(t, extra = 0) {
    const turns = 7.5;
    const tt = 0.08 + t * 0.9;
    const y = 0.85 + tt * (TREE_H - 1.7);
    const r = TREE_R * Math.pow(1 - tt, 1.18) * 0.97 + 0.12 + extra;
    const a = t * Math.PI * 2 * turns;
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  }

  buildGarland() {
    const pts = [];
    for (let i = 0; i <= 260; i += 1) pts.push(this.garlandPoint(i / 260));
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 640, 0.019, 6, false);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffe9bf,
      metalness: 1,
      roughness: 0.28,
      emissive: 0xffc487,
      emissiveIntensity: 0.32
    });
    this.garland = new THREE.Mesh(geo, mat);
    this.treeGroup.add(this.garland);

    // 灯带上的玻璃小灯珠
    const bulbCount = window.innerWidth < 760 ? 90 : 150;
    const bulbGeo = new THREE.SphereGeometry(0.055, 8, 6);
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff0cf,
      emissive: 0xffcf8f,
      emissiveIntensity: 1.15,
      metalness: 0.2,
      roughness: 0.3
    });
    this.bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < bulbCount; i += 1) {
      const t = (i + 0.5) / bulbCount;
      const p = this.garlandPoint(t, 0.02 + Math.random() * 0.03);
      dummy.position.copy(p);
      dummy.position.y -= 0.05;
      dummy.scale.setScalar(0.8 + Math.random() * 0.7);
      dummy.updateMatrix();
      this.bulbs.setMatrixAt(i, dummy.matrix);
    }
    this.bulbs.instanceMatrix.needsUpdate = true;
    this.treeGroup.add(this.bulbs);
  }

  buildLights() {
    const count = window.innerWidth < 760 ? 110 : 180;
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const palette = [0xffd79a, 0xffe9c4, 0xfff6e2, 0xffc27a];

    for (let i = 0; i < count; i += 1) {
      const t = (i + 0.5) / count;
      const p = this.garlandPoint(t, 0.05 + Math.random() * 0.05);
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * 0.06;
      pos[i * 3 + 2] = p.z;
      phase[i] = Math.random() * Math.PI * 2;
      const c = new THREE.Color(palette[i % palette.length]);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const chaosLight = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const r = 12 + Math.random() * 10;
      const phi = Math.acos(THREE.MathUtils.randFloatSpread(2));
      const theta = Math.random() * Math.PI * 2;
      chaosLight[i * 3] = r * Math.sin(phi) * Math.cos(theta) * 1.2;
      chaosLight[i * 3 + 1] = 4.8 + r * Math.cos(phi) * 0.78;
      chaosLight[i * 3 + 2] = Math.max(-16, r * Math.sin(phi) * Math.sin(theta) * 0.85 - 3);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aChaos', new THREE.BufferAttribute(chaosLight, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    this.lightUniforms = { uTime: { value: 0 }, uMode: { value: 0 }, uPixelRatio: { value: this.renderer.getPixelRatio() } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.lightUniforms,
      vertexShader: `
        attribute vec3 aChaos;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uMode;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec3 p = mix(position, aChaos, uMode);
          float burst = uMode * 1.2;
          p.y += sin(uTime * 1.2 + aPhase) * 0.05;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vTwinkle = 0.45 + 0.55 * sin(uTime * 2.4 + aPhase * 1.7);
          gl_PointSize = (2.0 + vTwinkle * 4.2 + burst) * uPixelRatio * (60.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
          vColor = aColor;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.0, d);
          float a = pow(core, 1.7) * (0.6 + vTwinkle * 0.8);
          gl_FragColor = vec4(vColor * (1.25 + vTwinkle), a);
        }
      `
    });

    this.treeLights = new THREE.Points(geo, mat);
    this.treeGroup.add(this.treeLights);
  }

  buildOrnaments() {
    const ballCount = window.innerWidth < 760 ? 46 : 78;
    const ballGeo = new THREE.SphereGeometry(1, 18, 12);
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.9 });
    this.balls = new THREE.InstancedMesh(ballGeo, ballMat, ballCount);

    const palette = [0xf7e4b8, 0xe0b877, 0xcf3f34, 0xf2efe0, 0x9fc0a0, 0xb8452f];
    this.ballData = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < ballCount; i += 1) {
      const t = 0.03 + ((i + Math.random() * 0.6) / ballCount) * 0.93;
      const p = this.garlandPoint(t, 0.04);
      const sway = 0.18;
      const cone = new THREE.Vector3(
        p.x + (Math.random() - 0.5) * sway,
        p.y - 0.09 - Math.random() * 0.22,
        p.z + (Math.random() - 0.5) * sway
      );
      const scale = 0.085 + Math.random() * 0.075;

      const cAng = Math.random() * Math.PI * 2;
      const cRad = 7 + Math.random() * 5.2;
      const cPhi = Math.acos(THREE.MathUtils.randFloatSpread(1.8));
      const chaos = new THREE.Vector3(
        cRad * Math.sin(cPhi) * Math.cos(cAng) * 1.1,
        4.2 + cRad * Math.cos(cPhi) * 0.9,
        cRad * Math.sin(cPhi) * Math.sin(cAng) * 0.65
      );

      dummy.position.copy(cone);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      this.balls.setMatrixAt(i, dummy.matrix);
      this.balls.setColorAt(i, new THREE.Color(palette[i % palette.length]));
      this.ballData.push({ cone, chaos, scale, phase: Math.random() * Math.PI * 2 });
    }
    this.balls.instanceMatrix.needsUpdate = true;
    if (this.balls.instanceColor) this.balls.instanceColor.needsUpdate = true;
    this.treeGroup.add(this.balls);

    // 小礼盒
    const giftCount = 14;
    const giftGeo = new THREE.BoxGeometry(1, 1, 1);
    const giftMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.3 });
    this.gifts = new THREE.InstancedMesh(giftGeo, giftMat, giftCount);
    this.giftData = [];
    const giftPalette = [0x1f5a3b, 0x2e7d54, 0xd9b26f, 0xa8453a, 0xf2efe0];

    for (let i = 0; i < giftCount; i += 1) {
      const t = 0.05 + ((i + Math.random() * 0.5) / giftCount) * 0.62;
      const p = this.garlandPoint(t, 0.1);
      const cone = new THREE.Vector3(p.x, p.y - 0.2, p.z);
      const scale = 0.18 + Math.random() * 0.1;
      const cAng = Math.random() * Math.PI * 2;
      const cRad = 7.5 + Math.random() * 5;
      const chaos = new THREE.Vector3(Math.cos(cAng) * cRad, 4.2 + (Math.random() - 0.5) * 8, Math.sin(cAng) * cRad * 0.7);

      dummy.position.copy(cone);
      dummy.rotation.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.5);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      this.gifts.setMatrixAt(i, dummy.matrix);
      this.gifts.setColorAt(i, new THREE.Color(giftPalette[i % giftPalette.length]));
      this.giftData.push({ cone, chaos, scale, phase: Math.random() * Math.PI * 2, rot: dummy.rotation.clone() });
    }
    this.gifts.instanceMatrix.needsUpdate = true;
    if (this.gifts.instanceColor) this.gifts.instanceColor.needsUpdate = true;
    this.treeGroup.add(this.gifts);
  }

  buildStar() {
    const shape = new THREE.Shape();
    const spikes = 5;
    const outer = 0.88;
    const inner = 0.36;
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? outer : inner;
      const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 3
    });
    geo.center();

    const mat = new THREE.MeshStandardMaterial({
      color: 0xf6dd9f,
      metalness: 1,
      roughness: 0.18,
      emissive: 0xffcf86,
      emissiveIntensity: 1.15
    });
    this.star = new THREE.Group();
    const bladeA = new THREE.Mesh(geo, mat);
    const bladeB = new THREE.Mesh(geo, mat);
    bladeB.rotation.y = Math.PI / 2;
    this.star.add(bladeA, bladeB);
    this.star.position.set(0, TREE_H + 0.55, 0);
    this.treeGroup.add(this.star);

    this.starHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softSprite('rgba(255, 240, 200, 0.95)', 'rgba(255, 200, 110, 0)'),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.62
      })
    );
    this.starHalo.scale.setScalar(2.8);
    this.starHalo.position.copy(this.star.position);
    this.treeGroup.add(this.starHalo);

    const sparkCanvas = document.createElement('canvas');
    sparkCanvas.width = sparkCanvas.height = 128;
    const sctx = sparkCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 246, 214, 0.95)');
    grad.addColorStop(0.3, 'rgba(255, 224, 160, 0.45)');
    grad.addColorStop(1, 'rgba(255, 200, 120, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    sctx.globalCompositeOperation = 'lighter';
    sctx.fillStyle = 'rgba(255, 250, 232, 0.85)';
    sctx.beginPath();
    sctx.moveTo(64, 2);
    sctx.lineTo(70, 58);
    sctx.lineTo(126, 64);
    sctx.lineTo(70, 70);
    sctx.lineTo(64, 126);
    sctx.lineTo(58, 70);
    sctx.lineTo(2, 64);
    sctx.lineTo(58, 58);
    sctx.closePath();
    sctx.fill();
    const sparkTex = new THREE.CanvasTexture(sparkCanvas);
    sparkTex.colorSpace = THREE.SRGBColorSpace;
    this.starSpark = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: sparkTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: 0.5
      })
    );
    this.starSpark.scale.setScalar(2.4);
    this.starSpark.position.copy(this.star.position);
    this.treeGroup.add(this.starSpark);

    this.starLight = new THREE.PointLight(0xffd79a, 30, 14, 2);
    this.starLight.position.copy(this.star.position);
    this.treeGroup.add(this.starLight);
  }

  buildSnow() {
    const count = window.innerWidth < 760 ? 420 : 900;
    const pos = new Float32Array(count * 3);
    const speed = new Float32Array(count);
    const size = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = THREE.MathUtils.randFloatSpread(34);
      pos[i * 3 + 1] = Math.random() * 22 - 2;
      pos[i * 3 + 2] = THREE.MathUtils.randFloatSpread(26) - 4;
      speed[i] = 0.4 + Math.random() * 1.4;
      size[i] = 1 + Math.random() * 2.4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));

    this.snowUniforms = { uTime: { value: 0 }, uPixelRatio: { value: this.renderer.getPixelRatio() } };
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.snowUniforms,
      vertexShader: `
        attribute float aSpeed;
        attribute float aSize;
        uniform float uTime;
        uniform float uPixelRatio;
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * aSpeed, 22.0) - 1.0;
          p.x += sin(uTime * 0.6 + p.y * 0.4) * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = aSize * uPixelRatio * (70.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5) discard;
          gl_FragColor = vec4(0.94, 0.98, 0.95, smoothstep(0.5, 0.0, d) * 0.55);
        }
      `
    });
    this.snow = new THREE.Points(geo, mat);
    this.scene.add(this.snow);
  }

  buildFocus() {
    this.focusGroup = new THREE.Group();
    this.focusGroup.visible = false;
    this.focusMat = new THREE.MeshBasicMaterial({
      map: null,
      transparent: true,
      opacity: 0,
      toneMapped: false,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.focusPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5.25), this.focusMat);
    this.focusPlane.renderOrder = 1000;
    this.focusPlane.frustumCulled = false;
    this.focusGroup.add(this.focusPlane);

    this.focusHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: softSprite('rgba(255, 236, 190, 0.55)', 'rgba(255, 210, 140, 0)'),
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        opacity: 0
      })
    );
    this.focusHalo.renderOrder = 999;
    this.focusHalo.frustumCulled = false;
    this.focusHalo.scale.setScalar(9);
    this.focusHalo.position.z = -0.3;
    this.focusGroup.add(this.focusHalo);

    this.scene.add(this.focusGroup);
  }

  /* -------------------------------- 照片 -------------------------------- */
  async loadPhotos() {
    const loaded = await Promise.all(
      PHOTO_NUMBERS.map(
        (n) =>
          new Promise((resolve) => {
            const img = new Image();
            img.decoding = 'async';
            img.onload = () => resolve({ n, img });
            img.onerror = () => resolve(null);
            img.src = photoPath(n);
          })
      )
    );
    const items = loaded.filter(Boolean);
    const total = items.length;
    if (!total) return;

    items.forEach((item, i) => {
      const made = polaroidTexture(item.img, i + 1, total);
      if (!made) return;
      const tex = made.texture;
      const aspect = made.aspect;

      const cardW = 0.9;
      const cardH = cardW * aspect;
      const halfH = cardH / 2;
      const ringGeo = new THREE.PlaneGeometry(cardW, cardH);

      const group = new THREE.Group();
      const paper = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: 0xf3ecda })
      );
      group.add(paper);

      // 别针
      const clip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.14, 8),
        new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.2 })
      );
      clip.position.y = halfH + 0.06;
      group.add(clip);

      // 吊线
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, halfH + 0.1, 0),
        new THREE.Vector3(0, halfH + 0.58, -0.06)
      ]);
      const line = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0.45 })
      );
      group.add(line);

      // 树上的位置：黄金角螺旋
      const t = 0.1 + (i / Math.max(1, total - 1)) * 0.72;
      const y = 1.05 + t * (TREE_H - 2.1);
      const radius = TREE_R * Math.pow(1 - t, 1.12) * 0.96 + 0.72;
      const theta = i * 2.39996 + 0.6;
      const conePos = new THREE.Vector3(Math.cos(theta) * radius, y, Math.sin(theta) * radius);

      const baseQuat = new THREE.Quaternion();
      const look = new THREE.Object3D();
      look.position.copy(conePos);
      look.lookAt(0, y, 0);
      look.rotateY(Math.PI);
      baseQuat.copy(look.quaternion);

      // 星空位置
      const cRad = 8.2 + Math.random() * 4.4;
      const cAng = Math.random() * Math.PI * 2;
      const cPhi = Math.acos(THREE.MathUtils.randFloatSpread(1.9));
      const chaosPos = new THREE.Vector3(
        cRad * Math.sin(cPhi) * Math.cos(cAng) * 1.1,
        4.4 + cRad * Math.cos(cPhi) * 0.95,
        Math.max(-11, cRad * Math.sin(cPhi) * Math.sin(cAng) * 0.9)
      );

      group.position.copy(conePos);
      group.quaternion.copy(baseQuat);
      group.userData.photoIndex = i;
      this.treeGroup.add(group);

      this.photos.push({
        index: i,
        texture: tex,
        aspect,
        group,
        paper,
        conePos,
        chaosPos,
        baseQuat,
        speed: 1.6 + Math.random() * 1.4,
        swayPhase: Math.random() * Math.PI * 2
      });
    });
  }

  /* -------------------------------- 交互 -------------------------------- */
  bindUI() {
    const q = (sel) => document.querySelector(sel);
    q('#treeGestureBtn')?.addEventListener('click', () => this.toggleGesture());
    q('#treeScatterBtn')?.addEventListener('click', () => {
      this.closeFocus();
      this.setMode('chaos');
      this.toast('🖐️ 照片散成星空，编号还在原地等你');
    });
    q('#treeGatherBtn')?.addEventListener('click', () => {
      this.closeFocus();
      this.setMode('formed');
      this.toast('✊ 聚回圣诞树 · 照片编号不变');
    });
    q('#treeFocusBtn')?.addEventListener('click', () => this.handleOk());
    q('#treeOrbitBtn')?.addEventListener('click', (e) => {
      this.autoOrbit = !this.autoOrbit;
      this.controls.autoRotate = this.autoOrbit;
      e.currentTarget.classList.toggle('is-active', this.autoOrbit);
      e.currentTarget.textContent = this.autoOrbit ? '🎥 自动环绕中' : '🎥 自动环绕';
    });

    // 点击照片放大
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragStart = { x: e.clientX, y: e.clientY };
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.dragStart) return;
      const moved = Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y);
      this.dragStart = null;
      if (moved > 6) return;
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.photos.map((p) => p.paper), false);
      if (hits.length) {
        this.openFocus(hits[0].object.parent.userData.photoIndex);
      }
    });

    // 键盘快捷键
    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      if (e.key === 'o' || e.key === 'O') this.handleOk();
      if (e.key === 'f' || e.key === 'F') {
        this.closeFocus();
        this.setMode('formed');
      }
      if (e.key === 's' || e.key === 'S') this.setMode('chaos');
      if (e.key === 'Escape') this.closeFocus();
    });
  }

  async toggleGesture() {
    const btn = document.querySelector('#treeGestureBtn');
    if (this.tracker && this.tracker.running) {
      this.tracker.stop();
      this.tracker = null;
      this.camBox.hidden = true;
      this.setGestureStatus('手势：已关闭');
      if (btn) {
        btn.textContent = '✋ 开启手势控制';
        btn.classList.remove('is-active');
      }
      return;
    }

    this.camBox.hidden = false;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '✋ 正在启动…';
    }

    try {
      this.tracker = new GestureTracker({
        video: this.video,
        overlay: this.handCanvas,
        onGesture: (name) => this.handleGesture(name),
        onStatus: (text, kind) => {
          this.setGestureStatus('手势：' + text);
          if (kind === 'ready') {
            this.setHint('把手掌放进右边的小窗：👌 放大并翻页 · 🖐️ 星空 · ✊ 归位');
          }
          if (kind === 'error') {
            this.setHint('摄像头没连上也没关系，下面的按钮一样能玩。');
          }
        },
        onHand: (hand) => this.handleHand(hand)
      });
      await this.tracker.start();
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⏹ 关闭手势';
        btn.classList.add('is-active');
      }
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✋ 再试一次开启手势';
      }
      this.setGestureStatus('手势：不可用');
      this.setHint('没有摄像头或权限被拒绝时，用下面这四个按钮也能完成全部动作。');
      this.tracker = null;
      this.camBox.hidden = true;
    }
  }

  handleGesture(name) {
    if (name === 'ok') {
      this.setGestureStatus('手势：👌 放大 / 下一张');
      this.handleOk();
    } else if (name === 'palm') {
      this.setGestureStatus('手势：🖐️ 散成星空');
      if (this.focusIndex >= 0) this.closeFocus();
      if (this.mode !== 'chaos') {
        this.setMode('chaos');
        this.toast('🖐️ 照片散成星空，编号还在原地等你');
      }
    } else if (name === 'fist') {
      this.setGestureStatus('手势：✊ 聚回圣诞树');
      if (this.focusIndex >= 0) this.closeFocus();
      if (this.mode !== 'formed') {
        this.setMode('formed');
        this.toast('✊ 聚回圣诞树 · 照片编号不变');
      }
    }
  }

  handleHand(hand) {
    if (!hand || !hand.detected) {
      this.handSpin = 0;
      return;
    }
    this.handSpin = (0.5 - hand.x) * 0.5;
  }

  /** 👌：第一次放大最近的一张，再按一次换到下一张 */
  handleOk() {
    if (this.focusIndex >= 0) {
      const next = (this.focusIndex + 1) % Math.max(1, this.photos.length);
      this.setFocusTexture(next);
      this.toast(`第 ${next + 1} 张`);
      return;
    }
    const nearest = this.findNearestPhoto();
    if (nearest < 0) {
      this.toast('还没找到照片，我先去 assets/photos 里找找');
      return;
    }
    this.openFocus(nearest);
    this.toast(`放大了第 ${nearest + 1} 张`);
  }

  findNearestPhoto() {
    if (!this.photos.length) return -1;
    let best = -1;
    let bestScore = Infinity;
    const v = new THREE.Vector3();
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);

    this.photos.forEach((p, i) => {
      p.group.getWorldPosition(v);
      const toPhoto = v.clone().sub(this.camera.position);
      const depth = toPhoto.dot(dir);
      if (depth <= 0.5) return; // 在相机背后
      const proj = v.clone().project(this.camera);
      const offCenter = Math.hypot(proj.x, proj.y);
      const score = offCenter * 2 + depth * 0.02;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best >= 0 ? best : 0;
  }

  applyFocusAspect(aspect) {
    const ratio = Math.min(2.1, Math.max(0.45, aspect || 1.28));
    if (this.focusAspect === ratio) return;
    this.focusAspect = ratio;
    this.focusPlane.geometry.dispose();
    this.focusPlane.geometry = new THREE.PlaneGeometry(4.2, 4.2 * ratio);
    this.updateFocusFit();
  }

  updateFocusFit() {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (!w || !h) return;
    const visibleH = 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) * 8.2;
    const visibleW = visibleH * this.camera.aspect;
    const cardH = 4.2 * (this.focusAspect || 1.28);
    this.focusFit = Math.min(1, (visibleH * 0.8) / cardH, (visibleW * 0.86) / 4.2);
  }

  openFocus(index) {
    if (!this.photos.length) return;
    index = clamp(index, 0, this.photos.length - 1);
    this.focusIndex = index;
    this.applyFocusAspect(this.photos[index].aspect);
    const texture = this.photos[index].texture;
    this.focusMat.map = texture;
    this.focusMat.needsUpdate = true;
    this.focusGroup.visible = true;
    this.focusTarget = 1;
    this.controls.autoRotate = false;
    this.toast('👌 再按一次换下一张 · ✊ 收回树上');
  }

  setFocusTexture(index) {
    this.focusIndex = index;
    this.applyFocusAspect(this.photos[index].aspect);
    const texture = this.photos[index].texture;
    this.focusMat.map = texture;
    this.focusMat.needsUpdate = true;
    // 翻页的小动效
    this.focusGroup.scale.setScalar(0.86 * (this.focusFit || 1));
  }

  closeFocus() {
    this.focusTarget = 0;
    this.focusIndex = -1;
    this.controls.autoRotate = this.autoOrbit;
  }

  setMode(mode) {
    this.mode = mode;
    this.modeMixTarget = mode === 'chaos' ? 1 : 0;
    if (this.modeChip) {
      this.modeChip.dataset.mode = mode;
      const span = this.modeChip.querySelector('span');
      if (span) span.textContent = mode === 'chaos' ? '散成星空' : '聚合成树';
    }
  }

  toast(text) {
    if (!this.toastEl || !text) return;
    this.toastEl.textContent = text;
    this.toastEl.classList.add('is-show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.remove('is-show'), 2400);
  }

  setGestureStatus(text) {
    if (!this.gestureChip) return;
    this.gestureChip.hidden = false;
    this.gestureChip.querySelector('span').textContent = text;
  }

  setHint(text) {
    if (this.hintEl && text) this.hintEl.textContent = text;
  }

  /* -------------------------------- 渲染 -------------------------------- */
  resize() {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.fov = w < 720 ? 52 : 40;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.updateFocusFit();
    const dpr = this.renderer.getPixelRatio();
    if (this.needleUniforms) this.needleUniforms.uPixelRatio.value = dpr;
    if (this.lightUniforms) this.lightUniforms.uPixelRatio.value = dpr;
    if (this.snowUniforms) this.snowUniforms.uPixelRatio.value = dpr;
  }

  observeVisibility() {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          this.visible = entry.isIntersecting;
        });
      },
      { rootMargin: '200px' }
    );
    io.observe(this.stage);
    this.visibilityObserver = io;
  }

  animate() {
    this.raf = requestAnimationFrame(() => this.animate());
    if (!this.visible) return;

    const delta = Math.min(this.clock.getDelta(), 0.05);
    const time = this.clock.elapsedTime;

    this.modeMix = lerp(this.modeMix, this.modeMixTarget || 0, clamp(delta * 2.2, 0, 1));
    if (this.needleUniforms) {
      this.needleUniforms.uTime.value = time;
      this.needleUniforms.uMode.value = this.modeMix;
    }
    if (this.lightUniforms) {
      this.lightUniforms.uTime.value = time;
      this.lightUniforms.uMode.value = this.modeMix;
    }
    if (this.snowUniforms) this.snowUniforms.uTime.value = time;
    if (this.stars) this.stars.material.uniforms.uTime.value = time;

    // 树在手里轻轻转
    if (Math.abs(this.handSpin) > 0.001) {
      this.treeGroup.rotation.y += (this.handSpin - this.treeGroup.rotation.y) * clamp(delta * 1.8, 0, 1) * 0.08;
    }

    if (this.trunk) this.trunk.material.opacity = Math.max(0, 1 - this.modeMix * 1.25);
    if (this.treeMass) {
      this.treeMass.material.opacity = Math.max(0, 1 - this.modeMix * 1.15);
      this.treeMass.material.transparent = this.treeMass.material.opacity < 0.99;
    }
    this.updatePhotos(delta, time);
    this.updateOrnaments(delta, time);
    this.updateStar(time);
    this.updateFocus(delta);

    this.controls.update(delta);
    this.renderer.render(this.scene, this.camera);
  }

  updatePhotos(delta, time) {
    const mix = this.modeMix;
    const forming = this.mode === 'formed';
    const cameraPos = this.camera.position;
    const sway = new THREE.Quaternion();
    const euler = new THREE.Euler();

    this.photos.forEach((p, i) => {
      const target = p.conePos.clone().lerp(p.chaosPos, mix);
      const easing = 1 - Math.exp(-delta * p.speed);
      p.group.position.lerp(target, easing);

      if (forming && mix < 0.55) {
        // 朝外，轻轻摇摆
        euler.set(Math.sin(time * 0.8 + p.swayPhase) * 0.05, 0, Math.cos(time * 0.65 + p.swayPhase) * 0.06);
        sway.setFromEuler(euler);
        p.group.quaternion.slerp(p.baseQuat.clone().multiply(sway), clamp(delta * 3, 0, 1));
      } else {
        // 星空里朝向镜头
        const look = new THREE.Object3D();
        look.position.copy(p.group.position);
        look.lookAt(cameraPos);
        p.group.quaternion.slerp(look.quaternion, clamp(delta * 2.4, 0, 1));
      }

      // 放大时压暗其它照片
      const dim = this.focusIndex >= 0 && this.focusIndex !== i ? 0.32 : 1;
      const mat = p.paper.material;
      const current = mat.opacity;
      mat.opacity = lerp(current, dim, clamp(delta * 5, 0, 1));
      mat.transparent = mat.opacity < 0.99;
    });
  }

  updateOrnaments(delta, time) {
    const mix = this.modeMix;
    const dummy = new THREE.Object3D();
    const easing = clamp(delta * 2.4, 0, 1);

    this.ballData.forEach((b, i) => {
      dummy.position.copy(b.cone).lerp(b.chaos, mix);
      dummy.position.y += Math.sin(time * 1.1 + b.phase) * 0.05;
      const s = b.scale * (1 + Math.sin(time * 2 + b.phase) * 0.04);
      dummy.scale.setScalar(s);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      this.balls.setMatrixAt(i, dummy.matrix);
    });
    this.balls.instanceMatrix.needsUpdate = true;

    this.giftData.forEach((g, i) => {
      dummy.position.copy(g.cone).lerp(g.chaos, mix);
      dummy.rotation.set(g.rot.x + time * 0.2, g.rot.y + time * 0.3, g.rot.z);
      dummy.scale.setScalar(g.scale);
      dummy.updateMatrix();
      this.gifts.setMatrixAt(i, dummy.matrix);
    });
    this.gifts.instanceMatrix.needsUpdate = true;
  }

  updateStar(time) {
    if (!this.star) return;
    const y = TREE_H + 0.55 + Math.sin(time * 1.4) * 0.06 + this.modeMix * 0.7;
    this.star.position.y = y;
    this.star.rotation.y = time * 0.5;
    this.star.rotation.z = Math.sin(time * 0.8) * 0.06;
    this.starHalo.position.copy(this.star.position);
    const pulse = 2.5 + Math.sin(time * 1.9) * 0.3 + this.modeMix * 0.9;
    this.starHalo.scale.setScalar(pulse);
    this.starLight.position.copy(this.star.position);
    this.starLight.intensity = 26 + Math.sin(time * 2.2) * 5;
  }

  updateFocus(delta) {
    const target = this.focusTarget;
    const current = this.focusMat ? this.focusMat.opacity : 0;
    const next = lerp(current, target, clamp(delta * 6, 0, 1));
    if (this.focusMat) this.focusMat.opacity = next;
    if (this.focusHalo) this.focusHalo.material.opacity = next * 0.75;
    if (this.focusGroup) {
      this.focusGroup.visible = next > 0.02;
      if (this.focusGroup.visible) {
        // 贴着相机当公告板：位置跟相机、朝向直接抄相机四元数，避免每帧抖
        const camDir = TMP_DIR.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
        this.focusGroup.position.copy(this.camera.position).addScaledVector(camDir, 8.2);
        this.focusGroup.quaternion.copy(this.camera.quaternion);
        const s = lerp(this.focusGroup.scale.x, this.focusFit || 1, clamp(delta * 5, 0, 1));
        this.focusGroup.scale.setScalar(Math.max(0.5, s));
      }
    }
    if (next <= 0.02 && target === 0) this.focusIndex = this.focusIndex === -1 ? -1 : this.focusIndex;
  }
}

/* -------------------------------- 启动 -------------------------------- */
(function boot() {
  const stage = document.getElementById('treeStage');
  if (!stage) return;
  let tree = null;
  const start = () => {
    try {
      tree = new ChristmasTree(stage);
      window.__TREE__ = {
        scene: tree,
        ok: () => tree.handleOk(),
        scatter: () => tree.setMode('chaos'),
        gather: () => tree.setMode('formed'),
        gesture: (name) => tree.handleGesture(name),
        focus: (i) => tree.openFocus(i),
        close: () => tree.closeFocus(),
        photos: () => tree.photos.length,
        state: () => ({ mode: tree.mode, focusIndex: tree.focusIndex, photos: tree.photos.length })
      };
    } catch (err) {
      console.error('[tree] 初始化失败', err);
      const hint = stage.querySelector('#treeHint');
      if (hint) hint.textContent = '3D 场景没起来：' + (err && err.message ? err.message : '未知错误');
    }
  };

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            io.disconnect();
            start();
          }
        });
      },
      { rootMargin: '400px' }
    );
    io.observe(stage);
  } else {
    start();
  }
})();
