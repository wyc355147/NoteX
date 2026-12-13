/*
* @file       js/shell/settingsSkeleton.js
* @description 设置面板骨架：外壳、分类导航、关于与安全项
* @version     1.18.4
*/
'use strict';
/* @region 设置面板骨架与导航 */
/* 设置面板为最大覆盖层,内含:
   - .set-nav 分类导航侧栏(移动端为抽屉,平板为固定侧栏);
   - .set-main 内容区,含 6 个分类页(#spCatAppearance/Editor/Behavior/Security/Data/About);
   - 4 个子层级页(#spPageNav/Lic/Backup/Stats),由 spGoTo 控制滑入;
   移动端与平板端通过 CSS 媒体查询改变布局,HTML 结构不变;
   搜索相关节点(spNavSearch/spSearchBar/spNavSearchBar)已内嵌在头部,
   由 settings 搜索模块启用;
   安全分类内新增"隐私系统"设置项,子项按运行模式分化:
   - 进入隐私系统(privacy-main-only):仅主模式可见;
   - 修改隐私密码(无模式限制):两模式均可用,便于用户在隐私空间内修改;
   - 返回主系统(privacy-mode-only):仅隐私模式可见;
   privacy.css 通过 html[data-privacy="1"] / html:not([data-privacy="1"]) 精准控制;
   图标使用 lock 而非 focus,与应用锁(shield)、长按聚焦(focus)形成明确语义区分。

   v1.6.0 变更:
   - 行为分类新增"彻底删除常驻"开关(#alwaysForeverSwitch):
     默认关闭,开启后在长按菜单与多选栏的普通模式下常驻"彻底删除"按钮;
     图标使用新增的 trashForever(垃圾桶+X),与普通"删除"的 trash 区分;
     开关状态由 settingsSwitches.js 绑定,body.always-forever-delete 类
     驱动 CSS 可见性(见 overlay.css 中的规则)。 */
document.body.insertAdjacentHTML('beforeend',
'<div class="overlay set-overlay" id="setOverlay">'+
'<aside class="sheet-panel set-panel" role="dialog" aria-modal="true" aria-label="设置">'+
'<nav class="set-nav" aria-label="设置分类">'+
'<header class="set-nav-head">'+
'<h2>设置</h2>'+
'<button class="ibtn ripple set-nav-close" id="setNavClose" title="关闭"><span data-ico="x"></span></button>'+
'<button class="ibtn ripple sp-nav-search" id="spNavSearch" title="搜索设置" aria-label="搜索设置">'+
'<span class="sp-nav-ic sp-nav-ic-search" data-ico="search"></span>'+
'<span class="sp-nav-ic sp-nav-ic-back" data-ico="back"></span>'+
'</button>'+
'<div class="sp-nav-search-bar" id="spNavSearchBar">'+
'<span data-ico="search"></span>'+
'<input id="spNavSearchInput" type="text" placeholder="搜索设置项" autocomplete="off" spellcheck="false">'+
'<button class="sp-search-clear" id="spNavSearchClear" title="清除" type="button" hidden><span data-ico="x"></span></button>'+
'</div>'+
'</header>'+
/* 每项的描述写「这一类设置管什么」,不写「现在恰好有哪几个开关」——
   以后同类里加功能不用回来改文案,也不会因为描述过窄而失真 */
'<div class="set-nav-list">'+
'<button class="set-nav-item ripple is-on" data-cat="appearance"><span data-ico="palette"></span><span class="sni-t"><b>外观与布局</b><i>界面外观与呈现的个性化设置</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="editor"><span data-ico="edit"></span><span class="sni-t"><b>编辑器</b><i>写作与输入体验的相关偏好</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="behavior"><span data-ico="sliders"></span><span class="sni-t"><b>行为</b><i>操作响应与交互习惯的调整</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="security"><span data-ico="shield"></span><span class="sni-t"><b>安全</b><i>应用安全与隐私保护</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="data"><span data-ico="save"></span><span class="sni-t"><b>数据</b><i>数据相关管理与维护</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="other"><span data-ico="more"></span><span class="sni-t"><b>其他</b><i>更多其他功能与选项</i></span></button>'+
'<button class="set-nav-item ripple" data-cat="about"><span data-ico="info"></span><span class="sni-t"><b>关于</b><i>应用相关信息与声明</i></span></button>'+
'</div>'+
'</nav>'+
'<section class="set-main">'+
'<header class="sp-head2">'+
'<div class="sp-titles">'+
'<h2 class="sp-t sp-t-main">设置</h2>'+
'<h2 class="sp-t sp-t-sub" id="spSubTitle"></h2>'+
'</div>'+
'<button class="ibtn ripple sp-head-search" id="spHeadSearch" title="搜索设置" aria-label="搜索设置">'+
'<span data-ico="search"></span>'+
'</button>'+
'<div class="sp-search-bar" id="spSearchBar">'+
'<span data-ico="search"></span>'+
'<input id="spSearchInput" type="text" placeholder="搜索设置项" autocomplete="off" spellcheck="false">'+
'<button class="sp-search-clear" id="spSearchClear" title="清除" type="button" hidden><span data-ico="x"></span></button>'+
'</div>'+
'<button class="ibtn ripple sp-head-btn" id="spHeadBtn" title="关闭" aria-label="关闭">'+
'<span class="sp-ic sp-ic-x" data-ico="x"></span>'+
'<span class="sp-ic sp-ic-back" data-ico="back"></span>'+
'</button>'+
'</header>'+
'<div class="sp-body2">'+
'<div class="sp-search-panel" id="spSearchPanel" hidden>'+
'<div class="sp-search-results" id="spSearchResults"></div>'+
'</div>'+
/* @endregion */
/* @region 外观与布局设置页 */
'<div class="sp-page sp-page-cat is-active" id="spCatAppearance">'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="palette"></span>'+
'<div><div class="lab">主题模式</div><div class="sub">调整应用的明暗外观风格</div></div>'+
'</div>'+
'<div class="seg seg-sm" id="themeSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="light">浅色</button><button data-value="auto">自动</button><button data-value="dark">深色</button>'+
'</div>'+
'</div>'+
/* 界面语言:选项文案用各语言的自称(endonym)且固定不译,
   按 i18n.js 的 I18N_LOCALE_NAMES 顺序展示全部 5 种语言:
   简体中文 → English → 日本語 → Русский → 繁體中文;
   用当前界面语言去翻译语言名,会让用户在一屏外文里找不到自己的语言;
   data-i18n-skip 让运行期本地化器跳过这几个自述标签。
   CSS 用独立的 .lang-seg 样式,5 个自称在窄屏上分两行排布。 */
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="language"></span>'+
'<div><div class="lab">界面语言</div><div class="sub">切换应用的显示语言，立即生效</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="langOpenBtn" aria-haspopup="menu" aria-expanded="false"><span id="langBtnTxt">简体中文</span><span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="gesture"></span>'+
'<div><div class="lab">系统导航方式</div><div class="sub">匹配设备导航习惯，优化底部空间</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="navOpenBtn"><span id="navBtnTxt">全面屏手势</span><span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="focus"></span>'+
'<div><div class="lab">长按聚焦</div><div class="sub">呼出菜单时模糊背景，突出当前卡片与菜单</div></div>'+
'</div>'+
'<button class="switch" id="ctxFocusSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row pz-entry" id="pzEntryRow">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="sliders"></span>'+
'<div><div class="lab">个性化</div><div class="sub">圆角、动效、文字与间距等界面参数</div></div>'+
'</div>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 编辑器设置页 */
'<div class="sp-page sp-page-cat" id="spCatEditor">'+
'<div class="set-sec">'+
'<div class="set-row set-row-side">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="panel"></span>'+
'<div><div class="lab">功能面板位置</div><div class="sub">调整分屏时功能面板所在一侧</div></div>'+
'</div>'+
'<div class="seg seg-sm" id="sideSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="left">左侧</button><button data-value="right">右侧</button>'+
'</div>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="vibration"></span>'+
'<div><div class="lab">触感反馈</div><div class="sub">点按按钮时轻微振动</div></div>'+
'</div>'+
'<button class="switch" id="vibSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="indent"></span>'+
'<div><div class="lab">段首缩进</div><div class="sub">正文段落自动缩进两个字符宽度</div></div>'+
'</div>'+
'<button class="switch" id="indentSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="edit"></span>'+
'<div><div class="lab">换行优化</div><div class="sub">换行时继承上一段的段首缩进</div></div>'+
'</div>'+
'<button class="switch" id="indentOptimizeSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="parentheses"></span>'+
'<div><div class="lab">标点补全</div><div class="sub">输入左符号自动补齐、回车跳出；选中文字则整段包裹</div></div>'+
'</div>'+
'<button class="switch" id="smartPunctuationSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="edit"></span>'+
'<div><div class="lab">新建聚焦</div><div class="sub">创建笔记时自动聚焦的位置</div></div>'+
'</div>'+
'<div class="seg seg-sm" id="newFocusSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="title">标题</button><button data-value="body">正文</button>'+
'</div>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="focus"></span>'+
'<div><div class="lab">智能滚动</div><div class="sub">输入时自动把光标行留在视线舒适的位置</div></div>'+
'</div>'+
'<button class="switch" id="smartScrollSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="chev"></span>'+
'<div><div class="lab">快速定位按钮</div><div class="sub">编辑长文时显示快速跳转按钮</div></div>'+
'</div>'+
'<button class="switch" id="quickScrollSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="quickScrollDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">反向折返</div><div class="sub">按钮方向与滑动方向相反，提供折返入口</div></div>'+
'</div>'+
'<button class="switch" id="quickScrollReverseSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 行为设置页 */
'<div class="sp-page sp-page-cat" id="spCatBehavior">'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="back"></span>'+
'<div><div class="lab">双击返回退出</div><div class="sub">连按两次返回键才退出应用，防止误触</div></div>'+
'</div>'+
'<button class="switch" id="doubleBackSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="trashForever"></span>'+
'<div><div class="lab">彻底删除常驻</div><div class="sub">在长按菜单中始终显示彻底删除按钮</div></div>'+
'</div>'+
'<button class="switch" id="alwaysForeverSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="lock"></span>'+
'<div><div class="lab">移入隐私系统</div><div class="sub">在长按菜单中显示「移入隐私系统」，需先启用隐私系统</div></div>'+
'</div>'+
'<button class="switch" id="privacyInSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="share"></span>'+
'<div><div class="lab">分享方式</div><div class="sub">选择分享笔记时的输出方式</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="shareModeBtn" aria-haspopup="menu" aria-expanded="false">'+
'<span id="shareModeTxt">分享文本</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="bookmark"></span>'+
'<div><div class="lab">阅读位置记忆</div><div class="sub">重新打开时定位到上次阅读的位置</div></div>'+
'</div>'+
'<button class="switch" id="scrollMemSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="scrollMemDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">回收站中的笔记</div><div class="sub">在回收站查看时也记住位置</div></div>'+
'</div>'+
'<button class="switch" id="scrollMemTrash" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">邮件阅读</div><div class="sub">阅读邮件时也记住位置</div></div>'+
'</div>'+
'<button class="switch" id="scrollMemMail" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">恢复方式</div><div class="sub">重新打开时如何回到上次位置</div></div>'+
'</div>'+
'<div class="seg seg-sm" id="scrollMemModeSeg">'+
'<i class="seg-thumb"></i>'+
'<button data-value="ask" class="is-on">询问</button>'+
'<button data-value="auto">自动</button>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
/* 人性化关注:独立成组而不是塞进上面那组。
   上面那组全是"操作行为"(返回、删除、分享、阅读位置),
   这一组回答的是另一个问题——"应用怎么对待我",混在一组会让人以为
   它也是某种操作开关;组与组之间的分隔线本身就是语义提示。
   子项用 .set-sub 展开(与"阅读位置记忆"同一套折叠机制),
   总开关关闭时子项整体收起,避免"总开关关了子项还亮着"的割裂感。
   v3.0.0 精简:问候语、状态洞察、继续上次入口、问候频率不再给开关,
   这些是"应用怎么对待我"的底色,行为恒开——给了开关只会让人反复纠结
   要不要关掉一句问候。
   v5.0 变更:呈现渠道统一为应用内通知,不再提供"应用内通知"开关;
   关怀默认关闭,设置里只留两个现实问题——总开关(要不要问候)、
   深夜要不要轻(深夜轻语,其下再细分连续编辑提醒)。
   深夜轻语的细分项收进内层 .set-sub(id=careNightDetail),它是深夜模式
   的一个子行为,与"深夜轻语"平铺会抢同一层语义 */
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="care"></span>'+
'<div><div class="lab">人性化关注</div><div class="sub">开启后按进入时间问候，并在记录时给出轻提示（应用内通知）</div></div>'+
'</div>'+
'<button class="switch" id="humanCareSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="humanCareDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">深夜轻语</div><div class="sub">23:00–04:59 使用更轻的提示语</div></div>'+
'</div>'+
'<button class="switch" id="careNightSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
/* 深夜轻语的细分项:内层 .set-sub 与外层同一套折叠机制,
   id=careNightDetail 供 care.js 按父开关状态切换 is-open,
   这样总开关、深夜开关关掉时,连编提醒不会以"亮着"的形态留在界面上 */
'<div class="set-sub" id="careNightDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">连续编辑提醒</div><div class="sub">连续编辑 45 分钟提示休息</div></div>'+
'</div>'+
'<button class="switch" id="careNightEditSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 安全设置页 */
'<div class="sp-page sp-page-cat" id="spCatSecurity">'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="shield"></span>'+
'<div><div class="lab">应用锁</div><div class="sub">开启后，每次启动应用需输入密码解锁</div></div>'+
'</div>'+
'<button class="switch" id="appLockSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="appLockDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">修改密码</div><div class="sub">重新设置应用锁的解锁密码</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="appLockChangeBtn">'+
'<span>修改</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">修改安全问题</div><div class="sub">重新设置用于找回密码的安全问题与答案</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="appLockEditQuestionsBtn">'+
'<span>修改</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">忘记密码</div><div class="sub">通过安全问题验证身份后重设应用锁密码</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="appLockForgotBtn">'+
'<span>找回</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">后台锁定</div><div class="sub">从后台返回时超过设定时长需重新解锁</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="appLockBgBtn" aria-haspopup="menu" aria-expanded="false">'+
'<span id="appLockBgTxt">30 秒</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="lock"></span>'+
'<div><div class="lab">隐私系统</div><div class="sub">独立的私密空间，只有输入隐私密码才能看到</div></div>'+
'</div>'+
'<button class="switch" id="privacySwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="privacyDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row privacy-main-only">'+
'<div class="set-row-main">'+
'<div><div class="lab">进入隐私系统</div><div class="sub">输入隐私密码后进入，与主系统完全分开</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="privacyEnterBtn">'+
'<span>进入</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">修改隐私密码</div><div class="sub">重新设置隐私系统的解锁密码</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="privacyChangeBtn">'+
'<span>修改</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">修改隐私安全问题</div><div class="sub">重新设置用于找回隐私密码的安全问题与答案</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="privacyEditQuestionsBtn">'+
'<span>修改</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">忘记隐私密码</div><div class="sub">通过安全问题验证身份后重设隐私密码</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="privacyForgotBtn">'+
'<span>找回</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-row privacy-mode-only">'+
'<div class="set-row-main">'+
'<div><div class="lab">返回主系统</div><div class="sub">退出隐私系统，返回主笔记应用</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="privacyBackToMainBtn">'+
'<span>返回</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
/* 回收站自动清空:主行给出当前保留期(下拉切换 7/14/30/60/90 天或永不),
   下面两个子项只在启用自动清空时才有意义,由 syncTrashUI 按是否 'off'
   给 #trashDaysDetail 加 is-open —— 与"快速定位按钮"的子项展开方式同款,
   避免选「永不自动清空」后仍摆着两个永远不会触发的提醒开关 */
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="trash"></span>'+
'<div><div class="lab">回收站自动清空</div><div class="sub">删除的笔记到期后自动永久清空</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="trashDaysBtn" aria-haspopup="menu" aria-expanded="false">'+
'<span id="trashDaysTxt">30 天</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'<div class="set-sub" id="trashDaysDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">临期提醒</div><div class="sub">到期前 3 天提醒一次（每天最多一次）</div></div>'+
'</div>'+
'<button class="switch" id="trashExpireWarnSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">清空提醒</div><div class="sub">自动清空后提示已清空的篇数，可一键撤回恢复</div></div>'+
'</div>'+
'<button class="switch" id="trashClearNoticeSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="key"></span>'+
'<div><div class="lab">应用权限</div><div class="sub">通知、存储访问与安装权限的状态与开启入口</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="permManageBtn">'+
'<span>管理</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 数据与备份设置页 */
'<div class="sp-page sp-page-cat" id="spCatData">'+
'<div class="set-sec">'+
/* 与"系统导航方式"完全同构:行本身不可点,只有右侧的 .dd-btn 才是入口。
   整行做成热区的做法已废弃——点击后行容器会拿到焦点/波纹态,
   从子页返回时那个"点在行上"的视觉不会自动复位 */
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="save"></span>'+
'<div><div class="lab">备份</div><div class="sub">导出、导入与自动备份</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="backupEntryBtn" type="button"><span>导出 / 导入</span><span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span></button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="stats"></span>'+
'<div><div class="lab">数据管理</div><div class="sub">存储占用、清理与重置</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="dataManageEntryBtn" type="button"><span>占用与清理</span><span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span></button>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 其他设置页 */
'<div class="sp-page sp-page-cat" id="spCatOther">'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="dl"></span>'+
'<div><div class="lab">自动检查更新</div><div class="sub">每次启动应用时在后台检查一次新版本，发现更新才提示</div></div>'+
'</div>'+
'<button class="switch" id="autoUpdateSwitch" role="switch" aria-checked="false"><i></i></button>'+
'</div>'+
'<div class="set-row set-row-dd">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="dl"></span>'+
'<div><div class="lab">更新渠道</div><div class="sub">测试版接收 alpha/beta 预发布，稳定版只接收正式版本</div></div>'+
'</div>'+
'<button class="dd-btn" id="updChannelBtn" type="button" aria-haspopup="true" aria-expanded="false"><span id="updChannelTxt">测试版</span><span class="dd-chev">▾</span></button>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 关于与法律声明设置页 */
'<div class="sp-page sp-page-cat" id="spCatAbout">'+
'<div class="set-sec">'+
'<div class="about-row"><span>应用名称</span><b>Note 𝗫</b></div>'+
/* 版本行右侧挂"检查更新"按钮:按钮状态与流程见 js/features/update/updateChecker.js;
   放在同一行而不是单开一行——版本与更新是同一件事,分两行会让人以为
   版本号不可点、更新是另一个功能;按钮用 about-row 内的行内按钮,
   不给整行加指针反馈,避免与"项目仓库""第三方许可"这类可跳转行混淆 */
'<div class="about-row about-row-upd">'+
'<span>版本</span>'+
'<b id="aboutVersion">-</b>'+
'<button class="upd-btn ripple" id="checkUpdateBtn" type="button">检查更新</button>'+
'</div>'+
/* 更新包下载进度卡:用户点“立即下载”后出现,显示百分比/已收/总大小,支持暂停/继续与取消,
   下载完成切换为“安装”按钮;由 js/features/update/updateChecker.js 驱动 */
'<div class="upd-dl-card" id="updDlCard" hidden>'+
'<div class="upd-dl-head"><span class="upd-dl-title" id="updDlTitle">正在下载</span><span class="upd-dl-pct" id="updDlPct">0%</span></div>'+
'<div class="upd-dl-bar"><div class="upd-dl-fill" id="updDlFill" style="width:0%"></div></div>'+
'<div class="upd-dl-meta"><span id="updDlSize">-</span><span id="updDlSpeed"></span></div>'+
'<div class="upd-dl-actions">'+
'<button class="upd-dl-btn" id="updDlPause" type="button">暂停</button>'+
'<button class="upd-dl-btn primary" id="updDlInstall" type="button" hidden>安装</button>'+
'<button class="upd-dl-btn danger" id="updDlCancel" type="button">取消</button>'+
'</div>'+
'</div>'+
'<div class="about-row"><span>开发者</span><b>白云工作室-BaiyunStudio</b></div>'+
/* 问题与建议:反馈渠道放在"开发者"紧后面——用户读到开发者,
   下一个问题往往就是"怎么联系他";行结构与「项目仓库」一致(about-row + lic-open-btn),
   点击行为是"复制邮箱 + 提供写信入口"(见 js/features/settings/settings.js 的 copyFeedbackMail):
   移动端 mailto 常被 WebView 拦下,复制到剪贴板在任何设备上都能落地;
   行内不追加说明文字:邮箱本身就是答案,说明句只会稀释这一行的信息密度 */
'<div class="about-row lic-open-btn ripple" id="feedbackRow">'+
'<span>问题与建议</span><b id="feedbackMail">wyc_355147@petalmail.com</b>'+
'</div>'+
/* 项目仓库:行结构与「开发者」完全一致(about-row + span + b),
   只额外挂 lic-open-btn 拿到"可点行"的指针与 hover 反馈(与第三方许可同款),
   点击行为见 js/features/settings/settings.js 的 openRepoUrl */
'<div class="about-row lic-open-btn ripple" id="repoOpenBtn">'+
'<span>项目仓库</span><b>github.com/wyc355147/NoteX</b>'+
'</div>'+
'<div class="about-row lic-open-btn ripple" id="licOpenBtn">'+
'<span>第三方许可</span>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</div>'+
'</div>'+
'<div class="agree-foot">'+
'<label class="acheck">'+
'<input type="checkbox" id="agreeCheck" checked>'+
'<span class="acheck-box"><span data-ico="check"></span></span>'+
'<span>我已阅读并同意<button class="agree-lnk" data-doc="user">《用户协议》</button>与<button class="agree-lnk" data-doc="privacy">《隐私协议》</button></span>'+
'</label>'+
'</div>'+
'</div>'+
'<div class="sp-page sp-page-sub sp-page-nav" id="spPageNav">'+
'<div class="sp-page-inner">'+
'<p class="nav-panel-tip">选择与您设备当前使用的导航方式一致的选项，应用将据此优化底部空间。</p>'+
'<div class="nav-options" id="navOptions">'+
'<button class="nav-card ripple is-on" data-nav="gesture">'+
'<div class="nav-preview">'+
'<div class="np-phone">'+
'<div class="np-screen"><i class="np-line"></i><i class="np-line short"></i><i class="np-line"></i></div>'+
'<div class="np-gesture-bar"></div>'+
'</div>'+
'</div>'+
'<div class="nav-card-info">'+
'<b>全面屏手势</b>'+
'<span>底部上滑返回桌面，侧滑返回上页</span>'+
'</div>'+
'<i class="nav-check"><span data-ico="check"></span></i>'+
'</button>'+
'<button class="nav-card ripple" data-nav="three">'+
'<div class="nav-preview">'+
'<div class="np-phone">'+
'<div class="np-screen"><i class="np-line"></i><i class="np-line short"></i><i class="np-line"></i></div>'+
'<div class="np-three-keys"><i class="npk-back"></i><i class="npk-home"></i><i class="npk-rec"></i></div>'+
'</div>'+
'</div>'+
'<div class="nav-card-info">'+
'<b>三键导航</b>'+
'<span>使用返回、主页、多任务虚拟按键</span>'+
'</div>'+
'<i class="nav-check"><span data-ico="check"></span></i>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="sp-page sp-page-sub sp-page-personalize" id="spPagePersonalize">'+
'<div class="sp-page-inner">'+
'<div class="pz-sec"><div class="pz-sec-h">外观</div>'+
'<div class="pz-group">'+
'<div class="pz-row"><span class="pz-lb">圆角</span><div class="pz-inline"><button class="pz-iq" data-dir="-2" aria-label="减小圆角"><span data-ico="minus"></span></button><span class="pz-num" id="pzRadiusVal">28</span><span class="pz-unit">px</span><button class="pz-iq" data-dir="2" aria-label="增大圆角"><span data-ico="plus"></span></button></div></div>'+
'</div>'+
'</div>'+
'<div class="pz-sec"><div class="pz-sec-h">动效</div>'+
'<div class="pz-group">'+
'<div class="pz-row"><span class="pz-lb">过渡速度</span><div class="seg seg-sm" id="pzMotionSeg"><i class="seg-thumb"></i><button data-value="instant">关闭</button><button data-value="fast">快速</button><button data-value="normal">标准</button><button data-value="slow">舒缓</button></div></div>'+
'</div>'+
'</div>'+
'<div class="pz-foot"><button class="pz-reset" id="pzResetBtn"><span data-ico="restore"></span>恢复默认</button></div>'+
'</div>'+
'</div>'+
'<div class="sp-page sp-page-sub sp-page-perm" id="spPagePerm">'+
'<div class="sp-page-inner">'+
'<div class="perm-intro"><p>这些权限只用于增强体验。点按任意一行即可申请；关闭后相关功能会提示您重新开启。</p></div>'+
'<div class="perm-list" id="permPageList"></div>'+
'</div>'+
'</div>'+
'<div class="sp-page sp-page-sub sp-page-lic" id="spPageLic">'+
'<div class="lic-list-body" id="licListBody"></div>'+
'</div>'+
'<div class="sp-page sp-page-sub sp-page-backup" id="spPageBackup">'+
'<div class="backup-selbar" id="backupSelbar">'+
'<button class="ibtn ripple" id="backupSelCancel" title="退出选择"><span data-ico="x"></span></button>'+
'<b id="backupSelCount">已选 0 项</b>'+
'<span class="flex1"></span>'+
'<button class="ibtn ripple" id="backupSelAll" title="全选"><span data-ico="checkAll"></span></button>'+
'<button class="ibtn ripple danger-i" id="backupSelDel" title="删除"><span data-ico="trash"></span></button>'+
'</div>'+
'<div class="sp-page-inner">'+
'<div class="autosave-tip" id="autosaveTip">'+
'<div class="autosave-tip-body">'+
'<button class="ibtn ripple autosave-close" id="autosaveClose" title="关闭"><span data-ico="x"></span></button>'+
'<div class="autosave-head">'+
'<div class="autosave-ico"><span data-ico="restore"></span></div>'+
'<div class="autosave-txt">'+
'<b>发现清空前的自动备份</b>'+
'<span>可将笔记与邮件恢复到清空前状态</span>'+
'</div>'+
'</div>'+
'<div class="autosave-acts">'+
'<button class="btn ripple" id="autosaveReject">拒绝并删除</button>'+
'<button class="btn btn-accent ripple" id="autosaveRestore">恢复</button>'+
'</div>'+
'</div>'+
'</div>'+
'<button class="backup-sys ripple" id="backupSysBtn">'+
'<span data-ico="up"></span>'+
'<span class="backup-sys-txt">'+
'<b>从系统文件选择器导入</b>'+
'<span>使用系统默认选择器选取 .nox 备份文件</span>'+
'</span>'+
'</button>'+
'<div class="backup-list" id="backupList"></div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 备份设置子页 */
'<div class="sp-page sp-page-sub sp-page-backupset" id="spPageBackupSet">'+
'<div class="sp-page-inner">'+

'<div class="set-sec">'+
'<button class="set-row row-btn" id="backupExportRow">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="dl"></span>'+
'<div><div class="lab">导出备份</div><div class="sub">把笔记、邮件与设置打包成备份文件</div></div>'+
'</div>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'<button class="set-row row-btn" id="backupImportRow">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="up"></span>'+
'<div><div class="lab">导入备份</div><div class="sub">从已有备份文件恢复数据</div></div>'+
'</div>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'<div class="set-sec">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="clock"></span>'+
'<div><div class="lab">自动备份</div><div class="sub">按设定的间隔自动生成备份</div></div>'+
'</div>'+
'<button class="switch" id="autoBackupSwitch" role="switch" aria-checked="true"><i></i></button>'+
'</div>'+
'<div class="set-sub" id="autoBackupDetail">'+
'<div class="set-sub-inner">'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">自动备份时长</div><div class="sub">多久自动生成一次备份</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="autoBackupEveryBtn" aria-haspopup="menu" aria-expanded="false">'+
'<span id="autoBackupEveryTxt">每天</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<div><div class="lab">备份文件上限</div><div class="sub">超出上限时自动删除最旧的一份</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="backupLimitBtn" aria-haspopup="menu" aria-expanded="false">'+
'<span id="backupLimitTxt">20 个</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
'<div class="set-row">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="checkAll"></span>'+
'<div><div class="lab">备份列表</div><div class="sub">选择备份要包含哪些数据</div></div>'+
'</div>'+
'<button class="dd-btn ripple" id="backupScopeBtn">'+
'<span id="backupScopeTxt">默认项</span>'+
'<span class="chev" data-ico="chev"></span>'+
'</button>'+
'</div>'+
'<div class="set-sub" id="backupScopeDetail">'+
'<div class="set-sub-inner" id="backupScopeList"></div>'+
'<div class="bk-scope-tip" id="backupScopeTip">隐私数据默认不勾选。勾选后隐私笔记会一并写入备份，恢复这份备份时需要隐私密码。</div>'+
'</div>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
/* @region 数据管理子页 */
'<div class="sp-page sp-page-sub sp-page-dm" id="spPageDataManage">'+
'<div class="sp-page-inner">'+

'<div class="set-sec">'+
'<div class="dm-head">'+
'<div class="dm-ring"><svg viewBox="0 0 100 100" aria-hidden="true">'+
'<circle class="dm-ring-bg" cx="50" cy="50" r="42" fill="none" stroke-width="12"></circle>'+
'<circle class="dm-ring-fg" id="dmRingFg" cx="50" cy="50" r="42" fill="none" stroke-width="12"></circle>'+
'</svg><div class="dm-ring-txt"><b id="dmTotalTxt">--</b><span>已用</span></div></div>'+
'<div class="dm-legend" id="dmLegend"></div>'+
'</div>'+
'<div class="dm-bars" id="dmBars"></div>'+
'</div>'+
'<div class="set-sec">'+
'<div class="set-sec-title">可清理</div>'+
'<div id="dmCleanList"></div>'+
'</div>'+
'<div class="set-sec dm-danger-sec">'+
'<div class="set-sec-title">危险操作</div>'+
'<button class="set-row row-btn danger-row" id="dmClearAll">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="trash"></span>'+
'<div><div class="lab">清空全部数据</div><div class="sub">从设备上彻底清除笔记、邮件、设置与备份</div></div>'+
'</div>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'<button class="set-row row-btn danger-row" id="dmResetSettings">'+
'<div class="set-row-main">'+
'<span class="lab-ico" data-ico="restore"></span>'+
'<div><div class="lab">重置所有设置</div><div class="sub">把全部设置项恢复为默认值，不影响笔记内容</div></div>'+
'</div>'+
'<span class="chev" data-ico="chev" style="transform:rotate(-90deg)"></span>'+
'</button>'+
'</div>'+
'</div>'+
'</div>'+
/* @endregion */
'</div>'+
'</section>'+
'</aside>'+
'</div>'
);
