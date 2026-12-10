/*
* @file       js/features/color/colorManager.js
* @description 笔记标记颜色管理弹窗：增删颜色、内置圆形调色盘
* @version     1.1.0
*/
'use strict';
/* @region 弹窗注入与事件绑定 */
/* 关键修复:所有事件绑定必须在 DOM 创建完成后执行。
   旧实现将 _on($('#cmClose'),...) 置于模块顶层,而此时 injectColorManager
   尚未执行,DOM 不存在,$ 返回 null,_on 静默跳过,导致所有按钮与遮罩点击失效。
   现在将事件绑定统一收进 injectColorManager,借 #cmOverlay 存在性检查保证只绑定一次。
   遮罩层改用独立类 .cm-mask(不含 .overlay),避免与编辑器 overlay 叠加双层模糊造成闪烁。 */
function injectColorManager(){
  if($('#cmOverlay'))return;
  var ov=document.createElement('div');
  ov.className='cm-mask';
  ov.id='cmOverlay';
  ov.innerHTML=
    '<aside class="sheet-panel cm-panel" role="dialog" aria-modal="true" aria-label="颜色管理">'+
      '<header class="sp-head2">'+
        '<h2>颜色管理</h2>'+
        '<button class="ibtn ripple" id="cmClose" title="关闭"><span data-ico="x"></span></button>'+
      '</header>'+
      '<div class="sp-body2 cm-body">'+
        '<div class="cm-sec">'+
          '<div class="cm-label">当前色板</div>'+
          '<div class="cm-list" id="cmList"></div>'+
        '</div>'+
        '<div class="cm-sec">'+
          '<div class="cm-label">输入颜色代码</div>'+
          '<div class="cm-add-row">'+
            '<input type="text" class="cm-input" id="cmInput" placeholder="#RRGGBB" autocomplete="off" spellcheck="false" maxlength="9">'+
            '<button class="btn btn-accent ripple cm-add-btn" id="cmAddBtn"><span data-ico="plus"></span>添加</button>'+
          '</div>'+
        '</div>'+
        '<div class="cm-sec">'+
          '<div class="cm-label">内置调色盘</div>'+
          '<div class="cm-picker" id="cmPicker"></div>'+
          '<div class="cm-picker-acts">'+
            '<button class="btn ripple" id="cmPickerReset">重置</button>'+
            '<button class="btn btn-accent ripple" id="cmPickerAdd"><span data-ico="plus"></span>添加此颜色</button>'+
          '</div>'+
        '</div>'+
      '</div>'+
    '</aside>';
  document.body.appendChild(ov);
  if(typeof fillIcons==='function')fillIcons(ov);
  /* —— 事件绑定(仅执行一次) —— */
  _on($('#cmClose'),'click',closeColorManager);
  _on(ov,'click',function(e){
    if(e.target===ov)closeColorManager();
  });
  _on($('#cmList'),'click',function(e){
    var btn=e.target.closest('[data-color]');
    if(!btn)return;
    var c=btn.dataset.color;
    if(!removeNoteColor(c))return;
    renderColorManagerList();
    var n=find(editing);
    if(n){
      if(n.color===c){
        n.color=null;n.updatedAt=Date.now();
        persist();renderAll();
      }
      renderSwatches(n);
    }
    toast('已移除颜色 '+c);
  });
  _on($('#cmAddBtn'),'click',function(){
    var input=$('#cmInput');
    if(!input)return;
    var r=addNoteColor(input.value);
    if(!r.ok){toast(r.msg);return;}
    input.value='';
    renderColorManagerList();
    var n=find(editing);
    if(n)renderSwatches(n);
    toast('已添加颜色 '+r.color);
  });
  _on($('#cmInput'),'keydown',function(e){
    if(e.key==='Enter'){
      e.preventDefault();
      var btn=$('#cmAddBtn');
      if(btn)btn.click();
    }
  });
  _on($('#cmPickerAdd'),'click',function(){
    if(!_cmPicker)return;
    var hex=_cmPicker.get();
    var r=addNoteColor(hex);
    if(!r.ok){toast(r.msg);return;}
    renderColorManagerList();
    var n=find(editing);
    if(n)renderSwatches(n);
    toast('已添加颜色 '+r.color);
  });
  _on($('#cmPickerReset'),'click',function(){
    if(!_cmPicker)return;
    _cmPicker.set(noteColors[0]||'#FF4A17');
  });
}
/* @endregion */
/* @region 渲染与开关 */
var _cmPicker=null;
function renderColorManagerList(){
  var list=$('#cmList');
  if(!list)return;
  if(!noteColors.length){
    list.innerHTML='<div class="cm-empty">暂无自定义颜色,请在下方添加</div>';
    return;
  }
  list.innerHTML=noteColors.map(function(c){
    return '<button class="cm-item" data-color="'+esc(c)+'" title="点击移除 '+esc(c)+'" style="--c:'+esc(c)+'">'+
      '<i class="cm-item-dot"></i>'+
      '<span class="cm-item-code">'+esc(c)+'</span>'+
      '<i class="cm-item-x">'+ICON.x+'</i>'+
    '</button>';
  }).join('');
}
/* 打开颜色管理:注入 + 列表渲染 + 弹窗打开;
   调色盘仅在首次创建,后续打开保持上次状态,避免每次打开重置视觉造成的抖动 */
function openColorManager(){
  injectColorManager();
  renderColorManagerList();
  var ov=$('#cmOverlay');
  if(!ov)return;
  if(!_cmPicker){
    var host=$('#cmPicker');
    if(host&&typeof createColorPicker==='function'){
      _cmPicker=createColorPicker(host,{initial:noteColors[0]||'#FF4A17'});
    }
  }
  ov.classList.add('open');
  document.body.classList.add('locked');
}
/* 关闭颜色管理:释放触发按钮焦点;关闭后刷新编辑器色板,
   保证新颜色立即可用,无需重开编辑器 */
function closeColorManager(){
  var ov=$('#cmOverlay');
  if(ov)ov.classList.remove('open');
  document.body.classList.remove('locked');
  blurActive();
  var n=find(editing);
  if(n&&typeof renderSwatches==='function')renderSwatches(n);
}
/* @endregion */