/* Rubik Hướng Dẫn – main app (camera scan, color review, 3D guided solve). */
(function () {
  'use strict';
  var APP_VERSION = '1.0.0';
  var FACES = 'URFDLB';
  var FACE_VN = { U: 'TRÊN', R: 'PHẢI', F: 'TRƯỚC', D: 'DƯỚI', L: 'TRÁI', B: 'SAU' };
  var CANON = [ // display colors for real cube colors
    { key: 'white', name: 'trắng', hex: '#f4f4f4', rgb: [235, 235, 235] },
    { key: 'yellow', name: 'vàng', hex: '#ffd500', rgb: [230, 210, 40] },
    { key: 'red', name: 'đỏ', hex: '#c8202f', rgb: [190, 25, 40] },
    { key: 'orange', name: 'cam', hex: '#ff6a00', rgb: [255, 110, 20] },
    { key: 'blue', name: 'xanh dương', hex: '#0a5bd6', rgb: [20, 80, 200] },
    { key: 'green', name: 'xanh lá', hex: '#00a651', rgb: [20, 160, 80] }
  ];
  // Standard scheme: white top, green front, red right, yellow bottom, orange left, blue back
  var STD_SCHEME = { U: 0, R: 2, F: 5, D: 1, L: 3, B: 4 };

  var $ = function (id) { return document.getElementById(id); };
  var state = {
    facelets: null,          // 54-char string (URFDLB letters, '?' = unknown)
    colorOf: null,           // face letter -> CANON index
    raw: {},                 // scanned raw rgb per face (9 each)
    moves: [], pos: 0,
    playing: false
  };

  // ---------------------------------------------------------------- screens
  function show(id) {
    var list = document.querySelectorAll('.screen');
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('active', list[i].id === id);
    if (id !== 'scan') stopCamera();
    if (id !== 'solve') pause();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-back]').forEach(function (b) {
    b.addEventListener('click', function () { show(b.getAttribute('data-back')); });
  });
  function toast(msg, ms, onClick) {
    var t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    t.onclick = onClick || null;
    clearTimeout(toast._t); if (ms !== 0) toast._t = setTimeout(function () { t.classList.add('hidden'); }, ms || 2500);
  }
  function swatch(hexOrRgb) {
    var c = Array.isArray(hexOrRgb) ? 'rgb(' + hexOrRgb.map(Math.round).join(',') + ')' : hexOrRgb;
    return '<span class="sw" style="background:' + c + '"></span>';
  }

  // ---------------------------------------------------------------- color math
  function lab(rgb) {
    var c = rgb.map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    var x = (0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95047;
    var y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    var z = (0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.08883;
    var f = function (t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; };
    var fx = f(x), fy = f(y), fz = f(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  // Feature robust to brightness changes between faces: Lab with chroma normalised by lightness.
  function feat(rgb) { var l = lab(rgb), L = Math.max(l[0], 10); return [l[0] * 0.3, l[1] * 60 / L, l[2] * 60 / L]; }
  function dist(a, b) { var d0 = a[0] - b[0], d1 = a[1] - b[1], d2 = a[2] - b[2]; return Math.sqrt(d0 * d0 + d1 * d1 + d2 * d2); }

  /* Classify 54 scanned colors into 6 groups of 9, seeded by the centers. */
  function classify(rawByFace) {
    var samples = [], i, k, it;
    for (i = 0; i < 6; i++) for (k = 0; k < 9; k++) samples.push(feat(rawByFace[FACES[i]][k]));
    var means = []; for (i = 0; i < 6; i++) means.push(samples[i * 9 + 4].slice());
    var assign = new Array(54);
    for (it = 0; it < 4; it++) {
      var count = [1, 1, 1, 1, 1, 1], pairs = [];
      for (i = 0; i < 54; i++) assign[i] = -1;
      for (i = 0; i < 6; i++) assign[i * 9 + 4] = i;
      for (i = 0; i < 54; i++) if (assign[i] < 0) for (k = 0; k < 6; k++) pairs.push([dist(samples[i], means[k]), i, k]);
      pairs.sort(function (a, b) { return a[0] - b[0]; });
      for (var p = 0; p < pairs.length; p++) {
        var s = pairs[p][1], g = pairs[p][2];
        if (assign[s] < 0 && count[g] < 9) { assign[s] = g; count[g]++; }
      }
      for (k = 0; k < 6; k++) {
        var acc = [0, 0, 0], n = 0;
        for (i = 0; i < 54; i++) if (assign[i] === k) { acc[0] += samples[i][0]; acc[1] += samples[i][1]; acc[2] += samples[i][2]; n++; }
        // keep the center as an anchor (weight 2)
        var cc = samples[k * 9 + 4];
        means[k] = [(acc[0] + 2 * cc[0]) / (n + 2), (acc[1] + 2 * cc[1]) / (n + 2), (acc[2] + 2 * cc[2]) / (n + 2)];
      }
    }
    var facelets = assign.map(function (g) { return FACES[g]; }).join('');
    // map each group to the best-matching display color (try all 720 permutations)
    var canonLab = CANON.map(function (c) { return feat(c.rgb); });
    var best = null, bestCost = Infinity;
    permute([0, 1, 2, 3, 4, 5], function (perm) {
      var cost = 0; for (var q = 0; q < 6; q++) cost += dist(means[q], canonLab[perm[q]]);
      if (cost < bestCost) { bestCost = cost; best = perm.slice(); }
    });
    var colorOf = {}; for (i = 0; i < 6; i++) colorOf[FACES[i]] = best[i];
    return { facelets: facelets, colorOf: colorOf };
  }
  function permute(arr, cb, l) {
    l = l || 0;
    if (l === arr.length) { cb(arr); return; }
    for (var i = l; i < arr.length; i++) {
      var t = arr[l]; arr[l] = arr[i]; arr[i] = t;
      permute(arr, cb, l + 1);
      t = arr[l]; arr[l] = arr[i]; arr[i] = t;
    }
  }

  // ---------------------------------------------------------------- camera scan
  var SCAN_ORDER = ['F', 'R', 'B', 'L', 'U', 'D'];
  var scanIdx = 0, stream = null, liveTimer = null;
  var sampleCanvas = document.createElement('canvas'); sampleCanvas.width = sampleCanvas.height = 150;
  var sctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  var grid = $('grid'), dots = [];
  for (var gi = 0; gi < 9; gi++) {
    var cell = document.createElement('div'); cell.className = 'cell';
    var dot = document.createElement('div'); dot.className = 'dot'; cell.appendChild(dot); grid.appendChild(cell); dots.push(dot);
  }

  function rawCenter(f) { return state.raw[f] ? state.raw[f][4] : null; }
  function faceRef(f) { var c = rawCenter(f); return 'mặt <b>' + FACE_VN[f] + '</b>' + (c ? ' (tâm ' + swatch(c) + ')' : ''); }
  function scanInstruction(f) {
    switch (f) {
      case 'F': return 'Cầm khối cho mặt trên hướng lên (nên để tâm <b>trắng</b> ở trên, tâm <b>xanh lá</b> ở trước). Đưa <b>mặt TRƯỚC</b> vào camera, khớp 9 ô vào lưới.';
      case 'R': return 'Giữ mặt trên ở trên, xoay <b>cả khối sang trái 1/4 vòng</b> để <b>mặt PHẢI</b> hướng vào camera.';
      case 'B': return 'Tiếp tục xoay cả khối sang trái 1/4 vòng → <b>mặt SAU</b>.';
      case 'L': return 'Tiếp tục xoay cả khối sang trái 1/4 vòng → <b>mặt TRÁI</b>.';
      case 'U': return 'Xoay lại cho ' + faceRef('F') + ' hướng vào camera, rồi <b>nghiêng khối về phía camera</b> để <b>mặt TRÊN</b> hướng vào camera. Mặt trước phải nằm ở <b>cạnh dưới</b> khung hình.';
      case 'D': return 'Từ tư thế ban đầu (' + faceRef('F') + ' hướng vào camera), <b>nghiêng khối ra sau</b> để <b>mặt DƯỚI</b> hướng vào camera. Mặt trước nằm ở <b>cạnh trên</b> khung hình.';
    }
  }
  function edgeLabels(f) {
    var F = rawCenter('F');
    if (f === 'U') return ['', '↓ mặt TRƯỚC ' + (F ? swatch(F) : '') + ' ở cạnh này ↓'];
    if (f === 'D') return ['↑ mặt TRƯỚC ' + (F ? swatch(F) : '') + ' ở cạnh này ↑', ''];
    var U = rawCenter('U');
    return ['↑ mặt TRÊN ' + (U ? swatch(U) : '') + ' ↑', ''];
  }
  function renderThumbs() {
    var h = '';
    SCAN_ORDER.forEach(function (f, i) {
      var cells = '';
      for (var k = 0; k < 9; k++) {
        var c = state.raw[f] ? state.raw[f][k] : null;
        cells += '<i' + (c ? ' style="background:rgb(' + c.map(Math.round).join(',') + ')"' : '') + '></i>';
      }
      h += '<div class="thumb' + (i === scanIdx ? ' cur' : '') + '" data-i="' + i + '"><div class="mini">' + cells + '</div>' + FACE_VN[f] + '</div>';
    });
    $('thumbs').innerHTML = h;
    $('thumbs').querySelectorAll('.thumb').forEach(function (el) {
      el.addEventListener('click', function () { scanIdx = +el.getAttribute('data-i'); updateScanUI(); });
    });
  }
  function updateScanUI() {
    var f = SCAN_ORDER[scanIdx];
    $('scanTitle').textContent = 'Quét mặt ' + (scanIdx + 1) + '/6 – ' + FACE_VN[f];
    $('scanInstr').innerHTML = scanInstruction(f);
    var e = edgeLabels(f); $('edgeTop').innerHTML = e[0]; $('edgeBottom').innerHTML = e[1];
    renderThumbs();
  }

  function startScan() {
    state.raw = {}; scanIdx = 0;
    show('scan'); updateScanUI(); startCamera();
  }
  function startCamera() {
    var msg = $('camMsg');
    msg.classList.add('hidden');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.innerHTML = 'Trình duyệt không cho dùng camera.<br>Hãy mở app qua địa chỉ <b>https://</b> trong Safari, hoặc bấm “Tô tay”.';
      msg.classList.remove('hidden'); return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then(function (s) {
        stream = s; var v = $('video'); v.srcObject = s;
        var p = v.play(); if (p && p.catch) p.catch(function () {});
        clearInterval(liveTimer); liveTimer = setInterval(liveSample, 150);
      })
      .catch(function (err) {
        msg.innerHTML = 'Không mở được camera (' + (err && err.name || 'lỗi') + ').<br>Vào <b>Cài đặt → Safari → Camera</b> để cho phép, hoặc bấm “Tô tay”.';
        msg.classList.remove('hidden');
      });
  }
  function stopCamera() {
    clearInterval(liveTimer); liveTimer = null;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    var v = $('video'); if (v) v.srcObject = null;
  }
  function sampleFace() {
    var v = $('video');
    if (!v.videoWidth) return null;
    var vw = v.videoWidth, vh = v.videoHeight, side = Math.min(vw, vh);
    sctx.drawImage(v, (vw - side) / 2, (vh - side) / 2, side, side, 0, 0, 150, 150);
    var img = sctx.getImageData(0, 0, 150, 150).data, out = [];
    var g0 = 150 * 0.15, cs = 150 * 0.7 / 3, half = cs * 0.22;
    for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
      var cx = g0 + cs * (c + 0.5), cy = g0 + cs * (r + 0.5), px = [];
      for (var y = Math.round(cy - half); y < cy + half; y++) for (var x = Math.round(cx - half); x < cx + half; x++) {
        var o = (y * 150 + x) * 4; px.push([img[o], img[o + 1], img[o + 2]]);
      }
      // trimmed mean by brightness (drop glare and shadows)
      px.sort(function (a, b) { return (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]); });
      var lo = Math.floor(px.length * 0.2), hi = Math.ceil(px.length * 0.8), acc = [0, 0, 0];
      for (var i = lo; i < hi; i++) { acc[0] += px[i][0]; acc[1] += px[i][1]; acc[2] += px[i][2]; }
      var n = hi - lo; out.push([acc[0] / n, acc[1] / n, acc[2] / n]);
    }
    return out;
  }
  function liveSample() {
    var s = sampleFace(); if (!s) return;
    for (var i = 0; i < 9; i++) dots[i].style.background = 'rgb(' + s[i].map(Math.round).join(',') + ')';
  }
  $('btnCapture').addEventListener('click', capture);
  $('cam').addEventListener('click', capture);
  function capture() {
    var s = sampleFace();
    if (!s) { toast('Camera chưa sẵn sàng'); return; }
    var fl = $('flash'); fl.classList.add('on'); setTimeout(function () { fl.classList.remove('on'); }, 60);
    if (navigator.vibrate) navigator.vibrate(30);
    state.raw[SCAN_ORDER[scanIdx]] = s;
    // next face not yet captured
    var next = -1;
    for (var k = 1; k <= 6; k++) { var j = (scanIdx + k) % 6; if (!state.raw[SCAN_ORDER[j]]) { next = j; break; } }
    if (next < 0) { finishScan(); return; }
    scanIdx = next; updateScanUI();
  }
  function finishScan() {
    stopCamera();
    var res = classify(state.raw);
    state.facelets = res.facelets; state.colorOf = res.colorOf;
    openReview(true);
  }

  // ---------------------------------------------------------------- review / manual
  var NET_POS = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] };
  var paintFace = 'U';
  function colorHex(face) { return face === '?' ? null : CANON[state.colorOf[face]].hex; }
  function openReview(fromScan) {
    $('reviewError').classList.add('hidden');
    $('reviewInstr').innerHTML = fromScan
      ? 'So sánh với khối thật. Nếu ô nào sai, chọn màu đúng ở bảng dưới rồi chạm vào ô đó.'
      : 'Chọn màu ở bảng dưới rồi chạm vào ô để tô. Bố cục: mặt TRƯỚC ở giữa, TRÊN ở trên, PHẢI bên phải… (giống mở hộp khối ra).';
    renderNet(); renderPalette(); show('review');
  }
  function renderNet() {
    var net = $('net'); net.innerHTML = '';
    for (var fi = 0; fi < 6; fi++) {
      var f = FACES[fi], fe = document.createElement('div');
      fe.className = 'face';
      fe.style.gridColumn = (NET_POS[f][0] + 1); fe.style.gridRow = (NET_POS[f][1] + 1);
      for (var k = 0; k < 9; k++) {
        var idx = fi * 9 + k, ch = state.facelets[idx], b = document.createElement('button');
        b.className = 'st' + (k === 4 ? ' center' : '') + (ch === '?' ? ' unk' : '');
        if (ch !== '?') b.style.background = colorHex(ch);
        b.setAttribute('data-idx', idx);
        b.setAttribute('aria-label', 'Ô ' + (k + 1) + ' mặt ' + FACE_VN[f]);
        if (k !== 4) b.addEventListener('click', onPaint);
        fe.appendChild(b);
      }
      var lbl = document.createElement('div'); lbl.className = 'lbl'; lbl.textContent = FACE_VN[f]; fe.appendChild(lbl);
      net.appendChild(fe);
    }
  }
  function onPaint(e) {
    var idx = +e.currentTarget.getAttribute('data-idx');
    var a = state.facelets.split(''); a[idx] = paintFace; state.facelets = a.join('');
    e.currentTarget.classList.remove('unk');
    e.currentTarget.style.background = colorHex(paintFace);
    $('reviewError').classList.add('hidden');
  }
  function renderPalette() {
    var p = $('palette'); p.innerHTML = '';
    FACES.split('').forEach(function (f) {
      var b = document.createElement('button');
      b.className = 'pal' + (f === paintFace ? ' sel' : '');
      b.style.background = colorHex(f);
      b.setAttribute('aria-label', 'Màu ' + CANON[state.colorOf[f]].name);
      b.addEventListener('click', function () { paintFace = f; renderPalette(); });
      p.appendChild(b);
    });
  }
  function startManual() {
    state.colorOf = Object.assign({}, STD_SCHEME);
    var a = []; for (var i = 0; i < 54; i++) a.push(i % 9 === 4 ? FACES[(i / 9) | 0] : '?');
    state.facelets = a.join('');
    openReview(false);
  }
  $('btnScan').addEventListener('click', startScan);
  $('btnRescan').addEventListener('click', startScan);
  $('btnManual').addEventListener('click', startManual);
  $('btnScanManual').addEventListener('click', function () {
    // keep what was scanned so far if anything; otherwise empty manual
    if (Object.keys(state.raw).length === 6) { finishScan(); return; }
    startManual();
  });
  $('btnDemo').addEventListener('click', function () {
    state.colorOf = Object.assign({}, STD_SCHEME);
    state.facelets = RubikSolver.randomCube();
    openReview(false);
    $('reviewInstr').innerHTML = 'Đây là một khối xáo trộn ngẫu nhiên. Bấm <b>Tìm cách giải</b> để xem hướng dẫn.';
  });

  // ---------------------------------------------------------------- solver worker
  var worker = null, reqId = 0, pending = {};
  function getWorker() {
    if (worker) return worker;
    worker = new Worker('solver-worker.js');
    worker.onmessage = function (e) {
      var d = e.data; if (d.type === 'ready') return;
      var cb = pending[d.id]; delete pending[d.id];
      if (cb) cb(d);
    };
    worker.postMessage({ type: 'init' });
    return worker;
  }
  function solveAsync(facelets) {
    return new Promise(function (resolve, reject) {
      var id = ++reqId;
      pending[id] = function (d) { d.type === 'solved' ? resolve(d.moves) : reject(new Error(d.message)); };
      getWorker().postMessage({ type: 'solve', id: id, facelets: facelets });
    });
  }
  $('btnSolve').addEventListener('click', function () {
    var err = $('reviewError');
    if (state.facelets.indexOf('?') >= 0) { showErr('Còn ô chưa tô màu (ô sọc xám).'); return; }
    try { RubikSolver.fromFacelets(state.facelets); } catch (e) { showErr(e.message); return; }
    $('busy').classList.remove('hidden');
    solveAsync(state.facelets).then(function (moves) {
      $('busy').classList.add('hidden');
      startGuide(moves);
    }, function (e) { $('busy').classList.add('hidden'); showErr(e.message); });
    function showErr(m) {
      err.innerHTML = '⚠️ ' + m + '<br><small>Thường do camera nhận nhầm màu (đỏ/cam, trắng/vàng). Kiểm tra lại từng mặt so với khối thật.</small>';
      err.classList.remove('hidden');
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  // ---------------------------------------------------------------- 3D cube (CSS)
  var FACE_CSS = {
    px: 'rotateY(90deg)', nx: 'rotateY(-90deg)', py: 'rotateX(90deg)', ny: 'rotateX(-90deg)', pz: '', nz: 'rotateY(180deg)'
  };
  var NORMAL_KEY = { U: 'py', D: 'ny', R: 'px', L: 'nx', F: 'pz', B: 'nz' };
  function faceletPos(f, r, c) {
    switch (f) {
      case 'U': return [c - 1, 1, r - 1];
      case 'R': return [1, 1 - r, 1 - c];
      case 'F': return [c - 1, 1 - r, 1];
      case 'D': return [c - 1, -1, 1 - r];
      case 'L': return [-1, 1 - r, c - 1];
      case 'B': return [1 - c, 1 - r, -1];
    }
  }
  function I3() { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }
  function mul3(a, b) {
    var r = new Array(9);
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return r;
  }
  function mulv(a, v) { return [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]]; }
  function rot(axis, deg, round) {
    var t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    if (round) { c = Math.round(c); s = Math.round(s); }
    if (axis === 0) return [1, 0, 0, 0, c, -s, 0, s, c];
    if (axis === 1) return [c, 0, s, 0, 1, 0, -s, 0, c];
    return [c, -s, 0, s, c, 0, 0, 0, 1];
  }
  function parseMove(m) {
    var f = m[0], axis = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 }[f], sign = 'URF'.indexOf(f) >= 0 ? 1 : -1;
    var turns = m[1] === '2' ? 2 : m[1] === "'" ? -1 : 1;
    return { face: f, axis: axis, sign: sign, turns: turns, deg: -90 * sign * turns };
  }
  function inverseMove(m) { return m[1] === '2' ? m : m[1] === "'" ? m[0] : m[0] + "'"; }

  function Cube3D(root, scene) {
    this.root = root; this.scene = scene; this.cubies = [];
    this.yaw = -35; this.pitch = -26; this.anim = null;
    this.size = 54;
    var self = this, drag = null;
    scene.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, yaw: self.yaw, pitch: self.pitch }; scene.setPointerCapture(e.pointerId); });
    scene.addEventListener('pointermove', function (e) {
      if (!drag) return;
      self.yaw = drag.yaw + (e.clientX - drag.x) * 0.5;
      self.pitch = Math.max(-85, Math.min(85, drag.pitch - (e.clientY - drag.y) * 0.5));
      self.applyView();
    });
    var end = function () { drag = null; };
    scene.addEventListener('pointerup', end); scene.addEventListener('pointercancel', end);
    scene.addEventListener('dblclick', function () { self.resetView(); });
  }
  Cube3D.prototype.resetView = function () { this.yaw = -35; this.pitch = -26; this.applyView(); };
  Cube3D.prototype.applyView = function () { this.root.style.transform = 'rotateX(' + this.pitch + 'deg) rotateY(' + this.yaw + 'deg)'; };
  Cube3D.prototype.resize = function () {
    var w = this.scene.clientWidth || 340;
    this.size = Math.max(36, Math.min(64, Math.floor(w / 6.2)));
    document.documentElement.style.setProperty('--s', this.size + 'px');
    var h = this.size / 2;
    this.cubies.forEach(function (cb) { for (var k in cb.faces) cb.faces[k].style.transform = FACE_CSS[k] + ' translateZ(' + h + 'px)'; });
    this.renderAll();
  };
  Cube3D.prototype.build = function (facelets, colorOf) {
    this.finishNow();
    this.root.innerHTML = ''; this.cubies = [];
    var map = {}, x, y, z;
    for (x = -1; x <= 1; x++) for (y = -1; y <= 1; y++) for (z = -1; z <= 1; z++) {
      if (!x && !y && !z) continue;
      var el = document.createElement('div'); el.className = 'cubie';
      var cb = { el: el, pos: [x, y, z], R: I3(), faces: {} };
      for (var k in FACE_CSS) {
        var fe = document.createElement('div'); fe.className = 'cf'; el.appendChild(fe); cb.faces[k] = fe;
      }
      this.root.appendChild(el); this.cubies.push(cb); map[x + ',' + y + ',' + z] = cb;
    }
    for (var fi = 0; fi < 6; fi++) {
      var f = FACES[fi];
      for (var k2 = 0; k2 < 9; k2++) {
        var p = faceletPos(f, (k2 / 3) | 0, k2 % 3), cub = map[p.join(',')];
        var st = document.createElement('div'); st.className = 'stk';
        var ch = facelets[fi * 9 + k2];
        st.style.background = ch === '?' ? '#666' : CANON[colorOf[ch]].hex;
        cub.faces[NORMAL_KEY[f]].appendChild(st);
      }
    }
    this.resize(); this.applyView();
  };
  Cube3D.prototype.setTransform = function (cb, R, p) {
    var s = this.size, S = [1, -1, 1];
    // world (y up) -> CSS (y down): M' = S M S
    var m = [], i, j;
    for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) m[i * 3 + j] = R[i * 3 + j] * S[i] * S[j];
    var t = [p[0] * s, -p[1] * s, p[2] * s];
    cb.el.style.transform = 'matrix3d(' + [m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, t[0], t[1], t[2], 1]
      .map(function (v) { return Math.abs(v) < 1e-10 ? 0 : +v.toFixed(6); }).join(',') + ')';
  };
  Cube3D.prototype.renderAll = function () { var self = this; this.cubies.forEach(function (cb) { self.setTransform(cb, cb.R, cb.pos); }); };
  Cube3D.prototype.layer = function (mv) { return this.cubies.filter(function (cb) { return cb.pos[mv.axis] === mv.sign; }); };
  Cube3D.prototype.applyInstant = function (m) {
    var mv = parseMove(m), Rm = rot(mv.axis, mv.deg, true), self = this;
    this.layer(mv).forEach(function (cb) {
      cb.pos = mulv(Rm, cb.pos).map(Math.round); cb.R = mul3(Rm, cb.R).map(Math.round);
      self.setTransform(cb, cb.R, cb.pos);
    });
  };
  Cube3D.prototype.animate = function (m, duration) {
    var self = this, mv = parseMove(m), layer = this.layer(mv);
    if (mv.turns === 2) duration *= 1.5;
    return new Promise(function (resolve) {
      var t0 = null, done = false;
      function finish() {
        if (done) return; done = true; self.anim = null;
        self.applyInstant(m); resolve();
      }
      self.anim = { finish: finish };
      function frame(ts) {
        if (done) return;
        if (t0 === null) t0 = ts;
        var u = Math.min(1, (ts - t0) / duration);
        if (u >= 1) { finish(); return; }
        var e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        var Rm = rot(mv.axis, mv.deg * e, false);
        layer.forEach(function (cb) { self.setTransform(cb, mul3(Rm, cb.R), mulv(Rm, cb.pos)); });
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  };
  Cube3D.prototype.finishNow = function () { if (this.anim) this.anim.finish(); };

  var cube3d = new Cube3D($('cube3d'), $('scene'));
  window.addEventListener('resize', function () { if ($('solve').classList.contains('active')) cube3d.resize(); });
  $('btnViewReset').addEventListener('click', function () { cube3d.resetView(); });

  // ---------------------------------------------------------------- guided solve
  var busy = false, gen = 0;
  function colorName(face) { return CANON[state.colorOf[face]].name; }
  function fswatch(face) { return swatch(CANON[state.colorOf[face]].hex); }
  var TIPS = {
    R: ['cột bên phải đi LÊN', 'cột bên phải đi XUỐNG'],
    L: ['cột bên trái đi XUỐNG', 'cột bên trái đi LÊN'],
    U: ['hàng trên cùng đi sang TRÁI', 'hàng trên cùng đi sang PHẢI'],
    D: ['hàng dưới cùng đi sang PHẢI', 'hàng dưới cùng đi sang TRÁI'],
    F: ['mặt trước quay như kim đồng hồ', 'mặt trước quay ngược kim đồng hồ'],
    B: ['hàng trên của mặt sau đi sang TRÁI (nhìn từ trước)', 'hàng trên của mặt sau đi sang PHẢI (nhìn từ trước)']
  };
  function describe(m) {
    var f = m[0], mod = m[1] || '';
    var head = 'Xoay mặt <b>' + FACE_VN[f] + '</b> ' + fswatch(f) + ' ';
    if (mod === '2') return { desc: head + '<b>nửa vòng (180°)</b>', tip: 'Xoay 2 lần 1/4 vòng, chiều nào cũng được.' };
    var cw = mod !== "'";
    return {
      desc: head + '1/4 vòng <b>' + (cw ? 'theo' : 'ngược') + ' chiều kim đồng hồ</b>',
      tip: 'Nhìn thẳng vào mặt ' + FACE_VN[f].toLowerCase() + '. Giữ mặt trước hướng về bạn: ' + TIPS[f][cw ? 0 : 1] + '.'
    };
  }
  function startGuide(moves) {
    state.moves = moves; state.pos = 0; state.playing = false; gen++; busy = false;
    show('solve');
    cube3d.build(state.facelets, state.colorOf);
    $('holdHint').innerHTML = 'Cầm khối thật: tâm <b>' + colorName('F') + '</b> ' + fswatch('F') + ' hướng về bạn, tâm <b>' + colorName('U') + '</b> ' + fswatch('U') +
      ' ở trên. <b>Giữ nguyên hướng cầm</b> suốt quá trình. Kéo trên hình 3D để xoay góc nhìn.';
    $('solveTitle').textContent = moves.length ? 'Giải trong ' + moves.length + ' bước' : 'Khối đã giải xong';
    var ch = $('chips'); ch.innerHTML = '';
    moves.forEach(function (m, i) {
      var b = document.createElement('button'); b.className = 'chip'; b.textContent = m;
      b.addEventListener('click', function () { jumpTo(i); });
      ch.appendChild(b);
    });
    updateGuideUI();
  }
  function updateGuideUI() {
    var n = state.moves.length, p = state.pos;
    var chips = $('chips').children;
    for (var i = 0; i < chips.length; i++) {
      chips[i].classList.toggle('done', i < p);
      chips[i].classList.toggle('cur', i === p);
    }
    if (p < n) {
      var d = describe(state.moves[p]);
      $('moveBig').textContent = state.moves[p];
      $('moveDesc').innerHTML = d.desc; $('moveTip').innerHTML = d.tip;
      $('stepCount').textContent = 'Bước ' + (p + 1) + ' / ' + n;
    } else {
      $('moveBig').textContent = '🎉';
      $('moveDesc').innerHTML = n ? '<span class="done-banner">Hoàn thành! Khối Rubik đã được giải.</span>' : 'Khối này đã ở trạng thái giải xong.';
      $('moveTip').innerHTML = n ? 'Bấm ⏮ để xem lại từ đầu.' : '';
      $('stepCount').textContent = n + ' / ' + n;
    }
    $('progressBar').style.width = (n ? (p / n * 100) : 100) + '%';
    $('btnPlay').textContent = state.playing ? '⏸' : '▶︎';
    var cur = chips[p]; if (cur && cur.scrollIntoView && state.playing) cur.scrollIntoView({ block: 'nearest' });
  }
  function duration() {
    var v = +$('speed').value; // 0..100 -> 3000ms .. 150ms (log scale)
    return Math.round(3000 * Math.pow(150 / 3000, v / 100));
  }
  function updateSpeedLabel() {
    $('speedVal').textContent = (duration() / 1000).toFixed(duration() < 1000 ? 2 : 1) + ' giây/bước';
    try { localStorage.setItem('rubik.speed', $('speed').value); } catch (e) {}
  }
  function stepForward() {
    if (busy || state.pos >= state.moves.length) return Promise.resolve(false);
    busy = true; updateGuideUI();
    var g = gen;
    return cube3d.animate(state.moves[state.pos], duration()).then(function () {
      if (g !== gen) return false;
      state.pos++; busy = false; updateGuideUI(); return true;
    });
  }
  function stepBack() {
    if (busy || state.pos <= 0) return Promise.resolve(false);
    busy = true;
    var g = gen;
    return cube3d.animate(inverseMove(state.moves[state.pos - 1]), duration()).then(function () {
      if (g !== gen) return false;
      state.pos--; busy = false; updateGuideUI(); return true;
    });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function play() {
    if (state.playing) return;
    if (state.pos >= state.moves.length) jumpTo(0);
    state.playing = true; updateGuideUI();
    (function loop() {
      if (!state.playing) return;
      if (state.pos >= state.moves.length) { pause(); return; }
      stepForward().then(function () {
        if (!$('optAuto').checked) { pause(); return; }
        return sleep(Math.max(120, duration() * 0.6)).then(loop);
      });
    })();
  }
  function pause() { state.playing = false; if ($('solve').classList.contains('active')) updateGuideUI(); }
  function jumpTo(k) {
    pause(); gen++; cube3d.finishNow(); busy = false;
    cube3d.build(state.facelets, state.colorOf);
    for (var i = 0; i < k; i++) cube3d.applyInstant(state.moves[i]);
    state.pos = k; updateGuideUI();
  }
  $('btnPlay').addEventListener('click', function () { state.playing ? pause() : play(); });
  $('btnNext').addEventListener('click', function () { pause(); stepForward(); });
  $('btnPrev').addEventListener('click', function () { pause(); stepBack(); });
  $('btnFirst').addEventListener('click', function () { jumpTo(0); });
  $('speed').addEventListener('input', updateSpeedLabel);
  try { var sv = localStorage.getItem('rubik.speed'); if (sv !== null) $('speed').value = sv; } catch (e) {}
  updateSpeedLabel();

  // ---------------------------------------------------------------- PWA: install hint + auto update
  $('ver').textContent = 'Phiên bản ' + APP_VERSION;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  if (isIOS && !standalone) $('installHint').classList.remove('hidden');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      function onNew(w) {
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Đã có bản cập nhật – chạm vào đây để tải lại', 0, function () { location.reload(); });
          }
        });
      }
      if (reg.installing) onNew(reg.installing);
      reg.addEventListener('updatefound', function () { onNew(reg.installing); });
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') reg.update().catch(function () {}); });
    }).catch(function () {});
  }
  // warm up solver tables in the background
  setTimeout(getWorker, 300);

  // test hook
  window.__rubik = { state: state, classify: classify, startGuide: startGuide, jumpTo: jumpTo, cube3d: cube3d, show: show };
})();
