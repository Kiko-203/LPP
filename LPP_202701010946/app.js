const CACHE_NAME = 'soundboard-audio-v1';
let audioCtx = null;
const audioBuffers = {}; // Stocke les sons décodés en RAM pour une latence de 0ms
let currentSource = null;
let currentPadElement = null;
let timerInterval = null;

// Initialisation au chargement
document.addEventListener('DOMContentLoaded', async () => {
  registerServiceWorker();
  renderSongList();
  await updateCacheSize();
  await preloadAllSounds();
});

// 1. Enregistrement du Service Worker pour le mode hors-ligne
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(err => console.error('SW err:', err));
  }
}

// 2. Calcul de l'espace utilisé par le cache
async function updateCacheSize() {
  const cacheInfoEl = document.getElementById('cache-info');
  if ('caches' in window) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const keys = await cache.keys();
      let totalBytes = 0;
      for (const req of keys) {
        const res = await cache.match(req);
        if (res) {
          const blob = await res.clone().blob();
          totalBytes += blob.size;
        }
      }
      const mb = (totalBytes / (1024 * 1024)).toFixed(2);
      cacheInfoEl.textContent = `Cache : ${mb} Mo`;
    } catch (e) {
      cacheInfoEl.textContent = `Cache : N/A`;
    }
  }
}

// 3. Téléchargement, mise en cache et décodage en RAM
async function preloadAllSounds() {
  const allFiles = [];
  APP_CONFIG.songs.forEach(song => {
    song.s.forEach(sound => {
      if (!allFiles.includes(sound.file)) allFiles.push(sound.file);
    });
  });

  if (allFiles.length === 0) return;

  const loadingContainer = document.getElementById('loading-container');
  const loadingText = document.getElementById('loading-text');
  const progressFill = document.getElementById('progress-fill');
  
  loadingContainer.classList.remove('hidden');

  // Création du contexte audio (nécessite une interaction sur iOS pour jouer, mais peut décoder avant)
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  audioCtx = new AudioContext();

  const cache = await caches.open(CACHE_NAME);
  let loadedCount = 0;

  for (const fileUrl of allFiles) {
    try {
      let response = await cache.match(fileUrl);
      if (!response) {
        response = await fetch(fileUrl);
        if (response.ok) {
          await cache.put(fileUrl, response.clone());
        }
      }
      
      const arrayBuffer = await response.arrayBuffer();
      audioBuffers[fileUrl] = await audioCtx.decodeAudioData(arrayBuffer);
    } catch (err) {
      console.error(`Erreur chargement ${fileUrl}:`, err);
    }

    loadedCount++;
    const percent = Math.round((loadedCount / allFiles.length) * 100);
    loadingText.textContent = `Chargement des sons : ${percent}%`;
    progressFill.style.width = `${percent}%`;
  }

  await updateCacheSize();
  setTimeout(() => {
    loadingContainer.classList.add('hidden');
  }, 800);
}

// 4. Affichage de la liste des chansons
function renderSongList() {
  const listEl = document.getElementById('song-list');
  listEl.innerHTML = '';

  APP_CONFIG.songs.forEach(song => {
    const li = document.createElement('li');
    li.className = 'song-item';
    li.innerHTML = `
      <div><span class="song-id">${song.id}</span> ${song.title}</div>
      <span>▶</span>
    `;
    li.addEventListener('click', () => openSong(song));
    listEl.appendChild(li);
  });
}

// 5. Ouverture d'une chanson et calcul dynamique de la grille
function openSong(song) {
  // Déverrouillage audio iOS au premier clic
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  document.getElementById('home-screen').classList.remove('active');
  document.getElementById('pads-screen').classList.add('active');
  document.getElementById('current-song-title').textContent = `${song.id} - ${song.title}`;

  const grid = document.getElementById('pads-grid');
  grid.innerHTML = '';

  const totalItems = song.s.length + 1; // Sons + bouton STOP
  // Calcul automatique des colonnes et lignes pour tenir sur 1 écran
  const cols = totalItems <= 3 ? 1 : (totalItems <= 8 ? 2 : 3);
  const rows = Math.ceil(totalItems / cols);

  grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

  // Création des rectangles de sons
  song.s.forEach(sound => {
    const pad = document.createElement('div');
    pad.className = 'pad';
    
    const buffer = audioBuffers[sound.file];
    const duration = buffer ? formatTime(buffer.duration) : '--:--';

    pad.innerHTML = `
      <div class="pad-name">${sound.name}</div>
      <div class="pad-time" data-duration="${duration}">${duration}</div>
    `;

    // pointerdown déclenche le son au contact du doigt (latence minimale)
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      playSound(sound.file, pad, duration);
    });

    grid.appendChild(pad);
  });

  // Ajout du rectangle spécial STOP
  const stopPad = document.createElement('div');
  stopPad.className = 'pad stop-pad';
  stopPad.textContent = 'STOP';
  stopPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stopCurrentSound();
  });
  grid.appendChild(stopPad);
}

// 6. Lecture instantanée et arrêt du son précédent
function playSound(fileUrl, padElement, totalDurationStr) {
  stopCurrentSound(); // Empêche toute superposition

  const buffer = audioBuffers[fileUrl];
  if (!buffer) return;

  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);
  
  const startTime = audioCtx.currentTime;
  const duration = buffer.duration;
  
  source.start(0);
  currentSource = source;
  currentPadElement = padElement;
  padElement.classList.add('playing');

  const timeEl = padElement.querySelector('.pad-time');

  // Mise à jour du temps restant
  timerInterval = setInterval(() => {
    const elapsed = audioCtx.currentTime - startTime;
    const remaining = Math.max(0, duration - elapsed);
    timeEl.textContent = `${totalDurationStr} (-${formatTime(remaining)})`;

    if (remaining <= 0) {
      stopCurrentSound();
    }
  }, 100);

  source.onended = () => {
    if (currentSource === source) {
      stopCurrentSound();
    }
  };
}

// 7. Arrêt immédiat
function stopCurrentSound() {
  if (currentSource) {
    try {
      currentSource.stop();
      currentSource.disconnect();
    } catch (e) {}
    currentSource = null;
  }
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  if (currentPadElement) {
    currentPadElement.classList.remove('playing');
    const timeEl = currentPadElement.querySelector('.pad-time');
    timeEl.textContent = timeEl.getAttribute('data-duration');
    currentPadElement = null;
  }
}

// Retour à l'accueil
document.getElementById('back-btn').addEventListener('click', () => {
  stopCurrentSound();
  document.getElementById('pads-screen').classList.remove('active');
  document.getElementById('home-screen').classList.add('active');
});

// Utilitaire de formatage mm:ss
function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}