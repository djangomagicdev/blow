/*!
 * BLOW — une odyssée blanche
 * Un seul nuage de poudre (WebGL) qui prend six formes successives,
 * un cœur synthétique (Web Audio) qui bat avec lui.
 * Aucun framework, aucune dépendance.
 */
(function () {
  'use strict';

  /* ═════════════════════ utilitaires ═════════════════════ */

  var root = document.documentElement;
  var body = document.body;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var TAU = Math.PI * 2;
  var rnd = Math.random;
  var media = function (q) { return !!(window.matchMedia && window.matchMedia(q).matches); };
  var REDUCED = media('(prefers-reduced-motion: reduce)');
  var COARSE = media('(pointer: coarse)');
  var FINE = !COARSE && media('(hover: hover)');
  var nf = new Intl.NumberFormat('fr-FR');
  var gauss = function () {
    var u = 0, v = 0;
    while (!u) u = rnd();
    while (!v) v = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  };
  var norm3 = function (x, y, z) { var l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };

  /* ═════════════════════ scènes ═════════════════════ */

  var FORM = 0, PARTY = 1, ROUTE = 2, FALL = 3, DUST = 4;

  // bg : couleur du fond peinte par le canvas — spring/damp/jit : physique — cl : vitesse de teinte
  var SCENES = {
    title:   { mode: FORM,  bg: [0.020, 0.020, 0.024], spring: 0.020, damp: 0.86, jit: 0.10, cl: 0.05, reflect: 1, twinkle: 1, breathe: 1 },
    leaf:    { mode: FORM,  bg: [0.012, 0.031, 0.016], spring: 0.016, damp: 0.87, jit: 0.06, cl: 0.04, sway: 0.035 },
    crystal: { mode: FORM,  bg: [0.012, 0.020, 0.040], spring: 0.030, damp: 0.82, jit: 0.02, cl: 0.05, rot: 0.045, delayed: 1, twinkle: 1 },
    party:   { mode: PARTY, bg: [0.036, 0.004, 0.055], spring: 0.090, damp: 0.72, jit: 0.04, cl: 0.35 },
    route:   { mode: ROUTE, bg: [0.036, 0.020, 0.012], spring: 0.070, damp: 0.76, jit: 0.02, cl: 0.20 },
    fall:    { mode: FALL,  bg: [0.035, 0.035, 0.035], spring: 0,     damp: 0.985, jit: 0.03, cl: 0.03 },
    white:   { mode: DUST,  bg: [0.949, 0.941, 0.922], spring: 0,     damp: 0.96, jit: 0.035, cl: 0.025 }
  };
  var STATIC = { title: 1, leaf: 1, crystal: 1 };
  var ACTS = {
    title: ['0', 'Prologue'], leaf: ['I', 'La feuille'], crystal: ['II', 'L’alchimie'],
    party: ['III', 'La fête'], route: ['IV', 'La route'], fall: ['V', 'La descente'], white: ['VI', 'Blanc']
  };

  var state = {
    scene: null, cfg: SCENES.title, mode: FORM, sceneT0: 0,
    hold: true, introUntil: 0, replay: false,
    bg: SCENES.title.bg.slice(), light: false, reflect: 0, horizon: 0,
    center: [0, 0], R: 100, spin: 0, flowMul: 1, path: null,
    colW: 3, ncol: 1, cols: new Float32Array(1), inc: 1
  };

  var T = 0; // horloge de l'œuvre, en secondes

  /* ═════════════════════ rendu ═════════════════════ */

  var canvas = $('#stage');
  var W = 1, H = 1, DPR = 1;
  var renderer = null, ctxLost = false;

  function makeGL(cv) {
    var gl = null;
    try {
      gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }) ||
           cv.getContext('experimental-webgl');
    } catch (e) { gl = null; }
    if (!gl) return null;

    var VS = [
      'attribute vec2 aPos; attribute float aSize; attribute vec4 aCol;',
      'uniform vec2 uRes; uniform float uDpr; uniform float uFlip; uniform float uHorizon; uniform float uReflect; uniform float uTime;',
      'varying vec4 vCol;',
      'void main() {',
      '  vec2 p = aPos; float a = aCol.a; float s = aSize;',
      '  if (uFlip > 0.5) {',
      '    float d = uHorizon - p.y;',
      '    a *= uReflect * step(0.0, d) * exp(-d / (uRes.y * 0.085)) * 0.3;',
      '    p.y = uHorizon + d * 0.72;',
      '    p.x += sin(d * 0.09 + uTime * 1.7) * (0.4 + d * 0.014);',
      '    s *= 1.5;',
      '  }',
      '  vec2 c = p / uRes * 2.0 - 1.0;',
      '  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);',
      '  gl_PointSize = max(s * uDpr, 0.0);',
      '  vCol = vec4(aCol.rgb, a);',
      '}'
    ].join('\n');
    var FS = [
      'precision mediump float;',
      'varying vec4 vCol;',
      'void main() {',
      '  float d = length(gl_PointCoord - vec2(0.5));',
      '  float m = 1.0 - smoothstep(0.1, 0.5, d);',
      '  if (m <= 0.0) discard;',
      '  gl_FragColor = vec4(vCol.rgb, vCol.a * m);',
      '}'
    ].join('\n');

    function shader(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var prog;
    try {
      prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    } catch (e) {
      if (window.console) console.warn('[BLOW] WebGL indisponible :', e.message);
      return false;
    }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    var aPos = gl.getAttribLocation(prog, 'aPos');
    var aSize = gl.getAttribLocation(prog, 'aSize');
    var aCol = gl.getAttribLocation(prog, 'aCol');
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(aSize); gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, 28, 8);
    gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, 28, 12);
    var u = function (n) { return gl.getUniformLocation(prog, n); };
    var uRes = u('uRes'), uDpr = u('uDpr'), uFlip = u('uFlip'), uHorizon = u('uHorizon'), uReflect = u('uReflect'), uTime = u('uTime');
    gl.enable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    var cap = 0;

    return {
      kind: 'webgl',
      resize: function () {
        gl.viewport(0, 0, cv.width, cv.height);
        gl.uniform2f(uRes, W, H);
        gl.uniform1f(uDpr, DPR);
      },
      draw: function (data, n) {
        var bg = state.bg;
        gl.clearColor(bg[0], bg[1], bg[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (state.light) gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        else gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        if (data.length !== cap) { gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); cap = data.length; }
        else gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
        gl.uniform1f(uTime, T);
        if (state.reflect > 0.01) {
          gl.uniform1f(uFlip, 1);
          gl.uniform1f(uHorizon, state.horizon);
          gl.uniform1f(uReflect, state.reflect);
          gl.drawArrays(gl.POINTS, 0, n);
        }
        gl.uniform1f(uFlip, 0);
        gl.drawArrays(gl.POINTS, 0, n);
      }
    };
  }

  function make2D(cv) {
    var c = cv.getContext('2d');
    if (!c) return null;
    return {
      kind: '2d',
      resize: function () {},
      draw: function (data, n) {
        var bg = state.bg;
        c.setTransform(DPR, 0, 0, DPR, 0, 0);
        c.globalCompositeOperation = 'source-over';
        c.globalAlpha = 1;
        c.fillStyle = 'rgb(' + (bg[0] * 255 | 0) + ',' + (bg[1] * 255 | 0) + ',' + (bg[2] * 255 | 0) + ')';
        c.fillRect(0, 0, W, H);
        c.globalCompositeOperation = state.light ? 'source-over' : 'lighter';
        for (var i = 0; i < n; i++) {
          var o = i * 7, a = data[o + 6];
          if (a < 0.02) continue;
          var s = data[o + 2];
          c.globalAlpha = a > 1 ? 1 : a;
          c.fillStyle = 'rgb(' + (Math.min(1, data[o + 3]) * 255 | 0) + ',' + (Math.min(1, data[o + 4]) * 255 | 0) + ',' + (Math.min(1, data[o + 5]) * 255 | 0) + ')';
          c.fillRect(data[o] - s * 0.5, data[o + 1] - s * 0.5, s, s);
        }
      }
    };
  }

  function createRenderer() {
    var r = makeGL(canvas);
    if (r === false) { // contexte WebGL obtenu mais inutilisable : on repart d'un canvas neuf
      var fresh = canvas.cloneNode(false);
      canvas.parentNode.replaceChild(fresh, canvas);
      canvas = fresh;
      r = null;
    }
    return r || make2D(canvas);
  }

  // canvas hors-champ pour échantillonner les formes
  var oc = document.createElement('canvas');
  var ox = oc.getContext('2d', { willReadFrequently: true });

  function measure() {
    W = Math.max(1, Math.round(canvas.clientWidth || window.innerWidth));
    H = Math.max(1, Math.round(canvas.clientHeight || window.innerHeight));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    oc.width = W;
    oc.height = H;
    if (renderer) renderer.resize();
  }

  /* ═════════════════════ particules ═════════════════════ */

  var N = 0;
  var X, Y, VX, VY, TX, TY, BX, BY, SZ, TSZ, SEED, R_, G_, B_, A_, TR, TG, TB, TA, S, OFF, LAT, PHI, DELAY, ROLE, SET, GPU;

  function alloc(n) {
    N = n;
    var F = function () { return new Float32Array(n); };
    X = F(); Y = F(); VX = F(); VY = F(); TX = F(); TY = F(); BX = F(); BY = F();
    SZ = F(); TSZ = F(); SEED = F();
    R_ = F(); G_ = F(); B_ = F(); A_ = F(); TR = F(); TG = F(); TB = F(); TA = F();
    S = F(); OFF = F(); LAT = F(); PHI = F(); DELAY = F();
    ROLE = new Uint8Array(n); SET = new Uint8Array(n);
    GPU = new Float32Array(n * 7);
    for (var i = 0; i < n; i++) {
      SEED[i] = rnd();
      X[i] = W * 0.5; Y[i] = H * 0.43;
      SZ[i] = TSZ[i] = 1;
      R_[i] = G_[i] = B_[i] = 1;
    }
  }

  function particleCount() {
    var n = REDUCED ? 3500 : (W * H < 650000 || COARSE) ? 6500 : 14000;
    if (renderer && renderer.kind === '2d') n = Math.min(n, 2600);
    return n;
  }

  // zone où se dessinent les formes : à droite du texte sur grand écran, en haut sur mobile
  function region() {
    var wide = W >= 900 && W > H * 1.05;
    if (wide) return { x: W * 0.5, y: H * 0.1, w: W * 0.43, h: H * 0.8 };
    return { x: W * 0.06, y: H * 0.1, w: W * 0.88, h: H * 0.6 };
  }

  function sample(draw, step) {
    ox.setTransform(1, 0, 0, 1, 0, 0);
    ox.globalCompositeOperation = 'source-over';
    ox.clearRect(0, 0, W, H);
    ox.save();
    ox.fillStyle = '#fff';
    ox.strokeStyle = '#fff';
    draw(ox);
    ox.restore();
    var d = ox.getImageData(0, 0, W, H).data;
    var out = [];
    for (var y = 0; y < H; y += step) {
      var row = y * W;
      for (var x = 0; x < W; x += step) {
        if (d[((row + x) << 2) + 3] > 128) out.push(x + rnd() * step, y + rnd() * step);
      }
    }
    return out;
  }

  function assign(fill, edge, pe) {
    var nf_ = fill.length / 2, ne = edge ? edge.length / 2 : 0;
    for (var i = 0; i < N; i++) {
      var arr = fill, n = nf_;
      if (ne && (rnd() < pe || !nf_)) { arr = edge; n = ne; }
      if (!n) { BX[i] = W * 0.5; BY[i] = H * 0.5; continue; }
      var j = (rnd() * n) | 0;
      BX[i] = arr[2 * j] + (rnd() - 0.5) * 0.8;
      BY[i] = arr[2 * j + 1] + (rnd() - 0.5) * 0.8;
    }
  }

  var STEP = function () { return W * H < 700000 ? 1 : 2; };
  var FAMILY = '"Bodoni Moda", "Bodoni 72", Didot, Georgia, serif';

  /* ───── Prologue : le mot, posé sur un miroir noir ───── */
  function buildTitle() {
    var size = 100;
    ox.font = '900 ' + size + 'px ' + FAMILY;
    var mw = ox.measureText('BLOW').width || 330;
    size = Math.min(size * (W * (W < 600 ? 0.86 : 0.72)) / mw, H * 0.46);
    var cy = H * 0.43;
    var base = cy + size * 0.35;
    state.horizon = base + size * 0.04;
    state.center = [W * 0.5, cy];
    var font = '900 ' + size + 'px ' + FAMILY;
    var fill = sample(function (c) { c.font = font; c.textAlign = 'center'; c.fillText('BLOW', W * 0.5, base); }, STEP());
    var edge = sample(function (c) { c.font = font; c.textAlign = 'center'; c.lineWidth = 1.25; c.strokeText('BLOW', W * 0.5, base); }, 1);
    assign(fill, edge, 0.32);
    for (var i = 0; i < N; i++) {
      var w = 0.86 + rnd() * 0.14;
      TR[i] = w; TG[i] = w * 0.985; TB[i] = w * 0.955;
      TA[i] = 0.55 + rnd() * 0.45;
      TSZ[i] = 0.8 + Math.pow(rnd(), 3) * 2.4;
    }
    var sub = $('#hero-sub');
    if (sub) sub.style.setProperty('--sub-top', Math.min(H * 0.9, state.horizon + size * 0.62).toFixed(0) + 'px');
  }

  /* ───── I. La feuille : Erythroxylum coca, ses deux nervures en arc ───── */
  function buildLeaf() {
    var r = region();
    var cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
    var L = Math.min(r.w * 0.98, r.h * 0.9);
    var rot = -0.62;
    state.center = [cx, cy];
    var hw = function (y) { return L * 0.26 * Math.sqrt(Math.max(0, 1 - Math.pow(y / (L * 0.5), 2))); };
    var outline = function (c) {
      c.beginPath();
      c.moveTo(0, -L * 0.5);
      c.bezierCurveTo(L * 0.36, -L * 0.34, L * 0.3, L * 0.3, 0, L * 0.45);
      c.bezierCurveTo(-L * 0.3, L * 0.3, -L * 0.36, -L * 0.34, 0, -L * 0.5);
      c.closePath();
    };
    var veins = function (c) {
      for (var k = 1; k < 10; k++) {
        var y = -L * 0.4 + k * L * 0.082, w = hw(y) * 0.92;
        c.moveTo(0, y); c.quadraticCurveTo(w * 0.55, y - L * 0.02, w, y - L * 0.075);
        c.moveTo(0, y); c.quadraticCurveTo(-w * 0.55, y - L * 0.02, -w, y - L * 0.075);
      }
    };
    var xf = function (c) { c.translate(cx, cy); c.rotate(rot); };
    var fill = sample(function (c) {
      xf(c); outline(c); c.fill();
      c.globalCompositeOperation = 'destination-out';
      c.lineCap = 'round';
      c.lineWidth = Math.max(2, L * 0.014);
      c.beginPath(); c.moveTo(0, -L * 0.48); c.lineTo(0, L * 0.45); c.stroke();
      c.lineWidth = Math.max(1, L * 0.0055);
      c.beginPath(); veins(c); c.stroke();
    }, STEP() + 1);
    var edge = sample(function (c) {
      xf(c); c.lineCap = 'round';
      c.lineWidth = 1.6; outline(c); c.stroke();
      c.lineWidth = Math.max(1.6, L * 0.006);
      c.beginPath(); c.moveTo(0, -L * 0.47); c.lineTo(0, L * 0.6); c.stroke();
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(0, -L * 0.36); c.quadraticCurveTo(L * 0.15, 0, 0, L * 0.38);
      c.moveTo(0, -L * 0.36); c.quadraticCurveTo(-L * 0.15, 0, 0, L * 0.38);
      c.stroke();
    }, 1);
    assign(fill, edge, 0.42);
    for (var i = 0; i < N; i++) {
      if (rnd() < 0.07) { // l'alcaloïde caché dans la feuille
        TR[i] = TG[i] = TB[i] = 0.96; TA[i] = 0.9; TSZ[i] = 1.5;
      } else {
        var v = rnd();
        TR[i] = 0.3 + v * 0.25; TG[i] = 0.55 + v * 0.3; TB[i] = 0.22 + v * 0.15;
        TA[i] = 0.45 + rnd() * 0.45;
        TSZ[i] = 0.8 + Math.pow(rnd(), 3) * 2;
      }
    }
  }

  /* ───── II. L'alchimie : un cristal hexagonal qui pousse depuis son cœur ───── */
  function buildCrystal() {
    var r = region();
    var cx = r.x + r.w * 0.5, cy = r.y + r.h * 0.5;
    var R = Math.min(r.w, r.h) * 0.47;
    state.center = [cx, cy];
    var lw = Math.max(1.6, R * 0.026);
    var pts = sample(function (c) {
      c.translate(cx, cy);
      c.lineCap = 'round'; c.lineJoin = 'round';
      var br = [[0.3, 0.2], [0.5, 0.3], [0.68, 0.22], [0.84, 0.12]];
      for (var k = 0; k < 6; k++) {
        c.save();
        c.rotate(k * TAU / 6);
        c.lineWidth = lw;
        c.beginPath();
        c.moveTo(0, -R * 0.1); c.lineTo(0, -R);
        for (var b = 0; b < br.length; b++) {
          var y = -R * br[b][0], len = R * br[b][1];
          for (var s = -1; s <= 1; s += 2) {
            var ex = s * len * 0.866, ey = y - len * 0.5;
            c.moveTo(0, y); c.lineTo(ex, ey);
            if (br[b][1] > 0.18) {
              var mx = ex * 0.55, my = y + (ey - y) * 0.55;
              c.moveTo(mx, my); c.lineTo(mx, my - len * 0.32);
            }
          }
        }
        c.stroke();
        c.beginPath();
        c.moveTo(0, -R * 1.05); c.lineTo(R * 0.035, -R * 0.975); c.lineTo(0, -R * 0.9); c.lineTo(-R * 0.035, -R * 0.975);
        c.closePath(); c.fill();
        c.restore();
      }
      c.lineWidth = lw * 0.8;
      [0.17, 0.09].forEach(function (f) {
        c.beginPath();
        for (var k = 0; k <= 6; k++) {
          var a = k * TAU / 6 - Math.PI / 2;
          if (k) c.lineTo(Math.cos(a) * R * f, Math.sin(a) * R * f); else c.moveTo(Math.cos(a) * R * f, Math.sin(a) * R * f);
        }
        c.stroke();
      });
    }, 1);
    assign(pts, null, 0);
    for (var i = 0; i < N; i++) {
      if (SEED[i] < 0.07) { // poussière de givre en suspension
        var a = rnd() * TAU, d = R * (0.2 + rnd() * 1.0);
        BX[i] = cx + Math.cos(a) * d; BY[i] = cy + Math.sin(a) * d;
        TSZ[i] = 0.7 + rnd(); TA[i] = 0.25 + rnd() * 0.3;
      } else {
        TSZ[i] = 0.8 + Math.pow(rnd(), 3) * 2.2;
        TA[i] = 0.5 + rnd() * 0.5;
      }
      var v = rnd();
      TR[i] = 0.72 + v * 0.25; TG[i] = 0.84 + v * 0.15; TB[i] = 1;
      DELAY[i] = (Math.hypot(BX[i] - cx, BY[i] - cy) / R) * 1.7 + rnd() * 0.3;
    }
  }

  /* ───── III. La fête : une boule à facettes et ses reflets sur les murs ───── */
  var PARTY_COLS = [[1, 0.18, 0.62], [0.18, 0.9, 1], [0.62, 0.3, 1], [1, 0.78, 0.35], [1, 1, 1]];
  var L1 = norm3(-0.75, 0.45, 0.5), L2 = norm3(0.8, -0.25, 0.55), L3 = norm3(0.25, 0.5, 0.83);
  function buildParty() {
    var r = region();
    state.center = [r.x + r.w * 0.5, r.y + r.h * 0.48];
    state.R = Math.min(r.w, r.h) * 0.34;
    var nb = 18, bandH = Math.PI / nb;
    var grain = clamp(state.R / 130, 1, 1.9); // des tuiles pleines, quelle que soit la taille de la boule
    for (var i = 0; i < N; i++) {
      if (SEED[i] < 0.7) {
        ROLE[i] = 0;
        var lat;
        do { lat = -Math.PI / 2 + (((rnd() * nb) | 0) + 0.5) * bandH; } while (rnd() > Math.cos(lat));
        var nfc = Math.max(5, Math.round(34 * Math.cos(lat)));
        var f = (rnd() * nfc) | 0;
        LAT[i] = lat + (rnd() - 0.5) * bandH * 0.62;
        PHI[i] = ((f + 0.5 + (rnd() - 0.5) * 0.62) / nfc) * TAU;
        TSZ[i] = (1.4 + rnd() * 1.1) * grain;
      } else {
        ROLE[i] = 1;
        OFF[i] = 1.35 + Math.pow(rnd(), 0.8) * 3.4;
        PHI[i] = rnd() * TAU;
        LAT[i] = (rnd() - 0.5) * 2.2;
        var col = PARTY_COLS[(rnd() * PARTY_COLS.length) | 0];
        TR[i] = col[0]; TG[i] = col[1]; TB[i] = col[2];
        TSZ[i] = 1.4 + Math.pow(rnd(), 2) * 4;
      }
    }
  }

  /* ───── IV. La route : un flux des Andes jusqu'à la rue ───── */
  var STATIONS = [['Andes', 0.02, 0.9], ['Jungle', 0.17, 0.64], ['Port', 0.31, 0.55], ['Atlantique', 0.55, 0.72], ['Anvers · Rotterdam', 0.78, 0.38], ['La rue', 0.97, 0.1]];
  var STAGE_STATION = [0, 1, 2, 4, 5];
  var GRAD = [[0, 0.42, 0.72, 0.3], [0.2, 0.96, 0.96, 0.94], [0.6, 1, 0.76, 0.33], [1, 0.92, 0.12, 0.16]];

  function buildPath(pts, n) {
    var P = [pts[0]].concat(pts, [pts[pts.length - 1]]);
    var raw = [], k, s;
    for (k = 1; k < P.length - 2; k++) {
      var p0 = P[k - 1], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2];
      for (s = 0; s < 40; s++) {
        var t = s / 40, t2 = t * t, t3 = t2 * t;
        raw.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
        ]);
      }
    }
    raw.push(pts[pts.length - 1]);
    var cum = [0];
    for (k = 1; k < raw.length; k++) cum.push(cum[k - 1] + Math.hypot(raw[k][0] - raw[k - 1][0], raw[k][1] - raw[k - 1][1]));
    var total = cum[cum.length - 1] || 1, lut = new Float32Array(n * 4), j = 0, i;
    for (i = 0; i < n; i++) {
      var d = (i / (n - 1)) * total;
      while (j < cum.length - 2 && cum[j + 1] < d) j++;
      var f = (d - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
      lut[i * 4] = lerp(raw[j][0], raw[j + 1][0], f);
      lut[i * 4 + 1] = lerp(raw[j][1], raw[j + 1][1], f);
    }
    for (i = 0; i < n; i++) {
      var a = Math.max(0, i - 1) * 4, b = Math.min(n - 1, i + 1) * 4;
      var dx = lut[b] - lut[a], dy = lut[b + 1] - lut[a + 1], l = Math.hypot(dx, dy) || 1;
      lut[i * 4 + 2] = -dy / l;
      lut[i * 4 + 3] = dx / l;
    }
    return { lut: lut, n: n };
  }

  function buildRoute() {
    var r = region();
    var pts = STATIONS.map(function (s) { return [r.x + s[1] * r.w, r.y + s[2] * r.h]; });
    state.path = buildPath(pts, 600);
    for (var i = 0; i < N; i++) {
      S[i] = rnd();
      OFF[i] = gauss() * 0.9;
      LAT[i] = 0.028 + rnd() * 0.035; // vitesse propre
      TSZ[i] = 0.8 + Math.pow(rnd(), 2.5) * 2;
    }
    placeLabels(pts);
  }

  /* ───── V. La descente : tout retombe, s'entasse, ne tient pas ───── */
  function buildFall() {
    state.colW = W < 600 ? 2 : 3;
    state.ncol = Math.ceil(W / state.colW) + 1;
    state.cols = new Float32Array(state.ncol);
    state.inc = (H * 0.1 * state.ncol) / N;
    SET.fill(0);
    for (var i = 0; i < N; i++) {
      DELAY[i] = 0.1 + SEED[i] * 2.4;
      VX[i] += gauss() * 2.2;   // la poudre se disperse avant de tomber
      VY[i] -= rnd() * 1.5;
      var v = 0.5 + rnd() * 0.3;
      TR[i] = TG[i] = TB[i] = v;
      TA[i] = 0.55 + rnd() * 0.3;
    }
  }

  /* ───── VI. Blanc : il ne reste qu'une poussière dans la lumière ───── */
  function buildWhite() {
    SET.fill(0);
    for (var i = 0; i < N; i++) {
      var v = 0.1 + rnd() * 0.12;
      TR[i] = TG[i] = TB[i] = v;
      TA[i] = SEED[i] < 0.5 ? 0.06 + rnd() * 0.18 : 0;
      TSZ[i] = 0.7 + Math.pow(rnd(), 2) * 1.6;
      VY[i] -= rnd() * 1.5;
      VX[i] += (rnd() - 0.5) * 1.2;
    }
  }

  var BUILDERS = { title: buildTitle, leaf: buildLeaf, crystal: buildCrystal, party: buildParty, route: buildRoute, fall: buildFall, white: buildWhite };
  var cache = {};

  function build(name) {
    var key = name + ':' + W + 'x' + H + ':' + N;
    var c = cache[name];
    if (c && c.key === key) {
      BX.set(c.bx); BY.set(c.by); TR.set(c.tr); TG.set(c.tg); TB.set(c.tb); TA.set(c.ta); TSZ.set(c.ts); DELAY.set(c.dl);
      state.center = c.center.slice();
      state.horizon = c.horizon;
    } else {
      BUILDERS[name]();
      if (STATIC[name]) {
        cache[name] = {
          key: key, bx: BX.slice(), by: BY.slice(), tr: TR.slice(), tg: TG.slice(), tb: TB.slice(),
          ta: TA.slice(), ts: TSZ.slice(), dl: DELAY.slice(), center: state.center.slice(), horizon: state.horizon
        };
      }
    }
    if (SCENES[name].mode === FORM) { TX.set(BX); TY.set(BY); }
  }

  /* ───── cibles dynamiques ───── */

  function targetsForm(sceneT) {
    var cfg = state.cfg, i;
    var ang = (cfg.rot ? sceneT * cfg.rot : 0) + (cfg.sway ? Math.sin(T * 0.45) * cfg.sway : 0);
    if (ang) {
      var c = Math.cos(ang), s = Math.sin(ang), cx = state.center[0], cy = state.center[1];
      for (i = 0; i < N; i++) {
        var dx = BX[i] - cx, dy = BY[i] - cy;
        TX[i] = cx + dx * c - dy * s;
        TY[i] = cy + dx * s + dy * c;
      }
    } else if (cfg.breathe) {
      var t = T * 1.2;
      for (i = 0; i < N; i++) { TX[i] = BX[i]; TY[i] = BY[i] + Math.sin(t + SEED[i] * TAU) * 0.7; }
    }
  }

  function targetsParty(dt) {
    state.spin += dt * (0.22 + clamp((heart.bpm - 80) / 95, 0, 1) * 0.65);
    var sp = state.spin, env = beatEnv();
    var cx = state.center[0], cy = state.center[1], Rb = state.R * (1 + 0.045 * env);
    var flash = 0.55 + 0.75 * env, tt = T * 3;
    for (var i = 0; i < N; i++) {
      if (ROLE[i] === 0) {
        var lat = LAT[i], ph = PHI[i] + sp, cl = Math.cos(lat);
        var nx = cl * Math.sin(ph), ny = Math.sin(lat), nz = cl * Math.cos(ph);
        TX[i] = cx + nx * Rb;
        TY[i] = cy - ny * Rb;
        if (nz < -0.05) { TA[i] = 0.03; continue; }
        var d1 = nx * L1[0] + ny * L1[1] + nz * L1[2]; d1 = d1 > 0 ? d1 * d1 * 1.3 : 0;
        var d2 = nx * L2[0] + ny * L2[1] + nz * L2[2]; d2 = d2 > 0 ? d2 * d2 * 1.2 : 0;
        var d3 = nx * L3[0] + ny * L3[1] + nz * L3[2]; d3 = d3 > 0 ? d3 : 0;
        d3 *= d3; d3 *= d3; d3 *= d3 * d3 * d3; // ^16 : l'éclat blanc
        d3 *= 2.4;
        if (SEED[i] > 0.985) { var gl = Math.sin(tt * 1.4 + SEED[i] * 300); gl *= gl; gl *= gl; gl *= gl; d3 += gl * 1.6; } // facettes qui accrochent la lumière
        var base = 0.2 + 0.3 * nz;
        TR[i] = base * 0.9 + 1.2 * d1 + 0.15 * d2 + d3;
        TG[i] = base * 0.9 + 0.2 * d1 + 0.9 * d2 + d3;
        TB[i] = base + 0.7 * d1 + 1.1 * d2 + d3;
        TA[i] = 0.5 + 0.5 * nz;
      } else {
        var a = PHI[i] + sp * 0.55, ca = Math.cos(a), sa = Math.sin(a), o = OFF[i];
        TX[i] = cx + ca * Rb * o * 1.25;
        TY[i] = cy + LAT[i] * Rb * 1.1 + sa * Rb * o * 0.2;
        TA[i] = (0.18 + 0.45 * (sa * 0.5 + 0.5)) * flash * (0.6 + 0.4 * Math.sin(tt + SEED[i] * 60));
      }
    }
  }

  function targetsRoute(dt) {
    var P = state.path;
    if (!P) return;
    var lut = P.lut, n = P.n, mul = state.flowMul * dt;
    for (var i = 0; i < N; i++) {
      var s = S[i] + LAT[i] * mul, wrap = false;
      if (s >= 1) { s -= 1; wrap = true; }
      S[i] = s;
      var f = s * (n - 1), i0 = f | 0, fr = f - i0, a = i0 * 4, b = Math.min(n - 1, i0 + 1) * 4;
      var px = lut[a] + (lut[b] - lut[a]) * fr, py = lut[a + 1] + (lut[b + 1] - lut[a + 1]) * fr;
      var sn = Math.sin(Math.PI * s), spread = 2.5 + 26 * sn * sn;
      var tx = px + lut[a + 2] * OFF[i] * spread, ty = py + lut[a + 3] * OFF[i] * spread;
      TX[i] = tx; TY[i] = ty;
      if (wrap) { X[i] = tx; Y[i] = ty; VX[i] = 0; VY[i] = 0; A_[i] = 0; }
      var k = 0;
      while (k < GRAD.length - 2 && s > GRAD[k + 1][0]) k++;
      var g0 = GRAD[k], g1 = GRAD[k + 1], gt = clamp((s - g0[0]) / (g1[0] - g0[0]), 0, 1);
      TR[i] = lerp(g0[1], g1[1], gt); TG[i] = lerp(g0[2], g1[2], gt); TB[i] = lerp(g0[3], g1[3], gt);
      TA[i] = 0.75 * Math.min(1, s * 25, (1 - s) * 25);
    }
  }

  /* ───── la boucle physique ───── */

  function step(dt, k) {
    var cfg = state.cfg, mode = state.mode, sceneT = T - state.sceneT0;
    if (mode === FORM) targetsForm(sceneT);
    else if (mode === PARTY) targetsParty(dt);
    else if (mode === ROUTE) targetsRoute(dt);

    var intro = T < state.introUntil;
    var sp = intro ? 0.0022 : cfg.spring;
    var damp = Math.pow(intro ? 0.952 : cfg.damp, k);
    var jit = cfg.jit * k;
    var cl = 1 - Math.pow(1 - cfg.cl, k), sl = 1 - Math.pow(0.9, k);
    var delayed = !!cfg.delayed && !intro, twinkle = !!cfg.twinkle;
    var isFall = mode === FALL, isDust = mode === DUST;
    var wind = mouse.active, mx = mouse.x, my = mouse.y, R = mouse.R, R2 = R * R;
    var mvx = mouse.svx, mvy = mouse.svy, ms = Math.min(45, Math.hypot(mvx, mvy));
    var push = 0.35 + ms * 0.1;
    var g = 0.085 * k, colW = state.colW, cols = state.cols, ncol = state.ncol, inc = state.inc;
    var tw = T * 2.4;

    for (var i = 0; i < N; i++) {
      var x = X[i], y = Y[i], vx = VX[i], vy = VY[i], dx, dy, c;
      if (isFall && SET[i] === 1) {
        // grain posé : seul un souffle peut le soulever
        if (wind && ms > 1.2) {
          dx = x - mx; dy = y - my;
          if (dx * dx + dy * dy < R2) {
            SET[i] = 0;
            c = (x / colW) | 0;
            if (c >= 0 && c < ncol) cols[c] = Math.max(0, cols[c] - inc);
            vx = mvx * 0.35 + (rnd() - 0.5) * 2;
            vy = mvy * 0.35 - 1.5 - rnd() * 2.5;
          }
        }
      } else {
        if (isFall) {
          if (sceneT > DELAY[i]) { vy += g; vx += Math.sin(T * 0.8 + SEED[i] * 40) * 0.012 * k; }
          else { vx += (rnd() - 0.5) * jit; vy += (rnd() - 0.5) * jit; }
        } else if (isDust) {
          vy -= 0.0045 * k;
          vx += (rnd() - 0.5) * jit; vy += (rnd() - 0.5) * jit;
        } else {
          if (delayed && sceneT < DELAY[i]) { vx += (rnd() - 0.5) * 0.05 * k; vy += (rnd() - 0.5) * 0.05 * k; }
          else { vx += (TX[i] - x) * sp * k; vy += (TY[i] - y) * sp * k; }
          vx += (rnd() - 0.5) * jit; vy += (rnd() - 0.5) * jit;
        }
        if (wind) {
          dx = x - mx; dy = y - my;
          var d2 = dx * dx + dy * dy;
          if (d2 < R2) {
            var d = Math.sqrt(d2) + 0.01, f = 1 - d / R, f2 = f * f * k;
            vx += (dx / d * push + mvx * 0.2) * f2;
            vy += (dy / d * push + mvy * 0.2) * f2;
          }
        }
        vx *= damp; vy *= damp;
        x += vx * k; y += vy * k;
        if (isFall) {
          if (x < 0) { x = 0; vx = -vx * 0.3; } else if (x > W - 1) { x = W - 1; vx = -vx * 0.3; }
          c = (x / colW) | 0;
          var h = cols[c], ground = H - h;
          if (y >= ground) {
            var hl = c > 0 ? cols[c - 1] : 1e9, hr = c < ncol - 1 ? cols[c + 1] : 1e9;
            if (hl < h - inc * 1.2 || hr < h - inc * 1.2) {
              x += hl < hr ? -colW : colW; y = ground - 0.5; vy *= 0.25; vx *= 0.5;
            } else {
              y = ground - rnd() * inc * 0.6;
              cols[c] = h + inc;
              SET[i] = 1; vx = 0; vy = 0; TA[i] = 0.8;
            }
          }
        } else if (isDust) {
          if (y < -12) { y = H + 12; x = rnd() * W; }
          if (x < -12) x = W + 12; else if (x > W + 12) x = -12;
        }
      }
      X[i] = x; Y[i] = y; VX[i] = vx; VY[i] = vy;

      var ta = TA[i];
      if (twinkle && SEED[i] > 0.9) ta *= 0.3 + 0.7 * Math.abs(Math.sin(tw + SEED[i] * 97));
      R_[i] += (TR[i] - R_[i]) * cl;
      G_[i] += (TG[i] - G_[i]) * cl;
      B_[i] += (TB[i] - B_[i]) * cl;
      A_[i] += (ta - A_[i]) * cl;
      SZ[i] += (TSZ[i] - SZ[i]) * sl;

      var o = i * 7;
      GPU[o] = x; GPU[o + 1] = y; GPU[o + 2] = SZ[i];
      GPU[o + 3] = R_[i]; GPU[o + 4] = G_[i]; GPU[o + 5] = B_[i]; GPU[o + 6] = A_[i];
    }
  }

  function burst() {
    var cx = W * 0.5, cy = state.center[1] || H * 0.43;
    for (var i = 0; i < N; i++) {
      var a = rnd() * TAU, s = Math.pow(rnd(), 0.6) * (REDUCED ? 4 : 34);
      X[i] = cx + Math.cos(a) * 3; Y[i] = cy + Math.sin(a) * 3;
      VX[i] = Math.cos(a) * s; VY[i] = Math.sin(a) * s * 0.7;
      A_[i] = 1;
    }
    state.introUntil = T + (REDUCED ? 0.2 : 1.15);
    Sound.whoosh(1.4);
  }

  function impulse(px, py, power) {
    var R = 260, R2 = R * R;
    for (var i = 0; i < N; i++) {
      var dx = X[i] - px, dy = Y[i] - py, d2 = dx * dx + dy * dy;
      if (d2 < R2) {
        var d = Math.sqrt(d2) + 0.5, f = 1 - d / R;
        VX[i] += (dx / d) * f * power * (0.6 + rnd() * 0.8);
        VY[i] += (dy / d) * f * power * (0.6 + rnd() * 0.8);
        if (SET[i]) {
          SET[i] = 0;
          var c = (X[i] / state.colW) | 0;
          if (c >= 0 && c < state.ncol) state.cols[c] = Math.max(0, state.cols[c] - state.inc);
        }
      }
    }
    Sound.whoosh(1);
  }

  /* ═════════════════════ cœur ═════════════════════ */

  var heart = { on: false, bpm: 82, target: 82, next: 0, last: -10, interval: 0.73, irregular: false };

  function beatEnv() {
    var t = T - heart.last;
    if (t < 0 || t > 1.2) return 0;
    return Math.exp(-t * 9) + (t > 0.16 ? 0.55 * Math.exp(-(t - 0.16) * 11) : 0);
  }

  function updateHeart(dt) {
    if (state.scene === 'party') heart.bpm += (heart.target - heart.bpm) * Math.min(1, dt * 1.5);
    if (!heart.on || state.hold) return;
    if (T >= heart.next) {
      var iv = 60 / heart.bpm;
      if (heart.irregular) {
        iv *= 0.75 + rnd() * 0.55;
        if (rnd() < 0.12) iv *= 1.6; // le battement qui manque
      }
      heart.last = T; heart.interval = iv; heart.next = T + iv;
      onBeat(iv);
    }
  }

  var bpmEl = $('#bpm'), bpm2El = $('#bpm2');
  function onBeat(iv) {
    Sound.beat(heart.irregular ? 0.5 + rnd() * 0.3 : 1);
    if (state.scene === 'party') {
      Sound.hat(iv / 2);
      if (bpmEl) bpmEl.textContent = Math.round(heart.bpm);
      if (!REDUCED) {
        for (var j = 0; j < N * 0.02; j++) {
          var i = (rnd() * N) | 0;
          if (ROLE[i] === 1) { VX[i] += (rnd() - 0.5) * 14; VY[i] += (rnd() - 0.5) * 14; }
        }
      }
    } else if (bpm2El) {
      bpm2El.textContent = Math.round(60 / iv);
    }
  }

  var gk = function (x, m, s) { return Math.exp(-((x - m) * (x - m)) / (2 * s * s)); };
  function ecg(tau, iv) {
    var tw = Math.min(0.3, iv * 0.38);
    return -0.12 * gk(tau, 0.012, 0.008) + gk(tau, 0.035, 0.009) - 0.28 * gk(tau, 0.058, 0.01) +
      0.22 * gk(tau, tw, 0.045) + 0.1 * gk(tau, iv - 0.13, 0.025);
  }

  function Monitor(cv) {
    this.cv = cv;
    this.c = cv.getContext('2d');
    this.kind = cv.getAttribute('data-ecg');
    this.color = this.kind === 'party' ? '#ff3ea5' : '#a8a6a2';
    this.vis = false;
    this.resize();
  }
  Monitor.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.cv.width = Math.round(this.w * d); this.cv.height = Math.round(this.h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
    this.x = 0; this.y = null;
  };
  Monitor.prototype.step = function (dt) {
    if (!this.vis || !this.c) return;
    var c = this.c, w = this.w, h = this.h;
    var live = heart.on && state.scene === this.kind;
    var amp = this.kind === 'fall' ? 0.6 : 1;
    var nx = this.x + dt * w / 2.4, sub = 4;
    c.clearRect(this.x + 1, 0, (nx - this.x) + 18, h);
    c.strokeStyle = this.color; c.lineWidth = 1.6; c.lineJoin = 'round'; c.lineCap = 'round';
    c.shadowColor = this.color; c.shadowBlur = 8;
    c.beginPath();
    var y0 = this.y;
    for (var j = 1; j <= sub; j++) {
      var tt = T - dt * (1 - j / sub), tau = tt - heart.last;
      var v = live && tau >= 0 ? ecg(tau, heart.interval) * amp : 0;
      var y = h * 0.62 - v * h * 0.48;
      var xx = this.x + (nx - this.x) * (j / sub);
      if (j === 1) c.moveTo(this.x, y0 == null ? y : y0);
      c.lineTo(xx, y);
      this.y = y;
    }
    c.stroke();
    this.x = nx;
    if (this.x > w) { this.x = 0; this.y = null; c.clearRect(0, 0, 18, h); }
  };

  /* ═════════════════════ son (tout est synthétisé) ═════════════════════ */

  // drone, coupure du filtre, désaccord (cents), grondement, nappe
  var SOUND = {
    title: [0.16, 380, 0, 0, 0], leaf: [0.18, 640, 0, 0, 0.012], crystal: [0.08, 1200, 0, 0, 0.02],
    party: [0.15, 1700, 0, 0, 0], route: [0.14, 300, -500, 0.32, 0], fall: [0.12, 210, -1200, 0.06, 0],
    white: [0.02, 520, 0, 0, 0.06]
  };
  var NOTES = [880, 987.77, 1108.73, 1318.51, 1479.98, 1760, 1975.53, 2217.46, 2637.02];

  var Sound = {
    ready: false, on: false, ctx: null, _bt: 0,
    init: function () {
      if (this.ready) return true;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      var ctx;
      try { ctx = new AC(); } catch (e) { return false; }
      var self = this;
      this.ctx = ctx;
      var master = this.master = ctx.createGain();
      master.gain.value = 0;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 3.5;
      master.connect(comp); comp.connect(ctx.destination);

      var verb = this.verb = ctx.createConvolver();
      verb.buffer = this.impulse(3.4, 2.6);
      var wet = ctx.createGain(); wet.gain.value = 0.55;
      verb.connect(wet); wet.connect(master);
      this.noise = this.noiseBuffer(2.5);

      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass'; this.filter.frequency.value = 380; this.filter.Q.value = 3.5;
      this.drone = ctx.createGain(); this.drone.gain.value = 0;
      this.filter.connect(this.drone); this.drone.connect(master); this.drone.connect(verb);
      this.oscs = [[55, 'sawtooth', 0.05], [55.15, 'triangle', 0.22], [82.41, 'triangle', 0.1], [110.2, 'sine', 0.12], [164.81, 'sine', 0.035]].map(function (p) {
        var o = ctx.createOscillator(); o.type = p[1]; o.frequency.value = p[0];
        var g = ctx.createGain(); g.gain.value = p[2];
        o.connect(g); g.connect(self.filter); o.start();
        return o;
      });
      var lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
      var lg = ctx.createGain(); lg.gain.value = 120;
      lfo.connect(lg); lg.connect(this.filter.frequency); lfo.start();

      this.pad = ctx.createGain(); this.pad.gain.value = 0;
      this.pad.connect(verb); this.pad.connect(master);
      [220, 277.18, 329.63, 440, 554.37].forEach(function (f, i) {
        var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = (i - 2) * 3;
        var g = ctx.createGain(); g.gain.value = 0.2 / (1 + i * 0.4);
        o.connect(g); g.connect(self.pad); o.start();
      });

      var ns = ctx.createBufferSource(); ns.buffer = this.noise; ns.loop = true;
      this.breathF = ctx.createBiquadFilter(); this.breathF.type = 'bandpass'; this.breathF.frequency.value = 700; this.breathF.Q.value = 0.9;
      this.breath = ctx.createGain(); this.breath.gain.value = 0;
      ns.connect(this.breathF); this.breathF.connect(this.breath); this.breath.connect(master); this.breath.connect(verb); ns.start();

      var rs = ctx.createBufferSource(); rs.buffer = this.noise; rs.loop = true; rs.playbackRate.value = 0.6;
      var rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 120;
      this.rumble = ctx.createGain(); this.rumble.gain.value = 0;
      rs.connect(rf); rf.connect(this.rumble); this.rumble.connect(master); rs.start();

      this.ready = true;
      return true;
    },
    impulse: function (sec, decay) {
      var ctx = this.ctx, rate = ctx.sampleRate, len = (rate * sec) | 0, b = ctx.createBuffer(2, len, rate);
      for (var ch = 0; ch < 2; ch++) {
        var d = b.getChannelData(ch);
        for (var i = 0; i < len; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
      return b;
    },
    noiseBuffer: function (sec) {
      var ctx = this.ctx, len = (ctx.sampleRate * sec) | 0, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = rnd() * 2 - 1;
      return b;
    },
    to: function (param, v, tc) { param.setTargetAtTime(v, this.ctx.currentTime, tc); },
    toggle: function (force) {
      var want = typeof force === 'boolean' ? force : !this.on;
      if (want && !this.init()) return false;
      this.on = want;
      if (this.ctx) {
        if (want && this.ctx.state === 'suspended') this.ctx.resume();
        this.to(this.master.gain, want ? 0.9 : 0, 0.35);
        if (want) this.scene(state.scene || 'title');
      }
      return this.on;
    },
    scene: function (name) {
      if (!this.ready) return;
      var p = SOUND[name] || SOUND.title, self = this;
      this.to(this.drone.gain, p[0], 1.2);
      this.to(this.filter.frequency, p[1], 1.6);
      this.oscs.forEach(function (o) { self.to(o.detune, p[2], name === 'fall' ? 3.5 : 1.4); });
      this.to(this.rumble.gain, p[3], 1.5);
      this.to(this.pad.gain, p[4], 2.5);
    },
    thump: function (t, a) {
      var ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(a, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.26);
    },
    beat: function (amp) {
      if (!this.on) return;
      var t = this.ctx.currentTime + 0.01;
      this.thump(t, 0.85 * amp);
      this.thump(t + 0.16, 0.5 * amp);
    },
    hat: function (delay) {
      if (!this.on) return;
      var ctx = this.ctx, t = ctx.currentTime + delay;
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = this.noise;
      f.type = 'highpass'; f.frequency.value = 7000;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      s.connect(f); f.connect(g); g.connect(this.master);
      s.start(t, rnd() * 2, 0.08);
    },
    chime: function () {
      if (!this.on) return;
      var ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = NOTES[(rnd() * NOTES.length) | 0];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(g); g.connect(this.verb);
      var dry = ctx.createGain(); dry.gain.value = 0.35; g.connect(dry); dry.connect(this.master);
      o.start(t); o.stop(t + 2.7);
    },
    whoosh: function (p) {
      if (!this.on) return;
      var ctx = this.ctx, t = ctx.currentTime;
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = this.noise;
      f.type = 'bandpass'; f.Q.value = 1.2;
      f.frequency.setValueAtTime(300, t);
      f.frequency.exponentialRampToValueAtTime(2600, t + 0.35);
      f.frequency.exponentialRampToValueAtTime(500, t + 0.9);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.26 * (p || 1), t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
      s.connect(f); f.connect(g); g.connect(this.master); g.connect(this.verb);
      s.start(t, rnd(), 1.1);
    },
    breathe: function (speed) {
      if (!this.on || (++this._bt % 3)) return;
      var t = this.ctx.currentTime;
      this.breath.gain.setTargetAtTime(Math.min(0.2, speed * 0.008), t, 0.09);
      this.breathF.frequency.setTargetAtTime(450 + Math.min(1800, speed * 55), t, 0.12);
    },
    suspend: function (b) {
      if (!this.ctx) return;
      if (b) this.ctx.suspend(); else if (this.on) this.ctx.resume();
    }
  };

  /* ═════════════════════ entrées ═════════════════════ */

  var mouse = { x: -1e4, y: -1e4, px: -1e4, py: -1e4, svx: 0, svy: 0, active: false, R: COARSE ? 90 : 120 };

  function setPointer(x, y) {
    if (!mouse.active) { mouse.px = x; mouse.py = y; }
    mouse.x = x; mouse.y = y; mouse.active = true;
  }
  window.addEventListener('pointermove', function (e) { setPointer(e.clientX, e.clientY); }, { passive: true });
  window.addEventListener('touchstart', function (e) { var t = e.touches[0]; if (t) setPointer(t.clientX, t.clientY); }, { passive: true });
  window.addEventListener('touchmove', function (e) { var t = e.touches[0]; if (t) setPointer(t.clientX, t.clientY); }, { passive: true });
  window.addEventListener('touchend', function () { mouse.active = false; }, { passive: true });
  document.addEventListener('mouseout', function (e) { if (!e.relatedTarget) mouse.active = false; });

  function updateMouse(k) {
    if (!mouse.active) { mouse.svx *= 0.8; mouse.svy *= 0.8; return; }
    var kk = Math.max(k, 0.5);
    var vx = (mouse.x - mouse.px) / kk, vy = (mouse.y - mouse.py) / kk;
    mouse.px = mouse.x; mouse.py = mouse.y;
    mouse.svx = lerp(mouse.svx, clamp(vx, -60, 60), 0.4);
    mouse.svy = lerp(mouse.svy, clamp(vy, -60, 60), 0.4);
  }

  window.addEventListener('click', function (e) {
    if (state.hold || e.target.closest('a, button, input, label')) return;
    impulse(e.clientX, e.clientY, REDUCED ? 4 : 15);
  });

  /* curseur */
  var cursorEl = $('#cursor'), curX = -100, curY = -100;
  if (FINE && cursorEl) root.classList.add('has-cursor');
  function cursorStep(k) {
    if (!FINE || !cursorEl) return;
    var a = 1 - Math.pow(0.7, k);
    curX += (mouse.x - curX) * a;
    curY += (mouse.y - curY) * a;
    cursorEl.style.transform = 'translate3d(' + curX.toFixed(1) + 'px,' + curY.toFixed(1) + 'px,0)';
  }
  document.addEventListener('mouseover', function (e) {
    if (cursorEl) cursorEl.classList.toggle('hover', !!(e.target.closest && e.target.closest('a, button')));
  });

  /* ═════════════════════ interface ═════════════════════ */

  var statusEl = $('#status');
  var navLinks = $$('.acts a');
  var progressEl = $('#progress');
  var sections = $$('main [data-scene]');
  var secBy = {};
  sections.forEach(function (s) { secBy[s.getAttribute('data-scene')] = s; s._p = 0; s._vis = false; });

  var encoreBox = $('.encore');
  var encoreEls = $$('.encore span');
  encoreEls.forEach(function (e, i) { e.style.setProperty('--i', i); });

  var fallEls = $$('.fallwords span');
  fallEls.forEach(function (e) {
    e.style.setProperty('--dx', ((rnd() - 0.5) * 160).toFixed(0));
    e.style.setProperty('--r', ((rnd() - 0.5) * 90).toFixed(0));
  });

  var tickerEl = $('#ticker'), stageEl = $('#ticker-stage');
  var ladderEls = $$('.ladder li');
  var LADDER = ladderEls.map(function (li) { return { v: +li.getAttribute('data-v'), label: li.getAttribute('data-label') }; });
  var vmin = LADDER.length ? LADDER[0].v * 0.8 : 1, vmax = LADDER.length ? LADDER[LADDER.length - 1].v : 1;
  ladderEls.forEach(function (li, i) { li.style.setProperty('--w', (Math.log(LADDER[i].v / vmin) / Math.log(vmax / vmin)).toFixed(3)); });
  var tick = { stage: -1, cur: LADDER.length ? LADDER[0].v : 1, target: LADDER.length ? LADDER[0].v : 1, shown: '' };

  var labelsEl = $('#labels'), labelEls = [];
  function placeLabels(pts) {
    if (!labelsEl) return;
    labelsEl.textContent = '';
    labelEls = STATIONS.map(function (s, k) {
      var d = document.createElement('div');
      d.className = 'lbl' + (k >= 4 ? ' lbl--l' : '');
      d.style.transform = 'translate(' + pts[k][0].toFixed(1) + 'px,' + pts[k][1].toFixed(1) + 'px)';
      d.appendChild(document.createElement('i'));
      var sp = document.createElement('span');
      sp.textContent = s[0];
      d.appendChild(sp);
      labelsEl.appendChild(d);
      return d;
    });
    if (tick.stage >= 0) highlightStation(tick.stage);
  }
  function highlightStation(stage) {
    labelEls.forEach(function (l, k) { l.classList.toggle('on', k === STAGE_STATION[stage]); });
  }
  function setStage(s) {
    tick.stage = s;
    tick.target = LADDER[s].v;
    ladderEls.forEach(function (li, i) { li.classList.toggle('on', i <= s); li.classList.toggle('cur', i === s); });
    if (stageEl) stageEl.textContent = LADDER[s].label;
    highlightStation(s);
  }
  function tickerStep(k) {
    if (!tickerEl) return;
    var lc = Math.log(tick.cur), lt = Math.log(tick.target);
    tick.cur = Math.abs(lc - lt) < 0.002 ? tick.target : Math.exp(lc + (lt - lc) * (1 - Math.pow(0.93, k)));
    var v = tick.cur, st = v < 1000 ? 10 : v < 10000 ? 100 : 1000;
    var txt = nf.format(Math.round(v / st) * st);
    if (txt !== tick.shown) { tick.shown = txt; tickerEl.textContent = txt; }
  }

  function setScene(name) {
    if (!SCENES[name] || name === state.scene) return;
    state.scene = name;
    state.cfg = SCENES[name];
    state.mode = state.cfg.mode;
    state.sceneT0 = T;
    root.setAttribute('data-scene', name);
    if (state.mode !== FALL) SET.fill(0);
    build(name);
    heart.on = name === 'party' || name === 'fall';
    heart.irregular = name === 'fall';
    if (heart.on) {
      heart.next = Math.max(heart.next, T + 0.25);
      if (name === 'fall') heart.bpm = 58;
    }
    var a = ACTS[name];
    if (statusEl) statusEl.textContent = a[0] === '0' ? a[1] : 'Acte ' + a[0] + ' — ' + a[1];
    navLinks.forEach(function (l) { l.classList.toggle('on', l.getAttribute('data-act') === name); });
    if (cursorEl) cursorEl.setAttribute('data-label', name === 'title' ? 'souffle' : '');
    Sound.scene(name);
    if (name === 'title' && state.replay) { state.replay = false; burst(); }
  }

  var scrollDirty = true;
  window.addEventListener('scroll', function () { scrollDirty = true; }, { passive: true });

  function onScroll() {
    scrollDirty = false;
    var vh = window.innerHeight, mid = vh * 0.5, active = null;
    for (var i = 0; i < sections.length; i++) {
      var s = sections[i], r = s.getBoundingClientRect();
      var p = clamp((mid - r.top) / r.height, 0, 1);
      if (Math.abs(p - s._p) > 0.0005) { s._p = p; s.style.setProperty('--p', p.toFixed(4)); }
      s._vis = r.bottom > 0 && r.top < vh;
      if (r.top <= mid && r.bottom > mid) active = s;
    }
    if (!active) active = window.scrollY < 10 ? sections[0] : sections[sections.length - 1];
    if (!state.hold) setScene(active.getAttribute('data-scene'));

    var max = Math.max(1, root.scrollHeight - vh);
    if (progressEl) progressEl.style.transform = 'scaleX(' + clamp(window.scrollY / max, 0, 1).toFixed(4) + ')';

    var party = secBy.party;
    if (party) {
      var pp = clamp((party._p - 0.1) / 0.75, 0, 1);
      heart.target = lerp(82, 174, pp * pp * (3 - 2 * pp));
      if (party._vis && encoreBox) {
        var er = encoreBox.getBoundingClientRect();
        var show = Math.round(clamp((vh * 0.85 - er.top) / (er.height + vh * 0.15), 0, 1) * encoreEls.length);
        encoreEls.forEach(function (e, j) { e.classList.toggle('on', j < show); });
      }
    }
    var route = secBy.route;
    if (route) {
      state.flowMul = 1 + 2.5 * route._p;
      var stg = clamp(Math.floor((route._p - 0.12) / 0.11), 0, LADDER.length - 1);
      if (stg !== tick.stage && LADDER.length) setStage(stg);
    }
    var fall = secBy.fall;
    if (fall && fall._vis && !REDUCED) {
      fallEls.forEach(function (e, j) {
        var f = clamp((fall._p - 0.26 - j * 0.035) / 0.22, 0, 1);
        if (e._f !== f) { e._f = f; e.style.setProperty('--f', f.toFixed(3)); }
      });
    }
  }

  /* titres découpés mot à mot */
  function splitWords(el) {
    var idx = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (ch) {
        if (ch.nodeType === 3) {
          var frag = document.createDocumentFragment();
          ch.textContent.split(/([ \n\r\t]+)/).forEach(function (part) {
            if (!part) return;
            if (/^[ \n\r\t]+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
            var w = document.createElement('span'); w.className = 'w';
            var inner = document.createElement('span'); inner.textContent = part; inner.style.setProperty('--i', idx++);
            w.appendChild(inner); frag.appendChild(w);
          });
          ch.parentNode.replaceChild(frag, ch);
        } else if (ch.nodeType === 1 && ch.tagName !== 'BR') {
          walk(ch);
        }
      });
    })(el);
  }
  $$('.split').forEach(splitWords);

  function countUp(el) {
    if (!el || !el.hasAttribute('data-count') || el._done) return;
    el._done = true;
    var to = +el.getAttribute('data-count'), pre = el.getAttribute('data-prefix') || '', suf = el.getAttribute('data-suffix') || '';
    if (REDUCED) { el.textContent = pre + nf.format(to) + suf; return; }
    var t0 = performance.now(), dur = 1800;
    (function f(now) {
      var t = clamp((now - t0) / dur, 0, 1), e = t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
      el.textContent = pre + nf.format(Math.round(to * e)) + suf;
      if (t < 1) requestAnimationFrame(f);
    })(t0);
  }

  var revealables = $$('.reveal, .split');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
        if (e.target.classList.contains('stat')) countUp(e.target.querySelector('.stat-num'));
      });
    }, { rootMargin: '0px 0px -12% 0px' });
    revealables.forEach(function (el) {
      if (el.classList.contains('stat')) { var n = el.querySelector('.stat-num'); if (n && n.hasAttribute('data-count') && !REDUCED) n.textContent = (n.getAttribute('data-prefix') || '') + '0' + (n.getAttribute('data-suffix') || ''); }
      io.observe(el);
    });
  } else {
    revealables.forEach(function (el) { el.classList.add('in'); });
  }

  var monitors = $$('canvas[data-ecg]').map(function (cv) { return new Monitor(cv); });
  if ('IntersectionObserver' in window) {
    var mo = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { monitors.forEach(function (m) { if (m.cv === e.target) m.vis = e.isIntersecting; }); });
    });
    monitors.forEach(function (m) { mo.observe(m.cv); });
  } else {
    monitors.forEach(function (m) { m.vis = true; });
  }

  /* son */
  var soundBtn = $('#sound');
  function syncSoundBtn() { if (soundBtn) soundBtn.setAttribute('aria-pressed', Sound.on ? 'true' : 'false'); }
  if (soundBtn) soundBtn.addEventListener('click', function () { Sound.toggle(); syncSoundBtn(); });

  /* recommencer */
  var againBtn = $('[data-again]');
  if (againBtn) againBtn.addEventListener('click', function () {
    state.replay = true;
    window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' });
  });

  /* ═════════════════════ boucle ═════════════════════ */

  var last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!last) { last = now; return; }
    var dt = (now - last) / 1000;
    last = now;
    if (dt <= 0) return;
    if (dt > 0.05) dt = 0.05;
    T += dt;
    var k = dt * 60;

    if (scrollDirty) onScroll();
    updateMouse(k);
    updateHeart(dt);

    var tb = state.cfg.bg, bl = 1 - Math.pow(0.965, k);
    for (var c = 0; c < 3; c++) state.bg[c] += (tb[c] - state.bg[c]) * bl;
    state.light = state.bg[0] * 0.3 + state.bg[1] * 0.59 + state.bg[2] * 0.11 > 0.5;
    state.reflect += ((state.cfg.reflect || 0) - state.reflect) * (1 - Math.pow(0.95, k));

    if (!state.hold) step(dt, k);
    if (!ctxLost && renderer) renderer.draw(GPU, N);

    for (var m = 0; m < monitors.length; m++) monitors[m].step(dt);
    tickerStep(k);
    cursorStep(k);
    if (Sound.on) {
      Sound.breathe(Math.hypot(mouse.svx, mouse.svy));
      if (state.scene === 'crystal' && rnd() < dt * 2.4) Sound.chime();
    }
  }

  document.addEventListener('visibilitychange', function () {
    Sound.suspend(document.hidden);
    last = 0;
  });

  var resizeTimer = 0, lastW = 0, lastH = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var w = canvas.clientWidth, h = canvas.clientHeight;
      if (Math.abs(w - lastW) < 2 && Math.abs(h - lastH) < 120) return;
      lastW = w; lastH = h;
      measure();
      build(state.scene || 'title');
      monitors.forEach(function (mn) { mn.resize(); });
      scrollDirty = true;
    }, 160);
  });

  /* ═════════════════════ seuil & démarrage ═════════════════════ */

  var gate = $('#gate');
  function enter(withSound) {
    if (!state.hold) return;
    if (withSound) Sound.toggle(true);
    syncSoundBtn();
    if (gate) {
      gate.classList.add('out');
      gate.setAttribute('aria-hidden', 'true');
      setTimeout(function () { gate.hidden = true; }, 1600);
    }
    body.classList.remove('locked');
    state.hold = false;
    setScene('title');
    burst();
    scrollDirty = true;
  }

  function boot() {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    window.scrollTo(0, 0);

    renderer = createRenderer();
    measure();
    lastW = canvas.clientWidth; lastH = canvas.clientHeight;
    alloc(particleCount());

    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); ctxLost = true; });
    canvas.addEventListener('webglcontextrestored', function () {
      var r = makeGL(canvas);
      if (r) { renderer = r; measure(); ctxLost = false; }
    });

    requestAnimationFrame(frame);

    var buttons = gate ? $$('[data-enter]', gate) : [];
    var ready = function () {
      build('title');
      buttons.forEach(function (b) { b.disabled = false; });
      if (buttons[0]) buttons[0].focus({ preventScroll: true });
    };
    buttons.forEach(function (b) {
      b.addEventListener('click', function () { enter(b.getAttribute('data-enter') === 'sound'); });
    });

    var fontsReady = (document.fonts && document.fonts.load)
      ? Promise.all([document.fonts.load('900 100px "Bodoni Moda"'), document.fonts.load('400 40px "Monoton"')]).catch(function () {})
      : Promise.resolve();
    var timeout = new Promise(function (res) { setTimeout(res, 2500); });
    Promise.race([fontsReady, timeout]).then(ready);

    if (!gate) enter(false);
  }

  boot();
})();
