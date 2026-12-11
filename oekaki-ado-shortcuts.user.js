// ==UserScript==
// @name         BRAIN INSTALL (oekaki-ado.com) Shortcuts & Canvas Controls
// @namespace    https://github.com/warabin55/oekaki-ado-shortcuts
// @version      1.0.0
// @description  BRAIN INSTALL (oekaki-ado.com) にペン/消しゴム切替、Undo/Redo、全消去、ズーム、パン、ブラシ太さ調整のショートカットを追加します
// @author       warabin55
// @license      MIT
// @match        https://oekaki-ado.com/*
// @homepageURL  https://github.com/warabin55/oekaki-ado-shortcuts
// @supportURL   https://github.com/warabin55/oekaki-ado-shortcuts/issues
// @downloadURL  https://raw.githubusercontent.com/warabin55/oekaki-ado-shortcuts/main/oekaki-ado-shortcuts.user.js
// @updateURL    https://raw.githubusercontent.com/warabin55/oekaki-ado-shortcuts/main/oekaki-ado-shortcuts.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const syntheticEvents = new WeakSet();
  const SYNTH_ID_1 = 901;
  const SYNTH_ID_2 = 902;
  const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  let spaceDown = false;

  // 合成 PointerEvent に対する setPointerCapture 例外を防ぐガード
  const origSetPointerCapture = Element.prototype.setPointerCapture;
  const origReleasePointerCapture = Element.prototype.releasePointerCapture;
  Element.prototype.setPointerCapture = function (id) {
    if (id === SYNTH_ID_1 || id === SYNTH_ID_2) return;
    return origSetPointerCapture.call(this, id);
  };
  Element.prototype.releasePointerCapture = function (id) {
    if (id === SYNTH_ID_1 || id === SYNTH_ID_2) return;
    return origReleasePointerCapture.call(this, id);
  };

  // サイトのインラインJSから2本指パン方式（PointerEvent / TouchEvent）を自動判定
  function detectTwoFingerPanMode() {
    try {
      const code = Array.from(document.scripts)
        .map((s) => s.textContent || '')
        .join('\n');
      const hasPointerMulti = /pointerId/.test(code) && /\.size\s*(>=|===|==)\s*2/.test(code);
      const hasTouchMulti = /touches\.length\s*(>=|===|==)\s*2/.test(code);
      if (hasTouchMulti && !hasPointerMulti) return 'touch2';
      return 'pointer2';
    } catch {
      return 'pointer2';
    }
  }
  const twoFingerMode = detectTwoFingerPanMode();

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isTextInputFocused() {
    const el = document.activeElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      return type !== 'range' && type !== 'button' && type !== 'checkbox' && type !== 'radio';
    }
    return false;
  }

  function isPosterModalOpen() {
    return isVisible(document.querySelector('#pmk'));
  }

  function findClearButton(container) {
    if (!container) return null;
    const candidates = container.querySelectorAll(
      'button[data-a="clear"], button[data-k="clear"], button[title*="全消去"], button[title*="クリア"], button[aria-label*="全消去"], button[aria-label*="クリア"]'
    );
    for (const btn of candidates) {
      if (isVisible(btn) && !btn.disabled) return btn;
    }
    return null;
  }

  // 現在表示中のお絵描き画面を判定
  function getActiveContext() {
    if (isPosterModalOpen()) return null;

    // 1. インプット Step 5: 自由スケッチ (.fs-wrap)
    const fsWrap = document.querySelector('.fs-wrap');
    if (isVisible(fsWrap)) {
      const tools = fsWrap.querySelector('.fs-tools') || fsWrap;
      const canvas = fsWrap.querySelector('canvas.fs-paper');
      const clipBox = fsWrap.querySelector('.fs-paperbox') || canvas?.parentElement;
      const penBtn = tools.querySelector('button[data-k="pen"]');
      const eraserBtn = tools.querySelector('button[data-k="eraser"]');
      return {
        mode: 'freesketch',
        root: fsWrap,
        clipBox,
        canvas,
        canvases: canvas ? [canvas] : [],
        penBtn,
        eraserBtn,
        undoBtn: tools.querySelector('button[data-k="undo"]'),
        redoBtn: tools.querySelector('button[data-k="redo"]'),
        clearBtn: findClearButton(tools),
        zinBtn: tools.querySelector('button[data-k="zin"]'),
        zoutBtn: tools.querySelector('button[data-k="zout"]'),
        zresetBtn: tools.querySelector('button[data-k="zoom"]'),
        handBtn: tools.querySelector('button[data-k="hand"]'),
        isEraserActive: () => eraserBtn?.getAttribute('aria-pressed') === 'true',
        getSlider: () => fsWrap.querySelector('input[type="range"].fs-w'),
      };
    }

    // 2. ウォームアップ (.ln-fig.dt-on)
    const wuWrap = document.querySelector('.ln-fig.dt-on');
    if (isVisible(wuWrap)) {
      const canvas = wuWrap.querySelector('canvas.tr-cv.dt-cv') || wuWrap.querySelector('canvas#wuCv');
      const canvases = [
        wuWrap.querySelector('canvas#wuCv'),
        wuWrap.querySelector('canvas.tr-cv.dt-cv'),
      ].filter(Boolean);
      const penBtn = wuWrap.querySelector('button[data-t="pen"]');
      const eraserBtn = wuWrap.querySelector('button[data-t="eraser"]');
      const zoomBar = wuWrap.querySelector('.sc-zoom.dt-zoom') || document.querySelector('.sc-zoom.dt-zoom');
      return {
        mode: 'warmup',
        root: wuWrap,
        clipBox: wuWrap,
        canvas,
        canvases,
        penBtn,
        eraserBtn,
        undoBtn: wuWrap.querySelector('button[data-a="undo"]'),
        redoBtn: wuWrap.querySelector('button[data-a="redo"]'),
        clearBtn: findClearButton(wuWrap),
        zinBtn: zoomBar?.querySelector('button[aria-label="＋"]') || null,
        zoutBtn: zoomBar?.querySelector('button[aria-label="−"]') || null,
        zresetBtn: zoomBar?.querySelector('button[aria-label="全体"]') || null,
        handBtn: null,
        isEraserActive: () => eraserBtn?.getAttribute('aria-pressed') === 'true',
        getSlider: () => {
          const wKey = eraserBtn?.getAttribute('aria-pressed') === 'true' ? 'era' : 'pen';
          return wuWrap.querySelector(`input[type="range"][data-w="${wKey}"]`)
            || document.querySelector(`input[type="range"][data-w="${wKey}"]`);
        },
      };
    }

    // 3. インプット Steps 2–4 (main#input / #inFig)
    const inMain = document.querySelector('main#input') || document.querySelector('#inFig');
    if (isVisible(inMain)) {
      const inFig = inMain.querySelector('#inFig') || inMain;
      const canvas = inFig.querySelector('canvas.tr-cv') || inFig.querySelector('canvas#inCv');
      const canvases = [
        inFig.querySelector('canvas#inCv'),
        inFig.querySelector('canvas.tr-cv'),
      ].filter(Boolean);
      const penBtn = inMain.querySelector('button[data-t="pen"]');
      const eraserBtn = inMain.querySelector('button[data-t="eraser"]');
      return {
        mode: 'input',
        root: inMain,
        clipBox: inFig,
        canvas,
        canvases,
        penBtn,
        eraserBtn,
        undoBtn: inMain.querySelector('button[data-a="undo"]'),
        redoBtn: inMain.querySelector('button[data-a="redo"]'),
        clearBtn: findClearButton(inMain),
        zinBtn: null,
        zoutBtn: null,
        zresetBtn: null,
        handBtn: null,
        isEraserActive: () => eraserBtn?.getAttribute('aria-pressed') === 'true',
        getSlider: () => {
          const wKey = eraserBtn?.getAttribute('aria-pressed') === 'true' ? 'era' : 'pen';
          return inMain.querySelector(`input[type="range"][data-w="${wKey}"]`);
        },
      };
    }

    return null;
  }

  function isPointerOverDrawingArea(target, ctx) {
    if (!target || !ctx || !ctx.canvas) return false;
    if (target.closest?.('canvas[data-finger], button, input, .in-float, .sc-zoom, .fs-tools')) return false;
    if (ctx.canvases.some((c) => c === target || c.contains?.(target))) return true;
    return target === ctx.clipBox;
  }

  function setSliderValue(slider, val) {
    const min = parseFloat(slider.min || '0');
    const max = parseFloat(slider.max || '100');
    const step = parseFloat(slider.step || '0.1');
    const clamped = Math.min(max, Math.max(min, val));
    const decimals = (String(step).split('.')[1] || '').length;
    const stepped = Number((Math.round((clamped - min) / step) * step + min).toFixed(decimals));
    const finalVal = Math.min(max, Math.max(min, stepped));

    nativeValueSetter.call(slider, String(finalVal));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    return finalVal;
  }

  // --- 標準ズームが無い画面（インプット Steps 2–4）用の補完 transform ---
  const customViewMap = new WeakMap();

  function getCustomView(ctx) {
    if (!ctx?.canvas) return null;
    let st = customViewMap.get(ctx.canvas);
    if (!st) {
      st = { scale: 1, tx: 0, ty: 0 };
      customViewMap.set(ctx.canvas, st);
    }
    return st;
  }

  function applyCustomView(ctx) {
    const st = getCustomView(ctx);
    if (!st) return;
    if (ctx.clipBox && window.getComputedStyle(ctx.clipBox).overflow === 'visible') {
      ctx.clipBox.style.overflow = 'hidden';
    }
    const tf = (st.scale === 1 && st.tx === 0 && st.ty === 0)
      ? ''
      : `translate(${st.tx.toFixed(1)}px, ${st.ty.toFixed(1)}px) scale(${st.scale.toFixed(3)})`;
    for (const cv of ctx.canvases) {
      cv.style.transformOrigin = 'center center';
      cv.style.transform = tf;
    }
  }

  function resetCustomView(ctx) {
    const st = getCustomView(ctx);
    if (!st) return;
    st.scale = 1;
    st.tx = 0;
    st.ty = 0;
    applyCustomView(ctx);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('button[aria-label="全体"], button[data-k="zoom"]');
    if (!btn) return;
    const ctx = getActiveContext();
    if (ctx) resetCustomView(ctx);
  }, true);

  // --- HUD（太さ / ズーム / トースト） ---
  const hud = document.createElement('div');
  Object.assign(hud.style, {
    position: 'fixed',
    zIndex: '2147483647',
    pointerEvents: 'none',
    display: 'none',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 10px',
    borderRadius: '8px',
    background: 'rgba(18, 20, 26, 0.88)',
    color: '#fff',
    fontSize: '12px',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
    border: '1px solid rgba(255,255,255,0.16)',
    transform: 'translate(14px, -50%)',
  });
  const hudDot = document.createElement('span');
  Object.assign(hudDot.style, {
    display: 'inline-block',
    borderRadius: '50%',
    border: '1.5px solid #fff',
    background: 'rgba(255,255,255,0.25)',
    flexShrink: '0',
  });
  const hudLabel = document.createElement('span');
  hud.appendChild(hudDot);
  hud.appendChild(hudLabel);
  document.body.appendChild(hud);

  let toastTimer = null;

  function showSizeHud(x, y, toolName, value) {
    clearTimeout(toastTimer);
    const px = Math.max(4, Math.min(48, value * 1.4));
    hudDot.style.display = 'inline-block';
    hudDot.style.width = `${px}px`;
    hudDot.style.height = `${px}px`;
    hudLabel.textContent = `${toolName}: ${value}`;
    hud.style.left = `${x}px`;
    hud.style.top = `${y}px`;
    hud.style.transform = 'translate(14px, -50%)';
    hud.style.display = 'flex';
  }

  function showTextHud(x, y, text) {
    clearTimeout(toastTimer);
    hudDot.style.display = 'none';
    hudLabel.textContent = text;
    hud.style.left = `${x}px`;
    hud.style.top = `${y}px`;
    hud.style.transform = 'translate(14px, -50%)';
    hud.style.display = 'flex';
  }

  function showToast(text) {
    clearTimeout(toastTimer);
    hudDot.style.display = 'none';
    hudLabel.textContent = text;
    hud.style.left = '50%';
    hud.style.top = '28px';
    hud.style.transform = 'translate(-50%, 0)';
    hud.style.display = 'flex';
    toastTimer = setTimeout(hideHud, 800);
  }

  function hideHud() {
    clearTimeout(toastTimer);
    hud.style.display = 'none';
  }

  // --- 全消去 ---
  function clearCanvasAll(ctx) {
    if (ctx.clearBtn) {
      ctx.clearBtn.click();
      showToast('全消去しました');
      return;
    }
    if (ctx.undoBtn) {
      let count = 0;
      while (!ctx.undoBtn.disabled && count < 500) {
        ctx.undoBtn.click();
        count++;
      }
      if (count > 0) {
        showToast(`全消去しました（${count}手戻し）`);
      }
    }
  }

  // --- 合成イベント送出ヘルパー ---
  function dispatchSyntheticPointer(target, type, coords, opts = {}) {
    const ev = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: coords.clientX,
      clientY: coords.clientY,
      screenX: coords.screenX ?? coords.clientX,
      screenY: coords.screenY ?? coords.clientY,
      button: opts.button ?? 0,
      buttons: opts.buttons ?? (type === 'pointerup' ? 0 : 1),
      pointerId: opts.pointerId ?? SYNTH_ID_1,
      pointerType: opts.pointerType ?? 'mouse',
      isPrimary: opts.isPrimary ?? true,
    });
    syntheticEvents.add(ev);
    target.dispatchEvent(ev);
  }

  function dispatchTwoFingerPointer(target, type, x, y) {
    const offset = 40;
    if (type === 'pointerup') {
      dispatchSyntheticPointer(target, 'pointerup', { clientX: x + offset, clientY: y }, {
        pointerId: SYNTH_ID_2, pointerType: 'touch', isPrimary: false, buttons: 0,
      });
      dispatchSyntheticPointer(target, 'pointerup', { clientX: x - offset, clientY: y }, {
        pointerId: SYNTH_ID_1, pointerType: 'touch', isPrimary: true, buttons: 0,
      });
    } else {
      dispatchSyntheticPointer(target, type, { clientX: x - offset, clientY: y }, {
        pointerId: SYNTH_ID_1, pointerType: 'touch', isPrimary: true, buttons: 1,
      });
      dispatchSyntheticPointer(target, type, { clientX: x + offset, clientY: y }, {
        pointerId: SYNTH_ID_2, pointerType: 'touch', isPrimary: false, buttons: 1,
      });
    }
  }

  function dispatchTwoFingerTouch(target, type, x, y) {
    if (typeof Touch !== 'function' || typeof TouchEvent !== 'function') return;
    const offset = 40;
    const t1 = new Touch({
      identifier: SYNTH_ID_1,
      target,
      clientX: x - offset,
      clientY: y,
      pageX: x - offset + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x - offset,
      screenY: y,
    });
    const t2 = new Touch({
      identifier: SYNTH_ID_2,
      target,
      clientX: x + offset,
      clientY: y,
      pageX: x + offset + window.scrollX,
      pageY: y + window.scrollY,
      screenX: x + offset,
      screenY: y,
    });
    const activeTouches = type === 'touchend' ? [] : [t1, t2];
    const ev = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      touches: activeTouches,
      targetTouches: activeTouches,
      changedTouches: [t1, t2],
    });
    syntheticEvents.add(ev);
    target.dispatchEvent(ev);
  }

  // --- 1. キーボードショートカット ---
  window.addEventListener('keydown', (e) => {
    if (isTextInputFocused()) return;
    const ctx = getActiveContext();
    if (!ctx) return;

    if (e.code === 'Space') {
      spaceDown = true;
      e.preventDefault();
      return;
    }

    const mod = e.ctrlKey || e.metaKey;

    if (mod && !e.altKey && e.code === 'KeyZ') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.shiftKey) {
        if (ctx.redoBtn && !ctx.redoBtn.disabled) ctx.redoBtn.click();
      } else {
        if (ctx.undoBtn && !ctx.undoBtn.disabled) ctx.undoBtn.click();
      }
      return;
    }

    if (mod && !e.altKey && !e.shiftKey && e.code === 'KeyY') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (ctx.redoBtn && !ctx.redoBtn.disabled) ctx.redoBtn.click();
      return;
    }

    if (mod && !e.altKey && (e.code === 'Digit0' || e.code === 'Numpad0')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      resetCustomView(ctx);
      if (ctx.zresetBtn && !ctx.zresetBtn.disabled) ctx.zresetBtn.click();
      return;
    }

    if (mod || e.altKey || e.shiftKey) return;

    if (e.code === 'Backspace') {
      e.preventDefault();
      e.stopImmediatePropagation();
      clearCanvasAll(ctx);
      return;
    }

    if (e.code === 'KeyB' || e.code === 'KeyP') {
      if (ctx.penBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.penBtn.click();
      }
      return;
    }

    if (e.code === 'KeyE') {
      if (ctx.eraserBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        ctx.eraserBtn.click();
      }
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      spaceDown = false;
    }
  }, true);

  // --- 2. ホイール拡大 / 縮小（標準ボタン優先） ---
  let lastWheelActionAt = 0;
  window.addEventListener('wheel', (e) => {
    const ctx = getActiveContext();
    if (!ctx) return;
    if (!isPointerOverDrawingArea(e.target, ctx)) return;
    if (e.deltaY === 0) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    const zoomIn = e.deltaY < 0;

    // ウォームアップ / 自由スケッチは標準の拡大・縮小ボタンを使用
    if (ctx.zinBtn && ctx.zoutBtn) {
      const now = performance.now();
      if (now - lastWheelActionAt < 40) return;
      lastWheelActionAt = now;
      const btn = zoomIn ? ctx.zinBtn : ctx.zoutBtn;
      if (!btn.disabled) btn.click();
      return;
    }

    // 標準ズームが無い画面（インプット Steps 2–4）
    const st = getCustomView(ctx);
    if (!st) return;
    const factor = zoomIn ? 1.12 : 1 / 1.12;
    const nextScale = Math.min(4.0, Math.max(0.5, st.scale * factor));
    st.scale = Math.abs(nextScale - 1) < 0.04 ? 1 : nextScale;
    if (st.scale === 1) {
      st.tx = 0;
      st.ty = 0;
    }
    applyCustomView(ctx);
  }, { capture: true, passive: false });

  // --- 3. ドラッグ操作（太さ変更 / 内部レイヤーパン / Ctrl+Spaceズーム） ---
  let dragMode = null; // 'resize' | 'pan' | 'zoom' | null
  let dragState = null;

  function startPan(e, ctx) {
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = 'grabbing';

    // 1. 自由スケッチ: 標準ハンドツールを使用
    if (ctx.handBtn && !ctx.handBtn.disabled && isVisible(ctx.handBtn)) {
      const restoreBtn = ctx.isEraserActive() ? ctx.eraserBtn : ctx.penBtn;
      ctx.handBtn.click();
      dragMode = 'pan';
      dragState = { ctx, panType: 'native-hand', restoreBtn, prevCursor, lastX: e.clientX, lastY: e.clientY };
      dispatchSyntheticPointer(ctx.canvas, 'pointerdown', e, { pointerId: SYNTH_ID_1, pointerType: 'mouse' });
      return;
    }

    // 2. ウォームアップ: 標準ズームと同じ内部カメラを 2本指ドラッグ合成で移動
    if (ctx.mode === 'warmup') {
      dragMode = 'pan';
      dragState = {
        ctx,
        panType: twoFingerMode, // 'pointer2' | 'touch2'
        prevCursor,
        lastX: e.clientX,
        lastY: e.clientY,
      };
      if (twoFingerMode === 'touch2') {
        dispatchTwoFingerTouch(ctx.canvas, 'touchstart', e.clientX, e.clientY);
      } else {
        dispatchTwoFingerPointer(ctx.canvas, 'pointerdown', e.clientX, e.clientY);
      }
      return;
    }

    // 3. インプット Steps 2–4: 内側キャンバスレイヤー移動
    dragMode = 'pan';
    dragState = {
      ctx,
      panType: 'canvas-layer',
      lastX: e.clientX,
      lastY: e.clientY,
      prevCursor,
    };
  }

  function finishDrag(e) {
    if (!dragMode || !dragState) return;
    if (dragMode === 'resize' || dragMode === 'zoom') {
      hideHud();
      if (dragState.prevCursor !== undefined) {
        document.body.style.cursor = dragState.prevCursor || '';
      }
    } else if (dragMode === 'pan') {
      document.body.style.cursor = dragState.prevCursor || '';
      const x = e ? e.clientX : dragState.lastX;
      const y = e ? e.clientY : dragState.lastY;
      if (dragState.panType === 'native-hand') {
        dispatchSyntheticPointer(dragState.ctx.canvas, 'pointerup', { clientX: x, clientY: y }, {
          pointerId: SYNTH_ID_1, pointerType: 'mouse', buttons: 0,
        });
        if (dragState.restoreBtn && dragState.restoreBtn.isConnected) {
          dragState.restoreBtn.click();
        }
      } else if (dragState.panType === 'pointer2') {
        dispatchTwoFingerPointer(dragState.ctx.canvas, 'pointerup', x, y);
      } else if (dragState.panType === 'touch2') {
        dispatchTwoFingerTouch(dragState.ctx.canvas, 'touchend', x, y);
      }
    }
    dragMode = null;
    dragState = null;
  }

  function shouldInterceptDown(e) {
    const mod = e.ctrlKey || e.metaKey;
    if (e.button === 1) return true;
    if (e.button === 0 && mod && e.altKey) return true;
    if (e.button === 0 && spaceDown) return true;
    return false;
  }

  window.addEventListener('mousedown', (e) => {
    if (syntheticEvents.has(e)) return;
    const ctx = getActiveContext();
    if (!ctx || !isPointerOverDrawingArea(e.target, ctx)) return;
    if (shouldInterceptDown(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    const ctx = getActiveContext();
    if (ctx && isPointerOverDrawingArea(e.target, ctx)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);

  window.addEventListener('pointerdown', (e) => {
    if (syntheticEvents.has(e)) return;
    const ctx = getActiveContext();
    if (!ctx || !isPointerOverDrawingArea(e.target, ctx)) return;

    const mod = e.ctrlKey || e.metaKey;

    // A. Ctrl + Alt + 左クリック: 太さ変更
    if (e.button === 0 && mod && e.altKey && !spaceDown) {
      const slider = ctx.getSlider();
      if (!slider) return;

      e.preventDefault();
      e.stopImmediatePropagation();

      const min = parseFloat(slider.min || '0');
      const max = parseFloat(slider.max || '100');
      const startVal = parseFloat(slider.value || String(min));
      const toolName = ctx.isEraserActive() ? '消しゴム' : 'ブラシ';

      dragMode = 'resize';
      dragState = { slider, min, max, startX: e.clientX, startVal, toolName };
      showSizeHud(e.clientX, e.clientY, toolName, startVal);
      return;
    }

    // B. Ctrl + Space + 左クリック: ドラッグで拡大 / 縮小
    if (e.button === 0 && spaceDown && mod && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();

      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'ew-resize';

      if (ctx.zinBtn && ctx.zoutBtn) {
        dragMode = 'zoom';
        dragState = { ctx, zoomType: 'native', lastStepX: e.clientX, prevCursor };
        showTextHud(e.clientX, e.clientY, 'ズーム');
        return;
      }

      const st = getCustomView(ctx);
      if (!st) return;
      dragMode = 'zoom';
      dragState = {
        ctx,
        zoomType: 'canvas-layer',
        startX: e.clientX,
        startScale: st.scale,
        prevCursor,
      };
      showTextHud(e.clientX, e.clientY, `${Math.round(st.scale * 100)}%`);
      return;
    }

    // C. Space + 左クリック または ホイールクリック（中ボタン）: パン
    if ((e.button === 0 && spaceDown && !mod && !e.altKey) || e.button === 1) {
      e.preventDefault();
      e.stopImmediatePropagation();
      startPan(e, ctx);
    }
  }, true);

  window.addEventListener('pointermove', (e) => {
    if (syntheticEvents.has(e) || !dragMode || !dragState) return;

    e.preventDefault();
    e.stopImmediatePropagation();

    if (dragMode === 'resize') {
      const dx = e.clientX - dragState.startX;
      const range = dragState.max - dragState.min;
      const nextVal = dragState.startVal + (dx / 220) * range;
      const applied = setSliderValue(dragState.slider, nextVal);
      showSizeHud(e.clientX, e.clientY, dragState.toolName, applied);
      return;
    }

    if (dragMode === 'zoom') {
      if (dragState.zoomType === 'native') {
        const diff = e.clientX - dragState.lastStepX;
        const stepPx = 28;
        if (Math.abs(diff) >= stepPx) {
          const btn = diff > 0 ? dragState.ctx.zinBtn : dragState.ctx.zoutBtn;
          if (btn && !btn.disabled) btn.click();
          dragState.lastStepX = e.clientX;
        }
        showTextHud(e.clientX, e.clientY, diff >= 0 ? '拡大' : '縮小');
        return;
      }

      const dx = e.clientX - dragState.startX;
      const st = getCustomView(dragState.ctx);
      if (!st) return;
      let nextScale = Math.min(4.0, Math.max(0.5, dragState.startScale * Math.exp(dx * 0.008)));
      if (Math.abs(nextScale - 1) < 0.03) nextScale = 1;
      st.scale = nextScale;
      if (st.scale === 1) {
        st.tx = 0;
        st.ty = 0;
      }
      applyCustomView(dragState.ctx);
      showTextHud(e.clientX, e.clientY, `${Math.round(st.scale * 100)}%`);
      return;
    }

    if (dragMode === 'pan') {
      const dx = e.clientX - dragState.lastX;
      const dy = e.clientY - dragState.lastY;
      dragState.lastX = e.clientX;
      dragState.lastY = e.clientY;

      if (dragState.panType === 'native-hand') {
        dispatchSyntheticPointer(dragState.ctx.canvas, 'pointermove', e, {
          pointerId: SYNTH_ID_1, pointerType: 'mouse',
        });
      } else if (dragState.panType === 'pointer2') {
        dispatchTwoFingerPointer(dragState.ctx.canvas, 'pointermove', e.clientX, e.clientY);
      } else if (dragState.panType === 'touch2') {
        dispatchTwoFingerTouch(dragState.ctx.canvas, 'touchmove', e.clientX, e.clientY);
      } else {
        const st = getCustomView(dragState.ctx);
        if (st) {
          st.tx += dx;
          st.ty += dy;
          applyCustomView(dragState.ctx);
        }
      }
    }
  }, true);

  window.addEventListener('pointerup', (e) => {
    if (syntheticEvents.has(e) || !dragMode) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    finishDrag(e);
  }, true);

  window.addEventListener('pointercancel', (e) => {
    if (syntheticEvents.has(e) || !dragMode) return;
    finishDrag(e);
  }, true);

  window.addEventListener('blur', () => {
    spaceDown = false;
    if (dragMode) finishDrag(null);
  });
})();
