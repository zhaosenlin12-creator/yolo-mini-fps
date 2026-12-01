// 军械库：主武器的数据表和升级换算。武器本体还是 KR-7 那一套骨架和动作，只有数值和名字不同
// （rifle.js 的 stats 参数）。升级只动四个数：伤害、弹匣、后坐力、备弹，免得和换弹动作表对不上。

// 一把枪的基准数：rpm 射速（发/分），mag 弹匣，reserve 备弹，damage 打靶子和无人机的单发伤害，
// soldier 打武装人员的单发伤害（躯干 100 血：36 是三发倒），recoil 后坐力倍率，spread 散布倍率
export const WEAPONS = {
  kr7: {
    id: 'kr7', name: 'KR-7', kind: '突击步枪', price: 0, slot: 1, auto: true,
    rpm: 720, mag: 30, reserve: 150, damage: 26, soldier: 36, range: 320, recoil: 1, spread: 1,
    desc: '标准配发的 5.56 卡宾枪。射速和后坐力平衡，全自动与单发可切。',
  },
  sr9: {
    id: 'sr9', name: 'SR-9', kind: '冲锋枪', price: 600, slot: 1, auto: true,
    rpm: 940, mag: 25, reserve: 175, damage: 19, soldier: 26, range: 180, recoil: 0.72, spread: 1.35,
    desc: '射速极高的近战利器，单发伤害低，二十米外明显吃力。',
  },
  dm5: {
    id: 'dm5', name: 'DM-5', kind: '战斗步枪', price: 900, slot: 1, auto: false,
    rpm: 420, mag: 20, reserve: 120, damage: 44, soldier: 52, range: 380, recoil: 1.45, spread: 0.8,
    desc: '单发大威力，两发躯干放倒一人。后坐力大，适合中远距离点射。',
  },
  mg3: {
    id: 'mg3', name: 'MG-3', kind: '轻机枪', price: 1400, slot: 1, auto: true,
    rpm: 620, mag: 75, reserve: 225, damage: 30, soldier: 33, range: 300, recoil: 1.2, spread: 1.2,
    desc: '七十五发弹链，火力压制。换弹慢、移速略降，适合守点。',
  },
};

// 升级线：每级的效果和价格。价格按级取，缺的沿用上一级
export const UPGRADES = {
  barrel: { label: '枪管', hint: '单发伤害', levels: [0.08, 0.16, 0.24], price: 300, unit: '伤害' },
  mag: { label: '弹匣', hint: '弹匣容量', levels: [0.2, 0.4, 0.6], price: 260, unit: '容量' },
  grip: { label: '握把', hint: '后坐力', levels: [-0.12, -0.22, -0.3], price: 240, unit: '后坐' },
  ammo: { label: '弹药', hint: '备弹量', levels: [0.25, 0.5, 0.8], price: 200, unit: '备弹' },
};
export const UPGRADE_KEYS = Object.keys(UPGRADES);
export const MAX_LEVEL = 3;

// 第 key 项从 lv 升到 lv+1 要多少金币；满级返回 null
export function upgradePrice(key, lv) {
  const u = UPGRADES[key];
  if (!u || lv >= MAX_LEVEL) return null;
  return Math.round(u.price * (1 + lv * 0.8));
}

// 升级到 lv 级时的倍率（1 + 各级效果之和）
function factor(key, lv) {
  const u = UPGRADES[key];
  if (!u) return 1;
  let sum = 0;
  for (let i = 0; i < Math.min(lv, MAX_LEVEL); i++) sum += u.levels[i];
  return 1 + sum;
}

// 把武器数据和升级等级合成 rifle.js 要的 stats。upg 是 { barrel, mag, grip, ammo }
export function weaponStats(id, upg = {}) {
  const w = WEAPONS[id] || WEAPONS.kr7;
  const dmg = factor('barrel', upg.barrel || 0);
  return {
    name: w.name,
    kind: w.kind,
    rpm: w.rpm,
    mag: Math.round(w.mag * factor('mag', upg.mag || 0)),
    reserve: Math.round(w.reserve * factor('ammo', upg.ammo || 0)),
    damage: w.damage * dmg,
    damageSoldier: w.soldier * dmg,
    range: w.range,
    recoil: w.recoil * factor('grip', upg.grip || 0),
    spread: w.spread,
    auto: w.auto,
  };
}
