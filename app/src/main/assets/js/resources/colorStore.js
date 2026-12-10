/*
* @file       js/resources/colorStore.js
* @description 笔记标记颜色存储与管理（增删查与格式校验）
* @version     1.0.0
*/
'use strict';
/* @region 默认色板 */
/* 笔记标记颜色的默认值:与 PALETTE 语义独立,便于标签色(哈希派生)与笔记标记色
   各自演化;首次运行取此默认值,用户自定义后写回 localStorage 持久化 */
var DEFAULT_NOTE_COLORS=['#FFC53D','#58C08B','#5B9FE3','#EF7BAE','#A78BF0','#45BFCF'];
/* @endregion */
/* @region 色板数据源 */
/* 笔记标记色板的唯一数据源:
   读写全部经本模块,editor.js 只消费 noteColors;
   持久化键 noteColors 与 settings/ui 同级,由 storage.js 的 store 统一封装;
   加载时校验数组元素格式,过滤非法项;空数组回退默认值,避免用户删空后无可用色 */
var noteColors=(function(){
  var saved=store.get('noteColors',null);
  if(Array.isArray(saved)&&saved.length){
    var valid=saved.filter(function(c){
      return typeof c==='string'&&/^#[0-9a-fA-F]{3,8}$/.test(c);
    });
    if(valid.length)return valid;
  }
  return DEFAULT_NOTE_COLORS.slice();
})();
function saveNoteColors(){store.set('noteColors',noteColors);}
/* @endregion */
/* @region 颜色规范化与校验 */
/* 十六进制颜色规范化:
   - 支持 #RGB / #RGBA / #RRGGBB / #RRGGBBAA,统一转为大写 6 位(忽略 alpha);
   - 支持省略 # 前缀的 3/6 位输入;
   - 支持 rgb(r,g,b) / rgba(r,g,b,a) 解析为十六进制;
   解析失败返回 null,由调用方决定提示方式 */
function normalizeHexColor(input){
  if(!input)return null;
  var v=String(input).trim();
  if(!v)return null;
  if(v.charAt(0)==='#'){
    v=v.slice(1);
    if(v.length===3)v=v[0]+v[0]+v[1]+v[1]+v[2]+v[2];
    else if(v.length===4)v=v[0]+v[0]+v[1]+v[1]+v[2]+v[2];
    else if(v.length===8)v=v.slice(0,6);
    if(/^[0-9a-fA-F]{6}$/.test(v))return '#'+v.toUpperCase();
    return null;
  }
  if(/^[0-9a-fA-F]{3}$/.test(v)){
    return '#'+(v[0]+v[0]+v[1]+v[1]+v[2]+v[2]).toUpperCase();
  }
  if(/^[0-9a-fA-F]{6}$/.test(v))return '#'+v.toUpperCase();
  var m=/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(v);
  if(m){
    var toHex=function(n){
      var x=Math.max(0,Math.min(255,parseInt(n,10))).toString(16);
      return x.length<2?'0'+x:x;
    };
    return '#'+(toHex(m[1])+toHex(m[2])+toHex(m[3])).toUpperCase();
  }
  return null;
}
/* @endregion */
/* @region 增删操作 */
/* 添加颜色:格式校验通过且未重复时追加并持久化;
   返回 {ok,msg,color} 供调用方按结果分流,不抛出异常 */
function addNoteColor(input){
  var hex=normalizeHexColor(input);
  if(!hex)return {ok:false,msg:'颜色格式不正确'};
  if(noteColors.indexOf(hex)>=0)return {ok:false,msg:'该颜色已存在',color:hex};
  noteColors.push(hex);
  saveNoteColors();
  return {ok:true,color:hex};
}
/* 删除颜色:按十六进制精确匹配,移除后持久化;
   返回 true / false 表示是否命中 */
function removeNoteColor(hex){
  var idx=noteColors.indexOf(hex);
  if(idx<0)return false;
  noteColors.splice(idx,1);
  saveNoteColors();
  return true;
}
/* @endregion */