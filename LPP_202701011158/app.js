// --- INITIALISATION AUDIO & VARIABLES ---
const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
const audioBuffers = {}; // Stocke les sons décodés en RAM
let currentSource = null;
let currentPlayingPad = null;
let playbackStartTime = 0;
let playbackDuration = 0;
let timerInterval = null;
let wakeLock = null;
let songOrder = [];

// --- ENREGISTREMENT SERVICE WORKER ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => updateCacheSize());
}

// --- EMPÊCHER LA MISE EN VEILLE (WAKE LOCK) ---
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
    }
  } catch (err) {
    console.log('Wake Lock non disponible:', err);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestWakeLock();
});

// --- GESTION DU CACHE & CHARGEMENT DES SONS ---
async function updateCacheSize() {
  if ('storage' in navigator && 'estimate' in navigator.storage) {
    const estimate = await navigator.storage.estimate();
    const mb = (estimate.usage / (1024 * 1024)).toFixed(1);
    document.getElementById('cache-size').textContent = `Cache: ${mb} Mo`;
  } else {
    document.getElementById('cache-size').textContent = `Cache: Actif`;
  }
}

async function preloadAllSounds() {
  if (!audioCtx) audioCtx = new AudioContext();
  
  // Récupérer la liste unique de tous les fichiers audio
  const allFiles = [];
  APP_CONFIG.songs.forEach(song => {
    song.s.forEach(sound => {
      if (!allFiles.includes(sound.file)) allFiles.push(sound.file);
    });
  });

  const loaderContainer = document.getElementById('loader-container');
  const loaderText = document.getElementById('loader-text');
  const progressFill = document.getElementById('progress-fill');
  
  loaderContainer.classList.remove('hidden');
  let loadedCount = 0;

  for (const file of allFiles) {
    try {
      const response = await fetch(file);
      const arrayBuffer = await response.arrayBuffer();
      const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
      audioBuffers[file] = audioBuffer;
    } catch (e) {
      console.error(`Erreur chargement ${file}:`, e);
    }
    loadedCount++;
    const percent = Math.round((loadedCount / allFiles.length) * 100);
    loaderText.textContent = `Chargement des sons : ${percent}%`;
    progressFill.style.width = `${percent}%`;
  }

  setTimeout(() => {
    loaderContainer.classList.add('hidden');
    updateCacheSize();
  }, 600);
}

// --- LECTURE AUDIO ZÉRO LATENCE ---
function stopAllSounds() {
  if (currentSource) {
    try { currentSource.stop(); } catch (e) {}
    currentSource = null;
  }
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (currentPlayingPad) {
    currentPlayingPad.classList.remove('playing');
    const timeEl = currentPlayingPad.querySelector('.pad-time');
    const dur = parseFloat(currentPlayingPad.dataset.duration);
    timeEl.textContent = formatTime(dur);
    currentPlayingPad = null;
  }
}

function playSound(file, padElement) {
  // Débloquer l'audio sur iOS au premier toucher
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume();

  // Couper le son précédent immédiatement (anti-superposition)
  stopAllSounds();

  const buffer = audioBuffers[file];
  if (!buffer) {
    alert("Son non chargé. Vérifiez votre connexion ou forcez la mise à jour.");
    return;
  }

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);
  source.start(0);

  currentSource = source;
  currentPlayingPad = padElement;
  playbackStartTime = audioCtx.currentTime;
  playbackDuration = buffer.duration;

  padElement.classList.add('playing');
  const timeEl = padElement.querySelector('.pad-time');

  // Mise à jour du compte à rebours
  timerInterval = setInterval(() => {
    const elapsed = audioCtx.currentTime - playbackStartTime;
    const remaining = Math.max(0, playbackDuration - elapsed);
    timeEl.textContent = `-${formatTime(remaining)} / ${formatTime(playbackDuration)}`;
    
    if (remaining <= 0) {
      stopAllSounds();
    }
  }, 50);
}

function formatTime(seconds) {
  if (isNaN(seconds)) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

// --- GESTION DE L'INTERFACE ET DE L'ORDRE ---
function initOrder() {
  const savedOrder = localStorage.getItem('setlist_order');
  const configIds = APP_CONFIG.songs.map(s => s.id);
  
  if (savedOrder) {
    const parsed = JSON.parse(savedOrder);
    // Garder l'ordre sauvegardé tout en ajoutant les nouvelles chansons éventuelles
    songOrder = parsed.filter(id => configIds.includes(id));
    configIds.forEach(id => {
      if (!songOrder.includes(id)) songOrder.push(id);
    });
  } else {
    songOrder = configIds;
  }
  localStorage.setItem('setlist_order', JSON.stringify(songOrder));
}

function renderSongList() {
  const listEl = document.getElementById('song-list');
  listEl.innerHTML = '';

  songOrder.forEach(id => {
    const song = APP_CONFIG.songs.find(s => s.id === id);
    if (!song) return;

    const li = document.createElement('li');
    li.className = 'song-item';
    // L'identifiant (id) n'est pas affiché, uniquement le titre
    li.innerHTML = `<span>${song.title}</span><span>›</span>`;
    li.onclick = () => openSongPads(song);
    listEl.appendChild(li);
  });
}

function openSongPads(song) {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  requestWakeLock();

  document.getElementById('current-song-title').textContent = song.title;
  const container = document.getElementById('pads-container');
  container.innerHTML = '';

  // Création des rectangles de sons
  song.s.forEach(sound => {
    const pad = document.createElement('div');
    pad.className = 'pad';
    const duration = audioBuffers[sound.file] ? audioBuffers[sound.file].duration : 0;
    pad.dataset.duration = duration;

    pad.innerHTML = `
      <div class="pad-title">${sound.name}</div>
      <div class="pad-time">${formatTime(duration)}</div>
    `;

    // touchstart réduit la latence tactile sur iOS par rapport à click
    pad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      playSound(sound.file, pad);
    }, { passive: false });

    pad.addEventListener('click', () => playSound(sound.file, pad));
    container.appendChild(pad);
  });

  // Ajout du rectangle spécial STOP
  const stopPad = document.createElement('div');
  stopPad.className = 'pad stop-pad';
  stopPad.innerHTML = `<div class="pad-title">STOP</div>`;
  
  stopPad.addEventListener('touchstart', (e) => {
    e.preventDefault();
    stopAllSounds();
  }, { passive: false });
  stopPad.addEventListener('click', stopAllSounds);
  container.appendChild(stopPad);

  document.getElementById('home-screen').classList.remove('active');
  document.getElementById('pad-screen').classList.add('active');
}

// --- PARAMÈTRES & NAVIGATION ---
document.getElementById('btn-back').onclick = () => {
  stopAllSounds();
  document.getElementById('pad-screen').classList.remove('active');
  document.getElementById('home-screen').classList.add('active');
};

document.getElementById('btn-settings').onclick = () => {
  renderOrderList();
  document.getElementById('settings-modal').classList.remove('hidden');
};

document.getElementById('btn-close-settings').onclick = () => {
  document.getElementById('settings-modal').classList.add('hidden');
};

document.getElementById('btn-force-update').onclick = async () => {
  document.getElementById('settings-modal').classList.add('hidden');
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
  }
  if ('serviceWorker' in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (let reg of regs) await reg.unregister();
  }
  window.location.reload(true);
};

document.getElementById('btn-reset-order').onclick = () => {
  localStorage.removeItem('setlist_order');
  initOrder();
  renderOrderList();
  renderSongList();
};

function renderOrderList() {
  const orderList = document.getElementById('order-list');
  orderList.innerHTML = '';

  songOrder.forEach((id, index) => {
    const song = APP_CONFIG.songs.find(s => s.id === id);
    if (!song) return;

    const li = document.createElement('li');
    li.className = 'order-item';
    li.innerHTML = `
      <span>${song.title}</span>
      <div class="order-controls">
        <button onclick="moveSong(${index}, -1)" ${index === 0 ? 'disabled' : ''}>▲</button>
        <button onclick="moveSong(${index}, 1)" ${index === songOrder.length - 1 ? 'disabled' : ''}>▼</button>
      </div>
    `;
    orderList.appendChild(li);
  });
}

window.moveSong = function(index, direction) {
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= songOrder.length) return;
  const temp = songOrder[index];
  songOrder[index] = songOrder[newIndex];
  songOrder[newIndex] = temp;
  localStorage.setItem('setlist_order', JSON.stringify(songOrder));
  renderOrderList();
  renderSongList();
};

// Démarrage de l'application
window.addEventListener('DOMContentLoaded', async () => {
  initOrder();
  renderSongList();
  await preloadAllSounds();
  renderSongList(); // Rafraîchir une fois les durées calculées
  requestWakeLock();
});