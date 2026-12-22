import { useEffect, useRef, useState } from 'react';

const TOTAL_SEC = 2.6;
const RACE_SEC = 1.5;
const HOLD_AFTER_DIM_MS = 1150;

export function SplashScreen({ onDone }) {
  const [fading, setFading] = useState(false);
  const wrapRef = useRef(null);
  const flashRef = useRef(null);
  const svgRef = useRef(null);
  const canvasRef = useRef(null);
  const bulbsRef = useRef(null);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      const t = setTimeout(() => finish(), 900);
      return () => clearTimeout(t);
    }

    const svg = svgRef.current;
    const bulbsGroup = bulbsRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const timers = [];
    let sparks = [];
    let rafId = null;

    // Build bulbs around marquee outline
    const pts = [];
    for (let x = 56; x <= 624; x += 36) pts.push([x, 20]);
    for (let y = 44; y <= 236; y += 36) pts.push([660, y]);
    for (let x = 624; x >= 56; x -= 36) pts.push([x, 260]);
    for (let y = 236; y >= 44; y -= 36) pts.push([20, y]);

    const surgeMs = Math.round(TOTAL_SEC * 640);
    bulbsGroup.innerHTML = '';
    pts.forEach(([cx, cy], i) => {
      const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', cx);
      c.setAttribute('cy', cy);
      c.setAttribute('r', '3.7');
      c.setAttribute('class', 'splash-bulb');
      c.style.setProperty('--delay', `${(i * 0.022).toFixed(3)}s`);
      c.style.setProperty('--surge-delay', `${(surgeMs / 1000).toFixed(2)}s`);
      bulbsGroup.appendChild(c);
    });

    function resizeCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function svgToCanvas(sx, sy) {
      const cRect = canvas.getBoundingClientRect();
      const sRect = svg.getBoundingClientRect();
      return [
        (sRect.left - cRect.left) + sx * (sRect.width / 680),
        (sRect.top - cRect.top) + sy * (sRect.height / 280),
      ];
    }

    function emitSparks(sx, sy, count = 12, speedScale = 1) {
      const [x, y] = svgToCanvas(sx, sy);
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = (1.6 + Math.random() * 4.4) * speedScale;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.8,
          life: 1,
          decay: 0.022 + Math.random() * 0.028,
          size: 1.4 + Math.random() * 2.2,
          hot: Math.random() > 0.35,
        });
      }
      if (!rafId) tickSparks();
    }

    function tickSparks() {
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);
      sparks = sparks.filter((s) => s.life > 0);
      for (const s of sparks) {
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.14;
        s.vx *= 0.985;
        s.life -= s.decay;
        ctx.save();
        ctx.globalAlpha = Math.max(0, s.life);
        ctx.strokeStyle = s.hot ? '#FFF7D6' : '#E5A93C';
        ctx.shadowColor = '#F5CB76';
        ctx.shadowBlur = 10;
        ctx.lineWidth = s.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 2.4, s.y - s.vy * 2.4);
        ctx.stroke();
        ctx.restore();
      }
      if (sparks.length > 0) rafId = requestAnimationFrame(tickSparks);
      else rafId = null;
    }

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // Trigger CSS animation
    const wrap = wrapRef.current;
    const flash = flashRef.current;
    wrap.style.setProperty('--dur-total', `${TOTAL_SEC}s`);
    wrap.style.setProperty('--dur-race', `${RACE_SEC}s`);
    flash.style.setProperty('--dur-total', `${TOTAL_SEC}s`);
    wrap.classList.add('playing');
    flash.classList.add('playing-flash');

    // Intermittent bulb sparks as the racing light passes
    pts.forEach(([bx, by], i) => {
      if (Math.random() < 0.28) {
        const hitMs = Math.round(i * 22);
        if (hitMs < surgeMs) {
          timers.push(setTimeout(() => emitSparks(bx, by, 7 + Math.floor(Math.random() * 6), 0.85), hitMs));
        }
      }
    });

    // Blinding ignition spark burst
    const blastPoints = [
      [34, 34], [646, 34], [646, 246], [34, 246],
      [185, 34], [340, 34], [495, 34],
      [185, 246], [340, 246], [495, 246],
      [34, 140], [646, 140],
      [240, 148], [340, 148], [440, 148], [295, 195],
    ];
    timers.push(setTimeout(() => {
      blastPoints.forEach(([cx, cy]) => emitSparks(cx, cy, 26, 1.85));
    }, surgeMs));
    timers.push(setTimeout(() => {
      [[34, 34], [646, 34], [646, 246], [34, 246], [340, 140]].forEach(([cx, cy]) => emitSparks(cx, cy, 20, 1.5));
    }, surgeMs + 110));

    // Flicker spark near METH
    timers.push(setTimeout(() => emitSparks(312, 195, 10, 0.9), Math.round(TOTAL_SEC * 730)));

    // Continuous sizzling stream of falling sparks off dimmed METH
    const dimStart = Math.round(TOTAL_SEC * 940);
    for (let d = 0; d < 20; d++) {
      timers.push(setTimeout(() => {
        const sx = 264 + Math.random() * 102;
        const [x, y] = svgToCanvas(sx, 196);
        const count = 6 + Math.floor(Math.random() * 4);
        for (let i = 0; i < count; i++) {
          sparks.push({
            x: x + (Math.random() - 0.5) * 16,
            y: y + (Math.random() - 0.5) * 4,
            vx: (Math.random() - 0.5) * 1.9,
            vy: 1.4 + Math.random() * 2.8,
            life: 1,
            decay: 0.011 + Math.random() * 0.012,
            size: 1.3 + Math.random() * 2.1,
            hot: Math.random() > 0.25,
          });
        }
        if (!rafId) tickSparks();
      }, dimStart + d * 42));
    }

    // Fade into app after stream plays
    timers.push(setTimeout(() => finish(), dimStart + HOLD_AFTER_DIM_MS));

    return () => {
      timers.forEach(clearTimeout);
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, []);

  function finish() {
    setFading(true);
    setTimeout(() => {
      onDone();
    }, 420);
  }

  return (
    <div
      className={`splash-overlay ${fading ? 'fading' : ''}`}
      onClick={finish}
      role="button"
      tabIndex={0}
      aria-label="Skip intro"
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') finish(); }}
    >
      <div className="splash-surge-flash" ref={flashRef} />
      <div className="splash-marquee-wrap" ref={wrapRef}>
        <canvas className="splash-spark-canvas" ref={canvasRef} />
        <svg className="splash-marquee" ref={svgRef} viewBox="0 0 680 280" role="img" aria-label="Gemini Cinema and Meth Stash">
          <defs>
            <filter id="spNeonGlow" x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="5" result="b1" />
              <feGaussianBlur stdDeviation="12" result="b2" />
              <feMerge>
                <feMergeNode in="b2" />
                <feMergeNode in="b1" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="spMegaGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="8" result="m1" />
              <feGaussianBlur stdDeviation="20" result="m2" />
              <feGaussianBlur stdDeviation="34" result="m3" />
              <feMerge>
                <feMergeNode in="m3" />
                <feMergeNode in="m2" />
                <feMergeNode in="m1" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="spSoftTextGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="3.2" result="tb" />
              <feMerge>
                <feMergeNode in="tb" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="spGrungeGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feTurbulence type="fractalNoise" baseFrequency="0.08" numOctaves="2" seed="7" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.9" xChannelSelector="R" yChannelSelector="G" result="rough" />
              <feGaussianBlur in="rough" stdDeviation="3.8" result="gb" />
              <feMerge>
                <feMergeNode in="gb" />
                <feMergeNode in="rough" />
              </feMerge>
            </filter>
          </defs>

          <rect className="splash-tube-off" x="34" y="34" width="612" height="212" rx="34" />
          <rect className="splash-tube-inner-off" x="50" y="50" width="580" height="180" rx="22" />
          <rect className="splash-race-glow" x="34" y="34" width="612" height="212" rx="34" pathLength="1760" />
          <rect className="splash-race-core" x="34" y="34" width="612" height="212" rx="34" pathLength="1760" />
          <rect className="splash-outline-lit" x="34" y="34" width="612" height="212" rx="34" />
          <rect className="splash-outline-surge" x="34" y="34" width="612" height="212" rx="34" />
          <rect className="splash-outline-core-lit" x="34" y="34" width="612" height="212" rx="34" />

          <g ref={bulbsRef} />

          <path className="splash-sign-star" d="M340 62 L345 77 L360 82 L345 87 L340 102 L335 87 L320 82 L335 77 Z" />
          <text className="splash-text-main" x="340" y="152">Gemini Cinema</text>
          <text className="splash-text-sub" x="340" y="200">
            <tspan>AND </tspan>
            <tspan className="splash-text-meth">METH</tspan>
            <tspan> STASH</tspan>
          </text>
        </svg>
      </div>
    </div>
  );
}
