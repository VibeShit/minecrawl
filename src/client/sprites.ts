// Procedural sprite drawing. Every function draws centered at (x, y) with tile size s, animated by time t (seconds).
import type { ClassId, EnemyKind, PickupKind } from '../shared/content';
import { SHRINES } from '../shared/content';

type C = CanvasRenderingContext2D;

function circle(c: C, x: number, y: number, r: number, fill: string): void {
  c.beginPath();
  c.arc(x, y, Math.max(0.1, r), 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}
function ellipse(c: C, x: number, y: number, rx: number, ry: number, fill: string): void {
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}
function eyes(c: C, x: number, y: number, s: number, gap: number, r: number, color = '#fff', pupil = '#111', look = 0): void {
  circle(c, x - gap * s, y, r * s, color);
  circle(c, x + gap * s, y, r * s, color);
  circle(c, x - gap * s + look * s * 0.03, y + s * 0.01, r * s * 0.5, pupil);
  circle(c, x + gap * s + look * s * 0.03, y + s * 0.01, r * s * 0.5, pupil);
}
export function shadow(c: C, x: number, y: number, s: number, w = 0.32): void {
  ellipse(c, x, y + s * 0.34, s * w, s * 0.09, 'rgba(0,0,0,0.35)');
}

export function drawPlayer(c: C, x: number, y: number, s: number, t: number, cls: ClassId, color: string, clsColor: string, moving: boolean): void {
  const bob = moving ? Math.abs(Math.sin(t * 14)) * s * 0.06 : Math.sin(t * 3) * s * 0.015;
  shadow(c, x, y, s);
  c.save();
  c.translate(x, y - bob);
  // player color ring
  c.beginPath();
  c.ellipse(0, s * 0.3 + bob, s * 0.34, s * 0.12, 0, 0, Math.PI * 2);
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.5, s * 0.06);
  c.stroke();
  // body
  c.beginPath();
  c.moveTo(-s * 0.24, s * 0.28);
  c.quadraticCurveTo(-s * 0.28, -s * 0.05, 0, -s * 0.08);
  c.quadraticCurveTo(s * 0.28, -s * 0.05, s * 0.24, s * 0.28);
  c.closePath();
  c.fillStyle = clsColor;
  c.fill();
  c.strokeStyle = 'rgba(0,0,0,.45)';
  c.lineWidth = Math.max(1, s * 0.03);
  c.stroke();
  // belt in player color
  c.fillStyle = color;
  c.fillRect(-s * 0.22, s * 0.12, s * 0.44, s * 0.06);
  // head
  circle(c, 0, -s * 0.18, s * 0.17, '#f2d0b0');
  switch (cls) {
    case 'knight': {
      c.beginPath();
      c.arc(0, -s * 0.2, s * 0.19, Math.PI, 0);
      c.lineTo(s * 0.19, -s * 0.1);
      c.lineTo(-s * 0.19, -s * 0.1);
      c.closePath();
      c.fillStyle = '#d6dde8';
      c.fill();
      c.fillStyle = '#1a1d24';
      c.fillRect(-s * 0.13, -s * 0.2, s * 0.26, s * 0.035);
      c.beginPath();
      c.moveTo(0, -s * 0.38);
      c.quadraticCurveTo(s * 0.2, -s * 0.5, s * 0.16, -s * 0.28);
      c.strokeStyle = color;
      c.lineWidth = s * 0.07;
      c.stroke();
      break;
    }
    case 'rogue': {
      c.beginPath();
      c.moveTo(-s * 0.22, -s * 0.06);
      c.quadraticCurveTo(-s * 0.2, -s * 0.42, 0, -s * 0.44);
      c.quadraticCurveTo(s * 0.2, -s * 0.42, s * 0.22, -s * 0.06);
      c.quadraticCurveTo(0, -s * 0.2, -s * 0.22, -s * 0.06);
      c.fillStyle = '#2f6b37';
      c.fill();
      circle(c, -s * 0.06, -s * 0.18, s * 0.025, '#d8ff9a');
      circle(c, s * 0.06, -s * 0.18, s * 0.025, '#d8ff9a');
      break;
    }
    case 'sapper': {
      c.beginPath();
      c.arc(0, -s * 0.22, s * 0.18, Math.PI, 0);
      c.fillStyle = '#ffb000';
      c.fill();
      c.fillRect(-s * 0.23, -s * 0.23, s * 0.46, s * 0.04);
      circle(c, 0, -s * 0.33, s * 0.05, '#fff6c0');
      eyes(c, 0, -s * 0.15, s, 0.06, 0.025, '#222', '#222');
      break;
    }
    case 'seer': {
      c.beginPath();
      c.moveTo(-s * 0.24, -s * 0.2);
      c.lineTo(s * 0.04, -s * 0.62);
      c.lineTo(s * 0.24, -s * 0.2);
      c.closePath();
      c.fillStyle = '#5b3a9a';
      c.fill();
      c.fillStyle = '#ffe27a';
      c.font = `${s * 0.16}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('✦', s * 0.02, -s * 0.34);
      eyes(c, 0, -s * 0.13, s, 0.06, 0.025, '#222', '#222');
      break;
    }
    case 'cleric': {
      c.beginPath();
      c.ellipse(0, -s * 0.4, s * 0.16, s * 0.05, 0, 0, Math.PI * 2);
      c.strokeStyle = '#ffe680';
      c.lineWidth = s * 0.04;
      c.stroke();
      c.beginPath();
      c.arc(0, -s * 0.2, s * 0.18, Math.PI * 1.05, Math.PI * 1.95);
      c.strokeStyle = '#f5f0e0';
      c.lineWidth = s * 0.06;
      c.stroke();
      eyes(c, 0, -s * 0.16, s, 0.06, 0.025, '#222', '#222');
      break;
    }
  }
  c.restore();
}

export function drawGhost(c: C, x: number, y: number, s: number, t: number, color: string): void {
  c.save();
  c.globalAlpha = 0.6;
  const fy = y - s * 0.1 + Math.sin(t * 3) * s * 0.05;
  c.beginPath();
  c.arc(x, fy - s * 0.05, s * 0.22, Math.PI, 0);
  for (let k = 0; k <= 4; k++) c.lineTo(x + s * 0.22 - (k * s * 0.44) / 4, fy + s * 0.22 + (k % 2 ? -s * 0.06 : 0));
  c.closePath();
  c.fillStyle = '#e8eef8';
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = s * 0.05;
  c.stroke();
  circle(c, x - s * 0.07, fy - s * 0.06, s * 0.035, '#223');
  circle(c, x + s * 0.07, fy - s * 0.06, s * 0.035, '#223');
  c.restore();
}

export function drawEnemy(c: C, kind: EnemyKind, x: number, y: number, s: number, t: number, opts: { windup: boolean; asleep: boolean; enraged: boolean; burrowed: boolean; id: number }): void {
  const ph = opts.id * 1.7;
  if (opts.burrowed) {
    // dirt mound
    ellipse(c, x, y + s * 0.2, s * 0.26, s * 0.12, '#5a4030');
    for (let k = 0; k < 4; k++) circle(c, x + Math.sin(t * 9 + k * 2 + ph) * s * 0.2, y + s * 0.14 + Math.cos(t * 7 + k) * s * 0.04, s * 0.04, '#7a5a40');
    return;
  }
  if (kind !== 'bat' && kind !== 'wraith' && kind !== 'queen' && kind !== 'eye') shadow(c, x, y, s, kind === 'king' ? 0.5 : 0.3);
  const big = kind === 'king' || kind === 'queen' || kind === 'eye';
  if (big) {
    // bosses are drawn 1.6x around their feet
    c.save();
    c.translate(x, y + s * 0.3);
    c.scale(1.6, 1.6);
    c.translate(-x, -y - s * 0.3);
  }
  if (opts.windup) {
    c.save();
    c.shadowColor = '#ff2020';
    c.shadowBlur = s * 0.5;
  }
  switch (kind) {
    case 'slime': {
      const sq = Math.sin(t * 5 + ph) * 0.06;
      const col = opts.asleep ? '#5fae5a' : '#78e06a';
      c.beginPath();
      c.ellipse(x, y + s * 0.1, s * (0.3 + sq), s * (0.24 - sq), 0, Math.PI, 0);
      c.quadraticCurveTo(x + s * 0.32, y + s * 0.34, x, y + s * 0.34);
      c.quadraticCurveTo(x - s * 0.32, y + s * 0.34, x - s * (0.3 + sq), y + s * 0.1);
      c.fillStyle = col;
      c.fill();
      ellipse(c, x - s * 0.1, y - s * 0.02, s * 0.06, s * 0.04, 'rgba(255,255,255,.5)');
      if (opts.asleep) {
        c.strokeStyle = '#183';
        c.lineWidth = s * 0.03;
        c.beginPath();
        c.moveTo(x - s * 0.13, y + s * 0.1);
        c.lineTo(x - s * 0.05, y + s * 0.1);
        c.moveTo(x + s * 0.05, y + s * 0.1);
        c.lineTo(x + s * 0.13, y + s * 0.1);
        c.stroke();
      } else eyes(c, x, y + s * 0.1, s, 0.09, 0.05);
      break;
    }
    case 'bat': {
      const fy = y - s * 0.1 + Math.sin(t * 6 + ph) * s * 0.06;
      const flap = Math.sin(t * 22 + ph);
      c.fillStyle = '#5a3a7a';
      for (const dir of [-1, 1]) {
        c.beginPath();
        c.moveTo(x, fy);
        c.lineTo(x + dir * s * 0.42, fy - s * 0.15 * flap);
        c.lineTo(x + dir * s * 0.3, fy + s * 0.08);
        c.lineTo(x + dir * s * 0.18, fy + s * 0.02);
        c.closePath();
        c.fill();
      }
      circle(c, x, fy, s * 0.14, '#3e2858');
      circle(c, x - s * 0.05, fy - s * 0.02, s * 0.03, '#ff4060');
      circle(c, x + s * 0.05, fy - s * 0.02, s * 0.03, '#ff4060');
      shadow(c, x, y + s * 0.05, s, 0.15);
      break;
    }
    case 'skeleton': {
      circle(c, x, y - s * 0.08, s * 0.2, '#ece6d6');
      c.fillStyle = '#ece6d6';
      c.fillRect(x - s * 0.11, y + s * 0.06, s * 0.22, s * 0.1);
      circle(c, x - s * 0.08, y - s * 0.09, s * 0.055, '#1a1414');
      circle(c, x + s * 0.08, y - s * 0.09, s * 0.055, '#1a1414');
      c.fillStyle = '#1a1414';
      for (let k = -1; k <= 1; k++) c.fillRect(x + k * s * 0.06 - s * 0.015, y + s * 0.08, s * 0.03, s * 0.06);
      c.strokeStyle = '#8a5a2a';
      c.lineWidth = s * 0.04;
      c.beginPath();
      c.arc(x + s * 0.26, y + s * 0.05, s * 0.2, -Math.PI / 2.4, Math.PI / 2.4);
      c.stroke();
      break;
    }
    case 'mole': {
      ellipse(c, x, y + s * 0.1, s * 0.26, s * 0.22, '#6b4a35');
      ellipse(c, x, y + s * 0.18, s * 0.16, s * 0.1, '#8a6a50');
      circle(c, x, y + s * 0.02, s * 0.06, '#ff9ab0');
      circle(c, x - s * 0.1, y - s * 0.04, s * 0.025, '#111');
      circle(c, x + s * 0.1, y - s * 0.04, s * 0.025, '#111');
      c.fillStyle = '#e8d8c8';
      c.fillRect(x - s * 0.22, y + s * 0.2, s * 0.08, s * 0.06);
      c.fillRect(x + s * 0.14, y + s * 0.2, s * 0.08, s * 0.06);
      break;
    }
    case 'goblin': {
      c.fillStyle = '#6aa84f';
      c.beginPath();
      c.moveTo(x - s * 0.18, y - s * 0.08);
      c.lineTo(x - s * 0.4, y - s * 0.2);
      c.lineTo(x - s * 0.16, y + s * 0.02);
      c.moveTo(x + s * 0.18, y - s * 0.08);
      c.lineTo(x + s * 0.4, y - s * 0.2);
      c.lineTo(x + s * 0.16, y + s * 0.02);
      c.fill();
      circle(c, x, y - s * 0.02, s * 0.19, '#7cc35c');
      ellipse(c, x, y + s * 0.24, s * 0.16, s * 0.1, '#7a5230');
      eyes(c, x, y - s * 0.05, s, 0.07, 0.045, '#ffef7a', '#111');
      circle(c, x + s * 0.24, y + s * 0.16, s * 0.1, '#222');
      c.strokeStyle = '#ffb347';
      c.lineWidth = s * 0.025;
      c.beginPath();
      c.moveTo(x + s * 0.28, y + s * 0.07);
      c.lineTo(x + s * 0.33, y + s * 0.0);
      c.stroke();
      circle(c, x + s * 0.33, y, s * 0.03 * (1 + Math.sin(t * 30)), '#ffe060');
      break;
    }
    case 'mimic': {
      const open = opts.asleep ? 0 : 0.5 + Math.sin(t * 8 + ph) * 0.5;
      drawChestBody(c, x, y, s, open * 0.25, !opts.asleep);
      if (opts.asleep && Math.sin(t * 1.3 + ph) > 0.97) {
        c.fillStyle = 'rgba(255,255,255,.7)';
        c.fillRect(x - s * 0.02, y - s * 0.06, s * 0.04, s * 0.02);
      }
      break;
    }
    case 'wraith': {
      c.save();
      c.globalAlpha = 0.75 + Math.sin(t * 4 + ph) * 0.15;
      const fy = y - s * 0.12 + Math.sin(t * 2.5 + ph) * s * 0.05;
      const g = c.createRadialGradient(x, fy, s * 0.05, x, fy, s * 0.45);
      g.addColorStop(0, 'rgba(160,120,255,.5)');
      g.addColorStop(1, 'rgba(160,120,255,0)');
      c.fillStyle = g;
      c.fillRect(x - s * 0.5, fy - s * 0.5, s, s);
      c.beginPath();
      c.arc(x, fy - s * 0.05, s * 0.24, Math.PI, 0);
      for (let k = 0; k <= 5; k++) c.lineTo(x + s * 0.24 - (k * s * 0.48) / 5, fy + s * 0.3 + Math.sin(t * 8 + k) * s * 0.05);
      c.closePath();
      c.fillStyle = '#2a1d40';
      c.fill();
      circle(c, x - s * 0.08, fy - s * 0.06, s * 0.045, '#b48cff');
      circle(c, x + s * 0.08, fy - s * 0.06, s * 0.045, '#b48cff');
      c.restore();
      break;
    }
    case 'golem': {
      c.fillStyle = '#5a8fd0';
      c.beginPath();
      c.moveTo(x - s * 0.3, y + s * 0.3);
      c.lineTo(x - s * 0.34, y - s * 0.05);
      c.lineTo(x - s * 0.12, y - s * 0.3);
      c.lineTo(x + s * 0.14, y - s * 0.32);
      c.lineTo(x + s * 0.34, y - s * 0.04);
      c.lineTo(x + s * 0.3, y + s * 0.3);
      c.closePath();
      c.fill();
      c.fillStyle = '#8fc4ff';
      c.beginPath();
      c.moveTo(x - s * 0.12, y - s * 0.3);
      c.lineTo(x + s * 0.02, y - s * 0.05);
      c.lineTo(x + s * 0.14, y - s * 0.32);
      c.fill();
      circle(c, x - s * 0.1, y + s * 0.02, s * 0.04, '#e8fbff');
      circle(c, x + s * 0.1, y + s * 0.02, s * 0.04, '#e8fbff');
      break;
    }
    case 'spider': {
      c.strokeStyle = '#2a2230';
      c.lineWidth = s * 0.035;
      for (let k = 0; k < 4; k++) {
        const w = Math.sin(t * 16 + k + ph) * s * 0.04;
        for (const dir of [-1, 1]) {
          c.beginPath();
          c.moveTo(x, y + s * 0.05);
          c.quadraticCurveTo(x + dir * s * 0.25, y - s * 0.12 + k * s * 0.08, x + dir * s * 0.36, y + s * 0.1 + k * s * 0.06 + w);
          c.stroke();
        }
      }
      ellipse(c, x, y + s * 0.1, s * 0.17, s * 0.14, '#3a2e44');
      circle(c, x, y - s * 0.05, s * 0.1, '#4a3a58');
      for (let k = -1; k <= 1; k += 2) circle(c, x + k * s * 0.04, y - s * 0.07, s * 0.022, '#ff5050');
      break;
    }
    case 'king': {
      const sc = 1.5;
      const sq = Math.sin(t * 3) * 0.04;
      c.beginPath();
      c.ellipse(x, y + s * 0.1, s * (0.32 + sq) * sc, s * (0.27 - sq) * sc, 0, Math.PI, 0);
      c.quadraticCurveTo(x + s * 0.34 * sc, y + s * 0.42, x, y + s * 0.42);
      c.quadraticCurveTo(x - s * 0.34 * sc, y + s * 0.42, x - s * (0.32 + sq) * sc, y + s * 0.1);
      c.fillStyle = opts.enraged ? '#a33a2a' : '#6b4a3a';
      c.fill();
      for (let k = 0; k < 5; k++) circle(c, x - s * 0.3 + k * s * 0.15, y + s * 0.2 + Math.sin(k * 3) * s * 0.06, s * 0.035, '#222');
      eyes(c, x, y + s * 0.02, s, 0.14, 0.07, '#ffdf5a', '#300');
      c.fillStyle = '#ffd24a';
      c.beginPath();
      const cy = y - s * 0.3;
      c.moveTo(x - s * 0.24, cy + s * 0.12);
      c.lineTo(x - s * 0.24, cy - s * 0.04);
      c.lineTo(x - s * 0.12, cy + s * 0.04);
      c.lineTo(x, cy - s * 0.1);
      c.lineTo(x + s * 0.12, cy + s * 0.04);
      c.lineTo(x + s * 0.24, cy - s * 0.04);
      c.lineTo(x + s * 0.24, cy + s * 0.12);
      c.closePath();
      c.fill();
      circle(c, x, cy + s * 0.04, s * 0.03, '#ff4060');
      break;
    }
    case 'queen': {
      const fy = y - s * 0.15 + Math.sin(t * 3) * s * 0.08;
      const flap = Math.sin(t * 30);
      c.fillStyle = 'rgba(220,240,255,.55)';
      for (const dir of [-1, 1]) {
        c.beginPath();
        c.ellipse(x + dir * s * 0.32, fy - s * 0.2 - flap * s * 0.05, s * 0.3, s * 0.14, dir * 0.5, 0, Math.PI * 2);
        c.fill();
      }
      ellipse(c, x, fy + s * 0.18, s * 0.26, s * 0.32, '#f2c230');
      c.fillStyle = '#2a2018';
      for (let k = 0; k < 3; k++) c.fillRect(x - s * 0.24, fy + s * 0.04 + k * s * 0.13, s * 0.48, s * 0.05);
      circle(c, x, fy - s * 0.18, s * 0.18, opts.enraged ? '#c03030' : '#3a2a20');
      circle(c, x - s * 0.08, fy - s * 0.2, s * 0.05, '#ff5050');
      circle(c, x + s * 0.08, fy - s * 0.2, s * 0.05, '#ff5050');
      c.fillStyle = '#ffd24a';
      c.beginPath();
      c.moveTo(x - s * 0.14, fy - s * 0.3);
      c.lineTo(x - s * 0.1, fy - s * 0.44);
      c.lineTo(x, fy - s * 0.34);
      c.lineTo(x + s * 0.1, fy - s * 0.44);
      c.lineTo(x + s * 0.14, fy - s * 0.3);
      c.fill();
      shadow(c, x, y + s * 0.15, s, 0.35);
      break;
    }
    case 'eye': {
      const fy = y - s * 0.1 + Math.sin(t * 2) * s * 0.06;
      const r = s * 0.55;
      const g = c.createRadialGradient(x, fy, r * 0.2, x, fy, r * 1.6);
      g.addColorStop(0, 'rgba(255,40,80,.35)');
      g.addColorStop(1, 'rgba(255,40,80,0)');
      c.fillStyle = g;
      c.fillRect(x - r * 1.6, fy - r * 1.6, r * 3.2, r * 3.2);
      circle(c, x, fy, r, '#f4ece4');
      c.strokeStyle = 'rgba(200,30,50,.6)';
      c.lineWidth = s * 0.02;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.3;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * r, fy + Math.sin(a) * r);
        c.quadraticCurveTo(x + Math.cos(a + 0.3) * r * 0.75, fy + Math.sin(a + 0.3) * r * 0.75, x + Math.cos(a) * r * 0.5, fy + Math.sin(a) * r * 0.5);
        c.stroke();
      }
      const lx = Math.sin(t * 0.9) * r * 0.25, ly = Math.cos(t * 1.3) * r * 0.15;
      circle(c, x + lx, fy + ly, r * 0.45, opts.enraged ? '#ff2040' : '#c0203a');
      circle(c, x + lx, fy + ly, r * 0.2, '#100');
      circle(c, x + lx - r * 0.12, fy + ly - r * 0.12, r * 0.08, 'rgba(255,255,255,.8)');
      break;
    }
  }
  if (opts.windup) c.restore();
  if (big) c.restore();
  if (opts.asleep && kind !== 'mimic') {
    c.fillStyle = 'rgba(220,230,255,.8)';
    c.font = `bold ${s * 0.22}px sans-serif`;
    c.textAlign = 'center';
    c.fillText('z', x + s * 0.25, y - s * 0.25 - ((t * 0.6 + ph) % 1) * s * 0.15);
  }
}

function drawChestBody(c: C, x: number, y: number, s: number, open: number, teeth: boolean): void {
  shadow(c, x, y, s, 0.3);
  c.fillStyle = '#8a5a2a';
  c.fillRect(x - s * 0.28, y - s * 0.02, s * 0.56, s * 0.3);
  c.fillStyle = '#ffcc44';
  c.fillRect(x - s * 0.28, y + s * 0.06, s * 0.56, s * 0.04);
  // lid
  c.save();
  c.translate(x, y - s * 0.02);
  c.rotate(-open);
  c.fillStyle = '#a06a32';
  c.beginPath();
  c.moveTo(-s * 0.28, 0);
  c.lineTo(-s * 0.28, -s * 0.12);
  c.quadraticCurveTo(0, -s * 0.24, s * 0.28, -s * 0.12);
  c.lineTo(s * 0.28, 0);
  c.closePath();
  c.fill();
  c.fillStyle = '#ffcc44';
  c.fillRect(-s * 0.04, -s * 0.08, s * 0.08, s * 0.1);
  c.restore();
  if (teeth) {
    c.fillStyle = '#300';
    c.fillRect(x - s * 0.26, y - s * 0.02, s * 0.52, s * 0.07);
    c.fillStyle = '#fff';
    for (let k = 0; k < 6; k++) {
      c.beginPath();
      const tx = x - s * 0.24 + k * s * 0.09;
      c.moveTo(tx, y - s * 0.02);
      c.lineTo(tx + s * 0.04, y + s * 0.04);
      c.lineTo(tx + s * 0.08, y - s * 0.02);
      c.fill();
    }
    circle(c, x - s * 0.1, y - s * 0.12, s * 0.035, '#ff3030');
    circle(c, x + s * 0.1, y - s * 0.12, s * 0.035, '#ff3030');
  }
}

export function drawPickup(c: C, kind: PickupKind, x: number, y: number, s: number, t: number, id: number, shrine?: string): void {
  const bob = Math.sin(t * 3 + id) * s * 0.04;
  switch (kind) {
    case 'gold': {
      shadow(c, x, y, s, 0.18);
      const sw = Math.abs(Math.cos(t * 3 + id));
      ellipse(c, x, y - bob, s * 0.15 * Math.max(0.15, sw), s * 0.15, '#b8860b');
      ellipse(c, x, y - bob, s * 0.12 * Math.max(0.12, sw), s * 0.12, '#ffd257');
      if (sw > 0.6) {
        c.fillStyle = '#b8860b';
        c.font = `bold ${s * 0.14}px sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('$', x, y - bob + 1);
      }
      if (Math.sin(t * 2 + id * 3) > 0.95) circle(c, x + s * 0.08, y - s * 0.1 - bob, s * 0.03, '#fff');
      break;
    }
    case 'potion': {
      shadow(c, x, y, s, 0.15);
      circle(c, x, y + s * 0.05 - bob, s * 0.15, '#ff4d6d');
      ellipse(c, x - s * 0.05, y - bob, s * 0.04, s * 0.03, 'rgba(255,255,255,.6)');
      c.fillStyle = '#cfe8ff';
      c.fillRect(x - s * 0.05, y - s * 0.17 - bob, s * 0.1, s * 0.1);
      c.fillStyle = '#8a5a2a';
      c.fillRect(x - s * 0.06, y - s * 0.21 - bob, s * 0.12, s * 0.05);
      break;
    }
    case 'bomb':
      shadow(c, x, y, s, 0.15);
      drawBombSprite(c, x, y - bob, s * 0.85, t, false);
      break;
    case 'scroll': {
      shadow(c, x, y, s, 0.18);
      c.fillStyle = '#efe0b8';
      c.fillRect(x - s * 0.16, y - s * 0.12 - bob, s * 0.32, s * 0.24);
      circle(c, x - s * 0.16, y - bob, s * 0.05, '#d8c090');
      circle(c, x + s * 0.16, y - bob, s * 0.05, '#d8c090');
      c.strokeStyle = '#a08050';
      c.lineWidth = s * 0.02;
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        c.moveTo(x - s * 0.1, y - s * 0.06 + k * s * 0.06 - bob);
        c.lineTo(x + s * 0.1, y - s * 0.06 + k * s * 0.06 - bob);
        c.stroke();
      }
      break;
    }
    case 'heart': {
      shadow(c, x, y, s, 0.16);
      drawHeartShape(c, x, y - bob - s * 0.04, s * 0.32, '#ff4d6d');
      break;
    }
    case 'chest': {
      const glow = 0.4 + Math.sin(t * 3 + id) * 0.2;
      const g = c.createRadialGradient(x, y, 0, x, y, s * 0.6);
      g.addColorStop(0, `rgba(255,210,90,${glow * 0.5})`);
      g.addColorStop(1, 'rgba(255,210,90,0)');
      c.fillStyle = g;
      c.fillRect(x - s * 0.6, y - s * 0.6, s * 1.2, s * 1.2);
      drawChestBody(c, x, y, s, 0, false);
      break;
    }
    case 'shrine': {
      const glow = 0.5 + Math.sin(t * 2 + id) * 0.25;
      const g = c.createRadialGradient(x, y - s * 0.1, 0, x, y - s * 0.1, s * 0.7);
      g.addColorStop(0, `rgba(180,140,255,${glow * 0.6})`);
      g.addColorStop(1, 'rgba(180,140,255,0)');
      c.fillStyle = g;
      c.fillRect(x - s * 0.7, y - s * 0.8, s * 1.4, s * 1.4);
      c.fillStyle = '#6a6070';
      c.fillRect(x - s * 0.22, y + s * 0.1, s * 0.44, s * 0.2);
      c.fillStyle = '#857a8c';
      c.fillRect(x - s * 0.16, y - s * 0.02, s * 0.32, s * 0.14);
      const icon = shrine ? SHRINES[shrine as keyof typeof SHRINES]?.icon ?? '❔' : '❔';
      c.font = `${s * 0.42}px sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(icon, x, y - s * 0.22 - bob);
      break;
    }
    case 'stairs': {
      c.fillStyle = '#0a0606';
      c.fillRect(x - s * 0.42, y - s * 0.42, s * 0.84, s * 0.84);
      for (let k = 0; k < 4; k++) {
        const v = 90 - k * 22;
        c.fillStyle = `rgb(${v},${v - 10},${v - 20})`;
        c.fillRect(x - s * 0.42 + k * s * 0.07, y - s * 0.42 + k * s * 0.21, s * 0.84 - k * s * 0.14, s * 0.17);
      }
      const glow = 0.35 + Math.sin(t * 3) * 0.2;
      c.strokeStyle = `rgba(255,226,122,${glow})`;
      c.lineWidth = s * 0.06;
      c.strokeRect(x - s * 0.44, y - s * 0.44, s * 0.88, s * 0.88);
      break;
    }
  }
}

export function drawBombSprite(c: C, x: number, y: number, s: number, _t: number, lit: boolean): void {
  circle(c, x, y + s * 0.04, s * 0.17, '#22222a');
  circle(c, x - s * 0.06, y - s * 0.02, s * 0.05, 'rgba(255,255,255,.35)');
  c.fillStyle = '#555';
  c.fillRect(x - s * 0.04, y - s * 0.17, s * 0.08, s * 0.06);
  c.strokeStyle = '#a07040';
  c.lineWidth = s * 0.03;
  c.beginPath();
  c.moveTo(x, y - s * 0.17);
  c.quadraticCurveTo(x + s * 0.08, y - s * 0.28, x + s * 0.14, y - s * 0.24);
  c.stroke();
  if (lit) {
    circle(c, x + s * 0.14, y - s * 0.24, s * (0.05 + Math.random() * 0.04), '#ffe060');
    circle(c, x + s * 0.14, y - s * 0.24, s * 0.025, '#fff');
  }
}

export function drawHeartShape(c: C, x: number, y: number, size: number, fill: string): void {
  c.beginPath();
  const s = size;
  c.moveTo(x, y + s * 0.35);
  c.bezierCurveTo(x - s * 0.6, y - s * 0.05, x - s * 0.3, y - s * 0.55, x, y - s * 0.2);
  c.bezierCurveTo(x + s * 0.3, y - s * 0.55, x + s * 0.6, y - s * 0.05, x, y + s * 0.35);
  c.fillStyle = fill;
  c.fill();
}

export function drawFlag(c: C, x: number, y: number, s: number, t: number, color: string): void {
  c.strokeStyle = '#2a2420';
  c.lineWidth = Math.max(1, s * 0.05);
  c.beginPath();
  c.moveTo(x - s * 0.1, y + s * 0.28);
  c.lineTo(x - s * 0.1, y - s * 0.3);
  c.stroke();
  const w = Math.sin(t * 5 + x * 0.1) * s * 0.03;
  c.beginPath();
  c.moveTo(x - s * 0.09, y - s * 0.3);
  c.quadraticCurveTo(x + s * 0.08, y - s * 0.26 + w, x + s * 0.24, y - s * 0.18 + w);
  c.quadraticCurveTo(x + s * 0.08, y - s * 0.1 - w, x - s * 0.09, y - s * 0.06);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  c.strokeStyle = 'rgba(0,0,0,.4)';
  c.lineWidth = Math.max(1, s * 0.025);
  c.stroke();
  ellipse(c, x - s * 0.1, y + s * 0.28, s * 0.12, s * 0.04, 'rgba(0,0,0,.35)');
}

export function drawMineMark(c: C, x: number, y: number, s: number, t: number): void {
  const pulse = 0.75 + Math.sin(t * 4) * 0.25;
  c.save();
  c.globalAlpha = pulse;
  circle(c, x, y, s * 0.18, '#1a1014');
  c.strokeStyle = '#1a1014';
  c.lineWidth = s * 0.05;
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI;
    c.beginPath();
    c.moveTo(x + Math.cos(a) * s * 0.27, y + Math.sin(a) * s * 0.27);
    c.lineTo(x - Math.cos(a) * s * 0.27, y - Math.sin(a) * s * 0.27);
    c.stroke();
  }
  circle(c, x - s * 0.06, y - s * 0.06, s * 0.05, '#ff6b8b');
  c.restore();
}
