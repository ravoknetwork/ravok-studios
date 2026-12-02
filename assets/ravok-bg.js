/* =========================================================
   RAVOK STUDIOS — FUNDO ANIMADO 60FPS (RESPONSIVO DESKTOP + MOBILE)
   Obsidian -> Deep Royal Navy + Auras Ciano/Ouro + Raios + Grade + Partículas Pixel
   ========================================================= */
(function initRavokLiveBg() {
    let canvas = document.getElementById('ravok-live-bg');
    if (!canvas) {
        canvas = document.createElement('canvas');
        canvas.id = 'ravok-live-bg';
        document.body.prepend(canvas);
    }
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, particles = [];

    function setup() {
        W = canvas.width = window.innerWidth;
        H = canvas.height = window.innerHeight;
        const count = W < 768 ? 46 : 75;
        particles = Array.from({ length: count }, (_, i) => ({
            x: (i * 197.3) % W,
            y: (i * 131.7) % H,
            sz: [3, 4, 5, 6, 7][i % 5],
            vy: 0.32 + (i % 7) * 0.12,
            vx: Math.sin(i) * 0.16,
            col: i % 3 === 0 ? '#00d2ff' : (i % 3 === 1 ? '#f5c542' : '#ffe9a0'),
            phase: i * 0.7
        }));
    }

    setup();
    window.addEventListener('resize', setup);

    function draw(ts) {
        const t = ts * 0.001;
        const isPortrait = H > W;

        // 1. Gradiente obsidian -> deep royal navy
        const g = ctx.createLinearGradient(0, 0, isPortrait ? W * 0.4 : W, H);
        g.addColorStop(0, '#050811');
        g.addColorStop(0.5, '#09132a');
        g.addColorStop(1, '#0d1e46');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);

        // 2. Auras suaves respirando
        const p1 = 0.5 + 0.5 * Math.sin(t * 0.7);
        const p2 = 0.5 + 0.5 * Math.cos(t * 0.55);

        const a1x = isPortrait ? W * 0.5 : W * 0.16;
        const a1y = isPortrait ? H * 0.18 : H * 0.22;
        const r1 = Math.max(W, H) * 0.42;
        const aura1 = ctx.createRadialGradient(a1x, a1y, 20, a1x, a1y, r1);
        aura1.addColorStop(0, `rgba(0, 210, 255, ${0.13 + 0.05 * p1})`);
        aura1.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura1;
        ctx.fillRect(0, 0, W, H);

        const a2x = isPortrait ? W * 0.5 : W * 0.85;
        const a2y = isPortrait ? H * 0.82 : H * 0.78;
        const r2 = Math.max(W, H) * 0.44;
        const aura2 = ctx.createRadialGradient(a2x, a2y, 20, a2x, a2y, r2);
        aura2.addColorStop(0, `rgba(245, 197, 66, ${0.12 + 0.05 * p2})`);
        aura2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura2;
        ctx.fillRect(0, 0, W, H);

        // 3. Raios diagonais sutis
        ctx.save();
        ctx.globalAlpha = 0.036;
        ctx.fillStyle = '#38bdf8';
        const step = 320;
        const shift = (t * 24) % step;
        for (let x = -400; x < W + 600; x += step) {
            ctx.beginPath();
            ctx.moveTo(x + shift, 0);
            ctx.lineTo(x + shift + 100, 0);
            ctx.lineTo(x + shift - 250, H);
            ctx.lineTo(x + shift - 350, H);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        // 4. Grade pixel dourada bem sutil
        ctx.strokeStyle = 'rgba(245, 197, 66, 0.028)';
        ctx.lineWidth = 1;
        const grid = 64;
        for (let x = 0; x < W; x += grid) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        }
        for (let y = 0; y < H; y += grid) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        }

        // 5. Partículas pixel subindo suavemente
        for (const pt of particles) {
            pt.y -= pt.vy;
            pt.x += pt.vx + Math.sin(t + pt.phase) * 0.14;
            if (pt.y < -15) {
                pt.y = H + 15;
                pt.x = (pt.x + 217) % W;
            }
            const alpha = 0.28 + 0.48 * (0.5 + 0.5 * Math.sin(t * 2.1 + pt.phase));
            ctx.globalAlpha = alpha;
            const rx = Math.round(pt.x);
            const ry = Math.round(pt.y);
            ctx.fillStyle = '#050811';
            ctx.fillRect(rx - 1, ry - 1, pt.sz + 2, pt.sz + 2);
            ctx.fillStyle = pt.col;
            ctx.fillRect(rx, ry, pt.sz, pt.sz);
        }
        ctx.globalAlpha = 1;

        requestAnimationFrame(draw);
    }

    requestAnimationFrame(draw);
})();
