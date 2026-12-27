(() => {
  'use strict';

  const MAX_WORK_DIM = 1024;

  const state = {
    photos: { A: null, B: null },
    direction: 'AtoB',     // 'AtoB' | 'BtoA' | 'both'
    activeTab: 'align',    // 'align' | 'result'
    editingPhoto: 'A',     // 'A' | 'B'
    doubleView: 'resB',    // 'resB' | 'resA' | 'collage'
    compareOn: false,
    comparePos: 0.5,
    params: {
      blendMode: 'multiband',
      colorMatch: 0.88,
      feather: 0.45,
      maskScale: 1.0,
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
    btnAutoDetect: document.getElementById('btnAutoDetect'),
    btnCenterFace: document.getElementById('btnCenterFace'),
    alignCanvas: document.getElementById('alignCanvas'),
    loupeCanvas: document.getElementById('loupeCanvas'),
    alignPlaceholder: document.getElementById('alignPlaceholder'),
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
    rngColor: document.getElementById('rngColor'),
    rngFeather: document.getElementById('rngFeather'),
    rngScale: document.getElementById('rngScale'),
    rngOpacity: document.getElementById('rngOpacity'),
    rngBright: document.getElementById('rngBright'),
    valColor: document.getElementById('valColor'),
    valFeather: document.getElementById('valFeather'),
    valScale: document.getElementById('valScale'),
    valOpacity: document.getElementById('valOpacity'),
    valBright: document.getElementById('valBright'),
    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  function getCssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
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
  // 1. IMAGE LOADING
  // ------------------------------------------------------------------
  function loadImageElement(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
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

  function defaultLandmarks() {
    return {
      leftEye:  { x: 0.42, y: 0.37 },
      rightEye: { x: 0.58, y: 0.37 },
      mouth:    { x: 0.50, y: 0.53 },
    };
  }

  function clampPt(p) {
    return {
      x: Math.max(0.03, Math.min(0.97, p.x)),
      y: Math.max(0.03, Math.min(0.97, p.y)),
    };
  }

  // ------------------------------------------------------------------
  // 2. FACE & LANDMARK DETECTOR (Native FaceDetector API + Pure JS)
  // ------------------------------------------------------------------
  async function detectFaceLandmarks(workCanvas) {
    if (typeof window.FaceDetector === 'function') {
      try {
        const detector = new window.FaceDetector({ fastMode: false, maxDetectedFaces: 3 });
        const faces = await detector.detect(workCanvas);
        if (faces && faces.length > 0) {
          faces.sort((a, b) => (b.boundingBox.width * b.boundingBox.height) - (a.boundingBox.width * a.boundingBox.height));
          const f = faces[0];
          const bb = f.boundingBox;
          const w = workCanvas.width;
          const h = workCanvas.height;
          const eyes = [];
          let mouth = null;
          if (Array.isArray(f.landmarks)) {
            for (const lm of f.landmarks) {
              if (lm.type === 'eye' && lm.locations && lm.locations.length) {
                const cx = lm.locations.reduce((s, p) => s + p.x, 0) / lm.locations.length;
                const cy = lm.locations.reduce((s, p) => s + p.y, 0) / lm.locations.length;
                eyes.push({ x: cx / w, y: cy / h });
              } else if (lm.type === 'mouth' && lm.locations && lm.locations.length) {
                const cx = lm.locations.reduce((s, p) => s + p.x, 0) / lm.locations.length;
                const cy = lm.locations.reduce((s, p) => s + p.y, 0) / lm.locations.length;
                mouth = { x: cx / w, y: cy / h };
              }
            }
          }
          if (eyes.length >= 2) {
            eyes.sort((a, b) => a.x - b.x);
            const lEye = eyes[0];
            const rEye = eyes[eyes.length - 1];
            const eyeMidX = (lEye.x + rEye.x) / 2;
            const eyeMidY = (lEye.y + rEye.y) / 2;
            const eyeDist = Math.hypot(rEye.x - lEye.x, rEye.y - lEye.y);
            return {
              landmarks: {
                leftEye: clampPt(lEye),
                rightEye: clampPt(rEye),
                mouth: clampPt(mouth || { x: eyeMidX, y: eyeMidY + eyeDist * (w / h) * 1.04 }),
              },
              detectedBy: 'Detección nativa',
            };
          }
          return {
            landmarks: {
              leftEye:  clampPt({ x: (bb.x + bb.width * 0.32) / w, y: (bb.y + bb.height * 0.38) / h }),
              rightEye: clampPt({ x: (bb.x + bb.width * 0.68) / w, y: (bb.y + bb.height * 0.38) / h }),
              mouth:    clampPt({ x: (bb.x + bb.width * 0.50) / w, y: (bb.y + bb.height * 0.74) / h }),
            },
            detectedBy: 'Detección nativa',
          };
        }
      } catch (_) {}
    }
    return detectFacePureJS(workCanvas);
  }

  function detectFacePureJS(srcCanvas) {
    const maxDim = 150;
    const scale = Math.min(1, maxDim / Math.max(srcCanvas.width, srcCanvas.height));
    const w = Math.max(32, Math.round(srcCanvas.width * scale));
    const h = Math.max(32, Math.round(srcCanvas.height * scale));

    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(srcCanvas, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;

    let bgR = 0, bgG = 0, bgB = 0;
    const samplePts = [
      [2, 2], [w - 3, 2], [Math.floor(w * 0.08), 2], [Math.floor(w * 0.92), 2],
      [2, Math.floor(h * 0.15)], [w - 3, Math.floor(h * 0.15)],
    ];
    for (const [sx, sy] of samplePts) {
      const idx = (sy * w + sx) * 4;
      bgR += data[idx]; bgG += data[idx + 1]; bgB += data[idx + 2];
    }
    bgR /= samplePts.length; bgG /= samplePts.length; bgB /= samplePts.length;

    const gray = new Float32Array(w * h);
    const skin = new Float32Array(w * h);
    const edge = new Float32Array(w * h);

    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      gray[i] = y;

      const dCb = (cb - 103) / 22;
      const dCr = (cr - 152) / 21;
      let s = Math.exp(-0.5 * (dCb * dCb + dCr * dCr));
      if (y < 28 || y > 246 || r < g - 12) s *= 0.25;

      const bgDist = Math.hypot(r - bgR, g - bgG, b - bgB);
      if (bgDist < 26) s *= (bgDist / 26) * 0.25;
      skin[i] = s;
    }

    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = gray[i + 1] - gray[i - 1];
        const gy = gray[i + w] - gray[i - w];
        edge[i] = Math.min(1, Math.hypot(gx, gy) / 65);
      }
    }

    const intSkin = buildIntegral(skin, w, h);
    const intEdge = buildIntegral(edge, w, h);
    const intDark = buildIntegral(gray, w, h);

    const minDim = Math.min(w, h);
    let bestScore = -1;
    let bestBox = null;

    for (let fScale = 0.22; fScale <= 0.72; fScale += 0.05) {
      const fw = Math.round(minDim * fScale);
      const fh = Math.round(fw * 1.24);
      if (fw < 16 || fh >= h - 2 || fw >= w - 2) continue;

      const step = Math.max(2, Math.round(fw * 0.08));
      for (let y = 2; y <= h - fh - 2; y += step) {
        for (let x = 2; x <= w - fw - 2; x += step) {
          const skinMean = rectSum(intSkin, w, x, y, fw, fh) / (fw * fh);
          if (skinMean < 0.22) continue;

          const ew = Math.max(1, Math.round(fw * 0.76));
          const eh = Math.max(1, Math.round(fh * 0.62));
          const edgeMean = rectSum(intEdge, w, x + Math.round(fw * 0.12), y + Math.round(fh * 0.22), ew, eh) / (ew * eh);
          if (edgeMean < 0.08) continue;

          const eyeY = y + Math.round(fh * 0.28);
          const eyeH = Math.max(2, Math.round(fh * 0.20));
          const cheekY = y + Math.round(fh * 0.48);
          const cheekH = Math.max(2, Math.round(fh * 0.16));
          const eyeX = x + Math.round(fw * 0.14);
          const eyeW = Math.max(4, Math.round(fw * 0.72));
          const eyeLum = rectSum(intDark, w, eyeX, eyeY, eyeW, eyeH) / (eyeW * eyeH);
          const cheekLum = rectSum(intDark, w, eyeX, cheekY, eyeW, cheekH) / (eyeW * cheekH);
          const eyeContrast = Math.max(0, Math.min(1, (cheekLum - eyeLum + 8) / 45));

          const cx = (x + fw / 2) / w;
          const cy = (y + fh / 2) / h;
          const centerPrior = Math.exp(-2.0 * ((cx - 0.5) ** 2 + (cy - 0.44) ** 2));
          const sizeScore = Math.pow(fScale, 0.35);

          const score = skinMean * (0.45 + 0.55 * Math.min(1, edgeMean * 2.4)) * (0.65 + 0.35 * eyeContrast) * (0.72 + 0.28 * centerPrior) * sizeScore;
          if (score > bestScore) {
            bestScore = score;
            bestBox = { x, y, fw, fh };
          }
        }
      }
    }

    if (!bestBox) {
      return { landmarks: defaultLandmarks(), detectedBy: 'Posición estándar' };
    }

    const { x: bx, y: by, fw, fh } = bestBox;
    const rad = Math.max(1, Math.round(fw * 0.045));

    function findDarkFeature(rx0, rx1, ry0, ry1, preferY) {
      const x0 = Math.max(rad, Math.round(bx + fw * rx0));
      const x1 = Math.min(w - 1 - rad, Math.round(bx + fw * rx1));
      const y0 = Math.max(rad, Math.round(by + fh * ry0));
      const y1 = Math.min(h - 1 - rad, Math.round(by + fh * ry1));
      let best = { score: -1e9, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };

      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const patch = rectSum(intDark, w, px - rad, py - rad, rad * 2 + 1, rad * 2 + 1) / ((rad * 2 + 1) ** 2);
          const eVal = edge[py * w + px];
          const yNorm = (py - by) / fh;
          const yPenalty = Math.abs(yNorm - preferY) * 35;
          const sc = (255 - patch) + eVal * 55 - yPenalty;
          if (sc > best.score) best = { score: sc, x: px, y: py };
        }
      }
      return { x: best.x / w, y: best.y / h };
    }

    const lEye = findDarkFeature(0.18, 0.44, 0.30, 0.50, 0.41);
    const rEye = findDarkFeature(0.56, 0.82, 0.30, 0.50, 0.41);

    if (Math.abs(lEye.y - rEye.y) > (fh / h) * 0.12) {
      const avgY = (lEye.y + rEye.y) / 2;
      lEye.y = avgY;
      rEye.y = avgY;
    }

    const eyeDist = Math.hypot(rEye.x - lEye.x, rEye.y - lEye.y);
    const eyeMidX = (lEye.x + rEye.x) / 2;
    const eyeMidY = (lEye.y + rEye.y) / 2;

    const priorMouthY = eyeMidY + eyeDist * (srcCanvas.width / srcCanvas.height) * 1.05;
    const mx0 = Math.max(2, Math.round((eyeMidX - eyeDist * 0.45) * w));
    const mx1 = Math.min(w - 3, Math.round((eyeMidX + eyeDist * 0.45) * w));
    const my0 = Math.max(2, Math.round((priorMouthY - eyeDist * 0.35) * h));
    const my1 = Math.min(h - 3, Math.round((priorMouthY + eyeDist * 0.35) * h));
    let bestMouth = { score: -1e9, x: eyeMidX * w, y: priorMouthY * h };
    for (let py = my0; py <= my1; py++) {
      for (let px = mx0; px <= mx1; px++) {
        const i = py * w + px;
        const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const gy = Math.abs(gray[(py + 1) * w + px] - gray[(py - 1) * w + px]);
        const distPenalty = Math.hypot((px / w) - eyeMidX, (py / h) - priorMouthY) * 120;
        const sc = (cr - 140) * 1.8 + gy * 1.15 - distPenalty;
        if (sc > bestMouth.score) bestMouth = { score: sc, x: px, y: py };
      }
    }
    const mouth = {
      x: (bestMouth.x / w) * 0.45 + eyeMidX * 0.55,
      y: (bestMouth.y / h) * 0.50 + priorMouthY * 0.50,
    };

    return {
      landmarks: {
        leftEye: clampPt(lEye),
        rightEye: clampPt(rEye),
        mouth: clampPt(mouth),
      },
      detectedBy: 'Auto-detectada',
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
    const x1 = Math.max(0, x);
    const y1 = Math.max(0, y);
    const x2 = Math.min(w, x + rw);
    const y2 = Math.min(intImg.length / iw - 1, y + rh);
    if (x2 <= x1 || y2 <= y1) return 0;
    return intImg[y2 * iw + x2] - intImg[y1 * iw + x2] - intImg[y2 * iw + x1] + intImg[y1 * iw + x1];
  }

  // ------------------------------------------------------------------
  // 3. FACE SWAP ENGINE (3-Pt Affine + Anatomical Mask + CIE-LAB + Multi-Band)
  // ------------------------------------------------------------------
  function solveAffine3Pt(d1, d2, d3, s1, s2, s3) {
    const det = (d2.x - d1.x) * (d3.y - d1.y) - (d2.y - d1.y) * (d3.x - d1.x);
    if (Math.abs(det) < 1e-5) {
      return { a: 1, b: 0, c: s1.x - d1.x, d: 0, e: 1, f: s1.y - d1.y };
    }
    const invDet = 1 / det;
    const dx1 = d2.x - d1.x, dy1 = d2.y - d1.y;
    const dx2 = d3.x - d1.x, dy2 = d3.y - d1.y;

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

  function getFaceFrame(lm, w, h) {
    const L = { x: lm.leftEye.x * w, y: lm.leftEye.y * h };
    const R = { x: lm.rightEye.x * w, y: lm.rightEye.y * h };
    const M = { x: lm.mouth.x * w, y: lm.mouth.y * h };
    const E = { x: (L.x + R.x) * 0.5, y: (L.y + R.y) * 0.5 };
    const dx = R.x - L.x;
    const dy = R.y - L.y;
    const eyeDist = Math.max(12, Math.hypot(dx, dy));
    const ux = dx / eyeDist;
    const uy = dy / eyeDist;
    let nx = -uy;
    let ny = ux;
    const dotM = (M.x - E.x) * nx + (M.y - E.y) * ny;
    if (dotM < 0) { nx = -nx; ny = -ny; }
    const emDist = Math.max(eyeDist * 0.62, Math.abs(dotM));
    return { L, R, M, E, ux, uy, nx, ny, eyeDist, emDist };
  }

  function anatomicalMaskDistance(x, y, frame, maskScale) {
    const px = x - frame.E.x;
    const py = y - frame.E.y;
    const u = (px * frame.ux + py * frame.uy) / frame.eyeDist;
    const v = (px * frame.nx + py * frame.ny) / frame.emDist;

    const vc = v - 0.36;
    const taper = v > 0.22
      ? Math.max(0.54, 1.0 - 0.30 * (v - 0.22))
      : (1.0 - 0.10 * Math.max(0, -v));

    const rx = 0.96 * maskScale * taper;
    const ry = (vc < 0 ? 0.92 : 1.08) * maskScale;
    return Math.pow(Math.pow(Math.abs(u / rx), 2.15) + Math.pow(Math.abs(vc / ry), 2.15), 1 / 2.15);
  }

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

  function performFaceSwap(srcPhoto, dstPhoto, params) {
    const dstW = dstPhoto.w, dstH = dstPhoto.h;
    const srcW = srcPhoto.w, srcH = srcPhoto.h;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = dstW;
    outCanvas.height = dstH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    outCtx.drawImage(dstPhoto.canvas, 0, 0);

    const sLM = params.flip
      ? {
          leftEye:  { x: 1 - srcPhoto.landmarks.rightEye.x, y: srcPhoto.landmarks.rightEye.y },
          rightEye: { x: 1 - srcPhoto.landmarks.leftEye.x,  y: srcPhoto.landmarks.leftEye.y },
          mouth:    { x: 1 - srcPhoto.landmarks.mouth.x,    y: srcPhoto.landmarks.mouth.y },
        }
      : srcPhoto.landmarks;

    const dFrame = getFaceFrame(dstPhoto.landmarks, dstW, dstH);
    const sPt1 = { x: sLM.leftEye.x * srcW,  y: sLM.leftEye.y * srcH };
    const sPt2 = { x: sLM.rightEye.x * srcW, y: sLM.rightEye.y * srcH };
    const sPt3 = { x: sLM.mouth.x * srcW,    y: sLM.mouth.y * srcH };

    const M = solveAffine3Pt(dFrame.L, dFrame.R, dFrame.M, sPt1, sPt2, sPt3);

    const faceSpan = Math.max(dFrame.eyeDist * 1.45, dFrame.emDist * 1.65) * params.maskScale;
    const pad = Math.round(faceSpan * 0.55) + 28;
    const cx = dFrame.E.x + dFrame.nx * dFrame.emDist * 0.36;
    const cy = dFrame.E.y + dFrame.ny * dFrame.emDist * 0.36;

    const rx0 = Math.max(0, Math.floor(cx - faceSpan - pad));
    const ry0 = Math.max(0, Math.floor(cy - faceSpan - pad));
    const rx1 = Math.min(dstW, Math.ceil(cx + faceSpan + pad));
    const ry1 = Math.min(dstH, Math.ceil(cy + faceSpan + pad));
    const rw = rx1 - rx0;
    const rh = ry1 - ry0;
    if (rw < 8 || rh < 8) return outCanvas;

    const dstImgData = outCtx.getImageData(rx0, ry0, rw, rh);
    const dstPx = dstImgData.data;
    const srcPx = srcPhoto.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, srcW, srcH).data;

    const n = rw * rh;
    const srcR = new Float32Array(n), srcG = new Float32Array(n), srcB = new Float32Array(n);
    const dstR = new Float32Array(n), dstG = new Float32Array(n), dstB = new Float32Array(n);
    const coreMask = new Float32Array(n), hardMask = new Float32Array(n);

    const featherWidth = 0.14 + params.feather * 0.38;

    for (let y = 0; y < rh; y++) {
      const wy = ry0 + y;
      for (let x = 0; x < rw; x++) {
        const wx = rx0 + x;
        const idx = y * rw + x;
        const pIdx = idx * 4;

        dstR[idx] = dstPx[pIdx];
        dstG[idx] = dstPx[pIdx + 1];
        dstB[idx] = dstPx[pIdx + 2];

        const dist = anatomicalMaskDistance(wx, wy, dFrame, params.maskScale);
        coreMask[idx] = 1 - smoothstep(1 - featherWidth, 1.0, dist);
        hardMask[idx] = 1 - smoothstep(0.84, 1.0, dist);

        let sx = M.a * wx + M.b * wy + M.c;
        let sy = M.d * wx + M.e * wy + M.f;
        if (params.flip) sx = (srcW - 1) - sx;

        sx = Math.max(0, Math.min(srcW - 1.001, sx));
        sy = Math.max(0, Math.min(srcH - 1.001, sy));

        const x0 = sx | 0, y0 = sy | 0;
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * srcW + x0) * 4;
        const i10 = i00 + 4, i01 = i00 + srcW * 4, i11 = i01 + 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;

        srcR[idx] = srcPx[i00]     * w00 + srcPx[i10]     * w10 + srcPx[i01]     * w01 + srcPx[i11]     * w11;
        srcG[idx] = srcPx[i00 + 1] * w00 + srcPx[i10 + 1] * w10 + srcPx[i01 + 1] * w01 + srcPx[i11 + 1] * w11;
        srcB[idx] = srcPx[i00 + 2] * w00 + srcPx[i10 + 2] * w10 + srcPx[i01 + 2] * w01 + srcPx[i11 + 2] * w11;
      }
    }

    if (params.colorMatch > 0.001 || params.brightness !== 0) {
      const sLab = new Float32Array(n * 3);
      const dLab = new Float32Array(n * 3);
      let wSum = 0, smL = 0, smA = 0, smB = 0, dmL = 0, dmA = 0, dmB = 0;

      for (let i = 0; i < n; i++) {
        const wMask = coreMask[i];
        if (wMask <= 0.005) continue;
        const o = i * 3;
        rgbToLab(srcR[i], srcG[i], srcB[i], sLab, o);
        rgbToLab(dstR[i], dstG[i], dstB[i], dLab, o);
        if (wMask > 0.35) {
          wSum += wMask;
          smL += sLab[o] * wMask; smA += sLab[o + 1] * wMask; smB += sLab[o + 2] * wMask;
          dmL += dLab[o] * wMask; dmA += dLab[o + 1] * wMask; dmB += dLab[o + 2] * wMask;
        }
      }

      if (wSum > 10) {
        smL /= wSum; smA /= wSum; smB /= wSum;
        dmL /= wSum; dmA /= wSum; dmB /= wSum;

        let svL = 0, svA = 0, svB = 0, dvL = 0, dvA = 0, dvB = 0;
        for (let i = 0; i < n; i++) {
          const wMask = coreMask[i];
          if (wMask <= 0.35) continue;
          const o = i * 3;
          svL += wMask * (sLab[o] - smL) ** 2;
          svA += wMask * (sLab[o + 1] - smA) ** 2;
          svB += wMask * (sLab[o + 2] - smB) ** 2;
          dvL += wMask * (dLab[o] - dmL) ** 2;
          dvA += wMask * (dLab[o + 1] - dmA) ** 2;
          dvB += wMask * (dLab[o + 2] - dmB) ** 2;
        }
        const rL = Math.max(0.68, Math.min(1.42, Math.sqrt(dvL / Math.max(1e-3, svL))));
        const rA = Math.max(0.65, Math.min(1.45, Math.sqrt(dvA / Math.max(1e-3, svA))));
        const rB = Math.max(0.65, Math.min(1.45, Math.sqrt(dvB / Math.max(1e-3, svB))));

        const cm = params.colorMatch;
        const br = params.brightness * 0.9;
        const tmpRgb = new Float32Array(3);

        for (let i = 0; i < n; i++) {
          if (coreMask[i] <= 0.005) continue;
          const o = i * 3;
          const tL = (sLab[o]     - smL) * rL + dmL;
          const tA = (sLab[o + 1] - smA) * rA + dmA;
          const tB = (sLab[o + 2] - smB) * rB + dmB;

          const nL = Math.max(0, Math.min(100, sLab[o] + (tL - sLab[o]) * cm + br));
          const nA = sLab[o + 1] + (tA - sLab[o + 1]) * cm;
          const nB = sLab[o + 2] + (tB - sLab[o + 2]) * cm;

          labToRgb(nL, nA, nB, tmpRgb, 0);
          srcR[i] = tmpRgb[0]; srcG[i] = tmpRgb[1]; srcB[i] = tmpRgb[2];
        }
      }
    }

    let outR, outG, outB;
    if (params.blendMode === 'multiband') {
      const preR = new Float32Array(n), preG = new Float32Array(n), preB = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const m = hardMask[i];
        preR[i] = dstR[i] + (srcR[i] - dstR[i]) * m;
        preG[i] = dstG[i] + (srcG[i] - dstG[i]) * m;
        preB[i] = dstB[i] + (srcB[i] - dstB[i]) * m;
      }

      const fwRef = Math.max(40, dFrame.eyeDist * 2.1 * params.maskScale);
      const fScale = 0.55 + params.feather * 1.1;
      const r1 = Math.max(2, Math.round(fwRef * 0.022));
      const r2 = Math.max(6, Math.round(fwRef * 0.062));
      const r3 = Math.max(14, Math.round(fwRef * 0.145));

      const m0 = gaussianBlurChannel(hardMask, rw, rh, Math.max(2, Math.round(fwRef * 0.022 * fScale)));
      const m1 = gaussianBlurChannel(hardMask, rw, rh, Math.max(5, Math.round(fwRef * 0.062 * fScale)));
      const m2 = gaussianBlurChannel(hardMask, rw, rh, Math.max(11, Math.round(fwRef * 0.130 * fScale)));
      const m3 = gaussianBlurChannel(hardMask, rw, rh, Math.max(18, Math.round(fwRef * 0.210 * fScale)));

      outR = multibandBlendChannel(preR, dstR, m0, m1, m2, m3, rw, rh, r1, r2, r3);
      outG = multibandBlendChannel(preG, dstG, m0, m1, m2, m3, rw, rh, r1, r2, r3);
      outB = multibandBlendChannel(preB, dstB, m0, m1, m2, m3, rw, rh, r1, r2, r3);
    } else {
      const fwRef = Math.max(40, dFrame.eyeDist * 2.0 * params.maskScale);
      const blurR = Math.max(2, Math.round(fwRef * (0.02 + params.feather * 0.09)));
      const mSoft = gaussianBlurChannel(coreMask, rw, rh, blurR);
      outR = new Float32Array(n); outG = new Float32Array(n); outB = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const m = mSoft[i];
        outR[i] = dstR[i] + (srcR[i] - dstR[i]) * m;
        outG[i] = dstG[i] + (srcG[i] - dstG[i]) * m;
        outB[i] = dstB[i] + (srcB[i] - dstB[i]) * m;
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
  // 4. INTERACTIVE ALIGNMENT CANVAS & TOUCH LOUPE
  // ------------------------------------------------------------------
  function drawAlignCanvas() {
    const photo = state.photos[state.editingPhoto];
    const canvas = el.alignCanvas;
    if (!photo) {
      canvas.classList.add('hidden');
      el.alignPlaceholder.classList.remove('hidden');
      el.detectStatus.textContent = '';
      return;
    }
    canvas.classList.remove('hidden');
    el.alignPlaceholder.classList.add('hidden');
    el.detectStatus.textContent = photo.detectedBy || '';

    canvas.width = photo.w;
    canvas.height = photo.h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, photo.w, photo.h);
    ctx.drawImage(photo.canvas, 0, 0);

    const frame = getFaceFrame(photo.landmarks, photo.w, photo.h);
    const primary = getCssVar('--primary', '#0f766e');
    const bg = getCssVar('--surface', '#ffffff');

    ctx.save();
    ctx.beginPath();
    const steps = 64;
    for (let i = 0; i <= steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const ry = (sa < 0 ? 0.92 : 1.08) * state.params.maskScale;
      const v = 0.36 + sa * ry;
      const taper = v > 0.22
        ? Math.max(0.54, 1.0 - 0.30 * (v - 0.22))
        : (1.0 - 0.10 * Math.max(0, -v));
      const u = ca * 0.96 * state.params.maskScale * taper;
      const px = frame.E.x + u * frame.eyeDist * frame.ux + v * frame.emDist * frame.nx;
      const py = frame.E.y + u * frame.eyeDist * frame.uy + v * frame.emDist * frame.ny;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = primary + '22';
    ctx.fill();
    ctx.lineWidth = Math.max(2, photo.w * 0.004);
    ctx.setLineDash([Math.max(6, photo.w * 0.015), Math.max(4, photo.w * 0.01)]);
    ctx.strokeStyle = primary;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(frame.L.x, frame.L.y);
    ctx.lineTo(frame.R.x, frame.R.y);
    ctx.lineTo(frame.M.x, frame.M.y);
    ctx.closePath();
    ctx.strokeStyle = primary + '99';
    ctx.lineWidth = Math.max(1.5, photo.w * 0.003);
    ctx.stroke();
    ctx.restore();

    const rHandle = Math.max(12, Math.min(22, photo.w * 0.028));
    const pts = [
      { key: 'leftEye',  pt: frame.L, label: 'I' },
      { key: 'rightEye', pt: frame.R, label: 'D' },
      { key: 'mouth',    pt: frame.M, label: 'B' },
    ];
    for (const item of pts) {
      const active = state.drag.active && state.drag.target === item.key;
      const r = active ? rHandle * 1.18 : rHandle;
      ctx.save();
      ctx.beginPath();
      ctx.arc(item.pt.x, item.pt.y, r + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(item.pt.x, item.pt.y, r, 0, Math.PI * 2);
      ctx.fillStyle = primary;
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.round(r * 1.05)}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, item.pt.x, item.pt.y + 0.5);
      ctx.restore();
    }
  }

  function drawLoupe(normPt, clientX, clientY) {
    const photo = state.photos[state.editingPhoto];
    if (!photo) return;
    const loupe = el.loupeCanvas;
    const wrapRect = el.alignCanvas.parentElement.getBoundingClientRect();
    const lx = Math.max(8, Math.min(wrapRect.width - 104, clientX - wrapRect.left - 48));
    const ly = Math.max(8, clientY - wrapRect.top - 124);
    loupe.style.left = `${lx}px`;
    loupe.style.top = `${ly}px`;
    loupe.classList.remove('hidden');

    const lctx = loupe.getContext('2d');
    const size = loupe.width;
    const srcRadius = (size / 2) / 2.6;
    const sx = normPt.x * photo.w;
    const sy = normPt.y * photo.h;

    lctx.clearRect(0, 0, size, size);
    lctx.drawImage(photo.canvas, sx - srcRadius, sy - srcRadius, srcRadius * 2, srcRadius * 2, 0, 0, size, size);

    lctx.strokeStyle = getCssVar('--primary', '#0f766e');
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
    ev.preventDefault();
    el.alignCanvas.setPointerCapture(ev.pointerId);

    const norm = canvasEventToNorm(ev);
    const rect = el.alignCanvas.getBoundingClientRect();
    const pxX = norm.x * rect.width;
    const pxY = norm.y * rect.height;

    let hit = null, bestDist = 36;
    for (const k of ['leftEye', 'rightEye', 'mouth']) {
      const pt = photo.landmarks[k];
      const d = Math.hypot(pt.x * rect.width - pxX, pt.y * rect.height - pxY);
      if (d < bestDist) { bestDist = d; hit = k; }
    }
    if (!hit) {
      const frame = getFaceFrame(photo.landmarks, photo.w, photo.h);
      if (anatomicalMaskDistance(norm.x * photo.w, norm.y * photo.h, frame, state.params.maskScale) <= 1.25) {
        hit = 'all';
      }
    }
    if (hit) {
      state.drag = {
        active: true,
        target: hit,
        pointerId: ev.pointerId,
        startNorm: norm,
        origLandmarks: {
          leftEye:  { ...photo.landmarks.leftEye },
          rightEye: { ...photo.landmarks.rightEye },
          mouth:    { ...photo.landmarks.mouth },
        },
      };
      if (hit !== 'all') drawLoupe(photo.landmarks[hit], ev.clientX, ev.clientY);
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
      const dx = norm.x - state.drag.startNorm.x;
      const dy = norm.y - state.drag.startNorm.y;
      for (const k of ['leftEye', 'rightEye', 'mouth']) {
        photo.landmarks[k] = clampPt({
          x: state.drag.origLandmarks[k].x + dx,
          y: state.drag.origLandmarks[k].y + dy,
        });
      }
    } else {
      photo.landmarks[state.drag.target] = clampPt(norm);
      drawLoupe(photo.landmarks[state.drag.target], ev.clientX, ev.clientY);
    }
    photo.detectedBy = 'Ajuste manual';
    drawAlignCanvas();
  });

  function endAlignDrag(ev) {
    if (!state.drag.active) return;
    if (ev && ev.pointerId !== state.drag.pointerId) return;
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
  // 5. RESULT RENDERING & COMPARE SLIDER
  // ------------------------------------------------------------------
  let swapRaf = null;
  function scheduleSwapRender() {
    if (swapRaf) cancelAnimationFrame(swapRaf);
    el.processingBadge.classList.remove('hidden');
    swapRaf = requestAnimationFrame(() => {
      swapRaf = null;
      runSwapAndDisplay();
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
  // 6. UI SYNC & FILE / CAMERA INPUTS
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

  async function loadPhotoIntoSlot(slot, src, presetLandmarks = null) {
    try {
      const img = await loadImageElement(src);
      const { canvas, w, h } = imageToWorkCanvas(img);

      const detected = presetLandmarks
        ? { landmarks: presetLandmarks, detectedBy: 'Demo calibrada' }
        : await detectFaceLandmarks(canvas);

      state.photos[slot] = { canvas, w, h, landmarks: detected.landmarks, detectedBy: detected.detectedBy };

      const thumb = slot === 'A' ? el.thumbA : el.thumbB;
      const empty = slot === 'A' ? el.emptyA : el.emptyB;
      const hint  = slot === 'A' ? el.changeHintA : el.changeHintB;
      thumb.src = canvas.toDataURL('image/jpeg', 0.8);
      thumb.classList.remove('hidden');
      empty.classList.add('hidden');
      hint.classList.remove('hidden');

      state.editingPhoto = slot;
      state.results.AtoB = null;
      state.results.BtoA = null;
      syncUI();

      if (state.activeTab === 'result' && state.photos.A && state.photos.B) {
        scheduleSwapRender();
      }
    } catch (_) {
      showToast('No se pudo abrir esta imagen. Prueba con JPG o PNG.');
    }
  }

  async function loadBlobIntoSlot(slot, blob) {
    if (!blob) return;
    let objectUrl = null;
    try {
      objectUrl = URL.createObjectURL(blob);
      await loadPhotoIntoSlot(slot, objectUrl);
      return;
    } catch (_) {
      // fallback to FileReader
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
  let camTargetSlot = 'A';
  let camFacing = 'user';
  let camStream = null;

  function stopCamera() {
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    el.camVideo.srcObject = null;
  }

  async function startCamera(slot) {
    camTargetSlot = slot;
    el.camModalTitle.textContent = `Cámara · Foto ${slot}`;
    stopCamera();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('Tu navegador no permite cámara en vivo. Usa Galería.');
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

  document.querySelectorAll('.cam-slot-btn').forEach((btn) => {
    btn.addEventListener('click', () => startCamera(btn.dataset.cam));
  });
  el.btnFlipCam.addEventListener('click', () => {
    camFacing = camFacing === 'user' ? 'environment' : 'user';
    startCamera(camTargetSlot);
  });
  el.btnCloseCam.addEventListener('click', () => {
    stopCamera();
    el.cameraModal.classList.add('hidden');
  });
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
    await loadPhotoIntoSlot('A', 'demo-a.jpg', {
      leftEye:  { x: 0.421, y: 0.369 },
      rightEye: { x: 0.576, y: 0.367 },
      mouth:    { x: 0.500, y: 0.535 },
    });
    await loadPhotoIntoSlot('B', 'demo-b.jpg', {
      leftEye:  { x: 0.417, y: 0.340 },
      rightEye: { x: 0.564, y: 0.338 },
      mouth:    { x: 0.500, y: 0.488 },
    });
    state.activeTab = 'result';
    state.compareOn = true;
    state.comparePos = 0.46;
    syncUI();
    scheduleSwapRender();
    showToast('Ejemplo cargado · desliza para comparar');
  }
  el.btnDemo.addEventListener('click', loadDemoPhotos);
  el.btnDemoEmpty.addEventListener('click', loadDemoPhotos);

  el.btnReset.addEventListener('click', () => {
    state.photos.A = null;
    state.photos.B = null;
    state.results.AtoB = null;
    state.results.BtoA = null;
    state.activeTab = 'align';
    state.compareOn = false;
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

  el.btnAutoDetect.addEventListener('click', async () => {
    const photo = state.photos[state.editingPhoto];
    if (!photo) return;
    const res = await detectFaceLandmarks(photo.canvas);
    photo.landmarks = res.landmarks;
    photo.detectedBy = res.detectedBy;
    state.results.AtoB = null;
    state.results.BtoA = null;
    drawAlignCanvas();
    showToast('Puntos detectados en Foto ' + state.editingPhoto);
  });

  el.btnCenterFace.addEventListener('click', () => {
    const photo = state.photos[state.editingPhoto];
    if (!photo) return;
    photo.landmarks = defaultLandmarks();
    photo.detectedBy = 'Centrado';
    state.results.AtoB = null;
    state.results.BtoA = null;
    drawAlignCanvas();
  });

  document.querySelectorAll('.dview-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.doubleView = btn.dataset.dview;
      syncUI();
      renderResultView();
    });
  });

  el.btnToggleCompare.addEventListener('click', () => {
    state.compareOn = !state.compareOn;
    syncUI();
    renderResultView();
  });

  document.querySelectorAll('.bmode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.params.blendMode = btn.dataset.bmode;
      syncUI();
      scheduleSwapRender();
    });
  });

  function bindSlider(input, readout, apply, format) {
    input.addEventListener('input', () => {
      apply(input.value);
      readout.textContent = format(input.value);
      if (state.activeTab === 'result') scheduleSwapRender();
      else drawAlignCanvas();
    });
  }
  bindSlider(el.rngColor,   el.valColor,   (v) => { state.params.colorMatch = Number(v) / 100; }, (v) => `${v}%`);
  bindSlider(el.rngFeather, el.valFeather, (v) => { state.params.feather    = Number(v) / 100; }, (v) => `${v}%`);
  bindSlider(el.rngScale,   el.valScale,   (v) => { state.params.maskScale  = Number(v) / 100; }, (v) => `${v}%`);
  bindSlider(el.rngOpacity, el.valOpacity, (v) => { state.params.opacity    = Number(v) / 100; }, (v) => `${v}%`);
  bindSlider(el.rngBright,  el.valBright,  (v) => { state.params.brightness = Number(v); },       (v) => (Number(v) > 0 ? `+${v}` : `${v}`));

  el.chkFlip.addEventListener('change', () => {
    state.params.flip = el.chkFlip.checked;
    if (state.activeTab === 'result') scheduleSwapRender();
  });

  // Export / Save / Share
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
      a.download = `faceswap_${Date.now()}.png`;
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
      const file = new File([blob], 'faceswap.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'FaceSwap Studio' });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    openSaveModal();
  });

  el.btnSaveModal.addEventListener('click', openSaveModal);
  el.btnCloseModal.addEventListener('click', () => el.saveModal.classList.add('hidden'));
  el.saveModal.addEventListener('click', (ev) => {
    if (ev.target === el.saveModal) el.saveModal.classList.add('hidden');
  });

  syncUI();
})();
