// Offline card recognition. No network, no downloaded model.
//
// You teach it your own deck once: it stores a small "fingerprint" of each
// card (the rank/suit corner, a low-res picture of the whole face, and how
// red the ink is). Later it compares each card you show against those
// fingerprints and picks the closest. Fingerprints are kept in this
// browser's local storage.
(function (root) {
  'use strict';
  const W = 100;
  const H = 140; // card is normalised to 100x140 (5:7)
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const small = document.createElement('canvas');
  small.width = 20;
  small.height = 28;
  const sctx = small.getContext('2d', { willReadFrequently: true });

  // Corner region (rank + suit index) in the normalised card.
  const CX = 4, CY = 4, CW = 24, CH = 40, COW = 12, COH = 20;
  const SHIFTS = [-4, -2, 0, 2, 4];

  // Card-shaped guide box, centred, 80% of the frame height.
  function guideRect(vw, vh) {
    let h = Math.round(vh * 0.8);
    let w = Math.round((h * 5) / 7);
    if (w > vw * 0.9) {
      w = Math.round(vw * 0.9);
      h = Math.round((w * 7) / 5);
    }
    return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2), w, h };
  }

  function fromRGBA(d) {
    const n = W * H;
    const img = { gray: new Float32Array(n), r: new Uint8Array(n), g: new Uint8Array(n), b: new Uint8Array(n) };
    for (let i = 0; i < n; i++) {
      const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2];
      img.r[i] = r;
      img.g[i] = g;
      img.b[i] = b;
      img.gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
    return img;
  }

  function grab(source, rect) {
    const r = findCard(source, rect) || rect;
    ctx.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, W, H);
    return fromRGBA(ctx.getImageData(0, 0, W, H).data);
  }

  // Find the card's edges inside the guide box, so the card is cropped the
  // same way however near or far it is held. The card face is the bright
  // part: rows and columns that are mostly bright belong to the card.
  // Returns a rect in source pixels, or null to just use the guide box.
  const fcv = document.createElement('canvas');
  const AW = 120, AH = 168;
  fcv.width = AW;
  fcv.height = AH;
  const fctx = fcv.getContext('2d', { willReadFrequently: true });
  function findCard(source, rect) {
    // Look a little beyond the guide box in case the card spills over it.
    const sw = source.videoWidth || source.width, sh = source.videoHeight || source.height;
    const mx = rect.w * 0.08, my = rect.h * 0.08;
    const area = {
      x: Math.max(0, rect.x - mx), y: Math.max(0, rect.y - my),
      w: Math.min(sw, rect.x + rect.w + mx) - Math.max(0, rect.x - mx),
      h: Math.min(sh, rect.y + rect.h + my) - Math.max(0, rect.y - my),
    };
    fctx.drawImage(source, area.x, area.y, area.w, area.h, 0, 0, AW, AH);
    const d = fctx.getImageData(0, 0, AW, AH).data;
    const g = new Float32Array(AW * AH);
    const hist = new Uint32Array(256);
    for (let i = 0; i < g.length; i++) {
      g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
      hist[g[i] | 0]++;
    }
    // Otsu threshold between "card white" and everything else.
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
    const colOk = (x) => {
      let n = 0;
      for (let y = 0; y < AH; y++) if (g[y * AW + x] > th) n++;
      return n / AH > 0.45;
    };
    const rowOk = (y) => {
      let n = 0;
      for (let x = 0; x < AW; x++) if (g[y * AW + x] > th) n++;
      return n / AW > 0.45;
    };
    let x0 = 0, x1 = AW - 1, y0 = 0, y1 = AH - 1;
    while (x0 < AW && !colOk(x0)) x0++;
    while (x1 > x0 && !colOk(x1)) x1--;
    while (y0 < AH && !rowOk(y0)) y0++;
    while (y1 > y0 && !rowOk(y1)) y1--;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    const aspect = bw / bh;
    // Only trust it if it looks like a card of a sensible size.
    if (bw < AW * 0.45 || bh < AH * 0.45 || aspect < 0.55 || aspect > 0.9) return null;
    const sx = area.w / AW, sy = area.h / AH;
    return { x: area.x + x0 * sx, y: area.y + y0 * sy, w: bw * sx, h: bh * sy };
  }

  // Reversing a row-major image is a 180 degree rotation.
  function rotate180(img) {
    return {
      gray: img.gray.slice().reverse(),
      r: img.r.slice().reverse(),
      g: img.g.slice().reverse(),
      b: img.b.slice().reverse(),
    };
  }

  // Average-pool a region of the gray image down to ow x oh.
  function pool(gray, x0, y0, w, h, ow, oh) {
    const out = new Float32Array(ow * oh);
    for (let j = 0; j < oh; j++) {
      const ya = y0 + Math.floor((j * h) / oh);
      const yb = Math.max(ya + 1, y0 + Math.floor(((j + 1) * h) / oh));
      for (let i = 0; i < ow; i++) {
        const xa = x0 + Math.floor((i * w) / ow);
        const xb = Math.max(xa + 1, x0 + Math.floor(((i + 1) * w) / ow));
        let s = 0, c = 0;
        for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
          s += gray[y * W + x];
          c++;
        }
        out[j * ow + i] = s / c;
      }
    }
    return out;
  }

  // Normalise to zero mean / unit spread and pack into bytes. Makes matching
  // ignore overall brightness and contrast.
  function quant(a) {
    let m = 0;
    for (let i = 0; i < a.length; i++) m += a[i];
    m /= a.length;
    let v = 0;
    for (let i = 0; i < a.length; i++) v += (a[i] - m) ** 2;
    const sd = Math.sqrt(v / a.length) || 1;
    const q = new Int8Array(a.length);
    for (let i = 0; i < a.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(((a[i] - m) / sd) * 25)));
    return q;
  }

  // Share of the corner's ink that is red (0 = black suit, ~1 = red suit).
  function redness(img, x0, y0, w, h) {
    let sum = 0, cnt = 0;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) sum += img.gray[y * W + x];
    const mean = sum / (w * h);
    let ink = 0, red = 0;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const i = y * W + x;
      if (img.gray[i] < mean - 25) {
        ink++;
        if (img.r[i] - Math.max(img.g[i], img.b[i]) > 40) red++;
      }
      cnt++;
    }
    return ink < 8 ? 0.5 : red / ink;
  }

  // The card face is compared inside an inset frame, so the frame can be
  // nudged and resized a little to line up with a card held off-centre.
  const FX = 4, FY = 4, FW = W - 8, FH = H - 8;
  const SCALES = [0.96, 1, 1.04];

  function view(img, dx, dy, s) {
    const fw = Math.round(FW * s), fh = Math.round(FH * s);
    const fx = Math.max(0, Math.min(W - fw, Math.round(W / 2 - fw / 2 + dx)));
    const fy = Math.max(0, Math.min(H - fh, Math.round(H / 2 - fh / 2 + dy)));
    const cw = Math.round(CW * s), ch = Math.round(CH * s);
    const cx = Math.round(fx + (CX - FX) * s), cy = Math.round(fy + (CY - FY) * s);
    return {
      c: quant(pool(img.gray, cx, cy, cw, ch, COW, COH)),
      w: quant(pool(img.gray, fx, fy, fw, fh, 20, 28)),
    };
  }

  function tplFeatures(img) {
    return { ...view(img, 0, 0, 1), r: redness(img, CX, CY, CW, CH) };
  }

  // Fingerprints for teaching: the card as held, and upside down.
  function makeTemplates(img) {
    return [tplFeatures(img), tplFeatures(rotate180(img))];
  }

  // What we compare when reading: the card at a few small offsets and sizes,
  // so a card held slightly off-centre or at a different distance still
  // lines up.
  function makeQuery(img) {
    const views = [];
    for (const s of SCALES) for (const dy of SHIFTS) for (const dx of SHIFTS) views.push(view(img, dx, dy, s));
    return { views, r: redness(img, CX, CY, CW, CH) };
  }

  function corr(a, b) {
    let s = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      s += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    return na && nb ? s / Math.sqrt(na * nb) : 0;
  }

  function scoreOne(q, t) {
    let best = -2;
    for (const v of q.views) {
      // Cards learned from a splay photo only have their corner strip.
      const s = t.w ? 0.55 * corr(v.c, t.c) + 0.45 * corr(v.w, t.w) : subCorr(v.c, t.c, t.m || COW);
      if (s > best) best = s;
    }
    return best - 0.8 * Math.abs(q.r - t.r);
  }

  // Correlation using only the first m columns of two corner grids (the part
  // of a card's corner that shows in a splay).
  function subCorr(a, b, m) {
    let n = 0, sa = 0, sb = 0;
    for (let r = 0; r < COH; r++) for (let c = 0; c < m; c++) {
      const i = r * COW + c;
      sa += a[i];
      sb += b[i];
      n++;
    }
    if (!n) return 0;
    const ma = sa / n, mb = sb / n;
    let cov = 0, va = 0, vb = 0;
    for (let r = 0; r < COH; r++) for (let c = 0; c < m; c++) {
      const i = r * COW + c;
      const x = a[i] - ma, y = b[i] - mb;
      cov += x * y;
      va += x * x;
      vb += y * y;
    }
    return va && vb ? cov / Math.sqrt(va * vb) : 0;
  }

  // A small JPEG picture of the card in the box, for keeping on the phone.
  const snap = document.createElement('canvas');
  snap.width = 240;
  snap.height = 336;
  function snapshot(source, rect) {
    const r = findCard(source, rect) || rect;
    const x = snap.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, snap.width, snap.height);
    x.drawImage(source, r.x, r.y, r.w, r.h, 0, 0, snap.width, snap.height);
    return snap.toDataURL('image/jpeg', 0.8);
  }

  // ---- helpers for reading a splay photo (splay.js) ----
  // Card cut out of a photo exactly as given (no edge finding).
  function grabRaw(source, rect) {
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, W, H);
    return fromRGBA(ctx.getImageData(0, 0, W, H).data);
  }
  // Corner grid, nudged by dx/dy (card pixels).
  const cornerRaw = (img, dx, dy) => pool(img.gray, CX + dx, CY + dy, CW, CH, COW, COH);
  // How many corner columns are uncovered when visW (card pixels, of 100) of the card shows.
  const visibleCols = (visW, dx = 0) => Math.max(0, Math.min(COW, Math.floor((visW - 1.5 - (CX + dx)) / (CW / COW))));
  const cornerRedness = (img, visW) => redness(img, CX, CY, Math.max(4, Math.min(CW, Math.floor(visW) - CX - 2)), CH);

  // Best score for every card id (0..51); -2 for cards never taught.
  function scoreAll(q, templates) {
    const out = new Float32Array(52).fill(-2);
    for (const id in templates) {
      for (const t of templates[id]) {
        const s = scoreOne(q, t);
        if (s > out[id]) out[id] = s;
      }
    }
    return out;
  }

  // Tiny 20x28 gray view of the guide box, for motion and "is a card there".
  function tiny(source, rect) {
    sctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, 20, 28);
    const d = sctx.getImageData(0, 0, 20, 28).data;
    const g = new Float32Array(560);
    for (let i = 0; i < 560; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2];
    return g;
  }
  function diff(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
    return s / a.length;
  }
  // A card face is mostly bright with dark/red ink on it.
  function looksLikeCard(t) {
    let bright = 0, m = 0;
    for (let i = 0; i < t.length; i++) {
      m += t[i];
      if (t[i] > 140) bright++;
    }
    m /= t.length;
    let v = 0;
    for (let i = 0; i < t.length; i++) v += (t[i] - m) ** 2;
    return bright / t.length > 0.3 && Math.sqrt(v / t.length) > 12;
  }

  // Storage: { cardId: [ {c, w, r}, ... ] } with byte arrays as base64.
  const b64 = (q) => btoa(String.fromCharCode(...new Uint8Array(q.buffer)));
  const unb64 = (s) => new Int8Array(Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0)).buffer);

  function saveTemplates(key, templates) {
    const out = {};
    for (const id in templates) out[id] = templates[id].map((t) => ({ c: b64(t.c), w: t.w ? b64(t.w) : null, r: +t.r.toFixed(3), m: t.m || undefined }));
    localStorage.setItem(key, JSON.stringify(out));
  }
  function loadTemplates(key) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || '{}');
      const out = {};
      for (const id in raw) out[id] = raw[id].map((t) => ({ c: unb64(t.c), w: t.w ? unb64(t.w) : null, r: t.r, m: t.m }));
      return out;
    } catch (e) {
      return {};
    }
  }

  root.Vision = {
    W, H, guideRect, grab, fromRGBA, makeTemplates, makeQuery, scoreAll,
    tiny, diff, looksLikeCard, saveTemplates, loadTemplates,
    grabRaw, cornerRaw, visibleCols, cornerRedness, subCorr, quant, COW, COH, snapshot,
  };
})(window);
