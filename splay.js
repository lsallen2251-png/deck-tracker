// Reads a whole deck from one photo of a face-up splay (ribbon spread).
//
// 1. Find the spread: the bright band of card faces on a darker table.
// 2. Turn the photo so the spread runs left to right.
// 3. Find each card's left edge: long, straight up-and-down lines across the
//    spread. With 52 cards, it searches for the 52 edge positions that line
//    up best (dynamic programming), so a few uneven gaps are fine.
// 4. Each card shows a strip with its corner (rank + suit) at the top left.
//    That corner is compared with the cards the app has learned.
//
// Everything runs on the phone. No network.
(function (root) {
  'use strict';
  const ASPECT = 5 / 7; // card width / height (poker size)

  function loadFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Couldn\u2019t open that photo.'));
      img.src = url;
    });
  }

  function scaled(src, maxDim) {
    const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
    const s = Math.min(1, maxDim / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * s);
    c.height = Math.round(h0 * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function grayOf(canvas) {
    const { width: w, height: h } = canvas;
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    return { g, w, h };
  }

  function otsu(g) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < g.length; i++) hist[Math.min(255, g[i] | 0)]++;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let wB = 0, sB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (!wB) continue;
      const wF = g.length - wB;
      if (!wF) break;
      sB += t * hist[t];
      const between = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
      if (between > best) {
        best = between;
        th = t;
      }
    }
    return th;
  }

  // Direction of the spread: the long axis of the bright pixels.
  function spreadAngle({ g, w, h }, th) {
    let n = 0, mx = 0, my = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (g[y * w + x] > th) {
      n++;
      mx += x;
      my += y;
    }
    if (n < 50) return 0;
    mx /= n;
    my /= n;
    let cxx = 0, cyy = 0, cxy = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (g[y * w + x] > th) {
      const dx = x - mx, dy = y - my;
      cxx += dx * dx;
      cyy += dy * dy;
      cxy += dx * dy;
    }
    return 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  }

  function rotated(src, angle) {
    const w = src.width, h = src.height;
    const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
    const c = document.createElement('canvas');
    c.width = Math.round(w * cos + h * sin);
    c.height = Math.round(w * sin + h * cos);
    const x = c.getContext('2d');
    x.fillStyle = '#000';
    x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2);
    x.rotate(angle);
    x.drawImage(src, -w / 2, -h / 2);
    return c;
  }

  // Where the band of cards is, and an "edge strength" for every column.
  function geometry(gray) {
    const { g, w, h } = gray;
    const th = otsu(g);
    const rowFrac = new Float32Array(h);
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x++) if (g[y * w + x] > th) n++;
      rowFrac[y] = n / w;
    }
    let peak = 0;
    for (let y = 1; y < h; y++) if (rowFrac[y] > rowFrac[peak]) peak = y;
    const cut = rowFrac[peak] * 0.5;
    let y0 = peak, y1 = peak;
    while (y0 > 0 && rowFrac[y0 - 1] > cut) y0--;
    while (y1 < h - 1 && rowFrac[y1 + 1] > cut) y1++;
    const H = y1 - y0 + 1;
    const colFrac = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let y = y0; y <= y1; y++) if (g[y * w + x] > th) n++;
      colFrac[x] = n / H;
    }
    let L = 0, R = w - 1;
    while (L < w && colFrac[L] < 0.5) L++;
    while (R > L && colFrac[R] < 0.5) R--;
    // Edge strength: share of rows with a sharp left/right brightness change.
    const sig = new Float32Array(w);
    const ya = Math.round(y0 + 0.1 * H), yb = Math.round(y1 - 0.1 * H);
    for (let x = Math.max(1, L - 2); x <= Math.min(w - 2, R + 2); x++) {
      let n = 0;
      for (let y = ya; y <= yb; y++) if (Math.abs(g[y * w + x + 1] - g[y * w + x - 1]) > 14) n++;
      sig[x] = n / Math.max(1, yb - ya + 1);
    }
    return { w, h, y0, y1, H, L, R, sig };
  }

  // Best n left-edge positions: first near L, last card fully showing.
  function findEdges(sig, L, R, W, n) {
    const s = (R - W - L) / (n - 1);
    if (!(s >= 2)) return null;
    const gmin = Math.max(1, Math.floor(0.35 * s));
    const gmax = Math.max(gmin + 1, Math.ceil(2.6 * s));
    const len = R + 2;
    let prev = new Float32Array(len).fill(-Infinity);
    const back = new Int32Array(n * len).fill(-1);
    for (let x = L; x <= Math.min(R, L + Math.ceil(0.6 * s) + 1); x++) prev[x] = sig[x];
    for (let k = 1; k < n; k++) {
      const cur = new Float32Array(len).fill(-Infinity);
      for (let x = L + gmin; x <= R; x++) {
        let best = -Infinity, bx = -1;
        for (let g = gmin; g <= gmax; g++) {
          const px = x - g;
          if (px < L) break;
          if (prev[px] > best) {
            best = prev[px];
            bx = px;
          }
        }
        if (bx >= 0) {
          cur[x] = best + sig[x];
          back[k * len + x] = bx;
        }
      }
      prev = cur;
    }
    let end = -1;
    for (let x = Math.max(L, Math.floor(R - 1.3 * W)); x <= Math.min(R, Math.ceil(R - 0.7 * W)); x++) {
      if (end < 0 || prev[x] > prev[end]) end = x;
    }
    if (end < 0 || prev[end] === -Infinity) return null;
    const pos = new Array(n);
    pos[n - 1] = end;
    for (let k = n - 1; k > 0; k--) pos[k - 1] = back[k * len + pos[k]];
    if (pos.some((p) => p < 0)) return null;
    return { pos, score: prev[end] / n, step: s };
  }

  // Finds the spread and the cards in it. Returns the strip for each card,
  // top of the deck first (leftmost card in a face-up spread).
  function analyze(img, n = 52) {
    const base = scaled(img, 3000);
    const small0 = scaled(base, 1600);
    const g0 = grayOf(small0);
    const angle = -spreadAngle(g0, otsu(g0.g));
    const turned = rotated(base, angle);
    const small = scaled(turned, 1600);
    const geo = geometry(grayOf(small));
    const W = geo.H * ASPECT;
    if (geo.H < 20 || geo.R - geo.L < 2 * W) {
      throw new Error('I couldn\u2019t find a spread in that photo. Lay the cards on a dark surface and fill the picture with the spread.');
    }
    // The spread can be photographed either way round: try both, keep the
    // one whose card edges line up best.
    const a = findEdges(geo.sig, geo.L, geo.R, W, n);
    const rsig = geo.sig.slice().reverse();
    const b = findEdges(rsig, geo.w - 1 - geo.R, geo.w - 1 - geo.L, W, n);
    if (!a && !b) throw new Error('The cards are too close together to tell apart. Spread them a little wider so every corner shows.');
    const flip = !a || (b && b.score > a.score);
    const found = flip ? b : a;
    let canvas = turned;
    let y0 = geo.y0;
    if (flip) {
      canvas = rotated(turned, Math.PI);
      y0 = geo.h - 1 - geo.y1;
    }
    const k = canvas.width / geo.w;
    const strips = found.pos.map((p, i) => ({
      x: p * k,
      y: y0 * k,
      w: W * k,
      h: geo.H * k,
      vis: i < n - 1 ? (found.pos[i + 1] - p) / W : 1,
    }));
    return { canvas, strips, edgeScore: found.score };
  }

  const SHIFTS = [-2, 0, 2];
  // Corner readings for one strip, ready to compare with any card.
  function stripReading(canvas, s) {
    const img = Vision.grabRaw(canvas, s);
    const visW = s.vis * Vision.W;
    const views = [];
    for (const dy of SHIFTS) for (const dx of SHIFTS) {
      const m = Vision.visibleCols(visW, dx);
      if (m >= 2) views.push({ c: Vision.cornerRaw(img, dx, dy), m });
    }
    return { img, visW, views, r: Vision.cornerRedness(img, visW) };
  }

  function scoreStrip(rd, templates) {
    const out = new Float32Array(52).fill(-2);
    for (const id in templates) {
      for (const t of templates[id]) {
        let best = -2;
        for (const v of rd.views) {
          const m = Math.min(v.m, t.m || Vision.COW);
          const c = Vision.subCorr(v.c, t.c, m);
          if (c > best) best = c;
        }
        const s = best - 0.8 * Math.abs(rd.r - t.r);
        if (s > out[id]) out[id] = s;
      }
    }
    return out;
  }

  // A corner-only fingerprint for teaching from a splay.
  function stripTemplate(rd) {
    return { c: Vision.quant(Vision.cornerRaw(rd.img, 0, 0)), w: null, r: rd.r, m: Vision.visibleCols(rd.visW, 0) };
  }

  root.Splay = { loadFile, analyze, stripReading, scoreStrip, stripTemplate };
})(window);
