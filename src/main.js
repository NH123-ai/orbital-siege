import './style.css';
import { Game } from './game/game.js';

function boot() {
  const viewport = document.querySelector('#viewport');
  if (!viewport) return;

  try {
    const game = new Game();
    window.__ORBITAL_GAME__ = game;
    if (new URLSearchParams(window.location.search).get('autostart') === '1') {
      window.setTimeout(() => game.start(), 250);
    }
  } catch (error) {
    console.error('[ORBITAL SIEGE] failed to boot', error);
    const intro = document.querySelector('#intro');
    if (intro) {
      const content = intro.querySelector('.intro-content');
      if (content) {
        content.innerHTML = `
          <div class="intro-kicker"><span class="kicker-line"></span><span>SYSTEM FAILURE</span><span class="kicker-line"></span></div>
          <div class="intro-cn" style="letter-spacing:.28em;text-indent:.28em;color:#ff924d">渲染器启动失败</div>
          <p class="intro-lede" style="max-width:560px">此设备或浏览器未启用 WebGL2。请使用最新版 Chrome / Edge / Firefox，并确认硬件加速已开启。</p>
        `;
      }
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
