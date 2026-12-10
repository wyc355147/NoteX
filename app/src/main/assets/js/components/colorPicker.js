/*
* @file       js/components/colorPicker.js
* @description 圆形自研调色盘：色相环 + 明度滑杆 + 十六进制输入
* @version     1.0.0
*/
'use strict';
/* @region 颜色数学工具 */
/* HSL → RGB:输入 h[0,360) s[0,100] l[0,100],输出 [r,g,b] 各 0-255 */
function _cpHslToRgb(h,s,l){
  s/=100;l/=100;
  var a=s*Math.min(l,1-l);
  var f=function(n){
    var k=(n+h/30)%12;
    return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1))));
  };
  return [f(0),f(8),f(4)];
}
function _cpHex2(n){
  var s=n.toString(16);
  return s.length<2?'0'+s:s;
}
/* HSL → HEX:输出大写 #RRGGBB */
function _cpHslToHex(h,s,l){
  var rgb=_cpHslToRgb(h,s,l);
  return ('#'+_cpHex2(rgb[0])+_cpHex2(rgb[1])+_cpHex2(rgb[2])).toUpperCase();
}
/* HEX → HSL:输入 #RRGGBB / #RGB,输出 [h,s,l];
   解析失败返回 [0,0,50] 中性灰,保证调用方永远拿到可用值 */
function _cpHexToHsl(hex){
  var v=String(hex||'').replace('#','');
  if(v.length===3)v=v[0]+v[0]+v[1]+v[1]+v[2]+v[2];
  if(!/^[0-9a-fA-F]{6}$/.test(v))return [0,0,50];
  var r=parseInt(v.slice(0,2),16)/255;
  var g=parseInt(v.slice(2,4),16)/255;
  var b=parseInt(v.slice(4,6),16)/255;
  var max=Math.max(r,g,b),min=Math.min(r,g,b);
  var h=0,s=0,l=(max+min)/2;
  if(max!==min){
    var d=max-min;
    s=l>0.5?d/(2-max-min):d/(max+min);
    if(max===r)h=(g-b)/d+(g<b?6:0);
    else if(max===g)h=(b-r)/d+2;
    else h=(r-g)/d+4;
    h*=60;
  }
  return [h,s*100,l*100];
}
/* @endregion */
/* @region 调色盘组件 */
/* createColorPicker(host,opts) 在 host 内构造圆形调色盘;
   opts.initial: 初始颜色(HEX),缺省时取中性灰
   opts.onChange: 颜色变化回调,参数为当前 HEX(实时)
   返回 { get, set, destroy } 控制器;
   实现要点:
   - 色相环:canvas 极坐标映射,角度→色相,半径→饱和度,明度恒定 50;
   - 明度:通过白/黑叠加层近似模拟 HSL 明度维度,避免动态重绘 canvas;
     叠加层透明度 (l-50)/50 (l>50) 或 (50-l)/50 (l<50) 与 HSL 数学等价;
   - 交互:pointer 事件拖动,指针捕获保证移出元素仍可拖动;
   - 十六进制输入:与色相环双向同步,输入合法即刷新位置 */
function createColorPicker(host,opts){
  opts=opts||{};
  var SIZE=232;          /* 调色盘 CSS 尺寸(px) */
  var RENDER=2;          /* canvas 超采样倍率,提升高分屏渲染细腻度 */
  var CW=SIZE*RENDER;    /* canvas 内部分辨率 */
  var state={h:0,s:100,l:50};
  /* —— DOM 构造 —— */
  var root=document.createElement('div');
  root.className='cp-root';
  var wheel=document.createElement('div');
  wheel.className='cp-wheel';
  wheel.style.width=wheel.style.height=SIZE+'px';
  var canvas=document.createElement('canvas');
  canvas.width=canvas.height=CW;
  canvas.className='cp-canvas';
  wheel.appendChild(canvas);
  var lightOv=document.createElement('div');
  lightOv.className='cp-ov cp-ov-light';
  wheel.appendChild(lightOv);
  var darkOv=document.createElement('div');
  darkOv.className='cp-ov cp-ov-dark';
  wheel.appendChild(darkOv);
  var dot=document.createElement('div');
  dot.className='cp-dot';
  wheel.appendChild(dot);
  root.appendChild(wheel);
  /* —— 明度滑杆 —— */
  var lightRow=document.createElement('div');
  lightRow.className='cp-light-row';
  var lightLab=document.createElement('span');
  lightLab.className='cp-light-lab';
  lightLab.textContent='明度';
  var lightRange=document.createElement('input');
  lightRange.type='range';
  lightRange.min='0';
  lightRange.max='100';
  lightRange.step='1';
  lightRange.value='50';
  lightRange.className='cp-light-range';
  lightRow.appendChild(lightLab);
  lightRow.appendChild(lightRange);
  root.appendChild(lightRow);
  /* —— 十六进制输入 + 预览 —— */
  var hexRow=document.createElement('div');
  hexRow.className='cp-hex-row';
  var preview=document.createElement('span');
  preview.className='cp-preview';
  var hexInput=document.createElement('input');
  hexInput.type='text';
  hexInput.className='cp-hex-input';
  hexInput.maxLength=7;
  hexInput.placeholder='#RRGGBB';
  hexInput.autocomplete='off';
  hexInput.spellcheck=false;
  hexRow.appendChild(preview);
  hexRow.appendChild(hexInput);
  root.appendChild(hexRow);
  host.innerHTML='';
  host.appendChild(root);
  /* —— 色相环渲染 ——
     逐像素计算开销通过"按角度预计算纯色相"大幅降低:
     先算 720 个角度的纯色,再对每像素用半径插值灰色↔纯色,
     单帧 O(W*H) 轻量运算,2x 超采样下仍可快速完成 */
  function renderWheel(){
    var ctx=canvas.getContext('2d');
    var w=CW,h=CW;
    var cx=w/2,cy=h/2;
    var maxR=Math.min(cx,cy)-1;
    /* 按角度预计算纯色相 (S=100,L=50) */
    var ANGLES=720;
    var hueTable=new Array(ANGLES);
    for(var i=0;i<ANGLES;i++){
      hueTable[i]=_cpHslToRgb(i*360/ANGLES,100,50);
    }
    var img=ctx.createImageData(w,h);
    var data=img.data;
    for(var y=0;y<h;y++){
      var dy=y-cy;
      for(var x=0;x<w;x++){
        var dx=x-cx;
        var rr=Math.sqrt(dx*dx+dy*dy);
        var idx=(y*w+x)*4;
        if(rr>maxR){data[idx+3]=0;continue;}
        var angle=Math.atan2(dy,dx)*180/Math.PI+90;
        if(angle<0)angle+=360;
        var aidx=Math.round(angle/360*ANGLES)%ANGLES;
        var pure=hueTable[aidx];
        var rf=rr/maxR;
        /* 中性灰(128,128,128) 与纯色相线性插值 */
        data[idx]  =128+(pure[0]-128)*rf;
        data[idx+1]=128+(pure[1]-128)*rf;
        data[idx+2]=128+(pure[2]-128)*rf;
        data[idx+3]=255;
      }
    }
    ctx.putImageData(img,0,0);
  }
  /* —— 视觉同步:明度叠加、圆点定位、预览与输入同步 —— */
  function syncVisual(){
    var l=state.l;
    if(l>=50){lightOv.style.opacity=String((l-50)/50);darkOv.style.opacity='0';}
    else{lightOv.style.opacity='0';darkOv.style.opacity=String((50-l)/50);}
    var angle=(state.h-90)*Math.PI/180;
    var rad=(state.s/100)*(SIZE/2);
    var px=SIZE/2+Math.cos(angle)*rad;
    var py=SIZE/2+Math.sin(angle)*rad;
    dot.style.left=px+'px';
    dot.style.top=py+'px';
    var hex=_cpHslToHex(state.h,state.s,state.l);
    preview.style.background=hex;
    hexInput.value=hex;
    if(opts.onChange)opts.onChange(hex);
  }
  /* —— 指针交互 —— */
  var dragging=false;
  function posToState(clientX,clientY){
    var rect=wheel.getBoundingClientRect();
    var sz=rect.width||SIZE;
    var x=clientX-rect.left-sz/2;
    var y=clientY-rect.top-sz/2;
    var rr=Math.sqrt(x*x+y*y);
    var maxR=sz/2;
    var sat=Math.min(1,rr/maxR)*100;
    var angle=Math.atan2(y,x)*180/Math.PI+90;
    if(angle<0)angle+=360;
    state.h=angle;
    state.s=sat;
  }
  wheel.addEventListener('pointerdown',function(e){
    if(e.pointerType==='mouse'&&e.button!==0)return;
    dragging=true;
    try{wheel.setPointerCapture(e.pointerId);}catch(_){}
    posToState(e.clientX,e.clientY);
    syncVisual();
    e.preventDefault();
  });
  wheel.addEventListener('pointermove',function(e){
    if(!dragging)return;
    posToState(e.clientX,e.clientY);
    syncVisual();
    e.preventDefault();
  });
  function endDrag(e){
    if(!dragging)return;
    dragging=false;
    try{wheel.releasePointerCapture(e.pointerId);}catch(_){}
  }
  wheel.addEventListener('pointerup',endDrag);
  wheel.addEventListener('pointercancel',endDrag);
  /* —— 明度滑杆 —— */
  lightRange.addEventListener('input',function(){
    state.l=+lightRange.value;
    syncVisual();
  });
  /* —— 十六进制输入 —— */
  hexInput.addEventListener('input',function(){
    var v=hexInput.value.trim();
    if(!/^#?[0-9a-fA-F]{3}$/.test(v)&&!/^#?[0-9a-fA-F]{6}$/.test(v))return;
    var hsl=_cpHexToHsl(v);
    state.h=hsl[0];state.s=hsl[1];state.l=hsl[2];
    lightRange.value=String(Math.round(hsl[2]));
    syncVisual();
  });
  hexInput.addEventListener('blur',function(){
    hexInput.value=_cpHslToHex(state.h,state.s,state.l);
  });
  /* —— 初始值 —— */
  renderWheel();
  if(opts.initial){
    var initHsl=_cpHexToHsl(opts.initial);
    state.h=initHsl[0];state.s=initHsl[1];state.l=initHsl[2];
    lightRange.value=String(Math.round(initHsl[2]));
  }
  syncVisual();
  return {
    get:function(){return _cpHslToHex(state.h,state.s,state.l);},
    set:function(hex){
      var hsl=_cpHexToHsl(hex);
      state.h=hsl[0];state.s=hsl[1];state.l=hsl[2];
      lightRange.value=String(Math.round(hsl[2]));
      syncVisual();
    },
    destroy:function(){host.innerHTML='';}
  };
}
/* @endregion */