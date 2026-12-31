/* Rubik 3x3 two-phase solver (Kociemba algorithm). Works in Web Worker and Node.
 * Facelet string: 54 chars, order U1..U9 R1..R9 F1..F9 D1..D9 L1..L9 B1..B9,
 * each char is one of U R F D L B (the face whose center has that color).
 */
(function (root) {
  'use strict';
  var FACES = 'URFDLB';
  // corners: URF UFL ULB UBR DFR DLF DBL DRB ; edges: UR UF UL UB DR DF DL DB FR FL BL BR
  var CF = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
  var CC = [['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'], ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B']];
  var EF = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
  var EC = [['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R']];

  function Cube(cp, co, ep, eo) {
    this.cp = cp || [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = co || [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = ep || [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = eo || [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  Cube.prototype.clone = function () {
    return new Cube(this.cp.slice(), this.co.slice(), this.ep.slice(), this.eo.slice());
  };
  // this * b  (apply b after this)
  Cube.prototype.mul = function (b) {
    var r = new Cube(new Array(8), new Array(8), new Array(12), new Array(12)), i;
    for (i = 0; i < 8; i++) { r.cp[i] = this.cp[b.cp[i]]; r.co[i] = (this.co[b.cp[i]] + b.co[i]) % 3; }
    for (i = 0; i < 12; i++) { r.ep[i] = this.ep[b.ep[i]]; r.eo[i] = (this.eo[b.ep[i]] + b.eo[i]) % 2; }
    return r;
  };

  var BASIC = [
    new Cube([3, 0, 1, 2, 4, 5, 6, 7], [0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // U
    new Cube([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // R
    new Cube([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]), // F
    new Cube([0, 1, 2, 3, 5, 6, 7, 4], [0, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // D
    new Cube([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // L
    new Cube([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1])  // B
  ];
  var MOVES = []; // 18 moves: index = face*3 + (power-1)
  for (var f = 0; f < 6; f++) {
    var c = new Cube();
    for (var p = 0; p < 3; p++) { c = c.mul(BASIC[f]); MOVES.push(c); }
  }
  var MOVE_NAMES = [];
  for (f = 0; f < 6; f++) { MOVE_NAMES.push(FACES[f], FACES[f] + '2', FACES[f] + "'"); }
  var P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 F2 L2 B2
  var IS_P2 = []; for (var i = 0; i < 18; i++) IS_P2.push(P2_MOVES.indexOf(i) >= 0);

  // ---------- coordinates ----------
  function getTwist(c) { var t = 0; for (var i = 0; i < 7; i++) t = t * 3 + c.co[i]; return t; }
  function getFlip(c) { var t = 0; for (var i = 0; i < 11; i++) t = t * 2 + c.eo[i]; return t; }
  var BINOM = [];
  for (var n = 0; n < 13; n++) { BINOM.push([]); for (var k = 0; k < 13; k++) BINOM[n].push(k > n ? 0 : (k === 0 || k === n) ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }
  function getSlice(c) {
    var s = 0, x = 0;
    for (var j = 11; j >= 0; j--) if (c.ep[j] >= 8) { s += BINOM[11 - j][x + 1]; x++; }
    return s;
  }
  function permRank(arr, off, n, sub) {
    var r = 0;
    for (var i = 0; i < n; i++) {
      var v = arr[off + i] - sub, smaller = 0;
      for (var j = i + 1; j < n; j++) if (arr[off + j] - sub < v) smaller++;
      r = r * (n - i) + smaller;
    }
    return r;
  }
  function getCP(c) { return permRank(c.cp, 0, 8, 0); }
  function getEP8(c) { return permRank(c.ep, 0, 8, 0); }
  function getSP(c) { return permRank(c.ep, 8, 4, 8); }

  // Build a move table by BFS over representative cubes.
  function buildMoveTable(N, coordFn, moveIdx) {
    var nm = moveIdx.length, table = new Int32Array(N * nm).fill(-1);
    var seen = new Uint8Array(N), queue = [new Cube()], head = 0;
    seen[coordFn(queue[0])] = 1;
    while (head < queue.length) {
      var cu = queue[head++], k = coordFn(cu);
      for (var m = 0; m < nm; m++) {
        var d = cu.mul(MOVES[moveIdx[m]]), kd = coordFn(d);
        table[k * nm + m] = kd;
        if (!seen[kd]) { seen[kd] = 1; queue.push(d); }
      }
    }
    return table;
  }
  function buildPrune(N1, N2, t1, t2, nm) {
    var N = N1 * N2, p = new Int8Array(N).fill(-1), done = 1, depth = 0;
    p[0] = 0;
    while (done < N) {
      for (var i = 0; i < N; i++) {
        if (p[i] !== depth) continue;
        var a = (i / N2) | 0, b = i % N2;
        for (var m = 0; m < nm; m++) {
          var j = t1[a * nm + m] * N2 + t2[b * nm + m];
          if (p[j] < 0) { p[j] = depth + 1; done++; }
        }
      }
      depth++;
    }
    return p;
  }

  var T = null;
  var ALL18 = []; for (i = 0; i < 18; i++) ALL18.push(i);
  function init() {
    if (T) return;
    var t = {};
    t.twist = buildMoveTable(2187, getTwist, ALL18);
    t.flip = buildMoveTable(2048, getFlip, ALL18);
    t.slice = buildMoveTable(495, getSlice, ALL18);
    t.cp2 = buildMoveTable(40320, getCP, P2_MOVES);
    t.ep2 = buildMoveTable(40320, getEP8, P2_MOVES);
    t.sp2 = buildMoveTable(24, getSP, P2_MOVES);
    t.pSliceTwist = buildPrune(495, 2187, t.slice, t.twist, 18);
    t.pSliceFlip = buildPrune(495, 2048, t.slice, t.flip, 18);
    t.pCpSp = buildPrune(40320, 24, t.cp2, t.sp2, 10);
    t.pEpSp = buildPrune(40320, 24, t.ep2, t.sp2, 10);
    T = t;
  }

  // ---------- facelets -> cube ----------
  function fromFacelets(s) {
    if (typeof s !== 'string' || s.length !== 54) throw new Error('Cần đủ 54 ô màu.');
    var cnt = {}; for (var i = 0; i < 54; i++) cnt[s[i]] = (cnt[s[i]] || 0) + 1;
    for (i = 0; i < 6; i++) if (cnt[FACES[i]] !== 9) throw new Error('Mỗi màu phải có đúng 9 ô (đang sai số lượng).');
    for (i = 0; i < 6; i++) if (s[i * 9 + 4] !== FACES[i]) throw new Error('Ô tâm không hợp lệ.');
    var c = new Cube(new Array(8), new Array(8), new Array(12), new Array(12)), j, ori;
    for (i = 0; i < 8; i++) {
      for (ori = 0; ori < 3; ori++) if (s[CF[i][ori]] === 'U' || s[CF[i][ori]] === 'D') break;
      if (ori === 3) throw new Error('Có góc không hợp lệ (không có màu trên/dưới).');
      var c1 = s[CF[i][(ori + 1) % 3]], c2 = s[CF[i][(ori + 2) % 3]];
      for (j = 0; j < 8; j++) if (CC[j][1] === c1 && CC[j][2] === c2) break;
      if (j === 8) throw new Error('Có góc không tồn tại trên khối thật – kiểm tra lại màu.');
      c.cp[i] = j; c.co[i] = ori;
    }
    for (i = 0; i < 12; i++) {
      var a = s[EF[i][0]], b = s[EF[i][1]];
      for (j = 0; j < 12; j++) {
        if (EC[j][0] === a && EC[j][1] === b) { c.ep[i] = j; c.eo[i] = 0; break; }
        if (EC[j][0] === b && EC[j][1] === a) { c.ep[i] = j; c.eo[i] = 1; break; }
      }
      if (j === 12) throw new Error('Có cạnh không tồn tại trên khối thật – kiểm tra lại màu.');
    }
    var seenC = {}, seenE = {}, sco = 0, seo = 0;
    for (i = 0; i < 8; i++) { if (seenC[c.cp[i]]) throw new Error('Một góc bị lặp – kiểm tra lại màu.'); seenC[c.cp[i]] = 1; sco += c.co[i]; }
    for (i = 0; i < 12; i++) { if (seenE[c.ep[i]]) throw new Error('Một cạnh bị lặp – kiểm tra lại màu.'); seenE[c.ep[i]] = 1; seo += c.eo[i]; }
    if (sco % 3) throw new Error('Có góc bị vặn (xoắn) – khối không giải được, kiểm tra lại màu.');
    if (seo % 2) throw new Error('Có cạnh bị lật – khối không giải được, kiểm tra lại màu.');
    if (parity(c.cp) !== parity(c.ep)) throw new Error('Hai mảnh bị đổi chỗ (parity) – kiểm tra lại màu.');
    return c;
  }
  function parity(p) { var s = 0; for (var i = 0; i < p.length; i++) for (var j = i + 1; j < p.length; j++) if (p[j] < p[i]) s++; return s % 2; }
  function toFacelets(c) {
    var s = new Array(54), i, n;
    for (i = 0; i < 6; i++) s[i * 9 + 4] = FACES[i];
    for (i = 0; i < 8; i++) for (n = 0; n < 3; n++) s[CF[i][(n + c.co[i]) % 3]] = CC[c.cp[i]][n];
    for (i = 0; i < 12; i++) for (n = 0; n < 2; n++) s[EF[i][(n + c.eo[i]) % 2]] = EC[c.ep[i]][n];
    return s.join('');
  }
  function parseMoves(str) {
    return str.trim().split(/\s+/).filter(Boolean).map(function (t) {
      var f = FACES.indexOf(t[0]); if (f < 0) throw new Error('bad move ' + t);
      var p = t[1] === '2' ? 1 : t[1] === "'" ? 2 : 0; return f * 3 + p;
    });
  }
  function applyMoves(c, moves) { for (var i = 0; i < moves.length; i++) c = c.mul(MOVES[moves[i]]); return c; }

  // ---------- search ----------
  function solve(facelets, opts) {
    opts = opts || {};
    var timeLimit = opts.timeLimit || 1500, target = opts.target || 20;
    init();
    var cube = fromFacelets(facelets);
    var t0 = Date.now();
    var sol1 = new Array(30), sol2 = new Array(30), best = null, bestLen = opts.maxLength || 31;
    var stop = false, nodes = 0;

    function phase2(cp, ep, sp, depth, last, n) {
      if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
      var pr = Math.max(T.pCpSp[cp * 24 + sp], T.pEpSp[ep * 24 + sp]);
      if (pr > depth) return false;
      for (var mi = 0; mi < 10; mi++) {
        var m = P2_MOVES[mi], f = (m / 3) | 0;
        if (f === last || f + 3 === last) continue;
        sol2[n] = m;
        if (phase2(T.cp2[cp * 10 + mi], T.ep2[ep * 10 + mi], T.sp2[sp * 10 + mi], depth - 1, f, n + 1)) return true;
      }
      return false;
    }

    function onPhase1(d1) {
      var c = cube;
      for (var i = 0; i < d1; i++) c = c.mul(MOVES[sol1[i]]);
      var cp = getCP(c), ep = getEP8(c), sp = getSP(c);
      var last = d1 > 0 ? (sol1[d1 - 1] / 3) | 0 : -1;
      var maxD2 = Math.min(18, bestLen - 1 - d1);
      for (var d2 = 0; d2 <= maxD2; d2++) {
        if (phase2(cp, ep, sp, d2, last, 0)) {
          best = sol1.slice(0, d1).concat(sol2.slice(0, d2));
          bestLen = d1 + d2;
          if (bestLen <= target) stop = true;
          return;
        }
      }
    }

    function phase1(tw, fl, sl, depth, last, n) {
      if (stop) return;
      if ((++nodes & 1023) === 0 && best && Date.now() - t0 > timeLimit) { stop = true; return; }
      if (depth === 0) {
        if (tw === 0 && fl === 0 && sl === 0 && (n === 0 || !IS_P2[sol1[n - 1]])) onPhase1(n);
        return;
      }
      var pr = Math.max(T.pSliceTwist[sl * 2187 + tw], T.pSliceFlip[sl * 2048 + fl]);
      if (pr > depth) return;
      for (var m = 0; m < 18; m++) {
        var f = (m / 3) | 0;
        if (f === last || f + 3 === last) continue;
        sol1[n] = m;
        phase1(T.twist[tw * 18 + m], T.flip[fl * 18 + m], T.slice[sl * 18 + m], depth - 1, f, n + 1);
        if (stop) return;
      }
    }

    var tw = getTwist(cube), fl = getFlip(cube), sl = getSlice(cube);
    for (var d1 = 0; d1 <= 12 && !stop && d1 < bestLen; d1++) {
      phase1(tw, fl, sl, d1, -1, 0);
      if (best && Date.now() - t0 > timeLimit) break;
    }
    if (!best) throw new Error('Không tìm được lời giải.');
    return best.map(function (m) { return MOVE_NAMES[m]; });
  }

  function randomCube() {
    var c = new Cube(), i, j, t;
    function shuffle(a) { for (i = a.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = a[i]; a[i] = a[j]; a[j] = t; } }
    shuffle(c.cp); shuffle(c.ep);
    if (parity(c.cp) !== parity(c.ep)) { t = c.ep[0]; c.ep[0] = c.ep[1]; c.ep[1] = t; }
    var s = 0; for (i = 0; i < 7; i++) { c.co[i] = Math.floor(Math.random() * 3); s += c.co[i]; } c.co[7] = (3 - s % 3) % 3;
    s = 0; for (i = 0; i < 11; i++) { c.eo[i] = Math.floor(Math.random() * 2); s += c.eo[i]; } c.eo[11] = s % 2;
    return toFacelets(c);
  }

  var api = {
    init: init, solve: solve, fromFacelets: fromFacelets, toFacelets: toFacelets,
    parseMoves: parseMoves, applyMoves: applyMoves, Cube: Cube, MOVE_NAMES: MOVE_NAMES,
    randomCube: randomCube, SOLVED: 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RubikSolver = api;
})(typeof self !== 'undefined' ? self : this);
