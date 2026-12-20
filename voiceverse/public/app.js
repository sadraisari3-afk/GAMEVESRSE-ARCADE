(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const screen = $("app");
  const orbButton = $("orbButton");
  const micButton = $("micButton");
  const stopButton = $("stopButton");
  const manualPanel = $("manualPanel");
  const manualHeading = $("manualHeading");
  const manualText = $("manualText");
  const sourceText = $("sourceText");
  const englishText = $("englishText");
  const translationState = $("translationState");
  const replayButton = $("replayButton");
  const copyButton = $("copyButton");
  const toast = $("toast");
  const toastText = $("toastText");
  const settingsPopover = $("settingsPopover");
  const menuPopover = $("menuPopover");
  const voiceSelect = $("voiceSelect");
  const rateSelect = $("rateSelect");
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  let recognition = null;
  let active = false;
  let busy = false;
  let currentState = "idle";
  let finalTranscript = "";
  let interimTranscript = "";
  let recognitionFinalizeTimer = null;
  let recognitionStartTimer = null;
  let toastTimer = null;
  let requestController = null;
  let lastTranslation = "";
  let selectedVoiceURI = "auto";
  let voiceList = [];

  const stateText = {
    idle: "آماده",
    listening: "در حال گوش دادن…",
    translating: "در حال ترجمه…",
    speaking: "در حال پخش انگلیسی…",
    error: "نیاز به بررسی دارد"
  };

  function updateStatus(state, message) {
    currentState = state;
    screen.dataset.state = state;
    $("statusText").textContent = message || stateText[state] || stateText.idle;
    const loader = micButton.querySelector(".mic-loading");
    const micIcon = micButton.querySelector(".mic-svg");
    loader.hidden = state !== "translating";
    micIcon.hidden = state === "translating";
    micButton.disabled = busy;
    micButton.classList.toggle("is-active", active);
    micButton.setAttribute("aria-label", active ? "پایان صحبت و ارسال" : "شروع صحبت");
    stopButton.hidden = !active && !busy && state !== "speaking";
    stopButton.disabled = stopButton.hidden;
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    toastText.textContent = message;
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 8000);
  }

  function closeToast() {
    clearTimeout(toastTimer);
    toast.hidden = true;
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

  function getEnglishVoice() {
    const voices = voiceList.length ? voiceList : window.speechSynthesis?.getVoices?.() || [];
    if (selectedVoiceURI !== "auto") {
      const selected = voices.find((voice) => voice.voiceURI === selectedVoiceURI);
      if (selected) return selected;
    }
    return voices.find((voice) => /^en-US$/i.test(voice.lang))
      || voices.find((voice) => /^en(-|_)/i.test(voice.lang))
      || voices.find((voice) => /^en/i.test(voice.lang))
      || null;
  }

  function speakEnglish(text) {
    return new Promise((resolve) => {
      if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
        updateStatus("idle", "ترجمه آماده است؛ پخش صدا در این مرورگر پشتیبانی نمی‌شود.");
        showToast("مرورگر امکان خواندن خودکار متن را ندارد. ترجمه را می‌توانی بخوانی.");
        resolve(false);
        return;
      }

      const synth = window.speechSynthesis;
      synth.cancel();
      synth.resume();
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = getEnglishVoice();
      utterance.lang = voice?.lang || "en-US";
      if (voice) utterance.voice = voice;
      utterance.rate = Number(rateSelect.value) || 1;
      utterance.pitch = 1;
      utterance.volume = 1;

      let started = false;
      let finished = false;
      let startTimer = null;
      let finishTimer = null;

      const done = (ok, message) => {
        if (finished) return;
        finished = true;
        clearTimeout(startTimer);
        clearTimeout(finishTimer);
        if (message) showToast(message);
        updateStatus("idle", ok ? "ترجمه آماده شد و خوانده شد." : "ترجمه آماده است؛ برای شنیدن دوباره روی پخش بزن.");
        resolve(ok);
      };

      utterance.onstart = () => {
        started = true;
        clearTimeout(startTimer);
        updateStatus("speaking");
        const estimated = Math.max(9000, Math.min(60000, text.length * 180));
        finishTimer = setTimeout(() => {
          synth.cancel();
          done(false, "پخش صدا متوقف شد. دکمهٔ پخش را دوباره امتحان کن.");
        }, estimated);
      };
      utterance.onend = () => done(true);
      utterance.onerror = (event) => {
        done(false, event?.error === "voice-unavailable"
          ? "صدای انگلیسی روی دستگاه در دسترس نیست."
          : "پخش صدای انگلیسی انجام نشد. تنظیم صدای گوشی را بررسی کن.");
      };

      startTimer = setTimeout(() => {
        if (!started) {
          synth.cancel();
          done(false, "صدای انگلیسی شروع نشد؛ ترجمه روی صفحه آماده است. روی «پخش» بزن.");
        }
      }, 7000);

      try {
        synth.speak(utterance);
        synth.resume();
        updateStatus("speaking", "درخواست پخش صدای انگلیسی ارسال شد…");
      } catch {
        done(false, "مرورگر نتوانست صدای انگلیسی را پخش کند.");
      }
    });
  }

  async function translateText(rawText, autoSpeak = true) {
    const clean = String(rawText || "").trim();
    if (!clean) {
      showToast("اول یک جملهٔ فارسی بنویس یا صحبت کن.");
      return;
    }
    if (busy) return;

    busy = true;
    const translateButton = $("translateButton");
    const previousButtonText = translateButton.textContent;
    translateButton.disabled = true;
    translateButton.textContent = "در حال ترجمه…";
    closeToast();
    updateStatus("translating", "متن دریافت شد؛ در حال ترجمه به انگلیسی…");
    sourceText.textContent = clean;
    englishText.textContent = "Translating…";
    translationState.textContent = "در حال ترجمه…";
    replayButton.disabled = true;
    copyButton.disabled = true;
    lastTranslation = "";

    const controller = new AbortController();
    requestController = controller;
    const timeoutId = setTimeout(() => controller.abort(), 65000);

    let translated = "";
    try {
      // Wake a sleeping Render instance before sending the translation request.
      updateStatus("translating", "در حال اتصال به سرور ترجمه…");
      const healthResponse = await fetch(new URL("/healthz", window.location.origin).toString(), {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: controller.signal,
        cache: "no-store",
        credentials: "same-origin"
      });
      if (!healthResponse.ok) throw new Error("سرور ترجمه در دسترس نیست؛ دوباره امتحان کن.");

      const translateUrl = new URL("/api/translate", window.location.origin);
      translateUrl.searchParams.set("text", clean);
      const response = await fetch(translateUrl.toString(), {
        method: "GET",
        headers: { "Accept": "application/json" },
        signal: controller.signal,
        cache: "no-store",
        credentials: "same-origin"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const providerFailures = Array.isArray(payload.failures)
          ? payload.failures.map((item) => item.provider + ": " + item.code).join(" · ")
          : "";
        throw new Error([payload.error || "سرویس ترجمه پاسخ درست نداد.", providerFailures].filter(Boolean).join(" | "));
      }
      translated = String(payload.translation || "").trim();
      if (!translated) throw new Error("ترجمهٔ انگلیسی خالی دریافت شد.");
      const providerLabels = {
        "google-cloud": "Google Translate",
        "google-translate": "Google Translate",
        "google-translate-web": "Google Translate",
        "mymemory": "سرویس جایگزین"
      };
      const providerLabel = providerLabels[payload.provider] || "مترجم";

      lastTranslation = translated;
      englishText.textContent = translated;
      translationState.textContent = "ترجمه آماده است · " + providerLabel;
      replayButton.disabled = false;
      copyButton.disabled = false;
      screen.dataset.hasTranslation = "true";

      if (manualText.value.trim() === clean) {
        manualText.value = "";
        $("charCount").textContent = "۰ / ۱۵۰۰";
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : "اتصال به سرویس ترجمه برقرار نشد.";
      if (error?.name === "AbortError") {
        englishText.textContent = "ارتباط با سرور در زمان مجاز برقرار نشد. اتصال اینترنت را بررسی و دوباره تلاش کن.";
        translationState.textContent = "Network timeout";
        showToast("سرور در ۶۵ ثانیه پاسخ نداد؛ ممکن است سرویس در حال بیدارشدن یا اتصال اینترنت ناپایدار باشد.");
      } else {
        englishText.textContent = detail;
        translationState.textContent = "خطای ترجمه";
        showToast(detail);
      }
      updateStatus("error", "ترجمه ناموفق بود؛ برنامه قفل نشده و دوباره قابل استفاده است.");
      return;
    } finally {
      clearTimeout(timeoutId);
      requestController = null;
      busy = false;
      translateButton.disabled = false;
      translateButton.textContent = previousButtonText;
      micButton.disabled = false;
      if (currentState === "translating") updateStatus("idle", "ترجمه آماده است.");
    }

    if (translated && autoSpeak) await speakEnglish(translated);
    else if (translated) updateStatus("idle", "ترجمه آماده است.");
  }

  function clearRecognitionTimer() {
    if (recognitionFinalizeTimer) {
      clearTimeout(recognitionFinalizeTimer);
      recognitionFinalizeTimer = null;
    }
    if (recognitionStartTimer) {
      clearTimeout(recognitionStartTimer);
      recognitionStartTimer = null;
    }
  }

  function finalizeRecognition(instance) {
    if (!instance || instance._voiceverseFinalized) return;
    instance._voiceverseFinalized = true;
    clearRecognitionTimer();
    if (recognition === instance) recognition = null;
    active = false;

    const phrase = (finalTranscript || interimTranscript).trim();
    finalTranscript = "";
    interimTranscript = "";

    updateStatus("idle", phrase ? "گفتار دریافت شد؛ در حال ارسال متن برای ترجمه…" : "گفتاری دریافت نشد.");
    if (phrase) {
      sourceText.textContent = phrase;
      void translateText(phrase, true);
    } else {
      const noInputMessage = instance._voiceverseSawSound
        ? "میکروفون صدا را گرفت، اما سرویس تشخیص گفتار فارسی متن نساخت. اتصال اینترنت و سرویس گفتار Google در گوشی را بررسی کن."
        : "هیچ صدایی از میکروفون دریافت نشد. مجوز Microphone سایت و میکروفون انتخاب‌شدهٔ گوشی را بررسی کن.";
      showToast(noInputMessage);
      updateStatus("error", "گفتاری برای ترجمه دریافت نشد.");
    }
  }

  function recognitionFailed(code, instance) {
    clearRecognitionTimer();
    if (instance) instance._voiceverseFinalized = true;
    active = false;
    if (!instance || recognition === instance) recognition = null;
    const messages = {
      "not-allowed": "اجازهٔ میکروفون داده نشده. کنار آدرس سایت روی تنظیمات سایت بزن و Microphone را روی Allow بگذار.",
      "service-not-allowed": "مرورگر اجازهٔ استفاده از سرویس تشخیص گفتار را ندارد. صفحه را در Chrome باز کن و مجوز میکروفون را بررسی کن.",
      "network": "اتصال سرویس تشخیص گفتار مرورگر برقرار نشد؛ این خطا از مترجم نیست. اینترنت و سرویس Speech Services گوشی را بررسی کن.",
      "audio-capture": "مرورگر نتوانست به میکروفون گوشی دسترسی بگیرد. مجوز میکروفون و برنامه‌های در حال استفاده از آن را بررسی کن.",
      "language-not-supported": "تشخیص گفتار فارسی در این مرورگر پشتیبانی نمی‌شود؛ حالت نوشتن را استفاده کن.",
      "no-speech": instance?._voiceverseSawSound
        ? "میکروفون صدا را گرفت، اما گفتاری تشخیص داده نشد. واضح و نزدیک‌تر صحبت کن."
        : "هیچ صدایی از میکروفون دریافت نشد. مجوز سایت و ورودی صدای گوشی را بررسی کن.",
      "aborted": "ضبط صدا متوقف شد."
    };
    const message = messages[code] || "تشخیص گفتار انجام نشد؛ کد خطا: " + code;
    updateStatus(code === "aborted" ? "idle" : "error", message);
    if (code !== "aborted") showToast(message);
  }

  function startRecognition() {
    if (busy || active) return;
    if (!SpeechRecognition) {
      updateStatus("error", "این مرورگر تشخیص گفتار فارسی را پشتیبانی نمی‌کند.");
      showToast("برای صحبت، صفحه را در Chrome به‌روز باز کن؛ حالت نوشتن هم در دسترس است.");
      openTextMode(false);
      return;
    }

    try {
      closeToast();
      window.speechSynthesis?.cancel();
      const instance = new SpeechRecognition();
      recognition = instance;
      finalTranscript = "";
      interimTranscript = "";
      active = true;
      instance.lang = "fa-IR";
      instance.continuous = false;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onstart = () => {
        if (recognition !== instance || !active || instance._voiceverseFinalized) return;
        instance._voiceverseStarted = true;
        if (recognitionStartTimer) {
          clearTimeout(recognitionStartTimer);
          recognitionStartTimer = null;
        }
        updateStatus("listening", "میکروفون فعال شد؛ حالا فارسی صحبت کن.");
      };

      instance.onaudiostart = () => {
        instance._voiceverseAudioStarted = true;
        if (recognition === instance && active) {
          updateStatus("listening", "ورودی میکروفون باز شد؛ صحبت کن…");
        }
      };

      instance.onsoundstart = () => {
        instance._voiceverseSawSound = true;
        if (recognition === instance && active) {
          updateStatus("listening", "صدا از میکروفون دریافت شد؛ ادامه بده…");
        }
      };

      instance.onspeechstart = () => {
        instance._voiceverseSawSound = true;
        if (recognition === instance && active) {
          updateStatus("listening", "گفتار تشخیص داده شد؛ در حال دریافت جمله…");
        }
      };

      instance.onresult = (event) => {
        const finals = [];
        const interims = [];
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript || "";
          if (result.isFinal) finals.push(transcript);
          else interims.push(transcript);
        }
        finalTranscript = finals.join(" ").trim();
        interimTranscript = interims.join(" ").trim();
        const preview = [finalTranscript, interimTranscript].filter(Boolean).join(" ").trim();
        if (preview) {
          instance._voiceverseSawSound = true;
          sourceText.textContent = preview;
          translationState.textContent = "صدای تو دریافت شد…";
          updateStatus("listening", "متن گفتارت دریافت شد؛ ادامه بده یا مکث کن تا ترجمه شود.");
        }
      };

      instance.onerror = (event) => {
        if (instance._voiceverseFinalized) return;
        recognitionFailed(event?.error || "unknown", instance);
      };

      instance.onend = () => {
        finalizeRecognition(instance);
      };

      instance.start();
      updateStatus("listening", "در حال روشن‌کردن میکروفون…");
      recognitionStartTimer = setTimeout(() => {
        if (recognition === instance && active && !instance._voiceverseStarted) {
          try { instance.abort(); } catch {}
          recognitionFailed("start-timeout", instance);
          showToast("مرورگر در شروع میکروفون گیر کرد. صفحه را در Chrome باز کن و مجوز Microphone را برای این سایت دوباره فعال کن.");
        }
      }, 9000);
      recognitionFinalizeTimer = setTimeout(() => {
        if (recognition === instance && active) {
          try { instance.stop(); } catch { finalizeRecognition(instance); }
          setTimeout(() => finalizeRecognition(instance), 1600);
        }
      }, 30000);
    } catch (error) {
      clearRecognitionTimer();
      active = false;
      recognition = null;
      updateStatus("error", "میکروفون شروع نشد.");
      const message = error instanceof Error ? error.message : "";
      const lower = message.toLowerCase();
      showToast(lower.includes("already")
        ? "میکروفون مشغول است؛ چند لحظه صبر کن و دوباره بزن."
        : lower.includes("not-allowed") || lower.includes("permission")
          ? "مجوز میکروفون مسدود است. تنظیمات سایت را باز کن و Microphone را روی Allow بگذار."
          : "شروع میکروفون ناموفق بود (" + (message || "خطای مرورگر") + "). مجوز میکروفون و HTTPS را بررسی کن.");
    }
  }

  function finishRecognition() {
    const instance = recognition;
    if (!active || !instance) return;
    updateStatus("translating", "در حال پایان ضبط و دریافت جمله…");
    try {
      instance.stop();
      clearRecognitionTimer();
      recognitionFinalizeTimer = setTimeout(() => finalizeRecognition(instance), 1800);
    } catch {
      finalizeRecognition(instance);
    }
  }

  function stopEverything() {
    active = false;
    clearRecognitionTimer();
    if (recognition) {
      const old = recognition;
      recognition = null;
      old._voiceverseFinalized = true;
      try { old.abort(); } catch {}
    }
    if (requestController) {
      requestController.abort();
      requestController = null;
    }
    busy = false;
    window.speechSynthesis?.cancel();
    updateStatus("idle", "متوقف شد.");
  }

  function openTextMode(shouldFocus = true) {
    screen.dataset.mode = "text";
    orbButton.setAttribute("aria-hidden", "true");
    orbButton.tabIndex = -1;
    manualHeading.hidden = false;
    manualPanel.hidden = false;
    updateStatus(currentState, "حالت نوشتن فارسی");
    if (shouldFocus) setTimeout(() => manualText.focus(), 120);
  }

  function openOrbMode() {
    screen.dataset.mode = "orb";
    orbButton.removeAttribute("aria-hidden");
    orbButton.tabIndex = 0;
    manualHeading.hidden = true;
    manualPanel.hidden = true;
    manualText.blur();
    updateStatus(currentState, "برای نوشتن روی گوی بزن؛ برای صحبت میکروفون را بزن");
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

  orbButton.addEventListener("click", () => openTextMode(true));
  orbButton.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openTextMode(true);
    }
  });
  $("backToOrbButton").addEventListener("click", openOrbMode);
  $("menuButton").addEventListener("click", () => togglePopover("menu"));
  $("settingsButton").addEventListener("click", () => togglePopover("settings"));
  const svgNS = "http://www.w3.org/2000/svg";
  function createCrystalSvg() {
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    for (let armIndex = 0; armIndex < 6; armIndex += 1) {
      const arm = document.createElementNS(svgNS, "path");
      arm.setAttribute("d", "M50 50V7 M50 17L37 30 M50 17L63 30 M50 30L43 37 M50 30L57 37");
      arm.setAttribute("transform", "rotate(" + (armIndex * 60) + " 50 50)");
      arm.setAttribute("fill", "none");
      arm.setAttribute("stroke", "currentColor");
      arm.setAttribute("stroke-width", "4.2");
      arm.setAttribute("stroke-linecap", "round");
      arm.setAttribute("stroke-linejoin", "round");
      svg.append(arm);
    }
    const core = document.createElementNS(svgNS, "circle");
    core.setAttribute("cx", "50");
    core.setAttribute("cy", "50");
    core.setAttribute("r", "5.2");
    core.setAttribute("fill", "currentColor");
    svg.append(core);
    return svg;
  }

  const snowLayer = $("snowLayer");
  const stormFlakes = $("stormFlakes");
  const stormFlakeCount = 90;
  for (let index = 0; index < stormFlakeCount; index += 1) {
    const flake = document.createElement("span");
    const isBack = index < 34;
    const isFront = index >= 72;
    flake.className = "storm-flake " + (isBack ? "storm-flake-back" : (isFront ? "storm-flake-front" : "storm-flake-mid"));
    flake.style.setProperty("--storm-left", ((index * 29 + 7) % 100) + "%");
    flake.style.setProperty("--storm-delay", (-((index * 11) % 105) / 10) + "s");
    flake.style.setProperty("--storm-duration", (isBack ? 7.5 : (isFront ? 4.2 : 5.3)) + ((index * 17) % 38) / 10 + "s");
    const size = isBack ? (1.5 + ((index * 7) % 20) / 10) : (isFront ? (13 + ((index * 7) % 115) / 10) : (7 + ((index * 7) % 75) / 10));
    flake.style.setProperty("--storm-size", size.toFixed(1) + "px");
    flake.style.setProperty("--storm-drift", (((index * 31) % (isFront ? 300 : 210)) - (isFront ? 150 : 105)) + "px");
    flake.style.setProperty("--storm-spin", (160 + ((index * 23) % 520)) + "deg");
    flake.style.setProperty("--storm-opacity", isBack ? ".42" : (isFront ? ".94" : ".78"));
    if (!isBack) flake.append(createCrystalSvg());
    stormFlakes.append(flake);
  }

  // Wind-driven streaks add speed and direction without hiding the interface.
  for (let index = 0; index < 14; index += 1) {
    const gust = document.createElement("span");
    gust.className = "storm-gust";
    gust.style.setProperty("--gust-left", ((index * 43 + 19) % 100) + "%");
    gust.style.setProperty("--gust-top", ((index * 31 + 9) % 100) + "%");
    gust.style.setProperty("--gust-width", (24 + ((index * 19) % 66)) + "px");
    gust.style.setProperty("--gust-delay", (-((index * 13) % 80) / 10) + "s");
    gust.style.setProperty("--gust-duration", (2.8 + ((index * 7) % 22) / 10) + "s");
    stormFlakes.append(gust);
  }

  // Smaller, softly focused crystals continue to drift through the glass orb.
  const snowflakeCount = 24;
  for (let index = 0; index < snowflakeCount; index += 1) {
    const flake = document.createElement("span");
    flake.className = "snowflake";
    flake.style.setProperty("--snow-left", ((index * 37 + 11) % 100) + "%");
    flake.style.setProperty("--snow-delay", (-((index * 7) % 90) / 10) + "s");
    flake.style.setProperty("--snow-duration", (5.8 + ((index * 13) % 42) / 10) + "s");
    flake.style.setProperty("--snow-size", (4 + ((index * 5) % 7)) + "px");
    flake.style.setProperty("--snow-drift", (((index * 17) % 65) - 32) + "px");
    flake.append(createCrystalSvg());
    snowLayer.append(flake);
  }

  $("focusButton").addEventListener("click", () => {
    const button = $("focusButton");
    const enabled = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(enabled));
    screen.classList.toggle("snow-mode", enabled);
    button.setAttribute("aria-label", enabled ? "خاموش کردن بارش برف" : "فعال‌سازی بارش برف");
    button.title = enabled ? "خاموش کردن بارش برف" : "فعال‌سازی بارش برف";
  });
  micButton.addEventListener("click", () => {
    if (active) finishRecognition();
    else startRecognition();
  });
  stopButton.addEventListener("click", stopEverything);
  $("toastClose").addEventListener("click", closeToast);

  manualText.addEventListener("input", () => {
    $("charCount").textContent = manualText.value.length.toLocaleString("fa-IR") + " / ۱۵۰۰";
  });
  $("translateButton").addEventListener("click", () => {
    void translateText(manualText.value, true);
  });
  replayButton.addEventListener("click", () => {
    if (lastTranslation) void speakEnglish(lastTranslation);
  });
  copyButton.addEventListener("click", async () => {
    const text = String(lastTranslation || "").trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const temporary = document.createElement("textarea");
        temporary.value = text;
        temporary.setAttribute("readonly", "");
        temporary.style.position = "fixed";
        temporary.style.opacity = "0";
        temporary.style.pointerEvents = "none";
        document.body.append(temporary);
        temporary.select();
        const copied = document.execCommand("copy");
        temporary.remove();
        if (!copied) throw new Error("Clipboard unavailable");
      }
      showToast("ترجمهٔ انگلیسی کپی شد.");
    } catch {
      showToast("کپی خودکار در این مرورگر انجام نشد؛ متن ترجمه را انتخاب و کپی کن.");
    }
  });
  $("testVoiceButton").addEventListener("click", () => {
    settingsPopover.hidden = true;
    $("settingsButton").setAttribute("aria-expanded", "false");
    void speakEnglish("Hello. Your English voice is ready.");
  });
  voiceSelect.addEventListener("change", () => { selectedVoiceURI = voiceSelect.value; });

  if (window.speechSynthesis) {
    refreshVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", refreshVoices);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && active) stopEverything();
  });
  window.addEventListener("pagehide", stopEverything);

  if (!SpeechRecognition) {
    updateStatus("idle", "تشخیص صدای این مرورگر فعال نیست؛ برای نوشتن روی گوی بزن.");
  } else {
    updateStatus("idle", "برای نوشتن روی گوی بزن؛ برای صحبت میکروفون را بزن");
  }
})();