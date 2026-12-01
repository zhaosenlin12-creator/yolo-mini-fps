// 玩家档案：金币、解锁的行动、买过的枪、各枪的升级等级、每个行动的最好成绩。存在本机 localStorage。
// 和 game/settings.js 分开存：设置是手感，档案是进度，清其中的一份不影响另一份。
import { WEAPONS, UPGRADES, UPGRADE_KEYS, MAX_LEVEL, upgradePrice } from '../weapons/arsenal.js';
import { MISSION_ORDER, unlockOf } from './missions.js';
import { CHARACTERS, DEFAULT_CHAR } from './characters.js';

const KEY = 'dockzero.profile.v1';
const num = (v, def = 0) => (Number.isFinite(Number(v)) ? Number(v) : def);

export class Profile {
  constructor() {
    this.coins = 0;
    this.unlocked = new Set([MISSION_ORDER[0]]);
    this.owned = new Set(['kr7']);
    this.upg = {};
    this.best = {}; // missionId -> { clears, time, kills, coins }
    this.loadout = 'kr7';
    this.chars = new Set([DEFAULT_CHAR]); // 买过的角色外观
    this.char = DEFAULT_CHAR;             // 装备的那套（登机时小队穿的就是它）
    this.listeners = [];
    this.load();
  }

  load() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { /* 存坏了：从头开始 */ }
    if (!raw || typeof raw !== 'object') return;
    this.coins = Math.max(0, Math.round(num(raw.coins)));
    if (Array.isArray(raw.unlocked)) for (const id of raw.unlocked) if (MISSION_ORDER.includes(id)) this.unlocked.add(id);
    if (Array.isArray(raw.owned)) for (const id of raw.owned) if (WEAPONS[id]) this.owned.add(id);
    if (raw.upg && typeof raw.upg === 'object') {
      for (const [id, lines] of Object.entries(raw.upg)) {
        if (!WEAPONS[id] || !lines || typeof lines !== 'object') continue;
        const clean = {};
        for (const key of UPGRADE_KEYS) clean[key] = Math.min(MAX_LEVEL, Math.max(0, Math.round(num(lines[key]))));
        this.upg[id] = clean;
      }
    }
    if (raw.best && typeof raw.best === 'object') this.best = raw.best;
    if (WEAPONS[raw.loadout] && this.owned.has(raw.loadout)) this.loadout = raw.loadout;
    // 角色外观：旧档里没有这两项就保持初始角色
    if (Array.isArray(raw.chars)) for (const id of raw.chars) if (CHARACTERS[id]) this.chars.add(id);
    if (CHARACTERS[raw.char] && this.chars.has(raw.char)) this.char = raw.char;
    // 通关过前一个行动却没解锁后一个（旧档或手改）：补上
    for (const id of MISSION_ORDER) {
      const prev = unlockOf(id);
      if (prev && this.best[prev]?.clears > 0) this.unlocked.add(id);
    }
  }

  save() {
    const out = {
      coins: this.coins,
      unlocked: [...this.unlocked],
      owned: [...this.owned],
      upg: this.upg,
      best: this.best,
      loadout: this.loadout,
      chars: [...this.chars],
      char: this.char,
    };
    try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* 隐私模式：只在本次运行有效 */ }
  }

  onChange(cb) { this.listeners.push(cb); }
  emit() { for (const cb of this.listeners) cb(this); }

  levelsOf(id) {
    return this.upg[id] || { barrel: 0, mag: 0, grip: 0, ammo: 0 };
  }

  owned_(id) { return this.owned.has(id); }
  isUnlocked(id) { return this.unlocked.has(id); }

  addCoins(n) {
    if (!(n > 0)) return;
    this.coins += Math.round(n);
    this.save();
    this.emit();
  }

  // 误伤平民这类扣钱：不会扣成负数
  takeCoins(n) {
    const v = Math.round(Math.abs(n) || 0);
    if (!v) return 0;
    const taken = Math.min(this.coins, v);
    this.coins -= taken;
    this.save();
    this.emit();
    return taken;
  }

  // 买枪：已经买过、钱不够、id 不存在都返回 false
  buyWeapon(id) {
    const w = WEAPONS[id];
    if (!w || this.owned.has(id) || this.coins < w.price) return false;
    this.coins -= w.price;
    this.owned.add(id);
    this.loadout = id;
    this.save();
    this.emit();
    return true;
  }

  // 升一级；满级或钱不够返回 false
  upgrade(id, key) {
    if (!this.owned.has(id)) return false;
    const lv = this.levelsOf(id)[key] || 0;
    const price = upgradePrice(key, lv);
    if (price == null || this.coins < price) return false;
    this.coins -= price;
    this.upg[id] = { ...this.levelsOf(id), [key]: lv + 1 };
    this.save();
    this.emit();
    return true;
  }

  equip(id) {
    if (!this.owned.has(id)) return false;
    this.loadout = id;
    this.save();
    this.emit();
    return true;
  }

  // ---- 角色外观：和枪一样一套金币经济
  ownedChar(id) { return this.chars.has(id); }

  buyChar(id) {
    const c = CHARACTERS[id];
    if (!c || this.chars.has(id) || this.coins < c.price) return false;
    this.coins -= c.price;
    this.chars.add(id);
    this.char = id;
    this.save();
    this.emit();
    return true;
  }

  equipChar(id) {
    if (!this.chars.has(id)) return false;
    this.char = id;
    this.save();
    this.emit();
    return true;
  }

  // 登机时小队穿什么：第一件是装备的那套，第二件挑一件已拥有里最贵的（没有就同款），一眼能看出换过装
  squadLooks() {
    const list = [...this.chars].filter((id) => CHARACTERS[id]).sort((a, b) => CHARACTERS[b].price - CHARACTERS[a].price);
    const first = CHARACTERS[this.char] || CHARACTERS[DEFAULT_CHAR];
    const secondId = list.find((id) => id !== this.char) || this.char;
    return [first, CHARACTERS[secondId]];
  }

  // 一次行动通关：解锁下一个，记最好成绩，发金币。返回 { coins, unlocked }
  completeMission(id, { time = 0, kills = 0, coins = 0 } = {}) {
    const before = this.best[id];
    const rec = {
      clears: (before?.clears || 0) + 1,
      time: before?.time ? Math.min(before.time, time) : time,
      kills: Math.max(before?.kills || 0, kills),
      coins: (before?.coins || 0) + coins,
    };
    this.best[id] = rec;
    const next = MISSION_ORDER[MISSION_ORDER.indexOf(id) + 1];
    let unlocked = null;
    if (next && !this.unlocked.has(next)) { this.unlocked.add(next); unlocked = next; }
    this.coins += Math.round(coins);
    this.save();
    this.emit();
    return { coins: Math.round(coins), unlocked };
  }
}

// 金币结算：击倒、爆头、肃清区域、通关奖励。合作的每个人都有份（服务端只发自己在场的那份）
export function missionCoins({ kills = 0, headshots = 0, zones = 0, reward = 0 }) {
  return kills * 8 + headshots * 3 + zones * 25 + reward;
}

export { UPGRADES };
