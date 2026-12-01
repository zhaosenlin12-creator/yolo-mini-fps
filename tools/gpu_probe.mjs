// 查 Chrome 这次到底用了哪块显卡（集显还是独显）。
//
// 用法：node tools/gpu_probe.mjs [headed|headless]
//   node tools/gpu_probe.mjs headed
import puppeteer from 'puppeteer-core';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const mode = process.argv[2] || 'headed';
const extra = process.argv.slice(3);

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: mode === 'headless' ? 'new' : false,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', '--mute-audio', ...extra],
  defaultViewport: { width: 900, height: 600 },
});
const page = await browser.newPage();
await page.goto('about:blank');
const info = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: gl.getParameter(d.UNMASKED_RENDERER_WEBGL),
    vendor: gl.getParameter(d.UNMASKED_VENDOR_WEBGL),
    parallelCompile: !!gl.getExtension('KHR_parallel_shader_compile'),
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
  };
});
console.log(JSON.stringify({ mode, extra, ...info }, null, 2));
const proc = browser.process();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 4000))]);
proc?.kill('SIGKILL');
