// 作战行动表：一局 = 一次行动。行动决定用哪张图的几何（layout）、什么时段、怎么加难度，
// 清完一轮（五个区域）后小队登机撤离，结算金币，解锁下一个行动。
// map 是给界面看的图名，layout 是 level.js 认识的关卡几何（dock 现有码头，maze 程序化生成的集装箱迷阵）。
export const MISSIONS = [
  {
    id: 'm01', code: '行动 01', name: '夜袭零号码头', map: '零号码头', layout: 'dock', tod: 'night',
    brief: '雨夜，码头只剩值班灯。从堆场推进到仓库、办公楼、楼顶，最后沿街道收拢，肃清后到卸货场上机撤离。',
    tag: '常规', reward: 120, sub: '夜间 · 常规 · 五个区域',
    mods: { guards: 0, regen: 1, ammo: 1, drone: 0 },
  },
  {
    id: 'm02', code: '行动 02', name: '暴雨强攻', map: '零号码头', layout: 'dock', tod: 'storm',
    brief: '白昼暴雨，能见度好但敌人补给到位：每个区域多一名守卫，脱战回血变慢，补给的弹药只有七成。',
    tag: '强袭', reward: 200, sub: '白昼暴雨 · 强袭 · 五个区域',
    mods: { guards: 1, regen: 0.6, ammo: 0.7, drone: 0 },
  },
  {
    id: 'm03', code: '行动 03', name: '迷阵搜剿', map: '集装箱迷阵', layout: 'maze', tod: 'afternoon',
    brief: '转运区的集装箱被重新码成迷宫。没有楼顶也没有办公室，只有一条条箱子之间的窄道，无人机在上空盘旋。',
    tag: '高风险', reward: 320, sub: '下午 · 单区三波 · 无人机',
    mods: { guards: 2, regen: 0.45, ammo: 0.6, drone: 1 },
  },
];

export const MISSION_ORDER = MISSIONS.map((m) => m.id);

export const missionById = (id) => MISSIONS.find((m) => m.id === id) || MISSIONS[0];

// 第 n 个行动的解锁条件：前一个行动通关
export function unlockOf(id) {
  const i = MISSION_ORDER.indexOf(id);
  return i > 0 ? MISSION_ORDER[i - 1] : null;
}
