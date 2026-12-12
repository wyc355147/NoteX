/*
* @file       js/resources/agreements.js
* @description 用户协议与隐私协议正文原始数据（中文基线 + 完整英文）
* @version     1.2.0
*/
'use strict';
/* @region 协议原始数据 */
/* 协议正文唯一原始数据源:协议查看面板与首次引导直接读取本常量,
 笔记列表中的协议笔记仅为同源副本,删除副本不影响协议查看。
 AGREEMENT_VERSION 是"用户已读过哪一版"的判定依据:
 与 localStorage 里的 yunji.agreementVer 比对,不一致时由
 js/features/legal/agreementNotice.js 发一封应用内邮件说明变更。
 改动协议正文时务必同步递增该常量,否则老用户收不到通知。 */
const AGREEMENT_VERSION='2026-11-19';
const AGREEMENT_UPDATED_AT='2026年11月19日';
const AGREEMENT_TITLES={
user:'Note 𝗫 用户协议',
privacy:'Note 𝗫 隐私协议'
};
/* 中英协议共用同一版本号与更新日期:法律状态只有一份,语言只是呈现形式。
   AGREEMENTS_BASE 是中文基线,AGREEMENTS_EN 是完整英文正文,
   agreementText(type,lang) 按生效语言选取,两者缺一不可。 */
const AGREEMENTS_BASE={
user:`**版本 2.0.0-alpha01｜最后更新：${AGREEMENT_UPDATED_AT}｜生效日期：${AGREEMENT_UPDATED_AT}**

欢迎使用 Note 𝗫（以下简称"本软件"）。本软件由白云工作室（BaiyunStudio，以下简称"我们"）开发与维护。

请您在使用前完整阅读本协议。**您安装、启动或继续使用本软件，即表示您已阅读并同意本协议的全部内容**；如不同意，请停止使用并卸载本软件。

## 一、协议范围

1. 本协议是您与我们之间就本软件的使用达成的约定，与《Note 𝗫 隐私协议》共同构成完整约定。
2. 两份协议可随时在「设置 → 关于 → 用户协议 / 隐私协议」以及首次启动的引导页中查阅。
3. 协议更新后，我们会通过应用内「邮箱」向您发送一封说明邮件，并在协议顶部标注新的更新日期与版本号。

## 二、使用许可

1. 我们授予您一项个人、非独占、不可转让、不可再许可的许可，用于在您自己拥有或控制的设备上安装和使用本软件。
2. 本软件免费提供，不含内购、订阅或广告。**未经书面许可，不得将本软件用于商业目的**，包括但不限于转售、出租、二次分发、预装销售；商业合作请与我们联系。
3. 您不得对本软件进行反向工程、反编译、拆包、修改或制作衍生版本，不得移除或更改版权标识与许可声明。

## 三、您的数据与备份责任

1. 您在本软件中创建的笔记、邮件、标签、图片、附件与设置等内容，**所有权归您**。
2. 本软件不提供云端账户与服务器存储，数据保存在您的设备本地。我们无法访问、导出、备份或恢复其中任何内容。
3. 数据可能因设备故障、系统升级、误操作、卸载、密码遗忘、存储空间清理等原因丢失。**请定期使用「设置 → 数据与备份 → 导出备份」自行备份**，这是目前最可靠的保护方式。
4. 密码类信息（应用锁、隐私空间）不以可还原的形式保存，**遗忘后无法找回**：应用锁可以重新设置，隐私空间只能重置并清除其中数据。

## 四、功能说明与使用边界

1. **本地优先**：除「检查更新」外，书写、整理、搜索、统计、备份、应用锁与隐私空间等核心功能均在本机完成，不需要网络。
2. **应用内「邮箱」**：这是随应用附带的本地消息模块，用于接收版本说明与功能通知，**不是真实的电子邮件服务**，不连接任何邮件服务器，也不会向外部地址收发信件。
3. **检查更新**：仅当您主动点击时，本软件才会向 GitHub 请求最新发行版本信息，具体说明见《隐私协议》「网络与第三方」。
4. **人性化关注**：问候与提醒文案全部在本地生成，不调用任何模型，不读取笔记正文，只使用篇数、字数、时间等计数信息。
5. **备份文件**：导出的备份由您自行保管，其中包含您的笔记内容（加密后）。请勿上传至公开位置或分享给他人。
6. 您承诺不利用本软件存储、制作或传播违反法律法规、侵犯他人合法权益或含恶意代码的内容。

## 五、免责声明

1. 本软件按"现状"提供。我们会持续改进，但**不保证**软件无错误、不中断或与所有设备、系统版本兼容。
2. 在法律允许的最大范围内，对于因使用或无法使用本软件造成的间接损失、数据丢失、利润损失等，我们不承担责任；因我们故意或重大过失造成的损失除外。
3. 您应自行判断并使用备份功能保护数据。

## 六、协议的变更与通知

1. 我们可能因法律法规变化或功能调整更新本协议，更新时会在协议顶部标注新的更新日期与版本号。
2. **协议更新后，您下次进入应用时会在应用内「邮箱」收到一封通知邮件**，说明本次变更要点。
3. 更新后您继续使用本软件，即视为接受更新后的协议；如不接受，请停止使用。

## 七、终止

1. 您可以随时卸载本软件以终止本协议，卸载会同时删除设备上的本地数据。
2. 如您严重违反本协议，我们可终止您使用本软件的权利。

## 八、法律适用与争议解决

1. 本协议适用中华人民共和国法律。
2. 因本协议产生的争议，双方应友好协商；协商不成的，可向我们所在地有管辖权的人民法院提起诉讼。

## 九、联系我们

**开发者：** 白云工作室（BaiyunStudio）
**联系邮箱：** wyc_355147@petalmail.com

我们会在 15 个工作日内回复您。

---

**感谢您选择 Note 𝗫，祝您书写愉快。**`,
privacy:`**版本 2.0.0-alpha01｜最后更新：${AGREEMENT_UPDATED_AT}｜生效日期：${AGREEMENT_UPDATED_AT}**

白云工作室（BaiyunStudio，以下简称"我们"）重视您的隐私。本协议说明 Note 𝗫（以下简称"本软件"）如何处理与您有关的信息。请您在使用前仔细阅读。

## 一、总则

1. 本软件为**本地优先**应用：不要求注册账号、不绑定手机号或邮箱、不使用第三方统计或广告 SDK。
2. **我们不收集、不上传、不共享您的个人信息与使用数据。**
3. 本协议与《Note 𝗫 用户协议》共同构成完整约定。

## 二、留存在您设备上的数据

以下内容仅保存在您的设备上，我们无法访问：

- **笔记**：标题、正文、标签、颜色标记、置顶与收藏状态、创建与更新时间；
- **邮件**：应用内消息的标题、正文与已读状态（本地消息模块，非真实邮件）；
- **图片与附件**：笔记图片、头像等资源；
- **设置**：主题、编辑偏好、备份设置、提醒开关等；
- **使用计数**：篇数、字数、使用天数、编辑时段等计数，用于统计与提醒；
- **密码校验值**：应用锁与隐私空间经派生得到的校验值（不可还原为密码）；
- **备份文件**：仅在您主动导出时生成，存放在您选择的位置。

补充说明：

- 本地数据以加密形式存储，解密密钥保存在本机，不写入明文、也不上传；
- 备份文件同样加密。**设置了密码的系统只能由您的密码解开，我们无法解密**；未设置密码的部分依赖本机密钥，换机后可能无法恢复，建议为重要数据设置密码；
- 卸载本软件会删除上述本地数据（您已另行导出的备份文件除外）。

## 三、权限使用

- **存储与文件读写**：用于保存笔记与附件、导出与导入备份。属核心功能所需；拒绝后备份与附件相关功能不可用。
- **系统通知通道**（若设备支持）：用于以系统通知形式呈现备份完成等本地生成的提示。属可选能力；未授权时改为应用内提示。

我们**不申请**与功能无关的权限：不使用麦克风、相机、通讯录、短信、位置信息，也不采集设备标识符（IMEI、MAC 地址、Android ID、OAID 等）。

## 四、网络与第三方

1. **唯一的网络行为是「检查更新」**：当您主动点击时，本软件向 GitHub 请求最新发行版本信息。该请求会向 GitHub 发送常规技术信息（如 IP 地址、User-Agent、当前版本号），由 GitHub 按其自身隐私政策处理。除此之外，本软件不发起任何网络请求。
2. 本软件**不含广告 SDK、统计分析 SDK、社交登录组件与推送服务**。
3. 内置第三方组件（markdown-it、霞鹜文楷、MiSans Global）随应用一同打包，**运行时不联网、不上报数据**；许可文本可在「设置 → 关于 → 第三方许可」查看。
4. 您通过系统分享功能把笔记发送至其他应用时，内容由您选择的目标应用处理，不再受本协议约束。

## 五、数据安全

1. 本地数据以加密形式存储，密钥随机生成并保存在本机，不写入明文。
2. 应用锁与隐私空间只保存密码的校验值，**密码本身不被保存，也无法反向还原**。
3. 隐私空间使用独立的加密密钥与独立密码，其内容不进入主系统的列表、搜索、统计与提醒。
4. 由于数据仅在本地，风险主要来自设备本身：请为设备设置锁屏、避免在公共或共享设备上保存敏感内容，并定期导出备份。

## 六、信息的共享与披露

1. 我们不出售、不共享、不转让您的任何数据——因为我们并不持有这些数据。
2. 仅在您主动导出、分享或备份时，相关内容才会离开本软件，去向由您决定。
3. 如法律法规要求提供相关信息，我们因不持有您的数据而无法提供。

## 七、数据删除与保留

- **删除单条笔记**：先进入回收站，可恢复；彻底删除后不可恢复。
- **卸载本软件**：设备上的本地数据一并删除。
- **已导出的备份文件**：由您自行管理，是否删除完全取决于您。

## 八、未成年人保护

本软件不面向 14 周岁以下儿童单独提供服务。若您是未成年人，请在监护人指导下使用，并请监护人阅读本协议。

## 九、本协议的更新

1. 功能或法规发生变化时，我们会更新本协议，并在协议顶部标注新的更新日期与版本号。
2. **更新后，您下次进入应用时会收到一封应用内邮件通知**，说明本次变更要点。
3. 您继续使用本软件，即视为接受更新后的协议。

## 十、您的权利

由于数据保存在您的设备上，您可随时自行：查看、编辑、导出、删除笔记与附件；关闭提醒；拒绝或收回权限；清除全部数据；卸载应用。上述操作无需向我们申请。

## 十一、联系我们

**开发者：** 白云工作室（BaiyunStudio）
**联系邮箱：** wyc_355147@petalmail.com

我们会在 15 个工作日内回复您。

---

**感谢您信任 Note 𝗫，我们会持续保护您的隐私。**`
};
/* @endregion */
/* @region 英文协议正文 */
/* 英文界面下查看协议必须看到英文正文,而不是中文原文的机器翻译残留。
   两份协议与中文版逐条对应;版本号 AGREEMENT_VERSION 共用,因此一次更新
   同时覆盖两种语言,不存在"中文更新了英文没跟上"的漂移。
   与 i18n 短语表分离的原因:协议是成篇的法律文本,按段落整体替换比
   按短语匹配可靠得多,也避免把条款措辞译走样。 */
const AGREEMENT_UPDATED_AT_EN='November 19, 2026';
const AGREEMENTS_EN={
user:`**Version 2.0.0-alpha01 | Last updated: ${AGREEMENT_UPDATED_AT_EN} | Effective: ${AGREEMENT_UPDATED_AT_EN}**

Welcome to Note 𝗫 (the "App"), developed and maintained by BaiyunStudio ("we", "us").

Please read this agreement in full before using the App. **By installing, launching, or continuing to use the App, you confirm that you have read and agreed to all of its terms.** If you do not agree, please stop using and uninstall the App.

## 1. Scope of this agreement

1. This agreement is an understanding between you and us regarding use of the App; together with the Note 𝗫 Privacy Policy it forms the complete agreement.
2. Both documents are available at any time under Settings → About → Terms of Service / Privacy Policy, and in the first-launch onboarding screen.
3. When the agreement is updated, we send you an explanation through the in-app "Mail" module and mark the new update date and version number at the top of the document.

## 2. Licence to use

1. We grant you a personal, non-exclusive, non-transferable, non-sublicensable licence to install and use the App on devices you own or control.
2. The App is provided free of charge, with no in-app purchases, subscriptions, or advertising. **Commercial use is not permitted without written permission**, including resale, rental, redistribution, or pre-installation for sale; contact us about commercial partnerships.
3. You may not reverse engineer, decompile, unpack, modify, or create derivative works of the App, nor remove or alter copyright notices and licence declarations.

## 3. Your data and backup responsibility

1. You **own** the notes, mail, tags, images, attachments, and settings you create in the App.
2. The App provides no cloud account or server storage; data stays locally on your device. We cannot access, export, back up, or restore any of it.
3. Data may be lost through device failure, system upgrades, accidental deletion, uninstalling, forgotten passwords, or storage cleanup. **Use Settings → Data & Backup → Export backup regularly to back it up yourself** — this is the most reliable protection available.
4. Password-derived information (app lock, private space) is not stored in a recoverable form and **cannot be retrieved if forgotten**: the app lock can be reset, while the private space can only be reset, clearing its data.

## 4. Functions and limits of use

1. **Local first**: apart from "Check for updates", all core functions — writing, organising, searching, statistics, backup, app lock, and private space — run on your device without a network.
2. **In-app "Mail"**: a local messaging module bundled with the App for release notes and feature notices. It is **not a real email service**, connects to no mail server, and sends or receives nothing to or from external addresses.
3. **Check for updates**: only when you actively tap it does the App request the latest release information from GitHub; see "Network and third parties" in the Privacy Policy.
4. **Human touches**: greetings and reminders are generated entirely on-device, call no model, and read no note content — only counts such as note count, word count, and time.
5. **Backup files**: exported backups are your responsibility and contain your note content (encrypted). Do not upload them to public locations or share them with others.
6. You undertake not to use the App to store, create, or distribute content that violates laws, infringes others' legitimate rights, or contains malicious code.

## 5. Disclaimer

1. The App is provided "as is". We will keep improving it but **do not guarantee** it is error-free, uninterrupted, or compatible with all devices and system versions.
2. To the maximum extent permitted by law, we are not liable for indirect loss, data loss, or loss of profit arising from use or inability to use the App, except for loss caused by our intent or gross negligence.
3. You are responsible for protecting your data using the backup function.

## 6. Changes and notices

1. We may update this agreement due to legal or functional changes, marking the new update date and version number at the top.
2. **After an update, you will receive a notice email in the in-app "Mail" the next time you open the App**, summarising the changes.
3. Continued use after an update means you accept the updated agreement; if you do not accept it, please stop using the App.

## 7. Termination

1. You may terminate this agreement at any time by uninstalling the App, which also deletes its local data from the device.
2. If you seriously violate this agreement, we may terminate your right to use the App.

## 8. Governing law and disputes

1. This agreement is governed by the laws of the People's Republic of China.
2. Disputes arising from this agreement should first be resolved through friendly negotiation; failing that, either party may bring a lawsuit before a people's court with jurisdiction at our location.

## 9. Contact us

**Developer:** BaiyunStudio
**Contact email:** wyc_355147@petalmail.com

We reply within 15 business days.

---

**Thank you for choosing Note 𝗫. Happy writing.**`,
privacy:`**Version 2.0.0-alpha01 | Last updated: ${AGREEMENT_UPDATED_AT_EN} | Effective: ${AGREEMENT_UPDATED_AT_EN}**

BaiyunStudio ("we", "us") values your privacy. This policy explains how Note 𝗫 (the "App") handles information about you. Please read it carefully before use.

## 1. General

1. The App is **local first**: no account registration, no phone number or email binding, no third-party analytics or advertising SDKs.
2. **We do not collect, upload, or share your personal information or usage data.**
3. This policy, together with the Note 𝗫 Terms of Service, forms the complete agreement.

## 2. Data kept on your device

The following are stored only on your device and are inaccessible to us:

- **Notes**: titles, bodies, tags, colour markers, pinned and starred status, and creation and update times;
- **Mail**: titles, bodies, and read status of in-app messages (a local messaging module, not real email);
- **Images and attachments**: note images, avatars, and other resources;
- **Settings**: theme, editing preferences, backup settings, reminder switches, and so on;
- **Usage counters**: note count, word count, days in use, editing time slots, and similar counts used for statistics and reminders;
- **Password verification values**: values derived for the app lock and private space (cannot be reversed into the password);
- **Backup files**: generated only when you actively export them, stored where you choose.

Additional notes:

- Local data is encrypted, with the decryption key kept on the device — never written in plaintext or uploaded;
- Backups are encrypted too. **A system protected by a password can only be opened with your password; we cannot decrypt it.** Parts without a password rely on the on-device key and may not be recoverable on another device — set a password for important data;
- Uninstalling the App deletes the local data above (except backup files you exported separately).

## 3. Permissions

- **Storage and file access**: used to save notes and attachments and to export and import backups. Required for core functions; refusing it disables backup and attachment features.
- **System notification channel** (where supported): used to present locally generated notices such as backup completion as system notifications. Optional; falls back to in-app notices when not granted.

We **do not request** permissions unrelated to functionality: no microphone, camera, contacts, SMS, or location, and no collection of device identifiers (IMEI, MAC address, Android ID, OAID, etc.).

## 4. Network and third parties

1. **The only network activity is "Check for updates"**: when you actively tap it, the App requests the latest release information from GitHub. That request sends ordinary technical information (such as IP address, User-Agent, and current version) to GitHub, handled under GitHub's own privacy policy. The App makes no other network requests.
2. The App **contains no advertising SDK, analytics SDK, social-login component, or push service**.
3. Bundled third-party components (markdown-it, LXGW WenKai, MiSans Global) ship with the App and **neither connect to the network nor report data at runtime**; their licences are available under Settings → About → Third-party licences.
4. When you share a note to another app through the system share sheet, the content is handled by the app you choose and is no longer covered by this policy.

## 5. Data security

1. Local data is encrypted with a randomly generated key kept on the device, never written in plaintext.
2. The app lock and private space store only a password verification value — **the password itself is neither stored nor reversible**.
3. The private space uses its own encryption key and password; its content never enters the main system's lists, search, statistics, or reminders.
4. Because data stays local, risks mainly come from the device itself: use a screen lock, avoid storing sensitive content on public or shared devices, and export backups regularly.

## 6. Sharing and disclosure

1. We do not sell, share, or transfer any of your data — because we do not hold it.
2. Content leaves the App only when you actively export, share, or back it up, and its destination is up to you.
3. If the law requires information we do not hold, we cannot provide it.

## 7. Deletion and retention

- **Deleting a single note**: it first moves to the trash and can be restored; once permanently deleted, it cannot be recovered.
- **Uninstalling the App**: local data on the device is deleted with it.
- **Exported backup files**: managed by you; whether to delete them is entirely your decision.

## 8. Children

The App does not provide services designed specifically for children under 14. If you are a minor, use it under a guardian's guidance and ask your guardian to read this policy.

## 9. Updates to this policy

1. We update this policy when functions or regulations change, marking the new update date and version number at the top.
2. **After an update, you will receive an in-app notice the next time you open the App**, summarising the changes.
3. Continued use means you accept the updated policy.

## 10. Your rights

Because data stays on your device, you may at any time view, edit, export, and delete notes and attachments; turn off reminders; refuse or revoke permissions; clear all data; or uninstall the App. None of these requires asking us.

## 11. Contact us

**Developer:** BaiyunStudio
**Contact email:** wyc_355147@petalmail.com

We reply within 15 business days.

---

**Thank you for trusting Note 𝗫. We will keep protecting your privacy.**`
};
/* @endregion */
/* @region 按当前语言取协议 */
/* 英文界面下必须显示英文协议,否则"完整英文支持"在设置→关于这一页断裂。
   取用时才判断语言(而非初始化时快照),这样运行期切换语言后再次打开
   协议面板也能立刻拿到正确语言,无需重载应用。
   i18nLang() 在 i18n.js 之前不可用时回落到汉语基线,保证首屏不空。 */
const AGREEMENT_TITLES_EN={
user:'Note 𝗫 Terms of Service',
privacy:'Note 𝗫 Privacy Policy'
};
function agreementTexts(){
var en=(typeof i18nLang==='function'&&i18nLang()==='en');
return {
titles:en?AGREEMENT_TITLES_EN:AGREEMENT_TITLES,
bodies:en?AGREEMENTS_EN:AGREEMENTS_BASE
};
}
/* @endregion */
