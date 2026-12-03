// Particles and tyre marks: smoke puffs, boost flames, wall sparks, tyre
// marks laid by drifting rear wheels, and floating score text. Tyre marks
// live in world space and fade slowly; everything else is short-lived.
export function makeParticles() {
  return {
    smoke: [], // {x,y,vx,vy,r,life,max}
    flames: [], // {x,y,life}
    sparks: [], // {x,y,vx,vy,life}
    marks: [], // {x1,y1,x2,y2,life} — rear-wheel skid marks
    texts: [], // {x,y,str,color,life}
  };
}

export function makeFx(particles) {
  return {
    smoke(car) {
      for (let i = 0; i < 2; i++) {
        const back = -1;
        const bx = car.x + Math.cos(car.angle) * back * 16;
        const by = car.y + Math.sin(car.angle) * back * 16;
        const side = i === 0 ? -1 : 1;
        const px = bx + -Math.sin(car.angle) * side * 9;
        const py = by + Math.cos(car.angle) * side * 9;
        particles.smoke.push({
          x: px, y: py,
          vx: -car.vx * 0.12 + (Math.random() - 0.5) * 24,
          vy: -car.vy * 0.12 + (Math.random() - 0.5) * 24,
          // v2: bigger puffs (r 9–16) so drift smoke still reads when the
          // cover shot pulls the camera back for the whole pack.
          r: 9 + Math.random() * 7, life: 0.65, max: 0.65,
        });
      }
      if (particles.smoke.length > 320) particles.smoke.splice(0, particles.smoke.length - 320);
    },
    mark(car) {
      const back = -15;
      for (const side of [-1, 1]) {
        const x = car.x + Math.cos(car.angle) * back + -Math.sin(car.angle) * side * 9;
        const y = car.y + Math.sin(car.angle) * back + Math.cos(car.angle) * side * 9;
        const key = side < 0 ? 'L' : 'R';
        const lx = car['mark' + key + 'X'];
        const ly = car['mark' + key + 'Y'];
        if (lx != null && Math.hypot(x - lx, y - ly) > 4) {
          particles.marks.push({ x1: lx, y1: ly, x2: x, y2: y, life: 7 });
        }
        car['mark' + key + 'X'] = x;
        car['mark' + key + 'Y'] = y;
      }
      if (particles.marks.length > 900) particles.marks.splice(0, particles.marks.length - 900);
    },
    flame(car) {
      const bx = car.x - Math.cos(car.angle) * 19;
      const by = car.y - Math.sin(car.angle) * 19;
      particles.flames.push({ x: bx, y: by, life: 0.16 });
      if (particles.flames.length > 60) particles.flames.shift();
    },
    sparks(x, y, n) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 90 + Math.random() * 160;
        particles.sparks.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35,
        });
      }
    },
    text(x, y, str, color) {
      particles.texts.push({ x, y, str, color: color || '#ffffff', life: 1.4 });
    },
  };
}

export function updateParticles(p, dt) {
  for (const s of p.smoke) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.r += 26 * dt;
    s.life -= dt;
  }
  p.smoke = p.smoke.filter((s) => s.life > 0);
  for (const f of p.flames) f.life -= dt;
  p.flames = p.flames.filter((f) => f.life > 0);
  for (const s of p.sparks) {
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= 0.92;
    s.vy *= 0.92;
    s.life -= dt;
  }
  p.sparks = p.sparks.filter((s) => s.life > 0);
  for (const m of p.marks) m.life -= dt * 0.12;
  p.marks = p.marks.filter((m) => m.life > 0);
  for (const t of p.texts) {
    t.y -= 34 * dt;
    t.life -= dt;
  }
  p.texts = p.texts.filter((t) => t.life > 0);
}

// Draw the world-space particles (smoke, marks, flames, sparks, texts).
// The caller sets the camera transform first.
export function drawParticles(ctx, p) {
  ctx.save();
  ctx.lineCap = 'round';
  for (const m of p.marks) {
    ctx.strokeStyle = `rgba(18,18,20,${Math.min(0.55, m.life * 0.09)})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
  }
  for (const s of p.smoke) {
    const a = Math.max(0, (s.life / s.max) * 0.34);
    ctx.fillStyle = `rgba(225,225,230,${a})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const f of p.flames) {
    const a = Math.max(0, f.life / 0.16);
    ctx.fillStyle = `rgba(255,${140 + Math.floor(80 * a)},40,${0.85 * a})`;
    ctx.beginPath();
    ctx.arc(f.x, f.y, 5 + 5 * a, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const s of p.sparks) {
    ctx.fillStyle = `rgba(255,210,90,${Math.max(0, s.life / 0.35)})`;
    ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
  }
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  for (const t of p.texts) {
    ctx.fillStyle = t.color;
    ctx.globalAlpha = Math.max(0, Math.min(1, t.life));
    ctx.fillText(t.str, t.x, t.y);
  }
  ctx.restore();
}
