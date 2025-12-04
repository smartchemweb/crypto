// app.js
// Mobile-friendly logic for Liquidity-hunt Predictor
// Keep all code inside DOMContentLoaded to avoid race condition

document.addEventListener('DOMContentLoaded', function () {
  // Helpers
  const $ = id => document.getElementById(id);
  const qAll = sel => Array.from(document.querySelectorAll(sel));
  const toNum = s => {
    if (s === null || s === undefined) return null;
    s = String(s).trim();
    if (s === '') return null;
    s = s.replace(/,/g, '');
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  // Segmented buttons
  function setupSeg(rootId, defaultVal) {
    const root = document.getElementById(rootId);
    if (!root) return;
    const btns = Array.from(root.querySelectorAll('.seg-btn'));
    btns.forEach(b => b.addEventListener('click', () => {
      btns.forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      // small vibration on mobile (if available)
      if (navigator.vibrate) navigator.vibrate(12);
    }));
    // set default
    btns.forEach(b => {
      if (String(b.dataset.val) === String(defaultVal)) {
        b.classList.add('on');
      }
    });
  }
  setupSeg('oiBtns', 0);
  setupSeg('fundBtns', 1);

  function getSegVal(rootId) {
    const root = document.getElementById(rootId);
    if (!root) return 0;
    const on = root.querySelector('.seg-btn.on');
    return on ? Number(on.dataset.val) : 0;
  }

  // Predict logic (same as python but JS)
  function safeDiv(a, b, fallback = 0) {
    if (!isFinite(a) || !isFinite(b) || b === 0) return fallback;
    return a / b;
  }

  function predict_liq_hunt(params) {
    const { current_price, liq_price_down, liq_price_up, liq_total_down, liq_total_up, oi_trend, funding_trend } = params;
    const INF = 1e12;
    const distance_down = (liq_price_down == null) ? INF : Math.max(0.0001, Math.abs(current_price - liq_price_down));
    const distance_up = (liq_price_up == null) ? INF : Math.max(0.0001, Math.abs(liq_price_up - current_price));

    const oi_multiplier = (oi_trend == 1) ? 1.25 : 0.9;
    const funding_mult_down = (funding_trend == 1) ? 1.4 : 0.8;
    const funding_mult_up = (funding_trend == 0) ? 1.4 : 0.8;

    const base_down = safeDiv(liq_total_down, distance_down, 0);
    const base_up = safeDiv(liq_total_up, distance_up, 0);

    let score_down = 0, score_up = 0;
    if (base_down === 0 && base_up === 0) {
      score_down = score_up = 0;
    } else {
      let down_oi_mul, up_oi_mul;
      if (base_down > base_up) {
        down_oi_mul = oi_multiplier;
        up_oi_mul = 2 - oi_multiplier;
      } else if (base_up > base_down) {
        up_oi_mul = oi_multiplier;
        down_oi_mul = 2 - oi_multiplier;
      } else {
        down_oi_mul = up_oi_mul = oi_multiplier;
      }
      score_down = base_down * (down_oi_mul || 1) * funding_mult_down;
      score_up = base_up * (up_oi_mul || 1) * funding_mult_up;
    }

    const total = score_down + score_up;
    const prob_down = (total <= 0) ? 0.5 : (score_down / total);
    const prob_up = (total <= 0) ? 0.5 : (score_up / total);
    let prediction = 'KHÔNG RÕ';
    if (prob_down > prob_up) prediction = 'DƯỚI';
    else if (prob_up > prob_down) prediction = 'TRÊN';

    return {
      distance_down: distance_down >= INF ? null : distance_down,
      distance_up: distance_up >= INF ? null : distance_up,
      base_down, base_up, score_down, score_up, prob_down, prob_up, prediction,
      oi_multiplier, funding_mult_down, funding_mult_up
    };
  }

  // UI elements
  const goBtn = $('goBtn'), resetBtn = $('resetBtn');
  const barDown = $('barDown'), barUp = $('barUp');
  const pdText = $('pdText'), puText = $('puText');
  const predictionBig = $('predictionBig');
  const steps = $('steps'), progressBar = $('progressBar'), status = $('status');
  const confRoot = $('confetti');

  function clearSteps() {
    steps.innerHTML = '';
  }
  function pushStep(txt) {
    const div = document.createElement('div');
    div.className = 'step';
    div.textContent = txt;
    steps.appendChild(div);
  }

  function animateProgress(toPct, ms) {
    progressBar.style.transition = `width ${ms}ms cubic-bezier(.2,.9,.2,1)`;
    progressBar.style.width = `${toPct}%`;
  }

  // Ripple effect on inputs (touch)
  qAll('.input-wrap').forEach(wrap => {
    wrap.addEventListener('pointerdown', e => {
      const r = wrap.getBoundingClientRect();
      const ripple = wrap.querySelector('.ripple');
      if (!ripple) return;
      ripple.style.transition = 'none';
      ripple.style.opacity = '0.14';
      ripple.style.transform = `translate(${e.clientX - r.left - 40}px, ${e.clientY - r.top - 20}px) scale(0.3)`;
      requestAnimationFrame(() => {
        ripple.style.transition = 'transform 700ms cubic-bezier(.2,.9,.2,1), opacity 600ms linear';
        ripple.style.transform = `translate(${e.clientX - r.left - 40}px, ${e.clientY - r.top - 20}px) scale(4)`;
        ripple.style.opacity = '0';
      });
    });
  });

  // Confetti (simple, limited)
  let confettiItems = [];
  function spawnConfetti(decisive) {
    clearConfetti();
    const count = decisive ? 80 : 30;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.style.position = 'absolute';
      el.style.left = (30 + Math.random() * 40) + '%';
      el.style.top = '-8%';
      el.style.width = (6 + Math.random() * 8) + 'px';
      el.style.height = (8 + Math.random() * 10) + 'px';
      const color = decisive ? `linear-gradient(90deg, ${getCssVar('--accent2')}, ${getCssVar('--accent1')})`
                              : `linear-gradient(90deg, ${getCssVar('--accent3')}, ${getCssVar('--accent1')})`;
      el.style.background = color;
      el.style.borderRadius = '2px';
      el.style.opacity = '1';
      confRoot.appendChild(el);
      const vx = (Math.random() - 0.5) * 1.6;
      const vy = 2 + Math.random() * 4;
      confettiItems.push({ el, vx, vy, life: 2200 + Math.random() * 1600 });
    }
    if (confettiItems.length) requestAnimationFrame(confettiLoop);
  }

  function getCssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name) || '#fff';
  }

  function confettiLoop() {
    for (let i = confettiItems.length - 1; i >= 0; i--) {
      const it = confettiItems[i];
      const el = it.el;
      const topPct = parseFloat(el.style.top) || -8;
      const leftPct = parseFloat(el.style.left) || 50;
      it.life -= 16;
      el.style.top = (topPct + it.vy * 0.06) + '%';
      el.style.left = (leftPct + it.vx * 0.08) + '%';
      el.style.opacity = Math.max(0, it.life / 2200);
      if (it.life <= 0) {
        el.remove();
        confettiItems.splice(i, 1);
      }
    }
    if (confettiItems.length) requestAnimationFrame(confettiLoop);
  }

  function clearConfetti() {
    confettiItems.forEach(it => { try { it.el.remove(); } catch (e) {} });
    confettiItems = [];
  }

  // Click handlers
  goBtn.addEventListener('click', function () {
    const cp = toNum($('current_price').value);
    if (!isFinite(cp)) {
      alert('Nhập "Giá hiện tại" hợp lệ');
      return;
    }
    const lpd = toNum($('liq_price_down').value);
    const lpu = toNum($('liq_price_up').value);
    const ltd = toNum($('liq_total_down').value) || 0;
    const ltu = toNum($('liq_total_up').value) || 0;
    const oi = getSegVal('oiBtns');
    const fund = getSegVal('fundBtns');

    status.textContent = 'Calculating...';
    animateProgress(12, 260);

    setTimeout(() => {
      animateProgress(44, 280);
      const res = predict_liq_hunt({
        current_price: cp,
        liq_price_down: lpd,
        liq_price_up: lpu,
        liq_total_down: ltd,
        liq_total_up: ltu,
        oi_trend: oi,
        funding_trend: fund
      });

      setTimeout(() => {
        animateProgress(80, 300);
        // fill bars
        const pd = Math.round(res.prob_down * 1000) / 10;
        const pu = Math.round(res.prob_up * 1000) / 10;
        barDown.style.width = pd + '%';
        barUp.style.width = pu + '%';
        pdText.textContent = pd + '%';
        puText.textContent = pu + '%';
        predictionBig.textContent = (res.prediction === 'DƯỚI') ? 'DƯỚI ↑' : (res.prediction === 'TRÊN') ? 'TRÊN ↓' : 'EVEN';

        // steps
        clearSteps();
        pushStep(`Giá hiện tại: ${cp.toLocaleString()}`);
        pushStep(`Khoảng cách tới DƯỚI: ${res.distance_down == null ? 'n/a' : Number(res.distance_down).toLocaleString()}`);
        pushStep(`Khoảng cách tới TRÊN: ${res.distance_up == null ? 'n/a' : Number(res.distance_up).toLocaleString()}`);
        pushStep(`Tổng liq DƯỚI: ${ltd.toLocaleString()} — Tổng liq TRÊN: ${ltu.toLocaleString()}`);
        pushStep(`OI multiplier: ${res.oi_multiplier} — Funding mult (down/up): ${res.funding_mult_down}/${res.funding_mult_up}`);
        pushStep(`Base scores: Dưới=${res.base_down.toExponential(3)}  Trên=${res.base_up.toExponential(3)}`);
        pushStep(`Weighted scores: Dưới=${res.score_down.toExponential(3)}  Trên=${res.score_up.toExponential(3)}`);
        pushStep(`Xác suất: Dưới ${pd}% — Trên ${pu}%`);

        animateProgress(100, 420);
        status.textContent = 'Done';

        // confetti if decisive
        if (Math.max(res.prob_down, res.prob_up) > 0.6) spawnConfetti(true);
        else spawnConfetti(false);
      }, 260);
    }, 180);
  });

  resetBtn.addEventListener('click', function () {
    document.getElementById('form').reset();
    // reset seg
    qAll('#oiBtns .seg-btn').forEach(b => b.classList.remove('on'));
    qAll('#fundBtns .seg-btn').forEach(b => b.classList.remove('on'));
    // defaults
    qAll('#oiBtns .seg-btn').forEach(b => { if (b.dataset.val === '0') b.classList.add('on'); });
    qAll('#fundBtns .seg-btn').forEach(b => { if (b.dataset.val === '1') b.classList.add('on'); });
    barDown.style.width = '0%';
    barUp.style.width = '0%';
    pdText.textContent = '—';
    puText.textContent = '—';
    predictionBig.textContent = '—';
    clearSteps();
    animateProgress(0, 220);
    status.textContent = 'Ready';
    clearConfetti();
  });

  /* Background particles & mobile-friendly "smoke" animation on canvas */
  const canvas = $('bg-canvas');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  let W = window.innerWidth, H = window.innerHeight;
  if (canvas && ctx) {
    function resize() {
      W = canvas.width = window.innerWidth;
      H = canvas.height = window.innerHeight;
    }
    window.addEventListener('resize', resize);
    resize();

    const parts = [];
    for (let i = 0; i < 60; i++) {
      parts.push({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
        r: 1 + Math.random() * 4,
        hue: Math.random() * 360,
        a: 0.02 + Math.random() * 0.06
      });
    }

    function frame() {
      ctx.clearRect(0, 0, W, H);
      // gentle aurora strip at bottom
      const g = ctx.createLinearGradient(0, H * 0.7, 0, H);
      g.addColorStop(0, 'rgba(124,58,237,0.02)');
      g.addColorStop(0.5, 'rgba(6,182,212,0.02)');
      g.addColorStop(1, 'rgba(244,114,182,0.02)');
      ctx.fillStyle = g;
      ctx.fillRect(0, H * 0.75, W, H * 0.25);

      for (const p of parts) {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < -20) p.x = W + 20;
        if (p.x > W + 20) p.x = -20;
        if (p.y < -20) p.y = H + 20;
        if (p.y > H + 20) p.y = -20;
        ctx.beginPath();
        ctx.fillStyle = `hsla(${p.hue},80%,60%,${p.a})`;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  // Soft shadow pulse for inputs (subtle effect)
  function pulseShadows() {
    document.querySelectorAll('.input-wrap input').forEach(inp => {
      inp.style.boxShadow = 'inset 0 -2px 10px rgba(0,0,0,0.6), 0 6px 18px rgba(0,0,0,0.45)';
    });
    setTimeout(() => {
      document.querySelectorAll('.input-wrap input').forEach(inp => {
        inp.style.boxShadow = 'inset 0 -2px 10px rgba(0,0,0,0.6), 0 4px 10px rgba(0,0,0,0.35)';
      });
    }, 1800);
  }
  // pulse periodically
  pulseShadows();
  setInterval(pulseShadows, 4200);

  // small safety: prevent accidental form submit
  document.getElementById('form').addEventListener('submit', function (e) {
    e.preventDefault();
    return false;
  });

  // initial state
  animateProgress(0, 10);
  status.textContent = 'Ready';
});
