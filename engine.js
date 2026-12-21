// Shuffle probability engine.
//
// The tracker keeps thousands of possible deck orders ("samples"). Each shuffle
// you log is applied to every sample with its own random details (exact split
// point, how the halves interleaved, chunk sizes), drawn from models of how
// real shuffles behave. Counting where each card lands across all samples
// gives its probability of being at each position.
//
// Positions are 0-based internally (0 = top of the face-down deck).
(function (root) {
  'use strict';

  function randNormal() {
    let u = 0;
    while (u === 0) u = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const drawCount = (mean, sd, lo, hi) =>
    clamp(Math.round(sd > 0 ? mean + sd * randNormal() : mean), lo, hi);

  // Riffle: split into a top packet of ~count cards, then interleave using the
  // Gilbert-Shannon-Reeds model (each card drops from a packet with
  // probability proportional to that packet's remaining size).
  function riffle(deck, tmp, n, step) {
    const k = drawCount(step.count, step.sd, 1, n - 1);
    for (let i = 0; i < n; i++) tmp[i] = deck[i];
    let a = k;
    let b = n - k;
    let pos = n - 1;
    while (pos >= 0) {
      if (Math.random() * (a + b) < a) deck[pos--] = tmp[--a];
      else deck[pos--] = tmp[k + --b];
    }
  }

  // Cut: move ~count cards from the top to the bottom.
  function cut(deck, tmp, n, step) {
    const k = drawCount(step.count, step.sd, 0, n);
    for (let i = 0; i < n; i++) tmp[i] = deck[i];
    for (let i = 0; i < n; i++) deck[i] = tmp[(i + k) % n];
  }

  // Overhand: pull small chunks off the top one after another, each landing
  // on top of the last, so chunk order reverses but each chunk stays intact.
  function overhand(deck, tmp, n, step) {
    const m = step.packet;
    for (let i = 0; i < n; i++) tmp[i] = deck[i];
    let i = 0;
    let end = n;
    while (i < n) {
      const p = Math.min(n - i, Math.max(1, Math.round(m + m * 0.5 * randNormal())));
      for (let j = 0; j < p; j++) deck[end - p + j] = tmp[i + j];
      end -= p;
      i += p;
    }
  }

  // Perfect weave (faro): exact halves, cards alternate one for one.
  // "out" keeps the top card on top; "in" puts it second.
  function faro(deck, tmp, n, step) {
    for (let i = 0; i < n; i++) tmp[i] = deck[i];
    const out = step.mode !== 'in';
    const half = out ? Math.ceil(n / 2) : Math.floor(n / 2);
    let a = 0;
    let b = half;
    for (let i = 0; i < n; i++) {
      const fromA = out ? i % 2 === 0 : i % 2 === 1;
      if ((fromA && a < half) || b >= n) deck[i] = tmp[a++];
      else deck[i] = tmp[b++];
    }
  }

  const SHUFFLES = { riffle, cut, overhand, faro };

  // Smallest run of positions holding at least `target` of the probability.
  // Also tries runs that wrap from the bottom back to the top (cuts cause
  // that), and uses the wrapped one only when it is clearly shorter.
  function bestRange(row, n, target) {
    let best = null;
    for (const wrap of [false, true]) {
      const len = wrap ? 2 * n : n;
      const at = (i) => row[i % n];
      let sum = 0;
      let lo = 0;
      for (let hi = 0; hi < len; hi++) {
        sum += at(hi);
        while (hi - lo + 1 > n || sum - at(lo) >= target) {
          sum -= at(lo);
          lo++;
        }
        if (lo >= n) break;
        if (sum >= target - 1e-9) {
          const size = hi - lo + 1;
          const better = !best || (wrap ? size < best.size - 1 : size < best.size);
          if (better) best = { lo, hi, size, prob: sum, wrap: hi >= n };
        }
      }
    }
    return best;
  }

  class Tracker {
    constructor(order, samples = 10000) {
      this.n = order.length;
      this.samples = samples;
      this.data = new Int16Array(samples * this.n);
      for (let s = 0; s < samples; s++) this.data.set(order, s * this.n);
    }

    apply(step) {
      const fn = SHUFFLES[step.type];
      if (!fn) throw new Error('Unknown shuffle: ' + step.type);
      const n = this.n;
      const tmp = new Int16Array(n);
      for (let s = 0; s < this.samples; s++) fn(this.data.subarray(s * n, s * n + n), tmp, n, step);
    }

    stats(level = 0.9) {
      const { n, samples, data } = this;
      const counts = new Uint32Array(n * n); // counts[card * n + pos]
      for (let s = 0; s < samples; s++) {
        const off = s * n;
        for (let pos = 0; pos < n; pos++) counts[data[off + pos] * n + pos]++;
      }
      const probs = new Float32Array(n * n);
      for (let i = 0; i < n * n; i++) probs[i] = counts[i] / samples;

      const cards = [];
      let tvSum = 0;
      let modeSum = 0;
      for (let card = 0; card < n; card++) {
        const row = probs.subarray(card * n, card * n + n);
        let mode = 0;
        let mean = 0;
        let tv = 0;
        for (let pos = 0; pos < n; pos++) {
          if (row[pos] > row[mode]) mode = pos;
          mean += pos * row[pos];
          tv += Math.abs(row[pos] - 1 / n);
        }
        tvSum += tv / 2;
        modeSum += row[mode];
        cards.push({ id: card, mode, modeProb: row[mode], mean, range: bestRange(row, n, level) });
      }

      const slots = [];
      for (let pos = 0; pos < n; pos++) {
        const col = [];
        for (let card = 0; card < n; card++) {
          const p = probs[card * n + pos];
          if (p > 0) col.push({ id: card, p });
        }
        col.sort((x, y) => y.p - x.p);
        slots.push({ pos, top: col.slice(0, 3) });
      }

      const maxTv = 1 - 1 / n;
      return {
        n,
        samples,
        level,
        probs,
        cards,
        slots,
        mixing: clamp(1 - tvSum / n / maxTv, 0, 1),
        avgTopGuess: modeSum / n,
      };
    }
  }

  // Positions covered by a range, as a Set (0-based).
  function rangePositions(range, n) {
    const set = new Set();
    for (let i = range.lo; i <= range.hi; i++) set.add(i % n);
    return set;
  }

  // Compare predictions with the real final order (array of card ids, top first).
  function score(stats, actual) {
    const n = stats.n;
    const posOf = new Array(n);
    actual.forEach((id, pos) => (posOf[id] = pos));
    let inside = 0;
    let exact = 0;
    let err = 0;
    const perCard = stats.cards.map((c) => {
      const pos = posOf[c.id];
      const hit = rangePositions(c.range, n).has(pos);
      if (hit) inside++;
      if (pos === c.mode) exact++;
      err += Math.abs(pos - c.mode);
      return { id: c.id, pos, hit };
    });
    return { inside, exact, avgMiss: err / n, total: n, perCard };
  }

  // Hungarian algorithm: rows (m) <= cols (n), cost[i][j]. Returns for each row
  // the column assigned, minimising total cost. Used to turn per-capture card
  // scores into one consistent deck with no repeated cards.
  function assign(cost) {
    const m = cost.length;
    if (!m) return [];
    const n = cost[0].length;
    const u = new Float64Array(m + 1);
    const v = new Float64Array(n + 1);
    const p = new Int32Array(n + 1);
    const way = new Int32Array(n + 1);
    for (let i = 1; i <= m; i++) {
      p[0] = i;
      let j0 = 0;
      const minv = new Float64Array(n + 1).fill(Infinity);
      const used = new Uint8Array(n + 1);
      do {
        used[j0] = 1;
        const i0 = p[j0];
        let delta = Infinity;
        let j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (used[j]) continue;
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
        for (let j = 0; j <= n; j++) {
          if (used[j]) {
            u[p[j]] += delta;
            v[j] -= delta;
          } else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do {
        const j1 = way[j0];
        p[j0] = p[j1];
        j0 = j1;
      } while (j0);
    }
    const ans = new Array(m).fill(-1);
    for (let j = 1; j <= n; j++) if (p[j]) ans[p[j] - 1] = j - 1;
    return ans;
  }

  const Engine = { Tracker, SHUFFLES, bestRange, score, assign };
  root.Engine = Engine;
  if (typeof module !== 'undefined') module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
