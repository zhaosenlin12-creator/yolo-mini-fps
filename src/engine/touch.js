// 触屏操作。手机浏览器没有指针锁定，摇杆写 input.stickX/Y、按键直接写键码、划屏写视角增量，
// 玩法、玩家、武器代码都不用知道这一帧的输入来自手指还是鼠标。
//
// 版式照《三角洲行动》手游那套「常用键放大、不常用缩边」：
// 左下是固定摇杆（盘一直在那儿，拇指不用先找位置），右下是拇指弧线上的主键——开火最大、贴角，
// 瞄准 / 换弹 / 跳 / 蹲 / 滑铲 / 喷气 / 左右探头沿弧线排开；换枪、烟、登机三个低频键缩到左边缘。
// 冲刺不再占按键：摇杆往前推满自动跑，手机上空不出第四根手指去点冲刺键。

// 划屏倍率：手指横划一屏（约 380 像素）转 150 度左右。player.sensitivity 会再乘一次
const LOOK = 2.6;
// 开火时拖着压枪：比单纯划屏轻一点，泼水时不会被自己带飞
const LOOK_FIRE = 2.0;
// 摇杆死区：偏离不到这个比例不迈步，手放着不动不会走位
const DEAD = 0.12;
// 固定盘的旋钮行程（环 116、旋钮 48，和港口猎犬同一套尺寸）
const REACH = 58;
// 离固定中心这么近按下去就用固定盘当圆心；更远就当成浮动摇杆，免得手指落点偏一点就往反方向猛冲
const GRAB = 96;
// 左半屏按下出摇杆，右半屏按下转视角
const STICK_SIDE = 0.45;
// 摇杆前推到这么多自动冲刺：手机没有多余手指去点冲刺键
const SPRINT_PUSH = 0.86;

// 右手主弧：位置写在 hud.css，这里只管键码。act 的键由本文件自己处理，不落到键盘码上
const MAIN = [
  { k: 'fire', label: '开火', key: 'Mouse0', cls: 'touch-fire' },
  { k: 'aim', label: '瞄准', key: 'Mouse2', cls: 'touch-ads' },
  { k: 'reload', label: '换弹', key: 'KeyR', cls: 'touch-reload' },
  { k: 'jump', label: '跳', key: 'Space', cls: 'touch-jump' },
  { k: 'crouch', label: '蹲', key: 'KeyC', cls: 'touch-crouch' },
  { k: 'slide', label: '滑铲', act: 'slide', cls: 'touch-slide' },
  { k: 'dash', label: '喷气', key: 'KeyV', cls: 'touch-dash' },
  { k: 'leanL', label: '左探', key: 'KeyQ', cls: 'touch-lean-l' },
  { k: 'leanR', label: '右探', key: 'KeyE', cls: 'touch-lean-r' },
];

// 左边缘竖列：一局里按不了几次的换枪、烟、登机，缩到边上不占拇指弧线
const EDGE = [
  { k: 'swap', label: '换枪', wheel: 1, cls: 'touch-swap' },
  { k: 'smoke', label: '烟', key: 'KeyG', cls: 'touch-smoke' },
  { k: 'use', label: '登机', key: 'KeyF', cls: 'touch-use' },
];

const KEYS = [...MAIN, ...EDGE];

const btn = ({ k, label, cls }) => `<button class="touch-btn ${cls}" type="button" data-k="${k}">${label}</button>`;

const TEMPLATE = `
  <div class="touch-look"></div>
  <div class="touch-stick"><i class="touch-ring"></i><i class="touch-knob"></i></div>
  <div class="touch-main">${MAIN.map(btn).join('')}</div>
  <div class="touch-edge">${EDGE.map(btn).join('')}</div>
  <button class="touch-btn touch-pause" type="button" data-k="pause">暂停</button>
  <div class="touch-rotate">
    <b>请横屏</b>
    <span>把手机横过来继续行动</span>
    <button class="touch-btn touch-rotate-go" type="button">自动横屏</button>
  </div>`;

// 判断要不要用触屏面板：粗指针（手指）且有触点。地址带 ?touch=1 / ?touch=0 可以强制
export function isTouchDevice() {
  const forced = new URLSearchParams(location.search).get('touch');
  if (forced === '1') return true;
  if (forced === '0') return false;
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
}

// 竖屏判定：视口宽比高窄算竖屏。不靠 CSS 的 orientation 媒体查询——手机内嵌浏览器
// 在系统开了方向锁、或浏览器自己锁横屏时不重排视口，那条媒体查询会一直停在 portrait
const isPortrait = () => window.innerHeight > window.innerWidth;

export class TouchControls {
  // player：取 Player 对象（滑铲、自动冲刺、按键亮灭用），onPause：暂停按钮
  constructor(input, { player, onPause } = {}) {
    this.input = input;
    this.getPlayer = player;
    this.onPause = onPause;
    this.pointers = new Map(); // pointerId → 手指抬起时该做什么
    this.btns = {};
    this.state = {}; // 上次写进按键的开关状态
    this.rotateSkipped = false; // 点过「竖屏继续」就不再盖遮罩，直到转出横屏一次
    this.rotateTried = false; // 已经试过一次自动横屏
    this.home = { x: 0, y: 0 }; // 固定盘的圆心（视口坐标）
    this.stick = { id: null, x: 0, y: 0 }; // 摇杆：手指 id、这一指的圆心
    this.lookP = { id: null, x: 0, y: 0 }; // 视角：手指 id、上一次坐标
    this.fire = { id: null, x: 0, y: 0 }; // 开火键上滑动转视角：手指 id、上一次坐标

    const el = document.createElement('div');
    el.className = 'touch';
    el.innerHTML = TEMPLATE;
    this.el = el;
    this.lookEl = el.querySelector('.touch-look');
    this.stickEl = el.querySelector('.touch-stick');
    this.knob = el.querySelector('.touch-knob');
    this.rotateEl = el.querySelector('.touch-rotate');
    this.goBtn = el.querySelector('.touch-rotate-go');
    this.goBtn.addEventListener('click', () => this.tryLandscape());

    for (const node of el.querySelectorAll('[data-k]')) this.btns[node.dataset.k] = node;
    this.bindButtons();
    this.bindTouch();
    this.measureHome();
    // 横过来就撤遮罩，转回去再盖上。orientationchange 有些机器触发时宽高还没换，等一拍再量
    window.addEventListener('resize', () => { this.measureHome(); this.syncOrientation(); });
    window.addEventListener('orientationchange', () => setTimeout(() => { this.measureHome(); this.syncOrientation(); }, 120));
    this.syncOrientation();

    // 手指在控件外面松开、切到后台：一起收掉，别留下按住的键
    const clear = (e) => { if (this.pointers.has(e.pointerId)) this.pointers.get(e.pointerId)(); };
    window.addEventListener('pointerup', clear);
    window.addEventListener('pointercancel', clear);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
  }

  // 固定盘的圆心由 CSS 的 left/bottom（含安全区）决定，这里把它的视口坐标量出来存着；
  // 转屏、地址栏收放都会改它，所以每次 resize 都重量一次
  measureHome() {
    this.stickEl.style.transform = '';
    const r = this.stickEl.getBoundingClientRect();
    this.home = { x: r.left, y: r.top };
    this.placeStick(this.home.x, this.home.y);
    // 量的时候如果正按着摇杆，圆心作废，这一指重新落点
    if (this.stick.id !== null) this.endStick();
  }

  // 把环画到某个点上：先把元素放到 home，再按差值平移，两种落点用同一套 transform
  placeStick(x, y) {
    this.stickEl.style.transform = `translate3d(${(x - this.home.x).toFixed(1)}px, ${(y - this.home.y).toFixed(1)}px, 0)`;
  }

  // 按住类：按下即按住，抬起松开。点按类（蹲、滑铲）：按下那一下已处理过，抬起只是放键
  bindButtons() {
    for (const node of Object.values(this.btns)) {
      const k = node.dataset.k;
      node.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        node.setPointerCapture?.(e.pointerId);
        node.dataset.on = '';
        this.pointers.set(e.pointerId, () => {
          delete node.dataset.on;
          this.pointers.delete(e.pointerId);
          this.release(k);
        });
        // 开火键按住不放，手指滑出键外照样转视角：边走火边瞄，不用先松开再划一下
        if (k === 'fire') {
          this.fire = { id: e.pointerId, x: e.clientX, y: e.clientY };
          node.addEventListener('pointermove', this.onFireMove);
        }
        this.hold(k);
      });
      node.addEventListener('pointerup', (e) => this.pointers.get(e.pointerId)?.());
      node.addEventListener('pointercancel', (e) => this.pointers.get(e.pointerId)?.());
    }
  }

  onFireMove = (e) => {
    if (e.pointerId !== this.fire.id) return;
    this.input.look((e.clientX - this.fire.x) * LOOK_FIRE, (e.clientY - this.fire.y) * LOOK_FIRE);
    this.fire.x = e.clientX;
    this.fire.y = e.clientY;
  };

  // 一根手指定去向：左半屏是摇杆，右半屏划视角。两根手指各走各的，互不抢
  bindTouch() {
    this.lookEl.addEventListener('pointerdown', (e) => {
      const left = e.clientX < window.innerWidth * STICK_SIDE;
      if (left && this.stick.id === null) {
        this.stick.id = e.pointerId;
        // 落在固定盘附近就用盘心当圆心（推多方向就多准），离得远才退成浮动摇杆
        const near = Math.hypot(e.clientX - this.home.x, e.clientY - this.home.y) <= GRAB;
        this.stick.x = near ? this.home.x : e.clientX;
        this.stick.y = near ? this.home.y : e.clientY;
        this.lookEl.setPointerCapture?.(e.pointerId);
        this.pointers.set(e.pointerId, () => this.endStick());
        this.placeStick(this.stick.x, this.stick.y);
        this.stickEl.toggleAttribute('data-on', true);
        this.setStick(e.clientX, e.clientY);
      } else if (!left && this.lookP.id === null) {
        this.lookP.id = e.pointerId;
        this.lookP.x = e.clientX;
        this.lookP.y = e.clientY;
        this.lookEl.setPointerCapture?.(e.pointerId);
        this.pointers.set(e.pointerId, () => { this.lookP.id = null; });
      }
    });
    this.lookEl.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stick.id) this.setStick(e.clientX, e.clientY);
      else if (e.pointerId === this.lookP.id) {
        this.input.look((e.clientX - this.lookP.x) * LOOK, (e.clientY - this.lookP.y) * LOOK);
        this.lookP.x = e.clientX;
        this.lookP.y = e.clientY;
      }
    });
    this.lookEl.addEventListener('pointerup', (e) => this.pointers.get(e.pointerId)?.());
    this.lookEl.addEventListener('pointercancel', (e) => this.pointers.get(e.pointerId)?.());
  }

  // 圆心是这一指的圆心：偏离方向决定走向，偏离幅度决定速度
  setStick(cx, cy) {
    const dx = cx - this.stick.x, dy = cy - this.stick.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, len / REACH);
    this.knob.style.transform = `translate3d(${((dx / len) * k * REACH).toFixed(1)}px, ${((dy / len) * k * REACH).toFixed(1)}px, 0)`;
    const amp = Math.max(0, (k - DEAD) / (1 - DEAD));
    this.input.stickX = (dx / len) * amp;
    this.input.stickY = (-dy / len) * amp;
  }

  endStick() {
    this.stick.id = null;
    this.stickEl.removeAttribute('data-on');
    this.knob.style.transform = '';
    this.placeStick(this.home.x, this.home.y); // 松手把环送回固定位置
    this.input.stickX = 0;
    this.input.stickY = 0;
  }

  hold(k) {
    if (k === 'pause') { this.releaseAll(); return this.onPause?.(); }
    const spec = KEYS.find((b) => b.k === k);
    if (!spec) return;
    if (spec.wheel) { this.input.wheel += spec.wheel; return; }
    // 滑铲：直接叫玩家滑，不必先按冲刺再按蹲；滑不出去（站着没速度）就退成下蹲，别让按键像坏的
    if (spec.act === 'slide') {
      if (!this.getPlayer?.()?.trySlide?.()) this.input.press('KeyC');
      return;
    }
    this.input.press(spec.key);
  }

  release(k) {
    const spec = KEYS.find((b) => b.k === k);
    if (spec && !spec.wheel && !spec.act) this.input.release(spec.key);
    if (k === 'fire') {
      this.fire.id = null;
      this.btns.fire?.removeEventListener('pointermove', this.onFireMove);
    }
  }

  // 菜单打开、切到后台、开始暂停时调用：松开所有键，摇杆回中
  releaseAll() {
    for (const spec of KEYS) if (!spec.wheel && !spec.act) this.input.release(spec.key);
    this.stick.id = this.lookP.id = this.fire.id = null;
    this.pointers.clear();
    this.endStick();
    for (const node of Object.values(this.btns)) delete node.dataset.on;
  }

  // 竖屏时盖一层「请横屏」，横过来立刻撤掉，不用刷新页面
  syncOrientation() {
    if (!isPortrait()) {
      this.rotateSkipped = false;
      this.rotateTried = false;
      this.goBtn.textContent = '自动横屏';
    }
    this.el.toggleAttribute('data-portrait', isPortrait() && !this.rotateSkipped);
  }

  // 「自动横屏」：全屏 + 横屏锁，成功了页面自己转过去；浏览器不给权限就把按钮换成竖屏继续
  async tryLandscape() {
    // 第二次点：认了，按竖屏玩
    if (this.rotateTried) {
      this.rotateSkipped = true;
      this.syncOrientation();
      this.releaseAll();
      return;
    }
    this.rotateTried = true;
    this.releaseAll();
    try {
      // 全屏要整页，不能要 .touch：那个元素独占全屏后画面和 HUD 都不在它子树里，只剩按键
      await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      await screen.orientation?.lock?.('landscape');
    } catch { /* 内嵌浏览器多半不给 */ }
    // 转屏后视口尺寸要过一会儿才换，等一拍再判，别把「正在转」当成已经转好
    await new Promise((r) => setTimeout(r, 300));
    if (!isPortrait()) return;
    this.goBtn.textContent = '浏览器不让转，竖屏继续';
  }

  // 每帧一次：管自动冲刺，并把「蹲着 / 滑铲中」的开关状态画到按键上（都是切换式，
  // 按一下就松开，按键的亮灭不能只看手指）
  sync() {
    const p = this.getPlayer?.();
    if (!p) return;
    const wantSprint = this.input.stickY > SPRINT_PUSH;
    if (p.sprintAuto !== wantSprint) p.sprintAuto = wantSprint;
    this.latch('crouch', !!p.crouchLatch || p.crouch > 0.5);
    this.latch('slide', !!p.sliding);
  }

  // 状态没变就不碰 DOM：这个方法每帧都会被调到
  latch(k, on) {
    if (this.state[k] === on) return;
    this.state[k] = on;
    this.btns[k]?.toggleAttribute('data-latch', on);
  }
}
