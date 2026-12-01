// 触屏面板预览：不起渲染管线，只挂 HUD 和 engine/touch.js 的面板，用来量版式和验收手指操作。
// 控制台里用 window.__touch：{ hud, pad, input, player, log }；量尺寸、模拟手指都靠它。
import { Hud } from '../src/ui/hud.js';
import { TouchControls } from '../src/engine/touch.js';

const hud = new Hud(document.getElementById('hud'));
hud.layer.toggleAttribute('data-touch', true);

// 假的输入层：只记录游戏真会收到的键和视角增量，不跑玩家逻辑
const log = [];
const input = {
  stickX: 0,
  stickY: 0,
  wheel: 0,
  press: (c) => log.push(`+${c}`),
  release: (c) => log.push(`-${c}`),
  look: (dx, dy) => log.push(`look ${dx.toFixed(1)},${dy.toFixed(1)}`),
};

// 假的玩家状态：只有 touch.js 的 sync() 会读的几个字段
const player = { sprinting: false, sprintLatch: false, crouchLatch: false, crouch: 0 };

const pad = new TouchControls(input, { player: () => player, onPause: () => log.push('pause') });
hud.layer.append(pad.el);
hud.showMenu({ mode: 'hidden' });

// 面板上给个提示条，截图时能看出当前视口
const note = document.getElementById('note');
const size = () => {
  note.textContent = `${window.innerWidth}×${window.innerHeight} · touch · ${log.slice(-3).join(' ')}`;
};
size();
window.addEventListener('resize', size);

window.__touch = { hud, pad, input, player, log, size };
