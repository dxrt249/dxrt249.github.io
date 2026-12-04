// 临时校验：在 Node 里用真实 three r147 + RGBELoader 解析内联 HDR 数据，
// 确认「转写的 RGBELoader」与「生成的 .hdr 字节」都正确，再进浏览器排查。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = 'D:/dsh-work/coal-plant-3d';

// three.min.js 是 UMD，在 Node 下 require 会走 module.exports。
const THREE = require(path.join(root, 'vendor/three/three.min.js'));
global.THREE = THREE;

vm.runInThisContext(
  fs.readFileSync(path.join(root, 'vendor/three/RGBELoader.js'), 'utf8'),
  { filename: 'RGBELoader.js' }
);

const sandbox = { window: {} };
vm.runInNewContext(
  fs.readFileSync(path.join(root, 'assets/hdr/env-plant-sky.js'), 'utf8'),
  sandbox
);
const env = sandbox.window.PLANT_HDR_ENV;
if (!env) throw new Error('PLANT_HDR_ENV 未挂载');

const buffer = Buffer.from(env.base64, 'base64');
const loader = new THREE.RGBELoader();
const parsed = loader.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));

console.log('typeof RGBELoader :', typeof THREE.RGBELoader);
console.log('parsed size       :', parsed && parsed.width, 'x', parsed && parsed.height);
console.log('data length       :', parsed.data.length, '(expect', parsed.width * parsed.height * 4, ')');
console.log('type is HalfFloat :', parsed.type === THREE.HalfFloatType);
console.log('header            :', JSON.stringify(parsed.header));
console.log('gamma/exposure    :', parsed.gamma, parsed.exposure);

// 用 half-float -> float 还原几个采样点，检查亮度分布是否符合预期。
function halfToFloat(h) {
  const s = (h & 0x8000) >> 15;
  const e = (h & 0x7c00) >> 10;
  const f = h & 0x03ff;
  if (e === 0) return (s ? -1 : 1) * Math.pow(2, -14) * (f / 1024);
  if (e === 0x1f) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * Math.pow(2, e - 15) * (1 + f / 1024);
}
const W = parsed.width;
const H = parsed.height;
const sample = (x, y) => {
  const i = (y * W + x) * 4;
  return [0, 1, 2].map((c) => halfToFloat(parsed.data[i + c]));
};
console.log('zenith  (center top)  :', sample(W >> 1, 2).map((v) => v.toFixed(3)));
console.log('horizon (center upper):', sample(W >> 1, (H >> 1) - 2).map((v) => v.toFixed(3)));
console.log('ground  (center lower) :', sample(W >> 1, H - 40).map((v) => v.toFixed(3)));
console.log('sun px (row 51, col 325):', sample(325, 51).map((v) => v.toFixed(2)));
let peak = 0;
for (let i = 0; i < parsed.data.length; i += 4) {
  peak = Math.max(peak, halfToFloat(parsed.data[i]));
}
console.log('peak R channel        :', peak.toFixed(2), '(HDR 需远大于 1)');
