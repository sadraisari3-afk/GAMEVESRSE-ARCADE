'use strict';
const $ = (selector) => document.querySelector(selector);
const robot = $('#robot'), cameraOn = $('#camera-on'), cameraOff = $('#camera-off');
const cameraStatus = $('#camera-status'), faceStatus = $('#face-status');
const preview = $('#camera-preview'), video = $('#camera-video');
const chatLog = $('#chat-log'), chatForm = $('#chat-form'), messageInput = $('#user-message');
const sendButton = $('#send-button'), apiKeyInput = $('#api-key');

// Deliberately in-memory only: no localStorage, cookies, database, or chat-history API.
let conversation = [], stream = null, faceLandmarker = null, visionModulePromise = null;
let animationFrame = 0, lastVideoTime = -1, isSending = false;

function setFace(mode, status) {
  robot.dataset.face = mode;
  if (status) faceStatus.textContent = status;
}
function appendMessage(role, text, typing = false) {
  const article = document.createElement('article');
  article.className = `message ${role === 'user' ? 'user-message' : 'assistant-message'}${typing ? ' typing' : ''}`;
  const avatar = document.createElement('div'); avatar.className = 'avatar'; avatar.textContent = role === 'user' ? 'تو' : 'S';
  const bubble = document.createElement('div'); bubble.className = 'bubble';
  const name = document.createElement('strong'); name.textContent = role === 'user' ? 'شما' : 'سادرا';
  const paragraph = document.createElement('p'); paragraph.textContent = text;
  bubble.append(name, paragraph); article.append(avatar, bubble); chatLog.append(article);
  chatLog.scrollTop = chatLog.scrollHeight;
  return { article, paragraph };
}
function clearConversation() {
  conversation = []; chatLog.replaceChildren();
  appendMessage('assistant', 'گفتگوی تازه شروع شد! ✨ چی دوست داری بدونی؟');
}
async function sendMessage(text) {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    $('#settings').open = true;
    appendMessage('assistant', 'برای وصل‌شدن به مدل هوش مصنوعی، اول کلید OpenRouter را در تنظیمات وارد کن. کلید را در همین صفحه نگه می‌دارم و ذخیره نمی‌کنم.');
    apiKeyInput.focus(); return;
  }
  if (isSending) return;
  isSending = true; sendButton.disabled = true; messageInput.disabled = true;
  setFace('talk', 'دارم جواب رو آماده می‌کنم...');
  const typing = appendMessage('assistant', 'دارم فکر می‌کنم...', true);
  conversation.push({ role: 'user', content: text }); conversation = conversation.slice(-12);
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-openrouter-key': apiKey },
      body: JSON.stringify({ messages: conversation })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'پاسخی دریافت نشد.');
    const answer = String(payload.answer || '').trim();
    if (!answer) throw new Error('پاسخ خالی بود؛ دوباره امتحان کن.');
    typing.paragraph.textContent = answer; typing.article.classList.remove('typing');
    conversation.push({ role: 'assistant', content: answer }); conversation = conversation.slice(-12);
    setFace('smile', 'خوشحالم که با هم گفتگو می‌کنیم!');
  } catch (error) {
    typing.paragraph.textContent = error.message || 'خطایی رخ داد.';
    typing.article.classList.remove('typing'); conversation.pop();
    setFace('neutral', 'می‌تونیم دوباره امتحان کنیم.');
  } finally {
    isSending = false; sendButton.disabled = false; messageInput.disabled = false;
    messageInput.focus(); chatLog.scrollTop = chatLog.scrollHeight;
  }
}
chatForm.addEventListener('submit', async (event) => {
  event.preventDefault(); const text = messageInput.value.trim();
  if (!text || isSending) return;
  messageInput.value = ''; messageInput.style.height = 'auto';
  appendMessage('user', text); await sendMessage(text);
});
messageInput.addEventListener('input', () => {
  messageInput.style.height = 'auto'; messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;
});
messageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); chatForm.requestSubmit(); }
});
$('#clear-chat').addEventListener('click', clearConversation);

async function createFaceLandmarker() {
  if (faceLandmarker) return faceLandmarker;
  if (!visionModulePromise) visionModulePromise = import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
  const vision = await visionModulePromise;
  const fileset = await vision.FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
  faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
      delegate: 'CPU'
    },
    runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true
  });
  return faceLandmarker;
}
function getBlendshape(categories, name) {
  const found = categories.find((category) => category.categoryName === name);
  return found ? found.score : 0;
}
function trackFace() {
  if (!stream || video.readyState < 2 || !faceLandmarker) return;
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = faceLandmarker.detectForVideo(video, performance.now());
    const landmarks = result.faceLandmarks && result.faceLandmarks[0];
    if (!landmarks) {
      robot.style.setProperty('--look-x', '0px'); robot.style.setProperty('--look-y', '0px');
      setFace('neutral', 'صورتت رو جلوی دوربین نمی‌بینم.');
    } else {
      // Only landmarks/blendshape scores are read. Video frames never leave this browser.
      const nose = landmarks[1] || landmarks[4] || landmarks[0];
      const lookX = Math.max(-13, Math.min(13, (0.5 - nose.x) * 55));
      const lookY = Math.max(-9, Math.min(9, (nose.y - 0.48) * 40));
      robot.style.setProperty('--look-x', `${lookX.toFixed(1)}px`);
      robot.style.setProperty('--look-y', `${lookY.toFixed(1)}px`);
      const categories = result.faceBlendshapes?.[0]?.categories || [];
      const smile = Math.max(getBlendshape(categories, 'mouthSmileLeft'), getBlendshape(categories, 'mouthSmileRight'));
      const jawOpen = getBlendshape(categories, 'jawOpen');
      if (smile > 0.48) setFace('smile', 'لبخندت رو دیدم! 😊');
      else if (jawOpen > 0.42) setFace('talk', 'داری حرف می‌زنی!');
      else setFace('neutral', 'دارم حرکت صورتت رو دنبال می‌کنم.');
    }
  }
  animationFrame = requestAnimationFrame(trackFace);
}
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraStatus.textContent = 'این مرورگر یا دستگاه از دوربین پشتیبانی نمی‌کند.'; return;
  }
  cameraOn.disabled = true; cameraStatus.textContent = 'در انتظار اجازهٔ دوربین...';
  try {
    // Permission is requested only after the user presses the camera button.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }
    });
    video.srcObject = stream; await video.play(); preview.hidden = false; cameraOff.disabled = false;
    cameraStatus.textContent = 'دوربین روشن است؛ تصویر فقط در همین مرورگر پردازش می‌شود.';
    faceStatus.textContent = 'دارم ابزار ردیابی چهره را آماده می‌کنم...';
    await createFaceLandmarker(); cancelAnimationFrame(animationFrame); lastVideoTime = -1; trackFace();
  } catch (error) {
    stopCamera();
    const denied = error && (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError');
    cameraStatus.textContent = denied ? 'اجازهٔ دوربین داده نشد. از تنظیمات مرورگر می‌توانی اجازه بدهی.' : 'دوربین یا ابزار تشخیص چهره در دسترس نیست؛ دوباره امتحان کن.';
    faceStatus.textContent = 'فعلاً دوربین خاموش است.';
    console.error('Camera/face tracking error:', error?.name || 'unknown');
  } finally { cameraOn.disabled = Boolean(stream); }
}
function stopCamera() {
  cancelAnimationFrame(animationFrame); animationFrame = 0;
  if (stream) for (const track of stream.getTracks()) track.stop();
  stream = null; video.pause(); video.srcObject = null; preview.hidden = true;
  cameraOn.disabled = false; cameraOff.disabled = true;
  cameraStatus.textContent = 'دوربین خاموش است؛ فقط با اجازهٔ تو روشن می‌شود.';
  robot.style.setProperty('--look-x', '0px'); robot.style.setProperty('--look-y', '0px');
  setFace('neutral', 'منتظر دیدن توام!');
}
cameraOn.addEventListener('click', startCamera);
cameraOff.addEventListener('click', stopCamera);
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stopCamera(); });
window.addEventListener('beforeunload', stopCamera);