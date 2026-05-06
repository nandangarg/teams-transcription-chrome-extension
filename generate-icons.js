// Run with: node generate-icons.js
// Generates icons/icon16.png, icon48.png, icon128.png using Canvas API
const { createCanvas } = require('canvas');
const fs = require('fs');

function drawIcon(size) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');

  // Background
  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, '#6264a7');
  bg.addColorStop(1, '#464775');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, size * 0.18);
  ctx.fill();

  // Mic icon (simple)
  ctx.fillStyle = '#fff';
  const cx = size / 2;
  const cy = size * 0.42;
  const mw = size * 0.18;
  const mh = size * 0.34;
  const r = mw / 2;

  // Mic body
  ctx.beginPath();
  ctx.roundRect(cx - mw / 2, cy - mh / 2, mw, mh, r);
  ctx.fill();

  // Mic stand arc
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = size * 0.065;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy + mh * 0.08, mw * 1.1, Math.PI, 0, false);
  ctx.stroke();

  // Stand post
  ctx.beginPath();
  ctx.moveTo(cx, cy + mh * 0.08 + mw * 1.1);
  ctx.lineTo(cx, cy + mh * 0.58);
  ctx.stroke();

  // Base
  ctx.beginPath();
  ctx.moveTo(cx - mw * 0.8, cy + mh * 0.58);
  ctx.lineTo(cx + mw * 0.8, cy + mh * 0.58);
  ctx.stroke();

  return canvas.toBuffer('image/png');
}

try {
  for (const size of [16, 48, 128]) {
    fs.writeFileSync(`icons/icon${size}.png`, drawIcon(size));
    console.log(`Generated icons/icon${size}.png`);
  }
} catch (e) {
  console.error('canvas module not available — skipping icon generation');
  console.error('Install with: npm install canvas  (requires libcairo)');
  console.error('Alternatively, add your own PNG files to the icons/ directory.');
}
