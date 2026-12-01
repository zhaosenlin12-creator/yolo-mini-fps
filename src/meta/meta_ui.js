// 行动地图 / 军械库 / 联机大厅。盖在游戏画面之上的一层 DOM，指针没锁定时点击有效。
// 只负责显示和发指令：真正开始行动、买卖装备、开房间都由外面的 game / profile / net 去做。
import { MISSIONS, missionById, unlockOf, MISSION_ORDER } from './missions.js';
import { WEAPONS, UPGRADES, UPGRADE_KEYS, MAX_LEVEL, upgradePrice, weaponStats } from '../weapons/arsenal.js';
import { CHARACTERS, CHAR_ORDER } from './characters.js';
import { CharPreview, buildThumbs } from './char_preview.js';

const $ = (sel, root = document) => root.querySelector(sel);
const list = (arr) => arr.map((x) => `<div class="net-row">${x}</div>`).join('');
const fmt = (n) => new Intl.NumberFormat('zh-CN').format(Math.round(n));
const pct = (x) => `${Math.round(x * 100)}%`;
// 从 ANGLE 的 renderer 字符串里挑出显卡型号。
// D3D11："ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 ...)" → 取逗号后到接口名之前
// Vulkan："Vulkan 1.4.312 (NVIDIA NVIDIA GeForce GTX 1060 (0x00001C20)), NVIDIA" → 按型号关键词找
function gpuLabel(raw = '') {
  const s = String(raw || '');
  const m = /ANGLE \([^,]+,\s*(.+?)\s+(?:Direct3D11|Direct3D9|OpenGL|Metal)\b/i.exec(s);
  if (m) return m[1].replace(/\s*\(0x[0-9A-F]+\)/i, '').trim();
  const v = /(?:(?:NVIDIA\s+)+GeForce|AMD\s+Radeon|Intel\(R\)|Apple\s+M\d)[^,()]*/i.exec(s);
  if (v) return v[0].replace(/^(?:NVIDIA\s+)+/, 'NVIDIA ').replace(/\s+/g, ' ').trim();
  return s.slice(0, 40).trim() || '未知显卡';
}

export class MetaUI {
  constructor({ profile, settings = null, gpu = null, net = null, onStart, onSettings, mission = null }) {
    this.profile = profile;
    this.settings = settings;
    // 这局跑在哪张卡上：核显要把话说明白（1080p 实测 5 帧，换独显约 45 帧）
    this.gpu = gpu;
    this.net = net;
    this.onStart = onStart;
    this.onSettings = onSettings;
    this.screen = 'missions';
    // 地址里指定的行动优先（战区地图页选完行动带着 ?mission= 进来）；
    // 否则选第一个开着又还没通关的 —— 和门户页的推荐规则一样
    this.selected = mission
      || MISSION_ORDER.find((id) => profile.isUnlocked(id) && !profile.best[id])
      || [...MISSION_ORDER].reverse().find((id) => profile.isUnlocked(id))
      || MISSION_ORDER[0];
    this.netMode = 'coop';
    this.roomCode = '';
    this.name = '指挥官';
    this.build();
  }

  build() {
    const el = document.createElement('div');
    el.className = 'meta';
    el.innerHTML = `
      <div class="meta-top">
        <div class="meta-brand"><b>零号码头</b><span>DOCK ZERO · 作战行动</span></div>
        <a class="meta-other" href="${import.meta.env.BASE_URL}ops/index.html" title="回到战区地图，换一个玩法">‹ 战区地图</a>
        <div class="meta-tabs">
          <button class="meta-tab" data-tab="missions" type="button">行动地图</button>
          <button class="meta-tab" data-tab="arsenal" type="button">军械库</button>
          <button class="meta-tab" data-tab="chars" type="button">角色</button>
          <button class="meta-tab" data-tab="net" type="button">联机</button>
          <button class="meta-tab" data-tab="settings" type="button">设置</button>
        </div>
        <div class="meta-gpu" data-ref="gpu" title="这一局实际用的显卡和图形接口"></div>
        <div class="meta-coins"><i></i><span data-ref="coins">0</span></div>
        <button class="meta-close" data-ref="close" type="button">进入行动</button>
      </div>
      <div class="meta-body" data-ref="body"></div>
      <div class="meta-toast" data-ref="toast"></div>`;
    this.el = el;
    this.body = $('[data-ref=body]', el);
    this.toastEl = $('[data-ref=toast]', el);
    document.body.append(el);

    el.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        if (tab.dataset.tab === 'settings') return this.onSettings?.();
        return this.show(tab.dataset.tab);
      }
      const close = e.target.closest('[data-ref=close]');
      if (close) return this.onStart?.(this.selected);
      const act = e.target.closest('[data-act]');
      if (!act) return;
      this.act(act.dataset.act, act.dataset);
    });
    el.addEventListener('input', (e) => {
      const f = e.target.closest('[data-field]');
      if (!f) return;
      if (f.dataset.field === 'code') this.roomCode = f.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (f.dataset.field === 'name') this.name = f.value.slice(0, 12);
    });
    this.render();
  }

  show(screen) {
    if (screen) this.screen = screen;
    if (screen === 'chars') this.charPick = this.profile.char;
    this.render();
  }

  open() {
    if (!this.visible) {
      this.visible = true;
      this.el.setAttribute('data-on', '');
      this.render();
    }
  }

  hide() {
    this.visible = false;
    this.el.removeAttribute('data-on');
    this.preview?.stop();   // 界面收起后别再渲小窗
  }

  toast(text, ms = 1800) {
    this.toastEl.textContent = text;
    this.toastEl.setAttribute('data-on', '');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.removeAttribute('data-on'), ms);
  }

  // 金币变化后刷新数字和当前页
  refresh() {
    if (!this.visible) return;
    this.render();
  }

  render() {
    const p = this.profile;
    $('[data-ref=coins]', this.el).textContent = fmt(p.coins);
    this.renderGpu();
    for (const t of this.el.querySelectorAll('.meta-tab')) t.toggleAttribute('data-cur', t.dataset.tab === this.screen);
    if (this.screen === 'arsenal') this.body.innerHTML = this.arsenal();
    else if (this.screen === 'chars') this.body.innerHTML = this.chars();
    else if (this.screen === 'net') this.body.innerHTML = this.lobby();
    else this.body.innerHTML = this.missions();
    if (this.net?.state?.code) this.roomCode = this.net.state.code;
    this.syncChar3D();
  }

  // 顶栏的显卡徽标：核显标黄，鼠标停上去给完整型号和图形接口
  renderGpu() {
    const el = $('[data-ref=gpu]', this.el);
    const g = this.gpu;
    if (!g) { el.hidden = true; return; }
    el.hidden = false;
    const kind = g.weak ? '核显' : '独显';
    el.textContent = `${kind} · ${String(g.api || 'gl').toUpperCase()}`;
    el.toggleAttribute('data-weak', !!g.weak);
    el.title = `${g.name || '未知显卡'}${g.weak
      ? '\n这局跑在核显上。关掉本页，双击仓库根的 start-game.cmd 用独显打开。'
      : ''}`;
  }

  missions() {
    const p = this.profile;
    const cards = MISSIONS.map((m) => {
      const locked = !p.isUnlocked(m.id);
      const best = p.best[m.id];
      const sel = m.id === this.selected;
      const prev = unlockOf(m.id);
      const num = (m.code.match(/\d+/) || [''])[0];
      return `
        <button class="px-card" type="button" data-act="select" data-id="${m.id}"${locked ? ' data-locked' : ''}${sel ? ' data-sel' : ''}>
          <span class="thumb">${num}</span>
          <span class="code">${m.code} · ${m.map}</span>
          <span class="name">${m.name}</span>
          <span class="where">${m.sub || (m.layout === 'maze' ? '集装箱迷阵' : '零号码头')}</span>
          <span class="brief">${m.brief}</span>
          <span class="foot">
            <span class="px-tag"${m.tag === '高风险' ? ' data-hi' : ''}>${m.tag || '常规'}</span>
            <span>奖励 ${m.reward} 金币</span>
            <span class="push"${best ? ' data-ok' : ''}>${best ? `已通关 ${best.clears} 次` : '未通关'}</span>
          </span>
          ${locked ? `<span class="lock">通关「${prev ? missionById(prev).name : ''}」解锁</span>` : ''}
        </button>`;
    }).join('');
    const m = missionById(this.selected);
    const locked = !p.isUnlocked(m.id);
    const squad = this.net?.state?.room ? `<span class="meta-hint">房间 <b>${this.net.state.code}</b> · ${this.net.state.players.length} 人在线</span>` : '';
    const quality = this.settings?.get?.('quality') || 'high';
    const Q = [['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '超高']];
    return `
      <div class="meta-h">
        <b>行动地图</b><span>选择行动 · 通关解锁下一个 · 撤离后结算金币</span>
      </div>
      ${this.gpu?.weak ? `<div class="meta-warn">
        <b>这局跑在核显上</b>（${gpuLabel(this.gpu.name)}）· 1920×1080 实测约 5 帧。
        关掉本页，双击仓库根的 <code>start-game.cmd</code> 用独显打开：同一场景约 45 帧，画质不变。
      </div>` : ''}
      <div class="meta-grid">${cards}</div>
      <div class="meta-actions">
        <button class="meta-btn px-btn" data-primary type="button" data-act="start"${locked ? ' disabled' : ''}>开始行动</button>
        <button class="meta-btn px-btn" type="button" data-act="arsenal">军械库 · ${WEAPONS[p.loadout]?.name || 'KR-7'}</button>
        <button class="meta-btn px-btn" type="button" data-act="chars">角色 · ${CHARACTERS[p.char]?.name || '游骑兵'}</button>
        <span class="meta-quality">
          <span>画质</span>
          ${Q.map(([id, label]) => `<button class="meta-qbtn px-btn" type="button" data-act="quality" data-q="${id}"${id === quality ? ' data-cur' : ''}>${label}</button>`).join('')}
        </span>
        <span class="meta-hint">目标：肃清全部区域后到登机坪撤离 · 当前装备 <b>${WEAPONS[p.loadout]?.name || 'KR-7'}</b></span>
        ${squad}
      </div>
      ${this.otherPlays()}`;
  }

  // 其他玩法：和战区地图页（门户）用同一套 .px-nav / .px-link。
  // 门户页是入口，这里是出口 —— 两边指的都是同一批玩法
  otherPlays() {
    const base = import.meta.env.BASE_URL;
    return `
      <div class="px-nav">
        <span>其他玩法</span>
        <a class="px-link" href="${base}ops/index.html">‹ 战区地图</a>
        <a class="px-link" href="${base}ops/hound.html">港口猎犬 <b>SALT LINE</b></a>
        <a class="px-link" href="${base}ops/chars.html">作战人员库 <b>PERSONNEL</b></a>
      </div>`;
  }

  arsenal() {
    const p = this.profile;
    const items = Object.values(WEAPONS).map((w) => {
      const owned = p.owned_(w.id);
      const sel = w.id === this.pick;
      return `
        <button class="ars-item" type="button" data-act="pick" data-id="${w.id}"${sel ? ' data-sel' : ''}${owned ? ' data-owned' : ' data-locked'}>
          <div><b>${w.name}</b><small>${w.kind}</small></div>
          <span class="ars-price">${owned ? (p.loadout === w.id ? '已装备' : '已拥有') : `${fmt(w.price)} 金币`}</span>
        </button>`;
    }).join('');
    const id = this.pick || p.loadout;
    const w = WEAPONS[id];
    const lv = p.levelsOf(id);
    const st = weaponStats(id, lv);
    const owned = p.owned_(id);
    const rows = UPGRADE_KEYS.map((key) => {
      const u = UPGRADES[key], level = lv[key] || 0, price = upgradePrice(key, level);
      const pips = Array.from({ length: MAX_LEVEL }, (_, i) => `<i${i < level ? ' data-on' : ''}></i>`).join('');
      const eff = level ? pct(1 + u.levels.slice(0, level).reduce((a, b) => a + b, 0)) : '—';
      return `
        <div class="ars-upg-row">
          <b>${u.label}</b>
          <div class="ars-pips">${pips}</div>
          <span class="ars-upg-val">${u.hint} ${eff}</span>
          <button class="meta-btn px-btn"" type="button" data-act="upg" data-id="${id}" data-key="${key}"${!owned || price == null ? ' disabled' : ''}>
            ${price == null ? '满级' : `${fmt(price)} 金币`}
          </button>
        </div>`;
    }).join('');
    return `
      <div class="meta-h"><b>军械库</b><span>任务金币购买与升级 · 数据即时生效</span></div>
      <div class="ars-layout">
        <div class="ars-list">${items}</div>
        <div class="ars-panel">
          <div class="ars-title"><b>${w.name}</b><span>${w.kind}${p.loadout === id ? ' · 已装备' : ''}</span></div>
          <p class="ars-desc">${w.desc}</p>
          <dl class="ars-stats">
            <div class="ars-stat"><dt>单发伤害</dt><dd>${st.damageSoldier.toFixed(0)}</dd></div>
            <div class="ars-stat"><dt>射速</dt><dd>${st.rpm} <small>RPM</small></dd></div>
            <div class="ars-stat"><dt>弹匣 / 备弹</dt><dd>${st.mag} <small>/ ${st.reserve}</small></dd></div>
            <div class="ars-stat"><dt>后坐力</dt><dd>${st.recoil.toFixed(2)}</dd></div>
          </dl>
          <div class="ars-upg">${rows}</div>
          <div class="meta-actions">
            ${owned
              ? `<button class="meta-btn px-btn"" data-primary type="button" data-act="equip" data-id="${id}"${p.loadout === id ? ' disabled' : ''}>${p.loadout === id ? '已装备' : '装备这把枪'}</button>`
              : `<button class="meta-btn px-btn"" data-primary type="button" data-act="buy" data-id="${id}"${p.coins < w.price ? ' disabled' : ''}>购买 · ${fmt(w.price)} 金币</button>`}
            <span class="meta-hint">金币：<b>${fmt(p.coins)}</b> · 击倒 +8，爆头 +3，肃清区域 +25</span>
          </div>
        </div>
      </div>`;
  }

  // 角色页：和军械库同一套金币。买过就永久拥有，装备的那套决定撤离登机时两个小队成员穿什么
  chars() {
    const p = this.profile;
    const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
    const cards = CHAR_ORDER.map((id) => {
      const c = CHARACTERS[id], owned = p.ownedChar(id), eq = p.char === id, sel = id === (this.charPick || p.char);
      return `
        <button class="char-item" type="button" data-act="charpick" data-id="${id}"${sel ? ' data-sel' : ''}${owned ? ' data-owned' : ' data-locked'}>
          <span class="char-thumb" style="--c1:${hex(c.look.body)};--c2:${hex(c.look.vest)};--c3:${hex(c.look.helmet)}">
            ${c.model ? `<img alt="" data-thumb="${c.model}">` : '<i></i><b></b>'}
          </span>
          <span class="char-meta"><b>${c.name}</b><small>${c.role}${c.modelName ? ` · ${c.modelName}` : ''}</small></span>
          <span class="char-price">${eq ? '已装备' : owned ? '已拥有' : `${fmt(c.price)} 金币`}</span>
        </button>`;
    }).join('');
    const id = this.charPick || p.char;
    const c = CHARACTERS[id];
    const owned = p.ownedChar(id);
    const eq = p.char === id;
    const squad = p.squadLooks();
    return `
      <div class="meta-h"><b>角色</b><span>金币购买外观 · 装备后撤离登机时来接你的小队换这身</span></div>
      <div class="char-layout">
        <div class="char-grid">${cards}</div>
        <div class="char-panel">
          <div class="char-stage" style="--c1:${hex(c.look.body)};--c2:${hex(c.look.vest)};--c3:${hex(c.look.helmet)};--c4:${hex(c.look.pants)};--c5:${hex(c.look.skin)};--c6:${hex(c.look.visor)}">
            ${c.model
              ? '<div class="char-3d"></div>'
              : '<i class="cf-arm" style="left:46px"></i><i class="cf-arm" style="right:46px"></i><i class="cf-head"></i><i class="cf-visor"></i><i class="cf-torso"></i><i class="cf-vest"></i><i class="cf-legs"></i><i class="cf-boot"></i>'}
          </div>
          <div class="ars-title"><b>${c.name}</b><span>${c.role}${c.modelName ? ` · ${c.modelName}` : ''}</span></div>
          <dl class="ars-stats char-swatches">
            ${c.swatch.map((s, i) => `<div class="ars-stat"><dt>色卡 ${i + 1}</dt><dd><i style="background:${s}"></i></dd></div>`).join('')}
          </dl>
          <p class="ars-desc">${eq ? '这套已经装备：撤离登机时小队穿的就是它。' : owned ? '已经买过，直接换装。' : `买下后全队都能换这身，价格 ${fmt(c.price)} 金币。`}<br>
            登机小队：<b>${squad[0].name}</b> · <b>${squad[1].name}</b>${eq ? '' : '（装备后 1 号换成这件）'}${c.model ? `<br>预览模型：<b>${c.model}</b>（实机渲染 · walk 循环）` : ''}</p>
          <div class="meta-actions">
            ${owned
              ? `<button class="meta-btn px-btn"" data-primary type="button" data-act="charequip" data-id="${id}"${eq ? ' disabled' : ''}>${eq ? '已装备' : '装备这套'}</button>`
              : `<button class="meta-btn px-btn"" data-primary type="button" data-act="charbuy" data-id="${id}"${p.coins < c.price ? ' disabled' : ''}>购买 · ${fmt(c.price)} 金币</button>`}
            <button class="meta-btn px-btn"" type="button" data-act="arsenal">去军械库</button>
            <span class="meta-hint">金币：<b>${fmt(p.coins)}</b> · 击倒 +8，爆头 +3，肃清区域 +25 · 误伤平民扣 20</span>
          </div>
        </div>
      </div>`;
  }

  // 角色页挂 3D 预览和列表缩略图；换页或收起时把渲染循环停掉
  syncChar3D() {
    if (this.screen !== 'chars') { this.preview?.stop(); return; }
    const id = this.charPick || this.profile.char;
    const c = CHARACTERS[id];
    const host = this.body.querySelector('.char-3d');
    if (host && c.model) {
      this.preview ||= new CharPreview();
      this.preview.attach(host);
      this.preview.show(c.model);
    } else if (this.preview) {
      this.preview.stop();
    }
    const files = CHAR_ORDER.map((k) => CHARACTERS[k].model).filter(Boolean);
    buildThumbs(files).then((cache) => {
      if (this.screen !== 'chars') return;
      for (const img of this.body.querySelectorAll('img[data-thumb]')) {
        const url = cache.get(img.dataset.thumb);
        if (url) img.src = url;
      }
    });
  }

  lobby() {
    const p = this.profile;
    const s = this.net?.state || {};
    const players = (s.players || []).map((pl) => `
      <div class="net-row"${pl.id === s.me ? ' data-me' : ''}${pl.ready ? ' data-ready' : ''}>
        <i></i><span>${pl.name}${pl.host ? ' · 房主' : ''}</span><small>${pl.kills ?? 0} 击倒</small>
      </div>`).join('') || '<div class="net-row"><i></i><span>还没有人进房间</span></div>';
    const mode = s.mode === 'pvp' ? 'pvp' : 'coop';
    return `
      <div class="meta-h"><b>局域网联机</b><span>同一局域网 · 一个人开房，其他人用房间码加入</span></div>
      <div class="net-layout">
        <div class="net-col">
          <h3>房间</h3>
          <div class="net-field"><label>你的代号</label><input data-field="name" value="${this.name}" maxlength="12" spellcheck="false"></div>
          <div class="net-field"><label>模式</label>
            <div class="net-modes">
              <button type="button" data-act="mode" data-mode="coop"${mode === 'coop' ? ' data-cur' : ''}>合作打人机</button>
              <button type="button" data-act="mode" data-mode="pvp"${mode === 'pvp' ? ' data-cur' : ''}>相互对战</button>
            </div>
          </div>
          <div class="net-field"><label>房间码（加入时填）</label><input data-field="code" value="${this.roomCode}" placeholder="6 位" maxlength="6" spellcheck="false"></div>
          <div class="meta-actions" style="margin-top:4px">
            <button class="meta-btn px-btn"" data-primary type="button" data-act="host">${s.room ? '重开房间' : '创建房间'}</button>
            <button class="meta-btn px-btn"" type="button" data-act="join"${s.room ? ' disabled' : ''}>加入房间</button>
            <button class="meta-btn px-btn"" type="button" data-act="leave"${s.room ? '' : ' disabled'}>离开</button>
          </div>
          <div class="net-status">
            ${s.room ? `房间 <span class="net-code">${s.code}</span><br>${s.host ? '你是房主：敌人、区域目标、伤害判定都在你这边算。' : '你是队员：位置由你上报，伤害由房主判定。'}` : '还没连上。房主创建房间后，把房间码发给同局域网的朋友。'}
            ${s.error ? `<br><b>${s.error}</b>` : ''}
          </div>
        </div>
        <div class="net-col">
          <h3>队伍 · ${(s.players || []).length} / ${s.mode === 'pvp' ? 8 : 4}</h3>
          <div class="net-rows">${players}</div>
          <div class="meta-actions">
            <button class="meta-btn px-btn"" data-primary type="button" data-act="start"${s.room && s.host ? '' : ' disabled'}>${s.host ? '以房主身份开始行动' : '等房主开始'}</button>
            <span class="meta-hint">合作：房主跑敌人 AI，队员同步看到；对战：四人以内互相打，不刷人机。</span>
          </div>
          <div class="net-status">服务端：<b>${s.connected ? '已连接' : '未连接'}</b> · <b>${this.net?.url || 'ws://本机:8300'}</b>${s.connected ? '' : '　开房或加入时自动连接，本机要先运行 <b>node server/lan.js</b>'}</div>
        </div>
      </div>`;
  }

  act(what, data) {
    const p = this.profile;
    switch (what) {
      case 'select':
        if (!p.isUnlocked(data.id)) return this.toast('还没解锁：先通关前一个行动');
        this.selected = data.id;
        return this.render();
      case 'start': {
        if (this.net?.state?.room && this.screen === 'net' && !this.net.state.host) return this.toast('等房主开始');
        return this.onStart?.(this.selected);
      }
      case 'arsenal':
        this.pick = p.loadout;
        return this.show('arsenal');
      case 'chars':
        return this.show('chars');
      case 'pick':
        this.pick = data.id;
        return this.render();
      case 'buy':
        if (p.buyWeapon(data.id)) this.toast(`已购买 ${WEAPONS[data.id].name}`);
        else this.toast('金币不够');
        return this.render();
      case 'equip':
        p.equip(data.id);
        return this.render();
      case 'charpick':
        this.charPick = data.id;
        return this.render();
      case 'charbuy':
        if (p.buyChar(data.id)) { this.charPick = data.id; this.toast(`已购买 ${CHARACTERS[data.id].name} · 已装备`); }
        else this.toast(p.ownedChar(data.id) ? '已经拥有这套' : '金币不够');
        return this.render();
      case 'charequip':
        p.equipChar(data.id);
        return this.render();
      case 'upg':
        if (p.upgrade(data.id, data.key)) this.toast('升级完成');
        else this.toast('金币不够');
        return this.render();
      case 'mode':
        this.netMode = data.mode;
        this.net?.setMode?.(data.mode);
        return this.render();
      case 'quality':
        // 设置项是持久的：玩家自己选的档，下次还按这个来
        this.settings?.set?.('quality', data.q);
        return this.render();
      case 'host':
        this.net?.host?.({ name: this.name, mode: this.netMode, mission: this.selected });
        return this.render();
      case 'join':
        if (!this.roomCode) return this.toast('先填房间码');
        this.net?.join?.({ name: this.name, code: this.roomCode });
        return this.render();
      case 'leave':
        this.net?.leave?.();
        return this.render();
      default:
    }
  }

  // 撤离结算：一局打完（或阵亡）时盖在界面上
  result({ title = '行动完成', sub = '', rows = [], coins = 0, unlocked = null, onAgain, onBack }) {
    const card = document.createElement('div');
    card.className = 'meta-result';
    card.innerHTML = `
      <div class="meta-result-card">
        <h2>${title}</h2>
        <p>${sub}</p>
        <dl>${rows.map(([k, v, gold]) => `<div><dt>${k}</dt><dd${gold ? ' data-gold' : ''}>${v}</dd></div>`).join('')}</dl>
        <div class="meta-actions">
          <button class="meta-btn px-btn"" data-primary type="button" data-r="back">返回行动地图</button>
          <button class="meta-btn px-btn"" type="button" data-r="again">再打一次</button>
          ${unlocked ? `<span class="meta-hint">已解锁 <b>${missionById(unlocked).name}</b></span>` : `<span class="meta-hint">结算金币 <b>+${fmt(coins)}</b></span>`}
        </div>
      </div>`;
    this.el.append(card);
    card.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]');
      if (!r) return;
      card.remove();
      if (r.dataset.r === 'again') onAgain?.();
      else onBack?.();
    });
    this.resultEl = card;
    this.open();
  }

  clearResult() { this.resultEl?.remove(); this.resultEl = null; }
}
