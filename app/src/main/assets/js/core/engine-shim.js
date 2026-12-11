/*
* @file       js/core/engine-shim.js
* @description 引擎 shim：系统 WebView / 火狐 GeckoView 双引擎适配与数据迁移。
*              1) 火狐内核：window.webapp 以 Proxy 接管，内部走同步 prompt 桥
*                 （协议 prompt('__notexbridge__', JSON.stringify({m,a}))）；
*              2) 系统内核：addJavascriptInterface 已注入 webapp，本文件自动跳过；
*              3) 数据迁移：系统内核启动后把 localStorage + yunji-notes IDB 全量导出到应用私有文件，
*                 火狐内核首启从该文件恢复（localStorage 同步恢复，IDB 异步补齐）。
*              必须在所有业务脚本之前加载（index.html 第一个 script）。
* @version     1.1.0
*/
(function () {
  'use strict';
  var MSG = '__notexbridge__';
  var isSystem = !!(window.webapp && typeof window.webapp.getname === 'function');

  function call(name, args) {
    var r = prompt(MSG, JSON.stringify({ m: name, a: Array.prototype.slice.call(args) }));
    if (r == null) throw new Error('[notex] bridge unavailable: ' + name);
    if (r.charAt(0) === 'E') throw new Error('[notex] bridge error: ' + r.substring(1));
    return JSON.parse(r.substring(1));
  }

  if (!isSystem) {
    /* 火狐内核：webapp 走同步 prompt 桥 */
    window.webapp = new Proxy({}, {
      get: function (t, n) {
        if (typeof n !== 'string') return undefined;
        return function () { return call(n, arguments); };
      }
    });

    /* 首启迁移：从应用私有文件恢复 localStorage（同步）与 IndexedDB（异步） */
    try {
      var raw = window.webapp.migrateLoad();
      if (raw) {
        var dump = JSON.parse(raw);
        if (dump.ls) {
          for (var k in dump.ls) {
            try { localStorage.setItem(k, dump.ls[k]); } catch (e) {}
          }
        }
        if (dump.idb) {
          try {
            var req = indexedDB.open('yunji-notes', 1);
            req.onsuccess = function () {
              var db = req.result;
              if (!db.objectStoreNames.contains('kv')) return;
              var tx = db.transaction('kv', 'readwrite');
              var st = tx.objectStore('kv');
              for (var key in dump.idb) {
                try { st.put(dump.idb[key], key); } catch (e) {}
              }
            };
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  /* 系统内核：页面数据就绪后导出（幂等覆盖），供切换火狐内核时恢复 */
  if (isSystem && typeof window.webapp.migrateSave === 'function') {
    window.addEventListener('load', function () {
      setTimeout(function () {
        try {
          var dump = { ls: {}, idb: {} };
          for (var i = 0; i < localStorage.length; i++) {
            var lk = localStorage.key(i);
            dump.ls[lk] = localStorage.getItem(lk);
          }
          var done = function () {
            try { window.webapp.migrateSave(JSON.stringify(dump)); } catch (e) {}
          };
          try {
            var req = indexedDB.open('yunji-notes', 1);
            req.onsuccess = function () {
              var db = req.result;
              if (!db.objectStoreNames.contains('kv')) { done(); return; }
              var tx = db.transaction('kv', 'readonly');
              var st = tx.objectStore('kv');
              var keysReq = st.getAllKeys();
              keysReq.onsuccess = function () {
                var valsReq = st.getAll();
                valsReq.onsuccess = function () {
                  var ks = keysReq.result, vs = valsReq.result;
                  for (var j = 0; j < ks.length; j++) dump.idb[ks[j]] = vs[j];
                  done();
                };
                valsReq.onerror = done;
              };
              keysReq.onerror = done;
            };
            req.onerror = done;
          } catch (e) { done(); }
        } catch (e) {}
      }, 1200);
    });
  }
})();
