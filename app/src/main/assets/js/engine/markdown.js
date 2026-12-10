/*
* @file       js/engine/markdown.js
* @description Markdown 引擎：markdown-it 与分块异步
* @version     1.4.4
*/
'use strict';

/* @region Markdown 规则扩展与单块渲染 */
/* 使用本地 markdown-it(v15)解析渲染,替代原自研解析器;
   标准语法走 markdown-it 原生通道;扩展语法(下划线++、高亮==、颜色[文]{#hex}、
   下标~x~、上标^x^、任务清单- [ ]、对齐 >< / >> / <>)经自定义规则注入,
   均避开标准语法判定路径,保证互不冲突。加载失败时回退纯文本,避免白屏。 */
let _mdi=null;

/* 成对标记的 inline 规则工厂:marker 包裹的内容输出为 <tag>...</tag> */
function _pairRule(marker,tag){
  const mlen=marker.length;
  return function(state,silent){
    const start=state.pos,src=state.src;
    if(src.substr(start,mlen)!==marker)return false;
    const end=src.indexOf(marker,start+mlen);
    if(end<0||end===start+mlen)return false;
    if(silent)return true;
    state.push('html_inline','',0).content='<'+tag+'>';
    state.push('text','',0).content=src.slice(start+mlen,end);
    state.push('html_inline','',0).content='</'+tag+'>';
    state.pos=end+mlen;
    return true;
  };
}

/* 下标 inline 规则:~x~ 输出 <sub>;显式拒绝 ~~ 以避让删除线 */
function _subRule(state,silent){
  const start=state.pos,src=state.src,max=state.posMax;
  if(src.charCodeAt(start)!==0x7E)return false;
  if(src.charCodeAt(start+1)===0x7E)return false;
  if(start>0&&src.charCodeAt(start-1)===0x7E)return false;
  let found=-1;
  for(let p=start+1;p<max;p++){
    const c=src.charCodeAt(p);
    if(c===0x0A)return false;
    if(c===0x7E){
      const prev=p>0&&src.charCodeAt(p-1)===0x7E;
      const next=p+1<max&&src.charCodeAt(p+1)===0x7E;
      if(!prev&&!next){found=p;break;}
    }
  }
  if(found<0||found===start+1)return false;
  if(silent)return true;
  state.push('html_inline','',0).content='<sub>';
  state.push('text','',0).content=src.slice(start+1,found);
  state.push('html_inline','',0).content='</sub>';
  state.pos=found+1;
  return true;
}

/* 上标 inline 规则:^x^ 输出 <sup>(^ 在标准 MD 中无含义,无冲突) */
function _supRule(state,silent){
  const start=state.pos,src=state.src,max=state.posMax;
  if(src.charCodeAt(start)!==0x5E)return false;
  let found=-1;
  for(let p=start+1;p<max;p++){
    const c=src.charCodeAt(p);
    if(c===0x0A)return false;
    if(c===0x5E){found=p;break;}
  }
  if(found<0||found===start+1)return false;
  if(silent)return true;
  state.push('html_inline','',0).content='<sup>';
  state.push('text','',0).content=src.slice(start+1,found);
  state.push('html_inline','',0).content='</sup>';
  state.pos=found+1;
  return true;
}

/* 颜色 inline 规则:[文本]{#hex} 文字色 / [文本]{bg:#hex} 背景色 */
function _colorRule(state,silent){
  const start=state.pos,src=state.src;
  if(src.charCodeAt(start)!==0x5B)return false;
  const cb=src.indexOf(']',start+1);
  if(cb<0||src.charCodeAt(cb+1)!==0x7B)return false;
  const ce=src.indexOf('}',cb+2);
  if(ce<0)return false;
  const spec=src.slice(cb+2,ce);
  let style;
  if(/^#[0-9a-fA-F]{3,8}$/.test(spec))style='color:'+spec;
  else if(/^bg:#[0-9a-fA-F]{3,8}$/.test(spec))style='background:'+spec.slice(3)+';padding:0 3px;border-radius:3px';
  else return false;
  if(silent)return true;
  state.push('html_inline','',0).content='<span style="'+style+'">';
  state.push('text','',0).content=src.slice(start+1,cb);
  state.push('html_inline','',0).content='</span>';
  state.pos=ce+1;
  return true;
}

/* 当前正在渲染的块在整篇文档中的起始行号:
   分块异步渲染时每块独立解析,token.map 的行号是"块内行号",
   而勾选框回写是按整篇文档的行号定位;
   两者之间必须加上块的起始行偏移,否则任务项不在首块时,
   勾选会改写错行(或命中不含 [ ] 的行后静默失败)。
   渲染是同步过程,用模块内变量传递即可,渲染结束立即归零。 */
let _renderLineOffset=0;
/* 任务清单 core 规则:把 - [ ] 项还原为可点击 task-box(带 data-line 供勾选回写) */
function _taskRule(state){
  const tokens=state.tokens;
  for(let i=0;i<tokens.length;i++){
    const tok=tokens[i];
    if(tok.type!=='inline')continue;
    const m=/^\[( |x|X)\][ \t]+/.exec(tok.content);
    if(!m)continue;
    if(i<2||tokens[i-1].type!=='paragraph_open'||tokens[i-2].type!=='list_item_open')continue;
    const li=tokens[i-2];
    const checked=m[1]!==' ';
    li.attrJoin('class','task');
    if(checked)li.attrJoin('class','done');
    const line=(li.map?li.map[0]:0)+_renderLineOffset;
    tok.content=tok.content.slice(m[0].length);
    if(tok.children&&tok.children.length&&tok.children[0].type==='text'){
      tok.children[0].content=tok.children[0].content.slice(m[0].length);
    }
    /* 隐藏 <p> 包裹,使结构与现有 CSS(.task 直排 task-box/task-txt)一致 */
    tokens[i-1].hidden=true;
    tokens[i+1].hidden=true;
    const box=new state.Token('html_inline','',0);
    box.content='<span class="task-box" data-line="'+line+'" role="checkbox" aria-checked="'+checked+'">'+CHECK+'</span>';
    const open=new state.Token('html_inline','',0);open.content='<span class="task-txt">';
    const close=new state.Token('html_inline','',0);close.content='</span>';
    tok.children.unshift(box);
    tok.children.splice(1,0,open);
    tok.children.push(close);
  }
}

/* 对齐预处理:把行首 >< / >> / <> 换成私有区哨兵(仅代码块外),渲染后再转回 text-align */
function _alignPre(src){
  /* 同时隔离 ``` 与 ~~~ 两种围栏代码块,防止块内对齐标记被误替换而泄漏哨兵字符 */
  const segs=src.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g);
  const map={'><':'\uE000','>>':'\uE001','<>':'\uE002'};
  return segs.map((seg,i)=>{
    if(i%2===1)return seg;
    return seg.replace(/^(><|>>|<>)[ \t]/gm,(m,mk)=>map[mk]+' ');
  }).join('');
}

/* 懒加载并缓存 markdown-it 实例,挂载自定义规则 */
function getMdi(){
  if(_mdi)return _mdi;
  const Ctor=window.markdownit||window.markdownIt;
  if(typeof Ctor!=='function')return null;
  _mdi=Ctor({html:false,linkify:true,breaks:true});
  _mdi.inline.ruler.before('strikethrough','subscript',_subRule);
  _mdi.inline.ruler.before('emphasis','superscript',_supRule);
  _mdi.inline.ruler.before('emphasis','underline',_pairRule('++','u'));
  _mdi.inline.ruler.before('emphasis','highlight',_pairRule('==','mark'));
  _mdi.inline.ruler.before('link','colorspan',_colorRule);
  _mdi.core.ruler.after('inline','tasklist',_taskRule);
  return _mdi;
}

/* 单块渲染:与 md() 内部逻辑完全一致(供分块异步渲染复用);
   lineOffset 为该块首行在整篇文档中的行号,供任务清单回写定位使用 */
function _renderBlock(src,lineOffset){
  const inst=getMdi();
  if(!inst)return '<pre>'+esc(src)+'</pre>';
  let html;
  _renderLineOffset=lineOffset>0?lineOffset:0;
  try{
    html=inst.render(_alignPre(src));
  }catch(e){
    _renderLineOffset=0;
    return '<pre>'+esc(src)+'</pre>';
  }
  _renderLineOffset=0;
  html=_resolveAssetImages(html);
  return html
    .replace(/<p>\uE000/g,'<p style="text-align:center">')
    .replace(/<p>\uE001/g,'<p style="text-align:right">')
    .replace(/<p>\uE002/g,'<p style="text-align:justify">');
}

/* @endregion */
/* @region 图片资源解析 */
/* 正文里的 ![](asset:<id>) 指向 IndexedDB 资源库(js/core/assetDB.js):
   渲染时先给出轻量占位图,对象 URL 就绪后再替换 src,
   这样既不会让 data URL 撑大正文,也不会出现"渲染时阻塞等图" */
const _ASSET_PH='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"></svg>');
const _assetPending={};

function _assetURLOf(id){
if(typeof AssetDB==='undefined'||!AssetDB)return '';
if(typeof AssetDB.cachedURL!=='function')return '';
return AssetDB.cachedURL(id)||'';
}
/* 图片就绪后,把文档中所有指向该资源的占位节点替换为真实地址 */
function _assetApply(id,url){
var nodes=document.querySelectorAll('img[data-asset="'+id+'"]');
for(var i=0;i<nodes.length;i++){
var img=nodes[i];
img.removeAttribute('data-asset');
img.classList.remove('md-asset-ph');
try{img.src=url;}catch(e){}
}
}
function _assetSchedule(id){
if(!id||_assetPending[id])return;
if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.getURL!=='function')return;
_assetPending[id]=1;
AssetDB.getURL(id).then(function(url){
delete _assetPending[id];
if(url)_assetApply(id,url);
}).catch(function(){delete _assetPending[id];});
}
/* 把渲染结果中的 asset: 引用换成占位图 + data-asset 标记 */
function _resolveAssetImages(html){
if(!html||html.indexOf('asset:')<0)return html;
return html.replace(/<img\s+src="asset:([^"\s]+)"([^>]*)>/g,function(all,id,rest){
var url=_assetURLOf(id);
if(url)return '<img src="'+url+'"'+rest+'>';
_assetSchedule(id);
return '<img class="md-asset-ph" data-asset="'+id+'" src="'+_ASSET_PH+'"'+rest+'>';
});
}
/* @endregion */

/* @region Markdown 主入口与分块渲染调度 */
/* 对外渲染入口:签名与原自研 md() 一致,调用方无需改动 */
function md(src){
  const inst=getMdi();
  if(!inst)return '<pre>'+esc(src)+'</pre>';
  return _renderBlock(src);
}

/* @region 分块切分 */
/* 按空行切分文档为块级单元;严格 markdown 中空行天然是块级边界;
   围栏代码块(``` 或 ~~~)内部的空行不作为切分点;
   连续空行合并为一次切分,不产生空块;
   单次 O(n) 扫描,大文本下为一次性开销。 */
function _splitBlocks(text){
  if(!text)return [{text:'',line:0}];
  const blocks=[];
  let start=0;
  /* 块的起始行号:分块渲染需要还原"块内行号 → 全文行号"的映射 */
  let startLine=0;
  let lineNo=0;
  let i=0;
  const len=text.length;
  let inFence=false;
  let fenceChar=0;
  while(i<len){
    const nl=text.indexOf('\n',i);
    const lineEnd=nl===-1?len:nl;
    const lineLen=lineEnd-i;
    /* 检查围栏:行首连续 3+ 个 ` 或 ~ */
    if(lineLen>=3){
      const c0=text.charCodeAt(i);
      if(c0===0x60||c0===0x7E){
        let j=i;
        while(j<lineEnd&&text.charCodeAt(j)===c0)j++;
        if(j-i>=3){
          if(!inFence){inFence=true;fenceChar=c0;}
          else if(c0===fenceChar){inFence=false;fenceChar=0;}
        }
      }
    }
    /* 空行且不在围栏内 → 切分点 */
    if(!inFence&&lineLen===0&&nl!==-1){
      const seg=text.slice(start,nl);
      if(seg.length>0)blocks.push({text:seg,line:startLine});
      start=nl+1;
      lineNo++;
      /* 合并连续空行(每跳过一个空行,块起始行号同步递增) */
      while(start<len&&text.charCodeAt(start)===0x0A){start++;lineNo++;}
      startLine=lineNo;
      i=start;
      continue;
    }
    if(nl===-1)break;
    i=nl+1;
    lineNo++;
  }
  if(start<len){
    const seg=text.slice(start);
    if(seg.length>0)blocks.push({text:seg,line:startLine});
  }
  if(blocks.length===0)blocks.push({text:'',line:0});
  return _mergeLooseBlocks(blocks);
}

/* 松散列表与多段引用在 Markdown 里属于同一个块:项与项之间允许空行。
   按空行硬切会把「- a / - b / 空行 / - c」拆成两个块,
   各自渲染成独立的 ul,有序列表还会从 1 重新编号;
   这里把"行首标记同类"的相邻块重新接起来,连接处补回被丢掉的那个空行,
   使块内行号与原文保持一一对应(block.line 仍可直接用于还原全文行号)。
   围栏代码块内的空行在切分阶段已排除,不会走到这里。 */
function _markerKind(line){
  const t=String(line||'').replace(/^\s+/,'');
  if(!t)return '';
  if(/^([-*+]|\d+[.)])\s+/.test(t))return 'list';
  if(/^>/.test(t))return 'quote';
  return '';
}
function _mergeLooseBlocks(blocks){
  const out=[];
  for(let i=0;i<blocks.length;i++){
    const b=blocks[i];
    const prev=out[out.length-1];
    if(prev){
      /* 切分产生的块末尾可能带一个换行(空行本身被并进了前一块),
         取"最后一个非空行"前必须先剥掉尾部换行,否则会取到空串 */
      const prevTrim=prev.text.replace(/\n+$/,'');
      const nlPrev=prevTrim.lastIndexOf('\n');
      const prevLast=nlPrev<0?prevTrim:prevTrim.slice(nlPrev+1);
      const nlCur=b.text.indexOf('\n');
      const curFirst=nlCur<0?b.text:b.text.slice(0,nlCur);
      const k1=_markerKind(prevLast);
      if(k1&&k1===_markerKind(curFirst)){
        prev.text=prev.text+'\n\n'+b.text;
        continue;
      }
    }
    out.push({text:b.text,line:b.line});
  }
  return out.length?out:[{text:'',line:0}];
}
/* @endregion */

/* @region 分块异步渲染 */
/* 将 markdown 文本按块级单元切分,逐块渲染,分帧让出主线程;
   用户可见行为:最终内容与同步 md() 完全一致;
   渲染过程渐进:长文预览时内容逐段出现,主线程不完全冻结;
   取消机制:token.cancelled 为 true 时立即中止,由调用方在切换笔记/模式时触发;
   让出机制:MessageChannel 无 setTimeout 的 4ms 最小延迟;
   UI 更新节流:每 500ms 通知一次进度,避免频繁重排。
   已知边界:引用式链接定义([text][ref] + [ref]: url)若分布在不同的块,
   可能导致引用解析与整体渲染不一致;该语法在笔记中极少使用,且习惯上将
   定义置于文档首部,本实现接受此边界。 */
const _ASYNC_CHARS_PER_FRAME=20000;
const _ASYNC_UI_THROTTLE=500;

function _yieldMain(){
  if(typeof MessageChannel!=='function'){
    return new Promise(function(r){setTimeout(r,0);});
  }
  return new Promise(function(r){
    const ch=new MessageChannel();
    ch.port1.onmessage=function(){
      ch.port1.close();
      ch.port2.close();
      r();
    };
    ch.port2.postMessage(0);
  });
}

/* 分块异步渲染:返回 Promise<string|null>;
   string 为最终 HTML(与 md() 结果一致);
   null 表示渲染被取消;
   onProgress(partialHtml) 在渲染过程中按节流频率回调,可用于渐进式 UI 更新。 */
async function mdAsync(src,onProgress,token){
  const inst=getMdi();
  if(!inst){
    if(token&&token.cancelled)return null;
    return '<pre>'+esc(src)+'</pre>';
  }
  if(!src){
    return '';
  }
  const blocks=_splitBlocks(src);
  /* 单块文档退化为同步渲染,避免无谓的调度开销 */
  if(blocks.length<=1){
    if(token&&token.cancelled)return null;
    return _renderBlock(src);
  }
  const htmlParts=[];
  let charsInFrame=0;
  let lastUpdate=Date.now();
  for(let i=0;i<blocks.length;i++){
    if(token&&token.cancelled)return null;
    const block=blocks[i];
    htmlParts.push(_renderBlock(block.text,block.line));
    charsInFrame+=block.text.length;
    if(charsInFrame>=_ASYNC_CHARS_PER_FRAME){
      charsInFrame=0;
      await _yieldMain();
      if(token&&token.cancelled)return null;
      const now=Date.now();
      if(onProgress&&now-lastUpdate>=_ASYNC_UI_THROTTLE){
        lastUpdate=now;
        try{onProgress(htmlParts.join(''));}catch(_){}
      }
    }
  }
  if(token&&token.cancelled)return null;
  return htmlParts.join('');
}
/* @endregion */
/* @endregion */