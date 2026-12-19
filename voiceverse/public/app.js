(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const screen = $("app");
  const micButton = $("micButton");
  const stopButton = $("stopButton");
  const sourceText = $("sourceText");
  const englishText = $("englishText");
  const translationState = $("translationState");
  const replayButton = $("replayButton");
  const toast = $("toast");
  const toastText = $("toastText");
  const settingsPopover = $("settingsPopover");
  const menuPopover = $("menuPopover");
  const manualText = $("manualText");
  const voiceSelect = $("voiceSelect");
  const rateSelect = $("rateSelect");
  const focusButton = $("focusButton");
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  let recognition = null;
  let active = false;
  let busy = false;
  let currentState = "idle";
  let finalTranscript = "";
  let toastTimer = null;
  let lastTranslation = "";
  let selectedVoiceURI = "auto";
  let voiceList = [];

  const labels = {
    idle: ["آماده‌ای؟", "برای شروع، میکروفون را بزن", "برای شروع، روی میکروفون بزن"],
    listening: ["دارم گوش می‌دم…", "حالا فارسی صحبت کن؛ برای ارسال دوباره میکروفون را بزن", "گوش می‌دم…"],
    translating: ["دارم ترجمه می‌کنم…", "جملهٔ فارسی در حال تبدیل به انگلیسی است", "در حال ترجمه…"],
    speaking: ["ترجمهٔ انگلیسی پخش می‌شود", "پس از شنیدن ترجمه، برای جملهٔ بعدی میکروفون را بزن", "دارم انگلیسی می‌خونم…"],
    error: ["مشکلی پیش آمد", "پیام خطا را بررسی کن یا متن را تایپ کن", "خطا"],
  };

  function updateStatus(state, message) {
    currentState = state;
    screen.dataset.state = state;
    const set = labels[state] || labels.idle;
    $("statusText").textContent = message || set[2];
    $("promptTitle").textContent = set[0];
    $("promptHint").textContent = set[1];
    micButton.setAttribute("aria-label", active ? "پایان صحبت و ارسال" : "شروع ضبط صدا");
    micButton.classList.toggle("is-active", active);
    micButton.disabled = state === "translating";
    const loader = micButton.querySelector(".mic-loading");
    const micIcon = micButton.querySelector(".mic-svg");
    loader.hidden = state !== "translating";
    micIcon.hidden = state === "translating";
    if (state === "speaking" || state === "translating") {
      translationState.textContent = state === "speaking"
        ? "در حال خواندن ترجمهٔ انگلیسی…"
        : "در حال آماده‌سازی ترجمه…";
    }
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 7500);
  }

  function closeToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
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
    voiceSelect.replaceChildren();
    const auto = document.createElement("option");
    auto.value = "auto";
    auto.textContent = "انتخاب خودکار صدای انگلیسی";
    voiceSelect.append(auto);
    voiceList.filter((voice) => /^en/i.test(voice.lang)).forEach((voice) => {
      const option = document.createElement("option");
      option.value = voice.voiceURI;
      option.textContent = voice.name + " · " + voice.lang;
      voiceSelect.append(option);
    });
    voiceSelect.value = voiceList.some((voice) => voice.voiceURI === previous) ? previous : "auto";
    selectedVoiceURI = voiceSelect.value;
  }

  function speakEnglish(text) {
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
      utterance.lang = chosenVoice?.lang || "en-US";
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.rate = Number(rateSelect.value) || 1;
      utterance.pitch = 1;
      utterance.volume = 1;

      let finished = false;
      const finish = (ok) => {
        if (finished) return;
        finished = true;
        if (ok) updateStatus("idle", "ترجمه آماده است؛ برای جملهٔ بعدی میکروفون را بزن.");
        resolve(ok);
      };

      utterance.onstart = () => updateStatus("speaking");
      utterance.onend = () => finish(true);
      utterance.onerror = (event) => {
        finish(false);
        updateStatus("error", "صدای انگلیسی پخش نشد.");
        showToast(event?.error === "voice-unavailable"
          ? "صدای انتخاب‌شده در دسترس نیست؛ انتخاب خودکار را امتحان کن."
          : "پخش صدا انجام نشد. صدای رسانه و خروجی صدای گوشی را بررسی کن.");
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

  async function translateText(text, autoSpeak = true) {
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
    translationState.textContent = "در حال ترجمهٔ فارسی به انگلیسی…";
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
        await speakEnglish(translated);
      } else {
        updateStatus("idle", "ترجمه آماده است.");
      }
    } catch (error) {
      busy = false;
      updateStatus("error", "ترجمه انجام نشد.");
      englishText.textContent = "Translation is not available right now.";
      translationState.textContent = "اتصال ترجمه با خطا روبه‌رو شد.";
      showToast(error instanceof Error ? error.message : "اتصال به سرویس ترجمه برقرار نشد.");
    }
  }

  function recognitionFailed(code) {
    if (code === "aborted" && !active) return;
    active = false;
    busy = false;
    recognition = null;
    const messages = {
      "not-allowed": "اجازهٔ میکروفون داده نشده. کنار آدرس سایت روی آیکن تنظیمات بزن و Microphone را روی Allow بگذار.",
      "service-not-allowed": "سرویس تشخیص گفتار در این مرورگر اجازهٔ اجرا ندارد. Chrome را امتحان کن.",
      "network": "سرویس تشخیص گفتار به اینترنت وصل نشد. اتصال را بررسی کن و دوباره امتحان کن.",
      "audio-capture": "میکروفون در دسترس نیست. مجوز و اتصال میکروفون را بررسی کن.",
      "language-not-supported": "این مرورگر تشخیص گفتار فارسی را پشتیبانی نمی‌کند. از کادر نوشتن متن استفاده کن.",
      "no-speech": "صدایی دریافت نشد. میکروفون را بزن و واضح‌تر صحبت کن.",
      "aborted": "ضبط صدا متوقف شد.",
    };
    updateStatus(code === "no-speech" || code === "aborted" ? "idle" : "error");
    if (code !== "aborted") showToast(messages[code] || "تشخیص گفتار انجام نشد. جمله را می‌توانی دستی تایپ کنی.");
  }

  function startRecognition() {
    if (busy || active) return;
    if (!SpeechRecognition) {
      updateStatus("error", "تشخیص گفتار فارسی در این مرورگر پشتیبانی نمی‌شود.");
      showToast("Chrome به‌روز را امتحان کن یا جمله را در کادر نوشتن متن تایپ کن.");
      return;
    }

    try {
      closeToast();
      window.speechSynthesis?.cancel();
      const instance = new SpeechRecognition();
      recognition = instance;
      finalTranscript = "";
      active = true;
      instance.lang = "fa-IR";
      instance.continuous = true;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onstart = () => {
        if (active) updateStatus("listening", "حالا فارسی صحبت کن؛ برای ارسال دوباره میکروفون را بزن.");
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
        sourceText.textContent = [finalTranscript, interim].filter(Boolean).join(" ");
        translationState.textContent = "صدای تو دریافت شد؛ برای ترجمه میکروفون را دوباره بزن.";
      };

      instance.onerror = (event) => {
        if (event?.error === "aborted" && !active) return;
        recognitionFailed(event?.error || "unknown");
      };

      instance.onend = () => {
        if (recognition === instance) recognition = null;
        if (!active) return;
        active = false;
        micButton.classList.remove("is-active");
        const phrase = finalTranscript.trim();
        finalTranscript = "";
        if (phrase) {
          void translateText(phrase, true);
        } else {
          updateStatus("idle", "صدایی دریافت نشد؛ دوباره میکروفون را بزن.");
          showToast("گفتاری تشخیص داده نشد. مجوز میکروفون و اتصال اینترنت را بررسی کن.");
        }
      };

      instance.start();
      updateStatus("listening", "در انتظار اجازهٔ میکروفون و صدای تو…");
    } catch (error) {
      active = false;
      recognition = null;
      updateStatus("error", "میکروفون شروع نشد.");
      const detail = error instanceof Error ? error.message : "";
      showToast(detail.toLowerCase().includes("already")
        ? "میکروفون در حال استفاده است؛ کمی صبر کن و دوباره بزن."
        : "مرورگر نتوانست میکروفون را شروع کند. صفحه را با Chrome و HTTPS باز کن.");
    }
  }

  function finishRecognition() {
    if (!active || !recognition) return;
    updateStatus("translating", "در حال دریافت جملهٔ کامل…");
    try {
      recognition.stop();
    } catch {
      active = false;
      updateStatus("error", "ضبط صدا متوقف نشد.");
      showToast("میکروفون را دوباره بررسی کن.");
    }
  }

  function stopConversation() {
    active = false;
    busy = false;
    finalTranscript = "";
    const current = recognition;
    recognition = null;
    if (current) {
      try { current.abort(); } catch { /* recognition already ended */ }
    }
    window.speechSynthesis?.cancel();
    micButton.classList.remove("is-active");
    updateStatus("idle", "گفت‌وگو متوقف شد.");
  }

  function handleMicButton() {
    if (active) {
      finishRecognition();
      return;
    }
    startRecognition();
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

  manualText.addEventListener("focus", () => screen.classList.add("typing-mode"));
  manualText.addEventListener("blur", () => screen.classList.remove("typing-mode"));

  manualText.addEventListener("input", () => {
    $("charCount").textContent = manualText.value.length.toLocaleString("fa-IR") + " / ۱۵۰۰";
  });
  $("translateButton").addEventListener("click", () => {
    void translateText(manualText.value, true);
  });

  replayButton.addEventListener("click", () => {
    if (lastTranslation) void speakEnglish(lastTranslation);
  });
  $("testVoiceButton").addEventListener("click", () => {
    settingsPopover.hidden = true;
    $("settingsButton").setAttribute("aria-expanded", "false");
    void speakEnglish("Hello! Your English voice is ready. Speak Persian and I will translate it into English.");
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
    updateStatus("error", "این مرورگر تشخیص گفتار فارسی ندارد؛ از کادر نوشتن متن استفاده کن.");
  } else {
    updateStatus("idle");
  }
})();
