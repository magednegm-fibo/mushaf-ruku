// ReaderHifz: وضع الحفظ والمراجعة على صفحة الركوع (session-based).
// تفعيل/إلغاء بالنقر على كبسولة اسم السورة (زر عادي).
// الضغط على مكان الآية: إظهار إن كانت مخفية، وإخفاء إن كانت ظاهرة.
// الحالة في الذاكرة فقط — تبقى طوال الجلسة وتُصفَّر مع جلسة جديدة (reload).
// لا يغيّر نص المصحف في data.js؛ يعمل فقط على طبقة العرض (.ayah-block).
(function(){
  'use strict';

  var els, showToast;
  var active = false;
  // مفاتيح الآيات الظاهرة أثناء وضع الحفظ (تبقى محفوظة عبر تغيير الركوع): "s:a"
  var revealed = Object.create(null);

  function getBlocks(){
    if(!els || !els.ayahFlow) return [];
    return Array.prototype.slice.call(
      els.ayahFlow.querySelectorAll('.ayah-block[data-ayah-key]')
    );
  }

  function updateUi(){
    if(els.surahCartouche){
      els.surahCartouche.classList.toggle('hifz-active', active);
    }
  }

  function applyToDom(){
    var blocks = getBlocks();
    blocks.forEach(function(block){
      var key = block.getAttribute('data-ayah-key');
      if(!active){
        block.classList.remove('hifz-hidden', 'hifz-revealed');
        return;
      }
      // الآية التي تُقرأ الآن لا تُخفى: عند التفعيل أثناء التشغيل أو عند إعادة الرسم
      if(!revealed[key] && block.classList.contains('ayah-playing')){
        revealed[key] = true;
      }
      if(revealed[key]){
        block.classList.remove('hifz-hidden');
        block.classList.add('hifz-revealed');
      }else{
        block.classList.add('hifz-hidden');
        block.classList.remove('hifz-revealed');
      }
    });
    updateUi();
  }

  function enterMode(){
    // لا يتوقف الصوت عند التفعيل: تُخفى كل الآيات ما عدا الآية الجارية فقط
    // (applyToDom يُبقي الآية ذات ayah-playing ظاهرة)، وتظهر الباقية تباعًا عند قراءتها.
    active = true;
    revealed = Object.create(null);
    if(document.body) document.body.classList.add('hifz-mode');
    applyToDom();
    if(showToast) showToast('تم تفعيل وضع المراجعة');
  }

  function exitMode(){
    active = false;
    revealed = Object.create(null);
    if(document.body) document.body.classList.remove('hifz-mode');
    applyToDom();
    if(showToast) showToast('تم الغاء وضع المراجعة');
  }

  // نبضة اهتزاز خفيفة (نفس UI.haptic المستخدمة في بقية التطبيق)
  function buzz(){
    try{ if(window.UI && typeof UI.haptic === 'function') UI.haptic(); }catch(_e){}
  }

  function toggleMode(){
    buzz();
    if(active) exitMode();
    else enterMode();
  }

  function toggleBlock(block){
    if(!active || !block) return;
    var key = block.getAttribute('data-ayah-key');
    if(!key) return;
    // الآية التي تُقرأ الآن فقط لا يمكن إخفاؤها؛ يمكن إخفاؤها بعد انتهاء قراءتها،
    // وبقية الآيات الظاهرة يمكن إخفاؤها في أي وقت.
    if(revealed[key] && block.classList.contains('ayah-playing')) return;
    buzz();
    if(revealed[key]){
      delete revealed[key];
      block.classList.add('hifz-hidden');
      block.classList.remove('hifz-revealed');
    }else{
      revealed[key] = true;
      block.classList.remove('hifz-hidden');
      block.classList.add('hifz-revealed');
    }
  }

  // يُستدعى من مشغّل الصوت عند بدء قراءة كل آية: تظهر الآية تلقائيًا أثناء
  // الاستماع في وضع المراجعة. الحالة تُحفظ بالمفتاح حتى لو لم تُرسم الآية بعد
  // (ركوع/صفحة تالية) فتظهر عند رسمها عبر onAfterRender.
  function revealAyah(surah, ayah){
    if(!active) return;
    var key = surah + ':' + ayah;
    if(revealed[key]) return;
    revealed[key] = true;
    getBlocks().forEach(function(block){
      if(block.getAttribute('data-ayah-key') === key){
        block.classList.remove('hifz-hidden');
        block.classList.add('hifz-revealed');
      }
    });
  }

  // ضغط مطول لتشغيل آية (على رقمها) انتهى للتو: نبتلع النقرة التي قد تتبع رفع
  // الإصبع حتى لا تُخفي الآية التي ظهرت. يُصفَّر الوسم مع بداية أي لمسة جديدة.
  var swallowNextClick = false;
  function noteLongPress(){ swallowNextClick = active; }
  function clearSwallow(){ swallowNextClick = false; }

  function onAyahFlowClick(e){
    if(!active) return;
    if(swallowNextClick){
      swallowNextClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    var t = e.target;
    if(!t || !t.closest) return;
    var block = t.closest('.ayah-block[data-ayah-key]');
    if(!block) return;
    e.preventDefault();
    e.stopPropagation();
    toggleBlock(block);
  }

  function onAfterRender(){
    if(!active){
      getBlocks().forEach(function(b){
        b.classList.remove('hifz-hidden', 'hifz-revealed');
      });
      updateUi();
      return;
    }
    applyToDom();
  }

  function onPageChanged(){
    // لا نمسح revealed عند تغيير الركوع، عشان الآيات اللي أظهرها المستخدم
    // تفضل ظاهرة لما يرجع لنفس الركوع أو لأي ركوع تاني وهو لسه في وضع الحفظ.
  }

  function isPillTarget(t){
    if(!t || !t.closest || !els || !els.surahCartouche) return false;
    var name = t.closest('.surah-name-plain');
    return !!name && name === els.surahCartouche.firstElementChild;
  }

  function onCartoucheClick(e){
    // النقر على البسملة أو الفاصل أو اسم سورة ثانية لا يغيّر الوضع
    if(!isPillTarget(e.target)) return;
    e.preventDefault();
    toggleMode();
  }

  function onCartoucheKeydown(e){
    // دعم لوحة المفاتيح لعنصر role="button"
    if(e.target !== els.surahCartouche) return;
    if(e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    toggleMode();
  }

  function bind(){
    // زر وضع المراجعة: نقرة عادية على كبسولة اسم السورة (أول اسم في الإطار).
    // التفويض (delegation) على الإطار لأن محتواه يُعاد بناؤه عند تغيير الصفحة.
    if(els.surahCartouche){
      els.surahCartouche.addEventListener('click', onCartoucheClick);
      els.surahCartouche.addEventListener('keydown', onCartoucheKeydown);
    }
    if(els.ayahFlow){
      els.ayahFlow.addEventListener('click', onAyahFlowClick);
      els.ayahFlow.addEventListener('pointerdown', clearSwallow, true);
      els.ayahFlow.addEventListener('touchstart', clearSwallow, {capture: true, passive: true});
    }
    // وضع الحفظ المؤقت session-based: الحالة في الذاكرة فقط (active/revealed).
    // تبقى طوال الجلسة الحالية (بما فيها الرجوع للرئيسية والخلفية وقفل الشاشة)
    // وتُصفَّر تلقائيًا مع جلسة جديدة عند إعادة تحميل الصفحة / فتح التطبيق من جديد.
    // لا نربط الإلغاء بـ visibilitychange ولا pagehide.
  }

  function init(deps){
    els = deps.els;
    showToast = deps.showToast || function(){};
    bind();
    updateUi();
  }

  window.ReaderHifz = {
    init: init,
    onAfterRender: onAfterRender,
    onPageChanged: onPageChanged,
    isActive: function(){ return active; },
    reveal: revealAyah,
    noteLongPress: noteLongPress,
    enter: enterMode,
    exit: exitMode
  };
})();

