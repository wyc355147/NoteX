/*
* @file       mails/v100.js
* @description 内置邮件：Note 𝗫 首次发布说明
* @version     1.2.3
*/
'use strict';
/* @region 邮件定义 */
(window.MAIL_SEEDS=window.MAIL_SEEDS||[]).push({
slug:'v100-launch',
kind:'update',
from:{name:'白云工作室-BaiyunStudio',address:'wyc_355147@petalmail.com'},
to:{name:'Note 𝗫 用户',address:'you@notex.local'},
subject:'Note 𝗫 正式与您见面',
tags:['更新'],
meta:{version:'1.0.0'},
body:`您好，Note 𝗫 正式与您见面了。
感谢您选择我们。愿这里成为您安心书写的地方。
祝您书写愉快。
—— 白云工作室-BaiyunStudio`,
/* 多语言渲染用文案:不改库内正文(备份跨设备按各自语言渲染),
   由 mailCore 的 mailSubject/mailBody 在渲染层按当前语言取用 */
i18n:{
en:{subject:'Note 𝗫 is here',body:'Hello,\nNote 𝗫 has officially launched.\nThank you for choosing us. May this become a place where you can write with peace of mind.\nHappy writing.\n—— BaiyunStudio'},
ja:{subject:'Note 𝗫 が登場しました',body:'こんにちは、Note 𝗫 が正式にリリースされました。\nお選びいただきありがとうございます。ここが安心して書ける場所になりますように。\nよい執筆を。\n—— 白雲工作室-BaiyunStudio'},
ru:{subject:'Note 𝗫 теперь с вами',body:'Здравствуйте! Note 𝗫 официально с вами.\nСпасибо, что выбрали нас. Пусть это станет местом, где вы можете писать спокойно.\nПриятного письма.\n—— 白云工作室-BaiyunStudio'},
'zh-TW':{subject:'Note 𝗫 正式與您見面',body:'您好，Note 𝗫 正式與您見面了。\n感謝您選擇我們。願這裡成為您安心書寫的地方。\n祝您書寫愉快。\n—— 白雲工作室-BaiyunStudio'}
}
});
/* @endregion */