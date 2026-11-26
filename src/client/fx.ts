// Client-only visual effects: particles, floating text, rings, beams, screen shake. Coordinates are in tiles.
export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; color: string; grav: number; glow?: boolean }
export interface FloatText { x: number; y: number; text: string; color: string; life: number; max: number; big: boolean }
export interface Ring { x: number; y: number; r: number; color: string; life: number; max: number; fill?: boolean }
export interface Line { x: number; y: number; tx: number; ty: number; color: string; life: number; max: number; width: number }

export const fx = {
  particles: [] as Particle[],
  texts: [] as FloatText[],
  rings: [] as Ring[],
  lines: [] as Line[],
  beams: [] as { cells: number[]; life: number }[],
  shake: 0,
  flash: 0,
  flashColor: '#fff',
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function burst(x: number, y: number, n: number, colors: string[], speed = 3, life = 0.6, size = 0.08, grav = 6, glow = false): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = rand(0.3, 1) * speed;
    fx.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * 0.3, life: rand(0.6, 1) * life, max: life, size: rand(0.6, 1.3) * size, color: colors[i % colors.length], grav, glow });
  }
}

export function floatText(x: number, y: number, text: string, color: string, big = false): void {
  fx.texts.push({ x: x + rand(-0.15, 0.15), y, text, color, life: big ? 1.6 : 1.1, max: big ? 1.6 : 1.1, big });
}

export function ring(x: number, y: number, r: number, color: string, life = 0.5, fill = false): void {
  fx.rings.push({ x, y, r, color, life, max: life, fill });
}

export function line(x: number, y: number, tx: number, ty: number, color: string, life = 0.2, width = 0.12): void {
  fx.lines.push({ x, y, tx, ty, color, life, max: life, width });
}

export function shake(amount: number): void {
  fx.shake = Math.min(1.2, fx.shake + amount);
}

export function flash(color: string, amount: number): void {
  fx.flash = Math.max(fx.flash, amount);
  fx.flashColor = color;
}

export function updateFx(dt: number): void {
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      fx.particles.splice(i, 1);
      continue;
    }
    p.vy += p.grav * dt;
    p.vx *= 1 - 2 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  for (let i = fx.texts.length - 1; i >= 0; i--) {
    const t = fx.texts[i];
    t.life -= dt;
    t.y -= dt * (t.big ? 0.6 : 0.9);
    if (t.life <= 0) fx.texts.splice(i, 1);
  }
  for (const arr of [fx.rings, fx.lines, fx.beams] as { life: number }[][]) {
    for (let i = arr.length - 1; i >= 0; i--) {
      arr[i].life -= dt;
      if (arr[i].life <= 0) arr.splice(i, 1);
    }
  }
  fx.shake = Math.max(0, fx.shake - dt * 2.2);
  fx.flash = Math.max(0, fx.flash - dt * 2.5);
  if (fx.particles.length > 1500) fx.particles.splice(0, fx.particles.length - 1500);
}
