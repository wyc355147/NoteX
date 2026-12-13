/*
* @file       js/core/imeAvoid.js
* @description 输入法避让：把原生推来的键盘高度落到 --ime-bottom，聚焦输入框滚动到可见
* @version     1.0.0
*/
'use strict';
/* @region 模块说明 */
/* edge-to-edge 下 WebView 不会随键盘缩小（adjustResize 失效），
   原生 EdgeBridge 在 insets 变化时回调 __notexIme(bottom)，
   这里统一写 CSS 变量 --ime-bottom：
   - .dlg-wrap 用它把弹窗整体上移（确认/输入弹窗不被键盘盖住）；
   - html 的 scroll-padding-bottom 让聚焦的输入框滚到键盘上方。
   不直接改 body padding：整页 padding 会逐帧抖动，弹窗与滚动补偿更稳。 */
/* @endregion */
(function () {
  if (typeof window === 'undefined') return;
  var root = document.documentElement;
  var last = -1;
  function apply(px) {
    var v = px > 0 ? Math.round(px) : 0;
    if (v === last) return;
    last = v;
    if (v > 0) {
      root.style.setProperty('--ime-bottom', v + 'px');
      root.classList.add('ime-open');
    } else {
      root.style.removeProperty('--ime-bottom');
      root.classList.remove('ime-open');
    }
  }
  window.__notexIme = apply;
  /* 任意输入框（除编辑器外）聚焦时滚到可视区中部：
     配合 html 的 scroll-padding-bottom，键盘弹出后输入框不会被盖住 */
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || !el.tagName) return;
    var tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && el.getAttribute('contenteditable') !== 'true') return;
    setTimeout(function () {
      try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (_) {}
    }, 100);
  }, true);
})();
