// 显卡信息：启动时看一眼这局跑在什么卡上。
//
// 双显卡笔记本上 Chrome 默认挑集显（Intel 核显），这局就全靠集显跑：
// 实测同一台机器，GTX 1060 上启动 62 秒，Intel UHD 630 上要 133 秒。
// 集显上程序化贴图和着色器编译都慢一大截，游戏里提醒一句比让人干等着强。
const LOW_POWER = /intel|uhd|iris|apple|adreno|mali|powervr/i;

// 走的是哪套图形后端。Windows 上 Chrome 默认用 Direct3D11，
// 那条路的驱动内部把着色器一个一个串行编译：77 个程序实测 29.7 秒；
// 换 ANGLE Vulkan（同一张卡、同一份着色器）驱动真并行，1.5 秒编完，整局启动 7.7 秒。
// 画面逐像素一致（shots/play-d3d11.png 与 shots/play-vulkan.png 对比过），
// 所以这是纯性能开关，不是画质取舍。
function backendOf(name) {
  if (/vulkan/i.test(name)) return 'vulkan';
  if (/direct3d11|d3d11/i.test(name)) return 'd3d11';
  if (/direct3d9|d3d9/i.test(name)) return 'd3d9';
  if (/opengl/i.test(name)) return 'opengl';
  if (/metal/i.test(name)) return 'metal';
  return 'unknown';
}

export function gpuInfo(renderer) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) name = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
  } catch (e) {
    // 取不到就算了，不影响游戏
  }
  const api = backendOf(name);
  return { name, api, weak: LOW_POWER.test(name), serialCompile: api === 'd3d11' };
}
