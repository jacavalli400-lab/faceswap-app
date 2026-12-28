// FaceSwap Studio AI — 478-Point 3D Mesh Warping + Spatial Relighting + Multigrid Poisson Cloning

const MAX_WORK_DIM = 1024;
const MEDIAPIPE_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs';
const MEDIAPIPE_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm';
const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// MediaPipe AI engine singleton
const ai = {
  status: 'loading', // 'loading' | 'ready' | 'fallback'
  landmarker: null,
  triangles: null,   // Array<[i, j, k]> extracted from FACE_LANDMARKS_TESSELATION
  ovalLoop: null,    // Ordered vertex loop from FACE_LANDMARKS_FACE_OVAL
  ovalConnections: null,
  tessConnections: null,
  initPromise: null,
};

// App State
const state = {
  photos: { A: null, B: null },
  // Photo object: { canvas, w, h, faces: [landmarks478...], selectedFace: 0, landmarks3: {leftEye,rightEye,mouth}, mode: 'ai'|'manual', detectedBy, mirrored: null }
  direction: 'AtoB',     // 'AtoB' | 'BtoA' | 'both'
  activeTab: 'align',    // 'align' | 'result'
  editingPhoto: 'A',     // 'A' | 'B'
  doubleView: 'resB',    // 'resB' | 'resA' | 'collage'
  showMesh: true,
  compareOn: false,
  comparePos: 0.5,
  params: {
    blendMode: 'multiband', // 'multiband' | 'poisson' | 'classic'
    conform: 0.18,
    colorMatch: 0.86,
    lightMatch: 0.42,
    maskScale: 0.92,
    feather: 0.44,
    sharpness: 0.25,
    opacity: 1.0,
    brightness: 0,
    flip: false,
  },
  results: { AtoB: null, BtoA: null },
  drag: {
    active: false,
    target: null,
    pointerId: null,
    startNorm: null,
    origLandmarks: null,
  },
};

const el = {
  aiBadge: document.getElementById('aiBadge'),
  inputA: document.getElementById('inputA'),
  inputB: document.getElementById('inputB'),
  inputAnyA: document.getElementById('inputAnyA'),
  inputAnyB: document.getElementById('inputAnyB'),
  previewBoxA: document.getElementById('previewBoxA'),
  previewBoxB: document.getElementById('previewBoxB'),
  thumbA: document.getElementById('thumbA'),
  thumbB: document.getElementById('thumbB'),
  emptyA: document.getElementById('emptyA'),
  emptyB: document.getElementById('emptyB'),
  badgeRoleA: document.getElementById('badgeRoleA'),
  badgeRoleB: document.getElementById('badgeRoleB'),
  changeHintA: document.getElementById('changeHintA'),
  changeHintB: document.getElementById('changeHintB'),
  btnTheme: document.getElementById('btnTheme'),
  btnDemo: document.getElementById('btnDemo'),
  btnDemoEmpty: document.getElementById('btnDemoEmpty'),
  btnReset: document.getElementById('btnReset'),
  emptyState: document.getElementById('emptyState'),
  workspace: document.getElementById('workspace'),
  tabAlign: document.getElementById('tabAlign'),
  tabResult: document.getElementById('tabResult'),
  btnSwapNow: document.getElementById('btnSwapNow'),
  btnGoSwap: document.getElementById('btnGoSwap'),
  panelAlign: document.getElementById('panelAlign'),
  panelResult: document.getElementById('panelResult'),
  editSelectA: document.getElementById('editSelectA'),
  editSelectB: document.getElementById('editSelectB'),
  btnToggleMesh: document.getElementById('btnToggleMesh'),
  btnAutoDetect: document.getElementById('btnAutoDetect'),
  facePickerBar: document.getElementById('facePickerBar'),
  facePickerBtns: document.getElementById('facePickerBtns'),
  alignCanvas: document.getElementById('alignCanvas'),
  loupeCanvas: document.getElementById('loupeCanvas'),
  alignPlaceholder: document.getElementById('alignPlaceholder'),
  detectingOverlay: document.getElementById('detectingOverlay'),
  alignHint: document.getElementById('alignHint'),
  detectStatus: document.getElementById('detectStatus'),
  doubleViewBar: document.getElementById('doubleViewBar'),
  resultLabel: document.getElementById('resultLabel'),
  resultCanvas: document.getElementById('resultCanvas'),
  resultInner: document.getElementById('resultInner'),
  compareOverlay: document.getElementById('compareOverlay'),
  compareLine: document.getElementById('compareLine'),
  btnToggleCompare: document.getElementById('btnToggleCompare'),
  processingBadge: document.getElementById('processingBadge'),
  btnDownload: document.getElementById('btnDownload'),
  btnShare: document.getElementById('btnShare'),
  btnSaveModal: document.getElementById('btnSaveModal'),
  saveModal: document.getElementById('saveModal'),
  saveModalImg: document.getElementById('saveModalImg'),
  btnCloseModal: document.getElementById('btnCloseModal'),
  cameraModal: document.getElementById('cameraModal'),
  camModalTitle: document.getElementById('camModalTitle'),
  camVideo: document.getElementById('camVideo'),
  btnFlipCam: document.getElementById('btnFlipCam'),
  btnCloseCam: document.getElementById('btnCloseCam'),
  btnSnapCam: document.getElementById('btnSnapCam'),
  chkFlip: document.getElementById('chkFlip'),
  rngConform: document.getElementById('rngConform'),
  rngColor: document.getElementById('rngColor'),
  rngLight: document.getElementById('rngLight'),
  rngScale: document.getElementById('rngScale'),
  rngFeather: document.getElementById('rngFeather'),
  rngSharp: document.getElementById('rngSharp'),
  rngOpacity: document.getElementById('rngOpacity'),
  rngBright: document.getElementById('rngBright'),
  valConform: document.getElementById('valConform'),
  valColor: document.getElementById('valColor'),
  valLight: document.getElementById('valLight'),
  valScale: document.getElementById('valScale'),
  valFeather: document.getElementById('valFeather'),
  valSharp: document.getElementById('valSharp'),
  valOpacity: document.getElementById('valOpacity'),
  valBright: document.getElementById('valBright'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2800);
}

function getCssVar(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function updateAiBadge(status, text) {
  ai.status = status;
  el.aiBadge.textContent = text;
  el.aiBadge.className = 'ai-badge' + (status === 'ready' ? '' : ` ${status}`);
}

// Theme toggle
el.btnTheme.addEventListener('click', () => {
  const root = document.documentElement;
  const isDark = root.dataset.theme === 'dark' ||
    (!root.dataset.theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = isDark ? 'light' : 'dark';
  if (state.activeTab === 'align') drawAlignCanvas();
  else renderResultView();
});

// ------------------------------------------------------------------
// 1. MEDIAPIPE 478-POINT FACE LANDMARKER INITIALIZATION
// ------------------------------------------------------------------
function extractTrianglesFromConnections(connections, maxVertex = 468) {
  const adj = Array.from({ length: maxVertex }, () => new Set());
  for (const c of connections) {
    const u = c.start, v = c.end;
    if (u < maxVertex && v < maxVertex && u !== v) {
      adj[u].add(v);
      adj[v].add(u);
    }
  }
  const tris = [];
  for (let u = 0; u < maxVertex; u++) {
    for (const v of adj[u]) {
      if (v <= u) continue;
      for (const w of adj[v]) {
        if (w <= v) continue;
        if (adj[u].has(w)) {
          tris.push([u, v, w]);
        }
      }
    }
  }
  return tris;
}

function extractOrderedOvalLoop(connections) {
  const adj = new Map();
  for (const c of connections) {
    if (!adj.has(c.start)) adj.set(c.start, []);
    if (!adj.has(c.end)) adj.set(c.end, []);
    adj.get(c.start).push(c.end);
    adj.get(c.end).push(c.start);
  }
  const start = adj.has(10) ? 10 : connections[0].start;
  const loop = [start];
  const visited = new Set([start]);
  let curr = start;
  while (true) {
    const neighbors = adj.get(curr) || [];
    const next = neighbors.find((n) => !visited.has(n));
    if (next === undefined) break;
    loop.push(next);
    visited.add(next);
    curr = next;
  }
  return loop;
}

function initFaceLandmarker() {
  if (ai.initPromise) return ai.initPromise;
  updateAiBadge('loading', 'Cargando IA...');

  ai.initPromise = (async () => {
    try {
      const visionModule = await import(MEDIAPIPE_BUNDLE_URL);
      const { FilesetResolver, FaceLandmarker } = visionModule;
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);

      let landmarker = null;
      try {
        landmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numFaces: 6,
          minFaceDetectionConfidence: 0.3,
          minFacePresenceConfidence: 0.3,
        });
      } catch (_) {
        landmarker = await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 6,
          minFaceDetectionConfidence: 0.3,
          minFacePresenceConfidence: 0.3,
        });
      }

      ai.landmarker = landmarker;
      ai.ovalConnections = FaceLandmarker.FACE_LANDMARKS_FACE_OVAL;
      ai.tessConnections = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
      ai.triangles = extractTrianglesFromConnections(ai.tessConnections, 468);
      ai.ovalLoop = extractOrderedOvalLoop(ai.ovalConnections);

      updateAiBadge('ready', 'IA 478 pts');
      return true;
    } catch (err) {
      console.warn('MediaPipe fallback mode:', err);
      updateAiBadge('fallback', 'Modo local');
      return false;
    }
  })();

  return ai.initPromise;
}

// Start warming up MediaPipe immediately on page open
initFaceLandmarker();

// ------------------------------------------------------------------
// 2. IMAGE LOADING & DETECTION (MediaPipe 478 pts + Offline Fallback)
// ------------------------------------------------------------------
function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load error'));
    img.src = src;
  });
}

function imageToWorkCanvas(img) {
  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_WORK_DIM / Math.max(nw, nh));
  const w = Math.max(64, Math.round(nw * scale));
  const h = Math.max(64, Math.round(nh * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return { canvas: c, w, h };
}

function clampPt(p) {
  return {
    x: Math.max(0.02, Math.min(0.98, p.x)),
    y: Math.max(0.02, Math.min(0.98, p.y)),
  };
}

function defaultLandmarks3() {
  return {
    leftEye:  { x: 0.42, y: 0.37 },
    rightEye: { x: 0.58, y: 0.37 },
    mouth:    { x: 0.50, y: 0.53 },
  };
}

function landmarks478To3(pts) {
  // MediaPipe canonical indices: viewer-left eye center ~ 33/133 (or iris 468), viewer-right eye ~ 362/263 (or iris 473), mouth ~ 13/14
  const lEye = pts[468] || { x: (pts[33].x + pts[133].x) * 0.5, y: (pts[33].y + pts[133].y) * 0.5 };
  const rEye = pts[473] || { x: (pts[362].x + pts[263].x) * 0.5, y: (pts[362].y + pts[263].y) * 0.5 };
  const mouth = { x: (pts[13].x + pts[14].x) * 0.5, y: (pts[13].y + pts[14].y) * 0.5 };
  return {
    leftEye: clampPt(lEye),
    rightEye: clampPt(rEye),
    mouth: clampPt(mouth),
  };
}

function faceArea(pts) {
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (let i = 0; i < Math.min(468, pts.length); i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return (maxX - minX) * (maxY - minY);
}

async function detectFacesOnCanvas(workCanvas) {
  await initFaceLandmarker();
  if (ai.landmarker) {
    try {
      const res = ai.landmarker.detect(workCanvas);
      if (res && res.faceLandmarks && res.faceLandmarks.length > 0) {
        // Sort largest face first
        const faces = res.faceLandmarks
          .map((lms) => lms.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 })))
          .sort((a, b) => faceArea(b) - faceArea(a));
        return {
          mode: 'ai',
          faces,
          selectedFace: 0,
          landmarks3: landmarks478To3(faces[0]),
          detectedBy: `IA 478 pts${faces.length > 1 ? ` (${faces.length} caras)` : ''}`,
        };
      }
    } catch (err) {
      console.warn('MediaPipe detect error:', err);
    }
  }

  // Pure-JS fallback if offline or non-human face
  const fallback = detectFacePureJS(workCanvas);
  return {
    mode: 'manual',
    faces: [],
    selectedFace: 0,
    landmarks3: fallback.landmarks,
    detectedBy: fallback.detectedBy,
  };
}

function getMirroredSource(srcPhoto) {
  if (srcPhoto.mirrored) return srcPhoto.mirrored;
  const mc = document.createElement('canvas');
  mc.width = srcPhoto.w;
  mc.height = srcPhoto.h;
  const mctx = mc.getContext('2d', { willReadFrequently: true });
  mctx.translate(srcPhoto.w, 0);
  mctx.scale(-1, 1);
  mctx.drawImage(srcPhoto.canvas, 0, 0);

  let mFace = null;
  if (ai.landmarker && srcPhoto.mode === 'ai') {
    try {
      const res = ai.landmarker.detect(mc);
      if (res && res.faceLandmarks && res.faceLandmarks.length > 0) {
        // Pick face closest to mirrored x of selected face
        const origL = srcPhoto.faces[srcPhoto.selectedFace];
        const origCx = 1 - origL[1].x;
        const origCy = origL[1].y;
        let best = res.faceLandmarks[0];
        let bestD = Infinity;
        for (const f of res.faceLandmarks) {
          const d = Math.hypot(f[1].x - origCx, f[1].y - origCy);
          if (d < bestD) { bestD = d; best = f; }
        }
        mFace = best.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 }));
      }
    } catch (_) {}
  }

  const m3 = {
    leftEye:  { x: 1 - srcPhoto.landmarks3.rightEye.x, y: srcPhoto.landmarks3.rightEye.y },
    rightEye: { x: 1 - srcPhoto.landmarks3.leftEye.x,  y: srcPhoto.landmarks3.leftEye.y },
    mouth:    { x: 1 - srcPhoto.landmarks3.mouth.x,    y: srcPhoto.landmarks3.mouth.y },
  };

  srcPhoto.mirrored = {
    canvas: mc,
    w: srcPhoto.w,
    h: srcPhoto.h,
    mode: mFace ? 'ai' : 'manual',
    faces: mFace ? [mFace] : [],
    selectedFace: 0,
    landmarks3: m3,
  };
  return srcPhoto.mirrored;
}

// Offline Pure-JS fallback detector
function detectFacePureJS(srcCanvas) {
  const maxDim = 150;
  const scale = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
  const w = Math.max(32, Math.round(srcCanvas.width * scale));
  const h = Math.max(32, Math.round(srcCanvas.height * scale));

  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(srcCanvas, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const gray = new Float32Array(w * h);
  const skin = new Float32Array(w * h);
  const edge = new Float32Array(w * h);

  let bgR = 0, bgG = 0, bgB = 0;
  const samplePts = [[2, 2], [w - 3, 2], [2, Math.floor(h * 0.15)], [w - 3, Math.floor(h * 0.15)]];
  for (const [sx, sy] of samplePts) {
    const idx = (sy * w + sx) * 4;
    bgR += data[idx]; bgG += data[idx + 1]; bgB += data[idx + 2];
  }
  bgR /= 4; bgG /= 4; bgB /= 4;

  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    gray[i] = y;
    const dCb = (cb - 103) / 22, dCr = (cr - 152) / 21;
    let s = Math.exp(-0.5 * (dCb * dCb + dCr * dCr));
    if (y < 28 || y > 246 || r < g - 12) s *= 0.25;
    const bgDist = Math.hypot(r - bgR, g - bgG, b - bgB);
    if (bgDist < 26) s *= (bgDist / 26) * 0.25;
    skin[i] = s;
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edge[i] = Math.min(1, Math.hypot(gray[i + 1] - gray[i - 1], gray[i + w] - gray[i - w]) / 65);
    }
  }
  const intSkin = buildIntegral(skin, w, h);
  const intEdge = buildIntegral(edge, w, h);
  const intDark = buildIntegral(gray, w, h);

  const minDim = Math.min(w, h);
  let bestScore = -1, bestBox = null;
  for (let fScale = 0.22; fScale <= 0.72; fScale += 0.05) {
    const fw = Math.round(minDim * fScale), fh = Math.round(fw * 1.24);
    if (fw < 16 || fh >= h - 2 || fw >= w - 2) continue;
    const step = Math.max(2, Math.round(fw * 0.08));
    for (let y = 2; y <= h - fh - 2; y += step) {
      for (let x = 2; x <= w - fw - 2; x += step) {
        const skinMean = rectSum(intSkin, w, x, y, fw, fh) / (fw * fh);
        if (skinMean < 0.22) continue;
        const ew = Math.max(1, Math.round(fw * 0.76)), eh = Math.max(1, Math.round(fh * 0.62));
        const edgeMean = rectSum(intEdge, w, x + Math.round(fw * 0.12), y + Math.round(fh * 0.22), ew, eh) / (ew * eh);
        if (edgeMean < 0.08) continue;
        const cx = (x + fw / 2) / w, cy = (y + fh / 2) / h;
        const centerPrior = Math.exp(-2.0 * ((cx - 0.5) ** 2 + (cy - 0.44) ** 2));
        const score = skinMean * (0.45 + 0.55 * Math.min(1, edgeMean * 2.4)) * (0.72 + 0.28 * centerPrior) * Math.pow(fScale, 0.35);
        if (score > bestScore) { bestScore = score; bestBox = { x, y, fw, fh }; }
      }
    }
  }
  if (!bestBox) return { landmarks: defaultLandmarks3(), detectedBy: 'Manual (3 pts)' };

  const { x: bx, y: by, fw, fh } = bestBox;
  const rad = Math.max(1, Math.round(fw * 0.045));
  function findDark(rx0, rx1, ry0, ry1, preferY) {
    const x0 = Math.max(rad, Math.round(bx + fw * rx0));
    const x1 = Math.min(w - 1 - rad, Math.round(bx + fw * rx1));
    const y0 = Math.max(rad, Math.round(by + fh * ry0));
    const y1 = Math.min(h - 1 - rad, Math.round(by + fh * ry1));
    let best = { score: -1e9, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const patch = rectSum(intDark, w, px - rad, py - rad, rad * 2 + 1, rad * 2 + 1) / ((rad * 2 + 1) ** 2);
        const sc = (255 - patch) + edge[py * w + px] * 55 - Math.abs((py - by) / fh - preferY) * 35;
        if (sc > best.score) best = { score: sc, x: px, y: py };
      }
    }
    return { x: best.x / w, y: best.y / h };
  }
  const lEye = findDark(0.18, 0.44, 0.30, 0.50, 0.41);
  const rEye = findDark(0.56, 0.82, 0.30, 0.50, 0.41);
  const eyeDist = Math.hypot(rEye.x - lEye.x, rEye.y - lEye.y);
  const eyeMidX = (lEye.x + rEye.x) / 2, eyeMidY = (lEye.y + rEye.y) / 2;
  const mouth = { x: eyeMidX, y: eyeMidY + eyeDist * (srcCanvas.width / srcCanvas.height) * 1.05 };
  return {
    landmarks: { leftEye: clampPt(lEye), rightEye: clampPt(rEye), mouth: clampPt(mouth) },
    detectedBy: 'Local (3 pts)',
  };
}

function buildIntegral(arr, w, h) {
  const iw = w + 1;
  const out = new Float64Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      rowSum += arr[y * w + x];
      out[(y + 1) * iw + (x + 1)] = out[y * iw + (x + 1)] + rowSum;
    }
  }
  return out;
}

function rectSum(intImg, w, x, y, rw, rh) {
  const iw = w + 1;
  const x1 = Math.max(0, x), y1 = Math.max(0, y);
  const x2 = Math.min(w, x + rw), y2 = Math.min(intImg.length / iw - 1, y + rh);
  if (x2 <= x1 || y2 <= y1) return 0;
  return intImg[y2 * iw + x2] - intImg[y1 * iw + x2] - intImg[y2 * iw + x1] + intImg[y1 * iw + x1];
}

// ------------------------------------------------------------------
// 3. COLOR SPACE, BLUR, DISTANCE TRANSFORM & MULTIGRID POISSON SOLVER
// ------------------------------------------------------------------
function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function rgbToLab(r255, g255, b255, out, idx) {
  let r = r255 / 255, g = g255 / 255, b = b255 / 255;
  r = r <= 0.04045 ? r / 12.92 : Math.pow((r + 0.055) / 1.055, 2.4);
  g = g <= 0.04045 ? g / 12.92 : Math.pow((g + 0.055) / 1.055, 2.4);
  b = b <= 0.04045 ? b / 12.92 : Math.pow((b + 0.055) / 1.055, 2.4);

  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;

  const fx = x > 0.008856 ? Math.cbrt(x) : (7.787 * x + 16 / 116);
  const fy = y > 0.008856 ? Math.cbrt(y) : (7.787 * y + 16 / 116);
  const fz = z > 0.008856 ? Math.cbrt(z) : (7.787 * z + 16 / 116);

  out[idx]     = 116 * fy - 16;
  out[idx + 1] = 500 * (fx - fy);
  out[idx + 2] = 200 * (fy - fz);
}

function labToRgb(L, a, b, out, idx) {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const xr = fx > 0.206893 ? fx * fx * fx : (fx - 16 / 116) / 7.787;
  const yr = fy > 0.206893 ? fy * fy * fy : (fy - 16 / 116) / 7.787;
  const zr = fz > 0.206893 ? fz * fz * fz : (fz - 16 / 116) / 7.787;

  const X = 0.95047 * xr, Y = yr, Z = 1.08883 * zr;
  let r  =  3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  let g  = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z;
  let bl =  0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;

  r  = r  <= 0.0031308 ? 12.92 * r  : 1.055 * Math.pow(Math.max(0, r),  1 / 2.4) - 0.055;
  g  = g  <= 0.0031308 ? 12.92 * g  : 1.055 * Math.pow(Math.max(0, g),  1 / 2.4) - 0.055;
  bl = bl <= 0.0031308 ? 12.92 * bl : 1.055 * Math.pow(Math.max(0, bl), 1 / 2.4) - 0.055;

  out[idx]     = Math.max(0, Math.min(255, r * 255));
  out[idx + 1] = Math.max(0, Math.min(255, g * 255));
  out[idx + 2] = Math.max(0, Math.min(255, bl * 255));
}

function boxBlurSingle(src, dst, w, h, radius) {
  const r = Math.min(radius, Math.floor(Math.min(w, h) / 2) - 1);
  if (r < 1) { dst.set(src); return; }
  const tmp = new Float32Array(w * h);
  const div = 1 / (r * 2 + 1);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (r + 1);
    for (let i = 1; i <= r; i++) sum += src[row + Math.min(w - 1, i)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * div;
      sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = tmp[x] * (r + 1);
    for (let i = 1; i <= r; i++) sum += tmp[Math.min(h - 1, i) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum * div;
      sum += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
}

function gaussianBlurChannel(src, w, h, radius) {
  const a = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  boxBlurSingle(src, a, w, h, radius);
  boxBlurSingle(a, b, w, h, radius);
  return b;
}

// Normalized convolution blur: blurs signal strictly inside mask without background bleed
function normalizedBlurInsideMask(signal, mask, w, h, radius) {
  const n = w * h;
  const weighted = new Float32Array(n);
  for (let i = 0; i < n; i++) weighted[i] = signal[i] * mask[i];
  const num = gaussianBlurChannel(weighted, w, h, radius);
  const den = gaussianBlurChannel(mask, w, h, radius);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = den[i] > 1e-4 ? (num[i] / den[i]) : signal[i];
  }
  return out;
}

// 2-Pass Chamfer Distance Transform (strictly inside binary mask -> pixel distance to nearest boundary)
function computeInwardDistanceTransform(binaryMask, w, h) {
  const INF = 1e6;
  const dist = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    dist[i] = binaryMask[i] > 0.5 ? INF : 0;
  }
  // Borders are outside
  for (let x = 0; x < w; x++) { dist[x] = 0; dist[(h - 1) * w + x] = 0; }
  for (let y = 0; y < h; y++) { dist[y * w] = 0; dist[y * w + (w - 1)] = 0; }

  // Forward pass
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      const d1 = dist[i - 1] + 1;
      const d2 = dist[i - w] + 1;
      const d3 = dist[i - w - 1] + 1.414;
      const d4 = dist[i - w + 1] + 1.414;
      if (d1 < d) d = d1;
      if (d2 < d) d = d2;
      if (d3 < d) d = d3;
      if (d4 < d) d = d4;
      dist[i] = d;
    }
  }
  // Backward pass
  for (let y = h - 2; y >= 1; y--) {
    const row = y * w;
    for (let x = w - 2; x >= 1; x--) {
      const i = row + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      const d1 = dist[i + 1] + 1;
      const d2 = dist[i + w] + 1;
      const d3 = dist[i + w + 1] + 1.414;
      const d4 = dist[i + w - 1] + 1.414;
      if (d1 < d) d = d1;
      if (d2 < d) d = d2;
      if (d3 < d) d = d3;
      if (d4 < d) d = d4;
      dist[i] = d;
    }
  }
  return dist;
}

// Coarse-to-Fine Multigrid Red-Black SOR Solver for Delta-Poisson:
//   nabla^2(w) = rhs inside omega (where mask > 0.05), w = 0 outside omega
// Final seamless image is out = dst + w
function solveDeltaPoissonMultigrid(src, dst, softMask, w, h) {
  const n = w * h;
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = src[i] - dst[i];

  // Build edge-weighted gradient divergence RHS = div(w_edge * grad(src - dst))
  // Edge weights decay smoothly to 0 before reaching the outer mask boundary for C1-seamless, halo-free fusion
  const rhs0 = new Float32Array(n);
  const om0 = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const m = softMask[i];
      if (m > 0.04) {
        om0[i] = 1;
        const wL = smoothstep(0.04, 0.40, 0.5 * (m + softMask[i - 1]));
        const wR = smoothstep(0.04, 0.40, 0.5 * (m + softMask[i + 1]));
        const wU = smoothstep(0.04, 0.40, 0.5 * (m + softMask[i - w]));
        const wD = smoothstep(0.04, 0.40, 0.5 * (m + softMask[i + w]));
        rhs0[i] =
          wL * (d[i - 1] - d[i]) +
          wR * (d[i + 1] - d[i]) +
          wU * (d[i - w] - d[i]) +
          wD * (d[i + w] - d[i]);
      }
    }
  }

  // Build coarse-to-fine pyramid (up to 4 levels)
  const levels = [{ w, h, rhs: rhs0, om: om0 }];
  while (levels.length < 4) {
    const prev = levels[levels.length - 1];
    const cw = Math.floor(prev.w / 2);
    const ch = Math.floor(prev.h / 2);
    if (cw < 24 || ch < 24) break;

    const crhs = new Float32Array(cw * ch);
    const com = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) {
      const sy = y * 2;
      for (let x = 0; x < cw; x++) {
        const sx = x * 2;
        const i00 = sy * prev.w + sx;
        const i10 = i00 + 1;
        const i01 = i00 + prev.w;
        const i11 = i01 + 1;
        const cnt = prev.om[i00] + prev.om[i10] + prev.om[i01] + prev.om[i11];
        const ci = y * cw + x;
        if (cnt >= 2) {
          com[ci] = 1;
          // Average RHS and multiply by 4 because grid spacing h doubled (nabla^2 scales by 1/h^2)
          crhs[ci] = (prev.rhs[i00] + prev.rhs[i10] + prev.rhs[i01] + prev.rhs[i11]);
        }
      }
    }
    levels.push({ w: cw, h: ch, rhs: crhs, om: com });
  }

  // Solve coarsest -> finest
  let sol = null;
  for (let lvl = levels.length - 1; lvl >= 0; lvl--) {
    const { w: lw, h: lh, rhs, om } = levels[lvl];
    const nextSol = new Float32Array(lw * lh);

    if (sol) {
      // Bilinearly upsample previous coarse solution as initial guess
      const pw = levels[lvl + 1].w;
      const ph = levels[lvl + 1].h;
      for (let y = 1; y < lh - 1; y++) {
        const py = Math.min(ph - 1.001, y * 0.5);
        const y0 = py | 0, fy = py - y0;
        const y1 = Math.min(ph - 1, y0 + 1);
        for (let x = 1; x < lw - 1; x++) {
          const ci = y * lw + x;
          if (!om[ci]) continue;
          const px = Math.min(pw - 1.001, x * 0.5);
          const x0 = px | 0, fx = px - x0;
          const x1 = Math.min(pw - 1, x0 + 1);
          const v00 = sol[y0 * pw + x0], v10 = sol[y0 * pw + x1];
          const v01 = sol[y1 * pw + x0], v11 = sol[y1 * pw + x1];
          nextSol[ci] = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
        }
      }
    }

    const iters = lvl === levels.length - 1 ? 56 : (lvl === 0 ? 18 : 24);
    const omega = 1.62;
    // Gentle screening at fine level anchors eye/teeth color while keeping boundaries C1-seamless
    const screen = lvl === 0 ? 0.0022 : 0;
    const invDenom = 1 / (4 + screen);
    for (let it = 0; it < iters; it++) {
      // Red-Black Gauss-Seidel SOR sweeps
      for (let parity = 0; parity < 2; parity++) {
        for (let y = 1; y < lh - 1; y++) {
          const row = y * lw;
          let x = 1 + ((y + parity) & 1);
          for (; x < lw - 1; x += 2) {
            const i = row + x;
            if (!om[i]) continue;
            const anchor = screen > 0 ? (screen * softMask[i] * d[i]) : 0;
            const target = invDenom * (nextSol[i - 1] + nextSol[i + 1] + nextSol[i - lw] + nextSol[i + lw] - rhs[i] + anchor);
            nextSol[i] += omega * (target - nextSol[i]);
          }
        }
      }
    }
    sol = nextSol;
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = dst[i] + sol[i];
  }
  return out;
}

function multibandBlendChannel(src, dst, m0, m1, m2, m3, w, h, r1, r2, r3) {
  const n = w * h;
  const sG1 = gaussianBlurChannel(src, w, h, r1);
  const sG2 = gaussianBlurChannel(sG1, w, h, r2);
  const sG3 = gaussianBlurChannel(sG2, w, h, r3);

  const dG1 = gaussianBlurChannel(dst, w, h, r1);
  const dG2 = gaussianBlurChannel(dG1, w, h, r2);
  const dG3 = gaussianBlurChannel(dG2, w, h, r3);

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sL0 = src[i] - sG1[i], dL0 = dst[i] - dG1[i];
    const sL1 = sG1[i] - sG2[i], dL1 = dG1[i] - dG2[i];
    const sL2 = sG2[i] - sG3[i], dL2 = dG2[i] - dG3[i];
    out[i] =
      (dL0 + (sL0 - dL0) * m0[i]) +
      (dL1 + (sL1 - dL1) * m1[i]) +
      (dL2 + (sL2 - dL2) * m2[i]) +
      (dG3[i] + (sG3[i] - dG3[i]) * m3[i]);
  }
  return out;
}

// ------------------------------------------------------------------
// 4. PROCRUSTES IDENTITY-PRESERVING + WATERTIGHT BOWYER-WATSON DELAUNAY WARPER
// ------------------------------------------------------------------

// Curated canonical MediaPipe landmarks: preserves exact facial features cleanly with zero folded triangles
const FEATURE_CORE_INDICES = [
  // Left & right eye corners + top/bottom lids (clean 4 anchors per eye)
  33, 159, 133, 145,
  362, 386, 263, 374,
  // Left & right eyebrows
  70, 105, 107, 46, 52, 55,
  300, 334, 336, 276, 282, 285,
  // Nose bridge, tip & wings
  168, 6, 4, 1, 2, 98, 327,
  // Outer lips (clean 8-point loop, avoids stretching inner teeth)
  61, 37, 0, 267, 291, 314, 17, 84,
];

// Intermediate cheek/forehead/chin ring (smoothly bridges rigid inner features to target jawline)
const MID_RING_INDICES = [151, 9, 50, 280, 123, 352, 205, 425, 199];

// Stable anchor subset for optimal 2D Procrustes similarity (scale + rotation + translation)
const PROCRUSTES_ANCHORS = [
  [33, 2.2], [133, 2.2], [362, 2.2], [263, 2.2],
  [159, 1.5], [145, 1.5], [386, 1.5], [374, 1.5],
  [168, 2.0], [6, 1.8], [1, 1.8], [2, 1.4],
  [105, 1.0], [334, 1.0], [61, 1.2], [291, 1.2], [0, 1.0], [17, 1.0],
];

function solveProcrustesSimilarity(srcPtsNorm, srcW, srcH, dstPtsNorm, dstW, dstH, rx0, ry0) {
  let wSum = 0, sxM = 0, syM = 0, dxM = 0, dyM = 0;
  for (const [idx, w] of PROCRUSTES_ANCHORS) {
    sxM += srcPtsNorm[idx].x * srcW * w;
    syM += srcPtsNorm[idx].y * srcH * w;
    dxM += (dstPtsNorm[idx].x * dstW - rx0) * w;
    dyM += (dstPtsNorm[idx].y * dstH - ry0) * w;
    wSum += w;
  }
  sxM /= wSum; syM /= wSum; dxM /= wSum; dyM /= wSum;

  let denom = 0, numA = 0, numB = 0;
  for (const [idx, w] of PROCRUSTES_ANCHORS) {
    const sx = srcPtsNorm[idx].x * srcW - sxM;
    const sy = srcPtsNorm[idx].y * srcH - syM;
    const dx = (dstPtsNorm[idx].x * dstW - rx0) - dxM;
    const dy = (dstPtsNorm[idx].y * dstH - ry0) - dyM;
    denom += w * (sx * sx + sy * sy);
    numA += w * (sx * dx + sy * dy);
    numB += w * (sx * dy - sy * dx);
  }
  const a = numA / Math.max(1e-6, denom);
  const b = numB / Math.max(1e-6, denom);
  const tx = dxM - (a * sxM - b * syM);
  const ty = dyM - (b * sxM + a * syM);
  const det = Math.max(1e-6, a * a + b * b);

  return {
    forward(sx, sy) {
      return { x: a * sx - b * sy + tx, y: b * sx + a * sy + ty };
    },
    inverse(dx, dy) {
      const ux = dx - tx, uy = dy - ty;
      return { x: (a * ux + b * uy) / det, y: (-b * ux + a * uy) / det };
    },
  };
}

// Exact Bowyer-Watson 2D Delaunay Triangulation (watertight, zero holes over eyes/mouth)
function delaunay2D(pts) {
  const n = pts.length;
  if (n < 3) return [];

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (pts[i].x < minX) minX = pts[i].x;
    if (pts[i].y < minY) minY = pts[i].y;
    if (pts[i].x > maxX) maxX = pts[i].x;
    if (pts[i].y > maxY) maxY = pts[i].y;
  }
  const span = Math.max(maxX - minX, maxY - minY, 10) * 10;
  const midX = (minX + maxX) * 0.5;
  const midY = (minY + maxY) * 0.5;

  const allPts = pts.concat([
    { x: midX - span, y: midY - span },
    { x: midX,        y: midY + span * 2 },
    { x: midX + span, y: midY - span },
  ]);

  function makeTri(i0, i1, i2) {
    const p0 = allPts[i0], p1 = allPts[i1], p2 = allPts[i2];
    const ax = p0.x, ay = p0.y, bx = p1.x, by = p1.y, cx = p2.x, cy = p2.y;
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-8) return null;
    const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
    const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    const r2 = (ax - ux) * (ax - ux) + (ay - uy) * (ay - uy);
    return { a: i0, b: i1, c: i2, ux, uy, r2 };
  }

  let tris = [makeTri(n, n + 1, n + 2)].filter(Boolean);

  for (let pIdx = 0; pIdx < n; pIdx++) {
    const p = allPts[pIdx];
    const bad = [];
    const good = [];
    for (let t = 0; t < tris.length; t++) {
      const tr = tris[t];
      const dx = p.x - tr.ux, dy = p.y - tr.uy;
      if (dx * dx + dy * dy <= tr.r2 + 1e-6) bad.push(tr);
      else good.push(tr);
    }

    // Collect boundary edges (edges appearing only once among bad triangles)
    const edgeCount = new Map();
    const edgeList = [];
    function addEdge(u, v) {
      const key = u < v ? `${u}_${v}` : `${v}_${u}`;
      edgeCount.set(key, (edgeCount.get(key) || 0) + 1);
      edgeList.push([u, v, key]);
    }
    for (let i = 0; i < bad.length; i++) {
      const tr = bad[i];
      addEdge(tr.a, tr.b);
      addEdge(tr.b, tr.c);
      addEdge(tr.c, tr.a);
    }

    tris = good;
    for (let i = 0; i < edgeList.length; i++) {
      const [u, v, key] = edgeList[i];
      if (edgeCount.get(key) === 1) {
        const nt = makeTri(u, v, pIdx);
        if (nt) tris.push(nt);
      }
    }
  }

  const out = [];
  for (let i = 0; i < tris.length; i++) {
    const tr = tris[i];
    if (tr.a < n && tr.b < n && tr.c < n) {
      out.push([tr.a, tr.b, tr.c]);
    }
  }
  return out;
}

function sampleBilinear(srcPx, srcW, srcH, sx, sy, outR, outG, outB, idx) {
  const cx = Math.max(0, Math.min(srcW - 1.001, sx));
  const cy = Math.max(0, Math.min(srcH - 1.001, sy));
  const x0 = cx | 0, y0 = cy | 0;
  const fx = cx - x0, fy = cy - y0;
  const p00 = (y0 * srcW + x0) * 4;
  const p10 = p00 + 4, p01 = p00 + srcW * 4, p11 = p01 + 4;
  const k00 = (1 - fx) * (1 - fy), k10 = fx * (1 - fy), k01 = (1 - fx) * fy, k11 = fx * fy;
  outR[idx] = srcPx[p00]     * k00 + srcPx[p10]     * k10 + srcPx[p01]     * k01 + srcPx[p11]     * k11;
  outG[idx] = srcPx[p00 + 1] * k00 + srcPx[p10 + 1] * k10 + srcPx[p01 + 1] * k01 + srcPx[p11 + 1] * k11;
  outB[idx] = srcPx[p00 + 2] * k00 + srcPx[p10 + 2] * k10 + srcPx[p01 + 2] * k01 + srcPx[p11 + 2] * k11;
}

function warpFaceMeshAI(srcPx, srcW, srcH, srcPtsNorm, dstPtsNorm, dstW, dstH, rx0, ry0, rw, rh, conform) {
  const n = rw * rh;
  const srcR = new Float32Array(n);
  const srcG = new Float32Array(n);
  const srcB = new Float32Array(n);

  // 1. Optimal Procrustes rigid similarity alignment (preserves Person A's true eye/nose/lip proportions!)
  const sim = solveProcrustesSimilarity(srcPtsNorm, srcW, srcH, dstPtsNorm, dstW, dstH, rx0, ry0);

  // Pre-fill entire ROI with smooth Procrustes sample so there can NEVER be a single missing/hole pixel!
  for (let y = 0; y < rh; y++) {
    const row = y * rw;
    for (let x = 0; x < rw; x++) {
      const sp = sim.inverse(x, y);
      sampleBilinear(srcPx, srcW, srcH, sp.x, sp.y, srcR, srcG, srcB, row + x);
    }
  }

  // 2. Assemble curated ~80-point watertight control set with radial identity-preservation weights
  const seen = new Set();
  const srcCtrl = [];
  const dstCtrl = [];

  function addControl(idx, blendWeight) {
    if (seen.has(idx) || idx >= srcPtsNorm.length || idx >= dstPtsNorm.length) return;
    seen.add(idx);
    const sx = srcPtsNorm[idx].x * srcW;
    const sy = srcPtsNorm[idx].y * srcH;
    const simPt = sim.forward(sx, sy);
    const dx = dstPtsNorm[idx].x * dstW - rx0;
    const dy = dstPtsNorm[idx].y * dstH - ry0;
    // Blend smoothly between Person A's rigid Procrustes geometry and Person B's landmark position
    srcCtrl.push({ x: sx, y: sy });
    dstCtrl.push({
      x: simPt.x + (dx - simPt.x) * blendWeight,
      y: simPt.y + (dy - simPt.y) * blendWeight,
    });
  }

  // Outer oval conforms 100% to Target B's jawline, cheeks, temples & forehead
  for (const idx of ai.ovalLoop) addControl(idx, 1.0);
  // Intermediate ring bridges rigid interior to Target B's contour smoothly
  const midWeight = 0.52 + 0.48 * conform;
  for (const idx of MID_RING_INDICES) addControl(idx, midWeight);
  // Internal features preserve Person A's real identity (controlled by `conform`, default 18%)
  for (const idx of FEATURE_CORE_INDICES) addControl(idx, conform);

  // 3. Watertight 2D Bowyer-Watson Delaunay triangulation on destination control mesh (ZERO holes!)
  const tris = delaunay2D(dstCtrl);

  for (let t = 0; t < tris.length; t++) {
    const [i0, i1, i2] = tris[t];
    const dx0 = dstCtrl[i0].x, dy0 = dstCtrl[i0].y;
    const dx1 = dstCtrl[i1].x, dy1 = dstCtrl[i1].y;
    const dx2 = dstCtrl[i2].x, dy2 = dstCtrl[i2].y;

    const denom = (dy1 - dy2) * (dx0 - dx2) + (dx2 - dx1) * (dy0 - dy2);
    if (Math.abs(denom) < 0.25) continue;
    const invDenom = 1 / denom;

    const sx0 = srcCtrl[i0].x, sy0 = srcCtrl[i0].y;
    const sx1 = srcCtrl[i1].x, sy1 = srcCtrl[i1].y;
    const sx2 = srcCtrl[i2].x, sy2 = srcCtrl[i2].y;

    const minX = Math.max(0, Math.floor(Math.min(dx0, dx1, dx2)));
    const maxX = Math.min(rw - 1, Math.ceil(Math.max(dx0, dx1, dx2)));
    const minY = Math.max(0, Math.floor(Math.min(dy0, dy1, dy2)));
    const maxY = Math.min(rh - 1, Math.ceil(Math.max(dy0, dy1, dy2)));

    const a0 = (dy1 - dy2) * invDenom, b0 = (dx2 - dx1) * invDenom;
    const a1 = (dy2 - dy0) * invDenom, b1 = (dx0 - dx2) * invDenom;

    for (let y = minY; y <= maxY; y++) {
      const yOff = y - dy2;
      let w0 = a0 * (minX - dx2) + b0 * yOff;
      let w1 = a1 * (minX - dx2) + b1 * yOff;
      const row = y * rw;

      for (let x = minX; x <= maxX; x++) {
        const w2 = 1 - w0 - w1;
        if (w0 >= -0.002 && w1 >= -0.002 && w2 >= -0.002) {
          let u0 = w0 < 0 ? 0 : w0;
          let u1 = w1 < 0 ? 0 : w1;
          let u2 = w2 < 0 ? 0 : w2;
          const sum = u0 + u1 + u2 || 1;
          u0 /= sum; u1 /= sum; u2 /= sum;

          const sx = u0 * sx0 + u1 * sx1 + u2 * sx2;
          const sy = u0 * sy0 + u1 * sy1 + u2 * sy2;
          sampleBilinear(srcPx, srcW, srcH, sx, sy, srcR, srcG, srcB, row + x);
        }
        w0 += a0;
        w1 += a1;
      }
    }
  }

  return { srcR, srcG, srcB };
}

function buildPolygonMaskAI(dstPtsNorm, dstW, dstH, rx0, ry0, rw, rh, maskScale) {
  const loop = ai.ovalLoop;
  let cx = 0, cy = 0;
  for (const idx of loop) {
    cx += dstPtsNorm[idx].x * dstW - rx0;
    cy += dstPtsNorm[idx].y * dstH - ry0;
  }
  cx /= loop.length;
  cy /= loop.length;

  const eyeMidY = ((dstPtsNorm[33].y + dstPtsNorm[263].y) * 0.5) * dstH - ry0;

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = rw;
  maskCanvas.height = rh;
  const mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
  mctx.fillStyle = '#000000';
  mctx.fillRect(0, 0, rw, rh);

  mctx.beginPath();
  for (let i = 0; i < loop.length; i++) {
    const pt = dstPtsNorm[loop[i]];
    const px = pt.x * dstW - rx0;
    const py = pt.y * dstH - ry0;
    // Slight inward pull on upper forehead so target bangs/hair stay natural
    const extraPull = py < eyeMidY ? 0.95 : 1.0;
    const sc = maskScale * extraPull;
    const vx = cx + (px - cx) * sc;
    const vy = cy + (py - cy) * sc;
    if (i === 0) mctx.moveTo(vx, vy);
    else mctx.lineTo(vx, vy);
  }
  mctx.closePath();
  mctx.fillStyle = '#ffffff';
  mctx.fill();

  const data = mctx.getImageData(0, 0, rw, rh).data;
  const binary = new Float32Array(rw * rh);
  for (let i = 0; i < rw * rh; i++) {
    binary[i] = data[i * 4] > 127 ? 1 : 0;
  }
  return binary;
}

// 3-Point fallback affine + super-ellipse helpers
function solveAffine3Pt(d1, d2, d3, s1, s2, s3) {
  const det = (d2.x - d1.x) * (d3.y - d1.y) - (d2.y - d1.y) * (d3.x - d1.x);
  if (Math.abs(det) < 1e-5) return { a: 1, b: 0, c: s1.x - d1.x, d: 0, e: 1, f: s1.y - d1.y };
  const invDet = 1 / det;
  const dx1 = d2.x - d1.x, dy1 = d2.y - d1.y, dx2 = d3.x - d1.x, dy2 = d3.y - d1.y;
  const dsx1 = s2.x - s1.x, dsx2 = s3.x - s1.x;
  const a = (dsx1 * dy2 - dsx2 * dy1) * invDet;
  const b = (dx1 * dsx2 - dx2 * dsx1) * invDet;
  const c = s1.x - a * d1.x - b * d1.y;
  const dsy1 = s2.y - s1.y, dsy2 = s3.y - s1.y;
  const d = (dsy1 * dy2 - dsy2 * dy1) * invDet;
  const e = (dx1 * dsy2 - dx2 * dsy1) * invDet;
  const f = s1.y - d * d1.x - e * d1.y;
  return { a, b, c, d, e, f };
}

function getFaceFrame3(lm, w, h) {
  const L = { x: lm.leftEye.x * w, y: lm.leftEye.y * h };
  const R = { x: lm.rightEye.x * w, y: lm.rightEye.y * h };
  const M = { x: lm.mouth.x * w, y: lm.mouth.y * h };
  const E = { x: (L.x + R.x) * 0.5, y: (L.y + R.y) * 0.5 };
  const dx = R.x - L.x, dy = R.y - L.y;
  const eyeDist = Math.max(12, Math.hypot(dx, dy));
  const ux = dx / eyeDist, uy = dy / eyeDist;
  let nx = -uy, ny = ux;
  const dotM = (M.x - E.x) * nx + (M.y - E.y) * ny;
  if (dotM < 0) { nx = -nx; ny = -ny; }
  const emDist = Math.max(eyeDist * 0.62, Math.abs(dotM));
  return { L, R, M, E, ux, uy, nx, ny, eyeDist, emDist };
}

function anatomicalMaskDistance3(x, y, frame, maskScale) {
  const px = x - frame.E.x, py = y - frame.E.y;
  const u = (px * frame.ux + py * frame.uy) / frame.eyeDist;
  const v = (px * frame.nx + py * frame.ny) / frame.emDist;
  const vc = v - 0.36;
  const taper = v > 0.22 ? Math.max(0.54, 1.0 - 0.30 * (v - 0.22)) : (1.0 - 0.10 * Math.max(0, -v));
  const rx = 0.96 * maskScale * taper;
  const ry = (vc < 0 ? 0.92 : 1.08) * maskScale;
  return Math.pow(Math.pow(Math.abs(u / rx), 2.15) + Math.pow(Math.abs(vc / ry), 2.15), 1 / 2.15);
}

// ------------------------------------------------------------------
// 5. FULL FACE SWAP PIPELINE (478-pt Mesh -> LAB -> 3D Relight -> Poisson -> Detail)
// ------------------------------------------------------------------
function performFaceSwap(rawSrcPhoto, dstPhoto, params) {
  const srcPhoto = params.flip ? getMirroredSource(rawSrcPhoto) : rawSrcPhoto;
  const useAI = !!(
    ai.triangles && ai.ovalLoop &&
    srcPhoto.mode === 'ai' && dstPhoto.mode === 'ai' &&
    srcPhoto.faces[srcPhoto.selectedFace] && dstPhoto.faces[dstPhoto.selectedFace]
  );

  const dstW = dstPhoto.w, dstH = dstPhoto.h;
  const srcW = srcPhoto.w, srcH = srcPhoto.h;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = dstW;
  outCanvas.height = dstH;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  outCtx.drawImage(dstPhoto.canvas, 0, 0);

  // Determine tight ROI around target face
  let rx0, ry0, rx1, ry1, faceWidthPx;
  const dstPts = useAI ? dstPhoto.faces[dstPhoto.selectedFace] : null;
  const srcPts = useAI ? srcPhoto.faces[srcPhoto.selectedFace] : null;

  if (useAI) {
    let minX = dstW, maxX = 0, minY = dstH, maxY = 0;
    for (const idx of ai.ovalLoop) {
      const px = dstPts[idx].x * dstW;
      const py = dstPts[idx].y * dstH;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    faceWidthPx = Math.max(40, maxX - minX);
    const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.28) + 24;
    rx0 = Math.max(0, Math.floor(minX - pad));
    ry0 = Math.max(0, Math.floor(minY - pad));
    rx1 = Math.min(dstW, Math.ceil(maxX + pad));
    ry1 = Math.min(dstH, Math.ceil(maxY + pad));
  } else {
    const dFrame = getFaceFrame3(dstPhoto.landmarks3, dstW, dstH);
    faceWidthPx = Math.max(40, dFrame.eyeDist * 2.1 * params.maskScale);
    const span = Math.max(dFrame.eyeDist * 1.45, dFrame.emDist * 1.65) * params.maskScale;
    const pad = Math.round(span * 0.45) + 24;
    const cx = dFrame.E.x + dFrame.nx * dFrame.emDist * 0.36;
    const cy = dFrame.E.y + dFrame.ny * dFrame.emDist * 0.36;
    rx0 = Math.max(0, Math.floor(cx - span - pad));
    ry0 = Math.max(0, Math.floor(cy - span - pad));
    rx1 = Math.min(dstW, Math.ceil(cx + span + pad));
    ry1 = Math.min(dstH, Math.ceil(cy + span + pad));
  }

  const rw = rx1 - rx0;
  const rh = ry1 - ry0;
  if (rw < 12 || rh < 12) return outCanvas;

  const dstImgData = outCtx.getImageData(rx0, ry0, rw, rh);
  const dstPx = dstImgData.data;
  const srcPx = srcPhoto.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, srcW, srcH).data;

  const n = rw * rh;
  const dstR = new Float32Array(n), dstG = new Float32Array(n), dstB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    dstR[i] = dstPx[i * 4];
    dstG[i] = dstPx[i * 4 + 1];
    dstB[i] = dstPx[i * 4 + 2];
  }

  let srcR, srcG, srcB, binaryMask;
  if (useAI) {
    const warped = warpFaceMeshAI(srcPx, srcW, srcH, srcPts, dstPts, dstW, dstH, rx0, ry0, rw, rh, params.conform);
    srcR = warped.srcR; srcG = warped.srcG; srcB = warped.srcB;
    binaryMask = buildPolygonMaskAI(dstPts, dstW, dstH, rx0, ry0, rw, rh, params.maskScale);
  } else {
    const dFrame = getFaceFrame3(dstPhoto.landmarks3, dstW, dstH);
    const sPt1 = { x: srcPhoto.landmarks3.leftEye.x * srcW,  y: srcPhoto.landmarks3.leftEye.y * srcH };
    const sPt2 = { x: srcPhoto.landmarks3.rightEye.x * srcW, y: srcPhoto.landmarks3.rightEye.y * srcH };
    const sPt3 = { x: srcPhoto.landmarks3.mouth.x * srcW,    y: srcPhoto.landmarks3.mouth.y * srcH };
    const M = solveAffine3Pt(dFrame.L, dFrame.R, dFrame.M, sPt1, sPt2, sPt3);

    srcR = new Float32Array(n); srcG = new Float32Array(n); srcB = new Float32Array(n);
    binaryMask = new Float32Array(n);
    for (let y = 0; y < rh; y++) {
      const wy = ry0 + y;
      for (let x = 0; x < rw; x++) {
        const wx = rx0 + x;
        const idx = y * rw + x;
        const dist = anatomicalMaskDistance3(wx, wy, dFrame, params.maskScale);
        binaryMask[idx] = dist <= 1.0 ? 1 : 0;
        let sx = Math.max(0, Math.min(srcW - 1.001, M.a * wx + M.b * wy + M.c));
        let sy = Math.max(0, Math.min(srcH - 1.001, M.d * wx + M.e * wy + M.f));
        const x0 = sx | 0, y0 = sy | 0, fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * srcW + x0) * 4, i10 = i00 + 4, i01 = i00 + srcW * 4, i11 = i01 + 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        srcR[idx] = srcPx[i00]     * w00 + srcPx[i10]     * w10 + srcPx[i01]     * w01 + srcPx[i11]     * w11;
        srcG[idx] = srcPx[i00 + 1] * w00 + srcPx[i10 + 1] * w10 + srcPx[i01 + 1] * w01 + srcPx[i11 + 1] * w11;
        srcB[idx] = srcPx[i00 + 2] * w00 + srcPx[i10 + 2] * w10 + srcPx[i01 + 2] * w01 + srcPx[i11 + 2] * w11;
      }
    }
  }

  // Strictly-inward Chamfer Distance Transform Feather Mask (NEVER bleeds outward onto hair/background!)
  const distToEdge = computeInwardDistanceTransform(binaryMask, rw, rh);
  const featherPx = Math.max(5, faceWidthPx * (0.045 + params.feather * 0.17));
  const softMask = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    softMask[i] = distToEdge[i] > 0 ? smoothstep(0, featherPx, distToEdge[i]) : 0;
  }

  // Stage A & B: Skin-Filtered CIE-LAB Color Match + 3D Spatial Illumination Relighting (with Sclera/Teeth protection)
  if (params.colorMatch > 0.001 || params.lightMatch > 0.001 || params.brightness !== 0) {
    const sLab = new Float32Array(n * 3);
    const dLab = new Float32Array(n * 3);
    const sL = new Float32Array(n), sA = new Float32Array(n), sB = new Float32Array(n);
    const dL = new Float32Array(n), dA = new Float32Array(n), dB = new Float32Array(n);
    const whiteProtect = new Float32Array(n);

    let wSum = 0;
    let smL = 0, smA = 0, smB = 0, dmL = 0, dmA = 0, dmB = 0;

    for (let i = 0; i < n; i++) {
      if (binaryMask[i] < 0.5) continue;
      const o = i * 3;
      rgbToLab(srcR[i], srcG[i], srcB[i], sLab, o);
      rgbToLab(dstR[i], dstG[i], dstB[i], dLab, o);
      sL[i] = sLab[o]; sA[i] = sLab[o + 1]; sB[i] = sLab[o + 2];
      dL[i] = dLab[o]; dA[i] = dLab[o + 1]; dB[i] = dLab[o + 2];

      // Protect near-white neutral pixels (eye whites & teeth) from skin-tone tinting
      const chroma = Math.hypot(sA[i], sB[i]);
      const isWhite = smoothstep(64, 78, sL[i]) * (1 - smoothstep(7, 16, chroma));
      whiteProtect[i] = 1 - 0.62 * isWhite;

      // Skin-luminance filter: ignore dark pupils/eyebrows/beards and bright white teeth when estimating skin tone
      const m = softMask[i];
      if (m > 0.55 && sL[i] > 22 && sL[i] < 86 && dL[i] > 22 && dL[i] < 86 && isWhite < 0.35) {
        wSum += m;
        smL += sL[i] * m; smA += sA[i] * m; smB += sB[i] * m;
        dmL += dL[i] * m; dmA += dA[i] * m; dmB += dB[i] * m;
      }
    }

    if (wSum > 10) {
      smL /= wSum; smA /= wSum; smB /= wSum;
      dmL /= wSum; dmA /= wSum; dmB /= wSum;

      let svL = 0, svA = 0, svB = 0, dvL = 0, dvA = 0, dvB = 0;
      for (let i = 0; i < n; i++) {
        const m = softMask[i];
        if (m > 0.55 && sL[i] > 22 && sL[i] < 86 && dL[i] > 22 && dL[i] < 86 && whiteProtect[i] > 0.78) {
          svL += m * (sL[i] - smL) ** 2; svA += m * (sA[i] - smA) ** 2; svB += m * (sB[i] - smB) ** 2;
          dvL += m * (dL[i] - dmL) ** 2; dvA += m * (dA[i] - dmA) ** 2; dvB += m * (dB[i] - dmB) ** 2;
        }
      }
      const rL = Math.max(0.76, Math.min(1.30, Math.sqrt(dvL / Math.max(1e-3, svL))));
      const rA = Math.max(0.74, Math.min(1.32, Math.sqrt(dvA / Math.max(1e-3, svA))));
      const rB = Math.max(0.74, Math.min(1.32, Math.sqrt(dvB / Math.max(1e-3, svB))));

      const cm = params.colorMatch;
      for (let i = 0; i < n; i++) {
        if (binaryMask[i] < 0.5) continue;
        const wp = whiteProtect[i];
        const cEff = cm * wp;
        sL[i] = sL[i] + (((sL[i] - smL) * rL + dmL) - sL[i]) * (cm * (0.55 + 0.45 * wp));
        sA[i] = sA[i] + (((sA[i] - smA) * rA + dmA) - sA[i]) * cEff;
        sB[i] = sB[i] + (((sB[i] - smB) * rB + dmB) - sB[i]) * cEff;
      }

      // Stage B: Gentle 3D Local Illumination & Ambient Color Bounce Relighting (Normalized Convolution)
      if (params.lightMatch > 0.01) {
        const lightRad = Math.max(12, Math.round(faceWidthPx * 0.18));
        const sLight = normalizedBlurInsideMask(sL, binaryMask, rw, rh, lightRad);
        const dLight = normalizedBlurInsideMask(dL, binaryMask, rw, rh, lightRad);
        const sLowA  = normalizedBlurInsideMask(sA, binaryMask, rw, rh, lightRad);
        const dLowA  = normalizedBlurInsideMask(dA, binaryMask, rw, rh, lightRad);
        const sLowB  = normalizedBlurInsideMask(sB, binaryMask, rw, rh, lightRad);
        const dLowB  = normalizedBlurInsideMask(dB, binaryMask, rw, rh, lightRad);

        const lm = params.lightMatch;
        const lmChroma = lm * 0.45;
        for (let i = 0; i < n; i++) {
          if (binaryMask[i] < 0.5) continue;
          const wp = whiteProtect[i];
          const dDiffL = Math.max(-18, Math.min(18, dLight[i] - sLight[i]));
          const dDiffA = Math.max(-8,  Math.min(8,  dLowA[i]  - sLowA[i]));
          const dDiffB = Math.max(-10, Math.min(10, dLowB[i]  - sLowB[i]));
          sL[i] += dDiffL * lm * (0.65 + 0.35 * wp);
          sA[i] += dDiffA * lmChroma * wp;
          sB[i] += dDiffB * lmChroma * wp;
        }
      }

      const br = params.brightness * 0.85;
      const tmpRgb = new Float32Array(3);
      for (let i = 0; i < n; i++) {
        if (binaryMask[i] < 0.5) continue;
        labToRgb(Math.max(0, Math.min(100, sL[i] + br)), sA[i], sB[i], tmpRgb, 0);
        srcR[i] = tmpRgb[0]; srcG[i] = tmpRgb[1]; srcB[i] = tmpRgb[2];
      }
    }
  }

  // Stage C: Seamless Fusion (Multigrid Poisson / 4-Band Laplacian Pyramid / Classic Soft)
  let outR, outG, outB;
  if (params.blendMode === 'poisson') {
    outR = solveDeltaPoissonMultigrid(srcR, dstR, softMask, rw, rh);
    outG = solveDeltaPoissonMultigrid(srcG, dstG, softMask, rw, rh);
    outB = solveDeltaPoissonMultigrid(srcB, dstB, softMask, rw, rh);
  } else if (params.blendMode === 'multiband') {
    const preR = new Float32Array(n), preG = new Float32Array(n), preB = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m = binaryMask[i];
      preR[i] = dstR[i] + (srcR[i] - dstR[i]) * m;
      preG[i] = dstG[i] + (srcG[i] - dstG[i]) * m;
      preB[i] = dstB[i] + (srcB[i] - dstB[i]) * m;
    }
    const fScale = 0.55 + params.feather * 1.0;
    const r1 = Math.max(2, Math.round(faceWidthPx * 0.02));
    const r2 = Math.max(5, Math.round(faceWidthPx * 0.055));
    const r3 = Math.max(12, Math.round(faceWidthPx * 0.13));

    const m0 = gaussianBlurChannel(softMask, rw, rh, Math.max(1, Math.round(faceWidthPx * 0.015 * fScale)));
    const m1 = gaussianBlurChannel(softMask, rw, rh, Math.max(3, Math.round(faceWidthPx * 0.045 * fScale)));
    const m2 = gaussianBlurChannel(softMask, rw, rh, Math.max(8, Math.round(faceWidthPx * 0.10 * fScale)));
    const m3 = gaussianBlurChannel(softMask, rw, rh, Math.max(14, Math.round(faceWidthPx * 0.17 * fScale)));

    outR = multibandBlendChannel(preR, dstR, m0, m1, m2, m3, rw, rh, r1, r2, r3);
    outG = multibandBlendChannel(preG, dstG, m0, m1, m2, m3, rw, rh, r1, r2, r3);
    outB = multibandBlendChannel(preB, dstB, m0, m1, m2, m3, rw, rh, r1, r2, r3);
  } else {
    outR = new Float32Array(n); outG = new Float32Array(n); outB = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m = softMask[i];
      outR[i] = dstR[i] + (srcR[i] - dstR[i]) * m;
      outG[i] = dstG[i] + (srcG[i] - dstG[i]) * m;
      outB[i] = dstB[i] + (srcB[i] - dstB[i]) * m;
    }
  }

  // Stage D: Subtle Micro-Detail Unsharp Enhancement (keeps eyes, brows & skin crisp after warping)
  if (params.sharpness > 0.01) {
    const blurR = gaussianBlurChannel(outR, rw, rh, 1);
    const blurG = gaussianBlurChannel(outG, rw, rh, 1);
    const blurB = gaussianBlurChannel(outB, rw, rh, 1);
    const amount = params.sharpness * 0.55;
    for (let i = 0; i < n; i++) {
      const wSharp = softMask[i] * amount;
      if (wSharp <= 0.001) continue;
      outR[i] += (outR[i] - blurR[i]) * wSharp;
      outG[i] += (outG[i] - blurG[i]) * wSharp;
      outB[i] += (outB[i] - blurB[i]) * wSharp;
    }
  }

  const op = params.opacity;
  for (let i = 0; i < n; i++) {
    const pIdx = i * 4;
    dstPx[pIdx]     = Math.max(0, Math.min(255, dstR[i] + (outR[i] - dstR[i]) * op + 0.5)) | 0;
    dstPx[pIdx + 1] = Math.max(0, Math.min(255, dstG[i] + (outG[i] - dstG[i]) * op + 0.5)) | 0;
    dstPx[pIdx + 2] = Math.max(0, Math.min(255, dstB[i] + (outB[i] - dstB[i]) * op + 0.5)) | 0;
  }
  outCtx.putImageData(dstImgData, rx0, ry0);
  return outCanvas;
}

function buildCollageCanvas(c1, c2) {
  const targetH = Math.min(760, Math.max(c1.height, c2.height));
  const w1 = Math.round((c1.width / c1.height) * targetH);
  const w2 = Math.round((c2.width / c2.height) * targetH);
  const gap = 8;
  const out = document.createElement('canvas');
  out.width = w1 + w2 + gap;
  out.height = targetH;
  const ctx = out.getContext('2d');
  ctx.fillStyle = getCssVar('--bg', '#111111');
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c1, 0, 0, w1, targetH);
  ctx.drawImage(c2, w1 + gap, 0, w2, targetH);
  return out;
}

// ------------------------------------------------------------------
// 6. INTERACTIVE AI MESH VIEWER, MULTI-FACE PICKER & MANUAL FALLBACK
// ------------------------------------------------------------------
function drawAlignCanvas() {
  const photo = state.photos[state.editingPhoto];
  const canvas = el.alignCanvas;
  if (!photo) {
    canvas.classList.add('hidden');
    el.alignPlaceholder.classList.remove('hidden');
    el.facePickerBar.classList.add('hidden');
    el.detectStatus.textContent = '';
    return;
  }
  canvas.classList.remove('hidden');
  el.alignPlaceholder.classList.add('hidden');
  el.detectStatus.textContent = photo.detectedBy || '';

  // Multi-face picker UI when photo has >1 detected person
  if (photo.mode === 'ai' && photo.faces.length > 1) {
    el.facePickerBar.classList.remove('hidden');
    el.facePickerBtns.innerHTML = '';
    photo.faces.forEach((_, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (idx === photo.selectedFace ? ' btn-primary' : '');
      b.textContent = `Cara ${idx + 1}`;
      b.addEventListener('click', () => {
        photo.selectedFace = idx;
        photo.landmarks3 = landmarks478To3(photo.faces[idx]);
        photo.mirrored = null;
        state.results.AtoB = null;
        state.results.BtoA = null;
        drawAlignCanvas();
      });
      el.facePickerBtns.appendChild(b);
    });
  } else {
    el.facePickerBar.classList.add('hidden');
  }

  canvas.width = photo.w;
  canvas.height = photo.h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, photo.w, photo.h);
  ctx.drawImage(photo.canvas, 0, 0);

  const primary = getCssVar('--primary', '#14b8a6');
  const surface = getCssVar('--surface', '#ffffff');

  if (photo.mode === 'ai' && photo.faces.length > 0 && ai.ovalLoop) {
    el.alignHint.textContent = photo.faces.length > 1
      ? 'Se detectaron varias personas. Toca una cara para seleccionarla.'
      : 'Malla facial IA de 478 puntos lista. Toca "Intercambiar caras ahora" para ver la fusión.';

    // Draw subtle boxes for unselected faces so user can tap them
    photo.faces.forEach((pts, fIdx) => {
      if (fIdx === photo.selectedFace) return;
      let minX = photo.w, maxX = 0, minY = photo.h, maxY = 0;
      for (const i of ai.ovalLoop) {
        const px = pts[i].x * photo.w, py = pts[i].y * photo.h;
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (py < minY) minY = py; if (py > maxY) maxY = py;
      }
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = Math.max(2, photo.w * 0.003);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(minX, minY, maxX - minX, maxY - minY);
      ctx.restore();
    });

    const pts = photo.faces[photo.selectedFace];
    if (state.showMesh && ai.tessConnections) {
      // Draw subtle 468-pt facial mesh wireframe
      ctx.save();
      ctx.beginPath();
      for (const c of ai.tessConnections) {
        const a = pts[c.start], b = pts[c.end];
        ctx.moveTo(a.x * photo.w, a.y * photo.h);
        ctx.lineTo(b.x * photo.w, b.y * photo.h);
      }
      ctx.strokeStyle = primary + '55';
      ctx.lineWidth = Math.max(0.7, photo.w * 0.0012);
      ctx.stroke();
      ctx.restore();
    }

    // Draw scaled active face contour polygon
    let cx = 0, cy = 0;
    for (const idx of ai.ovalLoop) { cx += pts[idx].x * photo.w; cy += pts[idx].y * photo.h; }
    cx /= ai.ovalLoop.length; cy /= ai.ovalLoop.length;
    const eyeMidY = ((pts[33].y + pts[263].y) * 0.5) * photo.h;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < ai.ovalLoop.length; i++) {
      const p = pts[ai.ovalLoop[i]];
      const px = p.x * photo.w, py = p.y * photo.h;
      const sc = state.params.maskScale * (py < eyeMidY ? 0.96 : 1.0);
      const vx = cx + (px - cx) * sc;
      const vy = cy + (py - cy) * sc;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.strokeStyle = primary;
    ctx.lineWidth = Math.max(2, photo.w * 0.004);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Manual 3-point editor fallback (when offline or AI couldn't find a face)
  el.alignHint.textContent = 'Modo manual: arrastra los 3 puntos sobre Ojo Izq (I), Ojo Der (D) y Boca (B).';
  const frame = getFaceFrame3(photo.landmarks3, photo.w, photo.h);
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const ang = (i / 64) * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ry = (sa < 0 ? 0.92 : 1.08) * state.params.maskScale;
    const v = 0.36 + sa * ry;
    const taper = v > 0.22 ? Math.max(0.54, 1.0 - 0.30 * (v - 0.22)) : (1.0 - 0.10 * Math.max(0, -v));
    const u = ca * 0.96 * state.params.maskScale * taper;
    const px = frame.E.x + u * frame.eyeDist * frame.ux + v * frame.emDist * frame.nx;
    const py = frame.E.y + u * frame.eyeDist * frame.uy + v * frame.emDist * frame.ny;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = primary + '22';
  ctx.fill();
  ctx.lineWidth = Math.max(2, photo.w * 0.004);
  ctx.setLineDash([8, 5]);
  ctx.strokeStyle = primary;
  ctx.stroke();
  ctx.restore();

  const rHandle = Math.max(12, Math.min(22, photo.w * 0.028));
  for (const item of [
    { key: 'leftEye', pt: frame.L, label: 'I' },
    { key: 'rightEye', pt: frame.R, label: 'D' },
    { key: 'mouth', pt: frame.M, label: 'B' },
  ]) {
    const r = (state.drag.active && state.drag.target === item.key) ? rHandle * 1.18 : rHandle;
    ctx.save();
    ctx.beginPath(); ctx.arc(item.pt.x, item.pt.y, r + 2.5, 0, Math.PI * 2); ctx.fillStyle = surface; ctx.fill();
    ctx.beginPath(); ctx.arc(item.pt.x, item.pt.y, r, 0, Math.PI * 2); ctx.fillStyle = primary; ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(r * 1.05)}px -apple-system, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(item.label, item.pt.x, item.pt.y + 0.5);
    ctx.restore();
  }
}

function drawLoupe(normPt, clientX, clientY) {
  const photo = state.photos[state.editingPhoto];
  if (!photo) return;
  const loupe = el.loupeCanvas;
  const wrapRect = el.alignCanvas.parentElement.getBoundingClientRect();
  loupe.style.left = `${Math.max(8, Math.min(wrapRect.width - 104, clientX - wrapRect.left - 48))}px`;
  loupe.style.top  = `${Math.max(8, clientY - wrapRect.top - 124)}px`;
  loupe.classList.remove('hidden');

  const lctx = loupe.getContext('2d');
  const size = loupe.width, srcRadius = (size / 2) / 2.6;
  lctx.clearRect(0, 0, size, size);
  lctx.drawImage(photo.canvas, normPt.x * photo.w - srcRadius, normPt.y * photo.h - srcRadius, srcRadius * 2, srcRadius * 2, 0, 0, size, size);
  lctx.strokeStyle = getCssVar('--primary', '#14b8a6');
  lctx.lineWidth = 1.5;
  lctx.beginPath();
  lctx.moveTo(size / 2 - 12, size / 2); lctx.lineTo(size / 2 + 12, size / 2);
  lctx.moveTo(size / 2, size / 2 - 12); lctx.lineTo(size / 2, size / 2 + 12);
  lctx.stroke();
}

function canvasEventToNorm(ev) {
  const rect = el.alignCanvas.getBoundingClientRect();
  return {
    x: Math.max(0.02, Math.min(0.98, (ev.clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.max(0.02, Math.min(0.98, (ev.clientY - rect.top) / Math.max(1, rect.height))),
  };
}

el.alignCanvas.addEventListener('pointerdown', (ev) => {
  const photo = state.photos[state.editingPhoto];
  if (!photo) return;
  const norm = canvasEventToNorm(ev);

  // In AI multi-face mode: tap a face to select it!
  if (photo.mode === 'ai' && photo.faces.length > 1) {
    let closest = photo.selectedFace, bestD = 0.25;
    photo.faces.forEach((pts, idx) => {
      const nose = pts[1];
      const d = Math.hypot(nose.x - norm.x, nose.y - norm.y);
      if (d < bestD) { bestD = d; closest = idx; }
    });
    if (closest !== photo.selectedFace) {
      photo.selectedFace = closest;
      photo.landmarks3 = landmarks478To3(photo.faces[closest]);
      photo.mirrored = null;
      state.results.AtoB = null;
      state.results.BtoA = null;
      drawAlignCanvas();
      showToast(`Cara ${closest + 1} seleccionada`);
    }
    return;
  }

  if (photo.mode !== 'manual') return;
  ev.preventDefault();
  el.alignCanvas.setPointerCapture(ev.pointerId);

  const rect = el.alignCanvas.getBoundingClientRect();
  const pxX = norm.x * rect.width, pxY = norm.y * rect.height;
  let hit = null, bestDist = 36;
  for (const k of ['leftEye', 'rightEye', 'mouth']) {
    const pt = photo.landmarks3[k];
    const d = Math.hypot(pt.x * rect.width - pxX, pt.y * rect.height - pxY);
    if (d < bestDist) { bestDist = d; hit = k; }
  }
  if (!hit) {
    const frame = getFaceFrame3(photo.landmarks3, photo.w, photo.h);
    if (anatomicalMaskDistance3(norm.x * photo.w, norm.y * photo.h, frame, state.params.maskScale) <= 1.25) hit = 'all';
  }
  if (hit) {
    state.drag = {
      active: true, target: hit, pointerId: ev.pointerId, startNorm: norm,
      origLandmarks: {
        leftEye: { ...photo.landmarks3.leftEye },
        rightEye: { ...photo.landmarks3.rightEye },
        mouth: { ...photo.landmarks3.mouth },
      },
    };
    if (hit !== 'all') drawLoupe(photo.landmarks3[hit], ev.clientX, ev.clientY);
    drawAlignCanvas();
  }
});

el.alignCanvas.addEventListener('pointermove', (ev) => {
  if (!state.drag.active || ev.pointerId !== state.drag.pointerId) return;
  const photo = state.photos[state.editingPhoto];
  if (!photo) return;
  ev.preventDefault();
  const norm = canvasEventToNorm(ev);
  if (state.drag.target === 'all') {
    const dx = norm.x - state.drag.startNorm.x, dy = norm.y - state.drag.startNorm.y;
    for (const k of ['leftEye', 'rightEye', 'mouth']) {
      photo.landmarks3[k] = clampPt({ x: state.drag.origLandmarks[k].x + dx, y: state.drag.origLandmarks[k].y + dy });
    }
  } else {
    photo.landmarks3[state.drag.target] = clampPt(norm);
    drawLoupe(photo.landmarks3[state.drag.target], ev.clientX, ev.clientY);
  }
  drawAlignCanvas();
});

function endAlignDrag(ev) {
  if (!state.drag.active || (ev && ev.pointerId !== state.drag.pointerId)) return;
  state.drag.active = false;
  state.drag.target = null;
  el.loupeCanvas.classList.add('hidden');
  drawAlignCanvas();
  state.results.AtoB = null;
  state.results.BtoA = null;
}
el.alignCanvas.addEventListener('pointerup', endAlignDrag);
el.alignCanvas.addEventListener('pointercancel', endAlignDrag);

// ------------------------------------------------------------------
// 7. RESULT RENDERING & COMPARE SLIDER
// ------------------------------------------------------------------
let swapTimer = null;
function scheduleSwapRender() {
  if (swapTimer) cancelAnimationFrame(swapTimer);
  el.processingBadge.classList.remove('hidden');
  swapTimer = requestAnimationFrame(() => {
    swapTimer = requestAnimationFrame(() => {
      swapTimer = null;
      runSwapAndDisplay();
    });
  });
}

function runSwapAndDisplay() {
  if (!state.photos.A || !state.photos.B) {
    el.processingBadge.classList.add('hidden');
    return;
  }
  if (state.direction === 'AtoB' || state.direction === 'both') {
    state.results.AtoB = performFaceSwap(state.photos.A, state.photos.B, state.params);
  }
  if (state.direction === 'BtoA' || state.direction === 'both') {
    state.results.BtoA = performFaceSwap(state.photos.B, state.photos.A, state.params);
  }
  el.processingBadge.classList.add('hidden');
  renderResultView();
}

function getActiveResultPair() {
  if (state.direction === 'AtoB') {
    return { result: state.results.AtoB, original: state.photos.B?.canvas, label: 'Cara A en Foto B', canCompare: true };
  }
  if (state.direction === 'BtoA') {
    return { result: state.results.BtoA, original: state.photos.A?.canvas, label: 'Cara B en Foto A', canCompare: true };
  }
  if (state.doubleView === 'resA') {
    return { result: state.results.BtoA, original: state.photos.A?.canvas, label: 'Intercambio doble · En Foto A', canCompare: true };
  }
  if (state.doubleView === 'collage' && state.results.AtoB && state.results.BtoA) {
    return { result: buildCollageCanvas(state.results.BtoA, state.results.AtoB), original: null, label: 'Intercambio doble · Collage', canCompare: false };
  }
  return { result: state.results.AtoB, original: state.photos.B?.canvas, label: 'Intercambio doble · En Foto B', canCompare: true };
}

function renderResultView() {
  const pair = getActiveResultPair();
  if (!pair.result) return;

  el.resultLabel.textContent = pair.label;
  el.btnToggleCompare.classList.toggle('hidden', !pair.canCompare);

  const canvas = el.resultCanvas;
  canvas.width = pair.result.width;
  canvas.height = pair.result.height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (state.compareOn && pair.canCompare && pair.original) {
    const splitX = Math.round(canvas.width * state.comparePos);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, splitX, canvas.height); ctx.clip();
    ctx.drawImage(pair.original, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    ctx.save();
    ctx.beginPath(); ctx.rect(splitX, 0, canvas.width - splitX, canvas.height); ctx.clip();
    ctx.drawImage(pair.result, 0, 0);
    ctx.restore();

    el.compareOverlay.classList.remove('hidden');
    el.compareLine.style.left = `${(state.comparePos * 100).toFixed(2)}%`;
  } else {
    ctx.drawImage(pair.result, 0, 0);
    el.compareOverlay.classList.add('hidden');
  }
}

let compareDragging = false;
function updateCompareFromX(clientX) {
  const rect = el.resultCanvas.getBoundingClientRect();
  if (rect.width <= 0) return;
  state.comparePos = Math.max(0.03, Math.min(0.97, (clientX - rect.left) / rect.width));
  renderResultView();
}
el.resultInner.addEventListener('pointerdown', (ev) => {
  if (!state.compareOn) return;
  compareDragging = true;
  el.resultInner.setPointerCapture(ev.pointerId);
  updateCompareFromX(ev.clientX);
});
el.resultInner.addEventListener('pointermove', (ev) => {
  if (!compareDragging) return;
  ev.preventDefault();
  updateCompareFromX(ev.clientX);
});
el.resultInner.addEventListener('pointerup', () => { compareDragging = false; });
el.resultInner.addEventListener('pointercancel', () => { compareDragging = false; });

// ------------------------------------------------------------------
// 8. UI SYNC, FILE / CAMERA INPUTS & EXPORT
// ------------------------------------------------------------------
function syncUI() {
  const hasA = !!state.photos.A;
  const hasB = !!state.photos.B;
  const hasBoth = hasA && hasB;

  el.emptyState.classList.toggle('hidden', hasA || hasB);
  el.workspace.classList.toggle('hidden', !(hasA || hasB));
  el.btnReset.classList.toggle('hidden', !(hasA || hasB));

  el.btnSwapNow.disabled = !hasBoth;
  el.btnGoSwap.disabled = !hasBoth;
  el.tabResult.disabled = !hasBoth;

  if (state.direction === 'AtoB') {
    el.badgeRoleA.textContent = 'A · Origen';
    el.badgeRoleB.textContent = 'B · Destino';
  } else if (state.direction === 'BtoA') {
    el.badgeRoleA.textContent = 'A · Destino';
    el.badgeRoleB.textContent = 'B · Origen';
  } else {
    el.badgeRoleA.textContent = 'Foto A ⇄';
    el.badgeRoleB.textContent = 'Foto B ⇄';
  }

  document.querySelectorAll('.dir-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dir === state.direction);
  });

  const isAlign = state.activeTab === 'align';
  el.panelAlign.classList.toggle('hidden', !isAlign);
  el.panelResult.classList.toggle('hidden', isAlign);
  el.tabAlign.classList.toggle('active', isAlign);
  el.tabResult.classList.toggle('active', !isAlign);

  el.editSelectA.className = 'btn' + (state.editingPhoto === 'A' ? ' btn-primary' : '');
  el.editSelectB.className = 'btn' + (state.editingPhoto === 'B' ? ' btn-primary' : '');
  el.btnToggleMesh.className = 'btn ' + (state.showMesh ? 'btn-primary' : 'btn-secondary');

  el.doubleViewBar.classList.toggle('hidden', state.direction !== 'both');
  document.querySelectorAll('.dview-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dview === state.doubleView);
  });

  document.querySelectorAll('.bmode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.bmode === state.params.blendMode);
  });

  el.btnToggleCompare.className = 'btn ' + (state.compareOn ? 'btn-primary' : 'btn-secondary');

  if (isAlign) drawAlignCanvas();
}

async function loadPhotoIntoSlot(slot, src) {
  el.detectingOverlay.classList.remove('hidden');
  try {
    const img = await loadImageElement(src);
    const { canvas, w, h } = imageToWorkCanvas(img);

    const thumb = slot === 'A' ? el.thumbA : el.thumbB;
    const empty = slot === 'A' ? el.emptyA : el.emptyB;
    const hint  = slot === 'A' ? el.changeHintA : el.changeHintB;
    thumb.src = canvas.toDataURL('image/jpeg', 0.8);
    thumb.classList.remove('hidden');
    empty.classList.add('hidden');
    hint.classList.remove('hidden');

    const detected = await detectFacesOnCanvas(canvas);
    state.photos[slot] = {
      canvas,
      w,
      h,
      mode: detected.mode,
      faces: detected.faces,
      selectedFace: detected.selectedFace,
      landmarks3: detected.landmarks3,
      detectedBy: detected.detectedBy,
      mirrored: null,
    };

    state.editingPhoto = slot;
    state.results.AtoB = null;
    state.results.BtoA = null;
    syncUI();

    if (state.activeTab === 'result' && state.photos.A && state.photos.B) {
      scheduleSwapRender();
    }
    return true;
  } catch (_) {
    showToast('No se pudo abrir esta imagen. Prueba con JPG o PNG.');
    return false;
  } finally {
    el.detectingOverlay.classList.add('hidden');
  }
}

async function loadBlobIntoSlot(slot, blob) {
  if (!blob) return;
  let objectUrl = null;
  try {
    objectUrl = URL.createObjectURL(blob);
    const ok = await loadPhotoIntoSlot(slot, objectUrl);
    if (ok) return;
  } catch (_) {
  } finally {
    if (objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch (_) {} }
  }
  try {
    const dataUrl = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(new Error('FileReader failed'));
      r.readAsDataURL(blob);
    });
    await loadPhotoIntoSlot(slot, dataUrl);
  } catch (_) {
    showToast('No se pudo leer el archivo seleccionado.');
  }
}

function handleFileInput(slot, ev) {
  const input = ev.target;
  const file = input.files && input.files[0];
  if (!file) return;
  loadBlobIntoSlot(slot, file).finally(() => {
    try { input.value = ''; } catch (_) {}
  });
}

el.inputA.addEventListener('change', (ev) => handleFileInput('A', ev));
el.inputB.addEventListener('change', (ev) => handleFileInput('B', ev));
el.inputAnyA.addEventListener('change', (ev) => handleFileInput('A', ev));
el.inputAnyB.addEventListener('change', (ev) => handleFileInput('B', ev));

function bindDrop(box, slot) {
  box.addEventListener('dragover', (ev) => ev.preventDefault());
  box.addEventListener('drop', (ev) => {
    ev.preventDefault();
    const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
    if (file) loadBlobIntoSlot(slot, file);
  });
}
bindDrop(el.previewBoxA, 'A');
bindDrop(el.previewBoxB, 'B');

// Live Camera Modal
let camTargetSlot = 'A', camFacing = 'user', camStream = null;
function stopCamera() {
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
  el.camVideo.srcObject = null;
}
async function startCamera(slot) {
  camTargetSlot = slot;
  el.camModalTitle.textContent = `Cámara · Foto ${slot}`;
  stopCamera();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Cámara en vivo no disponible. Usa Galería.');
    return;
  }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: camFacing, width: { ideal: 1080 }, height: { ideal: 1080 } },
      audio: false,
    });
    el.camVideo.srcObject = camStream;
    el.cameraModal.classList.remove('hidden');
  } catch (_) {
    showToast('Permiso de cámara denegado.');
  }
}
document.querySelectorAll('.cam-slot-btn').forEach((btn) => btn.addEventListener('click', () => startCamera(btn.dataset.cam)));
el.btnFlipCam.addEventListener('click', () => { camFacing = camFacing === 'user' ? 'environment' : 'user'; startCamera(camTargetSlot); });
el.btnCloseCam.addEventListener('click', () => { stopCamera(); el.cameraModal.classList.add('hidden'); });
el.btnSnapCam.addEventListener('click', () => {
  const vw = el.camVideo.videoWidth, vh = el.camVideo.videoHeight;
  if (!vw || !vh) return;
  const snap = document.createElement('canvas');
  snap.width = vw; snap.height = vh;
  const sctx = snap.getContext('2d');
  if (camFacing === 'user') { sctx.translate(vw, 0); sctx.scale(-1, 1); }
  sctx.drawImage(el.camVideo, 0, 0, vw, vh);
  const dataUrl = snap.toDataURL('image/jpeg', 0.92);
  stopCamera();
  el.cameraModal.classList.add('hidden');
  loadPhotoIntoSlot(camTargetSlot, dataUrl);
  showToast(`Foto capturada en Foto ${camTargetSlot}`);
});

// Demo Portraits
async function loadDemoPhotos() {
  const okA = await loadPhotoIntoSlot('A', 'demo-a.jpg');
  const okB = await loadPhotoIntoSlot('B', 'demo-b.jpg');
  if (okA && okB) {
    state.activeTab = 'result';
    state.compareOn = true;
    state.comparePos = 0.46;
    syncUI();
    scheduleSwapRender();
    showToast('Ejemplo analizado con 478 pts · desliza para comparar');
  }
}
el.btnDemo.addEventListener('click', loadDemoPhotos);
el.btnDemoEmpty.addEventListener('click', loadDemoPhotos);

el.btnReset.addEventListener('click', () => {
  state.photos.A = null; state.photos.B = null;
  state.results.AtoB = null; state.results.BtoA = null;
  state.activeTab = 'align'; state.compareOn = false;
  el.thumbA.classList.add('hidden'); el.emptyA.classList.remove('hidden'); el.changeHintA.classList.add('hidden');
  el.thumbB.classList.add('hidden'); el.emptyB.classList.remove('hidden'); el.changeHintB.classList.add('hidden');
  syncUI();
});

document.querySelectorAll('.dir-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.direction = btn.dataset.dir;
    syncUI();
    if (state.activeTab === 'result' && state.photos.A && state.photos.B) scheduleSwapRender();
  });
});

el.tabAlign.addEventListener('click', () => { state.activeTab = 'align'; syncUI(); });

function openResultTab() {
  if (!state.photos.A || !state.photos.B) {
    showToast('Selecciona ambas fotos (A y B) primero.');
    return;
  }
  state.activeTab = 'result';
  syncUI();
  scheduleSwapRender();
}
el.tabResult.addEventListener('click', openResultTab);
el.btnSwapNow.addEventListener('click', openResultTab);
el.btnGoSwap.addEventListener('click', openResultTab);

el.editSelectA.addEventListener('click', () => { state.editingPhoto = 'A'; syncUI(); });
el.editSelectB.addEventListener('click', () => { state.editingPhoto = 'B'; syncUI(); });
el.btnToggleMesh.addEventListener('click', () => { state.showMesh = !state.showMesh; syncUI(); });

el.btnAutoDetect.addEventListener('click', async () => {
  const photo = state.photos[state.editingPhoto];
  if (!photo) return;
  el.detectingOverlay.classList.remove('hidden');
  try {
    const detected = await detectFacesOnCanvas(photo.canvas);
    photo.mode = detected.mode;
    photo.faces = detected.faces;
    photo.selectedFace = detected.selectedFace;
    photo.landmarks3 = detected.landmarks3;
    photo.detectedBy = detected.detectedBy;
    photo.mirrored = null;
    state.results.AtoB = null;
    state.results.BtoA = null;
    drawAlignCanvas();
    showToast(`Foto ${state.editingPhoto}: ${detected.detectedBy}`);
  } finally {
    el.detectingOverlay.classList.add('hidden');
  }
});

document.querySelectorAll('.dview-btn').forEach((btn) => {
  btn.addEventListener('click', () => { state.doubleView = btn.dataset.dview; syncUI(); renderResultView(); });
});

el.btnToggleCompare.addEventListener('click', () => { state.compareOn = !state.compareOn; syncUI(); renderResultView(); });

document.querySelectorAll('.bmode-btn').forEach((btn) => {
  btn.addEventListener('click', () => { state.params.blendMode = btn.dataset.bmode; syncUI(); scheduleSwapRender(); });
});

function bindSlider(input, readout, apply, format) {
  input.addEventListener('input', () => {
    apply(input.value);
    readout.textContent = format(input.value);
    if (state.activeTab === 'result') scheduleSwapRender();
    else drawAlignCanvas();
  });
}
bindSlider(el.rngConform, el.valConform, (v) => { state.params.conform    = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngColor,   el.valColor,   (v) => { state.params.colorMatch = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngLight,   el.valLight,   (v) => { state.params.lightMatch = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngScale,   el.valScale,   (v) => { state.params.maskScale  = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngFeather, el.valFeather, (v) => { state.params.feather    = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngSharp,   el.valSharp,   (v) => { state.params.sharpness  = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngOpacity, el.valOpacity, (v) => { state.params.opacity    = Number(v) / 100; }, (v) => `${v}%`);
bindSlider(el.rngBright,  el.valBright,  (v) => { state.params.brightness = Number(v); },       (v) => (Number(v) > 0 ? `+${v}` : `${v}`));

el.chkFlip.addEventListener('change', () => {
  state.params.flip = el.chkFlip.checked;
  if (state.activeTab === 'result') scheduleSwapRender();
});

// Export / Download / Share
function getExportCanvas() {
  const pair = getActiveResultPair();
  return pair.result || null;
}
function openSaveModal() {
  const c = getExportCanvas();
  if (!c) return;
  el.saveModalImg.src = c.toDataURL('image/png');
  el.saveModal.classList.remove('hidden');
}
el.btnDownload.addEventListener('click', () => {
  const c = getExportCanvas();
  if (!c) return;
  try {
    const a = document.createElement('a');
    a.download = `faceswap_ai_${Date.now()}.png`;
    a.href = c.toDataURL('image/png');
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('Descargando imagen PNG...');
  } catch (_) {
    openSaveModal();
  }
});
el.btnShare.addEventListener('click', async () => {
  const c = getExportCanvas();
  if (!c) return;
  try {
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    const file = new File([blob], 'faceswap_ai.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'FaceSwap Studio AI' });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  openSaveModal();
});
el.btnSaveModal.addEventListener('click', openSaveModal);
el.btnCloseModal.addEventListener('click', () => el.saveModal.classList.add('hidden'));
el.saveModal.addEventListener('click', (ev) => { if (ev.target === el.saveModal) el.saveModal.classList.add('hidden'); });

syncUI();
