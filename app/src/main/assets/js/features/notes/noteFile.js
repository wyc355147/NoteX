/*
* @file       js/features/notes/noteFile.js
* @description 自包含笔记文件:分享与导出时把内嵌资源打包进文件本体
* @version     1.2.1
*/
'use strict';
/* @region 模块说明 */
/* 问题背景:
   正文图片以 asset:<id> 引用,字节存于 IndexedDB(本地确已内嵌存储,非外部引用);
   但分享/导出只带标题+正文文本,asset: 引用到其他设备就是破图,无法识别与使用。
   本模块把引用到的资源字节转成 data URL 内嵌进 Markdown,生成"自包含笔记文件":
   任何设备的 Markdown 阅读器都能直接显示图片;unpack() 可反向把内嵌图片落回
   资源库并换回 asset: 引用,完成导入闭环。
   设计取舍:正文存储层不变(仍是 asset: 引用 + IndexedDB),只在"出/入文件"的
   边界做打包/解包;这样搜索索引、体积、备份格式都不受影响。 */
/* @endregion */
/* @region 资源引用检测 */
/* 快速判断笔记正文是否引用了内嵌资源(asset: 前缀)。
   只做字符串检测,不读库,供分享策略同步判定使用 */
function _nfHasAssets(n){
  var body=(n&&n.body)||'';
  return body.indexOf('asset:')>=0;
}
/* @endregion */
/* @region 打包:引用替换为内嵌 data URL */
/* 从资源库读取一条 asset 并转成 data URL 字符串。
   读不到(资源被清理/损坏)时返回空串,由调用方决定保留原引用 */
function _nfAssetToDataURL(id){
  if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.get!=='function')return Promise.resolve('');
  return AssetDB.get(id).then(function(rec){
    if(!rec||!rec.blob)return '';
    return AssetDB.blobToB64(rec.blob).then(function(b64){
      if(!b64)return '';
      return 'data:'+(rec.mime||'image/jpeg')+';base64,'+b64;
    });
  }).catch(function(){return '';});
}
/* 把笔记打包成自包含 Markdown 文本:
   - 正文里的 ![alt](asset:ID ...) 替换为 ![alt](data:...;base64,... ...);
   - 顶部插入 # 标题,与编辑器导出格式一致;
   - 返回 Promise<{text,name,assets,missing}>:
     assets=成功内嵌的资源数,missing=读不到的引用数 */
function _nfPack(n){
  var title=(n&&n.title)||'未命名笔记';
  var body=(n&&n.body)||'';
  var re=/!\[([^\]]*)\]\(asset:([^)\s]+)([^)]*)\)/g;
  var found=[],m;
  while((m=re.exec(body))!==null){found.push({id:m[2]});}
  if(!found.length){
    return Promise.resolve({text:'# '+title+'\n\n'+body,name:title,assets:0,missing:0});
  }
  /* 同一 id 可能被多次引用,去重后只读一次库 */
  var uniq=[],seen={};
  found.forEach(function(x){if(!seen[x.id]){seen[x.id]=1;uniq.push(x.id);}});
  var jobs=uniq.map(function(id){
    return _nfAssetToDataURL(id).then(function(url){return {id:id,url:url};});
  });
  return Promise.all(jobs).then(function(res){
    var map={};
    res.forEach(function(r){map[r.id]=r.url;});
    var out=body.replace(re,function(full,alt,id,tail){
      var url=map[id];
      if(!url)return full;
      return '!['+alt+']('+url+(tail||'')+')';
    });
    var missing=0;
    uniq.forEach(function(id){if(!map[id])missing++;});
    return {text:'# '+title+'\n\n'+out,name:title,assets:uniq.length-missing,missing:missing};
  });
}
/* @endregion */
/* @region 解包:内嵌 data URL 落回资源库 */
/* 把一个 data URL 写入资源库,返回 asset:<id> 引用;失败返回空串 */
function _nfDataToAsset(url){
  if(typeof AssetDB==='undefined'||!AssetDB||typeof AssetDB.put!=='function')return Promise.resolve('');
  return AssetDB.put(url,{owner:'note:import'}).then(function(rec){
    return rec&&rec.id?('asset:'+rec.id):'';
  }).catch(function(){return '';});
}
/* 把自包含 Markdown 解包:内嵌 data URL 重新落库,正文换回 asset: 引用,
   再拆出标题。返回 Promise<{title,body,assets}>;无内嵌图片时 assets=0。
   fallbackName 通常是文件名,在文件没有 # 标题时作为笔记标题 */
function _nfUnpack(text,fallbackName){
  var src=String(text||'');
  var lines=src.split('\n');
  var title='',body=src;
  if(lines.length&&/^#\s+/.test(lines[0])){
    title=lines[0].replace(/^#\s+/,'').trim();
    body=lines.slice(1).join('\n').replace(/^\s*\n/,'');
  }
  if(!title)title=fallbackName||'导入的笔记';
  /* b64 必须贪婪且不含空白,否则非贪婪会提前停手、把 base64 残段留给 tail,
     解包后 id 会混入 base64 字符(实测 asset:new1UJDREVGRw== 这类脏引用);
     tail 只收可选的空白+尺寸参数(如 " =200x100") */
  var re=/!\[([^\]]*)\]\(data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)((?:[ \t]+[^)]*)?)\)/g;
  /* 先扫一遍收集所有 data URL,并发落库;用 replace 只做扫描不改内容 */
  var urls=[];
  var scan=body.replace(re,function(full,alt,mime,b64){
    urls.push('data:'+mime+';base64,'+b64.replace(/\s+/g,''));
    return full;
  });
  if(!urls.length)return Promise.resolve({title:title,body:scan,assets:0});
  return Promise.all(urls.map(_nfDataToAsset)).then(function(refs){
    var i=0;
    var out=scan.replace(re,function(full,alt,mime,b64,tail){
      var ref=refs[i++];
      return ref?('!['+alt+']('+ref+(tail||'')+')'):full;
    });
    var ok=0;
    refs.forEach(function(r){if(r)ok++;});
    return {title:title,body:out,assets:ok};
  });
}
/* @endregion */
/* @region 导入笔记文件 */
/* 把解包结果落为一条新笔记并刷新界面。隐私模式下拒绝导入,
   避免在加密库里写入来源不明的明文笔记 */
function _nfImportNote(parsed){
  if(!parsed)return null;
  if(typeof window!=='undefined'&&window.__PRIVACY_MODE__){
    toast('请在主系统导入笔记文件');
    return null;
  }
  var n={
    id:uid(),title:parsed.title||'导入的笔记',body:parsed.body||'',
    tags:[],color:null,pinned:false,fav:false,trashed:false,
    view:'',scroll:0,createdAt:Date.now(),updatedAt:Date.now()
  };
  notes.unshift(n);
  persist();
  if(typeof renderAll==='function')renderAll();
  toast(parsed.assets?('已导入笔记，含 '+parsed.assets+' 张图片'):'已导入笔记');
  return n;
}
/* 导入笔记文件:优先使用 BaiyunStudio.FilePicker 统一文件选择器,
   插件不可用/不支持时降级为浏览器 <input type=file>;MD/TXT 均按纯文本解析,
   内嵌 data:image 由 _nfUnpack 落库并换回 asset: 引用 */
function _nfPickAndImport(){
  var fp=window.BaiyunStudio&&window.BaiyunStudio.FilePicker;
  if(fp&&typeof fp.open==='function'&&(!fp.isSupported||fp.isSupported())){
    try{
      fp.open({
        title:'导入笔记',
        confirmText:'导入',
        multiple:false,
        /* 'text' 预设覆盖 .md/.txt/.json/.csv/.html 等全部通用文本格式,
           不再只认 md/txt 两种;global 只列出确实含文本文件的目录 */
        scope:'global',
        extensions:'text',
        hint:'只显示包含可导入文本文件的文件夹。支持 .md、.txt、.json、.csv、.html 等常见文本格式；' +
          '想找具体文件可用顶部放大镜搜索，或点路径栏直接粘贴完整路径跳转。'
      }).then(function(result){
        if(!result||!result.length){toast('已取消导入');return;}
        var item=result[0];
        var base=String((item&&item.name)||'导入的笔记').replace(/\.[^.\/]+$/,'');
        var done=function(text){
          _nfUnpack(String(text||''),base).then(function(parsed){
            _nfImportNote(parsed);
          }).catch(function(){toast('笔记文件读取失败');});
        };
        /* 插件降级路径返回 File 对象:浏览器直接读取 */
        if(item.file&&typeof FileReader!=='undefined'){
          var fr=new FileReader();
          fr.onload=function(){done(fr.result);};
          fr.onerror=function(){toast('笔记文件读取失败');};
          fr.readAsText(item.file);
          return;
        }
        /* 插件主路径返回路径:webapp.gainfile 读 base64 并 UTF-8 解码 */
        if(item.path&&typeof webapp!=='undefined'&&webapp&&typeof webapp.gainfile==='function'){
          try{
            var b64=webapp.gainfile(item.path);
            if(b64){
              var bin=atob(String(b64).replace(/^data:[^,]+,/,''));
              var bytes=new Uint8Array(bin.length);
              for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
              done(new TextDecoder('utf-8').decode(bytes));
              return;
            }
          }catch(err){}
        }
        toast('笔记文件读取失败');
      }).catch(function(){toast('笔记文件读取失败');});
      return;
    }catch(err){}
  }
  /* 兜底:插件未注入时的原始 input 路径 */
  var inp=document.createElement('input');
  inp.type='file';
  inp.accept='text/*,application/json,.md,.markdown,.txt,.json,.csv,.html,.xml,.yaml,.yml,.ini,.log';
  inp.style.display='none';
  document.body.appendChild(inp);
  var cleanup=function(){
    if(inp.parentNode)inp.parentNode.removeChild(inp);
  };
  inp.addEventListener('change',function(){
    var f=inp.files&&inp.files[0];
    cleanup();
    if(!f)return;
    var fr=new FileReader();
    fr.onload=function(){
      var text=String(fr.result||'');
      var base=f.name.replace(/\.[^.\/]+$/,'');
      _nfUnpack(text,base).then(function(parsed){
        _nfImportNote(parsed);
      }).catch(function(){toast('笔记文件读取失败');});
    };
    fr.onerror=function(){toast('笔记文件读取失败');};
    fr.readAsText(f);
  });
  /* 选择器被系统接管时窗口会失焦;回来后清理残留 input */
  window.addEventListener('focus',function onFocus(){
    setTimeout(function(){cleanup();window.removeEventListener('focus',onFocus);},300);
  },{once:true});
  inp.click();
}
/* @endregion */
/* @region 对外挂载 */
window.NoteFile={
  hasAssets:_nfHasAssets,
  pack:_nfPack,
  unpack:_nfUnpack,
  importNote:_nfPickAndImport
};
/* @endregion */
