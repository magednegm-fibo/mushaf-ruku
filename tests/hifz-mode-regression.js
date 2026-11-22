#!/usr/bin/env node
// =============================================================================
// hifz-mode-regression.js
// فحوصات وضع الحفظ المؤقت (ReaderHifz):
//   - نصوص التوست عند التفعيل/الإلغاء
//   - بقاء الآيات الظاهرة عبر تغيير الركوع
//   - الضغط المطول على رقم آية مخفية يشغّلها وتظهر تلقائيًا
//   - وضع session-based: لا visibilitychange/pagehide؛ لا إلغاء عند الرئيسية
// تشغيل:  node tests/hifz-mode-regression.js
// =============================================================================
'use strict';

const fs = require('fs');
const path = require('path');

const root = process.argv.includes('--dir')
  ? process.argv[process.argv.indexOf('--dir') + 1]
  : path.resolve(__dirname, '..');

let pass = 0, fail = 0;
function check(name, cond, detail){
  if(cond){ pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const hifz = fs.readFileSync(path.join(root, 'reader-hifz.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'home.js'), 'utf8');
const audio = fs.readFileSync(path.join(root, 'audioManager.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');

console.log('Section H1 — تفعيل / إلغاء ووضع الحالة');
{
  check(
    'تفعيل الوضع يعرض توست «تم تفعيل وضع المراجعة»',
    /showToast\('تم تفعيل وضع المراجعة'\)/.test(hifz)
  );
  check(
    'إلغاء الوضع يعرض توست «تم الغاء وضع المراجعة»',
    /showToast\('تم الغاء وضع المراجعة'\)/.test(hifz)
  );
  check(
    'enterMode يضيف class hifz-mode على body',
    /document\.body\.classList\.add\('hifz-mode'\)/.test(hifz)
  );
  check(
    'exitMode يزيل class hifz-mode من body',
    /document\.body\.classList\.remove\('hifz-mode'\)/.test(hifz)
  );
  check(
    'التفعيل بنقرة عادية على كبسولة اسم السورة (surahCartouche)',
    /els\.surahCartouche\.addEventListener\('click',\s*onCartoucheClick\)/.test(hifz) &&
    /function onCartoucheClick\(e\)[\s\S]*?toggleMode\(\);/.test(hifz) &&
    !/Gestures\.longPress[\s\S]{0,200}surahCartouche/.test(hifz)
  );
  check(
    'API عام: isActive و enter و exit',
    /isActive:\s*function\(\)\{\s*return active;\s*\}/.test(hifz) &&
    /enter:\s*enterMode/.test(hifz) &&
    /exit:\s*exitMode/.test(hifz)
  );
}

console.log('Section H2 — بقاء الآيات الظاهرة عبر تغيير الركوع');
{
  // onPageChanged يجب ألا يمسح revealed
  const onPageChangedMatch = hifz.match(/function onPageChanged\(\)\s*\{[\s\S]*?\n  \}/);
  check(
    'دالة onPageChanged موجودة',
    !!onPageChangedMatch
  );
  check(
    'onPageChanged لا يمسح revealed عند تغيير الركوع',
    onPageChangedMatch
      ? !/revealed\s*=\s*Object\.create\(null\)/.test(onPageChangedMatch[0])
      : false
  );
  check(
    'enterMode يمسح revealed عند بدء جلسة جديدة فقط',
    /function enterMode\(\)[\s\S]*?revealed\s*=\s*Object\.create\(null\)/.test(hifz)
  );
  check(
    'exitMode يمسح revealed عند الإلغاء',
    /function exitMode\(\)[\s\S]*?revealed\s*=\s*Object\.create\(null\)/.test(hifz)
  );
}

console.log('Section H3 — إظهار / إخفاء الآية');
{
  check(
    'الآية المخفية تأخذ class hifz-hidden',
    /block\.classList\.add\('hifz-hidden'\)/.test(hifz)
  );
  check(
    'الآية الظاهرة تأخذ class hifz-revealed',
    /block\.classList\.add\('hifz-revealed'\)/.test(hifz)
  );
  check(
    'الضغط على .ayah-block يبدّل الإظهار/الإخفاء أثناء الوضع النشط',
    /closest\('\.ayah-block\[data-ayah-key\]'\)/.test(hifz) && /toggleBlock\(block\)/.test(hifz)
  );
  check(
    'CSS يخفي نص الآية عند hifz-hidden مع الإبقاء على رقم الآية',
    /\.ayah-block\.hifz-hidden\s+\.quran-word/.test(css) &&
    /\.ayah-block\.hifz-hidden\s+\.ayah-num/.test(css)
  );
}

console.log('Section H4 — الضغط المطول على رقم آية مخفية يشغّلها وتظهر');
{
  check(
    'resolveTarget لا يرفض الآية المخفية',
    !/classList\.contains\('hifz-hidden'\)\s*\)\s*return null/.test(audio)
  );
  check(
    'resolveTarget يعيد رقم الآية (.ayah-num)',
    /target\.closest\('\.ayah-num'\)/.test(audio)
  );
  check(
    'onFire يستدعي ReaderHifz.noteLongPress',
    /ReaderHifz\.noteLongPress\(\)/.test(audio)
  );
  check(
    'onAyahFlowClick يبتلع النقرة التالية للضغط المطول',
    /function onAyahFlowClick[\s\S]*?swallowNextClick[\s\S]*?return;/.test(hifz) &&
    /noteLongPress:\s*noteLongPress/.test(hifz)
  );
  check(
    'الوسم يُصفَّر عند بداية لمسة جديدة (pointerdown/touchstart)',
    /addEventListener\('pointerdown',\s*clearSwallow/.test(hifz) &&
    /addEventListener\('touchstart',\s*clearSwallow/.test(hifz)
  );
  check(
    'التشغيل يمر بـ highlightAyah الذي يُظهر الآية',
    /function highlightAyah[\s\S]*?ReaderHifz\.reveal\(surah, ayah\)/.test(audio)
  );
}

console.log('Section H5 — وضع الحفظ session-based');
{
  check(
    'showHome لا يلغي وضع الحفظ',
    !/function showHome\(\)[\s\S]*?ReaderHifz\.exit\(\)/.test(home)
  );
  check(
    'لا يوجد مستمع visibilitychange يلغي الوضع',
    !/visibilitychange[\s\S]{0,200}exitMode\(\)/.test(hifz)
  );
  check(
    'لا يوجد مستمع pagehide يلغي الوضع',
    !/pagehide[\s\S]{0,120}exitMode\(\)/.test(hifz)
  );
  check(
    'الحالة في الذاكرة فقط (active يبدأ false — جلسة جديدة = وضع مغلق)',
    /var active\s*=\s*false/.test(hifz) &&
    !/localStorage|sessionStorage|saveHifz|loadHifz/.test(hifz)
  );
  check(
    'التعليق يوضح فلسفة session-based',
    /session-based/.test(hifz)
  );
}

console.log('Section H7 — اهتزاز خفيف عند الضغط');
{
  const ui = fs.readFileSync(path.join(root, 'ui.js'), 'utf8');
  const audio = fs.readFileSync(path.join(root, 'audioManager.js'), 'utf8');
  check('toggleMode (كبسولة اسم السورة) تستدعي buzz', /function toggleMode\(\)\s*\{\s*buzz\(\);/.test(hifz));
  check('toggleBlock (الآيات المخفية/الظاهرة) تستدعي buzz', /function toggleBlock[\s\S]*?buzz\(\);/.test(hifz));
  check('buzz يستخدم UI.haptic', /function buzz\(\)[\s\S]*?UI\.haptic\(\)/.test(hifz));
  check('الاهتزاز العام يشمل .page-indicator', /\.page-indicator, /.test(ui));
  check('الضغط المطول على رقم الآية للتشغيل يهتز', /onFire: function\(numEl\)[\s\S]*?UI\.haptic\(\);[\s\S]*?startLongPressPlayback\(surah, ayah\)/.test(audio));
}

console.log('Section H8 — الإظهار التلقائي أثناء الاستماع');
{
  const audio = fs.readFileSync(path.join(root, 'audioManager.js'), 'utf8');
  check('ReaderHifz.reveal في الـ API العام', /reveal:\s*revealAyah/.test(hifz));
  check('revealAyah لا يعمل إلا والوضع مفعّل', /function revealAyah\([^)]*\)\s*\{\s*if\(!active\) return;/.test(hifz));
  check('revealAyah يحفظ المفتاح في revealed', /function revealAyah[\s\S]*?revealed\[key\]\s*=\s*true/.test(hifz));
  check('highlightAyah يستدعي ReaderHifz.reveal', /function highlightAyah[\s\S]*?ReaderHifz\.reveal\(surah, ayah\)/.test(audio));
  // محاكاة وظيفية صغيرة للمنطق
  const state = { active: true, revealed: Object.create(null) };
  function sim(s, a){ if(!state.active) return; state.revealed[s + ':' + a] = true; }
  sim(2, 255);
  check('محاكاة: الآية المقروءة تُسجَّل ظاهرة', state.revealed['2:255'] === true);
  state.active = false; sim(2, 256);
  check('محاكاة: لا تسجيل خارج وضع المراجعة', !state.revealed['2:256']);
}

console.log('Section H9 — لا تُخفى الآية أثناء نطقها');
{
  check('toggleBlock لا يخفي الآية الجارية (ayah-playing) فقط',
    /function toggleBlock[\s\S]*?revealed\[key\]\s*&&\s*block\.classList\.contains\('ayah-playing'\)\)\s*return;/.test(hifz));
  check('toggleBlock لا يمنع إخفاء بقية الآيات أثناء تشغيل الصوت',
    !/function toggleBlock[\s\S]*?AudioManager[\s\S]*?delete revealed\[key\]/.test(hifz));
  check('الرجوع المبكر يسبق buzz والإخفاء',
    /function toggleBlock[\s\S]*?ayah-playing[\s\S]*?buzz\(\);[\s\S]*?delete revealed\[key\]/.test(hifz));
  check('applyToDom يُبقي الآية الجارية ظاهرة عند إعادة الرسم',
    /function applyToDom[\s\S]*?contains\('ayah-playing'\)\)\{\s*revealed\[key\]\s*=\s*true;/.test(hifz));
}

console.log('Section H10 — تفعيل الوضع أثناء التشغيل لا يوقف الصوت');
{
  const enter = hifz.slice(hifz.indexOf('function enterMode'), hifz.indexOf('function exitMode'));
  const exit = hifz.slice(hifz.indexOf('function exitMode'), hifz.indexOf('function buzz'));
  check('enterMode لا يوقف الصوت', enter.indexOf('stopListening') === -1 && enter.indexOf('AudioManager') === -1);
  check('exitMode لا يوقف الصوت', exit.indexOf('stopListening') === -1 && exit.indexOf('AudioManager') === -1);
  check('applyToDom يُبقي الآية الجارية (ayah-playing) ظاهرة عند التفعيل',
    /function applyToDom[\s\S]*?contains\('ayah-playing'\)\)\{\s*revealed\[key\]\s*=\s*true;/.test(hifz));
  check('enterMode يصفّر revealed ثم يستدعي applyToDom (باقي الآيات تُخفى)',
    /function enterMode[\s\S]*?revealed = Object\.create\(null\);[\s\S]*?applyToDom\(\);/.test(hifz));
}

console.log('Section H6 — لا مفتاح في الإعدادات (التفعيل بنقر كبسولة اسم السورة فقط)');
{
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const settings = fs.readFileSync(path.join(root, 'settings.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  check('لا يوجد مفتاح hifzModeToggle في HTML', html.indexOf('hifzModeToggle') === -1);
  check('app.js لا يربط hifzModeToggle', app.indexOf('hifzModeToggle') === -1);
  check('settings.js لا يشير إلى hifzModeToggle', settings.indexOf('hifzModeToggle') === -1);
  check('reader-hifz لا يشير إلى hifzModeToggle', hifz.indexOf('hifzModeToggle') === -1);
}

console.log('');
console.log('Result: ' + pass + ' passed, ' + fail + ' failed');
if(fail) process.exit(1);
