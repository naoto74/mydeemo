import { APP_VERSION, DEFAULT_DISPLAY_TUNING, DEFAULT_SETTINGS, PRIVATE_DATA_REPO, STORAGE_KEYS, TUNING } from './config.js';
import { deleteGitHubPAT, getGitHubPAT, normalizeGitHubPAT, setGitHubPAT } from './data-access.js';
import { resolveDataRepository, dataRepositoryLabel } from './sharing/repository.js';
import { DEFAULT_BOOK_ID, getBookEntries, getSongsForBook, validateBookCatalog } from './books.js';
import { loadChartData } from './chart/chart-loader.js';
import { compareExpected, validateImportedChart } from './chart/chart-validator.js';
import { GameEngine } from './game/game-engine.js';
import { getIntroChartTime } from './game/audio-clock.js';
import { InputController } from './game/input.js';
import { shouldDrawFrame } from './game/frame-policy.js';
import { evaluateBestRecord, getAchievementBadge, getResultStatusLabel } from './game/records.js';
import { formatTime, safeReadJSON, safeWriteJSON } from './utils.js';

const $ = (id) => document.getElementById(id);
const difficultyOrder = ['easy', 'normal', 'hard'];
const difficultyLabel = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
let dataRepository = PRIVATE_DATA_REPO;
let dataRepositoryError = null;
try { dataRepository = resolveDataRepository(location.href); } catch (error) { dataRepositoryError = error; }
const currentSettings = safeReadJSON(STORAGE_KEYS.settings, null);
const legacySettings = currentSettings ? null : safeReadJSON('mydeemo:settings:v1', {});
const settings = { ...DEFAULT_SETTINGS, ...(currentSettings ?? legacySettings ?? {}) };
// Migrate v0.5 defaults once while preserving values that differ from those defaults.
if (!currentSettings && legacySettings && Object.keys(legacySettings).length) {
  if (legacySettings.fpsCap === 60 || legacySettings.fpsCap === '60') settings.fpsCap = 'device';
  if (Number(legacySettings.noteSpeedMultiplier) === 2) settings.noteSpeedMultiplier = 1;
  safeWriteJSON(STORAGE_KEYS.settings, settings);
}
if (!TUNING.fpsOptions.includes(settings.fpsCap) && !TUNING.fpsOptions.includes(Number(settings.fpsCap))) settings.fpsCap = TUNING.fpsDefault;
settings.noteSpeedMultiplier = Math.max(TUNING.noteSpeedMin, Math.min(TUNING.noteSpeedMax, Number(settings.noteSpeedMultiplier) || DEFAULT_SETTINGS.noteSpeedMultiplier));
const displayTuning = { ...DEFAULT_DISPLAY_TUNING };
const progress = safeReadJSON(STORAGE_KEYS.progress, {});
const lastSelection = safeReadJSON(STORAGE_KEYS.lastSelection, { songId: 'utopiosphere', difficulty: 'easy' });
const audio = $('gameAudio');
const canvas = $('gameCanvas');
let manifest;
let selectedSongIndex = 0;
let selectedDifficulty = 'easy';
let selectedBookId = DEFAULT_BOOK_ID;
let visibleSongs = [];
let engine;
let inputController;
let currentChart;
let currentSong;
let introStartedAt = 0;
let appState = 'select';
let lastDrawAt = 0;
let loadSequence = 0;
let resultTransitionTimer = null;
let resultTransitionToken = 0;
let lastHudCombo = 0;
let lastHudJudgement = ''; 

function saveSelection() {
  const value = { songId: currentSong?.id ?? visibleSongs[selectedSongIndex]?.id, difficulty: selectedDifficulty, bookId: selectedBookId };
  safeWriteJSON(STORAGE_KEYS.lastSelection, value);
}

function renderBookList() {
  const list = $('bookList');
  const entries = getBookEntries(manifest);
  list.replaceChildren(...entries.map((book, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'book-entry';
    button.dataset.bookId = book.id;
    button.setAttribute('aria-pressed', String(book.id === selectedBookId));
    const number = document.createElement('span');
    number.className = 'book-entry-number';
    number.textContent = String(index + 1).padStart(2, '0');
    const text = document.createElement('span');
    text.className = 'book-entry-text';
    const title = document.createElement('span');
    title.className = 'book-entry-title';
    title.textContent = book.title;
    const subtitle = document.createElement('span');
    subtitle.className = 'book-entry-subtitle';
    subtitle.textContent = book.subtitle ?? `${book.count} TITLES`;
    text.append(title, subtitle);
    const count = document.createElement('span');
    count.className = 'book-entry-count';
    count.textContent = String(book.count);
    button.append(number, text, count);
    return button;
  }));
  updateBookUI();
}

function updateBookUI() {
  const active = getBookEntries(manifest).find(book => book.id === selectedBookId) ?? getBookEntries(manifest)[0];
  $('activeBookLabel').textContent = active.title.toUpperCase();
  $('bookSongCount').textContent = `${visibleSongs.length} TITLES`;
  $('bookList').querySelectorAll('[data-book-id]').forEach(button => {
    const isActive = button.dataset.bookId === selectedBookId;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  });
}

function setBookDrawerOpen(open) {
  $('selectMain').classList.toggle('book-open', open);
  $('bookDrawer').setAttribute('aria-hidden', String(!open));
  $('bookDrawer').inert = !open;
  $('bookToggle').setAttribute('aria-expanded', String(open));
  $('bookToggle').textContent = open ? 'CLOSE' : 'BOOK';
}

function chooseBook(bookId) {
  const entries = getBookEntries(manifest);
  if (!entries.some(book => book.id === bookId) || selectedBookId === bookId) {
    setBookDrawerOpen(false);
    return;
  }
  const previousSongId = currentSong?.id;
  selectedBookId = bookId;
  visibleSongs = getSongsForBook(manifest, selectedBookId);
  const preservedIndex = visibleSongs.findIndex(song => song.id === previousSongId);
  selectedSongIndex = preservedIndex >= 0 ? preservedIndex : 0;
  currentChart = null;
  setBookDrawerOpen(false);
  updateSelectionUI();
  loadSelectedChart();
}
function saveSettings() { safeWriteJSON(STORAGE_KEYS.settings, settings); }
function recordKey() { return `${currentSong.id}:${selectedDifficulty}`; }
function getBestRecord() { return progress[recordKey()] ?? null; }

function showAppMessage(message) {
  $('appMessageText').textContent = message;
  $('appMessage').classList.remove('hidden');
}

function hideAppMessage() {
  $('appMessage').classList.add('hidden');
}

function setStatus(message, isError = false) {
  const node = $('loadStatus');
  node.textContent = message;
  node.style.color = isError ? '#df8b8b' : '';
}

function showScreen(screen) {
  $('selectScreen').classList.toggle('hidden', screen !== 'select');
  $('playScreen').classList.toggle('hidden', screen !== 'play');
  appState = screen;
}

function updateSelectionUI() {
  visibleSongs = getSongsForBook(manifest, selectedBookId);
  if (!visibleSongs.length) {
    currentSong = null;
    $('songTitle').textContent = '曲がありません';
    $('songArtist').textContent = '';
    $('noteCount').textContent = '—';
    $('startButton').disabled = true;
    return;
  }
  selectedSongIndex = Math.max(0, Math.min(visibleSongs.length - 1, selectedSongIndex));
  currentSong = visibleSongs[selectedSongIndex];
  $('songTitle').textContent = currentSong.title;
  $('songArtist').textContent = currentSong.artist ?? '';
  $('activeBookLabel').textContent = (getBookEntries(manifest).find(book => book.id === selectedBookId)?.title ?? 'Deemo').toUpperCase();
  $('noteCount').textContent = currentSong.charts[selectedDifficulty].expected.total;
  const best = getBestRecord();
  $('bestRecord').textContent = best ? `${(best.bestAccuracy ?? best.accuracy).toFixed(2)}%` : '--';
  $('globalOffsetPreview').textContent = `${settings.globalOffsetSec >= 0 ? '+' : ''}${settings.globalOffsetSec.toFixed(3)}s`;
  document.querySelectorAll('#difficultyButtons button').forEach(button => {
    button.classList.toggle('active', button.dataset.diff === selectedDifficulty);
  });
  $('startButton').disabled = !currentChart;
  updateBookUI();
  saveSelection();
}

async function loadSelectedChart() {
  const seq = ++loadSequence;
  currentSong = visibleSongs[selectedSongIndex];
  if (!currentSong) return;
  const chartMeta = currentSong.charts[selectedDifficulty];
  currentChart = null;
  $('startButton').disabled = true;
  setStatus('譜面を読み込んでいます…');
  try {
    const response = await fetch(chartMeta.path, { cache: 'no-store' });
    if (!response.ok) throw new Error(`譜面を読み込めません (${response.status})`);
    const source = await response.json();
    const chart = loadChartData(source, {
      songId: currentSong.id,
      songTitle: currentSong.title,
      difficulty: selectedDifficulty,
      songOffsetSec: currentSong.songOffsetSec ?? 0,
      audioPath: currentSong.audio
    });
    const validation = validateImportedChart(chart);
    const expected = compareExpected(chart, chartMeta.expected);
    if (seq !== loadSequence) return;
    if (validation.errors.length) throw new Error(validation.errors.join(' / '));
    currentChart = chart;
    if (!engine) {
      engine = new GameEngine(canvas, audio, { ...settings, ...displayTuning });
      inputController = new InputController(canvas, engine);
      engine.onStats = updateHUD;
    }
    engine.loadChart(currentChart, currentSong.songOffsetSec ?? 0);
    engine.setSettings({ ...settings, ...displayTuning });
    audio.src = currentSong.audio;
    audio.volume = settings.bgmVolume;
    audio.muted = false;
    audio.load();
    $('playingSong').textContent = currentSong.title;
    $('playingDifficulty').textContent = difficultyLabel[selectedDifficulty];
    updateSelectionUI();
    if (expected.pass) setStatus(`譜面解析 OK · ${chart.counts.total} notes · ${chart.slideGroups.length} Slide groups`);
    else setStatus(`期待件数との差異: ${expected.differences.map(d => `${d.key} ${d.expected}→${d.actual}`).join(', ')}`, true);
    if (validation.warnings.length) console.warn('Chart import warnings:', validation.warnings, chart.diagnostics);
    console.info('MyDeemo chart loaded:', currentSong.title, selectedDifficulty, chart.counts, chart.diagnostics);
  } catch (error) {
    console.error(error);
    if (seq === loadSequence) setStatus(error.message || '譜面の読み込みに失敗しました。', true);
  }
}

function chooseSong(direction) {
  if (!visibleSongs.length) return;
  selectedSongIndex = (selectedSongIndex + direction + visibleSongs.length) % visibleSongs.length;
  currentChart = null;
  updateSelectionUI();
  loadSelectedChart();
}
function chooseDifficulty(value) {
  if (!difficultyOrder.includes(value) || selectedDifficulty === value) return;
  selectedDifficulty = value;
  currentChart = null;
  updateSelectionUI();
  loadSelectedChart();
}

function updateHUD(stats = engine?.getStats(), accuracy = engine?.judgement?.getAccuracy() ?? 0, judgement = null) {
  if (!stats || !engine) return;
  $('accuracyValue').textContent = `${accuracy.toFixed(2)}%`;
  $('maxComboValue').textContent = `MAX ${stats.maxCombo}`;
  const total = currentChart?.notes.length ?? 0;
  $('fcacStatus').textContent = stats.judged === total && stats.miss === 0
    ? (stats.normal === 0 ? 'AC · FC' : 'FC') : '';
  $('charmingCount').textContent = `C ${stats.charming}`;
  $('normalCount').textContent = `N ${stats.normal}`;
  $('missCount').textContent = `M ${stats.miss}`;

  const comboValue = $('comboHudValue');
  const comboDisplay = $('comboDisplay');
  if (judgement?.judgement) lastHudJudgement = judgement.judgement;
  const showCombo = stats.combo > 3;
  comboDisplay.classList.toggle('hidden', !showCombo);
  comboValue.textContent = showCombo ? String(stats.combo) : '';
  if (stats.combo > lastHudCombo && showCombo) {
    comboValue.classList.remove('combo-bump');
    void comboValue.offsetWidth;
    comboValue.classList.add('combo-bump');
  }
  lastHudCombo = stats.combo;

  const label = $('comboJudgement');
  if (showCombo && (lastHudJudgement === 'Charming' || lastHudJudgement === 'Normal')) {
    label.textContent = lastHudJudgement;
    label.className = `combo-judgement judge-${lastHudJudgement.toLowerCase()}`;
    if (judgement?.judgement) {
      label.classList.add('judge-pop');
      void label.offsetWidth;
    }
  } else {
    label.textContent = '';
    label.className = 'combo-judgement';
  }
}

function clearResultTransition() {
  if (resultTransitionTimer !== null) {
    clearTimeout(resultTransitionTimer);
    resultTransitionTimer = null;
  }
  resultTransitionToken += 1;
  $('achievementOverlay').classList.add('hidden');
}

async function startIntro(reset = false) {
  if (!currentChart || !currentSong) return;
  clearResultTransition();
  $('resultOverlay').classList.add('hidden');
  try {
    if (reset) engine.resetForRetry();
    lastHudCombo = 0;
    lastHudJudgement = '';
    $('comboDisplay').classList.add('hidden');
    $('comboHudValue').classList.remove('combo-bump');
    $('comboJudgement').textContent = '';
    $('comboJudgement').className = 'combo-judgement';
    audio.pause();
    audio.currentTime = 0;
    audio.volume = settings.bgmVolume;
    audio.muted = true;
    await audio.play(); // Begin silently inside the user gesture to satisfy browser playback policy.
    engine.setState('intro');
    inputController?.cancelAll();
    $('introSongName').textContent = currentSong.title;
    $('introOverlay').classList.remove('hidden', 'ready');
    $('pauseOverlay').classList.add('hidden');
    $('resultOverlay').classList.add('hidden');
    showScreen('play');
    introStartedAt = performance.now();
    setStatus('');
  } catch (error) {
    audio.pause(); audio.muted = false;
    console.error('Audio playback could not start:', error);
    showAppMessage('音源を再生できませんでした。MP3ファイルを確認して、もう一度お試しください。');
  }
}

function finishIntro() {
  audio.currentTime = 0;
  audio.muted = false;
  audio.volume = settings.bgmVolume;
  engine.setState('playing');
  $('introOverlay').classList.add('hidden');
  updateHUD();
}

async function resumeGame() {
  try {
    audio.muted = false;
    audio.volume = settings.bgmVolume;
    await audio.play();
    engine.setState('playing');
    $('pauseOverlay').classList.add('hidden');
  } catch (error) {
    console.error(error);
    $('pauseOverlay').classList.remove('hidden');
    showAppMessage('音源を再開できませんでした。再開操作をもう一度お試しください。');
  }
}

function pauseGame() {
  if (!engine || !engine.isPlaying()) return;
  audio.pause();
  engine.setState('paused');
  inputController?.cancelAll();
  $('pauseOverlay').classList.remove('hidden');
}

function storeResult(result) {
  const key = recordKey();
  const previous = progress[key];
  const record = evaluateBestRecord(previous, result);
  progress[key] = {
    ...result,
    playedAt: new Date().toISOString(),
    bestAccuracy: record.bestAccuracy,
    bestCombo: record.bestCombo
  };
  safeWriteJSON(STORAGE_KEYS.progress, progress);
  return record;
}

function revealResult(token) {
  if (token !== resultTransitionToken) return;
  resultTransitionTimer = null;
  $('achievementOverlay').classList.add('hidden');
  $('resultOverlay').classList.remove('hidden');
}

function finishResult({ interrupted = false } = {}) {
  if (!engine || appState !== 'play' || engine.state === 'result') return;
  clearResultTransition();
  audio.pause();
  audio.muted = false;
  inputController?.cancelAll();
  if (interrupted) {
    engine.judgement.markPendingAsMisses();
    updateHUD(engine.getStats(), engine.judgement.getAccuracy(), { judgement: 'Miss' });
  }
  engine.setState('result');
  const result = { ...engine.getResult() };
  const record = storeResult(result);
  $('resultSongTitle').textContent = currentSong?.title ?? 'Unknown';
  $('resultSongDifficulty').textContent = difficultyLabel[selectedDifficulty] ?? selectedDifficulty.toUpperCase();
  $('resultAccuracy').textContent = `${result.accuracy.toFixed(2)}%`;
  $('resultCharming').textContent = String(result.charming);
  $('resultCharmingTotal').textContent = String(result.total);
  $('resultCombo').textContent = String(result.maxCombo);
  $('resultComboTotal').textContent = String(result.total);
  $('fcacValue').textContent = getResultStatusLabel(result);
  $('resultNewRecord').classList.toggle('hidden', !record.isNewRecord);
  $('pauseOverlay').classList.add('hidden');
  $('resultOverlay').classList.add('hidden');

  const badge = getAchievementBadge(result);
  if (badge) {
    const image = $('achievementBadgeImage');
    if (badge === 'all-charming') {
      image.src = 'assets/all_charming_badge.svg';
      image.alt = 'All Charming';
    } else {
      image.src = 'assets/full_combo_badge.svg';
      image.alt = 'Full Combo';
    }
    // The medal is shown for about one second before the score panel.
    const token = resultTransitionToken;
    $('achievementOverlay').classList.remove('hidden');
    resultTransitionTimer = setTimeout(() => revealResult(token), 1000);
  } else {
    $('achievementOverlay').classList.add('hidden');
    $('resultOverlay').classList.remove('hidden');
  }
}

// End: finish immediately and score every remaining note as Miss.
function endWithScore() {
  if (!engine || engine.state !== 'paused') return;
  finishResult({ interrupted: true });
}


function returnToSelection() {
  clearResultTransition();
  audio.pause(); audio.currentTime = 0; audio.muted = false;
  engine?.resetForRetry(); engine?.setState('ready'); inputController?.cancelAll();
  $('pauseOverlay').classList.add('hidden');
  $('resultOverlay').classList.add('hidden');
  $('introOverlay').classList.add('hidden');
  showScreen('select');
  updateSelectionUI();
}

function updateSettingsUI() {
  $('globalOffsetInput').value = settings.globalOffsetSec;
  $('volumeInput').value = settings.bgmVolume;
  $('volumeLabel').textContent = `${Math.round(settings.bgmVolume * 100)}%`;
  $('fpsInput').value = String(settings.fpsCap ?? TUNING.fpsDefault);
  $('resolutionInput').value = settings.renderMode;
  $('noteSpeedInput').value = String(settings.noteSpeedMultiplier ?? DEFAULT_SETTINGS.noteSpeedMultiplier);
  $('noteSpeedLabel').textContent = `${Number(settings.noteSpeedMultiplier ?? DEFAULT_SETTINGS.noteSpeedMultiplier).toFixed(1)}×`;
  $('fieldWidthInput').value = String(Math.round(displayTuning.fieldWidthScale * 100));
  $('fieldWidthLabel').textContent = `${Math.round(displayTuning.fieldWidthScale * 100)}%`;
  $('laneStyleInput').value = displayTuning.laneStyle;
  $('projectionModeInput').value = displayTuning.projectionMode;
  $('vanishingPointYInput').value = String(displayTuning.vanishingPointY);
  $('judgementLineOffsetInput').value = String(displayTuning.judgementLineOffsetPx);
  $('projectionStrengthInput').value = String(displayTuning.projectionStrength);
  $('cameraNearRatioInput').value = String(Math.round(displayTuning.cameraNearRatio * 100));
  $('vanishingPresetInput').value = ['-180', '-80', '-20', '66', '120'].includes(String(displayTuning.vanishingPointY))
    ? String(displayTuning.vanishingPointY) : 'custom';
  updateDisplayTuningLabels();
}

function updateDisplayTuningLabels() {
  const y = Number(displayTuning.vanishingPointY);
  $('vanishingPointLabel').textContent = `${y < 0 ? '−' : '+'}${Math.abs(y)} px`;
  $('judgementLineOffsetLabel').textContent = `${displayTuning.judgementLineOffsetPx} px 下`;
  $('projectionStrengthLabel').textContent = Number(displayTuning.projectionStrength).toFixed(1);
  $('cameraNearRatioLabel').textContent = `${Math.round(displayTuning.cameraNearRatio * 100)}%`;
}


function applyDisplayTuningFromUI() {
  displayTuning.fieldWidthScale = Math.max(0.55, Math.min(1, Number($('fieldWidthInput').value) / 100));
  displayTuning.laneStyle = ['keyboard', 'minimal', 'outline'].includes($('laneStyleInput').value)
    ? $('laneStyleInput').value : 'keyboard';
  displayTuning.projectionMode = ['camera', 'power', 'exponential', 'linear'].includes($('projectionModeInput').value)
    ? $('projectionModeInput').value : 'camera';
  displayTuning.vanishingPointY = Math.max(TUNING.vanishingPointYMin, Math.min(TUNING.vanishingPointYMax, Number($('vanishingPointYInput').value) || 0));
  displayTuning.judgementLineOffsetPx = Math.max(0, Math.min(TUNING.judgementLineOffsetMax, Number($('judgementLineOffsetInput').value) || 0));
  displayTuning.projectionStrength = Math.max(TUNING.projectionStrengthMin, Math.min(TUNING.projectionStrengthMax, Number($('projectionStrengthInput').value) || DEFAULT_DISPLAY_TUNING.projectionStrength));
  displayTuning.cameraNearRatio = Math.max(TUNING.cameraNearRatioMin, Math.min(TUNING.cameraNearRatioMax, (Number($('cameraNearRatioInput').value) || 18) / 100));
  $('fieldWidthLabel').textContent = `${Math.round(displayTuning.fieldWidthScale * 100)}%`;
  $('vanishingPresetInput').value = ['-180', '-80', '-20', '66', '120'].includes(String(displayTuning.vanishingPointY))
    ? String(displayTuning.vanishingPointY) : 'custom';
  updateDisplayTuningLabels();
  engine?.setSettings({ ...settings, ...displayTuning });
}

function applyVanishingPreset() {
  const value = $('vanishingPresetInput').value;
  if (value === 'custom') return;
  $('vanishingPointYInput').value = value;
  applyDisplayTuningFromUI();
}

function saveSettingsFromUI() {
  settings.globalOffsetSec = Number($('globalOffsetInput').value) || 0;
  settings.bgmVolume = Number($('volumeInput').value);
  const fpsSelection = $('fpsInput').value;
  settings.fpsCap = fpsSelection === 'device' ? 'device' : (TUNING.fpsOptions.includes(Number(fpsSelection)) ? Number(fpsSelection) : TUNING.fpsDefault);
  settings.renderMode = $('resolutionInput').value === 'high' ? 'high' : 'standard';
  settings.noteSpeedMultiplier = Math.max(TUNING.noteSpeedMin, Math.min(TUNING.noteSpeedMax, Number($('noteSpeedInput').value) || 1));
  applyDisplayTuningFromUI();
  audio.volume = settings.bgmVolume;
  engine?.setSettings({ ...settings, ...displayTuning });
  saveSettings();
  updateSelectionUI();
}

async function toggleFullscreen() {
  // Fullscreen the app shell so the same button works on the song-selection screen
  // and the play screen; switching screens does not leave fullscreen mode.
  const target = $('app');
  try {
    const fullscreenElement = document.fullscreenElement || document.webkitFullscreenElement;
    if (fullscreenElement === target) {
      const exit = document.exitFullscreen?.bind(document) ?? document.webkitExitFullscreen?.bind(document);
      if (exit) await exit();
      return;
    }
    const request = target.requestFullscreen?.bind(target) ?? target.webkitRequestFullscreen?.bind(target);
    if (!request) {
      ['fullscreenButton', 'selectFullscreenButton'].forEach(id => { $(id).title = 'このブラウザはフルスクリーンに対応していません'; });
      return;
    }
    await request();
    try { await screen.orientation?.lock?.('landscape'); } catch { /* Orientation lock is optional. */ }
  } catch (error) {
    console.warn('Fullscreen request failed:', error);
    ['fullscreenButton', 'selectFullscreenButton'].forEach(id => { $(id).title = 'フルスクリーンを開始できませんでした'; });
  }
}

function syncFullscreenButton() {
  const active = (document.fullscreenElement || document.webkitFullscreenElement) === $('app');
  for (const id of ['fullscreenButton', 'selectFullscreenButton']) {
    const button = $(id);
    button.textContent = active ? '×' : '⛶';
    button.setAttribute('aria-label', active ? 'フルスクリーンを終了' : 'フルスクリーン');
    button.title = active ? 'フルスクリーンを終了' : 'フルスクリーン';
  }
}

function updateOrientation() {
  const portrait = window.innerHeight > window.innerWidth;
  $('orientationOverlay').classList.toggle('hidden', !portrait);
}

function onSwipeStart(event) {
  if (appState !== 'select' || event.target.closest('button, a')) return;
  try { $('swipeArea').setPointerCapture(event.pointerId); } catch {}
  swipeStart = { x: event.clientX, y: event.clientY };
}
let swipeStart = null;
function onSwipeEnd(event) {
  if (!swipeStart) return;
  const dx = event.clientX - swipeStart.x;
  const dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 45) return;
  if (Math.abs(dx) > Math.abs(dy)) chooseSong(dx < 0 ? 1 : -1);
  else {
    const idx = difficultyOrder.indexOf(selectedDifficulty);
    chooseDifficulty(difficultyOrder[Math.max(0, Math.min(2, idx + (dy < 0 ? 1 : -1)))]);
  }
}

function frame(now) {
  if (engine && shouldDrawFrame(now, lastDrawAt, settings.fpsCap)) {
    lastDrawAt = now;
    if (appState === 'play' || appState === 'intro') {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      if (engine.state === 'intro') {
        const elapsed = (now - introStartedAt) / 1000;
        const introChartTime = getIntroChartTime(elapsed, TUNING.introDurationSec, currentSong.songOffsetSec ?? 0, settings.globalOffsetSec ?? 0);
        engine.update(introChartTime);
        $('timeValue').textContent = `READY · ${formatTime(Math.max(0, elapsed))}`;
        $('introOverlay').classList.toggle('ready', elapsed >= 2.35);
        if (elapsed >= TUNING.introDurationSec) finishIntro();
      } else if (engine.state === 'playing') {
        inputController?.updateHeldContacts();
        engine.update();
        $('timeValue').textContent = `${formatTime(audio.currentTime)} / ${formatTime(duration)}`;
        if (audio.ended) finishResult();
      }
    }
  }
  requestAnimationFrame(frame);
}

async function ensureServiceWorkerControl() {
  if (!('serviceWorker' in navigator)) throw new Error('このブラウザはService Workerに対応していません。');
  const workerUrl = new URL('../sw.js', import.meta.url);
  const scopeUrl = new URL('../', import.meta.url);
  const registration = await navigator.serviceWorker.register(workerUrl, { scope: scopeUrl.pathname, type: 'module', updateViaCache: 'none' });
  await registration.update().catch(() => {});
  const installing = registration.installing;
  if (installing) {
    await new Promise(resolve => {
      if (installing.state === 'activated' || installing.state === 'redundant') return resolve();
      const onState = () => {
        if (installing.state === 'activated' || installing.state === 'redundant') {
          installing.removeEventListener('statechange', onState);
          resolve();
        }
      };
      installing.addEventListener('statechange', onState);
      setTimeout(resolve, 6000);
    });
  }
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise(resolve => {
      const timeout = setTimeout(resolve, 5000);
      navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timeout); resolve(); }, { once: true });
    });
  }
  if (!navigator.serviceWorker.controller) throw new Error('Service Workerがページを制御できません。ページを再読み込みしてください。');
  const workerInfo = await new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = setTimeout(() => reject(new Error('Service Workerのバージョンを確認できません。')), 3000);
    channel.port1.onmessage = event => { clearTimeout(timeout); resolve(event.data); };
    navigator.serviceWorker.controller.postMessage({ type: 'GET_WORKER_VERSION' }, [channel.port2]);
  });
  if (workerInfo?.appVersion !== APP_VERSION) throw new Error('新しいService Workerを有効化できません。ページを再読み込みしてください。');
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'MYDEEMO_APP_UPDATED' && event.data.appVersion !== APP_VERSION) location.reload();
  });
}

function openAccessDialog(message = '') {
  $('accessRepoName').textContent = `${dataRepository.owner}/${dataRepository.repo}`;
  $('accessBranchName').textContent = dataRepository.branch;
  if (message) $('patStatus').textContent = message;
  if (!$('accessDialog').open) $('accessDialog').showModal();
  $('patInput').focus();
}

async function updatePATStatus() {
  const token = await getGitHubPAT(dataRepository).catch(() => '');
  $('patStatus').textContent = token
    ? 'このリポジトリ用のFine-grained PATはこのブラウザに保存されています。再入力は通常不要です。'
    : 'このリポジトリ用のPATは未登録です。初回接続時に入力してください。';
  $('patStoredLabel').textContent = token ? '保存済み' : '未登録';
  $('removePatButton').disabled = !token;
}

function setupAccessControls() {
  $('openAccessSettings').addEventListener('click', () => {
    $('settingsDialog').close();
    openAccessDialog();
  });
  $('savePatButton').addEventListener('click', async () => {
    const rawToken = $('patInput').value;
    let token;
    try { token = normalizeGitHubPAT(rawToken); }
    catch (error) { $('patStatus').textContent = error.message; return; }
    if (dataRepositoryError) { $('patStatus').textContent = dataRepositoryError.message; return; }
    $('savePatButton').disabled = true;
    $('patStatus').textContent = `${dataRepository.owner}/${dataRepository.repo}@${dataRepository.branch} への接続を確認しています…`;
    const previousToken = await getGitHubPAT(dataRepository).catch(() => '');
    try {
      await setGitHubPAT(token, dataRepository);
      const response = await fetch('songs/songs.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(await response.text() || `GitHub接続に失敗しました (${response.status})`);
      await loadCatalogFromResponse(response);
      $('patInput').value = '';
      $('accessDialog').close();
      await updatePATStatus();
      const source = response.headers.get('X-MyDeemo-Data-Source');
      if (source === 'local-fallback') setStatus('Private Repositoryへ接続できず、ローカルのsongsデータを使用しています。');
      else if (source === 'cache' || source === 'offline-cache') setStatus('キャッシュ済みの曲データを読み込みました。');
      else setStatus(`${dataRepository.owner}/${dataRepository.repo} に接続しました。`);
    } catch (error) {
      console.error('Private data connection failed:', error);
      if (previousToken) await setGitHubPAT(previousToken, dataRepository).catch(() => {});
      else await deleteGitHubPAT(dataRepository).catch(() => {});
      await updatePATStatus();
      $('patStatus').textContent = `接続できませんでした。入力値は英数字と_以外を除去し、github_pat_を補完して試しました。\n${error.message}`;
    } finally {
      $('savePatButton').disabled = false;
    }
  });
  $('removePatButton').addEventListener('click', async () => {
    await deleteGitHubPAT(dataRepository);
    $('patInput').value = '';
    await updatePATStatus();
    $('patStatus').textContent += ' 保存済みPATを削除しました。キャッシュ済みのデータは削除されません。';
  });
  $('clearPrivateCacheButton').addEventListener('click', () => {
    navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_PRIVATE_CACHE' });
    $('cacheStatus').textContent = 'プライベートデータキャッシュの削除を要求しました。';
  });
  $('closeAccessDialog').addEventListener('click', () => $('accessDialog').close());
}

async function loadCatalogFromResponse(response = null) {
  const manifestResponse = response ?? await fetch('songs/songs.json', { cache: 'no-store' });
  if (!manifestResponse.ok) {
    const status = manifestResponse.status;
    if (status === 404) throw new Error(`songs/songs.json を取得できません。${dataRepository.owner}/${dataRepository.repo}@${dataRepository.branch} のリポジトリ、ブランチ、PATを確認してください。`);
    if (status === 401) throw new Error('PATが未登録または無効です。設定からFine-grained PATを登録してください。');
    if (status === 403) throw new Error('GitHubへのアクセスが拒否されました。Contents: Read-only権限とAPI制限を確認してください。');
    throw new Error(`songs/songs.json を読み込めません (${status})`);
  }
  manifest = await manifestResponse.json();
  const bookIds = new Set(getBookEntries(manifest).map(book => book.id));
  selectedBookId = bookIds.has(lastSelection.bookId) ? lastSelection.bookId : DEFAULT_BOOK_ID;
  visibleSongs = getSongsForBook(manifest, selectedBookId);
  const savedSongIndex = visibleSongs.findIndex(song => song.id === lastSelection.songId);
  selectedSongIndex = savedSongIndex >= 0 ? savedSongIndex : 0;
  const bookErrors = validateBookCatalog(manifest);
  if (bookErrors.length) throw new Error(`Book設定に問題があります: ${bookErrors.join(' / ')}`);
  renderBookList();
  selectedDifficulty = difficultyOrder.includes(lastSelection.difficulty) ? lastSelection.difficulty : 'easy';
  updateSettingsUI();
  updateSelectionUI();
  await loadSelectedChart();
}

function bindApplicationEvents() {
  $('bookToggle').addEventListener('click', () => setBookDrawerOpen(!$('selectMain').classList.contains('book-open')));
  $('bookList').addEventListener('click', event => {
    const button = event.target.closest('[data-book-id]');
    if (button) chooseBook(button.dataset.bookId);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('selectMain').classList.contains('book-open')) setBookDrawerOpen(false);
  });
  $('prevSong').addEventListener('click', () => chooseSong(-1));
  $('nextSong').addEventListener('click', () => chooseSong(1));
  document.querySelectorAll('#difficultyButtons button').forEach(button => button.addEventListener('click', () => chooseDifficulty(button.dataset.diff)));
  $('startButton').addEventListener('click', () => startIntro());
  $('pauseButton').addEventListener('click', pauseGame);
  $('fullscreenButton').addEventListener('click', toggleFullscreen);
  $('selectFullscreenButton').addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreenButton);
  document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
  syncFullscreenButton();
  $('resumeButton').addEventListener('click', resumeGame);
  $('retryButton').addEventListener('click', () => startIntro(true));
  $('resultRetryButton').addEventListener('click', () => startIntro(true));
  $('songsButton').addEventListener('click', returnToSelection);
  $('endButton').addEventListener('click', endWithScore);
  $('resultBackButton').addEventListener('click', returnToSelection);
  $('openSettings').addEventListener('click', () => $('settingsDialog').showModal());
  $('volumeInput').addEventListener('input', () => $('volumeLabel').textContent = `${Math.round(Number($('volumeInput').value) * 100)}%`);
  $('noteSpeedInput').addEventListener('input', () => $('noteSpeedLabel').textContent = `${Number($('noteSpeedInput').value).toFixed(1)}×`);
  $('fieldWidthInput').addEventListener('input', applyDisplayTuningFromUI);
  $('laneStyleInput').addEventListener('change', applyDisplayTuningFromUI);
  $('projectionModeInput').addEventListener('change', applyDisplayTuningFromUI);
  $('vanishingPresetInput').addEventListener('change', applyVanishingPreset);
  for (const id of ['vanishingPointYInput', 'judgementLineOffsetInput', 'projectionStrengthInput', 'cameraNearRatioInput']) {
    $(id).addEventListener('input', applyDisplayTuningFromUI);
  }
  $('saveSettings').addEventListener('click', saveSettingsFromUI);
  $('dismissAppMessage').addEventListener('click', hideAppMessage);
  $('settingsDialog').addEventListener('close', saveSettingsFromUI);
  $('swipeArea').addEventListener('pointerdown', onSwipeStart);
  $('swipeArea').addEventListener('pointerup', onSwipeEnd);
  $('swipeArea').addEventListener('pointercancel', () => { swipeStart = null; });
  $('swipeArea').addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') chooseSong(-1);
    if (event.key === 'ArrowRight') chooseSong(1);
    if (event.key === 'ArrowUp') chooseDifficulty(difficultyOrder[Math.min(2, difficultyOrder.indexOf(selectedDifficulty) + 1)]);
    if (event.key === 'ArrowDown') chooseDifficulty(difficultyOrder[Math.max(0, difficultyOrder.indexOf(selectedDifficulty) - 1)]);
  });
  audio.addEventListener('error', () => setStatus('音源を読み込めません。キャッシュまたはPrivate Repositoryのファイルを確認してください。', true));
  audio.addEventListener('ended', () => { if (engine?.state === 'playing') finishResult(); });
}

async function init() {
  $('gameVersion').textContent = `v${APP_VERSION}`;
  updateOrientation();
  window.addEventListener('resize', updateOrientation);
  window.addEventListener('orientationchange', updateOrientation);
  window.visualViewport?.addEventListener('resize', updateOrientation);
  setupAccessControls();
  bindApplicationEvents();
  $('dataRepoLabel').textContent = dataRepositoryError ? 'URL指定エラー' : dataRepositoryLabel(dataRepository);
  $('accessRepoName').textContent = `${dataRepository.owner}/${dataRepository.repo}`;
  $('accessBranchName').textContent = dataRepository.branch;
  await updatePATStatus();
  try {
    await ensureServiceWorkerControl();
  } catch (error) {
    console.warn('Service Worker is unavailable:', error);
  }
  try {
    if (dataRepositoryError) throw dataRepositoryError;
    await loadCatalogFromResponse();
  } catch (error) {
    console.error(error);
    setStatus(error.message || '初期化に失敗しました。', true);
    const token = await getGitHubPAT(dataRepository).catch(() => '');
    openAccessDialog(dataRepositoryError?.message ?? (token ? 'データを読み込めません。PAT、選択中のリポジトリ、ブランチ、ネットワークまたはキャッシュを確認してください。' : `${dataRepository.owner}/${dataRepository.repo} 用のFine-grained PATを入力してください。`));
  }
  requestAnimationFrame(frame);
}

init().catch(error => {
  console.error(error);
  setStatus(error.message || '初期化に失敗しました。', true);
});
