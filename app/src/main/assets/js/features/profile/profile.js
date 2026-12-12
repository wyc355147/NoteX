/*
* @file       js/features/profile/profile.js
* @description 我的页面：头像昵称、概览统计与数据统计
* @version     2.10.1
*/
'use strict';
/* @region 模块说明 */
/* 我的页面只承担两件事:
   1) 身份:头像与昵称的展示与编辑;
   2) 只读统计:概览与多维统计(窄屏与身份区同页,宽屏为右栏);
   导入导出、清空数据等写操作一律留在设置面板(数据分类),本模块不触碰笔记库,
   唯一写操作是用 store 保存身份资料本身;
   版式与设置面板对齐:头部同 .set-nav-head,行同 .set-nav-item,
   移动端单列纵向流,>=900px 采用项目既有的"左栏 + 主区"两栏 */
/* @endregion */

/* @region 资料存储 */
const PROFILE_KEY='profile';
const PROFILE_NAME_MAX=12;
const PROFILE_DEFAULT_NAME='笔记用户';
/* 头像压缩参数:320px 边长足够 64px 容器在 3x 屏下清晰;
   头像本体存 IndexedDB(js/core/assetDB.js),localStorage 只留一个资产 ID,
   身份资料因此始终是几十字节的小对象,不会随图片变大 */
const PROFILE_AVATAR_EDGE=320;
const PROFILE_AVATAR_QUALITY=0.86;
const PROFILE_PICK_TIMEOUT=60000;
let meProfile={name:PROFILE_DEFAULT_NAME,avatarId:'',legacyAvatar:''};

/* 昵称规整:压缩连续空白、去首尾空格、按码点截断,
   避免 emoji/组合字被切成半个字符;空串回落到默认昵称 */
function _meNormalizeName(raw){
var s=String(raw==null?'':raw).replace(/\s+/g,' ').trim();
var chars=Array.from(s);
if(chars.length>PROFILE_NAME_MAX)chars=chars.slice(0,PROFILE_NAME_MAX);
s=chars.join('').trim();
return s||PROFILE_DEFAULT_NAME;
}
/* 头像只接受本模块生成的 data URL,防止外部字符串被塞进 img src */
function _meValidAvatar(src){
return typeof src==='string'&&/^data:image\/(png|jpeg|webp);base64,/i.test(src);
}
function _meLoadProfile(){
var raw=null;
try{raw=store.get(PROFILE_KEY,null);}catch(e){raw=null;}
meProfile.avatarId='';
meProfile.legacyAvatar='';
if(raw&&typeof raw==='object'){
meProfile.name=_meNormalizeName(raw.name);
meProfile.avatarId=typeof raw.avatarId==='string'?raw.avatarId:'';
/* 旧版把头像 data URL 直接塞在这里:读取时迁移进资源库,
   成功后清掉大字段,避免身份资料长期背着几百 KB */
if(!meProfile.avatarId&&_meValidAvatar(raw.avatar)){
meProfile.legacyAvatar=raw.avatar;
_meMigrateLegacyAvatar(raw.avatar);
}
}else{
meProfile.name=PROFILE_DEFAULT_NAME;
}
}
/* 旧头像迁移:写入资源库并改写为 avatarId;资源库不可用时保留 data URL 兜底渲染 */
function _meMigrateLegacyAvatar(dataUrl){
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.put!=='function')return;
AssetDB.put(dataUrl,{owner:'profile',mime:'image/jpeg'}).then(function(rec){
if(!rec||!rec.id)return;
meProfile.avatarId=rec.id;
meProfile.legacyAvatar='';
_mePersist();
_meSync();
}).catch(function(){});
}
function _mePersist(){
try{store.set(PROFILE_KEY,{name:meProfile.name,avatarId:meProfile.avatarId});}catch(e){}
}
/* 当前可用于渲染的头像地址:资源库缓存命中则同步返回,否则空串(异步补齐) */
function _meAvatarURL(){
if(meProfile.avatarId&&typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.cachedURL==='function'){
var hit=AssetDB.cachedURL(meProfile.avatarId);
if(hit)return hit;
}
return '';
}
/* @endregion */

/* @region 头像渲染 */
/* 未设置头像时统一使用 icons.js 的 user 图标:
   它是"用户身份"的通用符号,不随昵称变化,颜色只由容器令牌决定 */
function _meSetAvatarImg(el,url){
if(!el||!url)return;
/* 地址未变时不重建 <img>:重设同一个 blob 地址会触发一次重新解码,
   改名等次要同步就可能出现头像闪一下 */
var cur=el.querySelector('img');
if(cur&&cur.getAttribute('src')===url){
el.classList.add('has-img');
return;
}
el.innerHTML='<img src="'+url+'" alt="" decoding="async">';
el.classList.add('has-img');
}
function _meAvatarMark(el){
if(!el)return;
if(meProfile.legacyAvatar){
/* 资源库不可用时的兜底:直接渲染内联地址 */
_meSetAvatarImg(el,meProfile.legacyAvatar);
return;
}
if(meProfile.avatarId){
var hit=_meAvatarURL();
if(hit){_meSetAvatarImg(el,hit);return;}
/* 未命中缓存:先占位,再异步取对象地址补上,避免侧栏头像空一帧 */
el.innerHTML='<span data-ico="user"></span>';
el.classList.remove('has-img');
if(typeof fillIcons==='function')fillIcons(el);
var want=meProfile.avatarId;
if(typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.getURL==='function'){
AssetDB.getURL(want).then(function(url){
if(!url)return;
if(meProfile.avatarId!==want)return;
_meSetAvatarImg(el,url);
}).catch(function(){});
}
return;
}
el.innerHTML='<span data-ico="user"></span>';
el.classList.remove('has-img');
if(typeof fillIcons==='function')fillIcons(el);
}
/* @endregion */

/* @region 头像选择 */
/* 双通道策略与 js/features/backup/backupImport.js 一致:
   原生 webapp.pickfile + gainfile 优先,原生接口缺失或抛错时回落 input[type=file] */
function _meHasPicker(){
return typeof webapp!=='undefined'&&webapp&&
typeof webapp.pickfile==='function'&&typeof webapp.gainfile==='function';
}
function _meReadNative(path){
try{var b64=webapp.gainfile(path);return b64?('data:image/jpeg;base64,'+b64):'';}catch(e){return '';}
}
/* 等比缩放并转 JPEG:JPEG 无透明通道,先铺白底,避免 PNG 透明区在深色主题下变黑 */
function _meDownscale(src,edge,quality){
return new Promise(function(res){
var img=new Image();
img.onload=function(){
try{
var w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
if(!w||!h){res('');return;}
var scale=Math.min(1,edge/Math.max(w,h));
var cw=Math.max(1,Math.round(w*scale)),ch=Math.max(1,Math.round(h*scale));
var cv=document.createElement('canvas');
cv.width=cw;cv.height=ch;
var cx=cv.getContext('2d');
cx.fillStyle='#FFFFFF';
cx.fillRect(0,0,cw,ch);
cx.drawImage(img,0,0,cw,ch);
res(cv.toDataURL('image/jpeg',quality));
}catch(e){res('');}
};
img.onerror=function(){res('');};
img.src=src;
});
}
/* 应用头像:返回 Promise<boolean>,true 表示已成功落库并同步到所有头像位。
   返回值供引导流程(js/features/onboarding/onboarding.js)使用:
   引导里的头像按钮需要知道"选完/取消"以恢复自身层级,不能靠轮询 DOM */
function _meApplyAvatar(dataUrl){
if(!/^data:image\//i.test(String(dataUrl||'')))return Promise.resolve(false);
return _meDownscale(dataUrl,PROFILE_AVATAR_EDGE,PROFILE_AVATAR_QUALITY).then(function(jpeg){
if(!jpeg){toast('这张图片无法读取');return false;}
/* 先落资源库拿到稳定 ID,再写回身份资料;旧头像顺带清理,避免库里堆垃圾 */
var prev=meProfile.avatarId;
if(typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.put==='function'){
return AssetDB.put(jpeg,{owner:'profile',mime:'image/jpeg'}).then(function(rec){
if(!rec||!rec.id){toast('头像保存失败');return false;}
meProfile.avatarId=rec.id;
meProfile.legacyAvatar='';
_mePersist();
_meSync();
if(prev&&prev!==rec.id&&typeof AssetDB.remove==='function')AssetDB.remove(prev);
toast('头像已更新');
return true;
}).catch(function(){toast('头像保存失败');return false;});
}
/* 资源库不可用:退回内联地址,保证功能不中断 */
meProfile.legacyAvatar=jpeg;
meProfile.avatarId='';
_mePersist();
_meSync();
toast('头像已更新');
return true;
});
}
/* 选择头像:返回 Promise<boolean>,true 表示新头像已落库。
   三条通道(相册插件 / 原生 pickfile / input[type=file])都必须能准确收尾,
   因为引导流程要在选择结束时恢复自身层级(body.ob-pick),不能留下悬空状态:
   - 相册插件:pick() 取消时 resolve 空数组,收尾点明确;
   - 原生 pickfile:回调只在选中时触发,取消靠窗口 focus 兜底;
   - input[type=file]:change 未触发即视为取消,同样由 focus 兜底。
   选图前置权限:相册插件与原生 pickfile 都依赖存储权限读取图片,
   而首次启动的权限申请要等引导页退场才触发,引导内选图时权限还没申请过。
   故三条通道统一在打开选择器前 requestStoragePermIfNeeded(),
   未授权则 guideStoragePerm('avatar' 场景文案)并 fin(false),不再打开空选择器。 */
function _mePickAvatar(){
return new Promise(function(settle){
var done=false;
function fin(ok){
if(done)return;
done=true;
settle(!!ok);
}
/* 取消兜底:选择器关闭后窗口重新获得焦点,800ms 后仍未收尾就按取消处理;
   800ms 是给"选中即开始解码"留的余量,避免把成功的应用误判成取消 */
function armCancelGuard(){
function onFocus(){
setTimeout(function(){fin(false);},800);
}
if(window.addEventListener)window.addEventListener('focus',onFocus,{once:true});
}
/* 首选相册选择器插件(plugins/albumPicker.js):
   应用内即可按文件夹/日期浏览全部相册并预览,比系统文件管理器更直观;
   插件缺失或当前环境不支持时,仍走原生 pickfile 与 input[type=file] 双通道 */
/* 权限门:权限模块缺失(浏览器调试)时直接放行,保持原有能力;
   否则先确保存储权限,被拒则引导设置并收尾,授权后才打开选择器 */
if(typeof requestStoragePermIfNeeded!=='function'){
openPicker();
return;
}
requestStoragePermIfNeeded().then(function(perm){
if(!perm.granted){
if(typeof guideStoragePerm==='function')guideStoragePerm(perm.neverAsk,'avatar');
fin(false);
return;
}
openPicker();
}).catch(function(){openPicker();});
function openPicker(){
var ap=(typeof BaiyunStudio!=='undefined'&&BaiyunStudio.AlbumPicker)?BaiyunStudio.AlbumPicker:null;
if(ap&&typeof ap.pick==='function'&&typeof ap.isSupported==='function'&&ap.isSupported()){
ap.pick({max:1,title:'选择头像'}).then(function(paths){
if(!paths||!paths.length){fin(false);return;}
ap.toDataURL(paths[0],{edge:640,quality:0.9}).then(function(data){
if(!data){toast('读取图片失败');fin(false);return;}
_meApplyAvatar(data).then(fin);
});
}).catch(function(){fin(false);});
return;
}
if(_meHasPicker()){
armCancelGuard();
var cbName='__meAvaCb_'+Date.now();
var timer=setTimeout(function(){
try{delete window[cbName];}catch(e){}
_mePickAvatarByInput(fin);
},PROFILE_PICK_TIMEOUT);
window[cbName]=function(selectedPath){
clearTimeout(timer);
try{delete window[cbName];}catch(e){}
if(!selectedPath){fin(false);return;}
var data=_meReadNative(selectedPath);
if(!data){toast('读取图片失败');fin(false);return;}
_meApplyAvatar(data).then(fin);
};
try{
webapp.pickfile('',cbName);
return;
}catch(e){
clearTimeout(timer);
try{delete window[cbName];}catch(e2){}
}
}
armCancelGuard();
_mePickAvatarByInput(fin);
}
});
}
let _meAvaInput=null;
/* onSettle 可选:选择/取消时回调一次,供上层(引导流程)恢复自身状态 */
function _mePickAvatarByInput(onSettle){
if(_meAvaInput){
try{if(_meAvaInput.parentNode)_meAvaInput.parentNode.removeChild(_meAvaInput);}catch(e){}
_meAvaInput=null;
}
var inp=document.createElement('input');
inp.type='file';
inp.accept='image/*';
inp.style.display='none';
document.body.appendChild(inp);
_meAvaInput=inp;
var settled=false;
function settleOnce(ok){
if(settled)return;
settled=true;
if(typeof onSettle==='function')onSettle(!!ok);
}
var cleanup=function(){
if(inp.parentNode)inp.parentNode.removeChild(inp);
if(_meAvaInput===inp)_meAvaInput=null;
};
inp.addEventListener('change',function(){
var f=inp.files&&inp.files[0];
cleanup();
if(!f){settleOnce(false);return;}
var fr=new FileReader();
fr.onload=function(){
var p=_meApplyAvatar(fr.result);
if(p&&typeof p.then==='function')p.then(settleOnce);
else settleOnce(false);
};
fr.onerror=function(){toast('读取图片失败');settleOnce(false);};
fr.readAsDataURL(f);
});
/* 用户取消系统选择器时不会触发 change,靠窗口重新获得焦点兜底清理 */
window.addEventListener('focus',function onFocus(){
setTimeout(function(){
if(inp.parentNode)cleanup();
window.removeEventListener('focus',onFocus);
settleOnce(false);
},400);
});
inp.click();
}
function _meResetAvatar(){
var prev=meProfile.avatarId;
if(!prev&&!meProfile.legacyAvatar)return;
meProfile.avatarId='';
meProfile.legacyAvatar='';
_mePersist();
_meSync();
if(prev&&typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.remove==='function')AssetDB.remove(prev);
toast('已恢复默认头像');
}
/* @endregion */

/* @region 页面骨架 */
function _meBuild(){
if(document.getElementById('meOverlay'))return;
var wrap=document.createElement('div');
wrap.className='me-overlay';
wrap.id='meOverlay';
wrap.setAttribute('aria-hidden','true');
wrap.innerHTML=
'<div class="me-main" role="dialog" aria-modal="true" aria-label="我的">'+
'<header class="me-head">'+
'<h2 class="me-title" id="meTitleMain">我的</h2>'+
'<button class="ibtn ripple" id="meSetBtn" type="button" title="设置" aria-label="设置"><span data-ico="gear"></span></button>'+
'<button class="ibtn ripple" id="meCloseBtn" type="button" title="关闭" aria-label="关闭"><span data-ico="x"></span></button>'+
'</header>'+
'<div class="me-cols">'+
'<aside class="me-left">'+
'<div class="me-person">'+
'<button class="me-ava ripple" id="meAvaBtn" type="button" aria-label="修改头像"></button>'+
'<button class="me-name ripple" id="meNameBtn" type="button" aria-label="修改昵称">'+
'<b id="meName"></b><span class="me-name-pen" data-ico="edit"></span>'+
'</button>'+
'</div>'+
'<div class="me-facts">'+
'<div class="me-fact"><b id="meFactWords">0</b><i>总字数</i></div>'+
'<div class="me-fact"><b id="meFactNotes">0</b><i>总篇数</i></div>'+
'</div>'+
'<div class="me-nav-lab">数据统计</div>'+
'<nav class="me-nav" id="meNav" aria-label="统计分区">'+
'<button class="me-nav-item ripple" type="button" data-target="st-summary">概览</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-habit">记录习惯</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-heat">活跃日历</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-trend">趋势</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-tags">标签分布</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-store">图片与存储</button>'+
'<button class="me-nav-item ripple" type="button" data-target="st-archive">归档状态</button>'+
'</nav>'+

'</aside>'+
'<section class="me-right" id="meStatsPage" aria-label="数据统计">'+
'<div class="me-right-body" id="meStatsBody"></div>'+
'</section>'+
'</div>'+
'</div>'+
'<div class="me-mask" id="meAvaMask"></div>'+
'<div class="me-sheet" id="meAvaSheet" role="dialog" aria-modal="true" aria-label="修改头像">'+
'<h3 class="me-sheet-t">修改头像</h3>'+
'<button class="btn ripple" id="meAvaPick" type="button">从相册选择</button>'+
'<button class="btn ripple" id="meAvaReset" type="button">恢复默认头像</button>'+
'<button class="btn ripple" id="meAvaCancel" type="button">取消</button>'+
'</div>'+
'<div class="me-mask" id="meNameMask"></div>'+
'<div class="me-sheet" id="meNameSheet" role="dialog" aria-modal="true" aria-label="修改昵称">'+
'<h3 class="me-sheet-t">修改昵称</h3>'+
'<input class="me-input" id="meNameInput" type="text" maxlength="24" autocomplete="off" spellcheck="false" placeholder="请输入昵称">'+
'<div class="me-sheet-acts">'+
'<button class="btn ripple" id="meNameCancel" type="button">取消</button>'+
'<button class="btn btn-accent ripple" id="meNameSave" type="button">保存</button>'+
'</div>'+
'</div>';
document.body.appendChild(wrap);
fillIcons(wrap);
_meBind();
}
/* @endregion */

/* @region 输入法避让 */
/* 边到边状态下键盘抬起只压缩"视觉视口",布局视口高度不变,
   底部弹层会整体落到键盘后面。这里把两者的差值写进 --me-kb,
   交给 CSS 把弹层上移;编辑期间同时退出边到边并同步状态栏配色,
   做法与 js/interaction/ime.js 的编辑器输入态保持一致 */
function _meKbPush(){
var ov=document.getElementById('meOverlay');
if(!ov)return;
var vv=window.visualViewport;
var kb=0;
if(vv){
var base=window.innerHeight||0;
kb=Math.round(base-(vv.height+(vv.offsetTop||0)));
}
if(!(kb>0))kb=0;
ov.style.setProperty('--me-kb',kb+'px');
}
function _meKbWatch(on){
var vv=window.visualViewport;
if(!vv)return;
if(on){
/* 先算一次,再挂监听:部分 ROM 在 focus 当帧就已改变视口尺寸 */
_meKbPush();
vv.addEventListener('resize',_meKbPush);
vv.addEventListener('scroll',_meKbPush);
}else{
vv.removeEventListener('resize',_meKbPush);
vv.removeEventListener('scroll',_meKbPush);
var ov=document.getElementById('meOverlay');
if(ov)ov.style.setProperty('--me-kb','0px');
}
}
function _meBarsInput(on){
if(typeof native==='undefined'||!native)return;
try{
if(on){
if(typeof native.setEdgeToEdge==='function')native.setEdgeToEdge(false);
if(typeof native.setInputBarsColor==='function'){
var c=getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
if(c)native.setInputBarsColor(c);
}
}else{
if(typeof native.setInputBarsColor==='function')native.setInputBarsColor(null);
if(typeof native.setEdgeToEdge==='function')native.setEdgeToEdge(true);
}
}catch(e){}
}
/* @endregion */

/* @region 页面交互 */
function openMePage(){
var ov=document.getElementById('meOverlay');
if(!ov)return;
ov.classList.add('open');
ov.setAttribute('aria-hidden','false');
/* 窄屏整页是一个滚动容器:每次进入都回到顶部,
   避免上次停在统计中段时,这次打开先看到半截卡片 */
var cols=ov.querySelector('.me-cols');
if(cols)_meResetScroll(cols);
/* 宽屏的滚动容器是右栏主体,同样回到顶部;
   左栏导航也可能被上次的自动滚动带偏,一并复位 —— 打开永远是第一屏 */
var rb=ov.querySelector('.me-right-body');
if(rb)_meResetScroll(rb);
var lf=ov.querySelector('.me-left');
if(lf)_meResetScroll(lf);
document.body.classList.add('me-open');
document.body.classList.remove('rail-open');
if(typeof closeSp==='function'){try{closeSp();}catch(e){}}
if(typeof blurActive==='function')blurActive();
_meSync();
/* 宽屏下统计主区常驻可见,因此进入页面即渲染一次;
   渲染走 stats.js 的缓存口径,重复调用不会重复计算字数 */
if(typeof renderStatsPage==='function')renderStatsPage();
/* 重置点击锁:上一次的平滑滚动锁不该影响这一次打开 */
_navLock=0;
/* 打开时先无条件点亮第一项:此刻布局可能还没稳定,
   依赖 rect 的判定会算不出结果,表现为"打开后没有任何高亮" */
var firstNav=ov.querySelector('#meNav .me-nav-item');
if(firstNav)_meNavOn(firstNav,false);
if(typeof _meNavSync==='function')_meNavSync(true);
}
function closeMePage(){
var ov=document.getElementById('meOverlay');
if(!ov)return;
ov.classList.remove('open');
ov.setAttribute('aria-hidden','true');
document.body.classList.remove('me-open');
_closeMeSheets();
/* 统计页的说明层/提示层/图表实例必须在关闭时一并收掉:
   它们是挂在 body 上的浮层与 window 上的定时器,页面藏起来后依然存在 */
if(window.StatsPage&&typeof window.StatsPage.cleanup==='function')window.StatsPage.cleanup();
if(typeof blurActive==='function')blurActive();
}
function openMeAvaSheet(){
var sh=document.getElementById('meAvaSheet'),mask=document.getElementById('meAvaMask');
if(!sh||!mask)return;
sh.classList.add('open');
mask.classList.add('open');
}
function closeMeAvaSheet(){
var sh=document.getElementById('meAvaSheet'),mask=document.getElementById('meAvaMask');
if(sh)sh.classList.remove('open');
if(mask)mask.classList.remove('open');
}
function openMeNameSheet(){
var sh=document.getElementById('meNameSheet'),mask=document.getElementById('meNameMask');
var inp=document.getElementById('meNameInput');
if(!sh||!mask||!inp)return;
inp.value=(meProfile.name===PROFILE_DEFAULT_NAME&&typeof t==='function')?t(PROFILE_DEFAULT_NAME):meProfile.name;
sh.classList.add('open');
mask.classList.add('open');
/* 等弹层位移完成后再聚焦,避免移动端键盘在动画过程中顶起布局 */
setTimeout(function(){
if(!sh.classList.contains('open'))return;
try{inp.focus();inp.select();}catch(e){}
setTimeout(_meKbPush,120);
},240);
}
function closeMeNameSheet(){
var sh=document.getElementById('meNameSheet'),mask=document.getElementById('meNameMask');
if(sh)sh.classList.remove('open');
if(mask)mask.classList.remove('open');
_meKbWatch(false);
_meBarsInput(false);
if(typeof blurActive==='function')blurActive();
}
function _closeMeSheets(){
closeMeAvaSheet();
closeMeNameSheet();
}
function _meCommitName(){
var inp=document.getElementById('meNameInput');
var raw=inp?inp.value:'';
if(typeof t==='function'&&raw===t(PROFILE_DEFAULT_NAME))raw=PROFILE_DEFAULT_NAME;
if(!String(raw||'').trim()){toast('昵称不能为空');return;}
meProfile.name=_meNormalizeName(raw);
_mePersist();
_meSync();
closeMeNameSheet();
toast('昵称已更新');
}
function _meBind(){
var ov=document.getElementById('meOverlay');
if(!ov)return;
_on(document.getElementById('meCloseBtn'),'click',closeMePage);
/* 左栏分区导航:点击把右栏滚动到对应分组(窄屏下左栏隐藏,自然不生效) */
var nav=document.getElementById('meNav');
if(nav){
    nav.addEventListener('click',function(e){
        var btn=e.target&&e.target.closest?e.target.closest('.me-nav-item'):null;
        if(!btn)return;
        var id=btn.getAttribute('data-target');
        var target=id?document.getElementById(id):null;
        var scroller=_meScroller();
        if(!target||!scroller)return;
        var top=target.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-8;
        /* 平滑滚动期间会连续触发 scroll,若不锁定就会一路扫过中间分组;
           先点亮目标项并锁 620ms,滚动结束再交回 scroll-spy */
        _navLock=Date.now()+620;
        _meNavOn(btn,true);
        _meScrollTo(scroller,top);
        setTimeout(function(){
            if(Date.now()>=_navLock)_meNavSync(true);
        },640);
    });
}
_on(document.getElementById('meSetBtn'),'click',function(){
closeMePage();
var b=document.getElementById('settingsBtn');
if(b)b.click();
});
/* 两个候选滚动容器都挂:窄屏整页滚、宽屏右栏滚,
   断点切换时不需要重绑,处理器内部再取当前生效的那个 */
var _meScrollPending=false;
function _meOnScroll(){
if(_meScrollPending)return;
_meScrollPending=true;
setTimeout(function(){
_meScrollPending=false;
if(Date.now()<_navLock)return;
_meNavSync(false);
},16);
}
var _scrollTargets=[ov.querySelector('.me-right-body'),ov.querySelector('.me-cols')];
for(var si=0;si<_scrollTargets.length;si++){
if(_scrollTargets[si])_scrollTargets[si].addEventListener('scroll',_meOnScroll,{passive:true});
}
/* 断点切换/旋转后,滚动容器与分组高度都会变,重新对齐一次 */
window.addEventListener('resize',function(){
if(!ov.classList.contains('open'))return;
_meNavSync(true);
});
_on(document.getElementById('meAvaBtn'),'click',openMeAvaSheet);
_on(document.getElementById('meNameBtn'),'click',openMeNameSheet);
_on(document.getElementById('meAvaMask'),'click',closeMeAvaSheet);
_on(document.getElementById('meNameMask'),'click',closeMeNameSheet);
_on(document.getElementById('meAvaCancel'),'click',closeMeAvaSheet);
_on(document.getElementById('meAvaPick'),'click',function(){
closeMeAvaSheet();
/* 先收起自身弹层再唤起系统选择器:部分 ROM 在选择器返回时会重建焦点,
   叠着弹层容易出现"回到页面仍是遮罩"的错觉 */
setTimeout(_mePickAvatar,120);
});
_on(document.getElementById('meAvaReset'),'click',function(){
closeMeAvaSheet();
_meResetAvatar();
});
_on(document.getElementById('meNameCancel'),'click',closeMeNameSheet);
_on(document.getElementById('meNameSave'),'click',_meCommitName);
_on(document.getElementById('meNameInput'),'keydown',function(e){
if(e.key==='Enter'){e.preventDefault();_meCommitName();}
});
var nameInput=document.getElementById('meNameInput');
_on(nameInput,'focus',function(){
_meBarsInput(true);
_meKbWatch(true);
});
_on(nameInput,'blur',function(){
setTimeout(function(){
if(nameInput&&document.activeElement===nameInput)return;
_meKbWatch(false);
_meBarsInput(false);
},160);
});
}
/* @endregion */

/* @region 分区导航 */
/* 点击与滚动共用一个写入点:只切类名与 aria-current,
   不给高亮额外加动画 —— 反馈由"平滑滚动 + 反白底"本身承担,
   连点时也不会出现脉冲叠脉冲 */
var _navLock=0;
function _meNavOn(btn,reveal){
var nav=document.getElementById('meNav');
if(!nav||!btn)return;
var all=nav.querySelectorAll('.me-nav-item');
for(var i=0;i<all.length;i++){
var on=all[i]===btn;
if(all[i].classList.contains('is-on')===on)continue;
all[i].classList.toggle('is-on',on);
if(on)all[i].setAttribute('aria-current','true');
else all[i].removeAttribute('aria-current');
}
if(reveal)_meNavReveal(btn,true);
}
/* 滚动监视(scroll-spy):把左栏高亮对齐到右栏当前所在的分区。
   判定线取容器顶下方约 1/4 高度,越线即视为进入该分区;
   滚到底部时强制点亮最后一项 —— 末尾分区常常撑不满一屏,
   只靠判定线永远轮不到它。 */
/* 滚动事件已经过 16ms 合并,这里再限一次频:
   每次同步都要读多个 rect,非强制时 120ms 一次足够跟手且不抖 */
var _navSyncAt=0;
function _meNavSync(force){
var ov=document.getElementById('meOverlay');
if(!ov||!ov.classList.contains('open'))return;
var now=Date.now();
if(!force&&now-_navSyncAt<120)return;
var nav=document.getElementById('meNav');
var scroller=_meScroller();
if(!nav||!scroller)return;
var items=nav.querySelectorAll('.me-nav-item');
if(!items.length)return;
_navSyncAt=now;
var base=scroller.getBoundingClientRect().top;
var vh=scroller.clientHeight||1;
var line=base+Math.max(80,Math.min(160,vh*0.25));
var best=null,bestTop=-1e9;
for(var i=0;i<items.length;i++){
var id=items[i].getAttribute('data-target');
var sec=id?document.getElementById(id):null;
if(!sec)continue;
var top=sec.getBoundingClientRect().top;
if(top<=line&&top>bestTop){bestTop=top;best=items[i];}
}
/* 还没滚过第一个分区时点亮第一项,不留"整栏无高亮"的空档 */
if(!best)best=items[0];
if(scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-6)best=items[items.length-1];
/* 跟随滚动只切高亮,不主动把左栏滚过去:否则用户滚正文时左栏跟着抖 */
_meNavOn(best,false);
}
/* 被左栏裁掉的条目:按矩形差平滑滚进视野(左栏本身不可滚动时直接跳过) */
var _navRevealAt=0;
function _meNavReveal(btn,force){
var pane=document.querySelector('.me-left');
if(!pane||!btn)return;
if(pane.scrollHeight<=pane.clientHeight+1)return;
/* 跟随滚动时的自动对位要节流,否则滚动与对位互相打断会发抖;
   用户点击是明确意图,强制对位 */
if(!force&&Date.now()-_navRevealAt<320)return;
var pr=pane.getBoundingClientRect();
var br=btn.getBoundingClientRect();
var pad=14;
var d=0;
if(br.top<pr.top+pad)d=br.top-(pr.top+pad);
else if(br.bottom>pr.bottom-pad)d=br.bottom-(pr.bottom-pad);
if(!d)return;
_navRevealAt=Date.now();
_meScrollTo(pane,pane.scrollTop+d);
}
/* 真正在滚的容器随断点变:
   宽屏是右栏主体(.me-right-body),窄屏整页是 .me-cols;
   直接取 #meStatsBody 会算错基准(它只是内容盒,不产生滚动) */
function _meScroller(){
var ov=document.getElementById('meOverlay');
if(!ov)return null;
var rb=ov.querySelector('.me-right-body');
if(rb&&rb.scrollHeight>rb.clientHeight+1)return rb;
var cols=ov.querySelector('.me-cols');
if(cols&&cols.scrollHeight>cols.clientHeight+1)return cols;
return rb||cols;
}
/* 复位到顶部:若容器被外部设为 scroll-behavior:smooth,程序化赋值会退化成
   依赖动画帧的平滑滚动(本机 WebView 内可能根本不推进),故临时关掉再赋值,
   保证"打开即在第一屏"是瞬时、确定生效的 */
function _meResetScroll(el){
if(!el)return;
var prev=el.style.scrollBehavior;
el.style.scrollBehavior='auto';
el.scrollTop=0;
el.style.scrollBehavior=prev;
}
/* 滚动到目标位置:直接写 scrollTop,不依赖任何动画帧。
   实测部分 WebView(含同源 iframe)会挂起 requestAnimationFrame 与定时器,
   自绘曲线会停在起点;CSS scroll-behavior:smooth 则会让程序化赋值
   也变成动画,不推进时表现为"点了没反应"。因此"我的"页面统一采用
   瞬时精确定位,由导航选中态即时切换提供操作反馈 */
function _meScrollTo(el,top){
if(!el)return;
var max=el.scrollHeight-el.clientHeight;
var to=Math.max(0,Math.min(max,top));
if(to===el.scrollTop)return;
el.scrollTop=to;
}
/* @endregion */

/* @region 渲染与入口同步 */
function _meSync(){
var name=meProfile.name;
var nameEl=document.getElementById('meName');
/* 默认昵称"笔记用户"是产品文案:非中文界面显示翻译后的默认名,
   自定义昵称属用户数据,原样显示 */
var _dispName=(!name||name==='笔记用户')&&typeof t==='function'?t('笔记用户'):name;
if(nameEl)nameEl.textContent=_dispName;
_meAvatarMark(document.getElementById('meAvaBtn'));
_meAvatarMark(document.getElementById('railMeAva'));
var railName=document.getElementById('railMeName');
if(railName)railName.textContent=_dispName;
var railBtn=document.getElementById('railMeBtn');
if(railBtn){
var _meT=(typeof t==='function')?t:null;
railBtn.title=(_meT?_meT('我的'):'我的')+'：'+name;
railBtn.setAttribute('aria-label',(_meT?_meT('我的'):'我的')+'：'+name);
}
var nameBtn=document.getElementById('meNameBtn');
if(nameBtn)nameBtn.setAttribute('aria-label',(typeof t==='function'?t('修改昵称'):'修改昵称')+(typeof i18nLang==='function'&&i18nLang()==='zh-CN'?'，当前为':' · ')+name);
if(typeof syncDataStat==='function')syncDataStat();
}
/* @endregion */

/* @region 对外接口与初始化 */
const MePage={
open:openMePage,
close:closeMePage,
sync:_meSync,
rename:function(next){
meProfile.name=_meNormalizeName(next);
_mePersist();
_meSync();
},
/* 读取当前昵称:引导流程要用它做"未改动就不写库"的判断,
   避免一次跳过把用户已有的昵称重置成默认值 */
getName:function(){
return meProfile.name;
},
/* 暴露名称规整函数本身:引导流程的实时预览必须与落库结果同口径,
   各处自行截断会先后漂移(例如预览 12 字、保存 11 字) */
normalizeName:function(raw){
return _meNormalizeName(raw);
},
/* 把当前头像渲染到任意容器(引导流程里的头像位也用它):
   内部已处理缓存命中、旧版内联头像与异步补图三种情况 */
markAvatar:function(el){
_meAvatarMark(el);
},
/* 打开头像选择器,返回 Promise<boolean>(true=已保存新头像)。
   引导流程用它实现"引导内选头像",选择结束后自行恢复层级 */
pickAvatar:function(){
return _mePickAvatar();
},
/* 从 store 重新读一次身份资料。
   恢复备份会用备份里的 profile 覆盖本机值,而 meProfile 是启动时读进内存的,
   没有这个入口就要刷新整页才能看到新的昵称与头像 */
reload:function(){
_meLoadProfile();
_meSync();
if(meProfile.avatarId&&typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.warm==='function'){
AssetDB.warm([meProfile.avatarId]).then(function(){_meSync();}).catch(function(){});
}
}
};
window.MePage=MePage;
/* 骨架在脚本加载时一次性构建,不阻塞首屏;
   资料读取是同步的(localStorage),因此无需等待任何异步依赖 */
_meLoadProfile();
_meBuild();
_meSync();
/* 头像预热:把对象地址提前放进资源库缓存,侧栏首帧就能直接出图;
   没有头像时这一步是空操作 */
if(meProfile.avatarId&&typeof AssetDB!=='undefined'&&AssetDB&&typeof AssetDB.warm==='function'){
AssetDB.warm([meProfile.avatarId]).then(function(){_meSync();}).catch(function(){});
}
_on(document.getElementById('railMeBtn'),'click',openMePage);
/* @endregion */
