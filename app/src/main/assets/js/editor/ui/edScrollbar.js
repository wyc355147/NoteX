/*
* @file       js/editor/ui/edScrollbar.js
* @description 编辑器虚拟滚动条:胶囊滑块、拖拽跟手与快速定位按钮避让
* @version     3.3.0
*
* @changelog  3.0.0 重写"快速定位按钮避让"链路(旧版避让完全失效的根因修复):
*   ① 避让基准由"估算出来的几何"改为"文档坐标系下的布局位置"(offsetTop/offsetLeft 链累加)。
*      布局位置不受 transform / transition / 动画影响,旧版用
*      "getBoundingClientRect() - 当前位移"反推基准,在 180ms 过渡期量到的是
*      "半路位置",让位量必然算小(实测 18px vs 应有 30px),按钮只挪一半仍压着滑块。
*   ② 去掉"按钮几何只缓存一次"的陈旧缓存死锁。旧版 _vbBtnVisible 一旦为 false,
*      _vbOverlapNow() 恒返回 false,于是永远不会再触发重测 → 按钮先于滚动条出现
*      (或按钮曾被隐藏过)之后,避让永久失效。新版按需刷新几何:
*      MutationObserver(按钮/容器属性) + ResizeObserver + 定时兜底 + 显式 API。
*   ③ 位移写入改为"写入即校验 + 多通道回退":自定义属性(--qs-shift) →
*      translate 独立属性 → transform。旧版只写一个通道且从不验证,
*      CSS 不消费该变量时就是"写了没反应"。
*   ④ 宽屏不再一上来就隐藏按钮。旧版 _vbWide() 直接短路成"隐藏",
*      一旦重叠就藏按钮,用户看到的现象同样是"没有避让"。
*      新版策略:优先上下让位,两侧都放不下才隐藏。
*   ⑤ 水平判定由"距右边缘 80px"的经验阈值改为真实几何相交。
*   ⑥ 滑块基准位置由 JS 显式写入 top(绝对定位不吃 CSS padding),
*      消除"CSS padding:6px 与 JS 假设不一致"造成的 6px 错位。
*/
'use strict';

/* @region 常量 */
/* 胶囊固定长度:不随正文长度变化,只随滚动位置移动。
   固定长度让"手上有一个稳定大小的抓手",长文档短文档手感一致;
   代价是滑块长度不再暗示文档长度,因此启用门槛用正文字数来兜 */
const _VB_CAPSULE=40;
/* 只有正文超过这个字数才显示滚动条:短笔记一屏就看完了,滚动条是干扰 */
const _VB_MIN_CHARS=1000;
/* 轨道上下内边距。绝对定位的滑块不吃 padding,所以这里只作为
   "滑块静止时距轨道顶端的距离",由 JS 显式写进 thumb.style.top */
const _VB_PAD=6;
/* 轨道底端留的余量:胶囊滑到底时不贴住滚动区下沿,避免看起来"穿到"底部工具栏上 */
const _VB_BOT_EDGE=2;
/* 避让位移与滑块之间保持的间距 */
const _VB_GAP=12;
/* 按钮避让后距离轨道上下沿必须留出的安全距离 */
const _VB_SAFE=16;
/* 避让滞回:滑块离开按钮基准带这么多像素才允许复位,防止边界抖动 */
const _VB_HYST=2;
/* @endregion */

/* @region 元素与状态 */
var _vbEl=null,_vbThumb=null,_vbBound=false;
var _vbDragging=false;
var _vbDragStartY=0,_vbDragStartThumbTop=0;
var _vbCh=0,_vbSh=0,_vbOver=0,_vbTh=0,_vbRange=0;
var _vbThumbTop=0;
var _vbMoveY=0,_vbSyncRaf=0,_vbSyncTimer=0;

/* 轨道几何(文档坐标系,与布局位置一致,不受 transform 影响) */
var _vbTrackTop=0,_vbTrackH=0;
/* 滑块"静止基准"在文档坐标系里的位置(不含 translateY)。
   滑块当前可视位置 = _vbThumbDocTop + _vbThumbTop */
var _vbThumbDocTop=0;

/* 快速定位按钮的避让状态。
   _vbBtnStale:按钮几何缓存是否过期(需要重测);
   _vbBtnVisible:按钮此刻是否可交互;
   _vbBtnBase*:按钮"没有被让位挪动"时的原始位置(文档坐标系) */
var _vbBtn=null,_vbBtnStale=true,_vbBtnVisible=false;
var _vbBtnBaseTop=0,_vbBtnBaseBottom=0,_vbBtnBaseLeft=0,_vbBtnBaseRight=0;

/* 当前已写入的避让位移与写入通道。
   通道:var(自定义属性,--qs-shift)→ translate(独立属性)→ transform(兜底) */
var _vbOffset=0,_vbOffsetMode='var',_vbOffsetProbe=0;
var _vbRectBeforeTop=0,_vbRectBeforeLeft=0,_vbSavedTransform=null;
/* 当前通道是否已被验证过(验证过就不用每次都进测量窗口) */
var _vbModeVerified=false;
/* 自己写 DOM 的时间戳:观察器据此忽略"自己写出来的"变更 */
var _vbLastSelfWrite=0;
/* 避让是否生效中 / 按钮是否因无空间被隐藏 */
var _vbAvoiding=false,_vbHidden=false;
/* 自己写 DOM 时置位,避免 MutationObserver 把自己写出来的改动当成"外部变化" */
var _vbSelfWrite=0;
var _vbMeasured=false;
/* 按钮几何兜底刷新定时器 */
var _vbBtnTimer=0;
/* @endregion */

/* @region 布局坐标工具 */
/* 文档坐标系下的"布局 top":只累加 offsetTop,完全不受 transform /
   transition / 动画影响,也不受滚动位置影响。
   这是避让判定唯一可信的基准 —— 旧版用 rect 反推基准,过渡期必然失真。
   返回 null 表示该元素没有可用的布局位置(例如在 display:none 的子树里)。 */
function _vbDocTop(el){
  if(!el)return null;
  var sum=0,cur=el,guard=0;
  while(cur&&guard++<64){
    sum+=cur.offsetTop||0;
    var p=cur.offsetParent;
    if(!p)break;
    cur=p;
  }
  return sum;
}
/* 同 _vbDocTop,取水平方向 */
function _vbDocLeft(el){
  if(!el)return null;
  var sum=0,cur=el,guard=0;
  while(cur&&guard++<64){
    sum+=cur.offsetLeft||0;
    var p=cur.offsetParent;
    if(!p)break;
    cur=p;
  }
  return sum;
}
/* @endregion */

/* @region 元素创建与基础信息 */
function _vbMake(){
  if(_vbEl||!edBody||typeof document==='undefined')return;
  var main=edBody.parentElement;
  if(!main)return;
  var el=document.createElement('div');
  el.className='ed-vbar';
  el.id='edVbar';
  el.setAttribute('aria-hidden','true');
  var th=document.createElement('div');
  th.className='ed-vbar-thumb';
  th.id='edVbarThumb';
  el.appendChild(th);
  main.appendChild(el);
  _vbEl=el;_vbThumb=th;
}
/* 正文字数(去空白),与快速定位按钮同一口径 */
function _vbCharCount(){
  if(!edContent||typeof edContent.value!=='string')return 0;
  return edContent.value.replace(/\s+/g,'').length;
}
/* 事件绑定:优先用项目里的 _on 助手,没有就退回 addEventListener */
function _vbOn(el,type,fn,opt){
  if(!el)return;
  if(typeof _on==='function'){_on(el,type,fn,opt);}
  else{el.addEventListener(type,fn,opt);}
}
/* @endregion */

/* @region 量尺寸(冷路径:只在布局变化时调用) */
function _vbMeasure(){
  if(!_vbEl||!edBody||!_vbThumb)return;
  var main=edBody.parentElement;
  if(!main)return;
  var ch=edBody.clientHeight;
  var sh=edBody.scrollHeight;
  _vbCh=ch;
  _vbSh=sh;
  _vbOver=sh-ch;
  _vbMeasured=true;

  /* 轨道高度对齐 .ed-body 的可视高度,而不是整个 .ed-main:
     标题栏与底部工具栏不属于滚动区域,轨道盖上去会误以为是全屏滚动 */
  var titleH=0;
  try{var te=document.getElementById('edTitle');if(te)titleH=te.offsetHeight||0;}catch(e){}
  if(!(titleH>0))titleH=0;
  if(titleH>Math.round(ch*0.5))titleH=Math.round(ch*0.5);
  _vbTrackH=Math.max(0,ch-titleH-_VB_BOT_EDGE);

  /* 轨道纵向位置:贴在标题下方、滚动区上沿。
     写入后回量一次并纠正,保证落点不受 offsetParent 链的影响 */
  var wantTop=(_vbDocTop(edBody)||0)+titleH;
  _vbPlaceTrack(wantTop);
  _vbTrackTop=wantTop;
  _vbEl.style.height=_vbTrackH+'px';

  if(_vbOver<=0||_vbTrackH<=0||_vbCharCount()<=_VB_MIN_CHARS){
    _vbEl.style.display='none';
    _vbEl.classList.remove('on');
    _vbTh=0;
    _vbRange=0;
    _vbThumbTop=0;
    /* 滚动条整体关掉时,按钮必须回到原位,否则会留着一段"让位位移" */
    _vbRestore();
    return;
  }
  _vbEl.style.display='block';
  _vbEl.classList.add('on');

  /* 胶囊长度固定,只在轨道放不下时压缩(极端窄高比) */
  var trackH=_vbTrackH-_VB_PAD*2;
  var th=Math.min(_VB_CAPSULE,Math.max(20,trackH));
  _vbTh=th;
  /* 可移动范围扣掉轨道两端的留白,否则滑块会顶到轨道边缘甚至溢出 */
  _vbRange=Math.max(0,_vbTrackH-_VB_PAD*2-th);

  /* 滑块高度与"静止基准位置"都由 JS 显式给出:
     绝对定位不吃父级 padding,交给 CSS 写 top 必然和 JS 的几何假设错位 */
  _vbThumb.style.height=th+'px';
  _vbThumb.style.top=_VB_PAD+'px';
  _vbThumbDocTop=_vbDocTop(_vbThumb)||0;

  /* 布局变了:按钮基准位置与让位关系都要重算 */
  _vbBtnStale=true;
  _vbRefreshBtn();
  _vbAvoidDecision();
}
/* 把轨道放到指定文档坐标:写入 → 回量 → 纠正,一次即可收敛。
   避免"offsetParent 不是 .ed-main 时整体错位"这类隐性偏移 */
function _vbPlaceTrack(wantTop){
  var i=0;
  while(i++<4){
    var cur=_vbDocTop(_vbEl);
    if(cur===null)break;
    var d=wantTop-cur;
    if(Math.abs(d)<0.5)break;
    var base=parseFloat(_vbEl.style.top);
    if(!isFinite(base))base=0;
    _vbEl.style.top=(base+d)+'px';
  }
}
/* @endregion */

/* @region 贴位置(滚动热路径) */
/* 热路径只做三件事:读一次 scrollTop、算一个数、写一次 transform。
   transform 由合成层处理,不触发重排;滑块在 CSS 里是 top + translateY,
   所以这里改 transform 就等于挪位置,不会再碰 top/height 这些布局属性 */
function _vbSetThumbTop(v){
  _vbThumbTop=v;
  if(_vbThumb)_vbThumb.style.transform='translateY('+Math.round(v)+'px)';
}
function _vbPaintFrom(scrollTop){
  if(!_vbEl||!_vbRange||_vbOver<=0)return;
  var top=(scrollTop/_vbOver)*_vbRange;
  if(top<0)top=0;
  else if(top>_vbRange)top=_vbRange;
  if(top===_vbThumbTop)return;
  _vbSetThumbTop(top);
}
function _vbPaint(){
  if(!_vbEl||!edBody)return;
  if(!_vbMeasured)_vbMeasure();
  /* 滚动区高度会因"输入法弹出 / 移动端抽屉高度变化"而变,而 resize 事件
     在部分 WebView 上并不跟着发。这里顺手比一次缓存高,不一致就重新量一遍 */
  if(edBody.clientHeight!==_vbCh){_vbMeasure();if(_vbOver<=0||!_vbRange)return;}
  if(_vbOver<=0||!_vbRange)return;
  _vbPaintFrom(edBody.scrollTop);
  /* 避让判定:纯数值比较,只有状态变化时才真正写 DOM */
  if(_vbBtnStale)_vbRefreshBtn();
  _vbAvoidDecision();
}
/* 滚动事件里直接同步贴一次位置。
   刻意不用 requestAnimationFrame 节流:浏览器本身已按帧合并 scroll 事件,
   而这一跳的成本只有"读一次 scrollTop + 写一次 transform"(<0.01ms),
   却换来与手指/滚轮完全同步的跟手感 */
function _vbSchedulePaint(){
  _vbPaint();
}
/* @endregion */

/* @region 拖拽与跳转 */
/* 交互分三种,全部走同一套指针生命周期,避免状态互相污染:
     1. 按住滑块   → 立即拖拽(1:1 跟手);
     2. 按住轨道再动 → 先瞬间定位到按压处,再升级为拖拽(手感连贯);
     3. 只点一下轨道 → 松手时做一次平滑滚动跳转(不是瞬移)。
   区分的意义:快速点击不该把滑块留在"按下"的视觉状态里,
   也不该让内容硬跳——后者会导致按下的那一帧到松手的这一帧之间
   滑块与内容对不上,看起来就像"卡在选中状态" */
var _vbPendTap=false,_vbPendRatio=0,_vbPendY=0;
/* 拖拽时滑块 1:1 跟手:先按手指位移把滑块挪到位(纯 transform),
   再把等价比例写进 scrollTop。这样滑块与手指同帧,内容跟在后面 */
function _vbApplyDrag(){
  if(!_vbDragging||!_vbRange)return;
  var top=_vbDragStartThumbTop+(_vbMoveY-_vbDragStartY);
  if(top<0)top=0;
  else if(top>_vbRange)top=_vbRange;
  _vbSetThumbTop(top);
  edBody.scrollTop=(top/_vbRange)*_vbOver;
}
/* 统一从这里进入拖拽:先把滑块校准到内容真实位置,
   再以这个位置作为拖拽起点。否则上一次交互残留的 _vbThumbTop
   会让起点偏掉,表现为"按下去先跳一下再跟手" */
function _vbBeginDrag(clientY,e){
  if(!_vbEl||!edBody||!_vbThumb)return false;
  if(!_vbMeasured)_vbMeasure();
  if(!_vbRange)return false;
  _vbStopAnim();
  _vbPaintFrom(edBody.scrollTop);
  _vbDragging=true;
  _vbDragStartY=clientY;
  _vbDragStartThumbTop=_vbThumbTop;
  _vbMoveY=clientY;
  if(_vbThumb)_vbThumb.classList.add('dragging');
  if(e&&e.pointerId!==undefined){
    try{_vbThumb.setPointerCapture(e.pointerId);}catch(_){}
  }
  /* 指针事件挂到 document:部分 WebView 的 pointer capture 不生效,
     只绑在滑块上会在手移出滑块时丢事件,表现就是"拖到一半断掉" */
  document.addEventListener('pointermove',_vbOnMove,{passive:false});
  document.addEventListener('pointerup',_vbOnUp,{passive:true});
  document.addEventListener('pointercancel',_vbOnUp,{passive:true});
  return true;
}
/* 平滑跳转:自己实现缓动。
   实测这个 WebView 的 scrollTo({behavior:'smooth'}) 不生效(scrollTop 一动不动,
   也不报错),所以不能依赖原生平滑。
   驱动方式用"rAF 与定时器双通道竞争":rAF 能与屏幕刷新同步、最丝滑,
   但本内核在滚动进行中会把 rAF 推迟,那时由 16ms 定时器接管推进;
   两条通道都进同一个 step,由毫秒时间戳去重,不会重复推进。
   缓动用 easeOutQuint(末段更缓),时长按距离自适应并设 200ms 下限,避免短距离"啪"一下。 */
/* 缓动曲线用 MD3 的 emphasized:cubic-bezier(0.2, 0, 0, 1)。
   选它的理由是"两端都是零斜率":起步不会像 easeOut 那样第一帧就冲出去一段,
   末段又绵长收住,整体更像系统级滚动,也更柔和。
   三次贝塞尔要按 x 反解 t,10 次二分足够(误差 < 0.001),每帧只算一次。 */
function _vbEase(x){
  if(x<=0)return 0;
  if(x>=1)return 1;
  /* easeInOutCubic:两端慢、中间快。
     滚动的观感要和系统原生 smooth scroll 一致——原生是 ease-in-out,
     而 MD3 的 emphasized-decel(cubic-bezier(0.2,0,0,1)) 起步就冲到 40%,
     用在"点一下滚过去"上会显得猛地弹出去、没有质感。 */
  return x<0.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;
}
var _vbAnimTimer=0;
var _vbAnimRaf=0;
var _vbAnimTarget=0;
var _vbAnimating=false;
function _vbStopAnim(){
  if(_vbAnimTimer){clearInterval(_vbAnimTimer);_vbAnimTimer=0;}
  if(_vbAnimRaf){try{cancelAnimationFrame(_vbAnimRaf);}catch(_){}_vbAnimRaf=0;}
  _vbAnimating=false;
}
function _vbSmoothTo(target){
  if(!_vbOver){_vbStopAnim();edBody.scrollTop=0;return;}
  if(target<0)target=0;
  else if(target>_vbOver)target=_vbOver;
  /* 已经在往同一个地方走:不要重启动画,否则每 200ms 的重复指令会把进度反复清零 */
  if(_vbAnimating&&Math.abs(target-_vbAnimTarget)<12)return;
  _vbStopAnim();
  var from=edBody.scrollTop;
  var dist=target-from;
  if(Math.abs(dist)<1){edBody.scrollTop=target;_vbPaint();return;}
  /* 时长对齐 MD3 的 motion tokens:短位移取 medium(320ms),跨整篇的大位移
     取 long4(600ms)。下限 320ms 保证"看得见表、不闪一下就到",
     上限 600ms 是 MD3 里长动画的顶格,再长就会觉得点完半天才到 */
  /* 时长:短位移 400ms 起(低于 400 会有"闪一下就到"的空洞感),
     跨整篇 760ms 封顶(再长手指已经想再点,会觉得拖沓) */
  var dur=Math.round(Math.min(760,Math.max(400,Math.abs(dist)/_vbOver*760)));
  var t0=Date.now();
  var lastTick=-1;
  _vbAnimTarget=target;
  _vbAnimating=true;
  function step(){
    var now=Date.now();
    if(now===lastTick)return;          /* 两条通道打到同一毫秒只推进一次 */
    lastTick=now;
    var p=(now-t0)/dur;
    if(p>=1){
      _vbStopAnim();
      edBody.scrollTop=target;
      _vbPaint();
      return;
    }
    if(p<0)p=0;
    edBody.scrollTop=from+dist*_vbEase(p);
  }
  _vbAnimTimer=setInterval(step,16);
  try{
    var loop=function(){
      if(!_vbAnimating)return;
      step();
      if(_vbAnimating)_vbAnimRaf=requestAnimationFrame(loop);
    };
    _vbAnimRaf=requestAnimationFrame(loop);
  }catch(_){}
}
function _vbOnDown(e){
  if(!_vbEl||!edBody||!_vbThumb)return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(!_vbBeginDrag(e.clientY,e))return;
  e.preventDefault();
  e.stopPropagation();
}
function _vbOnMove(e){
  /* 待定点击:手指移动超过 4px 才升级为拖拽,否则还当点击处理 */
  if(_vbPendTap&&!_vbDragging){
    if(Math.abs(e.clientY-_vbPendY)>4){
      if(!_vbRange)return;
      /* 先瞬间落到按压处,再以这里为拖拽起点,后续位移才不会叠加跳变 */
      _vbSetThumbTop(_vbPendRatio*_vbRange);
      edBody.scrollTop=_vbPendRatio*_vbOver;
      _vbPendTap=false;
      if(!_vbBeginDrag(e.clientY,null)){
        document.removeEventListener('pointermove',_vbOnMove,{passive:false});
        return;
      }
    }else{
      if(e.cancelable)e.preventDefault();
      return;
    }
  }
  if(!_vbDragging)return;
  _vbMoveY=e.clientY;
  if(e.cancelable)e.preventDefault();
  /* 同理不用 rAF:pointermove 已经是逐帧事件,直接应用位移等价于"滑块粘在手指上" */
  _vbApplyDrag();
}
function _vbOnUp(){
  if(_vbDragging){
    _vbDragging=false;
    if(_vbThumb)_vbThumb.classList.remove('dragging');
    document.removeEventListener('pointermove',_vbOnMove,{passive:false});
    document.removeEventListener('pointerup',_vbOnUp,{passive:true});
    document.removeEventListener('pointercancel',_vbOnUp,{passive:true});
  }
  /* 收尾对齐一次,避免残留半帧误差 */
  if(_vbMeasured)_vbPaint();
}
/* 只按下没拖:松手时平滑滚过去 */
function _vbOnTapUp(){
  document.removeEventListener('pointermove',_vbOnMove,{passive:false});
  document.removeEventListener('pointerup',_vbOnTapUp,{passive:true});
  document.removeEventListener('pointercancel',_vbOnTapUp,{passive:true});
  var wasTap=_vbPendTap&&!_vbDragging;
  _vbPendTap=false;
  if(wasTap)_vbSmoothTo(_vbPendRatio*_vbOver);
}
/* 轨道按下:只做"待定",不立刻跳;
   按住不动就是一次点击(松手平滑滚),一动就升级为拖拽 */
function _vbOnTrack(e){
  if(!_vbEl||!edBody||!_vbThumb)return;
  if(e.target===_vbThumb)return;
  if(!_vbMeasured)_vbMeasure();
  if(!_vbRange)return;
  /* 把按压点换算到"胶囊静止基准 + 位移"的坐标系里。
     胶囊基准在轨道内的偏移 = 滑块基准(文档坐标) - 轨道顶部(文档坐标),
     这样和 CSS 里 padding / top 怎么写都无关 */
  var originInTrack=(_vbThumbDocTop-_vbTrackTop);
  var pressDoc=e.clientY+(window.scrollY||0);
  var pressInTrack=pressDoc-_vbTrackTop;
  /* 按"滑块中心对准按压点"换算,比按按压点顶端换算更符合直觉 */
  var ratio=(pressInTrack-originInTrack-_vbTh/2)/Math.max(1,_vbRange);
  if(ratio<0)ratio=0;
  else if(ratio>1)ratio=1;
  _vbPendTap=true;
  _vbPendRatio=ratio;
  _vbPendY=e.clientY;
  document.addEventListener('pointermove',_vbOnMove,{passive:false});
  document.addEventListener('pointerup',_vbOnTapUp,{passive:true});
  document.addEventListener('pointercancel',_vbOnTapUp,{passive:true});
  /* 无条件阻止默认:touch 上不阻止会拉起原生文本选择 */
  e.preventDefault();
  e.stopPropagation();
}
/* @endregion */

/* @region 与快速定位按钮的避让 */
/* 目标:滚动胶囊滚到快速定位按钮所在高度时,按钮主动上移或下移让开,滚离后回原位。
   策略(固定,设置页的"共存"开关已按要求移除):
     - 首选上下就近让位(移动端与宽屏一致);
     - 两侧都放不下时才隐藏按钮(最后的手段);
     - 宽屏不再无条件隐藏 —— 旧版 _vbWide() 直接短路,横向躲不开就藏,
       用户看到的现象恰恰是"没有避让"。

   判据取向:只要滑块与按钮有任何重叠就让位,不留"接近但不算相交"的容差。

   ── 3.0.0 的实现要点 ─────────────────────────────────────────────
   A. 基准用"布局坐标"(offsetTop 链),不用 rect:
      rect 受 transform / transition 影响,旧版"rect - 当前位移"在 180ms
      过渡期量到的是半路位置,让位量必然算小。新版基准恒定且可信。
   B. 几何缓存可失效、可重建:
      MutationObserver(按钮及容器的 class/style) + ResizeObserver +
      定时兜底 + EditorScrollbar.avoid() 显式刷新。
   C. 位移写入"写入即校验":
      写完在下一帧回量按钮的实际位置,对不上就换通道重写
      (自定义属性 → translate → transform),彻底消除"写了没反应"。
   D. 水平判定用真实几何相交,不再用"距右边缘 80px"的经验阈值。 */

function _vbQuickBtn(){
  if(typeof quickScrollBtn!=='undefined'&&quickScrollBtn)return quickScrollBtn;
  return document.getElementById('quickScrollBtn');
}
/* 诊断位:真机出问题时读 btn.dataset.avoid 就知道卡在哪一档判断上 */
function _vbTag(btn,t){try{if(btn)btn.dataset.avoid=t;}catch(e){}}

/* 刷新按钮几何缓存。返回是否拿到了可用几何。 */
function _vbRefreshBtn(){
  var btn=_vbQuickBtn();
  _vbBtn=btn;
  _vbBtnStale=false;
  if(!btn)return false;
  /* 可见性判定:display:none / visibility:hidden / opacity:0 / 尺寸为 0 */
  var cs=null;
  try{cs=getComputedStyle(btn);}catch(e){}
  var invisible=!cs||cs.display==='none'||cs.visibility==='hidden'||
    parseFloat(cs.opacity)===0||!btn.offsetWidth||!btn.offsetHeight;
  if(invisible){
    /* 按钮此刻不可见:清掉一切让位状态,并保持"需要重测"标记,
       等它重新出现时立刻能拿到几何 —— 这正是旧版永久失效的死锁点 */
    _vbBtnVisible=false;
    _vbRestore();
    return false;
  }
  _vbBtnVisible=true;
  _vbBtnBaseTop=_vbDocTop(btn);
  _vbBtnBaseBottom=_vbBtnBaseTop+(btn.offsetHeight||0);
  _vbBtnBaseLeft=_vbDocLeft(btn);
  _vbBtnBaseRight=_vbBtnBaseLeft+(btn.offsetWidth||0);
  return true;
}

/* 滑块当前可视区间(文档坐标) */
function _vbThumbBand(){
  var top=_vbThumbDocTop+_vbThumbTop;
  return {top:top,bottom:top+_vbTh};
}
/* 水平是否同处一条竖带 */
function _vbSameBand(){
  var tl=_vbDocLeft(_vbThumb);
  if(tl===null)return false;
  var tr=tl+(_vbThumb.offsetWidth||0);
  /* 竖带相交即认为同带;留 1px 容差吸收 offset 取整误差 */
  return !(tr+1<=_vbBtnBaseLeft||tl>=_vbBtnBaseRight+1);
}
/* 纯函数:算让位量(px)。就近优先;两侧都不可行返回 null,表示只能隐藏按钮 */
function _vbCalcShift(thTop,thBot,bTop,bBot,trackTop,trackH,gap,safe){
  var trackBot=trackTop+trackH;
  var upShift=thTop-gap-bBot;
  var downShift=thBot+gap-bTop;
  var canUp=(bTop+upShift)>=trackTop+safe;
  var canDown=(bBot+downShift)<=trackBot-safe;
  if(canUp&&canDown)return Math.abs(upShift)<=Math.abs(downShift)?upShift:downShift;
  if(canUp)return upShift;
  if(canDown)return downShift;
  return null;
}

/* 位移写入:多通道 + 写入即校验 -------------------------------------- */
var _VB_MODE_LIST=['var','translate','transform'];
/* 测量窗口用的类:写位移期间临时关掉过渡,让回量到的位置是终值而不是"半路" */
var _VB_MEASURE_CLS='qs-avoid-measure';
function _vbClearOffset(){
  var btn=_vbBtn;
  _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
  try{
    if(btn){
      btn.style.removeProperty('--qs-shift');
      btn.style.removeProperty('translate');
      btn.classList.remove('qs-bar-shift');
      if(_vbSavedTransform!==null){
        btn.style.transform=_vbSavedTransform;
        _vbSavedTransform=null;
      }
    }
  }catch(e){}
  _vbSelfWrite--;
  _vbOffset=0;
}
/* 按当前通道写入位移 */
function _vbWriteOffset(dy){
  var btn=_vbBtn;
  if(!btn)return;
  _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
  try{
    if(_vbOffsetMode==='var'){
      /* 兼容既有契约:--qs-shift + .qs-bar-shift */
      btn.style.setProperty('--qs-shift',dy+'px');
      btn.classList.add('qs-bar-shift');
    }else if(_vbOffsetMode==='translate'){
      /* translate 是独立于 transform 的属性,不和组件自己的
         滑入滑出 transform 抢同一个通道 —— 这是最稳的落点 */
      btn.style.translate='0 '+dy+'px';
    }else if(_vbOffsetMode==='transform'){
      /* 兜底:会覆盖组件自己的 transform,只在没有更好的通道时用 */
      if(_vbSavedTransform===null)_vbSavedTransform=btn.style.transform||'';
      var prev=_vbSavedTransform;
      btn.style.transform=(prev?prev+' ':'')+'translateY('+dy+'px)';
    }
  }catch(e){}
  _vbSelfWrite--;
  _vbOffset=dy;
}
/* 进入测量窗口:关掉过渡,让回量到的是终值。
   返回 true 表示窗口生效(可以信任随后的即时测量) */
function _vbEnterMeasure(btn){
  _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
  try{btn.classList.add(_VB_MEASURE_CLS);}catch(e){}
  _vbSelfWrite--;
  var ok=false;
  try{
    var cs=getComputedStyle(btn);
    var dur=(cs.transitionDuration||'0s').split(',')[0].trim();
    var prop=(cs.transitionProperty||'none').split(',')[0].trim();
    ok=(parseFloat(dur)===0)||(prop==='none');
  }catch(e){ok=false;}
  return ok;
}
function _vbExitMeasure(btn){
  _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
  try{btn.classList.remove(_VB_MEASURE_CLS);}catch(e){}
  _vbSelfWrite--;
}
/* 写入后回量实际位置:位移没生效(例如 CSS 不消费该变量)就换通道重写。
   这一步把"我以为我写进去了"变成"我验证过它真的动了" */
function _vbScheduleProbe(dy){
  if(_vbOffsetProbe)clearTimeout(_vbOffsetProbe);
  _vbOffsetProbe=setTimeout(function(){
    _vbOffsetProbe=0;
    if(_vbOffset!==dy)return;          /* 期间又变了,本次校验作废 */
    var btn=_vbBtn;
    if(!btn)return;
    var r=btn.getBoundingClientRect();
    var dTop=r.top-_vbRectBeforeTop;
    /* 这里只校验纵向:横向位移可能来自按钮自己的滑入滑出动画,
       拿它当判据会把好通道误判成坏通道(实测滑入动画导致误切换) */
    if(Math.abs(dTop-dy)<=1.5)return;
    _vbFallbackMode(dy);
  },320);
}
/* 当前通道把按钮横向位置带偏了(例如旧 CSS 契约用 transform 覆盖了
   组件自己的 transform):立刻换下一条通道 */
function _vbFallbackMode(dy){
  var idx=_VB_MODE_LIST.indexOf(_vbOffsetMode);
  if(idx<0||idx>=_VB_MODE_LIST.length-1)return;
  _vbClearOffset();
  _vbOffsetMode=_VB_MODE_LIST[idx+1];
  _vbModeVerified=false;
  _vbApplyOffset(dy);
}
function _vbApplyOffset(dy){
  var btn=_vbBtn;
  if(!btn)return;
  if(_vbModeVerified){
    /* 通道已验证过:直接写,回退到延迟校验兜底 */
    var r0=btn.getBoundingClientRect();
    _vbRectBeforeTop=r0.top;
    _vbRectBeforeLeft=r0.left;
    _vbWriteOffset(dy);
    _vbScheduleProbe(dy);
    return;
  }
  /* 第一次使用某条通道时,进测量窗口做精确校验:
     过渡会让 rect 停在半路,量出来的位移是"动画进行中"的值,
     既会误判好通道,也会漏掉"两处 CSS 重复消费同一变量"造成的双倍位移 */
  var measured=_vbEnterMeasure(btn);
  var r0=btn.getBoundingClientRect();
  _vbRectBeforeTop=r0.top;
  _vbRectBeforeLeft=r0.left;
  _vbWriteOffset(dy);
  var r1=btn.getBoundingClientRect();
  var dTop=r1.top-r0.top;
  var dLeft=r1.left-r0.left;
  if(measured){
    /* 窗口生效:回量到的就是终值,可以立刻下结论 */
    _vbExitMeasure(btn);
    if(Math.abs(dLeft)>2){
      /* 横向被带偏:这条通道吃掉了组件自己的 transform */
      _vbFallbackMode(dy);
      return;
    }
    if(Math.abs(dTop-dy)>1.5){
      /* 纵向没到位(或被重复放大):换下一条通道 */
      _vbFallbackMode(dy);
      return;
    }
    _vbModeVerified=true;
    return;
  }
  _vbExitMeasure(btn);
  /* 窗口没生效(CSS 里没有 .qs-avoid-measure):退回两段式校验 */
  if(Math.abs(dLeft)>2){
    _vbFallbackMode(dy);
    return;
  }
  _vbScheduleProbe(dy);
}
/* 设置目标位移(px,向上为负) */
function _vbSetOffset(dy){
  dy=Math.round(dy||0);
  if(dy===0){
    if(_vbOffset!==0)_vbClearOffset();
    return;
  }
  if(_vbOffset===dy)return;
  _vbApplyOffset(dy);
}
/* 复位:按钮回到原始位置,并解除隐藏 */
function _vbRestore(){
  var btn=_vbBtn;
  _vbAvoiding=false;
  if(_vbOffset!==0)_vbClearOffset();
  if(_vbHidden&&btn){
    _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
    try{btn.classList.remove('qs-bar-hide');}catch(e){}
    _vbSelfWrite--;
    _vbHidden=false;
  }
}

/* 避让决策:每帧可调,内部幂等(状态不变就不写 DOM) */
function _vbAvoidDecision(){
  var btn=_vbBtn;
  if(!btn||!_vbEl||!_vbThumb)return;
  if(_vbEl.style.display==='none'||!_vbRange||!_vbTh){_vbRestore();_vbTag(btn,'bar-off');return;}
  if(!_vbBtnVisible){_vbRestore();_vbTag(btn,'btn-hidden');return;}

  /* 垂直重叠:用按钮"未被让位时"的基准带判定。
     用基准带而不是当前位置,是为了避免"挪开 → 不重叠 → 复位 → 又重叠"的抖动 */
  var band=_vbThumbBand();
  var overlap=(band.bottom>_vbBtnBaseTop)&&(band.top<_vbBtnBaseBottom);
  if(!overlap&&_vbAvoiding){
    /* 滞回:滑块只是刚刚离开基准带时,保持让位,避免边界来回跳 */
    overlap=(band.bottom>_vbBtnBaseTop-_VB_HYST)&&(band.top<_vbBtnBaseBottom+_VB_HYST);
  }
  if(!overlap){_vbRestore();_vbTag(btn,'v-skip');return;}

  /* 水平:两者必须同处右边缘竖带 */
  if(!_vbSameBand()){_vbRestore();_vbTag(btn,'h-skip');return;}

  var shift=_vbCalcShift(band.top,band.bottom,_vbBtnBaseTop,_vbBtnBaseBottom,
                         _vbTrackTop,_vbTrackH,_VB_GAP,_VB_SAFE);
  if(shift===null){
    /* 上下都放不下:最后的手段才是隐藏 */
    _vbSetOffset(0);
    _vbAvoiding=false;
    if(!_vbHidden){
      _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
      try{btn.classList.add('qs-bar-hide');}catch(e){}
      _vbSelfWrite--;
      _vbHidden=true;
    }
    _vbTag(btn,'hidden');
    return;
  }
  if(_vbHidden){
    _vbSelfWrite++;
  _vbLastSelfWrite=Date.now();
    try{btn.classList.remove('qs-bar-hide');}catch(e){}
    _vbSelfWrite--;
    _vbHidden=false;
  }
  _vbAvoiding=true;
  _vbSetOffset(shift);
  _vbTag(btn,'shifted');
}
/* @endregion */

/* @region 事件绑定与导出 */
function _vbBind(){
  if(_vbBound||!edBody||!_vbEl)return;
  _vbBound=true;
  /* 滚动只贴一次位置,不做任何布局读 */
  _vbOn(edBody,'scroll',function(){
    /* 拖拽中必须忽略 scroll:_vbApplyDrag 已经把滑块按手指位置摆好了,
       而写 scrollTop 会触发这个回调,若这里再按"内容位置"反算一次滑块,
       就会把滑块从手指底下拽走 —— 快速拖动时表现为"脱离" */
    if(_vbDragging)return;
    _vbSchedulePaint();
  },{passive:true});
  /* 轨道与滑块都要能吃 pointerdown:滑块的那个必须能 preventDefault,
     否则触摸拖拽会被浏览器的滚动手势接管 */
  _vbOn(_vbEl,'pointerdown',_vbOnTrack,{passive:false});
  _vbOn(_vbThumb,'pointerdown',_vbOnDown,{passive:false});
  _vbOn(window,'resize',function(){_vbMeasure();_vbPaint();});
  /* 兜底收尾:页签切走、窗口失焦、应用锁遮罩弹出等情形下 pointerup 可能永远不来 */
  _vbOn(window,'blur',function(){_vbStopAnim();if(_vbDragging)_vbOnUp();});
  _vbOn(document,'visibilitychange',function(){if(document.hidden&&_vbDragging)_vbOnUp();});
  /* 字体就绪后行高会变,content 高度随之变化,重量一次 */
  if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){_vbMeasure();_vbPaint();});

  /* 按钮几何的失效与重建 -------------------------------------------
     旧版把按钮几何缓存成"一次性",按钮一旦不可见(缓存建立之前)
     就永远不会被重新测量,避让从此失效。新版用观察器把"过期"这件事
     变成显式事件:属性变化、尺寸变化、定时兜底,三条路都能纠正状态 */
  if(typeof MutationObserver!=='undefined'){
    var btn=_vbQuickBtn();
    var mo=new MutationObserver(function(){
      if(_vbSelfWrite)return;
      /* 自己刚写进去的位移/类名不算"外部变化",否则会自激:
         写一次 → 观察器触发 → 重测 → 再写一次 … */
      if(Date.now()-_vbLastSelfWrite<400)return;
      _vbBtnStale=true;
      if(_vbMeasured){_vbRefreshBtn();_vbAvoidDecision();}
    });
    if(btn){
      try{
        mo.observe(btn,{attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
      }catch(e){}
    }
    /* 容器上的 class 变化同样会影响按钮(例如整屏遮罩、编辑器展开收起) */
    try{
      if(edBody&&edBody.parentElement){
        mo.observe(edBody.parentElement,{attributes:true,subtree:true,
          attributeFilter:['class','style','hidden','aria-hidden']});
      }
    }catch(e){}
  }
  if(typeof ResizeObserver!=='undefined'){
    try{
      var ro=new ResizeObserver(function(){
        _vbBtnStale=true;
        if(_vbMeasured){_vbRefreshBtn();_vbAvoidDecision();}
      });
      if(_vbBtn)ro.observe(_vbBtn);
      ro.observe(edBody);
    }catch(e){}
  }
  /* 定时兜底:动画类显隐(纯 CSS keyframes)不会触发属性变更,
     这里每 400ms 兜一次,保证"按钮出现了但没人通知"这种情况也能自愈 */
  if(!_vbBtnTimer){
    _vbBtnTimer=setInterval(function(){
      if(document.hidden)return;
      _vbBtnStale=true;
      if(_vbMeasured){_vbRefreshBtn();_vbAvoidDecision();}
    },400);
  }
}

function editorScrollbarSync(){
  if(!_vbEl)_vbMake();
  if(!_vbEl)return;
  _vbBind();
  _vbMeasure();
  _vbPaint();
}
/* 输入路径上的"合并版 sync":fitContent 每改一次高度都会调它,
   用 rAF 合并成每帧最多一次 measure —— 否则打字时每个字符都要读一次
   clientHeight/scrollHeight,输入会明显发涩 */
function editorScrollbarSyncSoon(){
  if(_vbSyncRaf||_vbSyncTimer)return;
  _vbSyncRaf=requestAnimationFrame(function(){
    _vbSyncRaf=0;
    if(_vbSyncTimer){clearTimeout(_vbSyncTimer);_vbSyncTimer=0;}
    editorScrollbarSync();
  });
  /* 兜底:本环境与部分 WebView 在合成阶段会推迟 rAF,
     不给兜底就会出现"输入后滚动条不更新" */
  _vbSyncTimer=setTimeout(function(){
    _vbSyncTimer=0;
    if(_vbSyncRaf){try{cancelAnimationFrame(_vbSyncRaf);}catch(_){}_vbSyncRaf=0;}
    editorScrollbarSync();
  },80);
}
/* 只贴位置的合并版:光标校正里已经改过 scrollTop,高度没变,
   补一次 paint 即可,不必重新量尺寸 */
function editorScrollbarPaintSoon(){
  _vbSchedulePaint();
}
/* smoothTo 对外暴露:快速定位按钮也需要同一套缓动 */
window.EditorScrollbar={
  sync:editorScrollbarSync,
  syncSoon:editorScrollbarSyncSoon,
  paintSoon:editorScrollbarPaintSoon,
  /* 快速定位按钮位置/显隐变化后调用:强制重测几何并立即重判避让 */
  avoid:function(){
    _vbBtnStale=true;
    _vbRefreshBtn();
    _vbAvoidDecision();
  },
  /* 强制整体重算(布局变化、字体加载完成等) */
  refresh:function(){editorScrollbarSync();},
  smoothTo:_vbSmoothTo,
  /* 是否正在做平滑滚动:智能滚动据此避免在动画中途再发指令(会互相打断) */
  isAnimating:function(){return _vbAnimating;},
  /* 手动指定位移通道:var(自定义属性)/translate/transform/auto。
     真机上若某个通道被别的样式覆盖,可用它强制切换 */
  setOffsetMode:function(mode){
    if(mode==='auto')mode='var';
    if(_VB_MODE_LIST.indexOf(mode)<0)return _vbOffsetMode;
    _vbOffsetMode=mode;
    if(_vbOffset){var d=_vbOffset;_vbClearOffset();_vbApplyOffset(d);}
    return _vbOffsetMode;
  },
  getOffsetMode:function(){return _vbOffsetMode;},
  /* 诊断快照:避让判定用到的全部数值,真机/预览排查时直接看这个 */
  debug:function(){
    var band=_vbThumbBand();
    return {
      ch:_vbCh,sh:_vbSh,over:_vbOver,range:_vbRange,
      thumbH:_vbTh,thumbTop:_vbThumbTop,thumbBand:{top:band.top,bottom:band.bottom},
      trackTop:_vbTrackTop,trackH:_vbTrackH,pad:_VB_PAD,
      btnTop:_vbBtnBaseTop,btnBottom:_vbBtnBaseBottom,
      btnLeft:_vbBtnBaseLeft,btnRight:_vbBtnBaseRight,
      btnVisible:_vbBtnVisible,btnStale:_vbBtnStale,
      overlap:(band.bottom>_vbBtnBaseTop)&&(band.top<_vbBtnBaseBottom),
      sameBand:_vbBtnVisible?_vbSameBand():false,
      /* 按钮基准带是否落在轨道可达范围内:false 就说明"滑块根本滚不到按钮",
         这是"没有避让效果"最常见的另一种解释 */
      reachable:_vbBtnVisible?(_vbBtnBaseBottom>_vbTrackTop&&_vbBtnBaseTop<_vbTrackTop+_vbTrackH):false,
      avoiding:_vbAvoiding,hidden:_vbHidden,
      offset:_vbOffset,offsetMode:_vbOffsetMode,
      w:innerWidth
    };
  }
};
(function(){
  if(!edBody)return;
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',editorScrollbarSync);
  }else{
    editorScrollbarSync();
  }
})();
/* @endregion */
