let mode = 'text';
let direction = 'ja-en';
let recognition = null;
let isListening = false;
let autoTimer = null;
let waveInterval = null;
let history = [];
let activeHistoryIdx = -1;
let pendingText = '';

/* ---- DIRECTION ---- */
function setDir(dir) {
  direction = dir;
  document.getElementById('dir-ja-en').className = 'dir-btn' + (dir === 'ja-en' ? ' active' : '');
  document.getElementById('dir-en-ja').className = 'dir-btn' + (dir === 'en-ja' ? ' active' : '');
  if (dir === 'ja-en') {
    document.getElementById('src-badge').textContent = '日本語';
    document.getElementById('src-badge').className = 'badge badge-jp';
    document.getElementById('tgt-badge').textContent = 'English';
    document.getElementById('tgt-badge').className = 'badge badge-en';
    document.getElementById('input-label').textContent = 'Japanese input';
    document.getElementById('voice-label').textContent = 'Voice input (Japanese)';
    document.getElementById('sub-label').textContent = 'English subtitle';
    document.getElementById('main-input').placeholder = '日本語を入力してください... (例: おはようございます)';
  } else {
    document.getElementById('src-badge').textContent = 'English';
    document.getElementById('src-badge').className = 'badge badge-en';
    document.getElementById('tgt-badge').textContent = '日本語';
    document.getElementById('tgt-badge').className = 'badge badge-jp';
    document.getElementById('input-label').textContent = 'English input';
    document.getElementById('voice-label').textContent = 'Voice input (English)';
    document.getElementById('sub-label').textContent = 'Japanese subtitle';
    document.getElementById('main-input').placeholder = 'Type in English... (e.g. Good morning, how are you?)';
  }
  clearAll();
  if (isListening) stopListening();
}

/* ---- MODE ---- */
function switchMode(m) {
  mode = m;
  document.getElementById('tab-text').className = 'tab' + (m === 'text' ? ' active' : '');
  document.getElementById('tab-voice').className = 'tab' + (m === 'voice' ? ' active' : '');
  document.getElementById('text-mode').style.display = m === 'text' ? 'block' : 'none';
  document.getElementById('voice-mode').style.display = m === 'voice' ? 'block' : 'none';
  if (m === 'text' && isListening) stopListening();
}

/* ---- INPUT ---- */
function onInput(el) {
  const val = el.value;
  document.getElementById('char-count').textContent = val.length + ' / 500';
  pendingText = val.trim();
  clearTimeout(autoTimer);
  if (!pendingText) { resetResult(); return; }

  const words = pendingText.split(/\s+/).filter(Boolean).length;
  const jpChars = (pendingText.match(/[\u3000-\u9fff\uF900-\uFAFF\u30A0-\u30FF\u3040-\u309F]/g) || []).length;
  const isShort = words <= 2 || jpChars <= 4;
  const delay = isShort ? 300 : 650;

  autoTimer = setTimeout(() => doTranslate(pendingText), delay);
}

function translateNow() {
  clearTimeout(autoTimer);
  const text = document.getElementById('main-input').value.trim();
  if (!text) return;
  pendingText = text;
  doTranslate(text);
}

/* ---- TRANSLATE ---- */
async function doTranslate(text) {
  if (!text) return;
  showLoading();
  const langPair = direction === 'ja-en' ? 'ja|en' : 'en|ja';
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=' + langPair;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data.responseStatus === 429) throw new Error('Өдрийн хязгаарт хүрлээ (5000 тэмдэгт). Маргааш дахин ашиглана уу.');
    if (data.responseStatus !== 200) throw new Error(data.responseDetails || 'Translation error');
    let tl = data.responseData.translatedText || '';
    if (
      tl.toUpperCase().includes('MYMEMORY WARNING') ||
      tl.toUpperCase().includes('QUERY LENGTH') ||
      tl.toUpperCase().includes('YOU USED FREE') ||
      tl.trim() === ''
    ) throw new Error('Орчуулга амжилтгүй. Дахин оролдоно уу.');
    showResult(text, tl);
    clearError();
  } catch (e) {
    showError(e.message);
    resetResult();
  }
}

/* ---- UI ---- */
function showLoading() {
  const sub = document.getElementById('subtitle-text');
  sub.className = 'sub-text empty';
  sub.innerHTML = '<span class="loading-dots"><span class="dot"></span><span class="dot"></span><span class="dot"></span></span>';
  document.getElementById('sub-copy-btn').style.display = 'none';
}

function showResult(src, tl) {
  const sub = document.getElementById('subtitle-text');
  sub.className = 'sub-text';
  sub.textContent = tl;
  document.getElementById('sub-copy-btn').style.display = 'block';
  addHistory(src, tl);
}

function resetResult() {
  const sub = document.getElementById('subtitle-text');
  sub.className = 'sub-text empty';
  sub.textContent = 'Translation will appear here...';
  document.getElementById('sub-copy-btn').style.display = 'none';
  activeHistoryIdx = -1;
  renderHistory();
}

function clearAll() {
  clearTimeout(autoTimer);
  pendingText = '';
  document.getElementById('main-input').value = '';
  document.getElementById('char-count').textContent = '0 / 500';
  resetResult();
  clearError();
}

function copySubtitle() {
  const t = document.getElementById('subtitle-text').textContent;
  if (t && navigator.clipboard) {
    navigator.clipboard.writeText(t);
    const btn = document.getElementById('sub-copy-btn');
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = 'Copy', 1500);
  }
}

/* ---- VOICE ---- */
function toggleListening() {
  isListening ? stopListening() : startListening();
}

function startListening() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { showError('Speech recognition not supported. Use Chrome or Edge.'); return; }
  recognition = new SR();
  recognition.lang = direction === 'ja-en' ? 'ja-JP' : 'en-US';
  recognition.continuous = true;
  recognition.interimResults = true;

  recognition.onstart = () => {
    isListening = true;
    setMicState('listening');
    startWave();
  };

  recognition.onresult = async (e) => {
    let interim = '', final = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) final += e.results[i][0].transcript;
      else interim += e.results[i][0].transcript;
    }
    document.getElementById('interim-text').textContent = (final || interim) || '—';
    if (final.trim()) {
      setMicState('processing');
      await doTranslate(final.trim());
      if (isListening) setMicState('listening');
    }
  };

  recognition.onerror = (e) => {
    if (e.error === 'not-allowed') showError('Microphone access denied. Allow mic in browser settings.');
    else if (e.error !== 'no-speech') showError('Voice error: ' + e.error);
    stopListening();
  };

  recognition.onend = () => { if (isListening) recognition.start(); };
  recognition.start();
}

function stopListening() {
  isListening = false;
  if (recognition) { recognition.onend = null; recognition.stop(); recognition = null; }
  setMicState('idle');
  stopWave();
  document.getElementById('interim-text').textContent = '—';
}

function setMicState(state) {
  const btn = document.getElementById('mic-btn');
  const status = document.getElementById('voice-status');
  const hint = document.getElementById('voice-hint');
  const lang = direction === 'ja-en' ? 'Japanese' : 'English';
  if (state === 'idle') {
    btn.className = 'mic-btn mic-idle'; btn.textContent = '🎤';
    status.textContent = 'Tap to start listening';
    hint.textContent = 'Chrome or Edge required';
  } else if (state === 'listening') {
    btn.className = 'mic-btn mic-listening'; btn.textContent = '⏹';
    status.textContent = 'Listening...';
    hint.textContent = 'Speak clearly in ' + lang;
  } else {
    btn.className = 'mic-btn mic-processing'; btn.textContent = '⏳';
    status.textContent = 'Translating...';
    hint.textContent = 'Please wait';
  }
}

function startWave() {
  document.getElementById('waveform').style.display = 'flex';
  waveInterval = setInterval(() => {
    ['wb1', 'wb2', 'wb3', 'wb4', 'wb5', 'wb6'].forEach(id => {
      document.getElementById(id).style.height = (6 + Math.random() * 20) + 'px';
    });
  }, 110);
}

function stopWave() {
  clearInterval(waveInterval);
  document.getElementById('waveform').style.display = 'none';
  [8, 16, 22, 10, 18, 8].forEach((h, i) => {
    const el = document.getElementById('wb' + (i + 1));
    if (el) el.style.height = h + 'px';
  });
}

/* ---- HISTORY ---- */
function addHistory(src, tl) {
  const now = new Date();
  const t = now.getHours() + ':' + (now.getMinutes() < 10 ? '0' : '') + now.getMinutes();
  if (history.length > 0 && history[0].src === src && history[0].dir === direction) {
    history[0].tl = tl;
    activeHistoryIdx = 0;
    renderHistory();
    return;
  }
  history.unshift({ src, tl, t, dir: direction });
  if (history.length > 20) history.pop();
  activeHistoryIdx = 0;
  renderHistory();
}

function renderHistory() {
  const scroll = document.getElementById('history-scroll');
  document.getElementById('history-count').textContent = history.length + ' / 20';
  if (!history.length) {
    scroll.innerHTML = '<div class="history-empty">Орчуулга хийгдэхэд энд харагдана</div>';
    return;
  }
  scroll.innerHTML = history.map((h, i) => {
    const isActive = i === activeHistoryIdx;
    const badgeClass = h.dir === 'ja-en' ? 'dir-badge-jaen' : 'dir-badge-enja';
    const badgeText = h.dir === 'ja-en' ? 'JP→EN' : 'EN→JP';
    return `<div class="history-item${isActive ? ' active-item' : ''}" onclick="restoreHistory(${i})">
      <div class="history-meta">
        <span class="history-dir-badge ${badgeClass}">${badgeText}</span>
        <span class="history-time">${h.t}</span>
      </div>
      <div class="history-src">${esc(h.src)}</div>
      <div class="history-tl">${esc(h.tl)}</div>
    </div>`;
  }).join('');
}

function restoreHistory(i) {
  const h = history[i];
  activeHistoryIdx = i;
  if (h.dir !== direction) setDir(h.dir);
  if (mode === 'voice') switchMode('text');
  document.getElementById('main-input').value = h.src;
  document.getElementById('char-count').textContent = h.src.length + ' / 500';
  const sub = document.getElementById('subtitle-text');
  sub.className = 'sub-text';
  sub.textContent = h.tl;
  document.getElementById('sub-copy-btn').style.display = 'block';
  renderHistory();
}

function showError(msg) {
  document.getElementById('error-area').innerHTML = `<div class="error-bar">${esc(msg)}</div>`;
}
function clearError() { document.getElementById('error-area').innerHTML = ''; }
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// Init
renderHistory();
