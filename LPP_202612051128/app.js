let audioCtx = null;
const audioBuffers = {};
let currentSource = null;
let currentPadElement = null;
let timerInterval = null;

// Initialisation au chargement
window.addEventListener('DOMContentLoaded', async () => {
  registerServiceWorker();
  renderSongList();
  await preloadAllSounds();
});

function initAudioContext() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

// Préchargement de tous les sons en mémoire RAM
async function preloadAllSounds() {
  initAudioContext();
  const statusEl = document.getElementById('loading-status');
  const allFiles = new Set();
  
  CONFIG.forEach(song => {
    song.sons.forEach(son => allFiles.add(son.fichier));
  });

  let loaded = 0;
  for (const file of allFiles) {
    try {
      const response = await fetch(file);
      const arrayBuffer = await response.arrayBuffer();
      audioBuffers[file] = await audioCtx.decodeAudioData(arrayBuffer);
      loaded++;
      statusEl.textContent = `Prêt (${loaded}/${allFiles.size})`;
    } catch (e) {
      console.error(`Erreur de chargement pour ${file}`, e);
      statusEl.textContent = `Erreur sur ${file}`;
      statusEl.style.color = '#ff5252';
    }
  }
}

// Affichage de la liste des chansons
function renderSongList() {
  const listEl = document.getElementById('song-list');
  CONFIG.forEach(song => {
    const li = document.createElement('li');
    li.textContent = song.titre;
    li.addEventListener('click', () => {
      initAudioContext(); // Déverrouille l'audio iOS au clic
      openSong(song);
    });
    listEl.appendChild(li);
  });

  document.getElementById('btn-back').addEventListener('click', () => {
    stopCurrentSound();
    document.getElementById('view-pads').classList.remove('active');
    document.getElementById('view-songs').classList.add('active');
  });
}

// Ouverture d'une chanson et calcul dynamique de la grille
function openSong(song) {
  document.getElementById('view-songs').classList.remove('active');
  document.getElementById('view-pads').classList.add('active');
  document.getElementById('current-song-title').textContent = song.titre;

  const container = document.getElementById('pads-container');
  container.innerHTML = '';

  // Nombre total d'éléments = nombre de sons + 1 bouton STOP
  const totalItems = song.sons.length + 1;
  const cols = totalItems <= 4 ? 1 : 2;
  const rows = Math.ceil(totalItems / cols);

  container.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  container.style.gridTemplateRows = `repeat(${rows}, 1fr)`;

  // Création des rectangles de sons
  song.sons.forEach(son => {
    const pad = document.createElement('div');
    pad.className = 'pad';
    
    const buffer = audioBuffers[son.fichier];
    const duration = buffer ? buffer.duration : 0;
    const formattedDuration = formatTime(duration);

    pad.innerHTML = `
      <div class="pad-title">${son.nom}</div>
      <div class="pad-time" data-duration="${formattedDuration}">Durée : ${formattedDuration}</div>
    `;

    // Déclenchement immédiat au toucher (pointerdown évite le délai de click)
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      playSound(son.fichier, pad, duration);
    });

    container.appendChild(pad);
  });

  // Création du rectangle spécial STOP
  const stopPad = document.createElement('div');
  stopPad.className = 'pad stop-pad';
  stopPad.innerHTML = `<div class="pad-title">STOP</div>`;
  stopPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    stopCurrentSound();
  });
  container.appendChild(stopPad);
}

// Lecture sans superposition
function playSound(file, padElement, duration) {
  initAudioContext();
  stopCurrentSound(); // Coupe immédiatement le son précédent

  const buffer = audioBuffers[file];
  if (!buffer) return;

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(audioCtx.destination);
  source.start(0);

  currentSource = source;
  currentPadElement = padElement;
  padElement.classList.add('playing');

  const startTime = audioCtx.currentTime;
  const timeEl = padElement.querySelector('.pad-time');
  const totalStr = timeEl.getAttribute('data-duration');

  // Mise à jour du temps restant
  timerInterval = setInterval(() => {
    const elapsed = audioCtx.currentTime - startTime;
    const remaining = Math.max(0, duration - elapsed);
    timeEl.textContent = `Durée : ${totalStr} | Reste : ${formatTime(remaining)}`;

    if (remaining <= 0) {
      stopCurrentSound();
    }
  }, 50);

  source.onended = () => {
    if (currentSource === source) {
      stopCurrentSound();
    }
  };
}

// Arrêt immédiat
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
    timeEl.textContent = `Durée : ${timeEl.getAttribute('data-duration')}`;
    currentPadElement = null;
  }
}

function formatTime(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = (seconds % 60).toFixed(1);
  return mins > 0 ? `${mins}:${secs.padStart(4, '0')}` : `${secs}s`;
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(console.error);
  }
}
