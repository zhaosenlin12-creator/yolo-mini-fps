// 启动分段计时：每一段用 performance.measure 记一笔，名字就是段名。
// tools/perf_boot.mjs 和验收脚本都按这个名字读，改动启动流程时不用再插临时打印。
export const bootStats = { marks: {} };

const segAt = {};

export const seg = (name) => {
  const t = performance.now();
  if (segAt[name] === undefined) { segAt[name] = t; return; }
  const d = t - segAt[name];
  bootStats.marks[name] = (bootStats.marks[name] || 0) + d;
  performance.measure(`boot:${name}`, { start: segAt[name], end: t });
  segAt[name] = t;
};
