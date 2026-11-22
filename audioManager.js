// AudioManager: every audio-related function in this app, in one place —
// streaming playback (ruku / whole surah / single ayah), the lazy Audio
// element, reciter selection, the "listen" button state, and the
// time-synced auto-scroll that follows playback for ayaat taller than the
// screen. Nothing outside this file touches an Audio element or
// listenState directly.
//
// Loaded before app.js (see index.html). Call AudioManager.init(deps)
// once, after `els` and `state` exist, to wire everything up; deps:
//   { PAGES, state, els, goTo, showToast, saveState }
// Exposed as window.AudioManager.
(function(){
  'use strict';

  var PAGES, state, els, goTo, showToast, saveState;

  // ---------------------------------------------------------------------
  // Streams ayah-by-ayah audio for the ruku currently on screen from
  // EveryAyah.com (Abdul Basit Abdul Samad / Muhammad Jibreel, Murattal).
  // Audio is never bundled or cached — purely live streaming, so it
  // naturally requires an internet connection and fails gracefully (via
  // the toast) if there isn't one, per the deliberate decision not to add
  // offline caching.
  // ---------------------------------------------------------------------
  var RECITER_FOLDERS = {
    // Husary_64kbps is the Murattal set (not Husary_Mujawwad_64kbps, which
    // is a different — Mujawwad — style by the same reciter).
    husary: 'Husary_64kbps',
    // No 64kbps Murattal set exists for Minshawi on EveryAyah (only
    // Murattal 128kbps and the separate Mujawwad style) — 128kbps used
    // here as the only Murattal option available, unlike the other
    // reciters above which have a 64kbps Murattal set.
    minshawi: 'Minshawy_Murattal_128kbps',
    abdulbasit: 'Abdul_Basit_Murattal_64kbps',
    jibreel: 'Muhammad_Jibreel_64kbps'
  };
  var RECITER_NAMES = {
    husary: 'محمود خليل الحصري',
    minshawi: 'محمد صديق المنشاوي',
    abdulbasit: 'عبدالباسط عبدالصمد',
    jibreel: 'محمد جبريل'
  };
  function currentReciterFolder(){
    return RECITER_FOLDERS[state.reciter] || RECITER_FOLDERS.abdulbasit;
  }

  // Lazy: no Audio element is created (and no network/decoder resources
  // reserved by the browser for it) until the reader actually presses
  // play for the first time — most sessions never touch listening at
  // all, so there's no reason to pay for it at startup.
  var audioPlayer = null;
  var audioPlayerCreated = false;
  // سرعة تشغيل التلاوة (الإعدادات): applied to the Audio element itself via
  // the native `playbackRate` property (pitch-corrected by the browser),
  // not by re-fetching different audio files — so it works uniformly for
  // every reciter/quality combination with zero extra network cost.
  function applyPlaybackRate(player){
    if(!player) return;
    try{ player.playbackRate = state.playbackRate || 1; }catch(e){}
  }
  function getAudioPlayer(){
    if(audioPlayerCreated) return audioPlayer;
    audioPlayerCreated = true;
    audioPlayer = (typeof Audio !== 'undefined') ? new Audio() : null;
    applyPlaybackRate(audioPlayer);
    if(audioPlayer){
      audioPlayer.addEventListener('playing', function(){
        // نفس حارس مستمع 'ended' تحت مباشرة: 'playing' متأخر/عالق يخص
        // محاولة تجاوزها الزمن (مثلاً وصل بعد stopListening()) لازم
        // يتجاهَل بدل ما يعيد ضبط loading أو يشغّل prefetch لهدف محدش
        // بيستمع له فعليًا — نفس فئة سلوك المتصفح/الـWebView الموثقة في
        // تعليق attachErrorGuard تحت، بس لحدث 'playing' بدل 'error'.
        if(!listenState.playing) return;
        listenState.loading = false;
        updateListenButton();
        // الآية الحالية بدأت التشغيل فعليًا بنجاح — الشرط الوحيد لبدء
        // تحميل الآية التالية في الخلفية (شوف تعليق prefetchAyahAudio
        // فوق لتفاصيل القواعد).
        prefetchAyahAudio(peekNextAudioUrl());
      });
      audioPlayer.addEventListener('ended', function(){
        if(!listenState.playing) return;
        // البسملة أول السورة لمسار "الاستماع للركوع"/"تشغيل آية واحدة"
        // (playAyahAt — انظر بسملةBismillahThenAyah وplayAyahAt تحت):
        // اللي انتهى للتو كان البسملة نفسها، مش الآية — كمّل بتشغيل
        // الآية الحقيقية دلوقتي، من غير المرور بمنطق "تكرار تلاوة
        // الآية" تحت (البسملة بتتشغل مرة واحدة بس، بالظبط زي معالجة
        // بسملة الـplaylist اللي تحت مباشرة).
        if(listenState.bismillahFor){
          var bTarget = listenState.bismillahFor;
          listenState.bismillahFor = null;
          playAyahAt(bTarget.pageIdx, bTarget.ayahIdx, bTarget.mode, {afterBismillah: true});
          return;
        }
        // البسملة clips (see insertBismillahBeforeSurahs) are a one-off
        // intro, not a recited ayah — "تكرار تلاوة الآية" must never repeat
        // them 2-3x along with the real ayah that follows. Skip the whole
        // repeat block for them and go straight to advancing the playlist.
        var currentItem = (listenState.playlist && listenState.playlist[listenState.playlistIndex]) || null;
        if(currentItem && currentItem.bismillah){
          playSurahPlaylistAt(listenState.playlist, listenState.playlistIndex + 1, listenState.mode);
          return;
        }
        // "تكرار تلاوة الآية" (الإعدادات): replay the ayah that just
        // finished, in place, until it has played the configured number of
        // times — before doing anything else (advancing, turning pages, or
        // stopping for 'single' mode). This runs for every playback path
        // (ruku/single/surah/juz) since they all share this one 'ended'
        // listener on the lazily-created audio element.
        var repeatTarget = state.recitationRepeatCount || 1;
        listenState.repeatsPlayed = (listenState.repeatsPlayed || 0) + 1;
        if(listenState.repeatsPlayed < repeatTarget){
          audioPlayer.currentTime = 0;
          var repeatPromise = audioPlayer.play();
          if(repeatPromise && repeatPromise.catch) repeatPromise.catch(function(){});
          return;
        }
        listenState.repeatsPlayed = 0;
        // Long-pressing an ayah number plays just that one ayah — don't
        // continue into the next ayah of the ruku once it finishes.
        if(listenState.mode === 'single'){
          stopListening();
          return;
        }
        // Playlist-driven modes (نطاق التلاوة = "نطاق العرض", whatever the
        // current نطاق العرض value resolves to) keep chaining through
        // listenState.playlist; anything else (ruku/single) falls through
        // to the simple same-page-ayah-array advance below.
        if(PLAYLIST_RECITATION_MODES.indexOf(listenState.mode) !== -1){
          // "تكرار تلاوة الركوع" (الإعدادات): playlists span many rukuات
          // back to back with no natural pause between them, so a ruku
          // boundary here is detected by the NEXT playlist item belonging
          // to a different page (each PAGES entry is exactly one ruku —
          // see readerManager.js) than the item that just finished, or
          // there being no next item at all (end of the whole playlist).
          // Crossing that boundary re-plays the ruku that just finished,
          // from its own first item (which may be its بسملة marker, so
          // the repeat includes it too — same as the plain-ruku path),
          // until it has played the configured number of times.
          var curPlItem = listenState.playlist[listenState.playlistIndex];
          var nxtPlItem = listenState.playlist[listenState.playlistIndex + 1];
          var crossingRuku = curPlItem && (!nxtPlItem || nxtPlItem.pageIdx !== curPlItem.pageIdx);
          if(crossingRuku){
            var plRukuTarget = state.rukuRepeatCount || 1;
            listenState.rukuRepeatsPlayed = (listenState.rukuRepeatsPlayed || 0) + 1;
            if(listenState.rukuRepeatsPlayed < plRukuTarget){
              playSurahPlaylistAt(listenState.playlist, findRukuStartIndex(listenState.playlist, listenState.playlistIndex), listenState.mode);
              return;
            }
            listenState.rukuRepeatsPlayed = 0;
          }
          playSurahPlaylistAt(listenState.playlist, listenState.playlistIndex + 1, listenState.mode);
          return;
        }
        playAyahAt(listenState.page, listenState.ayahIndex + 1, 'ruku');
      });
      // NOTE: no 'error' listener here — see attachErrorGuard() below,
      // attached fresh per playback attempt instead of once here. A
      // single listener shared across every attempt (the previous
      // implementation) can't tell a genuine failure of the CURRENT
      // attempt apart from a stale, queued 'error' event for an OLDER
      // attempt whose src was already overwritten and superseded — see
      // attachErrorGuard()'s own comment for the full explanation.
    }
    return audioPlayer;
  }
  var listenState = { playing:false, loading:false, page:null, ayahIndex:0, mode:'ruku', playlist:null, playlistIndex:0, repeatsPlayed:0, rukuRepeatsPlayed:0, bismillahFor:null };
  // Modes that mean "keep advancing through listenState.playlist" in the
  // 'ended' handler above, instead of the simple same-page ayah-array
  // advance. 'surah'/'juz' predate نطاق العرض (still used by the
  // فهرس السور "تشغيل السورة/الجزء كاملة" buttons); 'manzil'/'all' back
  // the new "نطاق العرض" نطاق التلاوة option in toggleListen() below.
  var PLAYLIST_RECITATION_MODES = ['surah', 'juz', 'manzil', 'all'];

  // Guards playAyahAt()/playSurahPlaylistAt()'s play().catch() against a
  // stale rejection racing a newer playback attempt (or a deliberate
  // stop) — same pattern as reader-tafsir.js's requestToken. Bumped
  // every time stopListening() runs and every time a new play attempt
  // starts; a catch handler only acts if its own token is still current,
  // so an aborted *older* play() promise can never stop/toast-error a
  // *newer* one that's already playing successfully, and can never fire
  // a false "no connection" toast after the user simply pressed stop.
  var playToken = 0;

  // ---------------------------------------------------------------------
  // خلفية تحميل الآية التالية (Prefetch): بمجرد التأكد أن الآية الحالية
  // بدأت التشغيل فعليًا (حدث 'playing'، مش مجرد استدعاء play())، نبدأ
  // تنزيل ملف الآية التالية في الخلفية بأولوية منخفضة — عشان لما الآية
  // الحالية تخلص تكون التالية جاهزة غالبًا، من غير ما نزاحم تحميل/تشغيل
  // الآية الحالية نفسها.
  //
  // القواعد:
  //  - يبدأ فقط بعد نجاح تشغيل الآية الحالية (شوف مستمع 'playing' تحت).
  //  - آية واحدة قدام بالظبط — أي طلب تحميل جديد يلغي أي تحميل سابق لسه
  //    شغال (cancelPrefetch)، إلا لو كان بالظبط لنفس الرابط المطلوب.
  //  - لو المستخدم قفز لآية تانية، أي تحميل جارٍ لهدف مختلف يتلغى فورًا
  //    (شوف beginPlaybackPrefetchHandoff، بتتنادى من كل مسارات التشغيل
  //    الثلاثة قبل تعيين player.src).
  //  - لو الآية التالية سبق تحميلها بنجاح في نفس الجلسة، مفيش إعادة
  //    تحميل (prefetchedUrls).
  var prefetchController = null;   // AbortController لأي تحميل جارٍ حاليًا
  var prefetchInFlightUrl = null;  // الرابط اللي بيتحمّل دلوقتي، لو فيه
  var prefetchedUrls = {};         // كاش بسيط في الذاكرة: الروابط اللي خلصت تحميل بنجاح هذه الجلسة

  function cancelPrefetch(){
    if(prefetchController){
      try{ prefetchController.abort(); }catch(e){}
    }
    prefetchController = null;
    prefetchInFlightUrl = null;
  }

  function prefetchAyahAudio(url){
    if(!url || typeof fetch !== 'function') return;
    if(prefetchedUrls[url]) return;        // اتحمّلت قبل كده هذه الجلسة
    if(prefetchInFlightUrl === url) return; // نفس التحميل شغال بالفعل
    if(prefetchInFlightUrl && prefetchInFlightUrl !== url) cancelPrefetch(); // آية واحدة قدام بس
    var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    prefetchController = controller;
    prefetchInFlightUrl = url;
    var opts = {priority: 'low'}; // تلميح أولوية منخفضة (Chromium)؛ متجاهَل بأمان في المتصفحات الأخرى
    if(controller) opts.signal = controller.signal;
    fetch(url, opts).then(function(res){
      if(prefetchInFlightUrl !== url) return; // اتلغى أو استُبدل قبل ما يخلص
      prefetchInFlightUrl = null;
      prefetchController = null;
      if(res && res.ok) prefetchedUrls[url] = true;
    }).catch(function(){
      // فشل التحميل المسبق (إلغاء، أو مفيش نت) مش خطأ ظاهر للمستخدم —
      // التشغيل الفعلي للآية هيحاول التحميل العادي من جديد في وقته.
      if(prefetchInFlightUrl === url){
        prefetchInFlightUrl = null;
        prefetchController = null;
      }
    });
  }

  // بيتنادى من كل مسار تشغيل (playBismillahThenAyah/playAyahAt/
  // playSurahPlaylistAt) قبل تعيين player.src مباشرة، بالرابط اللي هيتشغل
  // دلوقتي. لو فيه تحميل مسبق جارٍ لرابط مختلف (يعني المستخدم قفز لآية
  // غير اللي كنا مستنيينها) يتلغى فورًا. لو كان بالظبط نفس الرابط
  // المطلوب تشغيله دلوقتي (يعني التسلسل الطبيعي وصل للآية اللي كنا
  // بنحملها مسبقًا) يُترك يكمل عادي.
  function beginPlaybackPrefetchHandoff(nextSrcUrl){
    if(prefetchInFlightUrl && prefetchInFlightUrl !== nextSrcUrl) cancelPrefetch();
  }

  // بيحسب رابط \"الآية التالية\" اللي هتتشغل بعد اللي شغالة دلوقتي بالظبط،
  // من غير أي تأثير جانبي — بمطابقة نفس منطق مستمع 'ended' فوق (بسملة →
  // الآية الحقيقية، عناصر الـplaylist المتتالية، أو التقدم لعنصر الصفحة
  // التالي في وضع الركوع). بيرجع null لو مفيش آية تالية (نهاية الركوع/
  // الـplaylist) أو في وضع 'single' (مفيش تتابع أصلاً).
  function peekNextAudioUrl(){
    if(listenState.bismillahFor){
      var bt = listenState.bismillahFor;
      var bp = PAGES[bt.pageIdx];
      var ba = bp && bp.ayahs[bt.ayahIdx];
      return ba ? ayahAudioUrl(ba.surah, ba.ayah) : null;
    }
    if(listenState.mode === 'single') return null;
    if(PLAYLIST_RECITATION_MODES.indexOf(listenState.mode) !== -1 && listenState.playlist){
      var nextItem = listenState.playlist[listenState.playlistIndex + 1];
      if(!nextItem) return null;
      return nextItem.bismillah ? bismillahAudioUrl() : ayahAudioUrl(nextItem.surah, nextItem.ayah);
    }
    var p = PAGES[listenState.page];
    var nextA = p && p.ayahs[listenState.ayahIndex + 1];
    return nextA ? ayahAudioUrl(nextA.surah, nextA.ayah) : null;
  }

  // Attaches a ONE-SHOT 'error' listener scoped to exactly one playback
  // attempt (myToken, captured at the moment that attempt set player.src
  // — the same value passed to that attempt's play().catch() a few lines
  // below it in playAyahAt()/playSurahPlaylistAt()).
  //
  // Real defect this fixes: every playAyahAt()/playSurahPlaylistAt() call
  // reassigns the SAME shared <audio> element's .src whenever it starts a
  // new attempt (including the automatic 'ended'-handler advance to the
  // next ayah, and every "listen" button re-press). Reassigning .src
  // aborts whatever load was previously in progress, and some browsers/
  // Android WebViews queue an async 'error' event for that aborted load
  // instead of dropping it silently. The previous implementation attached
  // exactly one 'error' listener, ONCE, when the element was first
  // created — so that stale, queued event for an old, already-superseded
  // attempt was indistinguishable from a genuine failure of whichever
  // attempt happened to be current by the time it fired. Its only guard
  // (`!listenState.playing && !listenState.loading`) is always false
  // whenever a NEWER attempt is legitimately in progress, so the stale
  // event would call stopListening() and show a false "تعذر تحميل الصوت"
  // (no-connection) toast, killing perfectly good, currently-loading (or
  // already-playing) audio out from under the reader.
  //
  // Scoping the listener to one attempt's own token — the exact pattern
  // already used for play().catch() here, and for reader-tafsir.js's own
  // requestToken — fixes this: an event only acts if nothing newer has
  // started since (myToken === playToken), so a stale event from a
  // superseded attempt is always ignored, while a genuine error for
  // whichever attempt is actually current still surfaces normally. See
  // tests/audio-regression.js for the regression case this guards.
  function attachErrorGuard(player, myToken){
    function onError(){
      player.removeEventListener('error', onError);
      if(myToken !== playToken) return; // stale — a newer attempt already superseded this one
      if(!listenState.playing && !listenState.loading) return;
      stopListening();
      showToast('تعذر تحميل الصوت \u2014 تحقق من الاتصال بالإنترنت');
    }
    player.addEventListener('error', onError);
  }

  function pad3(n){
    n = String(n);
    while(n.length < 3) n = '0' + n;
    return n;
  }
  function ayahAudioUrl(surah, ayah){
    return 'https://everyayah.com/data/' + currentReciterFolder() + '/' + pad3(surah) + pad3(ayah) + '.mp3';
  }
  // البسملة بين السورتين في التلاوة المتصلة: EveryAyah's per-ayah files
  // for every surah *other than* الفاتحة (سورة 1) start directly with the
  // surah's own text — no بسملة baked in, confirmed by direct listening
  // in-app. الفاتحة's own ayah 1 file IS the بسملة itself (اتفاق العلماء
  // أنها آية من آياتها), so it doubles as a reusable بسملة clip for every
  // other surah instead of needing a separate audio source. Never used
  // before التوبة (سورة 9) — لا تُقرأ البسملة بين الأنفال والتوبة.
  function bismillahAudioUrl(){
    return 'https://everyayah.com/data/' + currentReciterFolder() + '/001001.mp3';
  }
  // Walks a playlist (already built by one of the build*Playlist helpers
  // below) and inserts a بسملة marker item right before the first ayah of
  // every surah it contains, except سورة 1 (الفاتحة \u2014 its own ayah 1
  // IS the بسملة) and سورة 9 (التوبة \u2014 never preceded by a بسملة).
  // The marker shares its {pageIdx, ayahIdx, surah, ayah} with the real
  // ayah 1 item right after it (so slicePlaylistFrom, which matches on
  // exactly those fields, lands on the بسملة marker whenever playback
  // starts exactly at a surah's first ayah, and skips straight past it
  // when starting anywhere else mid-surah) plus `bismillah:true` so
  // playSurahPlaylistAt knows to substitute bismillahAudioUrl() for the
  // normal ayahAudioUrl() lookup.
  function insertBismillahBeforeSurahs(list){
    var out = [];
    for(var i = 0; i < list.length; i++){
      var item = list[i];
      if(item.ayah === 1 && item.surah !== 1 && item.surah !== 9){
        out.push({pageIdx: item.pageIdx, ayahIdx: item.ayahIdx, surah: item.surah, ayah: item.ayah, bismillah: true});
      }
      out.push(item);
    }
    return out;
  }
  // ---------------------------------------------------------------------
  // Auto screen wake lock during playback: independent of the
  // "إبقاء الشاشة مضاءة" setting in الإعدادات (Settings.js) — this one is
  // held automatically for as long as recitation is actively playing,
  // regardless of that toggle, and released the moment playback stops.
  //
  // Why this matters: on mobile, once the screen actually goes dark
  // (auto-sleep timeout, not just the browser tab losing focus), the
  // browser suspends the page's JS almost entirely to save battery. The
  // *currently playing* ayah keeps sounding because that's native media
  // playback already in progress, but nothing JS-driven can run — so the
  // 'ended' handler that loads the next ayah doesn't fire until the
  // screen turns back on, which is exactly the "plays the current ayah,
  // then pauses until unlock" behavior. Holding a wake lock while
  // recitation is playing prevents the screen from auto-dimming/locking
  // in the first place, so this JS-suspension state never triggers for
  // the common case (listening without touching the phone).
  //
  // Important limitation: the Wake Lock API can only prevent *automatic*
  // sleep — it cannot stop the screen from turning off if the person
  // manually presses the power button. In that case the same mobile-OS
  // JS suspension applies and is outside what any web page can control;
  // the practical workaround there is exempting the browser from battery
  // optimization in the phone's system settings.
  var WAKE_LOCK_SUPPORTED = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  var audioWakeLockSentinel = null;
  function releaseAudioWakeLock(){
    if(audioWakeLockSentinel){
      audioWakeLockSentinel.release().catch(function(){});
      audioWakeLockSentinel = null;
    }
  }
  function requestAudioWakeLock(){
    if(!WAKE_LOCK_SUPPORTED || audioWakeLockSentinel) return;
    navigator.wakeLock.request('screen').then(function(sentinel){
      audioWakeLockSentinel = sentinel;
      audioWakeLockSentinel.addEventListener('release', function(){ audioWakeLockSentinel = null; });
    }).catch(function(){
      // Can fail silently (low battery mode, backgrounded tab at the
      // moment of the request, unsupported browser, etc.) — playback
      // still proceeds normally, just without this protection.
    });
  }
  // The OS/browser releases the lock on its own whenever the page is
  // hidden — re-acquire it as soon as the reader comes back to the app
  // while recitation is still playing, without needing to touch anything.
  if(typeof document !== 'undefined'){
    document.addEventListener('visibilitychange', function(){
      if(document.visibilityState === 'visible' && listenState.playing) requestAudioWakeLock();
    });
  }

  // ---------------------------------------------------------------------
  // Media Session API: registers the current recitation with the browser
  // as "real" media playback (title/artist + play/pause/stop handlers).
  // Without this, Chrome/Android has no signal that background audio is
  // legitimate once the screen locks, and playback gets suspended along
  // with the rest of the page's JS/timers — it looks like "stops on lock,
  // picks back up on unlock" because the tab itself is frozen while
  // hidden. Registering a Media Session keeps the OS audio focus alive
  // and shows lock-screen/notification transport controls, which is the
  // standard, documented way (from the web app side) to let recitation
  // keep playing through a locked screen instead of just resuming once
  // the phone is unlocked again.
  function mediaSessionSupported(){
    return typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined';
  }
  function currentReciterName(){
    return RECITER_NAMES[state.reciter] || RECITER_NAMES.abdulbasit;
  }
  function updateMediaSessionMetadata(surahName, ayah){
    if(!mediaSessionSupported()) return;
    try{
      navigator.mediaSession.metadata = new MediaMetadata({
        title: (surahName ? 'سورة ' + surahName : 'تلاوة') + (ayah ? ' \u2014 آية ' + ayah : ''),
        artist: currentReciterName(),
        album: 'مصحف الركوع'
      });
    }catch(e){ /* non-fatal — playback continues without lock-screen metadata */ }
  }
  function setMediaSessionPlaybackState(s){
    if(!mediaSessionSupported()) return;
    try{ navigator.mediaSession.playbackState = s; }catch(e){}
  }
  // Looks up the (vocalized, display-ready) surah name for whatever ayah
  // is about to play — playlists (buildSurahPlaylist/buildJuzPlaylist)
  // only carry {surah, ayah}, not the name, so this is resolved from the
  // page data at playback time instead of duplicating the name into every
  // playlist entry.
  function surahNameFor(pageIdx, ayahIdx, surah){
    var p = PAGES[pageIdx];
    var a = p && p.ayahs && p.ayahs[ayahIdx];
    if(a && a.surahName) return a.surahName;
    return (window.SURAH_NAMES_VOCALIZED && window.SURAH_NAMES_VOCALIZED[surah]) || '';
  }
  // Registers Quran (AudioManager) as the active Media Session owner.
  // Called from init() and again whenever Quran playback starts so that
  // after RadioPlayer claimed the session for live radio, the lock-screen
  // / Android notification controls return to controlling recitation.
  function setupMediaSessionHandlers(){
    if(!mediaSessionSupported()) return;
    try{
      navigator.mediaSession.setActionHandler('play', function(){
        var player = getAudioPlayer();
        if(player && player.src){
          var playPromise = player.play();
          if(playPromise && playPromise.catch) playPromise.catch(function(){});
          listenState.playing = true;
          setMediaSessionPlaybackState('playing');
          updateListenButton();
        }
      });
      navigator.mediaSession.setActionHandler('pause', function(){
        if(audioPlayerCreated && audioPlayer){
          audioPlayer.pause();
          listenState.playing = false;
          setMediaSessionPlaybackState('paused');
          updateListenButton();
        }
      });
      navigator.mediaSession.setActionHandler('stop', function(){
        stopListening();
      });
    }catch(e){ /* some actions may be unsupported on older browsers — ignore */ }
  }

  // Reclaim Media Session for Quran after RadioPlayer may have owned it.
  function claimMediaSessionForQuran(){
    setupMediaSessionHandlers();
  }

  // ---- Time-synced scrolling for an ayah taller than the screen ----
  // A short ayah just gets one scroll (center it, done). A long ayah can
  // never fully fit on screen either way, so instead of a single jump we
  // track playback progress (currentTime/duration) and advance the scroll
  // position proportionally, so new lines keep coming into view roughly
  // in step with the recitation instead of the screen sitting frozen
  // until the ayah ends.
  //
  // Caveat: this assumes speech is recited at a fairly steady pace across
  // the ayah, so the sync is an approximation, not word-accurate timing
  // (EveryAyah doesn't provide per-word timestamps here) — but it keeps
  // the reading position roughly honest rather than static.
  var longAyahSync = null; // {topY, bottomY} while a long ayah is playing
  var lastSyncedScrollY = null;
  var lastSyncedZoom = null;
  // Set true for the duration of a long-press gesture (adding/removing a
  // reminder mark, or long-pressing an ayah number to play it solo) so the
  // sync loop below skips its scroll that tick instead of moving the page
  // out from under the reader's finger — a page scroll mid-touch reads to
  // the browser as the start of a swipe/scroll gesture, which silently
  // cancels the long-press before its own timer ever fires. app.js's
  // reminder-mark long-press gesture calls pauseScrollSync()/
  // resumeScrollSync() (below) to toggle this from outside this file.
  var scrollSyncPausedByTouch = false;
  function pauseScrollSync(){ scrollSyncPausedByTouch = true; }
  function resumeScrollSync(){ scrollSyncPausedByTouch = false; }

  // Detecting "did the reader intervene" by listening for a 'scroll' event
  // doesn't work here: our own sync fires so often that a naive suppress
  // window around each of our calls ends up permanently open, silently
  // swallowing the reader's manual scrolls and zooms right along with our
  // own. Instead, each tick compares the *actual* current scroll position
  // (and pinch-zoom level) against exactly what we set last tick — any
  // mismatch, whatever caused it (drag, fling, pinch-zoom, browser UI),
  // means someone/something else moved the view, so we back off for good
  // on this ayah rather than snapping back and fighting them.
  function currentZoomLevel(){
    return window.visualViewport ? window.visualViewport.scale : 1;
  }
  function userInterruptedSync(){
    if(lastSyncedScrollY === null) return false;
    if(Math.abs(window.scrollY - lastSyncedScrollY) > 3) return true;
    if(lastSyncedZoom !== null && Math.abs(currentZoomLevel() - lastSyncedZoom) > 0.02) return true;
    return false;
  }
  function setSyncedScroll(y){
    window.scrollTo(0, y);
    // Read the values back rather than assuming — scrollTo can get
    // clamped (e.g. near the bottom of the document), and we need next
    // tick's comparison to match reality, not our request.
    lastSyncedScrollY = window.scrollY;
    lastSyncedZoom = currentZoomLevel();
  }

  // A 60/sec requestAnimationFrame loop was smooth, but each tick forces a
  // synchronous layout read (window.scrollY) plus a scroll — real work,
  // repeated 60 times a second, for as long as any long ayah is playing.
  // That's needless CPU/battery drain for motion this slow and gradual;
  // an ayah takes several seconds to scroll through, so it doesn't need
  // screen-refresh-rate precision to look smooth. A self-rescheduling
  // timer at a fixed, much lower rate does the same visible job for a
  // fraction of the wake-ups — and unlike a raw setInterval, it can't
  // pile up overlapping ticks if one run happens to take a while.
  var LONG_AYAH_SYNC_INTERVAL_MS = 150; // ~6-7 updates/sec — smooth, far cheaper than 60/sec
  var longAyahTimerId = null;
  function longAyahSyncTick(){
    longAyahTimerId = null;
    if(!longAyahSync || !listenState.playing) return;
    if(scrollSyncPausedByTouch){
      // A long-press gesture is in progress — don't move the page out
      // from under the reader's finger. Keep rescheduling so syncing
      // picks back up on its own the moment the touch ends.
      longAyahTimerId = setTimeout(longAyahSyncTick, LONG_AYAH_SYNC_INTERVAL_MS);
      return;
    }
    if(userInterruptedSync()){
      longAyahSync = null;
      return;
    }
    var player = getAudioPlayer();
    var dur = player && player.duration;
    if(dur && isFinite(dur) && dur > 0){
      var progress = Math.max(0, Math.min(1, player.currentTime / dur));
      var targetY = longAyahSync.topY + progress * (longAyahSync.bottomY - longAyahSync.topY);
      setSyncedScroll(targetY);
    }
    longAyahTimerId = setTimeout(longAyahSyncTick, LONG_AYAH_SYNC_INTERVAL_MS);
  }
  function startLongAyahSyncLoop(){
    if(longAyahTimerId !== null) return; // already running
    longAyahSyncTick();
  }
  function stopLongAyahSyncLoop(){
    if(longAyahTimerId !== null){
      clearTimeout(longAyahTimerId);
      longAyahTimerId = null;
    }
  }
  // Called when the reader turns auto-scroll off from الإعدادات — kills
  // any sync in progress right away instead of waiting for the current
  // ayah to finish.
  function disableAutoScrollSync(){
    longAyahSync = null;
    stopLongAyahSyncLoop();
  }

  function clearAyahHighlight(){
    els.ayahFlow.querySelectorAll('.ayah-block.ayah-playing').forEach(function(el){
      el.classList.remove('ayah-playing');
    });
  }
  // Scrolls the reader just enough to bring a given element fully into
  // view — but only if it isn't already, so playback never yanks the
  // screen around while the reader is already looking at the right spot.
  //
  // The visibility check is against the actual browser viewport
  // (window.innerHeight), not .page-scroll's own bounding box. #app is
  // sized with min-height rather than a hard height, so .page-scroll
  // never actually clips its own overflow here — the whole page grows
  // and it's the window/body that ends up scrolling. That means
  // .page-scroll's rect reflects its full, unclipped content extent
  // rather than what's visible on screen, so checking against it would
  // almost never flag an ayah as "off-screen".
  function scrollIntoViewIfNeeded(el){
    if(!el || state.autoScrollEnabled === false) return;
    var elRect = el.getBoundingClientRect();
    var margin = 16;
    var isAbove = elRect.top < margin;
    var isBelow = elRect.bottom > window.innerHeight - margin;
    var tooTallForViewport = el.offsetHeight > (window.innerHeight - margin * 2);

    if(tooTallForViewport){
      // Set up the time-synced range now (regardless of whether we jump
      // immediately below), so the rAF loop has it ready.
      var absoluteTop = elRect.top + window.scrollY;
      var topY = Math.max(0, absoluteTop - margin);
      var bottomY = Math.max(topY, absoluteTop + el.offsetHeight - window.innerHeight + margin);
      longAyahSync = {topY: topY, bottomY: bottomY};
      if((isAbove || isBelow) && !scrollSyncPausedByTouch){
        setSyncedScroll(topY);
      } else {
        lastSyncedScrollY = window.scrollY;
        lastSyncedZoom = currentZoomLevel();
      }
      startLongAyahSyncLoop();
      return;
    }

    longAyahSync = null;
    stopLongAyahSyncLoop();
    if(!isAbove && !isBelow) return;
    // A reminder-mark long-press (or the single-ayah long-press on the
    // ayah number) is in progress — this one-time center-scroll fires at
    // the start of every ordinary (short) ayah, so without this guard it
    // would interrupt that gesture on almost any attempt made while
    // something is playing, not just during long-ayah sync.
    if(scrollSyncPausedByTouch) return;
    if(el.scrollIntoView){
      el.scrollIntoView({block: 'center', behavior: 'smooth'});
    }
  }

  function highlightAyah(surah, ayah){
    clearAyahHighlight();
    // وضع المراجعة: تظهر الآية تلقائيًا عند بدء قراءتها
    if(window.ReaderHifz && typeof ReaderHifz.reveal === 'function') ReaderHifz.reveal(surah, ayah);
    var block = els.ayahFlow.querySelector('.ayah-block[data-ayah-key="' + surah + ':' + ayah + '"]');
    if(block){
      block.classList.add('ayah-playing');
      scrollIntoViewIfNeeded(block);
    }
  }

  function updateListenButton(){
    if(!els.btnListen) return;
    els.btnListen.classList.toggle('active', listenState.playing || listenState.loading);
    if(els.listenIconLoading) els.listenIconLoading.classList.toggle('hidden', !listenState.loading);
    if(els.listenIconPlay) els.listenIconPlay.classList.toggle('hidden', listenState.loading || listenState.playing);
    if(els.listenIconPause) els.listenIconPause.classList.toggle('hidden', listenState.loading || !listenState.playing);
  }

  function stopListening(){
    // Invalidate any play() promise still in flight from an earlier
    // playAyahAt()/playSurahPlaylistAt() call — see playToken above.
    ++playToken;
    // مفيش حاجة هتتشغل بعد كده — يلغي أي تحميل مسبق للآية التالية لسه شغال.
    cancelPrefetch();
    // Only touch the audio element if one was actually ever created —
    // calling getAudioPlayer() here would force-create it on every
    // stopListening() call (e.g. on every page turn, via applyFontStyle),
    // defeating the whole point of lazy init.
    if(audioPlayerCreated && audioPlayer){
      audioPlayer.pause();
      audioPlayer.removeAttribute('src');
      audioPlayer.load();
    }
    longAyahSync = null;
    lastSyncedScrollY = null;
    lastSyncedZoom = null;
    stopLongAyahSyncLoop();
    listenState.playing = false;
    listenState.loading = false;
    listenState.repeatsPlayed = 0;
    listenState.rukuRepeatsPlayed = 0;
    listenState.bismillahFor = null;
    // "نطاق التلاوة" can be switched (نطاق العرض <-> الركوع) between
    // playback sessions without ever touching listenState.mode's owner
    // (playAyahAt/playSurahPlaylistAt always overwrite .mode correctly
    // on their own next call) — but nothing previously cleared
    // .playlist/.playlistIndex here. The 'ended' handler's very first
    // check (currentItem = listenState.playlist[listenState.playlistIndex])
    // reads those two unconditionally, with no check that the NEW
    // session is even a playlist-driven mode — so a stale نطاق العرض
    // playlist left over from an earlier session could still be
    // consulted during a later plain-ruku session, and if its leftover
    // index happened to sit on a بسملة marker, a ruku ayah finishing was
    // misread as "the بسملة just finished," jumping into that stale
    // playlist's next item instead of the ruku's own next ayah. Clearing
    // both here removes the stale data at its source.
    listenState.playlist = null;
    listenState.playlistIndex = 0;
    clearAyahHighlight();
    updateListenButton();
    setMediaSessionPlaybackState('none');
    releaseAudioWakeLock();
  }

  // البسملة أول السورة لمسار الركوع/الآية المفردة (زر "استماع" الافتراضي
  // — نطاق التلاوة = "الركوع"، وهو الإعداد الافتراضي، انظر
  // storage-manager.js DEFAULTS.recitationScope — وكذلك الضغط المطول
  // لتشغيل آية واحدة). الفهرس/نطاق العرض (buildSurahPlaylist وأخواتها)
  // كان عنده بالفعل insertBismillahBeforeSurahs لنفس الغرض، لكن هذا
  // المسار (playAyahAt، اللي بيشتغل برقم آية مباشر مش playlist) كان
  // بيتخطاه تمامًا — فالزر الافتراضي للاستماع كان بيبدأ في أول آية من
  // السورة من غير بسملة على الإطلاق كل ما يكون أول الركوع هو أول
  // السورة. نفس استثناءات insertBismillahBeforeSurahs بالظبط: مفيش
  // بسملة قبل الفاتحة (آيتها الأولى هي نفسها البسملة) ولا قبل التوبة.
  function playBismillahThenAyah(pageIdx, ayahIdx, mode){
    var p = PAGES[pageIdx];
    var a = p.ayahs[ayahIdx];
    var player = getAudioPlayer();
    if(!player){
      showToast('التشغيل الصوتي غير مدعوم في هذا المتصفح');
      return;
    }
    listenState.page = pageIdx;
    listenState.ayahIndex = ayahIdx;
    listenState.mode = mode || 'ruku';
    listenState.playing = true;
    listenState.loading = true;
    listenState.repeatsPlayed = 0;
    // يُستهلك مرة واحدة في معالج 'ended' فوق: يقول له إن الكليب اللي
    // انتهى للتو كان بسملة هذه الآية بالتحديد، مش الآية نفسها.
    listenState.bismillahFor = {pageIdx: pageIdx, ayahIdx: ayahIdx, mode: listenState.mode};
    updateListenButton();
    requestAudioWakeLock();
    highlightAyah(a.surah, a.ayah);
    claimMediaSessionForQuran();
    updateMediaSessionMetadata(surahNameFor(pageIdx, ayahIdx, a.surah) + ' — البسملة', null);
    setMediaSessionPlaybackState('playing');
    beginPlaybackPrefetchHandoff(bismillahAudioUrl());
    player.src = bismillahAudioUrl();
    applyPlaybackRate(player);
    var myToken = ++playToken;
    attachErrorGuard(player, myToken);
    var playPromise = player.play();
    if(playPromise && playPromise.catch){
      playPromise.catch(function(){
        if(myToken !== playToken) return;
        stopListening();
        showToast('تعذر تشغيل الصوت \u2014 تحقق من الاتصال بالإنترنت');
      });
    }
  }

  function playAyahAt(pageIdx, ayahIdx, mode, opts){
    var p = PAGES[pageIdx];
    var effectiveMode = mode || 'ruku';
    if(!p || !p.ayahs[ayahIdx]){
      // Reached the end of the ruku's ayahs. "تكرار تلاوة الركوع"
      // (الإعدادات): only applies to the plain ruku-playback path (زر
      // \"استماع\" مع نطاق التلاوة = \"الركوع\"، الافتراضي) — not to
      // 'single' (الضغط المطول على آية واحدة, which always plays exactly
      // once) and not to the playlist-driven modes (surah/juz/manzil/all,
      // handled entirely by playSurahPlaylistAt/the 'ended' handler
      // above, never routed through this out-of-range branch). Restart
      // the same ruku from its first ayah until it has played the
      // configured number of times, mirroring \"تكرار تلاوة الآية\"'s
      // own counter/target pattern just above in the 'ended' handler.
      if(effectiveMode === 'ruku'){
        var rukuTarget = state.rukuRepeatCount || 1;
        listenState.rukuRepeatsPlayed = (listenState.rukuRepeatsPlayed || 0) + 1;
        if(listenState.rukuRepeatsPlayed < rukuTarget){
          playAyahAt(pageIdx, 0, 'ruku');
          return;
        }
        listenState.rukuRepeatsPlayed = 0;
      }
      stopListening();
      return;
    }
    // Mutual exclusion: only one audio source may play. Stop Tafsir TTS
    // (speechSynthesis) before any Quran playback path runs. Covers the
    // main playAyahAt path and the playBismillahThenAyah branch below.
    // playSurahPlaylistAt has the matching call for playlist modes.
    if(window.ReaderTafsir && typeof ReaderTafsir.stopTts === 'function'){
      ReaderTafsir.stopTts();
    }
    // Mutual exclusion: only one audio source may play. Stop the radio
    // (RadioPlayer) before Quran playback runs. RadioPlayer.stop() never
    // calls back into AudioManager, so no recursion risk.
    if(window.RadioPlayer && typeof RadioPlayer.stop === 'function'){
      RadioPlayer.stop();
    }
    var a = p.ayahs[ayahIdx];
    // البسملة بس لمسار "الاستماع للركوع" (أول الركوع أو لما التشغيل
    // يوصل لبداية سورة جديدة أثناء الركوع نفسه) — مش للضغط المطول على
    // آية واحدة (mode:'single'). الضغط المطول قصده تسميع/مراجعة الآية
    // المحددة بالتحديد وبس، فمفيش داعي يقدّملها بسملة، حتى لو كانت هي
    // نفسها أول آية في سورة. مطابقة لطلب مباشر من المستخدم.
    if(!(opts && opts.afterBismillah) && effectiveMode !== 'single' && a.ayah === 1 && a.surah !== 1 && a.surah !== 9){
      playBismillahThenAyah(pageIdx, ayahIdx, effectiveMode);
      return;
    }
    var player = getAudioPlayer();
    if(!player){
      showToast('التشغيل الصوتي غير مدعوم في هذا المتصفح');
      return;
    }
    listenState.page = pageIdx;
    listenState.ayahIndex = ayahIdx;
    listenState.mode = mode || 'ruku';
    listenState.playing = true;
    listenState.loading = true;
    listenState.repeatsPlayed = 0;
    updateListenButton();
    requestAudioWakeLock();
    highlightAyah(a.surah, a.ayah);
    // استعادة ملكية Media Session بعد RadioPlayer إن وُجدت
    claimMediaSessionForQuran();
    updateMediaSessionMetadata(a.surahName, a.ayah);
    setMediaSessionPlaybackState('playing');
    beginPlaybackPrefetchHandoff(ayahAudioUrl(a.surah, a.ayah));
    player.src = ayahAudioUrl(a.surah, a.ayah);
    applyPlaybackRate(player);
    var myToken = ++playToken;
    attachErrorGuard(player, myToken);
    var playPromise = player.play();
    if(playPromise && playPromise.catch){
      playPromise.catch(function(){
        if(myToken !== playToken) return; // a newer play() (or a stop) already took over
        stopListening();
        showToast('تعذر تشغيل الصوت \u2014 تحقق من الاتصال بالإنترنت');
      });
    }
  }

  // ---- Listen to a whole surah (تشغيل السورة كاملة من الفهرس) ----
  // Walks every ruku-page belonging to the surah (from SearchManager's
  // surah index) and flattens it into one ordered ayah-by-ayah playlist,
  // spanning as many pages as the surah actually occupies.
  function buildSurahPlaylist(surahNum){
    var startPage = window.SearchManager.getSurahStartPage(surahNum);
    var list = [];
    if(startPage === undefined) return list;
    for(var pi = startPage; pi < PAGES.length; pi++){
      var p = PAGES[pi];
      var foundAny = false;
      for(var ai = 0; ai < p.ayahs.length; ai++){
        var a = p.ayahs[ai];
        if(a.surah === surahNum){
          list.push({pageIdx: pi, ayahIdx: ai, surah: a.surah, ayah: a.ayah});
          foundAny = true;
        }
      }
      // Once we've started collecting the surah's ayahs and hit a page with
      // none of them left, the surah is over — every later page belongs to
      // the next surah instead.
      if(!foundAny && list.length > 0) break;
    }
    return insertBismillahBeforeSurahs(list);
  }

  // Same idea as buildSurahPlaylist, but grouped by juz instead of surah:
  // walks every page belonging to the given juz (pages are laid out
  // juz-by-juz already, so a straight filter is enough — no need for the
  // "stop at first gap" trick buildSurahPlaylist uses) and flattens all of
  // their ayahs into one ordered playlist.
  function buildJuzPlaylist(juzNum){
    var list = [];
    for(var pi = 0; pi < PAGES.length; pi++){
      var p = PAGES[pi];
      if(p.juz !== juzNum) continue;
      for(var ai = 0; ai < p.ayahs.length; ai++){
        var a = p.ayahs[ai];
        list.push({pageIdx: pi, ayahIdx: ai, surah: a.surah, ayah: a.ayah});
      }
    }
    return insertBismillahBeforeSurahs(list);
  }

  // Same idea as buildJuzPlaylist, but for a manzil (surah-number range
  // from getManzilRange, shared with readerManager.js's نطاق العرض
  // filtering) instead of a single juz number.
  function buildManzilPlaylist(surahNum){
    var range = window.getManzilRange(surahNum);
    var list = [];
    for(var pi = 0; pi < PAGES.length; pi++){
      var p = PAGES[pi];
      var pSurah = p.ayahs[0].surah;
      if(pSurah < range.start || pSurah > range.end) continue;
      for(var ai = 0; ai < p.ayahs.length; ai++){
        var a = p.ayahs[ai];
        list.push({pageIdx: pi, ayahIdx: ai, surah: a.surah, ayah: a.ayah});
      }
    }
    return insertBismillahBeforeSurahs(list);
  }

  // "جميع الركوعات" نطاق العرض: the whole mushaf as one playlist, start
  // to finish. Only ever sliced from the current ruku onward (see
  // toggleListen below), never played from ayah 1 — building the full
  // 6,236-ayah list is still cheap (one linear pass over PAGES, same cost
  // class as buildJuzPlaylist) and keeps this in line with the other
  // build*Playlist helpers instead of special-casing "all" everywhere
  // downstream (slicePlaylistFrom, playSurahPlaylistAt chaining, etc.).
  function buildAllPlaylist(){
    var list = [];
    for(var pi = 0; pi < PAGES.length; pi++){
      var p = PAGES[pi];
      for(var ai = 0; ai < p.ayahs.length; ai++){
        var a = p.ayahs[ai];
        list.push({pageIdx: pi, ayahIdx: ai, surah: a.surah, ayah: a.ayah});
      }
    }
    return insertBismillahBeforeSurahs(list);
  }

  // Cuts a full surah/juz playlist down to start at a specific ayah — used
  // by the ayah-number long-press feature (بدء التلاوة من الآية) so
  // "حتى السورة"/"حتى الجزء" start reciting from the pressed ayah onward
  // instead of replaying the whole surah/juz from its first ayah.
  function slicePlaylistFrom(list, pageIdx, ayahIdx){
    for(var i = 0; i < list.length; i++){
      if(list[i].pageIdx === pageIdx && list[i].ayahIdx === ayahIdx) return list.slice(i);
    }
    return list;
  }

  // Walks backward from `idx` to the first playlist item that still
  // belongs to the same ruku (same pageIdx — each PAGES entry is exactly
  // one ruku), i.e. the item playback should restart at when "تكرار
  // تلاوة الركوع" repeats the ruku that item is part of. Naturally
  // includes that ruku's بسملة marker item, if any, since
  // insertBismillahBeforeSurahs gives the marker the same pageIdx as the
  // real ayah 1 item right after it.
  function findRukuStartIndex(playlist, idx){
    var start = idx;
    while(start > 0 && playlist[start - 1].pageIdx === playlist[idx].pageIdx) start--;
    return start;
  }

  function playSurahPlaylistAt(playlist, idx, mode){
    if(idx >= playlist.length){
      stopListening();
      return;
    }
    // Mutual exclusion: only one audio source may play. Stop Tafsir TTS
    // before playlist-driven Quran playback (surah/juz/manzil/displayScope).
    if(window.ReaderTafsir && typeof ReaderTafsir.stopTts === 'function'){
      ReaderTafsir.stopTts();
    }
    // Mutual exclusion: only one audio source may play. Stop the radio
    // (RadioPlayer) before playlist-driven Quran playback. RadioPlayer.stop()
    // never calls back into AudioManager, so no recursion risk.
    if(window.RadioPlayer && typeof RadioPlayer.stop === 'function'){
      RadioPlayer.stop();
    }
    var player = getAudioPlayer();
    if(!player){
      showToast('التشغيل الصوتي غير مدعوم في هذا المتصفح');
      return;
    }
    var item = playlist[idx];
    listenState.playlist = playlist;
    listenState.playlistIndex = idx;
    listenState.mode = mode || 'surah';
    listenState.page = item.pageIdx;
    listenState.ayahIndex = item.ayahIdx;
    listenState.playing = true;
    listenState.loading = true;
    listenState.repeatsPlayed = 0;
    // Turn the page automatically as the recitation crosses into the next
    // ruku — but via {keepAudio:true}, so goTo doesn't stop the very
    // playback that's driving it. goToPage() resets scroll to the top of
    // the new page as part of real navigation, and re-applies that reset
    // once its own render has actually settled (see resetScrollToTop() in
    // readerManager.js) — highlighting/scrolling to this ayah right away
    // would race that re-applied reset and get silently overwritten by
    // it, which for a long ayah also makes the time-synced auto-scroll
    // below mistake our own overwritten scroll for the reader manually
    // scrolling away and give up syncing entirely. Passing onSettled asks
    // goToPage() to call us back at the exact moment its reset is
    // actually done, whatever that takes on its end — this file never
    // assumes or hardcodes how many frames that is.
    if(state.page !== item.pageIdx){
      goTo(item.pageIdx, {keepAudio:true, onSettled: function(){
        highlightAyah(item.surah, item.ayah);
      }});
    } else {
      highlightAyah(item.surah, item.ayah);
    }
    updateListenButton();
    requestAudioWakeLock();
    // استعادة ملكية Media Session بعد RadioPlayer إن وُجدت
    claimMediaSessionForQuran();
    if(item.bismillah){
      updateMediaSessionMetadata(surahNameFor(item.pageIdx, item.ayahIdx, item.surah) + ' — البسملة', null);
    } else {
      updateMediaSessionMetadata(surahNameFor(item.pageIdx, item.ayahIdx, item.surah), item.ayah);
    }
    setMediaSessionPlaybackState('playing');
    var itemSrcUrl = item.bismillah ? bismillahAudioUrl() : ayahAudioUrl(item.surah, item.ayah);
    beginPlaybackPrefetchHandoff(itemSrcUrl);
    player.src = itemSrcUrl;
    applyPlaybackRate(player);
    var myToken = ++playToken;
    attachErrorGuard(player, myToken);
    var playPromise = player.play();
    if(playPromise && playPromise.catch){
      playPromise.catch(function(){
        if(myToken !== playToken) return; // a newer play() (or a stop) already took over
        stopListening();
        showToast('تعذر تشغيل الصوت \u2014 تحقق من الاتصال بالإنترنت');
      });
    }
  }

  function playSurah(surahNum){
    var playlist = buildSurahPlaylist(surahNum);
    if(!playlist.length) return;
    stopListening();
    playSurahPlaylistAt(playlist, 0, 'surah');
  }

  function playJuz(juzNum){
    var playlist = buildJuzPlaylist(juzNum);
    if(!playlist.length) return;
    stopListening();
    playSurahPlaylistAt(playlist, 0, 'juz');
  }

  // "نطاق التلاوة" (الإعدادات): زر الاستماع في الصفحة (toggleListen)
  // بيبدأ دايمًا من أول آية في الركوع الحالي — ده ثابت زي ما كان — لكن
  // في وضع "نطاق العرض" بيكمل بعد الركوع لحد نهاية أيًّا كان نطاق العرض
  // الحالي (جميع الركوعات/المنزل/الجزء/السورة) بدل ما يقف عند آخر آية في
  // الركوع. بيستخدم نفس آلية الفهرس (تشغيل سورة/جزء/منزل/كل المصحف) لكن
  // بيقصّها (slicePlaylistFrom) عشان تبدأ من نفس الركوع الحالي.
  // Shared by toggleListen() (starting a fresh نطاق العرض session) and by
  // setupRecitationScopeSelect() below (converting an ALREADY-PLAYING
  // plain-ruku session into a نطاق العرض one mid-playback). Maps the
  // current "نطاق العرض" setting to the matching playlist builder for
  // whatever surah/juz the given page belongs to.
  function buildEffectiveScopePlaylist(pageIdx){
    var p = PAGES[pageIdx];
    if(!p) return null;
    var effectiveScope = state.displayScope || 'all';
    var fullList;
    if(effectiveScope === 'surah'){
      fullList = buildSurahPlaylist(p.ayahs[0].surah);
    } else if(effectiveScope === 'juz'){
      fullList = buildJuzPlaylist(p.juz);
    } else if(effectiveScope === 'manzil'){
      fullList = buildManzilPlaylist(p.ayahs[0].surah);
    } else {
      fullList = buildAllPlaylist();
    }
    return {fullList: fullList, effectiveScope: effectiveScope};
  }

  function toggleListen(){
    if(listenState.playing && listenState.page === state.page){
      stopListening();
      return;
    }
    stopListening();
    var scope = state.recitationScope || 'ruku';
    var p = PAGES[state.page];
    if(scope !== 'displayScope' || !p){
      playAyahAt(state.page, 0, 'ruku');
      return;
    }
    var built = buildEffectiveScopePlaylist(state.page);
    var sliced = slicePlaylistFrom(built.fullList, state.page, 0);
    if(!sliced.length){
      playAyahAt(state.page, 0, 'ruku');
      return;
    }
    playSurahPlaylistAt(sliced, 0, built.effectiveScope);
  }

  // Long-press on an ayah's number marker (the star-shaped ٱ marker at the
  // end of each ayah) plays just that single ayah, independent of the
  // "listen to the whole ruku" button. Reuses the same audio player/state
  // as the ruku playback, just in 'single' mode so it stops after one ayah
  // instead of chaining into the next. Used to have a "بدء التلاوة من
  // الآية" setting (ayah/ruku/surah/juz) controlling how far it continued
  // — removed per user request; long-press now always plays just the one
  // ayah, full stop.
  function setupAyahNumberLongPress(){
    var root = els.ayahFlow;
    if(!root) return;

    function startLongPressPlayback(surah, ayah){
      // Per user request: the long-press-to-play should only kick in
      // while nothing is currently playing/loading. If audio is already
      // active, ignore the long-press instead of interrupting it.
      if(listenState.playing || listenState.loading){
        showToast('أوقف التلاوة لتشغيل آية أخرى');
        return;
      }
      var p = PAGES[state.page];
      if(!p) return;
      var idx = -1;
      for(var i = 0; i < p.ayahs.length; i++){
        if(p.ayahs[i].surah === surah && p.ayahs[i].ayah === ayah){ idx = i; break; }
      }
      if(idx === -1) return;
      stopListening();
      playAyahAt(state.page, idx, 'single');
      showToast('جارٍ تشغيل هذه الآية');
    }

    Gestures.longPress({
      root: root,
      resolveTarget: function(target){
        if(!target || !target.closest) return null;
        var numEl = target.closest('.ayah-num');
        if(!numEl) return null;
        // وضع المراجعة: الضغط المطول على رقم آية مخفية يشغّلها، وتظهر تلقائيًا
        // عند بدء قراءتها (highlightAyah → ReaderHifz.reveal).
        return numEl;
      },
      onPressStart: function(){
        scrollSyncPausedByTouch = true;
      },
      onPressEnd: function(){
        scrollSyncPausedByTouch = false;
      },
      onFire: function(numEl){
        var surah = parseInt(numEl.getAttribute('data-surah'), 10);
        var ayah = parseInt(numEl.getAttribute('data-ayah'), 10);
        if(window.UI && UI.haptic) UI.haptic();
        // يمنع النقرة التي قد تلي رفع الإصبع من إخفاء الآية التي ظهرت للتو
        if(window.ReaderHifz && typeof ReaderHifz.noteLongPress === 'function') ReaderHifz.noteLongPress();
        if(!isNaN(surah) && !isNaN(ayah)) startLongPressPlayback(surah, ayah);
      }
    });
  }

  // Reciter choice (الاستماع): stored per-user like fontStyle, independent
  function applyReciterChoice(){
    if(!RECITER_FOLDERS[state.reciter]){
      // Reciter no longer offered (e.g. حُذف من التطبيق) — fall back to the
      // default and persist the correction so it doesn't linger silently
      // in storage.
      state.reciter = 'abdulbasit';
      saveState();
    }
    if(els.reciterSelect) els.reciterSelect.value = state.reciter;
  }
  function setupReciterSelect(){
    if(!els.reciterSelect) return;
    els.reciterSelect.addEventListener('change', function(){
      if(window.UI && UI.haptic) UI.haptic();
      var val = RECITER_FOLDERS[els.reciterSelect.value] ? els.reciterSelect.value : 'abdulbasit';
      if(state.reciter === val) return;
      stopListening();
      state.reciter = val;
      saveState();
      showToast('القارئ: ' + currentReciterName());
    });
    applyReciterChoice();
  }

  // "نطاق التلاوة": يتحكم في نطاق زر الاستماع بالصفحة (toggleListen)
  // فقط — لا علاقة له بالضغط المطول على رقم الآية (اللي بقى بيشغّل نفس
  // الآية بس دايمًا، شوف setupAyahNumberLongPress فوق).
  var RECITATION_SCOPES = ['ruku', 'displayScope'];
  function applyRecitationScopeChoice(){
    if(!els.recitationScopeSelect) return;
    els.recitationScopeSelect.value = RECITATION_SCOPES.indexOf(state.recitationScope) !== -1 ? state.recitationScope : 'ruku';
  }
  function setupRecitationScopeSelect(){
    if(!els.recitationScopeSelect) return;
    els.recitationScopeSelect.addEventListener('change', function(){
      if(window.UI && UI.haptic) UI.haptic();
      var val = els.recitationScopeSelect.value;
      if(RECITATION_SCOPES.indexOf(val) === -1) val = 'ruku';
      state.recitationScope = val;
      saveState();
      // Changing "نطاق التلاوة" to "الركوع" WHILE a "نطاق العرض" session
      // is actively playing must take effect on that session right away
      // — not just on the next press of "استماع". Without this, the
      // 'ended' handler keeps following listenState.mode (still 'all'/
      // 'surah'/'juz'/'manzil' from when the session started) and the
      // playlist it's already chained through, so it silently crosses
      // into the NEXT ruku the moment the current one ends, exactly as
      // if the setting had never been changed. Switching listenState.mode
      // to 'ruku' here routes the very next 'ended' event through the
      // plain-ruku end-of-array/end-of-ruku branch in playAyahAt instead
      // — listenState.page/.ayahIndex are already correct (kept in sync
      // by playSurahPlaylistAt on every item), so this doesn't skip or
      // repeat anything, it just stops chaining onward. Clearing
      // .playlist/.playlistIndex too (same reasoning as stopListening())
      // keeps the 'ended' handler's بسملة-check from ever reading this
      // now-irrelevant playlist again.
      if(listenState.playing && val === 'ruku' && listenState.mode !== 'ruku'){
        // If the ayah currently sounding is actually a نطاق العرض
        // بسملة marker (see insertBismillahBeforeSurahs — it shares its
        // pageIdx/ayahIdx with the REAL ayah 1 item right after it,
        // since the بسملة clip isn't itself a recited ayah), dropping
        // straight to plain-ruku mode here would make the next 'ended'
        // event misread "the بسملة just finished" as "the ayah at this
        // index just finished" and jump straight to ayah 2 — skipping
        // ayah 1's actual recitation entirely. Route it through the
        // same listenState.bismillahFor handoff the plain-ruku بسملة
        // path already uses (see playBismillahThenAyah/'ended' above)
        // so the real ayah 1 still plays once the بسملة clip ends.
        var currentPlItem = listenState.playlist ? listenState.playlist[listenState.playlistIndex] : null;
        listenState.mode = 'ruku';
        listenState.playlist = null;
        listenState.playlistIndex = 0;
        if(currentPlItem && currentPlItem.bismillah){
          listenState.bismillahFor = {pageIdx: currentPlItem.pageIdx, ayahIdx: currentPlItem.ayahIdx, mode: 'ruku'};
        }
      } else if(listenState.playing && val === 'displayScope' && listenState.mode === 'ruku'){
        // The reverse direction: a plain-ruku session is already playing
        // and the setting is switched to "نطاق العرض" mid-playback — the
        // currently-sounding ayah must keep playing uninterrupted, but
        // once it (or the ruku it's in) ends, playback should now
        // continue into the wider نطاق العرض instead of stopping at the
        // ruku boundary. Build the matching playlist for the CURRENT
        // page (listenState.page — kept in sync with the actual playing
        // ayah by playAyahAt) and locate this exact ayah in it, so
        // nothing is skipped or repeated.
        var built = buildEffectiveScopePlaylist(listenState.page);
        var sliced = built ? slicePlaylistFrom(built.fullList, listenState.page, listenState.ayahIndex) : [];
        // slicePlaylistFrom can land on a بسملة marker (it shares its
        // pageIdx/ayahIdx with the real ayah right after it) — correct
        // only if we're still actually playing that بسملة clip right
        // now (listenState.bismillahFor set). If the real ayah is
        // already playing, the بسملة is done, so skip the marker or the
        // next 'ended' event would misread it as "بسملة just finished"
        // and replay this same ayah instead of advancing.
        if(sliced.length && sliced[0].bismillah && !listenState.bismillahFor){
          sliced = sliced.slice(1);
        }
        if(sliced.length){
          listenState.playlist = sliced;
          listenState.playlistIndex = 0;
          listenState.mode = built.effectiveScope;
        }
      }
    });
    applyRecitationScopeChoice();
  }

  function setupAutoScrollToggle(){
    if(!els.autoScrollToggle) return;
    els.autoScrollToggle.checked = state.autoScrollEnabled !== false;
    els.autoScrollToggle.addEventListener('change', function(){
      state.autoScrollEnabled = els.autoScrollToggle.checked;
      if(window.UI && UI.haptic) UI.haptic();
      saveState();
      if(!state.autoScrollEnabled) disableAutoScrollSync();
    });
  }

  // "تكرار تلاوة الآية" (الإعدادات): how many times each ayah plays back
  // to back before playback moves on to the next one. Applies regardless
  // of which button started playback (الاستماع للركوع، تشغيل السورة/الجزء
  // من الفهرس، أو بدء التلاوة بالضغط المطول على رقم الآية) since they all
  // funnel through the same 'ended' handler on the shared audio element
  // (see getAudioPlayer). Same storage/UI pattern as
  // setupLongPressScopeSelect above. Default is 1 (no repetition).
  var RECITATION_REPEAT_COUNTS = ['1', '2', '3'];
  function applyRecitationRepeatChoice(){
    if(!els.recitationRepeatSelect) return;
    var val = String(state.recitationRepeatCount || 1);
    els.recitationRepeatSelect.value = RECITATION_REPEAT_COUNTS.indexOf(val) !== -1 ? val : '1';
  }
  function setupRecitationRepeatSelect(){
    if(!els.recitationRepeatSelect) return;
    els.recitationRepeatSelect.addEventListener('change', function(){
      if(window.UI && UI.haptic) UI.haptic();
      var val = els.recitationRepeatSelect.value;
      if(RECITATION_REPEAT_COUNTS.indexOf(val) === -1) val = '1';
      state.recitationRepeatCount = parseInt(val, 10);
      saveState();
    });
    applyRecitationRepeatChoice();
  }

  // "تكرار تلاوة الركوع" (الإعدادات): how many times the WHOLE ruku is
  // recited back to back before playback stops — distinct from "تكرار
  // تلاوة الآية" above, which repeats each individual ayah in place
  // before moving to the next one. Only applies to the plain ruku-
  // playback path (see the effectiveMode === 'ruku' check in
  // playAyahAt's end-of-ruku branch); the ayah-number long-press
  // ('single' mode) and نطاق العرض playlists (surah/juz/manzil/all) are
  // unaffected. Same storage/UI pattern as setupRecitationRepeatSelect
  // just above. Default is 1 (no repetition).
  var RUKU_REPEAT_COUNTS = ['1', '2', '3'];
  function applyRukuRepeatChoice(){
    if(!els.rukuRepeatSelect) return;
    var val = String(state.rukuRepeatCount || 1);
    els.rukuRepeatSelect.value = RUKU_REPEAT_COUNTS.indexOf(val) !== -1 ? val : '1';
  }
  function setupRukuRepeatSelect(){
    if(!els.rukuRepeatSelect) return;
    els.rukuRepeatSelect.addEventListener('change', function(){
      if(window.UI && UI.haptic) UI.haptic();
      var val = els.rukuRepeatSelect.value;
      if(RUKU_REPEAT_COUNTS.indexOf(val) === -1) val = '1';
      state.rukuRepeatCount = parseInt(val, 10);
      saveState();
    });
    applyRukuRepeatChoice();
  }

  // "سرعة تشغيل التلاوة" (الإعدادات): playback speed via the native
  // Audio.playbackRate property — 0.75× أبطأ، 1× طبيعية (الافتراضي)،
  // 1.25× أسرع. Applied at getAudioPlayer() creation time and again on
  // every src change (see applyPlaybackRate above), so it stays in effect
  // across every playback path (ruku/single/surah/juz) without needing to
  // touch the 'ended'/repeat logic. Same storage/UI pattern as
  // setupRecitationRepeatSelect above.
  var PLAYBACK_SPEEDS = ['0.75', '1', '1.25'];
  function applyPlaybackSpeedChoice(){
    if(!els.playbackSpeedSelect) return;
    var val = String(state.playbackRate || 1);
    els.playbackSpeedSelect.value = PLAYBACK_SPEEDS.indexOf(val) !== -1 ? val : '1';
  }
  function setupPlaybackSpeedSelect(){
    if(!els.playbackSpeedSelect) return;
    els.playbackSpeedSelect.addEventListener('change', function(){
      if(window.UI && UI.haptic) UI.haptic();
      var val = els.playbackSpeedSelect.value;
      if(PLAYBACK_SPEEDS.indexOf(val) === -1) val = '1';
      state.playbackRate = parseFloat(val);
      saveState();
      if(audioPlayerCreated) applyPlaybackRate(audioPlayer);
    });
    applyPlaybackSpeedChoice();
  }

  function init(deps){
    PAGES = deps.PAGES;
    state = deps.state;
    els = deps.els;
    goTo = deps.goTo;
    showToast = deps.showToast;
    saveState = deps.saveState;

    if(els.btnListen) els.btnListen.addEventListener('click', toggleListen);
    setupAyahNumberLongPress();
    setupReciterSelect();
    setupAutoScrollToggle();
    setupRecitationScopeSelect();
    setupRecitationRepeatSelect();
    setupRukuRepeatSelect();
    setupPlaybackSpeedSelect();
    setupMediaSessionHandlers();
  }

  window.AudioManager = {
    init: init,
    stopListening: stopListening,
    playSurah: playSurah,
    playJuz: playJuz,
    pauseScrollSync: pauseScrollSync,
    resumeScrollSync: resumeScrollSync
  };
})();
