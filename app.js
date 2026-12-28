(() => {
  const STORAGE_KEY = "dce_state_v1";
  const VOICE_PROFILE_VERSION = 4;
  const synth = window.speechSynthesis || null;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isDesktopChrome = /Chrome/.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);

  const SPEEDS = [0.8, 0.9, 1.0, 1.15];
  const REPEAT_MODES = ["all", "continuous", "one", "off"];

  // Reusable HTML5 Audio elements (required so Android/iOS autoplay next turn seamlessly!)
  const playerAudio = new Audio();
  playerAudio.preload = "auto";
  const preloadAudio = new Audio();
  preloadAudio.preload = "auto";
  const sfxAudio = new Audio();
  sfxAudio.preload = "auto";

  let catalog = null;
  let currentEp = null;
  let currentAudioManifest = null; // null => fallback to browser TTS
  let currentIdx = -1;
  let isPlaying = false;
  let blindMode = false;
  let showKorean = true;
  let speedIdx = 2; // 1.0x
  let repeatMode = "all"; // "all" | "continuous" | "one" | "off"
  let loopCount = 0;
  let playToken = 0;
  let renderToken = 0;
  let pauseTimer = null;
  let keepAliveTimer = null;
  let voices = [];
  let activeDrawerFilter = "all";
  let drawerSearchQuery = "";
  let savedState = loadSavedState();

  const $ = (id) => document.getElementById(id);
  const els = {
    siteTitle: $("site-title"),
    siteSubtitle: $("site-subtitle"),
    archiveLink: $("archive-link"),
    btnTheme: $("btn-theme"),
    btnEpPrev: $("btn-ep-prev"),
    btnEpPicker: $("btn-ep-picker"),
    epPickerBadge: $("ep-picker-badge"),
    epPickerTitle: $("ep-picker-title"),
    epPickerNew: $("ep-picker-new"),
    btnEpNext: $("btn-ep-next"),
    drawerBackdrop: $("episode-drawer-backdrop"),
    episodeDrawer: $("episode-drawer"),
    drawerCount: $("drawer-count"),
    btnCloseDrawer: $("btn-close-drawer"),
    epSearch: $("ep-search"),
    btnClearSearch: $("btn-clear-search"),
    drawerFilters: $("drawer-filters"),
    drawerList: $("drawer-list"),
    drawerEmpty: $("drawer-empty"),
    epBadge: $("ep-badge"),
    epCategory: $("ep-category"),
    epDuration: $("ep-duration"),
    epDonePill: $("ep-done-pill"),
    epTitleKo: $("ep-title-ko"),
    epTitleEn: $("ep-title-en"),
    linkSource: $("link-source"),
    linkYoutube: $("link-youtube"),
    linkDoc: $("link-doc"),
    settingsDrawer: $("settings-drawer"),
    btnCloseSettings: $("btn-close-settings"),
    voiceAlex: $("voice-alex"),
    voiceJamie: $("voice-jamie"),
    btnTestAlex: $("btn-test-alex"),
    btnTestJamie: $("btn-test-jamie"),
    shadowMode: $("shadow-mode"),
    tonePreset: $("tone-preset"),
    voiceHint: $("voice-hint"),
    ttsNotice: $("tts-notice"),
    vocabDrawer: $("vocab-drawer"),
    vocabTermTitle: $("vocab-term-title"),
    vocabMeaning: $("vocab-meaning"),
    vocabTip: $("vocab-tip"),
    btnSpeakVocab: $("btn-speak-vocab"),
    btnCloseVocab: $("btn-close-vocab"),
    transcriptList: $("transcript-list"),
    summaryList: $("summary-list"),
    vocabList: $("vocab-list"),
    quizList: $("quiz-list"),
    quizScore: $("quiz-score"),
    drillPrompt: $("drill-prompt"),
    drillHints: $("drill-hints"),
    drillInput: $("drill-input"),
    btnToggleAnswer: $("btn-toggle-answer"),
    btnSpeakAnswer: $("btn-speak-answer"),
    drillAnswer: $("drill-answer"),
    personalNote: $("personal-note"),
    btnCopyPost: $("btn-copy-post"),
    btnCopyScript: $("btn-copy-script"),
    btnMarkDone: $("btn-mark-done"),
    toastMsg: $("toast-msg"),
    progressFill: $("progress-fill"),
    eqBars: $("eq-bars"),
    statusText: $("status-text"),
    lineCounter: $("line-counter"),
    btnPrev: $("btn-prev"),
    btnPlay: $("btn-play"),
    playIcon: $("play-icon"),
    playLabel: $("play-label"),
    btnNext: $("btn-next"),
    btnStop: $("btn-stop"),
    btnRepeat: $("btn-repeat"),
    btnSpeed: $("btn-speed"),
    btnBlind: $("btn-blind"),
    btnKr: $("btn-kr"),
    btnSettings: $("btn-settings")
  };

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return {
        completed: parsed.completed || {},
        notes: parsed.notes || {},
        drills: parsed.drills || {},
        quiz: parsed.quiz || {},
        progress: parsed.progress || {},
        prefs: parsed.prefs || {}
      };
    } catch {
      return { completed: {}, notes: {}, drills: {}, quiz: {}, progress: {}, prefs: {} };
    }
  }

  function persistState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedState));
    } catch (_) {}
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    savedState.prefs.theme = theme;
    persistState();
  }

  function initTheme() {
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = savedState.prefs.theme || (prefersDark ? "dark" : "light");
    applyTheme(theme);
  }

  // --- Browser TTS Fallback Voice Matching ---
  const NOVELTY_RE = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Fred|Good News|Jester|Junior|Kathy|Organ|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox|eSpeak|Compact|Flo|Grandma|Grandpa|Eddy|Sandy|Shelley|Rocko/i;
  const PREMIUM_QUALITY_RE = /Online \(Natural\)|Natural|Neural|Enhanced|Premium|Siri/i;
  const YOUNG_MALE_RE = /\b(Andrew|Evan|Brian|Nathan|Aaron|Ryan|Liam|Christopher|Guy|Steffan|Connor|William|Eric|Davis|Jason|Tony|Roger|Sam|Mitchell|Oliver)\b|en-us-x-iom|en-us-x-iol|en-us-x-tpd|en-gb-x-rjs|en-gb-x-gbd|en-gb-x-gbg/i;
  const OTHER_MALE_RE = /\bMale\b|\b(Daniel|Arthur|Matthew|Alex|Jamie|George|Reed|Tom|David|Mark|Bruce|Richard|Gordon|Malcolm|Rishi|Lee|Martin|Prabhat|Ravi)\b/i;
  const OLDER_MALE_RE = /\b(David|Mark|Bruce|Richard|Gordon|Malcolm)\b/i;
  const YOUNG_FEMALE_RE = /\b(Ava|Zoe|Emma|Aria|Jenny|Nicky|Sonia|Libby|Clara|Natasha|Allison|Chloe|Ana|Michelle|Ashley|Amber|Sara|Jane|Nancy|Cora|Maisie|Molly|Neerja)\b|en-us-x-sfg|en-us-x-tpf|en-us-x-tpc|en-us-x-iob|en-us-x-iog|en-gb-x-gba|en-gb-x-gbc/i;
  const OTHER_FEMALE_RE = /\bFemale\b|Google US English|\b(Samantha|Serena|Karen|Moira|Tessa|Kate|Stephanie|Susan|Hazel|Fiona|Zira|Victoria|Catherine|Martha|Veena|Heera|Emily)\b/i;
  const OLDER_FEMALE_RE = /\b(Zira|Victoria|Agnes|Vicki|Princess)\b/i;

  function classifyGender(name) {
    const isF = YOUNG_FEMALE_RE.test(name) || OTHER_FEMALE_RE.test(name);
    const isM = YOUNG_MALE_RE.test(name) || OTHER_MALE_RE.test(name);
    if (isF && !isM) return "female";
    if (isM && !isF) return "male";
    if (/\bFemale\b/i.test(name)) return "female";
    if (/\bMale\b/i.test(name)) return "male";
    return "unknown";
  }

  function baseLangScore(v) {
    const lang = (v.lang || "").replace("_", "-");
    const name = v.name || "";
    let s = 0;
    if (/^en-US$/i.test(lang)) s += 14;
    else if (/^en-GB$/i.test(lang)) s += 12;
    else if (/^en-(AU|CA|IE)/i.test(lang)) s += 8;
    else if (/^en/i.test(lang)) s += 4;
    if (PREMIUM_QUALITY_RE.test(name)) s += 30;
    if (/Google/i.test(name)) s += 14;
    if (NOVELTY_RE.test(name)) s -= 80;
    return s;
  }

  function scoreYoungMale(v) {
    const name = v.name || "";
    const g = classifyGender(name);
    let s = baseLangScore(v);
    if (g === "male") s += 100;
    else if (g === "female") s -= 150;
    if (YOUNG_MALE_RE.test(name)) s += 35;
    else if (OTHER_MALE_RE.test(name)) s += 18;
    if (OLDER_MALE_RE.test(name)) s -= 18;
    return s;
  }

  function scoreYoungFemale(v) {
    const name = v.name || "";
    const g = classifyGender(name);
    let s = baseLangScore(v);
    if (g === "female") s += 100;
    else if (g === "male") s -= 150;
    if (YOUNG_FEMALE_RE.test(name)) s += 35;
    else if (/\bFemale\b/i.test(name)) s += 26;
    else if (OTHER_FEMALE_RE.test(name)) s += 20;
    if (OLDER_FEMALE_RE.test(name)) s -= 18;
    return s;
  }

  function populateVoices() {
    if (!synth) return;
    const all = synth.getVoices() || [];
    const enOnly = all.filter((v) => /^en/i.test(v.lang));
    const pool = (enOnly.length ? enOnly : all).filter((v) => !NOVELTY_RE.test(v.name));
    voices = (pool.length ? pool : (enOnly.length ? enOnly : all))
      .slice()
      .sort((a, b) => Math.max(scoreYoungMale(b), scoreYoungFemale(b)) - Math.max(scoreYoungMale(a), scoreYoungFemale(a)));

    if (!voices.length) return;

    let bestMaleIdx = 0;
    let bestMaleScore = -Infinity;
    voices.forEach((v, i) => {
      const sc = scoreYoungMale(v);
      if (sc > bestMaleScore) { bestMaleScore = sc; bestMaleIdx = i; }
    });

    let bestFemaleIdx = voices.length > 1 ? (bestMaleIdx === 0 ? 1 : 0) : 0;
    let bestFemaleScore = -Infinity;
    voices.forEach((v, i) => {
      if (voices.length > 1 && i === bestMaleIdx) return;
      const sc = scoreYoungFemale(v);
      if (sc > bestFemaleScore) { bestFemaleScore = sc; bestFemaleIdx = i; }
    });

    const useSaved = savedState.prefs.voiceProfileVersion === VOICE_PROFILE_VERSION;
    if (!useSaved) {
      savedState.prefs.voiceProfileVersion = VOICE_PROFILE_VERSION;
      delete savedState.prefs.voiceAlex;
      delete savedState.prefs.voiceJamie;
      persistState();
    }

    const fillSelect = (select, savedName, fallbackIdx) => {
      select.innerHTML = "";
      voices.forEach((v, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        const g = classifyGender(v.name);
        const gLabel = g === "male" ? "[남] " : g === "female" ? "[여] " : "";
        const star = PREMIUM_QUALITY_RE.test(v.name) ? "★ " : "";
        opt.textContent = `${star}${gLabel}${v.name} (${v.lang})`;
        select.appendChild(opt);
      });
      const savedIdx = useSaved && savedName ? voices.findIndex((v) => v.name === savedName) : -1;
      select.value = String(savedIdx >= 0 ? savedIdx : Math.min(fallbackIdx, voices.length - 1));
    };

    fillSelect(els.voiceAlex, savedState.prefs.voiceAlex, bestMaleIdx);
    fillSelect(els.voiceJamie, savedState.prefs.voiceJamie, bestFemaleIdx);
  }

  function showNotice(msg) {
    els.ttsNotice.textContent = msg;
    els.ttsNotice.classList.remove("hidden");
  }

  function hideNotice() {
    els.ttsNotice.classList.add("hidden");
  }

  // --- Repeat & Continuous Playback Mode UI ---
  function updateRepeatUI() {
    els.btnRepeat.classList.remove("active", "continuous");
    if (repeatMode === "all") {
      els.btnRepeat.textContent = "🔁 1화 반복";
      els.btnRepeat.classList.add("active");
      els.btnRepeat.title = "현재 화 무한 반복 중 (클릭: 연속 재생)";
    } else if (repeatMode === "continuous") {
      els.btnRepeat.textContent = "⏭ 연속 재생";
      els.btnRepeat.classList.add("active", "continuous");
      els.btnRepeat.title = "최신→과거순 자동 연속 재생 중 (클릭: 1문장 반복)";
    } else if (repeatMode === "one") {
      els.btnRepeat.textContent = "🔂 1문장";
      els.btnRepeat.classList.add("active");
      els.btnRepeat.title = "현재 문장 무한 반복 중 (클릭: 반복 끔)";
    } else {
      els.btnRepeat.textContent = "🔁 반복 끔";
      els.btnRepeat.title = "반복 꺼짐 (클릭: 1화 반복)";
    }
  }

  function setRepeatMode(mode, notify = false) {
    repeatMode = REPEAT_MODES.includes(mode) ? mode : "all";
    savedState.prefs.repeatMode = repeatMode;
    persistState();
    updateRepeatUI();
    if (notify) {
      const label = repeatMode === "all"
        ? "🔁 현재 에피소드 반복 켜짐"
        : repeatMode === "continuous"
        ? "⏭ 연속 재생 켜짐 (최신 → 과거순 자동 이동)"
        : repeatMode === "one"
        ? "🔂 현재 문장 무한 반복 켜짐"
        : "반복 재생 꺼짐";
      els.statusText.textContent = label;
    }
  }

  // --- Media Session (Android/iOS Lock Screen & Earbuds Controls) ---
  function updateMediaSession(ep, lineIdx) {
    if (!("mediaSession" in navigator) || !ep) return;
    try {
      const line = ep.script[lineIdx];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `EP.${String(ep.number).padStart(2, "0")} ${ep.titleEn}`,
        artist: line ? `${line.speaker} (${line.speaker === "Alex" ? "20s Male" : "20s Female"}) · Daily Circuit English` : "Alex & Jamie",
        album: ep.titleKo
      });
      navigator.mediaSession.setActionHandler("play", () => {
        if (!isPlaying) speakLine(currentIdx >= 0 ? currentIdx : 0, true);
      });
      navigator.mediaSession.setActionHandler("pause", () => stopAll("일시정지됨"));
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        speakLine(Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1), true);
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        speakLine(Math.min(ep.script.length - 1, currentIdx + 1), true);
      });
    } catch (_) {}
  }

  // --- Unified Audio Engine (Real Studio Neural MP3 Primary + Web Speech Fallback) ---
  function clearTimers() {
    if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null; }
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
  }

  function cancelAllAudio() {
    playToken++;
    clearTimers();
    playerAudio.onended = null;
    playerAudio.onerror = null;
    try { playerAudio.pause(); } catch (_) {}
    try { sfxAudio.pause(); } catch (_) {}
    if (synth && (synth.speaking || synth.pending)) {
      try { synth.cancel(); } catch (_) {}
    }
  }

  function hasMp3ForLine(idx) {
    return Boolean(
      currentAudioManifest &&
      Array.isArray(currentAudioManifest.lines) &&
      currentAudioManifest.lines[idx]
    );
  }

  function scheduleNextStep(idx, myToken) {
    if (myToken !== playToken || !isPlaying || !currentEp) return;
    const lines = currentEp.script;
    const shadow = els.shadowMode.value;
    const shadowDelay = shadow === "shadow2" ? 2500 : shadow === "shadow4" ? 4500 : 320;

    if (repeatMode === "one") {
      const oneDelay = Math.max(shadowDelay, 1600);
      updatePlayerUI(idx, true, `🔂 따라 말해 보세요... (${(oneDelay / 1000).toFixed(1)}초 후 반복)`);
      pauseTimer = setTimeout(() => {
        if (myToken === playToken && isPlaying) speakLine(idx, false);
      }, oneDelay);
      return;
    }

    if (idx + 1 < lines.length) {
      if (shadowDelay > 1000) {
        updatePlayerUI(idx, true, `🗣 따라 말해 보세요... (${(shadowDelay / 1000).toFixed(1)}초)`);
      }
      pauseTimer = setTimeout(() => {
        if (myToken !== playToken || !isPlaying) return;
        speakLine(idx + 1, false);
      }, shadowDelay);
    } else if (repeatMode === "all") {
      loopCount++;
      updatePlayerUI(idx, true, `🔁 에피소드 처음부터 다시 반복합니다... (${loopCount + 1}회차)`);
      pauseTimer = setTimeout(() => {
        if (myToken === playToken && isPlaying) speakLine(0, false);
      }, 1300);
    } else if (repeatMode === "continuous") {
      const desc = getSortedDesc();
      const descIdx = desc.findIndex((e) => e.id === currentEp.id);
      if (descIdx >= 0 && descIdx + 1 < desc.length) {
        const nextEp = desc[descIdx + 1];
        const nextLabel = `EP.${String(nextEp.number).padStart(2, "0")}`;
        updatePlayerUI(idx, true, `⏭ 다음 화로 이어집니다... (${nextLabel})`);
        pauseTimer = setTimeout(() => {
          if (myToken === playToken && isPlaying) {
            selectEpisode(nextEp.id, { autoPlay: true, startFromZero: true, pushHistory: false, scrollTop: false });
          }
        }, 1300);
      } else {
        stopAll("✓ 모든 에피소드 연속 재생 완료! (EP.01까지 모두 들었어요)");
      }
    } else {
      stopAll("✓ 전체 청취 완료! 하단 '🔁 반복'으로 무한 청취·연속 재생하거나 퀴즈를 풀어보세요.");
    }
  }

  function buildUtterance(text, speaker) {
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = "en-US";
    const preset = els.tonePreset ? els.tonePreset.value : "youthful";
    const baseRate = SPEEDS[speedIdx];
    const isJamie = speaker === "Jamie";

    let selectedVoice = null;
    if (voices.length) {
      const selIdx = isJamie ? Number(els.voiceJamie.value) : Number(els.voiceAlex.value);
      if (voices[selIdx]) {
        selectedVoice = voices[selIdx];
        utt.voice = selectedVoice;
        utt.lang = (selectedVoice.lang || "en-US").replace("_", "-");
      }
    }

    const sameVoice = !voices.length || els.voiceAlex.value === els.voiceJamie.value;
    const isNeural = selectedVoice && PREMIUM_QUALITY_RE.test(selectedVoice.name);
    const jamieGender = selectedVoice ? classifyGender(selectedVoice.name) : "unknown";

    if (sameVoice || (isJamie && jamieGender !== "female")) {
      utt.pitch = isJamie ? 1.24 : 0.90;
      utt.rate = Math.min(1.4, baseRate * 1.02);
    } else if (preset === "bright") {
      utt.pitch = isNeural ? (isJamie ? 1.08 : 1.04) : (isJamie ? 1.14 : 1.05);
      utt.rate = Math.min(1.4, baseRate * 1.06);
    } else if (preset === "youthful") {
      utt.pitch = isNeural ? (isJamie ? 1.04 : 1.00) : (isJamie ? 1.08 : 1.00);
      utt.rate = Math.min(1.4, baseRate * (isJamie ? 1.04 : 1.02));
    } else {
      utt.pitch = 1.0;
      utt.rate = baseRate;
    }
    return utt;
  }

  function playMp3Clip(url, fallbackText, fallbackSpeaker = "Jamie") {
    cancelAllAudio();
    isPlaying = false;
    updatePlayerUI(currentIdx, false, `발음 재생: "${fallbackText}"`);
    if (url) {
      sfxAudio.src = url;
      sfxAudio.playbackRate = SPEEDS[speedIdx];
      sfxAudio.play().catch(() => speakShortPhraseFallback(fallbackText, fallbackSpeaker));
      return;
    }
    speakShortPhraseFallback(fallbackText, fallbackSpeaker);
  }

  function speakShortPhraseFallback(text, speaker = "Alex") {
    if (!synth) return;
    if (!voices.length) populateVoices();
    const utt = buildUtterance(text, speaker);
    synth.speak(utt);
  }

  function speakLine(idx, fromUserGesture = false) {
    if (!currentEp) return;
    const lines = currentEp.script;
    if (idx < 0 || idx >= lines.length) {
      stopAll("✓ 전체 청취 완료! '퀴즈 · 내 한 줄' 탭에서 1분 체크해 보세요.");
      return;
    }

    cancelAllAudio();
    const myToken = playToken;
    currentIdx = idx;
    isPlaying = true;
    savedState.progress[currentEp.id] = idx;
    persistState();

    const item = lines[idx];
    const card = document.getElementById(`line-${idx}`);
    if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });

    const roleTag = item.speaker === "Alex" ? "Alex (남)" : "Jamie (여)";
    const loopBadge = repeatMode === "all" && loopCount > 0
      ? ` · 🔁 ${loopCount + 1}회차`
      : repeatMode === "continuous"
      ? " · ⏭ 연속"
      : (repeatMode === "one" ? " · 🔂 반복" : "");

    updateMediaSession(currentEp, idx);

    // 1) Primary: Real Studio Neural MP3 Audio (100% consistent 20s Male Andrew + 20s Female Ava on Android/iOS/PC)
    if (hasMp3ForLine(idx)) {
      const mp3Url = currentAudioManifest.lines[idx];
      updatePlayerUI(idx, true, `🎙 ${roleTag} 말하는 중... (${SPEEDS[speedIdx]}x${loopBadge})`);

      // Preload next line in background for gapless podcast feel
      const nextIdx = idx + 1 < lines.length ? idx + 1 : (repeatMode === "all" ? 0 : -1);
      if (nextIdx >= 0 && hasMp3ForLine(nextIdx)) {
        preloadAudio.src = currentAudioManifest.lines[nextIdx];
      }

      playerAudio.src = mp3Url;
      playerAudio.playbackRate = SPEEDS[speedIdx];
      playerAudio.preservesPitch = true;

      playerAudio.onended = () => {
        if (myToken !== playToken || !isPlaying) return;
        scheduleNextStep(idx, myToken);
      };

      playerAudio.onerror = () => {
        if (myToken !== playToken || !isPlaying) return;
        // Fallback smoothly to browser TTS if MP3 fails to load
        speakLineWithWebSpeech(idx, myToken, roleTag, loopBadge, fromUserGesture);
      };

      playerAudio.play().then(() => {
        if (myToken !== playToken) return;
        hideNotice();
      }).catch(() => {
        if (myToken !== playToken) return;
        speakLineWithWebSpeech(idx, myToken, roleTag, loopBadge, fromUserGesture);
      });
      return;
    }

    // 2) Fallback: Browser Web Speech API
    speakLineWithWebSpeech(idx, myToken, roleTag, loopBadge, fromUserGesture);
  }

  function speakLineWithWebSpeech(idx, myToken, roleTag, loopBadge, fromUserGesture) {
    if (!synth) {
      isPlaying = false;
      showNotice("오디오를 재생할 수 없습니다. 잠시 후 새로고침해 주세요.");
      updatePlayerUI(idx, false, "재생 불가");
      return;
    }
    if (!voices.length) populateVoices();
    const item = currentEp.script[idx];
    updatePlayerUI(idx, true, `${roleTag} 말하는 중... (${SPEEDS[speedIdx]}x${loopBadge})`);

    const launch = () => {
      if (myToken !== playToken || !isPlaying) return;
      const utt = buildUtterance(item.en, item.speaker);
      utt.onstart = () => {
        if (myToken !== playToken) return;
        hideNotice();
        if (isDesktopChrome) {
          keepAliveTimer = setInterval(() => {
            if (synth.speaking && !synth.paused) synth.resume();
          }, 9000);
        }
      };
      utt.onend = () => {
        if (myToken !== playToken || !isPlaying) return;
        clearTimers();
        scheduleNextStep(idx, myToken);
      };
      utt.onerror = (ev) => {
        if (myToken !== playToken) return;
        if (ev.error === "canceled" || ev.error === "interrupted") return;
        clearTimers();
        isPlaying = false;
        updatePlayerUI(idx, false, "재생 오류 — 다시 시도해 주세요");
      };
      try {
        if (!isIOS && synth.paused) synth.resume();
        synth.speak(utt);
      } catch (_) {
        isPlaying = false;
        updatePlayerUI(idx, false, "재생 실패");
      }
    };

    if (!isIOS && !fromUserGesture) setTimeout(launch, 50);
    else launch();
  }

  function stopAll(msg) {
    cancelAllAudio();
    isPlaying = false;
    updatePlayerUI(currentIdx, false, msg || "정지됨");
  }

  function updatePlayerUI(idx, playing, note) {
    document.querySelectorAll(".line-card").forEach((c, i) => {
      c.classList.toggle("active", i === idx);
    });
    const total = currentEp ? currentEp.script.length : 0;
    const shown = idx >= 0 ? idx + 1 : 0;
    els.lineCounter.textContent = `${shown} / ${total}`;
    els.progressFill.style.width = total ? `${(shown / total) * 100}%` : "0%";
    els.playIcon.textContent = playing ? "⏸" : "▶";
    els.playLabel.textContent = playing ? "일시정지" : (idx >= 0 && idx < total - 1 ? "이어 듣기" : "듣기");
    els.eqBars.classList.toggle("playing", playing);
    if (note) els.statusText.textContent = note;
  }

  // --- Load Real MP3 Manifest for Episode ---
  async function loadAudioManifest(epId, myRenderToken) {
    let loaded = null;
    try {
      const res = await fetch(`audio/${epId}/manifest.json`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.lines) && data.lines.length > 0) {
          loaded = data;
        }
      }
    } catch (_) {
      loaded = null;
    }

    if (myRenderToken !== undefined && myRenderToken !== renderToken) return null;
    currentAudioManifest = loaded;

    if (els.voiceHint) {
      if (currentAudioManifest) {
        els.voiceHint.innerHTML =
          "🎙 <strong>AI 스튜디오 성우 MP3 적용됨</strong> — <strong>Alex (Andrew · 20대 남)</strong> &amp; <strong>Jamie (Ava · 20대 여)</strong> 실제 고음질 MP3로 Android·iPhone·PC 어디서나 동일하게 재생됩니다. (아래 목소리 선택은 MP3 미생성 회차용 보조 설정입니다)";
      } else {
        els.voiceHint.innerHTML =
          "✨ 오디오 파일이 생성 중인 회차는 브라우저 기본 음성으로 재생됩니다. 잠시 후 새로고침하시면 20대 남녀 스튜디오 MP3로 자동 전환됩니다.";
      }
    }
    return currentAudioManifest;
  }

  // --- Episode Ordering, Filtering, Switcher & Drawer ---
  function getSortedAsc() {
    if (!catalog || !Array.isArray(catalog.episodes)) return [];
    return [...catalog.episodes].sort((a, b) => a.number - b.number);
  }

  function getSortedDesc() {
    if (!catalog || !Array.isArray(catalog.episodes)) return [];
    return [...catalog.episodes].sort((a, b) => b.number - a.number);
  }

  function normalizeCategory(cat) {
    return String(cat || "기타").replace(/\s*\/\s*/g, "·").trim();
  }

  function getMaxSeenNumber() {
    return Number.isFinite(savedState.prefs.maxSeenNumber) ? savedState.prefs.maxSeenNumber : 0;
  }

  function hasUnseenNewEpisode() {
    const maxSeen = getMaxSeenNumber();
    return getSortedDesc().some((ep) => ep.number > maxSeen);
  }

  function markEpisodeSeen(ep) {
    if (!ep) return;
    const prev = getMaxSeenNumber();
    if (ep.number > prev) {
      savedState.prefs.maxSeenNumber = ep.number;
      persistState();
    }
  }

  function getRestoredLineIdx(ep) {
    const saved = savedState.progress[ep.id];
    if (Number.isInteger(saved) && saved >= 0 && saved < ep.script.length - 1) {
      return saved;
    }
    return -1;
  }

  function isDrawerOpen() {
    return !els.drawerBackdrop.classList.contains("hidden");
  }

  function renderEpisodeSwitcher() {
    if (!currentEp || !catalog) return;
    const asc = getSortedAsc();
    const pos = asc.findIndex((e) => e.id === currentEp.id);
    const prevEp = pos > 0 ? asc[pos - 1] : null;
    const nextEp = pos >= 0 && pos < asc.length - 1 ? asc[pos + 1] : null;

    els.epPickerBadge.textContent = `EP.${String(currentEp.number).padStart(2, "0")}`;
    els.epPickerTitle.textContent = currentEp.titleKo;
    els.epPickerNew.classList.toggle("hidden", !hasUnseenNewEpisode());

    els.btnEpPrev.disabled = !prevEp;
    els.btnEpPrev.title = prevEp ? `이전 화: EP.${String(prevEp.number).padStart(2, "0")}` : "첫 에피소드입니다";
    els.btnEpPrev.setAttribute("aria-label", els.btnEpPrev.title);

    els.btnEpNext.disabled = !nextEp;
    els.btnEpNext.title = nextEp ? `다음 화: EP.${String(nextEp.number).padStart(2, "0")}` : "최신 에피소드입니다";
    els.btnEpNext.setAttribute("aria-label", els.btnEpNext.title);
  }

  function matchesSearchQuery(ep, q) {
    if (!q) return true;
    const normQ = q.trim().toLowerCase();
    if (!normQ) return true;
    const numPad = String(ep.number).padStart(2, "0");
    const compactQ = normQ.replace(/[.\s_-]+/g, "");
    const epTag = `ep${numPad}`;
    const epShort = `ep${ep.number}`;
    if (epTag.includes(compactQ) || epShort === compactQ || String(ep.number) === compactQ) return true;

    const haystack = [
      ep.titleKo,
      ep.titleEn,
      ep.category,
      normalizeCategory(ep.category),
      ep.sourceName,
      ep.date,
      ...(Array.isArray(ep.vocab) ? ep.vocab.flatMap((v) => [v.term, v.meaning]) : [])
    ].join(" ").toLowerCase();
    return haystack.includes(normQ);
  }

  function renderEpisodeDrawer() {
    if (!catalog) return;
    const desc = getSortedDesc();
    const maxSeen = getMaxSeenNumber();

    // Build filter chips dynamically
    const categories = [];
    desc.forEach((ep) => {
      const c = normalizeCategory(ep.category);
      if (!categories.includes(c)) categories.push(c);
    });

    const filterDefs = [
      { id: "all", label: "전체", count: desc.length },
      { id: "incomplete", label: "미완료", count: desc.filter((ep) => !savedState.completed[ep.id]).length },
      ...categories.map((cat) => ({
        id: `cat:${cat}`,
        label: cat,
        count: desc.filter((ep) => normalizeCategory(ep.category) === cat).length
      }))
    ];

    if (!filterDefs.some((f) => f.id === activeDrawerFilter)) {
      activeDrawerFilter = "all";
    }

    els.drawerFilters.innerHTML = "";
    filterDefs.forEach((f) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = `filter-chip ${activeDrawerFilter === f.id ? "active" : ""}`;
      chip.setAttribute("aria-pressed", String(activeDrawerFilter === f.id));
      chip.innerHTML = `<span>${escapeHtml(f.label)}</span><span class="filter-chip-count mono">${f.count}</span>`;
      chip.addEventListener("click", () => {
        activeDrawerFilter = f.id;
        renderEpisodeDrawer();
      });
      els.drawerFilters.appendChild(chip);
    });

    // Apply filter + search
    const filtered = desc.filter((ep) => {
      if (activeDrawerFilter === "incomplete" && savedState.completed[ep.id]) return false;
      if (activeDrawerFilter.startsWith("cat:")) {
        if (normalizeCategory(ep.category) !== activeDrawerFilter.slice(4)) return false;
      }
      return matchesSearchQuery(ep, drawerSearchQuery);
    });

    els.drawerCount.textContent = filtered.length === desc.length
      ? `${desc.length}개`
      : `${filtered.length} / ${desc.length}개`;
    els.btnClearSearch.classList.toggle("hidden", !drawerSearchQuery.trim());

    els.drawerList.innerHTML = "";
    els.drawerEmpty.classList.toggle("hidden", filtered.length > 0);

    filtered.forEach((ep) => {
      const isCurrent = Boolean(currentEp && currentEp.id === ep.id);
      const isDone = Boolean(savedState.completed[ep.id]);
      const isNew = ep.number > maxSeen;
      const savedIdx = getRestoredLineIdx(ep);
      const totalLines = ep.script ? ep.script.length : 0;

      let statusClass = "unread";
      let statusLabel = `${totalLines}문장`;
      if (isDone) {
        statusClass = "done";
        statusLabel = "✅ 완료";
      } else if (savedIdx >= 0) {
        statusClass = "progress";
        statusLabel = `▶ ${savedIdx + 1}/${totalLines}`;
      }

      const item = document.createElement("button");
      item.type = "button";
      item.className = `ep-item ${isCurrent ? "active" : ""}`;
      item.setAttribute("role", "listitem");
      item.setAttribute("aria-current", isCurrent ? "true" : "false");
      item.innerHTML = `
        <div class="ep-item-top">
          <div class="ep-item-left">
            <span class="ep-item-badge mono">EP.${String(ep.number).padStart(2, "0")}</span>
            ${isNew ? `<span class="new-badge">NEW</span>` : ""}
            ${isCurrent ? `<span class="ep-item-current">${isPlaying ? "🔊 재생 중" : "● 현재 화"}</span>` : ""}
          </div>
          <span class="ep-item-status ${statusClass} mono">${escapeHtml(statusLabel)}</span>
        </div>
        <p class="ep-item-title">${escapeHtml(ep.titleKo)}</p>
        <p class="ep-item-sub">${escapeHtml(ep.titleEn)}</p>
        <div class="ep-item-meta">
          <span>${escapeHtml(normalizeCategory(ep.category))}</span>
          <span>·</span>
          <span class="mono">${escapeHtml(ep.date)}</span>
        </div>
      `;
      item.addEventListener("click", () => {
        closeEpisodeDrawer(false);
        if (!currentEp || ep.id !== currentEp.id) {
          selectEpisode(ep.id, { autoPlay: isPlaying, fromUserGesture: true, pushHistory: true, scrollTop: true });
        }
      });
      els.drawerList.appendChild(item);
    });
  }

  function openEpisodeDrawer() {
    if (!catalog) return;
    renderEpisodeDrawer();
    els.drawerBackdrop.classList.remove("hidden");
    els.drawerBackdrop.setAttribute("aria-hidden", "false");
    els.btnEpPicker.setAttribute("aria-expanded", "true");
    document.body.classList.add("drawer-open");

    const activeCard = els.drawerList.querySelector(".ep-item.active");
    if (activeCard) activeCard.scrollIntoView({ block: "nearest" });

    if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
      setTimeout(() => els.epSearch.focus(), 40);
    } else {
      setTimeout(() => els.btnCloseDrawer.focus(), 40);
    }
  }

  function closeEpisodeDrawer(restoreFocus = true) {
    if (!isDrawerOpen()) return;
    els.drawerBackdrop.classList.add("hidden");
    els.drawerBackdrop.setAttribute("aria-hidden", "true");
    els.btnEpPicker.setAttribute("aria-expanded", "false");
    document.body.classList.remove("drawer-open");
    if (restoreFocus) els.btnEpPicker.focus();
  }

  // --- Rendering ---
  function highlightVocab(enText, vocabList) {
    let html = escapeHtml(enText);
    const sorted = [...vocabList].sort((a, b) => b.term.length - a.term.length);
    sorted.forEach((v) => {
      const safe = v.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(${safe})`, "gi");
      html = html.replace(re, `<span class="vocab-term" data-term="${escapeHtml(v.term)}">$1</span>`);
    });
    return html;
  }

  function syncTranscriptModes() {
    document.querySelectorAll(".line-card").forEach((card) => {
      const enP = card.querySelector(".en-text");
      const koP = card.querySelector(".ko-text");
      const peekBtn = card.querySelector(".btn-peek");
      if (blindMode) {
        enP.classList.add("blurred");
        enP.classList.remove("peeked");
        koP.classList.add("hidden");
        peekBtn.classList.remove("hidden");
        peekBtn.textContent = "살짝 보기";
      } else {
        enP.classList.remove("blurred", "peeked");
        koP.classList.toggle("hidden", !showKorean);
        peekBtn.classList.add("hidden");
      }
    });
  }

  function openVocab(termKey) {
    const v = currentEp.vocab.find((item) => item.term.toLowerCase() === termKey.toLowerCase());
    if (!v) return;
    els.vocabTermTitle.textContent = v.term;
    els.vocabMeaning.textContent = v.meaning;
    els.vocabTip.textContent = v.tip;
    els.vocabDrawer.classList.remove("hidden");
    els.vocabDrawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function renderEpisode(ep, opts = {}) {
    if (!ep) return;
    const myRenderToken = ++renderToken;
    const shouldAutoPlay = Boolean(opts.autoPlay);
    const startFromZero = Boolean(opts.startFromZero);

    currentEp = ep;
    loopCount = 0;
    const restoredIdx = startFromZero ? -1 : getRestoredLineIdx(ep);
    currentIdx = restoredIdx;

    stopAll(shouldAutoPlay ? "다음 화 오디오 준비 중..." : "오디오 준비 중...");
    els.vocabDrawer.classList.add("hidden");

    savedState.prefs.lastEpisodeId = ep.id;
    markEpisodeSeen(ep);
    persistState();

    els.epBadge.textContent = `EP.${String(ep.number).padStart(2, "0")}`;
    els.epCategory.textContent = ep.category;
    els.epDuration.textContent = ep.duration;
    els.epTitleKo.textContent = ep.titleKo;
    els.epTitleEn.textContent = `${ep.titleEn} · ${ep.sourceName} (${ep.date})`;
    els.epDonePill.classList.toggle("hidden", !savedState.completed[ep.id]);

    els.linkSource.href = ep.sourceUrl;
    if (ep.youtubeUrl) {
      els.linkYoutube.href = ep.youtubeUrl;
      els.linkYoutube.classList.remove("hidden");
    } else {
      els.linkYoutube.classList.add("hidden");
    }
    if (ep.docUrl) {
      els.linkDoc.href = ep.docUrl;
      els.linkDoc.classList.remove("hidden");
    } else {
      els.linkDoc.classList.add("hidden");
    }

    // Transcript
    els.transcriptList.innerHTML = "";
    ep.script.forEach((line, idx) => {
      const isAlex = line.speaker === "Alex";
      const card = document.createElement("article");
      card.id = `line-${idx}`;
      card.className = "line-card";
      card.innerHTML = `
        <div class="line-layout">
          <div class="avatar ${isAlex ? "alex" : "jamie"}">${isAlex ? "A" : "J"}</div>
          <div class="line-body">
            <div class="line-top">
              <div>
                <span class="speaker-name">${escapeHtml(line.speaker)}</span>
                <span class="speaker-role">${isAlex ? "20s 남 · " : "20s 여 · "}${escapeHtml(line.role)}</span>
              </div>
              <div class="line-actions">
                <button type="button" class="small-btn btn-peek hidden">살짝 보기</button>
                <button type="button" class="small-btn btn-line-loop" title="이 문장 반복 재생">🔂</button>
                <button type="button" class="small-btn btn-line-play" title="이 문장부터 듣기">▶</button>
              </div>
            </div>
            <p class="en-text">${highlightVocab(line.en, ep.vocab)}</p>
            <p class="ko-text">${escapeHtml(line.ko)}</p>
          </div>
        </div>
      `;

      card.addEventListener("click", (e) => {
        const vocabSpan = e.target.closest(".vocab-term");
        if (vocabSpan) {
          e.stopPropagation();
          openVocab(vocabSpan.dataset.term);
          return;
        }
        const peekBtn = e.target.closest(".btn-peek");
        if (peekBtn) {
          e.stopPropagation();
          const enP = card.querySelector(".en-text");
          const koP = card.querySelector(".ko-text");
          const revealed = enP.classList.toggle("peeked");
          if (showKorean) koP.classList.toggle("hidden", !revealed);
          peekBtn.textContent = revealed ? "가리기" : "살짝 보기";
          return;
        }
        const loopBtn = e.target.closest(".btn-line-loop");
        if (loopBtn) {
          e.stopPropagation();
          setRepeatMode("one", false);
          speakLine(idx, true);
          return;
        }
        speakLine(idx, true);
      });

      els.transcriptList.appendChild(card);
    });
    syncTranscriptModes();

    // Summary
    els.summaryList.innerHTML = ep.summary.map((s) => `<li>${escapeHtml(s)}</li>`).join("");

    // Vocab cards
    els.vocabList.innerHTML = "";
    ep.vocab.forEach((v) => {
      const box = document.createElement("div");
      box.className = "vocab-item";
      box.innerHTML = `
        <div class="vocab-item-top">
          <strong>${escapeHtml(v.term)}</strong>
          <button type="button" class="small-btn">🔊</button>
        </div>
        <p><strong>${escapeHtml(v.meaning)}</strong></p>
        <p class="muted-note">${escapeHtml(v.tip)}</p>
      `;
      box.querySelector("button").addEventListener("click", () => {
        const mp3 = currentAudioManifest && currentAudioManifest.vocab && currentAudioManifest.vocab[v.term.toLowerCase()];
        playMp3Clip(mp3, v.term, "Jamie");
      });
      els.vocabList.appendChild(box);
    });

    // Quiz
    const solvedMap = savedState.quiz[ep.id] || {};
    els.quizList.innerHTML = "";
    const updateQuizScore = () => {
      const cnt = Object.values(solvedMap).filter(Boolean).length;
      els.quizScore.textContent = `${cnt} / ${ep.quiz.length} 완료`;
      if (cnt === ep.quiz.length && ep.quiz.length > 0 && !savedState.completed[ep.id]) {
        savedState.completed[ep.id] = true;
        persistState();
        els.epDonePill.classList.remove("hidden");
        els.btnMarkDone.textContent = "✅ 학습 완료됨 (해제)";
        renderEpisodeSwitcher();
        if (isDrawerOpen()) renderEpisodeDrawer();
      }
    };

    ep.quiz.forEach((qItem, qIdx) => {
      const box = document.createElement("div");
      box.className = "quiz-box";
      box.innerHTML = `
        <p class="quiz-q">${escapeHtml(qItem.q)}</p>
        <div class="quiz-opts">
          ${qItem.options.map((opt, oIdx) => `
            <button type="button" class="quiz-opt ${solvedMap[qIdx] && oIdx === qItem.answer ? "correct" : ""}" data-o="${oIdx}">
              ${escapeHtml(opt)}
            </button>
          `).join("")}
        </div>
        <p class="quiz-fb ${solvedMap[qIdx] ? "ok" : "hidden"}">${solvedMap[qIdx] ? `✓ 정답! ${escapeHtml(qItem.explain)}` : ""}</p>
      `;
      box.querySelectorAll(".quiz-opt").forEach((btn) => {
        btn.addEventListener("click", () => {
          const chosen = Number(btn.dataset.o);
          const fb = box.querySelector(".quiz-fb");
          const ok = chosen === qItem.answer;
          fb.className = `quiz-fb ${ok ? "ok" : "err"}`;
          fb.textContent = `${ok ? "✓ 정답! " : "✕ 다시 확인: "}${qItem.explain}`;
          if (ok) {
            btn.classList.add("correct");
            solvedMap[qIdx] = true;
            savedState.quiz[ep.id] = solvedMap;
            persistState();
            updateQuizScore();
          }
        });
      });
      els.quizList.appendChild(box);
    });
    updateQuizScore();

    // Writing drill & note
    els.drillPrompt.textContent = ep.writingDrill.promptKo;
    els.drillHints.innerHTML = ep.writingDrill.hints.map((h) => `<span class="hint-chip">${escapeHtml(h)}</span>`).join("");
    els.drillInput.value = savedState.drills[ep.id] || "";
    els.drillAnswer.textContent = `모범 답안: ${ep.writingDrill.sampleAnswer}`;
    els.drillAnswer.classList.add("hidden");
    els.btnToggleAnswer.textContent = "모범 답안 보기";
    els.personalNote.value = savedState.notes[ep.id] || "";
    els.btnMarkDone.textContent = savedState.completed[ep.id] ? "✅ 학습 완료됨 (해제)" : "✅ 학습 완료 체크";

    renderEpisodeSwitcher();
    if (isDrawerOpen()) renderEpisodeDrawer();
    updatePlayerUI(
      restoredIdx,
      false,
      restoredIdx >= 0
        ? `이어 듣기 준비 중... (${restoredIdx + 1}/${ep.script.length} 문장)`
        : "오디오 준비 중..."
    );

    if (!shouldAutoPlay && opts.scrollTop) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    await loadAudioManifest(ep.id, myRenderToken);
    if (myRenderToken !== renderToken) return;

    if (shouldAutoPlay) {
      const startIdx = startFromZero ? 0 : (restoredIdx >= 0 ? restoredIdx : 0);
      speakLine(startIdx, Boolean(opts.fromUserGesture));
      return;
    }

    const readyMsg = restoredIdx >= 0
      ? `이어 듣기 준비됨 (${restoredIdx + 1}/${ep.script.length} 문장부터)`
      : currentAudioManifest
      ? "🎙 AI 성우 준비 완료 (Alex 남 · Jamie 여) — 재생 버튼을 눌러보세요"
      : "재생 버튼을 눌러 바로 들어보세요";
    updatePlayerUI(restoredIdx, false, readyMsg);
  }

  function selectEpisode(epId, opts = {}) {
    const ep = catalog.episodes.find((e) => e.id === epId) || getSortedDesc()[0];
    if (!ep) return;
    const targetHash = `#${ep.id}`;
    if (location.hash !== targetHash) {
      if (opts.pushHistory) {
        history.pushState({ epId: ep.id }, "", targetHash);
      } else {
        history.replaceState({ epId: ep.id }, "", targetHash);
      }
    }
    renderEpisode(ep, opts);
  }

  function showToast(msg) {
    els.toastMsg.textContent = msg;
    els.toastMsg.classList.remove("hidden");
    setTimeout(() => els.toastMsg.classList.add("hidden"), 2400);
  }

  // Tabs
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const active = b.dataset.tab === target;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      ["podcast", "summary", "practice"].forEach((id) => {
        $(`panel-${id}`).classList.toggle("hidden", id !== target);
      });
    });
  });

  // Controls
  els.btnPlay.addEventListener("click", () => {
    if (isPlaying) {
      stopAll("일시정지됨 (이어 듣기를 누르면 현재 문장부터 재생)");
    } else {
      const start = currentIdx >= 0 && currentIdx < currentEp.script.length ? currentIdx : 0;
      speakLine(start, true);
    }
  });

  els.btnStop.addEventListener("click", () => {
    currentIdx = -1;
    loopCount = 0;
    if (currentEp) {
      delete savedState.progress[currentEp.id];
      persistState();
    }
    stopAll(currentAudioManifest ? "🎙 AI 성우 준비 완료 — 재생 버튼을 눌러보세요" : "재생 버튼을 눌러 바로 들어보세요");
    if (isDrawerOpen()) renderEpisodeDrawer();
  });

  els.btnPrev.addEventListener("click", () => {
    speakLine(Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1), true);
  });

  els.btnNext.addEventListener("click", () => {
    if (!currentEp) return;
    speakLine(Math.min(currentEp.script.length - 1, currentIdx + 1), true);
  });

  els.btnRepeat.addEventListener("click", () => {
    const nextIdx = (REPEAT_MODES.indexOf(repeatMode) + 1) % REPEAT_MODES.length;
    setRepeatMode(REPEAT_MODES[nextIdx], true);
  });

  els.btnSpeed.addEventListener("click", () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    els.btnSpeed.textContent = `${SPEEDS[speedIdx]}x`;
    if (isPlaying && hasMp3ForLine(currentIdx)) {
      playerAudio.playbackRate = SPEEDS[speedIdx];
    } else if (isPlaying && currentIdx >= 0) {
      speakLine(currentIdx, true);
    }
  });

  els.btnBlind.addEventListener("click", () => {
    blindMode = !blindMode;
    els.btnBlind.classList.toggle("active", blindMode);
    els.btnBlind.textContent = blindMode ? "👁 대본 보기" : "👁 블라인드";
    syncTranscriptModes();
  });

  els.btnKr.addEventListener("click", () => {
    showKorean = !showKorean;
    els.btnKr.classList.toggle("active", showKorean);
    syncTranscriptModes();
  });

  els.btnSettings.addEventListener("click", () => {
    els.settingsDrawer.classList.toggle("hidden");
    if (!els.settingsDrawer.classList.contains("hidden")) {
      els.settingsDrawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  els.btnCloseSettings.addEventListener("click", () => els.settingsDrawer.classList.add("hidden"));
  els.btnCloseVocab.addEventListener("click", () => els.vocabDrawer.classList.add("hidden"));
  els.btnSpeakVocab.addEventListener("click", () => {
    const term = els.vocabTermTitle.textContent;
    const mp3 = currentAudioManifest && currentAudioManifest.vocab && currentAudioManifest.vocab[term.toLowerCase()];
    playMp3Clip(mp3, term, "Jamie");
  });

  els.voiceAlex.addEventListener("change", () => {
    const v = voices[Number(els.voiceAlex.value)];
    if (v) { savedState.prefs.voiceAlex = v.name; persistState(); }
  });
  els.voiceJamie.addEventListener("change", () => {
    const v = voices[Number(els.voiceJamie.value)];
    if (v) { savedState.prefs.voiceJamie = v.name; persistState(); }
  });
  els.tonePreset.addEventListener("change", () => {
    savedState.prefs.tonePreset = els.tonePreset.value;
    persistState();
    if (isPlaying && currentIdx >= 0 && !hasMp3ForLine(currentIdx)) speakLine(currentIdx, true);
  });

  els.btnTestAlex.addEventListener("click", () => {
    const alexIdx = currentEp ? currentEp.script.findIndex((s) => s.speaker === "Alex") : -1;
    if (alexIdx >= 0 && hasMp3ForLine(alexIdx)) {
      playMp3Clip(currentAudioManifest.lines[alexIdx], "Alex preview", "Alex");
    } else {
      playMp3Clip("", "Hey! I'm Alex—let's break down today's circuit design tip together.", "Alex");
    }
  });

  els.btnTestJamie.addEventListener("click", () => {
    const jamieIdx = currentEp ? currentEp.script.findIndex((s) => s.speaker === "Jamie") : -1;
    if (jamieIdx >= 0 && hasMp3ForLine(jamieIdx)) {
      playMp3Clip(currentAudioManifest.lines[jamieIdx], "Jamie preview", "Jamie");
    } else {
      playMp3Clip("", "Hey everyone, I'm Jamie! Ready to level up your engineering English?", "Jamie");
    }
  });

  els.btnTheme.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  });

  els.drillInput.addEventListener("input", () => {
    if (!currentEp) return;
    savedState.drills[currentEp.id] = els.drillInput.value;
    persistState();
  });

  els.personalNote.addEventListener("input", () => {
    if (!currentEp) return;
    savedState.notes[currentEp.id] = els.personalNote.value;
    persistState();
  });

  els.btnToggleAnswer.addEventListener("click", () => {
    const hidden = els.drillAnswer.classList.toggle("hidden");
    els.btnToggleAnswer.textContent = hidden ? "모범 답안 보기" : "모범 답안 숨기기";
  });

  els.btnSpeakAnswer.addEventListener("click", () => {
    if (!currentEp) return;
    const mp3 = currentAudioManifest && currentAudioManifest.drillAnswer;
    playMp3Clip(mp3, currentEp.writingDrill.sampleAnswer, "Alex");
  });

  els.btnCopyPost.addEventListener("click", () => {
    if (!currentEp) return;
    const note = els.personalNote.value.trim();
    const lines = [
      `[${currentEp.category}] ${currentEp.titleKo}`,
      "",
      ...currentEp.summary.map((s, i) => `${i + 1}. ${s}`),
      "",
      ...(note ? [`💡 내 실무 한 줄: ${note}`, ""] : []),
      `📚 오늘의 실무 영어 표현: ${currentEp.vocab.slice(0, 4).map((v) => v.term).join(" / ")}`,
      `🔗 원문: ${currentEp.sourceUrl}`
    ];
    navigator.clipboard.writeText(lines.join("\n")).then(() => showToast("✓ 발행용 포스트 초안이 복사되었습니다!"));
  });

  els.btnCopyScript.addEventListener("click", () => {
    if (!currentEp) return;
    const txt = currentEp.script.map((s) => `${s.speaker}: ${s.en}`).join("\n\n");
    navigator.clipboard.writeText(txt).then(() => showToast("✓ 영문 팟캐스트 대본이 복사되었습니다!"));
  });

  els.btnMarkDone.addEventListener("click", () => {
    if (!currentEp) return;
    const next = !savedState.completed[currentEp.id];
    savedState.completed[currentEp.id] = next;
    persistState();
    els.epDonePill.classList.toggle("hidden", !next);
    els.btnMarkDone.textContent = next ? "✅ 학습 완료됨 (해제)" : "✅ 학습 완료 체크";
    renderEpisodeSwitcher();
    if (isDrawerOpen()) renderEpisodeDrawer();
    showToast(next ? "🎉 학습 완료로 체크했습니다!" : "학습 완료 체크를 해제했습니다.");
  });

  // Compact Episode Switcher & Drawer Listeners
  els.btnEpPrev.addEventListener("click", () => {
    if (!currentEp || !catalog) return;
    const asc = getSortedAsc();
    const pos = asc.findIndex((e) => e.id === currentEp.id);
    if (pos > 0) {
      selectEpisode(asc[pos - 1].id, { autoPlay: isPlaying, fromUserGesture: true, pushHistory: true, scrollTop: true });
    }
  });

  els.btnEpNext.addEventListener("click", () => {
    if (!currentEp || !catalog) return;
    const asc = getSortedAsc();
    const pos = asc.findIndex((e) => e.id === currentEp.id);
    if (pos >= 0 && pos < asc.length - 1) {
      selectEpisode(asc[pos + 1].id, { autoPlay: isPlaying, fromUserGesture: true, pushHistory: true, scrollTop: true });
    }
  });

  els.btnEpPicker.addEventListener("click", () => {
    if (isDrawerOpen()) closeEpisodeDrawer();
    else openEpisodeDrawer();
  });

  els.btnCloseDrawer.addEventListener("click", () => closeEpisodeDrawer());

  els.drawerBackdrop.addEventListener("click", (e) => {
    if (e.target === els.drawerBackdrop) closeEpisodeDrawer();
  });

  els.epSearch.addEventListener("input", () => {
    drawerSearchQuery = els.epSearch.value;
    renderEpisodeDrawer();
  });

  els.btnClearSearch.addEventListener("click", () => {
    drawerSearchQuery = "";
    els.epSearch.value = "";
    renderEpisodeDrawer();
    els.epSearch.focus();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isDrawerOpen()) {
      e.preventDefault();
      closeEpisodeDrawer();
    }
  });

  function syncFromHash() {
    if (!catalog) return;
    const hashId = (location.hash || "").replace("#", "");
    const target = catalog.episodes.find((e) => e.id === hashId);
    if (target && (!currentEp || target.id !== currentEp.id)) {
      closeEpisodeDrawer(false);
      renderEpisode(target, { autoPlay: isPlaying, scrollTop: true });
    }
  }

  window.addEventListener("popstate", syncFromHash);
  window.addEventListener("hashchange", syncFromHash);

  // Boot
  async function boot() {
    initTheme();
    if (savedState.prefs.tonePreset && els.tonePreset) {
      els.tonePreset.value = savedState.prefs.tonePreset;
    }
    setRepeatMode(savedState.prefs.repeatMode || "all", false);

    populateVoices();
    if (synth && typeof synth.onvoiceschanged !== "undefined") {
      synth.onvoiceschanged = populateVoices;
    }

    try {
      const res = await fetch("episodes.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      catalog = await res.json();
      els.siteTitle.textContent = catalog.siteTitle || "Daily Circuit English";
      els.siteSubtitle.textContent = catalog.siteSubtitle || "";
      if (catalog.archiveSheetUrl) els.archiveLink.href = catalog.archiveSheetUrl;

      const hashId = (location.hash || "").replace("#", "");
      const lastId = savedState.prefs.lastEpisodeId;
      const byHash = catalog.episodes.find((e) => e.id === hashId);
      const byLast = !byHash && lastId ? catalog.episodes.find((e) => e.id === lastId) : null;
      const initial = byHash || byLast || getSortedDesc()[0];

      if (initial && !byHash && location.hash !== `#${initial.id}`) {
        history.replaceState({ epId: initial.id }, "", `#${initial.id}`);
      }
      await renderEpisode(initial);
    } catch (err) {
      showNotice(`에피소드 데이터를 불러오지 못했습니다: ${err.message}`);
    }
  }

  window.addEventListener("beforeunload", () => {
    cancelAllAudio();
  });

  boot();
})();
