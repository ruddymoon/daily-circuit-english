(() => {
  const STORAGE_KEY = "dce_state_v1";
  const synth = window.speechSynthesis || null;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isDesktopChrome = /Chrome/.test(navigator.userAgent) && !/Mobile|Android/.test(navigator.userAgent);

  const SPEEDS = [0.8, 0.9, 1.0, 1.15];

  let catalog = null;
  let currentEp = null;
  let currentIdx = -1;
  let isPlaying = false;
  let blindMode = false;
  let showKorean = true;
  let speedIdx = 2; // 1.0x
  let playToken = 0;
  let pauseTimer = null;
  let keepAliveTimer = null;
  let voices = [];
  let savedState = loadSavedState();

  const $ = (id) => document.getElementById(id);
  const els = {
    siteTitle: $("site-title"),
    siteSubtitle: $("site-subtitle"),
    archiveLink: $("archive-link"),
    btnTheme: $("btn-theme"),
    episodeStrip: $("episode-strip"),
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
    btnSpeed: $("btn-speed"),
    btnBlind: $("btn-blind"),
    btnKr: $("btn-kr"),
    btnSettings: $("btn-settings")
  };

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : { completed: {}, notes: {}, drills: {}, quiz: {}, prefs: {} };
    } catch {
      return { completed: {}, notes: {}, drills: {}, quiz: {}, prefs: {} };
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

  // Voices setup
  function scoreVoice(v) {
    let s = 0;
    const lang = v.lang || "";
    const name = v.name || "";
    if (/^en[-_]US$/i.test(lang)) s += 8;
    else if (/^en[-_]GB$/i.test(lang)) s += 6;
    else if (/^en/i.test(lang)) s += 3;
    if (/Natural|Enhanced|Premium|Google US English|Google UK English|Samantha|Daniel|Alex|Aria|Guy|Jenny|Ava|Allison|Nicky|Aaron/i.test(name)) {
      s += 14;
    }
    if (/Compact|eSpeak/i.test(name)) s -= 5;
    return s;
  }

  function populateVoices() {
    if (!synth) {
      showNotice("이 브라우저는 음성 합성을 지원하지 않습니다. Chrome, Safari 또는 Edge에서 열어주세요.");
      return;
    }
    const all = synth.getVoices() || [];
    const enOnly = all.filter((v) => /^en/i.test(v.lang));
    voices = (enOnly.length ? enOnly : all).slice().sort((a, b) => scoreVoice(b) - scoreVoice(a));

    if (!voices.length) return;
    hideNotice();

    let defaultAlex = 0;
    let defaultJamie = voices.length > 1 ? 1 : 0;

    const maleIdx = voices.findIndex((v) => /Male|Guy|Daniel|Alex|Aaron|David|Arthur|Matthew|Ryan|Brian/i.test(v.name));
    const femaleIdx = voices.findIndex((v) => /Female|Samantha|Aria|Jenny|Ava|Nicky|Karen|Moira|Zira|Google US English/i.test(v.name));
    if (maleIdx >= 0 && femaleIdx >= 0 && maleIdx !== femaleIdx) {
      defaultAlex = maleIdx;
      defaultJamie = femaleIdx;
    }

    const fillSelect = (select, savedName, fallbackIdx) => {
      select.innerHTML = "";
      voices.forEach((v, i) => {
        const opt = document.createElement("option");
        opt.value = String(i);
        opt.textContent = `${v.name} (${v.lang})`;
        select.appendChild(opt);
      });
      const savedIdx = savedName ? voices.findIndex((v) => v.name === savedName) : -1;
      select.value = String(savedIdx >= 0 ? savedIdx : Math.min(fallbackIdx, voices.length - 1));
    };

    fillSelect(els.voiceAlex, savedState.prefs.voiceAlex, defaultAlex);
    fillSelect(els.voiceJamie, savedState.prefs.voiceJamie, defaultJamie);
  }

  function showNotice(msg) {
    els.ttsNotice.textContent = msg;
    els.ttsNotice.classList.remove("hidden");
  }

  function hideNotice() {
    els.ttsNotice.classList.add("hidden");
  }

  // Speech engine (iOS Safari + Android Chrome + Desktop Chrome safe)
  function clearTimers() {
    if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null; }
    if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
  }

  function cancelSpeech() {
    playToken++;
    clearTimers();
    if (synth && (synth.speaking || synth.pending)) {
      try { synth.cancel(); } catch (_) {}
    }
  }

  function buildUtterance(text, speaker) {
    const utt = new SpeechSynthesisUtterance(text);
    utt.lang = "en-US";
    utt.rate = SPEEDS[speedIdx];

    if (voices.length) {
      const selIdx = speaker === "Jamie" ? Number(els.voiceJamie.value) : Number(els.voiceAlex.value);
      if (voices[selIdx]) {
        utt.voice = voices[selIdx];
        utt.lang = voices[selIdx].lang || "en-US";
      }
    }
    const sameVoice = !voices.length || els.voiceAlex.value === els.voiceJamie.value;
    utt.pitch = sameVoice ? (speaker === "Jamie" ? 1.1 : 0.94) : 1.0;
    return utt;
  }

  function speakShortPhrase(text, speaker = "Alex") {
    if (!synth) {
      showNotice("이 브라우저는 음성 재생을 지원하지 않습니다.");
      return;
    }
    if (!voices.length) populateVoices();
    const wasActive = synth.speaking || synth.pending;
    cancelSpeech();
    isPlaying = false;
    updatePlayerUI(currentIdx, false, `발음 재생: "${text}"`);
    const utt = buildUtterance(text, speaker);
    if (wasActive && !isIOS) {
      setTimeout(() => synth.speak(utt), 60);
    } else {
      synth.speak(utt);
    }
  }

  function speakLine(idx, fromUserGesture = false) {
    if (!currentEp) return;
    if (!synth) {
      showNotice("이 브라우저는 음성 합성을 지원하지 않습니다. Chrome, Safari 또는 Edge에서 열어주세요.");
      return;
    }
    const lines = currentEp.script;
    if (idx < 0 || idx >= lines.length) {
      stopAll("✓ 전체 청취 완료! '퀴즈 · 내 한 줄' 탭에서 1분 체크해 보세요.");
      return;
    }

    if (!voices.length) populateVoices();

    const wasActive = synth.speaking || synth.pending;
    cancelSpeech();
    const myToken = playToken;
    currentIdx = idx;
    isPlaying = true;

    const item = lines[idx];
    const card = document.getElementById(`line-${idx}`);
    if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
    updatePlayerUI(idx, true, `${item.speaker} 말하는 중... (${SPEEDS[speedIdx]}x)`);

    const launch = () => {
      if (myToken !== playToken || !isPlaying) return;
      const utt = buildUtterance(item.en, item.speaker);

      utt.onstart = () => {
        if (myToken !== playToken) return;
        hideNotice();
        updatePlayerUI(idx, true, `${item.speaker} 말하는 중... (${SPEEDS[speedIdx]}x)`);
        if (isDesktopChrome) {
          keepAliveTimer = setInterval(() => {
            if (synth.speaking && !synth.paused) synth.resume();
          }, 9000);
        }
      };

      utt.onend = () => {
        if (myToken !== playToken || !isPlaying) return;
        clearTimers();
        const mode = els.shadowMode.value;
        if (mode === "loop") {
          updatePlayerUI(idx, true, "🔁 따라 말하기 후 현재 문장 반복...");
          pauseTimer = setTimeout(() => {
            if (myToken === playToken && isPlaying) speakLine(idx, false);
          }, 1800);
          return;
        }
        const delay = mode === "shadow2" ? 2500 : mode === "shadow4" ? 4500 : 400;
        if (delay > 1000 && idx < lines.length - 1) {
          updatePlayerUI(idx, true, `🗣 따라 말해 보세요... (${(delay / 1000).toFixed(1)}초)`);
        }
        pauseTimer = setTimeout(() => {
          if (myToken !== playToken || !isPlaying) return;
          if (idx + 1 < lines.length) {
            speakLine(idx + 1, false);
          } else {
            stopAll("✓ 전체 청취 완료! '퀴즈 · 내 한 줄' 탭에서 마무리해 보세요.");
          }
        }, delay);
      };

      utt.onerror = (ev) => {
        if (myToken !== playToken) return;
        if (ev.error === "canceled" || ev.error === "interrupted") return;
        clearTimers();
        isPlaying = false;
        showNotice(`음성 재생 중 오류가 발생했습니다 (${ev.error || "unknown"}). 기기 무음 모드를 확인하거나 다시 눌러보세요.`);
        updatePlayerUI(idx, false, "재생 오류 — 다시 시도해 주세요");
      };

      // Crucial: synchronous speak() on first user gesture so iOS Safari allows audio!
      try {
        if (!isIOS && synth.paused) synth.resume();
        synth.speak(utt);
      } catch (e) {
        isPlaying = false;
        showNotice("브라우저 음성 재생을 시작할 수 없습니다.");
        updatePlayerUI(idx, false, "재생 실패");
      }
    };

    if (wasActive && !isIOS && !fromUserGesture) {
      setTimeout(launch, 65);
    } else if (wasActive && !isIOS) {
      setTimeout(launch, 60);
    } else {
      launch();
    }
  }

  function stopAll(msg) {
    cancelSpeech();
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

  // Rendering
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

  function renderEpisodeStrip() {
    els.episodeStrip.innerHTML = "";
    catalog.episodes.forEach((ep) => {
      const done = Boolean(savedState.completed[ep.id]);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ep-pill ${currentEp && currentEp.id === ep.id ? "active" : ""}`;
      btn.textContent = `${done ? "✅ " : ""}EP.${String(ep.number).padStart(2, "0")} ${ep.titleEn}`;
      btn.addEventListener("click", () => selectEpisode(ep.id));
      els.episodeStrip.appendChild(btn);
    });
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

  function renderEpisode(ep) {
    currentEp = ep;
    currentIdx = -1;
    stopAll("재생 버튼을 누르거나 대사를 탭하세요");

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
                <span class="speaker-role">${escapeHtml(line.role)}</span>
              </div>
              <div class="line-actions">
                <button type="button" class="small-btn btn-peek hidden">살짝 보기</button>
                <button type="button" class="small-btn btn-line-play">▶</button>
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
      box.querySelector("button").addEventListener("click", () => speakShortPhrase(v.term, "Alex"));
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
        renderEpisodeStrip();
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

    renderEpisodeStrip();
    updatePlayerUI(-1, false, "재생 버튼을 눌러 바로 들어보세요");
  }

  function selectEpisode(epId) {
    const ep = catalog.episodes.find((e) => e.id === epId) || catalog.episodes[0];
    if (ep) {
      history.replaceState(null, "", `#${ep.id}`);
      renderEpisode(ep);
    }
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
    stopAll("재생 버튼을 눌러 바로 들어보세요");
  });

  els.btnPrev.addEventListener("click", () => {
    speakLine(Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1), true);
  });

  els.btnNext.addEventListener("click", () => {
    if (!currentEp) return;
    speakLine(Math.min(currentEp.script.length - 1, currentIdx + 1), true);
  });

  els.btnSpeed.addEventListener("click", () => {
    speedIdx = (speedIdx + 1) % SPEEDS.length;
    els.btnSpeed.textContent = `${SPEEDS[speedIdx]}x`;
    if (isPlaying && currentIdx >= 0) speakLine(currentIdx, true);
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
  els.btnSpeakVocab.addEventListener("click", () => speakShortPhrase(els.vocabTermTitle.textContent, "Alex"));

  els.voiceAlex.addEventListener("change", () => {
    const v = voices[Number(els.voiceAlex.value)];
    if (v) { savedState.prefs.voiceAlex = v.name; persistState(); }
  });
  els.voiceJamie.addEventListener("change", () => {
    const v = voices[Number(els.voiceJamie.value)];
    if (v) { savedState.prefs.voiceJamie = v.name; persistState(); }
  });
  els.btnTestAlex.addEventListener("click", () => speakShortPhrase("Hi, I'm Alex, your senior hardware engineer host.", "Alex"));
  els.btnTestJamie.addEventListener("click", () => speakShortPhrase("And I'm Jamie! Let's dive into today's circuit design tip.", "Jamie"));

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
    if (currentEp) speakShortPhrase(currentEp.writingDrill.sampleAnswer, "Alex");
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
    renderEpisodeStrip();
    showToast(next ? "🎉 학습 완료로 체크했습니다!" : "학습 완료 체크를 해제했습니다.");
  });

  // Boot
  async function boot() {
    initTheme();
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
      const initial = catalog.episodes.find((e) => e.id === hashId) || catalog.episodes[catalog.episodes.length - 1];
      renderEpisode(initial);
    } catch (err) {
      showNotice(`에피소드 데이터를 불러오지 못했습니다: ${err.message}`);
    }
  }

  window.addEventListener("beforeunload", () => {
    if (synth) synth.cancel();
  });

  boot();
})();
