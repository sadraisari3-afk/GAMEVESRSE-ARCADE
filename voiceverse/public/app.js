(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const screen = $("app");
  const micButton = $("micButton");
  const stopButton = $("stopButton");
  const statusText = $("statusText");
  const promptTitle = $("promptTitle");
  const promptHint = $("promptHint");
  const sourceText = $("sourceText");
  const englishText = $("englishText");
  const translationState = $("translationState");
  const replayButton = $("replayButton");
  const toast = $("toast");
  const toastText = $("toastText");
  const settingsPopover = $("settingsPopover");
  const menuPopover = $("menuPopover");
  const manualPanel = $("manualPanel");
  const manualText = $("manualText");
  const translateButton = $("translateButton");
  const voiceSelect = $("voiceSelect");
  const rateSelect = $("rateSelect");
  const focusButton = $("focusButton");

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let active = false;
  let currentState = "idle";
  let finalTranscript = "";
  let interimTranscript = "";
  let restartTimer = null;
  let toastTimer = null;
  let busy = false;
  let lastTranslation = "";
  let selectedVoiceURI = "auto";
  let voiceList = [];

  const labels = {
    idle: ["برای شروع، روی میکروفون بزن", "میکروفون را بزن و فارسی صحبت کن", "آماده‌ای؟"],
    listening: ["دارم گوش می‌دم…", "فارسی صحبت کن؛ برای پایان جمله دوباره میکروفون را بزن", "گوش می‌دم…"],
    translating: ["دارم ترجمه می‌کنم…", "جملهٔ فارسی در حال تبدیل به انگلیسی است", "در حال ترجمه…"],
    speaking: ["ترجمهٔ انگلیسی در حال پخش است", "بعد از پخش دوباره گوش می‌دهم", "دارم انگلیسی می‌خونم…"],
    error: ["مشکلی پیش آمد", "پیام خطا را بررسی کن یا متن را دستی وارد کن", "خطا"],
  };

  function updateStatus(state, message) {
    currentState = state;
    screen.dataset.state = state;
    const set = labels[state] || labels.idle;
    statusText.textContent = message || set[0];
    promptTitle.textContent = set[2];
    promptHint.textContent = set[1];
    micButton.setAttribute("aria-label", active ? "پایان جمله و ارسال برای ترجمه" : "شروع گفت‌وگو");
    micButton.disabled = state === "translating";
    const loader = micButton.querySelector(".mic-loading");
    const micIcon = micButton.querySelector(".mic-svg");
    loader.hidden = state !== "translating";
    micIcon.hidden = state === "translating";
    if (state === "speaking" || state === "translating") {
      translationState.textContent = state === "speaking" ? "در حال خواندن ترجمهٔ انگلیسی…" : "در حال آماده‌سازی ترجمه…";
    }
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 7000);
  }

  function closeToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
  }

  function clearRestartTimer() {
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = null;
  }

  function scheduleListening(delay = 650) {
    clearRestartTimer();
    if (!active || busy) return;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      startRecognition();
    }, delay);
  }

  function getBestEnglishVoice() {
    const voices = voiceList.length ? voiceList : window.speechSynthesis?.getVoices?.() || [];
    if (selectedVoiceURI !== "auto") {
      const explicit = voices.find((voice) => voice.voiceURI === selectedVoiceURI);
      if (explicit) return explicit;
    }
    return voices.find((voice) => /^en-US$/i.test(voice.lang))
      || voices.find((voice) => /^en(-|_)/i.test(voice.lang))
      || voices.find((voice) => /^en/i.test(voice.lang))
      || null;
  }

  function refreshVoices() {
    if (!window.speechSynthesis) return;
    voiceList = window.speechSynthesis.getVoices();
    const previous = voiceSelect.value || selectedVoiceURI;
    voiceSelect.innerHTML = "";
    const auto = document.createElement("option");
    auto.value = "auto";
    auto.textContent = "انتخاب خودکار صدای انگلیسی";
    voiceSelect.append(auto);
    const englishVoices = voiceList.filter((voice) => /^en/i.test(voice.lang));
    englishVoices.forEach((voice) => {
      const option = document.createElement("option");
      option.value = voice.voiceURI;
      option.textContent = voice.name + " · " + voice.lang;
      voiceSelect.append(option);
    });
    voiceSelect.value = englishVoices.some((voice) => voice.voiceURI === previous) ? previous : "auto";
    selectedVoiceURI = voiceSelect.value;
  }

  function speakEnglish(text, resumeListening = false) {
    return new Promise((resolve) => {
      if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
        updateStatus("error", "مرورگر این دستگاه امکان پخش صدا را ندارد.");
        showToast("برای خواندن انگلیسی، Chrome یا مرورگر به‌روز را امتحان کن.");
        resolve(false);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const chosenVoice = getBestEnglishVoice();
      if (chosenVoice) {
        utterance.voice = chosenVoice;
        utterance.lang = chosenVoice.lang || "en-US";
      } else {
        utterance.lang = "en-US";
      }
      utterance.rate = Number(rateSelect.value) || 1;
      utterance.pitch = 1;
      utterance.volume = 1;

      let finished = false;
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        if (ok) {
          if (resumeListening && active) {
            updateStatus("idle", "آمادهٔ شنیدن جملهٔ بعدی");
            scheduleListening(450);
          } else if (!active) {
            updateStatus("idle", "ترجمه آماده است؛ برای پخش دوباره دکمهٔ صدا را بزن.");
          }
        }
        resolve(ok);
      };

      utterance.onstart = () => updateStatus("speaking");
      utterance.onend = () => finish(true);
      utterance.onerror = (event) => {
        finish(false);
        updateStatus("error", "صدای انگلیسی پخش نشد.");
        showToast(event?.error === "voice-unavailable"
          ? "صدای انتخاب‌شده در دسترس نیست. حالت انتخاب خودکار را امتحان کن."
          : "پخش صدا انجام نشد. صدای رسانه و خروجی صدای گوشی را بررسی کن.");
        if (resumeListening && active) scheduleListening(1400);
      };

      try {
        window.speechSynthesis.speak(utterance);
        updateStatus("speaking");
      } catch {
        finish(false);
        updateStatus("error", "پخش صدا ممکن نشد.");
        showToast("مرورگر نتوانست صدای انگلیسی را پخش کند.");
      }
    });
  }

  async function translateText(text, autoSpeak = true, resumeListening = false) {
    const clean = String(text || "").trim();
    if (!clean) {
      showToast("اول یک جملهٔ فارسی بگو یا بنویس.");
      return;
    }
    if (busy) return;

    busy = true;
    updateStatus("translating");
    sourceText.textContent = clean;
    englishText.textContent = "Translating…";
    replayButton.disabled = true;

    try {
      const response = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "ترجمه انجام نشد.");
      const translated = String(payload.translation || "").trim();
      if (!translated) throw new Error("ترجمهٔ انگلیسی خالی دریافت شد.");

      lastTranslation = translated;
      englishText.textContent = translated;
      translationState.textContent = "ترجمهٔ فارسی به انگلیسی آماده است.";
      replayButton.disabled = false;
      manualText.value = "";
      $("charCount").textContent = "۰ / ۱۵۰۰";
      busy = false;

      if (autoSpeak) {
        await speakEnglish(translated, resumeListening);
      } else {
        updateStatus("idle", "ترجمه آماده است.");
      }
    } catch (error) {
      busy = false;
      updateStatus("error", "ترجمه انجام نشد.");
      englishText.textContent = "Translation is not available right now.";
      translationState.textContent = "اتصال ترجمه با خطا روبه‌رو شد.";
      showToast(error instanceof Error ? error.message : "اتصال به سرویس ترجمه برقرار نشد.");
      if (resumeListening && active) scheduleListening(1800);
    }
  }

  function recognitionFailed(code) {
    if (code === "no-speech" || code === "aborted") return;
    active = false;
    busy = false;
    clearRestartTimer();
    updateStatus("error", "میکروفون یا تشخیص گفتار با خطا روبه‌رو شد.");
    const messages = {
      "not-allowed": "اجازهٔ میکروفون داده نشده. کنار آدرس سایت روی آیکن قفل بزن و Microphone را روی Allow بگذار.",
      "service-not-allowed": "سرویس تشخیص گفتار در این مرورگر اجازهٔ اجرا ندارد. Chrome را امتحان کن.",
      "network": "سرویس تشخیص گفتار به اینترنت وصل نشد. اتصال را بررسی کن و دوباره امتحان کن.",
      "audio-capture": "میکروفون در دسترس نیست. مجوز و اتصال میکروفون را بررسی کن.",
      "language-not-supported": "این مرورگر تشخیص گفتار فارسی را پشتیبانی نمی‌کند. از بخش نوشتن متن استفاده کن.",
    };
    showToast(messages[code] || "تشخیص گفتار انجام نشد. می‌توانی جمله را دستی بنویسی.");
  }

  function startRecognition() {
    if (!active || busy) return;
    if (!SpeechRecognition) {
      active = false;
      updateStatus("error", "تشخیص گفتار فارسی در این مرورگر پشتیبانی نمی‌شود.");
      showToast("Chrome به‌روز را باز کن؛ یا از «نوشتن متن به‌جای صحبت کردن» استفاده کن.");
      manualPanel.hidden = false;
      manualText.focus();
      return;
    }

    try {
      const instance = new SpeechRecognition();
      recognition = instance;
      finalTranscript = "";
      interimTranscript = "";
      instance.lang = "fa-IR";
      instance.continuous = false;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onstart = () => {
        if (active) updateStatus("listening");
      };

      instance.onresult = (event) => {
        let interim = "";
        let final = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript || "";
          if (result.isFinal) final += transcript;
          else interim += transcript;
        }
        if (final.trim()) finalTranscript = (finalTranscript + " " + final).trim();
        interimTranscript = interim;
        if (interim) {
          sourceText.textContent = interim;
          translationState.textContent = "دارم حرفت را می‌شنوم…";
        }
      };

      instance.onerror = (event) => recognitionFailed(event?.error || "unknown");
      instance.onend = () => {
        if (recognition === instance) recognition = null;
        if (!active) return;
        const phrase = finalTranscript.trim();
        finalTranscript = "";
        interimTranscript = "";
        if (phrase) {
          void translateText(phrase, true, true);
        } else if (!busy) {
          updateStatus("listening", "هنوز صدایی نشنیدم؛ دوباره صحبت کن.");
          scheduleListening(750);
        }
      };

      instance.start();
    } catch (error) {
      const text = error instanceof Error ? error.message.toLowerCase() : "";
      if (text.includes("already")) return;
      recognitionFailed("not-allowed");
    }
  }

  async function requestMicrophone() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("این مرورگر اجازهٔ دسترسی به میکروفون را از صفحهٔ وب نمی‌دهد. Chrome را با اتصال امن HTTPS باز کن.");
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    stream.getTracks().forEach((track) => track.stop());
  }

  async function startConversation() {
    if (!SpeechRecognition) {
      updateStatus("error", "این مرورگر تشخیص گفتار فارسی ندارد.");
      showToast("لطفاً Chrome به‌روز را امتحان کن یا از ورود متن استفاده کن.");
      manualPanel.hidden = false;
      return;
    }
    try {
      closeToast();
      updateStatus("translating", "در حال بررسی مجوز میکروفون…");
      await requestMicrophone();
      active = true;
      updateStatus("listening", "حالا به فارسی صحبت کن.");
      startRecognition();
    } catch (error) {
      active = false;
      updateStatus("error", "میکروفون در دسترس نیست.");
      showToast(error?.name === "NotAllowedError" || error?.name === "SecurityError"
        ? "اجازهٔ میکروفون برای این سایت مسدود است. مجوز Microphone را روی Allow بگذار."
        : (error instanceof Error ? error.message : "میکروفون در دسترس نیست."));
    }
  }

  function stopConversation() {
    active = false;
    busy = false;
    clearRestartTimer();
    if (recognition) {
      const current = recognition;
      recognition = null;
      try { current.abort(); } catch { /* already stopped */ }
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    updateStatus("idle");
    micButton.classList.remove("is-active");
  }

  async function handleMicButton() {
    if (!active) {
      await startConversation();
      if (active) micButton.classList.add("is-active");
      return;
    }
    if (currentState === "listening" && recognition) {
      try { recognition.stop(); } catch { /* already stopping */ }
      return;
    }
    if (currentState === "speaking") {
      window.speechSynthesis?.cancel();
      updateStatus("idle", "آمادهٔ شنیدن جملهٔ بعدی");
      scheduleListening(300);
      return;
    }
    if (currentState === "error") {
      scheduleListening(200);
    }
  }

  function togglePopover(which) {
    const isMenu = which === "menu";
    const target = isMenu ? menuPopover : settingsPopover;
    const other = isMenu ? settingsPopover : menuPopover;
    const button = isMenu ? $("menuButton") : $("settingsButton");
    const otherButton = isMenu ? $("settingsButton") : $("menuButton");
    const opening = target.hidden;
    target.hidden = !opening;
    other.hidden = true;
    button.setAttribute("aria-expanded", String(opening));
    otherButton.setAttribute("aria-expanded", "false");
  }

  $("menuButton").addEventListener("click", () => togglePopover("menu"));
  $("settingsButton").addEventListener("click", () => togglePopover("settings"));
  $("focusButton").addEventListener("click", () => {
    const on = focusButton.getAttribute("aria-pressed") !== "true";
    focusButton.setAttribute("aria-pressed", String(on));
    screen.classList.toggle("focus-mode", on);
  });
  micButton.addEventListener("click", handleMicButton);
  stopButton.addEventListener("click", stopConversation);
  $("toastClose").addEventListener("click", closeToast);

  $("manualToggle").addEventListener("click", () => {
    manualPanel.hidden = !manualPanel.hidden;
    if (!manualPanel.hidden) manualText.focus();
  });
  manualText.addEventListener("input", () => {
    $("charCount").textContent = manualText.value.length.toLocaleString("fa-IR") + " / ۱۵۰۰";
  });
  translateButton.addEventListener("click", () => {
    void translateText(manualText.value, true, false);
  });

  replayButton.addEventListener("click", () => {
    if (lastTranslation) void speakEnglish(lastTranslation, false);
  });
  $("testVoiceButton").addEventListener("click", () => {
    settingsPopover.hidden = true;
    $("settingsButton").setAttribute("aria-expanded", "false");
    void speakEnglish("Hello! Your English voice is ready. Speak Persian and I will translate it into English.", false);
  });
  voiceSelect.addEventListener("change", () => { selectedVoiceURI = voiceSelect.value; });

  if (window.speechSynthesis) {
    refreshVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", refreshVoices);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && active) stopConversation();
  });

  window.addEventListener("pagehide", stopConversation);

  if (!SpeechRecognition) {
    updateStatus("error", "این مرورگر تشخیص گفتار فارسی ندارد؛ از ورود متن استفاده کن.");
  } else {
    updateStatus("idle");
  }

  $("testVoiceButton").addEventListener("contextmenu", (event) => event.preventDefault());
})();
