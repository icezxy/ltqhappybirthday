/* =========================================================================
   手势识别 · MediaPipe Hand Landmarker
   - 识别三种手势：👌 OK / 🖐️ 张开手掌 / ✊ 握拳
   - 摄像头与模型都按需加载，失败时只提示、不阻塞页面
   ========================================================================= */

const MP_VERSION = '0.10.3';
const MP_ESM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/vision_bundle.mjs`;
const MP_WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const MODEL_LOCAL = 'assets/models/hand_landmarker.task';
const MODEL_CDN =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const HOLD_FRAMES = 3; // 连续多少帧才确认手势
const COOLDOWN = 900; // 两次触发的最小间隔（毫秒）

const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17]
];

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/** 指尖离手腕是否明显比指根远 —— 判断手指是否伸直 */
function fingerExtended(lm, tip, pip, mcp) {
  const wrist = lm[0];
  const dTip = dist(lm[tip], wrist);
  const dPip = dist(lm[pip], wrist);
  const dMcp = dist(lm[mcp], wrist);
  return dTip > dPip * 1.06 && dTip > dMcp * 1.25;
}

/**
 * 把关键点分类成 ok / palm / fist / unknown
 * 说明：OK 手势 = 拇指尖贴住食指尖，其余三指伸展。
 */
export function classify(landmarks) {
  if (!landmarks || landmarks.length < 21) return { name: 'unknown', extended: 0 };
  const [thumbTip, indexTip] = [landmarks[4], landmarks[8]];
  const palmSize = Math.max(0.0001, dist(landmarks[0], landmarks[9]));
  const pinch = dist(thumbTip, indexTip) / palmSize;

  const extendedFlags = [
    fingerExtended(landmarks, 8, 6, 5),
    fingerExtended(landmarks, 12, 10, 9),
    fingerExtended(landmarks, 16, 14, 13),
    fingerExtended(landmarks, 20, 18, 17)
  ];
  const extended = extendedFlags.filter(Boolean).length;

  // 👌：拇指与食指捏合，中指/无名指/小指至少两指伸展
  if (pinch < 0.62 && extended >= 2) return { name: 'ok', extended, pinch };

  // 🖐️：四指全开
  if (extended >= 4) return { name: 'palm', extended, pinch };

  // ✊：四指全收（拇指位置不计）
  if (extended === 0) return { name: 'fist', extended, pinch };

  return { name: 'unknown', extended, pinch };
}

export class GestureTracker {
  constructor({ video, overlay, onGesture, onStatus, onHand } = {}) {
    this.video = video;
    this.overlay = overlay;
    this.onGesture = onGesture || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onHand = onHand || (() => {});

    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.raf = 0;
    this.lastVideoTime = -1;
    this.frames = { ok: 0, palm: 0, fist: 0 };
    this.armed = true; // 触发后必须先松开（换成别的手势）才能再次触发
    this.lastFireAt = 0;
    this.pending = 'unknown';
  }

  async start() {
    if (this.running) return true;
    this.onStatus('正在打开摄像头…', 'loading');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false
      });
    } catch (err) {
      this.onStatus('摄像头没打开（' + (err && err.name ? err.name : '错误') + '）', 'error');
      throw err;
    }

    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play().catch(() => {});

    this.onStatus('正在加载手势模型…', 'loading');

    const vision = await import(MP_ESM);
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_WASM);

    const build = (modelAssetPath) =>
      vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });

    try {
      this.landmarker = await build(MODEL_LOCAL);
    } catch (err) {
      this.landmarker = await build(MODEL_CDN);
    }

    this.running = true;
    this.onStatus('把手放进画面里吧', 'ready');
    this.loop();
    return true;
  }

  loop() {
    if (!this.running) return;
    this.raf = requestAnimationFrame(() => this.loop());
    const video = this.video;
    if (!video || video.readyState < 2 || !this.landmarker) return;

    const now = performance.now();
    if (video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(video, now);
    } catch (err) {
      return;
    }

    const hands = (result && result.landmarks) || [];
    this.draw(hands);

    if (!hands.length) {
      this.pending = 'unknown';
      this.frames.ok = this.frames.palm = this.frames.fist = 0;
      this.armed = true;
      this.onHand({ detected: false });
      return;
    }

    const lm = hands[0];
    const palmX = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
    const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
    this.onHand({ detected: true, x: palmX, y: palmY });

    const { name } = classify(lm);

    if (name === 'unknown') {
      this.frames.ok = this.frames.palm = this.frames.fist = 0;
      this.pending = 'unknown';
      this.armed = true;
      return;
    }

    this.frames[name] = (this.frames[name] || 0) + 1;
    ['ok', 'palm', 'fist'].forEach((k) => {
      if (k !== name) this.frames[k] = 0;
    });

    // 只有"松开过"才允许下一次触发，避免一个手势连发
    const last = this.pending;
    if (last && last !== name) this.armed = true;
    this.pending = name;

    if (!this.armed) return;
    if (this.frames[name] < HOLD_FRAMES) return;
    if (now - this.lastFireAt < COOLDOWN) return;

    this.lastFireAt = now;
    this.armed = false;
    this.frames[name] = 0;
    this.onGesture(name);
  }

  draw(hands) {
    const canvas = this.overlay;
    const video = this.video;
    if (!canvas || !video || !video.videoWidth) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (canvas.width !== video.videoWidth) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!hands.length) return;

    const w = canvas.width;
    const h = canvas.height;
    hands.forEach((lm) => {
      ctx.lineWidth = Math.max(2, w / 160);
      ctx.strokeStyle = 'rgba(228, 207, 159, 0.9)';
      CONNECTIONS.forEach(([a, b]) => {
        ctx.beginPath();
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
        ctx.stroke();
      });
      lm.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, Math.max(2, w / 150), 0, Math.PI * 2);
        ctx.fillStyle = '#cfe6c4';
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 40, 26, 0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
      });
    });
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.landmarker && this.landmarker.close) {
      try {
        this.landmarker.close();
      } catch (err) {
        /* ignore */
      }
    }
    this.landmarker = null;
  }
}
