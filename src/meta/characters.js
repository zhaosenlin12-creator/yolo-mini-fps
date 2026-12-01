// 可购买的角色外观：只换配色和配件，不动模型本身（net/avatar.js 的盒子人形）。
// 和军械库用同一套金币：买过就永久拥有，装备的那套决定登机撤离时来接你的两个小队成员穿什么。
// 字段：name 中文名，role 一句话定位，price 金币价（0 = 初始自带），swatch 角色页上显示的三块色卡，
// look 交给 Avatar.setLook（body 作战服、vest 背心、helmet 头盔、visor 面罩、pack 背包、pants 裤、boots 靴、skin 皮肤、plate 名牌色），
// model 有值时角色页用真实 GLB 预览（public/models/characters/），modelName 是它在模型库里的中文名，没有就继续用色卡拼的方块示意。
// 注意：model 只影响角色页展示，游戏内的联机替身与登机小队仍然是 Avatar 方块人。
const LOOK = (body, vest, helmet, visor, pack, pants, boots, skin) => ({
  body, vest, helmet, visor, pack, pants, boots, skin,
});

export const CHARACTERS = {
  ranger: {
    id: 'ranger', name: '游骑兵', role: '标准作战服 · 蓝灰', price: 0,
    swatch: ['#2e6ba8', '#2b2f36', '#33383f'],
    look: LOOK(0x2e6ba8, 0x2b2f36, 0x33383f, 0x121417, 0x2a2e33, 0x24272c, 0x24262a, 0x9a7355),
    plate: '#cfe3ff',
    model: 'g3d-soldier.glb', modelName: '现代步兵',
  },
  nightfall: {
    id: 'nightfall', name: '夜巡', role: '全黑套装 · 暗红面罩', price: 350,
    swatch: ['#22262b', '#16191d', '#7d2a2a'],
    look: LOOK(0x24282e, 0x15181c, 0x1b1f24, 0x8d2b1f, 0x1a1d21, 0x1a1d21, 0x101215, 0x8a6647),
    plate: '#ffb3a8',
    model: 'g3d-police-officer.glb', modelName: '警察',
  },
  dune: {
    id: 'dune', name: '沙暴', role: '沙漠涂装 · 沙褐', price: 550,
    swatch: ['#b09263', '#8a7550', '#5b4a32'],
    look: LOOK(0xb09263, 0x7d6a4a, 0x9c855c, 0x2a2118, 0x6f5f42, 0x8a7550, 0x4a3d2a, 0xa87b52),
    plate: '#f0d9a8',
  },
  medic: {
    id: 'medic', name: '白鸦', role: '战地医疗 · 白绿', price: 750,
    swatch: ['#d8dcd6', '#3f7f57', '#2b2f36'],
    look: LOOK(0xd8dcd6, 0x3f7f57, 0xd2d6cf, 0x1b201c, 0xb9c0b7, 0x3f4a41, 0x22262a, 0xb08462),
    plate: '#b6f0c8',
    model: 'g3d-android.glb', modelName: '仿生人',
  },
  engineer: {
    id: 'engineer', name: '铁工', role: '工程兵 · 工地黄', price: 900,
    swatch: ['#c9a227', '#b24a18', '#2b2f36'],
    look: LOOK(0xc9a227, 0x3a3d33, 0xd4b02f, 0x241a08, 0x6b5326, 0x4a4530, 0x2c2618, 0x9a7355),
    plate: '#ffe08a',
  },
  arctic: {
    id: 'arctic', name: '极地', role: '雪地伪装 · 灰白', price: 1100,
    swatch: ['#c3ccd2', '#8d99a3', '#3a4249'],
    look: LOOK(0xc3ccd2, 0x8d99a3, 0xb3bdc5, 0x2c333a, 0x7e8a94, 0x6a747c, 0x32383d, 0xb08a68),
    plate: '#e8fbff',
  },
  jungle: {
    id: 'jungle', name: '雨林', role: '丛林作战 · 深绿', price: 1400,
    swatch: ['#3c5236', '#2a3a26', '#6b5a35'],
    look: LOOK(0x3c5236, 0x25301f, 0x33452c, 0x101408, 0x44573a, 0x2a3524, 0x1b2116, 0x8a6647),
    plate: '#c8e8a8',
  },
  crimson: {
    id: 'crimson', name: '赤蝎', role: '突击队 · 暗红黑', price: 1700,
    swatch: ['#8d2b1f', '#1c1e21', '#c8a06a'],
    look: LOOK(0x8d2b1f, 0x1c1e21, 0x6d221a, 0x0f0806, 0x3a1a15, 0x25211d, 0x141110, 0x9a7355),
    plate: '#ff9d8a',
    model: 'g3d-cyborg.glb', modelName: '半机械信使',
  },
  gilded: {
    id: 'gilded', name: '金隼', role: '指挥官 · 黑金', price: 2200,
    swatch: ['#1c1f23', '#c9a227', '#e8e2cf'],
    look: LOOK(0x1c1f23, 0xc9a227, 0x2a2d31, 0xc9a227, 0x15181b, 0x24262a, 0x101214, 0xb08462),
    plate: '#ffd873',
  },
  spectre: {
    id: 'spectre', name: '幽灵', role: '特种小队 · 全盔灰', price: 2600,
    swatch: ['#9aa3a8', '#4a5057', '#d8dfe2'],
    look: LOOK(0x9aa3a8, 0x4a5057, 0x7d868c, 0xd8dfe2, 0x5a6268, 0x6a7278, 0x3a3f44, 0x9a7355),
    plate: '#ffffff',
    model: 'g3d-sci-fi-soldier.glb', modelName: '科幻士兵',
  },
};

export const CHAR_ORDER = Object.keys(CHARACTERS);
export const DEFAULT_CHAR = 'ranger';

export function charById(id) { return CHARACTERS[id] || CHARACTERS[DEFAULT_CHAR]; }
