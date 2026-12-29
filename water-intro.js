/* ============================================================================
   water-intro.js — liquid opening for the Plum After Hours / Louve Beauty pages
   ----------------------------------------------------------------------------
   Loaded in <head>. Before the first paint it hides the page, then draws a
   full-screen body of dark water (WebGL: caustics, bubbles, a wet surface
   line) with the studio's wordmark floating in it. The water then splits from
   the middle with a wobbling, wet edge and drains away, revealing the site.

   - No dependencies, no external requests.
   - Colours are read from the page's own CSS variables, so both sites match.
   - Any click / key / scroll skips to the opening.
   - prefers-reduced-motion: never runs (page shows straight away).
   - ?intro=off  -> never runs.   ?introSeek=1200 -> freeze one frame (QA).
   ========================================================================== */
(function () {
  'use strict';
  if (window.__waterIntro) return;
  window.__waterIntro = true;

  var doc = document;
  var html = doc.documentElement;
  var q = new URLSearchParams(location.search);
  if (q.get('intro') === 'off') return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return;

  /* ---------------------------------------------------------------- styles */
  var CSS = [
    'html.wi-on{overflow:hidden;scrollbar-gutter:stable}',
    'html.wi-hide body>*:not(.wi){visibility:hidden}',
    '.wi{position:fixed;inset:0;z-index:2147483000;background:transparent;',
    '  opacity:1;pointer-events:auto;-webkit-tap-highlight-color:transparent}',
    '.wi__c{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.wi__mark{position:absolute;inset:0;display:flex;flex-direction:column;',
    '  align-items:center;justify-content:center;pointer-events:none;',
    '  color:var(--cream,#F4EAE1);opacity:0;filter:blur(16px);will-change:opacity,filter,transform}',
    '.wi__logo{display:flex;align-items:center;justify-content:center;margin-bottom:clamp(14px,2.6vw,30px);',
    '  transform-origin:50% 50%;will-change:transform,opacity,filter}',
    '.wi__logo .mark__dots{transform:scale(2.7)}',
    '.wi__logo .mark__dots i{transition:none}',
    '.wi__big{font-family:var(--display,"Anton","Arial Narrow",Impact,sans-serif);',
    '  font-size:clamp(42px,8.6vw,104px);line-height:1;letter-spacing:.14em;',
    '  text-transform:uppercase;text-indent:.14em;text-shadow:0 10px 50px rgba(0,0,0,.5)}',
    '.wi__script{font-family:var(--serif-script,"Yellowtail","Brush Script MT",cursive);',
    '  font-size:clamp(26px,5.2vw,62px);line-height:1;margin-top:-.14em;opacity:.9}'
  ].join('');

  var style = doc.createElement('style');
  style.id = 'wi-style';
  style.textContent = CSS;
  (doc.head || html).appendChild(style);

  /* hide the page until the water is painted (failsafe unhides after 6s) */
  html.classList.add('wi-on');
  html.classList.add('wi-hide');
  setTimeout(function () {
    if (!window.__wiPainted) { html.classList.remove('wi-on'); html.classList.remove('wi-hide'); }
  }, 6000);

  /* --------------------------------------------------------------- palette */
  function readVar(name, fallback) {
    var v = getComputedStyle(html).getPropertyValue(name).trim();
    return v || fallback;
  }
  function toRgb(str) {
    str = (str || '').trim();
    var m = str.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      var n = parseInt(m[1], 16);
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
    m = str.match(/^#([0-9a-f]{3})$/i);
    if (m) {
      return [parseInt(m[1][0] + m[1][0], 16) / 255,
              parseInt(m[1][1] + m[1][1], 16) / 255,
              parseInt(m[1][2] + m[1][2], 16) / 255];
    }
    m = str.match(/rgba?\(([^)]+)\)/i);
    if (m) {
      var p = m[1].split(',').map(function (x) { return parseFloat(x) / 255; });
      return [p[0] || 0, p[1] || 0, p[2] || 0];
    }
    return null;
  }
  function mix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  var plum = toRgb(readVar('--plum', '#170410')) || [0.09, 0.016, 0.063];
  var wine = toRgb(readVar('--wine', '#4a0f2c')) || [0.29, 0.06, 0.17];
  var cream = toRgb(readVar('--cream', '#F4EAE1')) || [0.96, 0.92, 0.88];
  var pink = toRgb(readVar('--pink', '#ff5aa8')) || [1, 0.35, 0.66];

  var U = {
    deep: mix(plum, [0, 0, 0], 0.45),   // the body of the water, near black
    mid: mix(plum, wine, 0.40),         // warmer plum where light reaches
    light: cream,
    accent: pink
  };

  /* ------------------------------------------------------------- shader(s) */
  var VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}';

  var FRAG = [
    'precision mediump float;',
    'uniform vec2 u_res;',
    'uniform float u_t;',
    'uniform float u_open;',
    'uniform float u_alpha;',
    'uniform float u_rise;',
    'uniform float u_off;',
    'uniform float u_hasTex;',
    'uniform float u_ta;',
    'uniform float u_sa;',
    'uniform sampler2D u_tex;',
    'uniform vec3 u_deep;',
    'uniform vec3 u_mid;',
    'uniform vec3 u_light;',
    'uniform vec3 u_accent;',
    'float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}',
    /* classic layered-caustic approximation: cheap, and it reads as real water */
    'float caustic(vec2 uv,float t){',
    '  vec2 p=mod(uv*6.28318530718,6.28318530718)-250.0;',
    '  vec2 i=p;float c=1.0;float inten=0.0045;',
    '  for(int n=0;n<4;n++){',
    '    float tt=t*(1.0-(3.5/float(n+1)));',
    '    i=p+vec2(cos(tt-i.x)+sin(tt+i.y),sin(tt-i.y)+cos(tt+i.x));',
    '    c+=1.0/length(vec2(p.x/(sin(i.x+tt)/inten),p.y/(cos(i.y+tt)/inten)));',
    '  }',
    '  c/=4.0;c=1.17-pow(c,1.4);',
    '  return pow(abs(c),8.0);',
    '}',
    /* the door photo keeps its own proportions on every screen: instead of stretching it to
       fill a phone, we crop it (cover). tx/ty map a screen coordinate into the texture. */
    'float kx(){return u_sa < u_ta ? u_sa/u_ta : 1.0;}',
    'float ky(){return u_sa < u_ta ? 1.0 : u_ta/u_sa;}',
    'float tx(float sx){return 0.5+(sx-0.5)*kx();}',
    'float ty(float sy){return 0.5+(sy-0.5)*ky();}',
    'void main(){',
    '  vec2 uv=gl_FragCoord.xy/u_res;',
    '  float t=u_t;',
    /* the whole body of water drifts slowly */
    '  vec2 w=uv;',
    '  w.x+=0.010*sin(uv.y*6.5+t*0.85);',
    '  w.y+=0.008*sin(uv.x*5.5-t*0.65);',
    /* depth: darker at the bottom, lit from the surface above */
    '  vec3 col=mix(u_deep,u_mid,smoothstep(-0.15,1.05,w.y));',
    '  col+=u_mid*0.30*exp(-3.4*distance(w,vec2(0.5,1.02)));',
    /* caustics, strongest near the surface */
    '  float c1=caustic(w*1.45+vec2(0.0,-t*0.04),t*0.62);',
    '  float c2=caustic(w*2.60-vec2(t*0.03,0.0),t*0.45+3.1);',
    '  float caus=(c1*0.62+c2*0.38)*smoothstep(1.06,0.10,w.y);',
    '  col+=u_light*caus*0.24*u_rise;',
    '  col+=u_accent*caus*0.06*u_rise;',
    /* the wet surface line at the top */
    '  float ly=0.978+0.006*sin(w.x*11.0+t*1.2)+0.003*sin(w.x*27.0-t*0.9);',
    '  col+=u_light*smoothstep(0.010,0.0,abs(w.y-ly))*0.22*u_rise;',
    /* a few bubbles drifting up */
    '  vec2 buv=vec2(w.x*20.0,w.y*13.0-t*0.45);',
    '  vec2 gv=fract(buv)-0.5;',
    '  float bub=smoothstep(0.17,0.0,length(gv))*step(0.90,hash(floor(buv)));',
    '  col+=u_light*bub*0.10*u_rise;',
    /* the opening: water parts from the centre, the edges wobble like liquid */
    '  float wave=0.038*sin(uv.y*10.5+0.45+t*0.16)+0.016*sin(uv.y*21.0-1.30-t*0.11)+0.007*sin(uv.y*42.0+2.10);',
    '  float off=u_off;',
    '  float xl=0.5-off+wave;',
    '  float xr=0.5+off+wave;',
    '  float aa=0.0018;',
    '  float mL=smoothstep(xl+aa,xl-aa,uv.x);',
    '  float mR=smoothstep(xr-aa,xr+aa,uv.x);',
    '  float water=clamp(mL+mR,0.0,1.0);',
    '  vec2 tuvL=vec2(min(tx(uv.x+off),0.5),ty(uv.y));',
    '  vec2 tuvR=vec2(max(tx(uv.x-off),0.5),ty(uv.y));',
    '  vec3 dL=texture2D(u_tex,clamp(tuvL,vec2(0.001),vec2(0.999))).rgb;',
    '  vec3 dR=texture2D(u_tex,clamp(tuvR,vec2(0.001),vec2(0.999))).rgb;',
    '  vec3 door=mix(dR,dL,step(uv.x,0.5));',
    '  vec3 lit=door*(0.72+0.42*smoothstep(0.0,0.95,uv.y));',
    '  lit+=u_light*caus*0.09*u_rise;',
    '  lit*=1.0-0.22*(exp(-pow((uv.x-xl)/0.014,2.0))+exp(-pow((uv.x-xr)/0.014,2.0)));',
    '  vec3 fin=mix(col,lit,u_hasTex);',
    '  float edge=(exp(-pow((uv.x-xl)/0.007,2.0))+exp(-pow((uv.x-xr)/0.007,2.0)))*clamp(u_open*4.0,0.0,1.0);',
    '  fin+=u_light*edge*0.55+u_accent*edge*0.18;',
    '  gl_FragColor=vec4(fin,water*u_alpha);',
    '}'
  ].join('\n');

  /* ---------------------------------------------------------------- canvas */
  var wrap, canvas, gl, prog, uni = {}, mark, big, script, logo = null;
  var tex = null, texReadyAt = 0;
  /* phones get a smaller drawing buffer: the caustic shader is heavy and a mid-range GPU
     stutters at 3x. The door photo is soft anyway, so 1.6x reads the same. */
  var dpr = Math.min(window.devicePixelRatio || 1,
                     (Math.min(window.innerWidth, window.innerHeight) < 700 && window.innerHeight > window.innerWidth) ? 1.6 : 2);
  var fallback = false;

  function build() {
    wrap = doc.createElement('div');
    wrap.className = 'wi';
    wrap.setAttribute('aria-hidden', 'true');

    canvas = doc.createElement('canvas');
    canvas.className = 'wi__c';
    wrap.appendChild(canvas);

    /* the site's own logo mark (cloned from the header, so each version shows its own) */
    var dotsEl = doc.querySelector('.mark__dots');
    if (dotsEl) {
      logo = doc.createElement('span');
      logo.className = 'wi__logo';
      logo.appendChild(dotsEl.cloneNode(true));
    }

    var h1 = doc.querySelector('.wordmark');
    var bigEl = h1 && h1.querySelector('.wordmark__plum');
    var scriptEl = h1 && h1.querySelector('.wordmark__script');
    var bigText = (bigEl ? bigEl.textContent : '').trim() ||
                  (doc.title || '').split('—')[0].trim();
    var scriptText = (scriptEl ? scriptEl.textContent : '').trim();

    mark = doc.createElement('div');
    mark.className = 'wi__mark';
    if (logo) mark.appendChild(logo);
    big = doc.createElement('span');
    big.className = 'wi__big';
    big.textContent = bigText;
    mark.appendChild(big);
    if (scriptText) {
      script = doc.createElement('span');
      script.className = 'wi__script';
      script.textContent = scriptText;
      mark.appendChild(script);
    }
    wrap.appendChild(mark);
    doc.body.appendChild(wrap);

    /* ---- webgl ---- */
    try {
      gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false,
                                        antialias: false, depth: false, stencil: false });
      if (!gl) gl = canvas.getContext('experimental-webgl');
    } catch (e) { gl = null; }

    if (gl) {
      var vs = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(vs, VERT); gl.compileShader(vs);
      var fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(fs, FRAG); gl.compileShader(fs);
      if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) console.warn('water-intro: fragment shader', gl.getShaderInfoLog(fs));
      if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) console.warn('water-intro: vertex shader', gl.getShaderInfoLog(vs));
      prog = gl.createProgram();
      gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.warn('water-intro: link', gl.getProgramInfoLog(prog));
        gl = null;
      } else {
        gl.useProgram(prog);
        var buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        var loc = gl.getAttribLocation(prog, 'p');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        ['u_res', 'u_t', 'u_open', 'u_alpha', 'u_rise', 'u_off', 'u_hasTex', 'u_ta', 'u_sa', 'u_deep', 'u_mid', 'u_light', 'u_accent']
          .forEach(function (n) { uni[n] = gl.getUniformLocation(prog, n); });
        gl.uniform1f(uni.u_ta, 16 / 9);
        gl.uniform3fv(uni.u_deep, U.deep);
        gl.uniform3fv(uni.u_mid, U.mid);
        gl.uniform3fv(uni.u_light, U.light);
        gl.uniform3fv(uni.u_accent, U.accent);
        tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([23, 4, 16, 255]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.uniform1i(uni.u_tex, 0);
        loadTex();
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.clearColor(0, 0, 0, 0);
      }
    }
    if (!gl) { fallback = true; wrap.style.background = 'radial-gradient(120% 100% at 50% 100%, #2c0a24 0%, #0b0208 70%)'; }

    size();
    window.addEventListener('resize', size, { passive: true });
    window.addEventListener('orientationchange', size, { passive: true });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', size, { passive: true });
  }

  /* a portrait door photo for phones, the wide one for everything else, so the door is never
     stretched into a phone-shaped frame */
  var texKind = null;
  function wantPortrait() {
    var r = wrap.getBoundingClientRect();
    var w = r.width || window.innerWidth, h = r.height || window.innerHeight;
    return (w / h) < 1.05;
  }
  function loadTex() {
    if (!gl || !tex) return;
    var portrait = wantPortrait();
    if (texKind === portrait) return;
    texKind = portrait;
    var img = new Image();
    img.onload = function () {
      try {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        if (uni.u_ta) gl.uniform1f(uni.u_ta, img.width / img.height);
        var frozen = (seekMs >= 0 && !isNaN(seekMs));
        texReadyAt = frozen ? performance.now() - 1000 : performance.now();
        if (lastT !== null && !done) frame(lastT);   /* repaint with the door (QA frames too) */
      } catch (e) {}
    };
    img.src = portrait ? 'door-plum-portrait.jpg' : 'door-plum.jpg';
  }

  function size() {
    if (!canvas) return;
    /* measure the overlay itself: on iOS Safari innerHeight still counts the toolbars */
    var box = wrap ? wrap.getBoundingClientRect() : null;
    var w = (box && box.width) || window.innerWidth;
    var h = (box && box.height) || window.innerHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    if (gl) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uni.u_res, canvas.width, canvas.height);
      gl.uniform1f(uni.u_sa, w / h);
      loadTex();
      /* resizing clears the drawing buffer: repaint the frame that was on screen */
      if (lastT !== null && !done) frame(lastT);
    }
  }

  /* -------------------------------------------------------------- timeline */
  var D = {                              // milliseconds
    rise: [0, 950],                      // the water lights up
    logoIn: [200, 1000],                 // the studio's logo mark surfaces first
    markIn: [380, 1400],                 // then the wordmark
    open: [2400, 4150],                  // the two doors part and slide away (1.75s)
    markOut: [2380, 2830],               // the mark leaves as the door starts to part
    fadeOut: [4050, 4450]                // the last of it drains
  };

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function span(t, a, b) { return clamp01((t - a) / (b - a)); }

  var t0 = 0, raf = null, done = false, lastT = null, seekMs = parseFloat(q.get('introSeek') || '');

  function frame(t) {
    lastT = t;
    var open = easeInOut(span(t, D.open[0], D.open[1]));
    var rise = easeInOut(span(t, D.rise[0], D.rise[1]));
    var off = open * 0.80;
    var tmix = texReadyAt ? Math.min(1, Math.max(0, (performance.now() - texReadyAt) / 450)) : 0;
    var out = span(t, D.fadeOut[0], D.fadeOut[1]);
    var alpha = 1 - out;
    var mIn = span(t, D.markIn[0], D.markIn[1]);
    var mOut = span(t, D.markOut[0], D.markOut[1]);
    var mAlpha = mIn * (1 - mOut);
    var lIn = span(t, D.logoIn[0], D.logoIn[1]);
    var lAlpha = lIn * (1 - mOut);

    if (q.get('introDebug')) { try { var px = new Uint8Array(4), px2 = new Uint8Array(4); gl.readPixels(Math.round(canvas.width/2), Math.round(canvas.height/2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.readPixels(4, Math.round(canvas.height/2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px2); console.log('wi-px', 'center=' + px.join(',') + ' left=' + px2.join(','), 'uOpen=' + (uni.u_open ? 'set' : 'NULL'), 'uRes=' + (uni.u_res ? 'set' : 'NULL')); } catch(e) { console.log('wi-px-err', e.message); } }
    if (q.get('introDebug')) console.log('wi', 't=' + Math.round(t), 'open=' + open.toFixed(3), 'alpha=' + alpha.toFixed(3), 'gl=' + (gl ? 'yes' : 'no'), 'cw=' + (canvas && canvas.width) + ' ch=' + (canvas && canvas.height), 'err=' + (gl && gl.getError()));

    if (gl) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uni.u_t, t / 1000);
      gl.uniform1f(uni.u_open, open);
      gl.uniform1f(uni.u_alpha, alpha);
      gl.uniform1f(uni.u_rise, rise);
      gl.uniform1f(uni.u_off, off);
      gl.uniform1f(uni.u_hasTex, tmix);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      wrap.style.opacity = String(alpha);
    }

    var blur = 16 * (1 - easeInOut(mIn)) + 8 * mOut;
    mark.style.opacity = String(mAlpha);
    mark.style.filter = 'blur(' + blur.toFixed(2) + 'px)';
    mark.style.transform = 'translate3d(0,' + (10 * (1 - easeInOut(mIn)) - 8 * mOut).toFixed(2) + 'px,0) scale(' +
      (0.985 + 0.015 * easeInOut(mIn)).toFixed(4) + ')';
    big.style.letterSpacing = (0.14 + 0.16 * (1 - easeInOut(mIn))).toFixed(3) + 'em';
    big.style.textIndent = big.style.letterSpacing;

    if (logo) {
      var le = easeInOut(lIn);
      logo.style.opacity = String(lAlpha);
      logo.style.filter = 'blur(' + (10 * (1 - le) + 6 * mOut).toFixed(2) + 'px)';
      logo.style.transform = 'scale(' + (0.62 + 0.38 * le).toFixed(3) + ') translate3d(0,' +
        (14 * (1 - le)).toFixed(2) + 'px,0)';
    }

    if (!window.__wiPainted) {
      window.__wiPainted = true;
      html.classList.remove('wi-hide');   /* the page may show behind the water now */
    }
    if (t >= D.fadeOut[1]) finish();
  }

  function finish() {
    if (done) return;
    done = true;
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
    window.removeEventListener('resize', size);
    if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    html.classList.remove('wi-on');
    html.classList.remove('wi-hide');
    try { doc.dispatchEvent(new CustomEvent('wi:done')); } catch (e) {}
  }

  function tick() {
    raf = null;
    if (done) return;
    var t = performance.now() - t0;
    frame(t);
    if (!done) raf = requestAnimationFrame(tick);
  }

  function skip() {
    if (done) return;
    var t = performance.now() - t0;
    if (t < D.open[0] - 120) t0 = performance.now() - (D.open[0] - 120);
  }

  function start() {
    if (seekMs >= 0 && !isNaN(seekMs)) {         // QA: one frozen frame
      frame(seekMs);
      return;
    }
    t0 = performance.now();
    frame(0);
    raf = requestAnimationFrame(tick);
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) {
      window.addEventListener(ev, skip, { passive: true, once: true });
    });
  }

  function boot() {
    build();
    start();
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
